"""Panel state store (Redis): worker heartbeats, job leases, event feed, rate-limit marks.

This is the Scrivio side of the shared Panel contract (same shape as Foreman):

    {workers: [{id,type,state,current_job_id,last_heartbeat,rate_limit_reset_at}],
     jobs:    [{id,title,state,worker_id,claimed_at,attempts,result_summary,error}],
     events:  [latest 50]}

Everything is derived from live data: a worker is ``stopped`` the moment its heartbeat is older
than ``DEAD_AFTER_S``; a job's ``worker_id`` is the worker that really holds the lease.

Job life cycle:  waiting -> in_progress -> done | failed
  * the Celery task claims the job atomically (a duplicate message for a job someone else holds is dropped)
  * the reaper returns a dead worker's job to ``waiting`` (attempts+1) and re-sends it; after
    ``MAX_ATTEMPTS`` the job is ``failed`` with a report.
  * a 429 from Groq/DeepSeek marks the worker ``rate_limited`` with a reset time (no attempt burned).
"""

from __future__ import annotations

import json
import os
import re
import socket
import time
import uuid
from typing import Any, Callable, Optional

import redis

DEAD_AFTER_S = float(os.environ.get("PANEL_DEAD_AFTER_S", 6))
HEARTBEAT_S = float(os.environ.get("PANEL_HEARTBEAT_S", 2))
STUCK_AFTER_S = float(os.environ.get("PANEL_STUCK_AFTER_S", 600))
MAX_ATTEMPTS = int(os.environ.get("PANEL_MAX_ATTEMPTS", 3))
WORKER_TTL_S = 600  # a stopped worker stays visible for 10 minutes

WORKERS_KEY, JOBS_KEY, EVENTS_KEY, SEQ_KEY = "panel:workers", "panel:jobs", "panel:events", "panel:seq"


def worker_identity() -> str:
    """Stable id of this worker process (set once by the Celery worker_init signal)."""
    return os.environ.get("PANEL_WORKER_ID") or f"{socket.gethostname()}-{os.getpid()}"


