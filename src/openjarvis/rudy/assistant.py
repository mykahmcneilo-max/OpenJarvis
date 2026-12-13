"""RUDY Command assistant: one chat box that runs on this PC first (user, 2026-12-13).

"modify rudy command to work like chat and claude with no limit incorporating all my pc resources".

- Every message goes to a local Ollama model picked for the job (chat, code, research), streamed
  token by token so answers start in about a second.
- Uses the whole PC: all CPU threads, the GPU (Ollama offloads as many layers as fit; bigger models
  spill into RAM), long context, no short answer cap, and models stay loaded between messages.
- Free cloud is only a fallback: when no local model can answer, if the user left it on in Settings,
  and never for private questions.
- Files: search the user's own folders by name and read a text file into the chat.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
from collections.abc import Iterator
from pathlib import Path

import httpx

from . import talk

OLLAMA = os.environ.get("RUDY_OLLAMA", "http://127.0.0.1:11434")
OPS = Path(os.environ.get("RUDY_OPS", Path.home() / ".openjarvis" / "rudy"))
SETTINGS = OPS / "assistant_settings.json"
DEFAULTS = {"cloud_fallback": True, "max_power": False, "model": "auto"}
THREADS = os.cpu_count() or 8
NO_WINDOW = 0x08000000 if os.name == "nt" else 0

# Preference lists, best first; the first installed one is used.
MODELS = {
    "chat": ["qwen3.5:9b", "qwen3:14b", "gemma3:12b", "qwen2.5:7b"],
    "chat-hard": ["qwen3:14b", "qwen3.5:9b", "gemma3:12b"],
    "code": ["qwen2.5-coder:14b", "qwen3:14b", "qwen3.5:9b"],
    "code-max": ["qwen2.5-coder:32b", "qwen2.5-coder:14b", "qwen3:14b"],
    "research": ["qwen3:14b", "qwen3.5:9b", "deepseek-r1:7b"],
}
THINKERS = re.compile(r"^(qwen3:|deepseek-r1)")
CODEY = re.compile(r"```|\b(code|python|javascript|typescript|function|bug|error|script|regex|sql|html|css|"
                   r"compile|traceback|stack trace|api)\b", re.I)
SYSTEM = {
    "chat": "You are RUDY, the user's personal assistant running on their own PC. Be warm, clear and direct. "
            "Use Markdown when it helps (lists, tables, code blocks). Give complete answers; don't pad.",
    "code": "You are RUDY's builder, an expert software engineer running on the user's PC. Write complete, "
            "working code in fenced blocks with the language named, then a short note on how to run it.",
    "research": "You are RUDY's researcher. Think the question through, then give a well-organised answer "
                "with headings and bullet points, the key trade-offs, and say plainly what you're unsure of "
                "or what may be out of date (you have no live web access).",
}


# ── settings ─────────────────────────────────────────────────────────────────────────────────────────────
def load_settings() -> dict:
    try:
        return DEFAULTS | json.loads(SETTINGS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(DEFAULTS)


def save_settings(changes: dict) -> dict:
    s = load_settings()
    for k, v in changes.items():
        if k in ("cloud_fallback", "max_power") and isinstance(v, bool):
            s[k] = v
        elif k == "model" and isinstance(v, str) and len(v) < 80:
            s[k] = v
    SETTINGS.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS.write_text(json.dumps(s, indent=1), encoding="utf-8")
    return s


# ── the PC ───────────────────────────────────────────────────────────────────────────────────────────────
def installed_models() -> list[dict]:
    try:
        r = httpx.get(f"{OLLAMA}/api/tags", timeout=3, trust_env=False)
        r.raise_for_status()
        return [{"name": m["name"], "gb": round(m.get("size", 0) / 1e9, 1)} for m in r.json().get("models", [])]
    except Exception:
        return []


def loaded_models() -> list[dict]:
    try:
        r = httpx.get(f"{OLLAMA}/api/ps", timeout=3, trust_env=False)
        r.raise_for_status()
        return [{"name": m["name"], "vram_gb": round(m.get("size_vram", 0) / 1e9, 1)}
                for m in r.json().get("models", [])]
    except Exception:
        return []


def _gpu() -> dict | None:
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.used,memory.total,utilization.gpu", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=4, creationflags=NO_WINDOW,
        ).stdout.strip().splitlines()[0]
        name, used, total, util = [x.strip() for x in out.split(",")]
        return {"name": name, "mem_used_gb": round(int(used) / 1024, 1), "mem_total_gb": round(int(total) / 1024, 1),
                "util": int(util)}
    except Exception:
        return None


def pc_status() -> dict:
    out: dict = {"cpu_threads": THREADS, "gpu": _gpu(), "models": installed_models(), "loaded": loaded_models()}
    try:
        import psutil

        vm = psutil.virtual_memory()
        out["ram"] = {"used_gb": round(vm.used / 2**30, 1), "total_gb": round(vm.total / 2**30, 1)}
        out["cpu_load"] = psutil.cpu_percent(interval=None)
        drives = []
        for d in ("C:\\", "A:\\"):
            try:
                u = psutil.disk_usage(d)
                drives.append({"drive": d[:2], "free_gb": round(u.free / 1e9), "total_gb": round(u.total / 1e9)})
            except OSError:
                pass
        out["drives"] = drives
    except ImportError:
        out["ram"] = None
    out["ollama"] = bool(out["models"])
    out["settings"] = load_settings()
    return out


# ── routing ──────────────────────────────────────────────────────────────────────────────────────────────
def pick(text: str, mode: str, installed: list[str], settings: dict) -> tuple[str | None, str, str]:
    """Return (model, mode used, why) for a message."""
    if settings.get("model") not in (None, "", "auto") and settings["model"] in installed:
        m = settings["model"]
        return m, mode if mode in SYSTEM else "chat", "your chosen model"
    if mode not in SYSTEM:
        mode = "code" if CODEY.search(text) else "chat"
    big = settings.get("max_power")
    if mode == "code":
        key, why = ("code-max", "max power: biggest coder (GPU + RAM)") if big else ("code", "coding model")
    elif mode == "research":
        key, why = "research", "deep-thinking model"
    elif big or talk.difficulty(text) >= 2 or len(text) > 1500:
        key, why = "chat-hard", "bigger model for a harder question"
    else:
        key, why = "chat", "fast everyday model"
    for m in MODELS[key]:
        if m in installed:
            return m, mode, why
    return (installed[0] if installed else None), mode, "only model available"


def _messages(history: list[dict], mode: str, attachment: dict | None) -> list[dict]:
    msgs = [{"role": "system", "content": SYSTEM[mode]}]
    for h in history[-40:]:
        role = h.get("role")
        text = str(h.get("text", ""))
        if role in ("user", "assistant") and text:
            msgs.append({"role": role, "content": text[:40000]})
    if attachment and msgs[-1]["role"] == "user":
        msgs[-1]["content"] = (f"File: {attachment.get('name')}\n```\n{attachment.get('text', '')[:60000]}\n```\n\n"
                               + msgs[-1]["content"])
    return msgs


def _ev(kind: str, **data) -> str:
    return json.dumps({"type": kind, **data}) + "\n"


def stream_chat(history: list[dict], mode: str = "auto", attachment: dict | None = None,
                choice: str = "auto") -> Iterator[str]:
    """Yield NDJSON lines: meta, token*, (thinking), done | error.

    choice: "auto" (local first), "local:<model>", "claude" (the user's Claude plan, via Claude Code),
    "cloud" (best free cloud model) or "cloud:<model id>"."""
    if not history or history[-1].get("role") != "user" or not str(history[-1].get("text", "")).strip():
        yield _ev("error", text="Type a message first.")
        return
    text = str(history[-1]["text"])
    settings = load_settings()
    if mode not in SYSTEM:
        mode = "code" if CODEY.search(text) else "chat"
    if choice == "claude":
        yield from _claude(history, mode, attachment)
        return
    if choice == "cloud" or choice.startswith("cloud:"):
        yield from _cloud(history, mode, attachment, choice[6:] or None)
        return
    installed = [m["name"] for m in installed_models()]
    if choice.startswith("local:") and choice[6:] in installed:
        model, why = choice[6:], "you picked it"
    else:
        model, mode, why = pick(text, mode, installed, settings)
    t0 = time.time()
    if model:
        big = settings.get("max_power") or mode == "research"
        body = {
            "model": model,
            "messages": _messages(history, mode, attachment),
            "stream": True,
            "keep_alive": "30m",
            # Same num_ctx as RUDY's other bots so the loaded model is shared, not reloaded (a reload costs
            # 3-10 s). Models too big for the GPU spill into RAM, where every CPU thread helps.
            "options": {"num_ctx": 16384, "num_predict": -1, "temperature": 0.3 if mode == "code" else 0.6},
        }
        if model.endswith(":32b"):
            body["options"] |= {"num_thread": THREADS, "num_ctx": 8192}
        elif big:
            body["options"]["num_ctx"] = 32768
        if THINKERS.match(model):
            body["think"] = mode == "research"
        elif model.startswith("qwen3.5"):
            body["think"] = False
        yield _ev("meta", model=model, mode=mode, why=why, where="local")
        n = 0
        try:
            with httpx.stream("POST", f"{OLLAMA}/api/chat", json=body, timeout=httpx.Timeout(600, connect=5),
                              trust_env=False) as r:
                if r.status_code != 200:
                    raise RuntimeError(f"Ollama HTTP {r.status_code}: {r.read()[:200]!r}")
                for line in r.iter_lines():
                    if not line:
                        continue
                    d = json.loads(line)
                    msg = d.get("message") or {}
                    if msg.get("thinking"):
                        yield _ev("thinking")
                    if msg.get("content"):
                        n += 1
                        yield _ev("token", text=msg["content"])
                    if d.get("done"):
                        secs = round(time.time() - t0, 1)
                        ev = d.get("eval_count") or n
                        dur = (d.get("eval_duration") or 0) / 1e9
                        yield _ev("done", seconds=secs, tokens=ev, tps=round(ev / dur, 1) if dur else None)
                        return
            yield _ev("done", seconds=round(time.time() - t0, 1), tokens=n)
            return
        except Exception as e:
            if n:  # part of an answer already reached the user: say it stopped, don't restart elsewhere
                yield _ev("error", text=f"The local model stopped early ({type(e).__name__}).")
                return
            local_error = f"{type(e).__name__}: {str(e)[:160]}"
    else:
        local_error = "no local models found (is Ollama running?)"
    # Cloud fallback: only when local failed, the user allows it, and the question isn't private.
    if settings.get("cloud_fallback") and not talk.is_private(text):
        yield from _cloud(history, mode, attachment, None, why=f"local failed ({local_error})")
        return
    yield _ev("error", text=f"I couldn't reach a model: {local_error}. Start Ollama and try again.")


def warm(choice: str = "auto", mode: str = "auto") -> dict:
    """Load the model the next message will most likely use onto the GPU (no answer, ~0 cost)."""
    installed = [m["name"] for m in installed_models()]
    if choice.startswith("local:") and choice[6:] in installed:
        model = choice[6:]
    elif choice == "auto":
        model = pick("hello", mode if mode in SYSTEM else "chat", installed, load_settings())[0]
    else:
        return {"warmed": None}
    if not model or any(m["name"] == model for m in loaded_models()):
        return {"warmed": model, "already": True}
    opts = {"num_ctx": 8192, "num_thread": THREADS} if model.endswith(":32b") else {"num_ctx": 16384}
    try:
        httpx.post(f"{OLLAMA}/api/generate", json={"model": model, "keep_alive": "30m", "options": opts},
                   timeout=120, trust_env=False)
    except Exception as e:
        return {"warmed": None, "error": type(e).__name__}
    return {"warmed": model}


# ── other models: Claude and the free cloud ──────────────────────────────────────────────────────────────
CLAUDE_EXE = Path(os.environ.get("RUDY_CLAUDE", Path.home() / ".local" / "bin" / "claude.exe"))
EMPTY_DIR = OPS / "claude-chat"


def _transcript(history: list[dict], attachment: dict | None) -> str:
    msgs = _messages(history, "chat", attachment)[1:]
    if len(msgs) == 1:
        return msgs[0]["content"]
    past = "\n\n".join(f"{'User' if m['role'] == 'user' else 'You (RUDY)'}: {m['content']}" for m in msgs[:-1])
    return f"Our conversation so far:\n\n{past}\n\nUser's new message:\n{msgs[-1]['content']}"


def _claude(history: list[dict], mode: str, attachment: dict | None) -> Iterator[str]:
    """Claude through the user's own Claude Code sign-in (their plan; no API key, no extra spend)."""
    if not CLAUDE_EXE.exists():
        yield _ev("error", text="Claude Code isn't installed on this PC, so Claude chat is unavailable.")
        return
    EMPTY_DIR.mkdir(parents=True, exist_ok=True)
    tools = "WebSearch,WebFetch" if mode == "research" else ""
    cmd = [str(CLAUDE_EXE), "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
           "--no-session-persistence", "--tools", tools, "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
           "--setting-sources", "", "--disable-slash-commands", "--system-prompt", SYSTEM[mode]]
    if tools:
        cmd += ["--allowedTools", tools]
    env = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC_")}
    t0 = time.time()
    yield _ev("meta", model="Claude", mode=mode, why="you picked Claude (your Claude plan)", where="claude")
    try:
        p = subprocess.Popen(cmd, cwd=EMPTY_DIR, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    except OSError as e:
        yield _ev("error", text=f"Couldn't start Claude ({e}).")
        return
    assert p.stdin and p.stdout
    p.stdin.write(_transcript(history, attachment).encode("utf-8"))
    p.stdin.close()
    got = False
    final = ""
    for raw in p.stdout:
        try:
            d = json.loads(raw)
        except ValueError:
            continue
        if d.get("type") == "stream_event":
            ev = d.get("event") or {}
            if ev.get("type") == "message_start":
                m = (ev.get("message") or {}).get("model")
                if m:
                    yield _ev("meta", model=m, mode=mode, why="you picked Claude (your Claude plan)", where="claude")
            delta = ev.get("delta") or {}
            if delta.get("type") == "text_delta" and delta.get("text"):
                got = True
                yield _ev("token", text=delta["text"])
            elif delta.get("type") == "thinking_delta":
                yield _ev("thinking")
        elif d.get("type") == "result":
            final = d.get("result") or ""
            if d.get("is_error"):
                p.wait()
                yield _ev("error", text=f"Claude: {final or d.get('subtype')}"[:400])
                return
    p.wait()
    if not got and final:
        yield _ev("token", text=final)
    if not got and not final:
        yield _ev("error", text="Claude didn't answer. Is Claude Code signed in? Open it once to sign in.")
        return
    yield _ev("done", seconds=round(time.time() - t0, 1))


def cloud_models() -> list[str]:
    from . import freecloud

    try:
        return list(dict.fromkeys(freecloud.FAMILY_MODELS["kimi"] + freecloud.FAMILY_MODELS["deepseek"]
                                  + freecloud.discovered()))[:16]
    except Exception:
        return []


def _cloud(history: list[dict], mode: str, attachment: dict | None, model: str | None,
           why: str = "you picked the free cloud") -> Iterator[str]:
    """Free cloud models through the local FreeLLMAPI gateway ($0), streamed; private text is redacted."""
    from . import freecloud
    from .premium import redact

    text = str(history[-1].get("text", ""))
    if talk.is_private(text):
        yield _ev("error", text="That looks private, so it stays on your PC. Pick Auto or a local model.")
        return
    try:
        if not freecloud.enabled():
            raise freecloud.FreeCloudUnavailable("free cloud is switched off")
        key = freecloud._key()
    except Exception as e:
        yield _ev("error", text=f"Free cloud isn't available right now ({e}).")
        return
    msgs = [{"role": m["role"], "content": redact(m["content"])} for m in _messages(history, mode, attachment)]
    order = [model] if model else freecloud.models_for("kimi" if mode == "code" else "deepseek")
    t0 = time.time()
    tried = []
    for m in order:
        try:
            with httpx.stream("POST", f"{freecloud.URL}/v1/chat/completions", trust_env=False,
                              timeout=httpx.Timeout(180, connect=5),
                              headers={"Authorization": f"Bearer {key}"},
                              json={"model": m, "messages": msgs, "stream": True, "max_tokens": 8000}) as r:
                if r.status_code != 200:
                    tried.append(f"{m} HTTP {r.status_code}")
                    continue
                started = False
                for line in r.iter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        d = json.loads(data)
                    except ValueError:
                        continue
                    piece = ((d.get("choices") or [{}])[0].get("delta") or {}).get("content")
                    if piece:
                        if not started:
                            started = True
                            yield _ev("meta", model=d.get("model") or m, mode=mode, why=why, where="cloud")
                        yield _ev("token", text=piece)
                if started:
                    yield _ev("done", seconds=round(time.time() - t0, 1))
                    return
                tried.append(f"{m} empty")
        except Exception as e:
            tried.append(f"{m} {type(e).__name__}")
    yield _ev("error", text="No free cloud model answered: " + "; ".join(tried)[:300])


def catalog() -> dict:
    """Every model the chat box can use, grouped for the picker."""
    return {"local": installed_models(), "claude": CLAUDE_EXE.exists(), "cloud": cloud_models(), "scores": scores()}


def scores() -> dict:
    """Measured results from the nightly scoreboard (30 checkable questions), for models it reached.
    The class cards show only these numbers, never made-up ratings."""
    try:
        board = json.loads((Path.home() / ".openjarvis" / "rudy" / "scoreboard.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out = {}
    for m in board.get("models", []):
        if m.get("reachable") and m.get("score") and m.get("median_s") is not None:
            out[m["model"]] = {"score": m["score"], "median_s": m["median_s"], "answered": m.get("answered"),
                               "tested_at": board.get("finished_at")}
    return out


# ── files ────────────────────────────────────────────────────────────────────────────────────────────────
HOME = Path.home()
ROOTS = [HOME / "Desktop", HOME / "Documents", HOME / "Downloads", HOME / "OneDrive" / "Desktop",
         HOME / "OneDrive" / "Documents"]
SKIP = {"node_modules", ".git", "__pycache__", ".venv", "AppData", ".obsidian", "site-packages", ".cache"}
TEXT = {".txt", ".md", ".py", ".js", ".ts", ".tsx", ".json", ".csv", ".html", ".css", ".yml", ".yaml", ".toml",
        ".ini", ".log", ".java", ".c", ".cpp", ".h", ".cs", ".go", ".rs", ".sql", ".xml", ".bat", ".ps1", ".sh"}


def roots() -> list[Path]:
    return [r for r in ROOTS if r.exists()]


def search_files(q: str, limit: int = 40, budget: float = 2.5) -> list[dict]:
    words = [w for w in q.lower().split() if w]
    out: list[dict] = []
    t0 = time.time()
    for root in roots():
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP and not d.startswith(".")]
            for f in filenames:
                low = f.lower()
                if words and not all(w in low for w in words):
                    continue
                p = Path(dirpath) / f
                try:
                    st = p.stat()
                except OSError:
                    continue
                out.append({"path": str(p), "name": f, "folder": str(Path(dirpath).relative_to(HOME)),
                            "kb": round(st.st_size / 1024), "modified": int(st.st_mtime),
                            "readable": p.suffix.lower() in TEXT and st.st_size < 2_000_000})
            if time.time() - t0 > budget:
                break
    out.sort(key=lambda r: -r["modified"])
    return out[:limit]


def read_file(path: str) -> dict:
    p = Path(path).resolve()
    if not any(p.is_relative_to(r.resolve()) for r in roots()):
        raise PermissionError("only files in Desktop, Documents or Downloads")
    if p.suffix.lower() not in TEXT:
        raise ValueError("RUDY can read text and code files")
    data = p.read_bytes()[:200_000]
    return {"name": p.name, "path": str(p), "text": data.decode("utf-8", errors="replace")}
