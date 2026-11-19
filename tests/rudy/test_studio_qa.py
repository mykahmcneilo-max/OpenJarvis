"""Studio QA duties with a temporary vault and no live processes or network."""

from collections import Counter
from types import SimpleNamespace

import pytest

from openjarvis.rudy import company, org, studio


@pytest.fixture
def vault(tmp_path, monkeypatch):
    monkeypatch.setenv("RUDY_OPS", str(tmp_path / "ops"))
    monkeypatch.setenv("RUDY_VAULT", str(tmp_path / "vault"))
    monkeypatch.setenv("RUDY_WORKTREE", str(tmp_path / "checkout"))
    return tmp_path / "vault" / "Company"


def make_job(duty):
    return company.Job(next(seat for seat in org.seats() if seat["duty"] == duty), {})


def test_qa_roster():
    seats = org.seats()
    assert len(seats) == len({seat["id"] for seat in seats}) == 200
    assert Counter(
        (s["department"], s["role"], s["engine"], s["cadence_min"], s["duty"])
        for s in seats if s["duty"] in {"run_tests", "smoke", "attack_app"}
    ) == {
        ("QA", "Test Runner", "script", 30, "run_tests"): 1,
        ("QA", "Smoke Tester", "script", 15, "smoke"): 1,
        ("Security", "App Attacker", "premium:grok", 60, "attack_app"): 3,
    }
    counts = Counter(s["role"] for s in seats)
    assert [counts[role] for role in ("Study Aide", "Pathfinder", "Swarm Researcher")] == [4, 4, 7]
    assert {"run_tests", "smoke", "attack_app"} <= company.duties().keys()


def test_pytest_summary_and_deduplication(vault, monkeypatch):
    def fake_run(args, **kwargs):
        assert args == [
            studio.TEST_PYTHON, "-m", "pytest", "tests/rudy", "-q", "-p", "no:cacheprovider"
        ]
        assert kwargs["cwd"] == studio.TEST_WORKTREE
        assert kwargs["env"]["PYTHONPATH"] == "src"
        assert kwargs["timeout"] == 300
        assert kwargs["creationflags"] == getattr(studio.subprocess, "CREATE_NO_WINDOW", 0)
        return SimpleNamespace(
            returncode=1,
            stdout=(
                "FAILED tests/rudy/test_a.py::test_first - failure detail\n"
                "FAILED tests/rudy/test_a.py::test_second - failure detail\n"
                "ERROR tests\\rudy\\test_b.py - collection error\n"
                "2 failed, 1 passed, 1 error in 1.23s\n"
            ),
            stderr="",
        )

    monkeypatch.setattr(studio.subprocess, "run", fake_run)
    job = make_job("run_tests")
    for _ in range(2):
        studio.duty_run_tests(job)
    tickets = company.tickets()
    assert [t["title"] for t in tickets] == [
        "Fix failing test tests/rudy/test_a.py", "Fix failing test tests/rudy/test_b.py"
    ]
    assert all(t["squad"] == "agents" and t["kind"] == "code" for t in tickets)
    assert all(len(t["acceptance"]) == 3 for t in tickets)
    log = (vault / "Test Runs.md").read_text(encoding="utf-8")
    assert "2 failed, 1 passed, 1 error in 1.23s" in log
    assert "failure detail" not in log


def test_pytest_timeout(vault, monkeypatch):
    def timeout(args, **kwargs):
        raise studio.subprocess.TimeoutExpired(args, kwargs["timeout"])

    monkeypatch.setattr(studio.subprocess, "run", timeout)
    studio.duty_run_tests(make_job("run_tests"))
    assert "300 seconds" in (vault / "Test Runs.md").read_text(encoding="utf-8")
    assert not company.tickets()


def test_smoke_only_tickets_pass_to_fail(vault, monkeypatch):
    statuses = dict.fromkeys(studio.SMOKE_PATHS, 200)
    statuses["/api/health"] = 503
    running = True

    def tasklist(args, **kwargs):
        assert args[0] == "tasklist"
        return SimpleNamespace(stdout='"RUDY Command.exe","123"\n' if running else "")

    monkeypatch.setattr(studio, "_local_http", lambda path: (statuses[path], {}, 12))
    monkeypatch.setattr(studio.subprocess, "run", tasklist)
    job = make_job("smoke")
    state = {}
    company.run_seat(job.seat, state)
    assert not company.tickets()
    statuses["/api/studio"] = None
    running = False
    company.run_seat(job.seat, state)
    company.run_seat(job.seat, state)
    assert {t["title"] for t in company.tickets()} == {
        "Restore RUDY smoke check /api/studio", "Restore RUDY smoke check RUDY Command.exe"
    }
    assert state[job.seat["id"]]["smoke_results"]["/api/studio"] is False
    log = (vault / "Smoke.md").read_text(encoding="utf-8")
    assert "/api/health: 503 (12 ms)" in log
    assert "RUDY Command.exe: not running" in log


def test_security_checks_and_rotating_review(vault, monkeypatch):
    requests = []
    reviews = []
    for target in studio.SECURITY_FILES[:2]:
        path = company.worktree() / target
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("source excerpt", encoding="utf-8")

    class FakeHTTP:
        def __init__(self, host, port, *, timeout):
            assert (host, port, timeout) == ("127.0.0.1", 8765, 8)

        def request(self, method, path, *, body, headers):
            requests.append((method, path, body, headers))
            self.status = 200
            self.headers = []
            if headers.get("Origin"):
                self.headers = [("Access-Control-Allow-Origin", "*")]
            if headers.get("Host") or method == "POST":
                self.status = 403
            if path == "/api/__rudy_qa_missing__":
                self.status = 404

        def getresponse(self):
            return self

        def getheaders(self):
            return self.headers

        def __enter__(self):
            return self

        def __exit__(self, *_exc):
            pass

        def close(self):
            pass

    def fake_chat(prompt, *, loopback_only, **_kwargs):
        assert loopback_only
        reviews.append(prompt.split("CONTEXT:\n")[1].splitlines()[0])
        return {"text": (
            '{"findings":['
            '{"severity":"medium","title":"Review finding","evidence":"evidence","fix":"fix"},'
            '{"severity":"low","title":"Skip me","evidence":"evidence","fix":"fix"}]}'
        )}

    def forbid_premium(*_args, **_kwargs):
        pytest.fail("Security review must not use the premium transport")

    monkeypatch.setattr(studio.http.client, "HTTPConnection", FakeHTTP)
    monkeypatch.setattr(company, "CHAT", fake_chat)
    monkeypatch.setattr(company, "PREMIUM", forbid_premium)
    job = make_job("attack_app")
    studio.duty_attack_app(job)
    studio.duty_attack_app(job)
    assert reviews == list(studio.SECURITY_FILES[:2])
    assert requests[:4] == [
        ("GET", "/api/report", None, {"Origin": "https://evil.example"}),
        ("GET", "/api/report", None, {"Host": "evil.example"}),
        ("POST", "/api/missions", "{}", {"Content-Type": "application/json"}),
        ("GET", "/api/__rudy_qa_missing__", None, {}),
    ]
    tickets = company.tickets()
    assert {t["title"] for t in tickets} == {
        "SECURITY: Reject foreign CORS access",
        "SECURITY: server.py: Review finding",
        "SECURITY: report.py: Review finding",
    }
    assert all(t["kind"] == "code" and t["squad"] == "platform" for t in tickets)
    log = (vault / "Attack Log.md").read_text(encoding="utf-8")
    assert "Require token on mission POST: pass (HTTP 403)" in log
    assert "Skip me" not in log
