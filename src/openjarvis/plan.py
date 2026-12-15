"""Parse and validate worker plans shared by Conductor and RUDY."""

from __future__ import annotations

import ast
import json
import re
from typing import Any, Optional

def _strip_fences(s: str) -> str:
    s = s.strip()
    if s.startswith("```"):
        first_nl = s.find("\n")
        if first_nl != -1:
            s = s[first_nl + 1 :]
        if s.endswith("```"):
            s = s[:-3]
        s = s.strip()
    return s


def _try_json(s: str):
    try:
        return json.loads(s)
    except Exception:
        return None


def _try_literal(s: str):
    """Fallback for the paper's literal Python-list output style."""
    out = {}
    for key in ("model_id", "subtasks", "access_list"):
        m = re.search(rf"{key}\s*=\s*(\[[^\]]*\](?:\s*\+\s*\[[^\]]*\])*)", s, re.DOTALL)
        if not m:
            return None
        try:
            out[key] = ast.literal_eval(m.group(1))
        except Exception:
            return None
    return out


def validate_plan(plan: Any, n_workers: int) -> Optional[str]:
    if not isinstance(plan, dict):
        return "plan is not a dict"
    for k in ("model_id", "subtasks", "access_list"):
        if k not in plan:
            return f"missing key {k!r}"
    mi, st, al = plan["model_id"], plan["subtasks"], plan["access_list"]
    if not (isinstance(mi, list) and isinstance(st, list) and isinstance(al, list)):
        return "fields must be lists"
    if not (len(mi) == len(st) == len(al)):
        return f"unequal lengths: {len(mi)}/{len(st)}/{len(al)}"
    if not (1 <= len(mi) <= 5):
        return f"need 1..5 steps, got {len(mi)}"
    for i, m in enumerate(mi):
        if not isinstance(m, int) or not (0 <= m < n_workers):
            return f"model_id[{i}]={m!r} out of range 0..{n_workers - 1}"
    for i, s in enumerate(st):
        if not isinstance(s, str) or not s.strip():
            return f"subtasks[{i}] must be non-empty string"
    for i, a in enumerate(al):
        if a == "all":
            continue
        if not isinstance(a, list):
            return f'access_list[{i}] must be list or "all"'
        for j in a:
            if not isinstance(j, int) or not (0 <= j < i):
                return f"access_list[{i}] has bad ref {j!r}"
    return None


def parse_plan(text: str, n_workers: int):
    s = _strip_fences(text)
    for candidate in (_try_json(s), _try_literal(s)):
        if candidate is None:
            continue
        err = validate_plan(candidate, n_workers)
        if err is None:
            return candidate, None
    return None, "could not parse a valid plan"