class PanelStore:
    def __init__(self, client: redis.Redis):
        self.r = client

    # ── events ────────────────────────────────────────────────────────────
    def event(self, kind: str, message: str, *, level: str = "info", worker_id: str = "", job_id: str = "") -> None:
        eid = self.r.incr(SEQ_KEY)
        self.r.lpush(EVENTS_KEY, json.dumps({"id": eid, "ts": time.time(), "level": level, "kind": kind,
                                             "worker_id": worker_id or None, "job_id": job_id or None, "message": message}))
        self.r.ltrim(EVENTS_KEY, 0, 199)

    # ── workers ───────────────────────────────────────────────────────────
    def _wkey(self, wid: str) -> str:
        return f"panel:worker:{wid}"

    def register_worker(self, wid: str, wtype: str = "celery", pid: Optional[int] = None) -> None:
        now = time.time()
        self.r.hset(self._wkey(wid), mapping={
            "id": wid, "type": wtype, "pid": pid or os.getpid(), "state": "idle", "current_job_id": "",
            "last_heartbeat": now, "last_progress_at": now, "rate_limit_reset_at": "", "started_at": now})
        self.r.expire(self._wkey(wid), WORKER_TTL_S)
        self.r.sadd(WORKERS_KEY, wid)
        self.event("worker_started", f"Worker {wid} started", worker_id=wid)

    def heartbeat(self, wid: str) -> None:
        if self.r.exists(self._wkey(wid)):
            self.r.hset(self._wkey(wid), "last_heartbeat", time.time())
            self.r.expire(self._wkey(wid), WORKER_TTL_S)

    def mark_stopped(self, wid: str, reason: str) -> None:
        self.r.hset(self._wkey(wid), mapping={"state": "stopped", "current_job_id": ""})
        self.event("worker_stopped", f"Worker {wid} stopped ({reason})", level="error", worker_id=wid)

    def progress(self, wid: str) -> None:
        self.r.hset(self._wkey(wid), "last_progress_at", time.time())

    def mark_rate_limited(self, wid: str, reset_at: float, provider: str) -> None:
        if self.r.hget(self._wkey(wid), "state") == b"rate_limited" and float(self.r.hget(self._wkey(wid), "rate_limit_reset_at") or 0) >= reset_at:
            return
        self.r.hset(self._wkey(wid), mapping={"state": "rate_limited", "rate_limit_reset_at": reset_at})
        self.event("rate_limited", f"{wid}: {provider} returned 429; retry after "
                   f"{time.strftime('%H:%M:%S', time.localtime(reset_at))}", level="warn", worker_id=wid)

    def get_worker(self, wid: str) -> Optional[dict]:
        h = self.r.hgetall(self._wkey(wid))
        return {k.decode(): v.decode() for k, v in h.items()} if h else None

    # ── jobs ──────────────────────────────────────────────────────────────
    def _jkey(self, jid: str) -> str:
        return f"panel:job:{jid}"

    def enqueue(self, job_id: str, title: str, task: str, args: list, kind: str = "paper") -> None:
        self.r.hset(self._jkey(job_id), mapping={
            "id": job_id, "title": title, "kind": kind, "state": "waiting", "worker_id": "", "claimed_at": "",
            "attempts": 0, "result_summary": "", "error": "", "task": task, "args": json.dumps(args),
            "created_at": time.time()})
        self.r.zadd(JOBS_KEY, {job_id: time.time()})
        self.event("job_enqueued", f"Job '{title}' queued", job_id=job_id)

    def get_job(self, jid: str) -> Optional[dict]:
        h = self.r.hgetall(self._jkey(jid))
        return {k.decode(): v.decode() for k, v in h.items()} if h else None

    def claim(self, job_id: str, wid: str, title: str = "") -> bool:
        """Atomic lease. False => somebody else holds / finished it: the caller must drop the message."""
        key = self._jkey(job_id)
        with self.r.pipeline() as p:
            while True:
                try:
                    p.watch(key)
                    state = (p.hget(key, "state") or b"").decode()
                    if state in ("in_progress", "done", "failed"):
                        p.unwatch()
                        return False
                    p.multi()
                    if not state:  # legacy message created before the Panel existed
                        p.hset(key, mapping={"id": job_id, "title": title or job_id, "kind": "paper", "attempts": 0,
                                             "result_summary": "", "error": "", "created_at": time.time()})
                        p.zadd(JOBS_KEY, {job_id: time.time()})
                    p.hset(key, mapping={"state": "in_progress", "worker_id": wid, "claimed_at": time.time()})
                    p.hset(self._wkey(wid), mapping={"state": "working", "current_job_id": job_id,
                                                      "last_progress_at": time.time(), "rate_limit_reset_at": ""})
                    p.execute()
                    break
                except redis.WatchError:
                    continue
        j = self.get_job(job_id) or {}
        self.event("job_claimed", f"{wid} claimed '{j.get('title', job_id)}' (attempt {int(j.get('attempts', 0)) + 1}/{MAX_ATTEMPTS})",
                   worker_id=wid, job_id=job_id)
        return True

    def _held_by(self, job_id: str, wid: str) -> bool:
        return (self.r.hget(self._jkey(job_id), "state") == b"in_progress"
                and (self.r.hget(self._jkey(job_id), "worker_id") or b"").decode() == wid)

    def complete(self, job_id: str, wid: str, summary: str) -> bool:
        if not self._held_by(job_id, wid):
            return False  # lease was taken away: never double-complete
        self.r.hset(self._jkey(job_id), mapping={"state": "done", "result_summary": summary, "error": ""})
        self.r.hset(self._wkey(wid), mapping={"state": "idle", "current_job_id": ""})
        self.event("job_done", f"{wid} finished: {summary[:120]}", worker_id=wid, job_id=job_id)
        return True

    def fail(self, job_id: str, wid: str, error: str) -> bool:
        if not self._held_by(job_id, wid):
            return False
        self.r.hset(self._jkey(job_id), mapping={"state": "failed", "error": error[:2000]})
        self.r.hset(self._wkey(wid), mapping={"state": "idle", "current_job_id": ""})
        self.event("job_failed", f"Job failed on {wid}: {error[:120]}", level="error", worker_id=wid, job_id=job_id)
        return True

    def release_rate_limited(self, job_id: str, wid: str, reset_at: float) -> bool:
        """Back to waiting WITHOUT burning an attempt; the caller re-sends the task for reset_at."""
        if not self._held_by(job_id, wid):
            return False
        self.r.hset(self._jkey(job_id), mapping={"state": "waiting", "worker_id": "", "claimed_at": ""})
        self.mark_rate_limited(wid, reset_at, "model API")
        self.r.hset(self._wkey(wid), "current_job_id", "")
        return True

    # ── recovery (run by the reaper in the API process) ───────────────────
    def is_dead(self, wid: str, now: Optional[float] = None) -> bool:
        w = self.get_worker(wid)
        if not w:
            return True
        return (now or time.time()) - float(w.get("last_heartbeat") or 0) > DEAD_AFTER_S

    def reap(self, resend: Callable[[dict], Any], on_failed: Optional[Callable[[dict], Any]] = None) -> list[tuple[str, str]]:
        """Return in-progress jobs of dead workers to the queue (attempts+1) and re-send them.

        ``resend(job)`` publishes a fresh Celery message. Returns [(job_id, new_state)].
        """
        out: list[tuple[str, str]] = []
        for jid in [x.decode() for x in self.r.zrange(JOBS_KEY, 0, -1)]:
            job = self.get_job(jid)
            if not job or job["state"] != "in_progress":
                continue
            wid = job["worker_id"]
            if not self.is_dead(wid):
                continue
            if (self.get_worker(wid) or {}).get("state") != "stopped":
                self.mark_stopped(wid, "heartbeat lost")
            attempts = int(job["attempts"]) + 1
            if attempts >= MAX_ATTEMPTS:
                report = f"Job '{job['title']}' failed after {attempts} attempts; last worker {wid} died. Work already saved is kept."
                self.r.hset(self._jkey(jid), mapping={"state": "failed", "attempts": attempts, "error": report})
                self.event("job_failed", f"ALERT: {report}", level="error", worker_id=wid, job_id=jid)
                out.append((jid, "failed"))
                if on_failed:
                    on_failed({**job, "attempts": attempts, "error": report})
            else:
                self.r.hset(self._jkey(jid), mapping={"state": "waiting", "worker_id": "", "claimed_at": "",
                                                       "attempts": attempts, "error": f"worker {wid} died"})
                self.event("job_requeued", f"Job '{job['title']}' back to waiting (worker {wid} died); attempts={attempts}/{MAX_ATTEMPTS}",
                           level="warn", worker_id=wid, job_id=jid)
                resend(self.get_job(jid))
                out.append((jid, "waiting"))
        return out

    # ── read side ─────────────────────────────────────────────────────────
    def snapshot(self) -> dict:
        now = time.time()
        workers = []
        for raw in sorted(self.r.smembers(WORKERS_KEY)):
            w = self.get_worker(raw.decode())
            if not w:
                self.r.srem(WORKERS_KEY, raw)
                continue
            state = w.get("state", "idle")
            hb = float(w.get("last_heartbeat") or 0)
            reset = float(w["rate_limit_reset_at"]) if w.get("rate_limit_reset_at") else None
            if state != "stopped" and now - hb > DEAD_AFTER_S:
                state = "stopped"
            elif state == "rate_limited" and reset and reset < now:
                state = "working" if w.get("current_job_id") else "idle"
            elif state == "working" and now - float(w.get("last_progress_at") or now) > STUCK_AFTER_S:
                state = "stuck"
            workers.append({"id": w["id"], "type": w.get("type", "celery"), "state": state,
                            "current_job_id": w.get("current_job_id") or None, "last_heartbeat": hb,
                            "rate_limit_reset_at": reset if state == "rate_limited" else None})
        jobs = []
        for raw in self.r.zrevrange(JOBS_KEY, 0, 199):
            j = self.get_job(raw.decode())
            if j:
                jobs.append({"id": j["id"], "title": j.get("title", ""), "state": j["state"], "worker_id": j.get("worker_id") or None,
                             "claimed_at": float(j["claimed_at"]) if j.get("claimed_at") else None,
                             "attempts": int(j.get("attempts") or 0), "result_summary": j.get("result_summary") or None,
                             "error": j.get("error") or None})
        events = [json.loads(e) for e in self.r.lrange(EVENTS_KEY, 0, 49)][::-1]
        return {"workers": workers, "jobs": jobs, "events": events}

    def version(self) -> str:
        """Cheap change detector for SSE: event counter + worker states."""
        snap = [(w["id"], w["state"], w["current_job_id"]) for w in self.snapshot()["workers"]]
        return f"{(self.r.get(SEQ_KEY) or b'0').decode()}|{snap}"


