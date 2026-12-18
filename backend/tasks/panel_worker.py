"""Celery worker <-> Panel wiring: identity, heartbeat thread, graceful stop, demo task, re-send helper."""

from __future__ import annotations

import json
import os
import socket
import threading
import time

from celery.signals import worker_init, worker_ready, worker_shutdown

from backend.services import panel
from backend.tasks.celery_app import celery_app

_stop = threading.Event()


@worker_init.connect
def _set_identity(**_):
    # Runs before the pool forks, so every child process shares this id.
    # hostname makes the id unique across containers (every container's Celery main process can be pid 1)
    os.environ.setdefault("PANEL_WORKER_ID", f"{os.environ.get('PANEL_WORKER_NAME', 'worker')}-{socket.gethostname()[:12]}-{os.getpid()}")


@worker_ready.connect
def _start_heartbeat(**_):
    store = panel.get_store()
    wid = panel.worker_identity()
    store.register_worker(wid, "celery", os.getpid())

    def beat():
        while not _stop.is_set():
            try:
                store.heartbeat(wid)
            except Exception:  # noqa: BLE001 - Redis hiccup: next beat retries
                pass
            _stop.wait(panel.HEARTBEAT_S)

    threading.Thread(target=beat, daemon=True, name="panel-heartbeat").start()


@worker_shutdown.connect
def _graceful_stop(**_):
    _stop.set()
    try:
        panel.get_store().mark_stopped(panel.worker_identity(), "clean shutdown")
    except Exception:  # noqa: BLE001
        pass


def resend(job: dict, countdown: float = 0) -> None:
    """Publish a fresh Celery message for a job that went back to 'waiting'."""
    celery_app.send_task(job["task"], args=json.loads(job["args"]), countdown=countdown)


@celery_app.task(bind=True, name="tasks.panel_demo", max_retries=0)
def panel_demo_task(self, job_id: str, steps: int = 8, step_s: float = 1.0, label: str = "demo"):
    """Stand-in workload (no API keys needed) with the exact claim/heartbeat/complete protocol of a real paper job."""
    store, wid = panel.get_store(), panel.worker_identity()
    if not store.claim(job_id, wid):
        return "duplicate delivery dropped"
    for i in range(steps):
        store.progress(wid)
        time.sleep(step_s)
    store.complete(job_id, wid, f"{label}: {steps} steps done on {wid}")
    return "ok"
