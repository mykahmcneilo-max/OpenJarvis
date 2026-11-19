"""RUDY canonical store: missions, steps, events, workers (one SQLite file).

Lives in its own data dir (``RUDY_HOME``, default ``~/.openjarvis-rudy``) so the
preview never touches live Jarvis data.
"""

from __future__ import annotations

import json
import os
import sqlite3
import time
import uuid
from contextlib import closing
from pathlib import Path
from typing import Any

SCHEMA = """
create table if not exists missions (
  id text primary key,
  idem_key text unique,            -- same request twice -> same mission
  playbook text not null,
  department text,
  worker text,
  status text not null,            -- queued|working|waiting|reviewing|blocked|done|cancelled
  input text,
  result text,
  step int not null default 0,     -- resume point
  attempts int not null default 0,
  budget_tokens int not null default 20000,
  used_tokens int not null default 0,
  owner text,                      -- runner holding the claim
  lease_until real,                -- claim expiry (crash recovery)
  tier_boost int not null default 0,
  created real, updated real
);
create table if not exists events (
  id integer primary key autoincrement,
  mission_id text, ts real, kind text, worker text, detail text
);
create index if not exists ev_m on events(mission_id, id);
"""

TERMINAL = {"done", "cancelled", "blocked"}


def database_path() -> Path:
    return Path(os.environ.get("RUDY_HOME", Path.home() / ".openjarvis-rudy")) / "rudy.db"


def home() -> Path:
    p = database_path().parent
    p.mkdir(parents=True, exist_ok=True)
    return p


class Store:
    def __init__(self, path: Path | None = None) -> None:
        self.path = path or home() / "rudy.db"
        self.db = sqlite3.connect(self.path, timeout=30, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("pragma journal_mode=wal")
        self.db.executescript(SCHEMA)
        cols = {r[1] for r in self.db.execute("pragma table_info(missions)")}
        for col, ddl in (
            ("owner", "text"),
            ("lease_until", "real"),
            ("tier_boost", "int not null default 0"),
        ):
            if col not in cols:  # migrate older preview DBs in place
                self.db.execute(f"alter table missions add column {col} {ddl}")

    # ---- claims: one runner per mission, recoverable after a crash ----
    def claim(self, mid: str, owner: str, lease_s: float = 180) -> bool:
        now = time.time()
        cur = self.db.execute(
            "update missions set owner=?, lease_until=? where id=? "
            "and status not in ('done','cancelled') "
            "and (owner is null or owner=? or lease_until<?)",
            (owner, now + lease_s, mid, owner, now),
        )
        return cur.rowcount == 1

    def release(self, mid: str, owner: str) -> None:
        self.db.execute(
            "update missions set owner=null, lease_until=null where id=? and owner=?",
            (mid, owner),
        )

    def update_owned(self, mid: str, owner: str, **f: Any) -> bool:
        """Checkpoint only while we hold the claim and the mission is not cancelled."""
        if "result" in f:
            f["result"] = json.dumps(f["result"])
        f["updated"] = time.time()
        f["lease_until"] = time.time() + 180
        cols = ",".join(f"{k}=?" for k in f)
        cur = self.db.execute(
            f"update missions set {cols} where id=? and owner=? and status!='cancelled'",
            (*f.values(), mid, owner),
        )
        return cur.rowcount == 1

    def create(
        self,
        playbook: str,
        inp: dict,
        *,
        idem_key: str | None = None,
        department: str = "",
        worker: str = "",
        budget_tokens: int = 20000,
    ) -> str:
        mid = uuid.uuid4().hex[:12]
        now = time.time()
        # Atomic: concurrent same-key creates resolve to one canonical row; only the
        # winner writes the 'queued' event.
        cur = self.db.execute(
            "insert or ignore into missions(id,idem_key,playbook,department,worker,status,input,created,updated,budget_tokens)"
            " values(?,?,?,?,?,'queued',?,?,?,?)",
            (
                mid,
                idem_key,
                playbook,
                department,
                worker,
                json.dumps(inp),
                now,
                now,
                budget_tokens,
            ),
        )
        if cur.rowcount == 0 and idem_key:
            return self.db.execute(
                "select id from missions where idem_key=?", (idem_key,)
            ).fetchone()["id"]
        self.event(mid, "queued", worker, {"playbook": playbook})
        return mid

    def get(self, mid: str) -> dict[str, Any]:
        r = self.db.execute("select * from missions where id=?", (mid,)).fetchone()
        if not r:
            raise KeyError(mid)
        d = dict(r)
        d["input"] = json.loads(d["input"] or "{}")
        d["result"] = json.loads(d["result"]) if d["result"] else None
        return d

    def update(self, mid: str, **f: Any) -> None:
        if "result" in f:
            f["result"] = json.dumps(f["result"])
        f["updated"] = time.time()
        cols = ",".join(f"{k}=?" for k in f)
        self.db.execute(f"update missions set {cols} where id=?", (*f.values(), mid))

    def event(self, mid: str, kind: str, worker: str = "", detail: Any = None) -> None:
        self.db.execute(
            "insert into events(mission_id,ts,kind,worker,detail) values(?,?,?,?,?)",
            (
                mid,
                time.time(),
                kind,
                worker,
                json.dumps(detail or {}, default=str)[:4000],
            ),
        )

    def events(
        self, mid: str | None = None, after: int = 0, limit: int = 500
    ) -> list[dict]:
        q = (
            "select * from events where id>?"
            + (" and mission_id=?" if mid else "")
            + " order by id limit ?"
        )
        args = (after, mid, limit) if mid else (after, limit)
        return [
            dict(r) | {"detail": json.loads(r["detail"])}
            for r in self.db.execute(q, args)
        ]

    def missions(self, status: str | None = None, limit: int = 200) -> list[dict]:
        q = "select id,playbook,department,worker,status,step,attempts,used_tokens,updated from missions"
        q += " where status=?" if status else ""
        q += " order by updated desc limit ?"
        return [
            dict(r) for r in self.db.execute(q, (status, limit) if status else (limit,))
        ]

    @staticmethod
    def read_missions(path: Path) -> list[dict]:
        """Read the entire mission list without initializing or migrating the store."""
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            db.row_factory = sqlite3.Row
            return [
                dict(row)
                for row in db.execute(
                    "select id,playbook,department,worker,status,step,used_tokens,updated "
                    "from missions order by updated desc"
                )
            ]
