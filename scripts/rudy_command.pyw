"""RUDY Command launcher (double-click; the Desktop shortcut runs this).

Starts what RUDY needs if it isn't running yet (local models, the RUDY server, the free cloud gateway),
then opens RUDY Command in its own app window. Safe to run again: it reuses whatever is already up.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HOME = Path.home()
REPO = Path(__file__).resolve().parents[1]
OPS = HOME / ".openjarvis" / "rudy"
PYW = Path(r"C:\Users\Uoza\OpenJarvis\.venv\Scripts\pythonw.exe")
PY = PYW.with_name("python.exe")
OLLAMA_APP = HOME / "AppData" / "Local" / "Programs" / "Ollama" / "ollama app.exe"
EDGE = [Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe")]
URL = "http://127.0.0.1:8765"
HIDDEN = 0x08000000 | 0x00000200  # no window, own process group


def up(url: str, timeout: float = 1.5) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.status < 500
    except Exception:
        return False


def port_open(port: int) -> bool:
    import socket

    with socket.socket() as s:
        s.settimeout(0.4)
        return s.connect_ex(("127.0.0.1", port)) == 0


def log(msg: str) -> None:
    OPS.mkdir(parents=True, exist_ok=True)
    with (OPS / "command-launcher.log").open("a", encoding="utf-8") as f:
        f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}\n")


def main() -> None:
    if not up("http://127.0.0.1:11434/api/tags") and OLLAMA_APP.exists():
        log("starting Ollama")
        subprocess.Popen([str(OLLAMA_APP)], creationflags=HIDDEN)
    # Texting RUDY from the phone needs Jarvis (:8000), the webhook gate (:8001) and the tunnel; the
    # usual start script brings up whichever is missing and leaves running pieces alone.
    stack = HOME / ".openjarvis" / "start-jarvis.ps1"
    if stack.exists() and not (up("http://127.0.0.1:8000/health") and up("http://127.0.0.1:4040/api/tunnels", 0.5)
                               and port_open(8001)):
        log("starting the texting pieces (start-jarvis.ps1)")
        subprocess.Popen(["powershell.exe", "-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass",
                          "-File", str(stack)], creationflags=HIDDEN)
    if not up(f"{URL}/app/"):
        log("starting RUDY server")
        env = os.environ | {"PYTHONPATH": str(REPO / "src")}
        out = (OPS / "command-server.log").open("a", encoding="utf-8")
        subprocess.Popen([str(PYW if PYW.exists() else sys.executable), "-m", "openjarvis.rudy.server"], cwd=REPO,
                         env=env, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, creationflags=HIDDEN)
    # Free cloud models (optional): start their local gateway in the background, never wait for it.
    gateway = OPS / "claude-rudy.py"
    if gateway.exists() and not up("http://127.0.0.1:31416/health", 0.5):
        subprocess.Popen([str(PY), str(gateway), "--check-gateway"], cwd=OPS, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=HIDDEN)
    for _ in range(60):
        if up(f"{URL}/app/", 1):
            break
        time.sleep(0.25)
    else:
        log("RUDY server did not answer within 15 s; see command-server.log")
    edge = next((e for e in EDGE if e.exists()), None)
    if edge:
        subprocess.Popen([str(edge), f"--app={URL}/app/", f"--user-data-dir={OPS / 'command-window'}",
                          "--window-size=1440,920", "--no-first-run", "--disable-features=Translate"],
                         creationflags=0x00000200)
    else:
        os.startfile(f"{URL}/app/")  # noqa: S606


if __name__ == "__main__":
    main()
