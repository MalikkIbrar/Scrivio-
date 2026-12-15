"""Acceptance demo: kill -9 a worker -> Panel shows it stopped within 10 s -> job back to 'waiting'
-> another worker claims it -> job completes. No human action.

Needs a Redis:   docker run -d --rm -p 6390:6379 redis:7-alpine
Run:             REDIS_URL=redis://127.0.0.1:6390/0 python scripts/panel_acceptance_demo.py
(It starts the API and 2 Celery workers itself and stops them at the end.)
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

import psutil

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PORT = int(os.environ.get("DEMO_PORT", 8190))
BASE = f"http://127.0.0.1:{PORT}"
T0 = time.time()


def say(msg):
    print(f"[{time.time() - T0:5.1f}s] {msg}", flush=True)


def get(path):
    return json.load(urllib.request.urlopen(BASE + path, timeout=5))


def post(path, body):
    req = urllib.request.Request(BASE + path, json.dumps(body).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=5))


def wait(pred, timeout, what):
    end = time.time() + timeout
    while time.time() < end:
        try:
            v = pred()
            if v:
                return v
        except (OSError, StopIteration, KeyError):  # API / job not there yet
            pass
        time.sleep(0.25)
    raise SystemExit(f"TIMEOUT waiting for: {what}")


def main():
    tmp = tempfile.mkdtemp(prefix="panel_demo_")
    env = {**os.environ, "PYTHONPATH": ROOT, "REDIS_URL": os.environ.get("REDIS_URL", "redis://127.0.0.1:6390/0"),
           "DATABASE_URL": f"sqlite+aiosqlite:///{tmp}/demo.db", "DATA_DIR": tmp,
           "PANEL_HEARTBEAT_S": "1", "PANEL_DEAD_AFTER_S": "5", "PANEL_REAPER_INTERVAL_S": "1"}
    procs = []
    try:
        procs.append(subprocess.Popen([sys.executable, "-m", "uvicorn", "backend.main:app", "--port", str(PORT)], cwd=ROOT, env=env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        for name in ("alpha", "beta"):
            procs.append(subprocess.Popen(
                [sys.executable, "-m", "celery", "-A", "backend.tasks.celery_app", "worker", "-P", "solo", "-c", "1",
                 "--loglevel=WARNING", "-n", f"{name}@%h"], cwd=ROOT, env={**env, "PANEL_WORKER_NAME": name},
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        wait(lambda: len([w for w in get("/api/panel/status")["workers"] if w["state"] != "stopped"]) >= 2, 60, "2 workers online")
        say("API up, 2 workers online")

        job_id = post("/api/panel/jobs", {"title": "Paper: effects of caffeine on memory", "steps": 14, "step_s": 1})["id"]
        job = lambda: next(j for j in get("/api/panel/status")["jobs"] if j["id"] == job_id)
        first = wait(lambda: job()["worker_id"] if job()["state"] == "in_progress" else None, 30, "a worker to claim the job")
        say(f"job claimed by {first}")
        time.sleep(3)

        pid = int(__import__("redis").from_url(env["REDIS_URL"]).hget(f"panel:worker:{first}", "pid"))
        say(f"CHAOS: kill -9 {first} (pid {pid})")
        t_kill = time.time()
        psutil.Process(pid).kill()

        wait(lambda: {w["id"]: w["state"] for w in get("/api/panel/status")["workers"]}.get(first) == "stopped", 10, f"{first} shown as stopped")
        say(f"Panel shows {first} STOPPED after {time.time() - t_kill:.1f}s (limit 10s)")
        assert time.time() - t_kill <= 10
        wait(lambda: job()["state"] in ("waiting", "in_progress") and job()["attempts"] == 1, 10, "job re-queued (attempts=1)")
        say(f"job back in the queue: state={job()['state']} attempts={job()['attempts']}")
        second = wait(lambda: job()["worker_id"] if job()["state"] == "in_progress" and job()["worker_id"] != first else None, 30,
                      "another worker to claim it")
        say(f"job claimed by a different worker: {second}")
        wait(lambda: job()["state"] == "done", 60, "job to complete")
        say(f"JOB DONE on {job()['worker_id']}: {job()['result_summary']}")
        say("ACCEPTANCE DEMO PASSED - no human action")
    finally:
        for p in procs:
            for c in psutil.Process(p.pid).children(recursive=True) if psutil.pid_exists(p.pid) else []:
                c.kill()
            p.kill()
        # worker pids registered by celery may differ from Popen pids (venv launcher) - kill leftovers
        import redis as _r
        r = _r.from_url(env["REDIS_URL"])
        for w in r.smembers("panel:workers"):
            pid = r.hget(f"panel:worker:{w.decode()}", "pid")
            if pid and psutil.pid_exists(int(pid)):
                psutil.Process(int(pid)).kill()


if __name__ == "__main__":
    main()
