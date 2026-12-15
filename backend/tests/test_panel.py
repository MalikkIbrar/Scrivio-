"""Panel + queue hardening: re-queue after worker death, no double claim, rate limits (fakeredis, no real Redis needed)."""
import threading
import time
from unittest.mock import MagicMock, patch

import fakeredis
import pytest

from backend.services import panel
from backend.services.panel import PanelStore


@pytest.fixture
def store():
    s = PanelStore(fakeredis.FakeRedis())
    panel.set_store(s)
    yield s
    panel.set_store(None)


def _age_heartbeat(store, wid, seconds):
    store.r.hset(store._wkey(wid), "last_heartbeat", time.time() - seconds)


def test_only_one_worker_can_claim_a_job(store):
    store.enqueue("p1", "Paper", "tasks.generate_paper", ["p1", {}])
    for i in range(6):
        store.register_worker(f"w{i}")
    wins, barrier = [], threading.Barrier(6)

    def go(i):
        barrier.wait()
        if store.claim("p1", f"w{i}"):
            wins.append(i)
    ts = [threading.Thread(target=go, args=(i,)) for i in range(6)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(wins) == 1


def test_dead_worker_job_is_requeued_resent_and_claimed_by_another(store):
    store.enqueue("p1", "Paper", "tasks.generate_paper", ["p1", {"topic": "t"}])
    store.register_worker("w1")
    store.register_worker("w2")
    assert store.claim("p1", "w1")
    _age_heartbeat(store, "w1", panel.DEAD_AFTER_S + 1)          # kill -9: heartbeats stop
    # the Panel already shows it as stopped, before the reaper has even run
    assert {w["id"]: w["state"] for w in store.snapshot()["workers"]}["w1"] == "stopped"
    resent = []
    assert store.reap(resend=resent.append) == [("p1", "waiting")]
    job = store.get_job("p1")
    assert job["state"] == "waiting" and job["attempts"] == "1" and job["worker_id"] == ""
    assert len(resent) == 1 and resent[0]["task"] == "tasks.generate_paper"
    assert store.claim("p1", "w2")                               # another worker picks it up
    assert store.complete("p1", "w1", "late result from the dead worker") is False   # fenced out
    assert store.complete("p1", "w2", "done") and store.get_job("p1")["state"] == "done"


def test_duplicate_delivery_for_held_or_finished_job_is_dropped(store):
    store.enqueue("p1", "Paper", "t", [])
    store.register_worker("w1"); store.register_worker("w2")
    assert store.claim("p1", "w1")
    assert store.claim("p1", "w2") is False                      # redelivered message while w1 is alive
    store.complete("p1", "w1", "ok")
    assert store.claim("p1", "w2") is False                      # already done


def test_three_deaths_fail_the_job_with_alert(store):
    store.enqueue("p1", "Paper", "t", ["p1"])
    failed = []
    for n in range(panel.MAX_ATTEMPTS):
        store.register_worker(f"w{n}")
        assert store.claim("p1", f"w{n}")
        _age_heartbeat(store, f"w{n}", 60)
        store.reap(resend=lambda j: None, on_failed=failed.append)
    job = store.get_job("p1")
    assert job["state"] == "failed" and int(job["attempts"]) == panel.MAX_ATTEMPTS
    assert failed and "failed after 3 attempts" in failed[0]["error"]
    assert any(e["kind"] == "job_failed" for e in store.snapshot()["events"])


def test_live_worker_is_never_reaped(store):
    store.enqueue("p1", "Paper", "t", [])
    store.register_worker("w1")
    store.claim("p1", "w1")
    store.heartbeat("w1")
    assert store.reap(resend=lambda j: None) == []
    assert store.get_job("p1")["state"] == "in_progress"


def test_groq_429_marks_worker_rate_limited_with_reset_time(store, monkeypatch):
    monkeypatch.setenv("PANEL_WORKER_ID", "w1")
    store.register_worker("w1")
    panel.note_rate_limit("Groq", RuntimeError("Error code: 429 - Rate limit reached ... Please try again in 1m30s."))
    w = {x["id"]: x for x in store.snapshot()["workers"]}["w1"]
    assert w["state"] == "rate_limited"
    assert 80 < w["rate_limit_reset_at"] - time.time() < 100
    panel.note_rate_limit("DeepSeek", ValueError("some unrelated error"))      # ignored
    assert {x["id"]: x for x in store.snapshot()["workers"]}["w1"]["state"] == "rate_limited"


def test_rate_limit_window_over_returns_to_normal(store):
    store.register_worker("w1")
    store.mark_rate_limited("w1", time.time() - 1, "Groq")
    assert store.snapshot()["workers"][0]["state"] == "idle"


def test_task_rate_limited_requeues_without_failure_or_attempt(store, monkeypatch):
    from backend.tasks import paper_tasks
    monkeypatch.setenv("PANEL_WORKER_ID", "w1")
    store.register_worker("w1")
    store.enqueue("p1", "Paper", "tasks.generate_paper", ["p1", {"topic": "t"}])

    async def boom(*a, **k):
        raise RuntimeError("429 Too Many Requests, try again in 30s")
    sent = []
    with patch.object(paper_tasks, "_run_pipeline", boom), patch.object(paper_tasks, "_publish"), \
         patch("sqlalchemy.create_engine"), patch("sqlalchemy.orm.sessionmaker", return_value=MagicMock()), \
         patch("backend.tasks.panel_worker.resend", lambda job, countdown=0: sent.append(countdown)):
        paper_tasks.generate_paper_task.run("p1", {"topic": "t"})
    job = store.get_job("p1")
    assert job["state"] == "waiting" and job["attempts"] == "0"       # not failed, no attempt burned
    assert sent and 20 < sent[0] < 40                                  # re-sent for when the window reopens
    assert store.snapshot()["workers"][0]["state"] == "rate_limited"


def test_task_drops_duplicate_delivery(store, monkeypatch):
    from backend.tasks import paper_tasks
    monkeypatch.setenv("PANEL_WORKER_ID", "w2")
    store.register_worker("w1"); store.register_worker("w2")
    store.enqueue("p1", "Paper", "t", [])
    store.claim("p1", "w1")
    ran = []
    with patch.object(paper_tasks, "_run_pipeline", lambda *a, **k: ran.append(1)):
        paper_tasks.generate_paper_task.run("p1", {"topic": "t"})
    assert ran == []


def test_celery_is_configured_to_redeliver_after_worker_loss():
    from backend.tasks.celery_app import celery_app
    c = celery_app.conf
    assert c.task_acks_late and c.task_reject_on_worker_lost
    assert c.task_time_limit and c.task_soft_time_limit and c.task_soft_time_limit < c.task_time_limit
    assert c.broker_transport_options["visibility_timeout"] > c.task_time_limit


def test_status_endpoint_matches_contract(store, test_client):
    store.register_worker("w1")
    store.enqueue("p1", "Paper", "t", [])
    body = test_client.get("/api/panel/status").json()
    assert set(body) == {"workers", "jobs", "events"}
    assert set(body["workers"][0]) == {"id", "type", "state", "current_job_id", "last_heartbeat", "rate_limit_reset_at"}
    assert set(body["jobs"][0]) == {"id", "title", "state", "worker_id", "claimed_at", "attempts", "result_summary", "error"}
