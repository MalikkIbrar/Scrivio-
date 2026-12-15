from celery import Celery
import os
from backend.config import settings

PAPER_SOFT_LIMIT_S = int(os.environ.get("PAPER_SOFT_LIMIT_S", 1500))

celery_app = Celery(
    "researchpilot",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
    include=["backend.tasks.paper_tasks", "backend.tasks.panel_worker"],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,                 # ack only after the task finished ...
    task_reject_on_worker_lost=True,     # ... and re-queue it if the worker process is killed (kill -9)
    task_soft_time_limit=PAPER_SOFT_LIMIT_S,
    task_time_limit=PAPER_SOFT_LIMIT_S + 120,
    # Safety net when the API-side reaper is down: an un-acked message is redelivered after this long.
    # Must exceed task_time_limit, or a healthy long task would be delivered twice.
    broker_transport_options={"visibility_timeout": PAPER_SOFT_LIMIT_S + 120 + 300},
    worker_prefetch_multiplier=1,
)