# ── rate-limit parsing + the hook agents call when Groq/DeepSeek answer 429 ────────────────────────
def parse_reset_seconds(text: str) -> Optional[float]:
    t = text.lower()
    m = re.search(r"retry[- ]after\W{0,3}(\d+(?:\.\d+)?)", t)
    if m:
        return float(m.group(1))
    m = re.search(r"(?:try again|retry|reset)[^0-9]{0,20}(?:(\d+)\s*m(?:in\w*)?)?\s*(\d+(?:\.\d+)?)\s*s", t)
    if m:
        return float(m.group(1) or 0) * 60 + float(m.group(2))
    m = re.search(r"(?:try again|retry|reset)[^0-9]{0,20}(\d+(?:\.\d+)?)\s*m(?:in\w*)?\b", t)
    return float(m.group(1)) * 60 if m else None


def looks_rate_limited(err: BaseException | str) -> bool:
    s = str(err).lower()
    status = getattr(err, "status_code", None)
    return status in (429, 402) or any(p in s for p in ("429", "rate limit", "rate_limit", "too many requests", "quota",
                                                          "insufficient balance", "tpd", "tpm"))


def reset_time_for(err: BaseException | str, default_s: float = 60.0) -> float:
    headers = getattr(getattr(err, "response", None), "headers", None) or {}
    secs = parse_reset_seconds(f"retry-after: {headers['retry-after']}") if "retry-after" in headers else None
    if secs is None:
        secs = parse_reset_seconds(str(err))
    return time.time() + (secs if secs is not None else default_s)


_store: Optional[PanelStore] = None


def get_store() -> PanelStore:
    global _store
    if _store is None:
        from backend.config import settings
        _store = PanelStore(redis.from_url(settings.REDIS_URL))
    return _store


def set_store(store: Optional[PanelStore]) -> None:
    global _store
    _store = store


def note_rate_limit(provider: str, err: BaseException | str) -> None:
    """Called by agents when Groq/DeepSeek return 429: marks THIS worker rate_limited with the reset time."""
    if not looks_rate_limited(err):
        return
    try:
        get_store().mark_rate_limited(worker_identity(), reset_time_for(err), provider)
    except Exception:  # noqa: BLE001 - observability must never break the pipeline
        pass


def new_job_id() -> str:
    return uuid.uuid4().hex[:12]
