"""Register daemon state only after Uvicorn has opened its listening socket."""

from __future__ import annotations

import faulthandler
import os
import socket
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

import uvicorn

from openjarvis.cli.daemon_cmd import clear_server_state, record_server_state


class DaemonServer(uvicorn.Server):
    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets=sockets)
        if not self.started:
            return
        listener = next(
            sock for server in self.servers for sock in (server.sockets or [])
        )
        host, port = listener.getsockname()[:2]
        try:
            record_server_state(os.getpid(), host, port)
        except Exception:
            # A second supervised server must not take over an existing live
            # daemon's entry. Close this listener and its application cleanly.
            await self.shutdown(sockets=sockets)
            raise


def start_hang_watchdog(
    host: str,
    port: int,
    log_path: Path | None = None,
    *,
    interval: float = 30.0,
    timeout: float = 15.0,
    cooldown: float = 300.0,
) -> threading.Thread:
    """Dump every thread's stack to a log when ``/health`` stops answering.

    Also arms ``faulthandler`` so fatal crashes leave a traceback. Evidence
    for "server alive but frozen" restarts by the external watch officer.
    """
    path = log_path or (Path.home() / ".openjarvis" / "logs" / "serve-hang.log")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        fh = open(path, "a", buffering=1, encoding="utf-8")  # noqa: SIM115
        faulthandler.enable(file=fh, all_threads=True)
    except OSError:
        fh = None

    def _loop() -> None:
        url = f"http://{'127.0.0.1' if host in ('0.0.0.0', '') else host}:{port}/health"
        last_dump = 0.0
        while True:
            time.sleep(interval)
            try:
                with urllib.request.urlopen(url, timeout=timeout):
                    continue
            except Exception as exc:  # noqa: BLE001
                err = f"{type(exc).__name__}: {exc}"
            now = time.time()
            if fh is None or now - last_dump < cooldown:
                continue
            last_dump = now
            stamp = time.strftime("%Y-%m-%d %H:%M:%S")
            fh.write(f"\n=== {stamp} pid={os.getpid()} /health failed ({err}) ===\n")
            faulthandler.dump_traceback(file=fh, all_threads=True)
            fh.flush()

    t = threading.Thread(target=_loop, name="hang-watchdog", daemon=True)
    t.start()
    return t


def run_server(app: Any, *, host: str, port: int, log_level: str = "info") -> None:
    server = DaemonServer(
        uvicorn.Config(app, host=host, port=port, log_level=log_level)
    )
    start_hang_watchdog(host, port)
    try:
        server.run()
    finally:
        # Includes startup failure: remove a parent-created pending entry, but
        # never an entry belonging to a different server process.
        clear_server_state(os.getpid())
