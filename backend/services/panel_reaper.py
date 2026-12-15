"""Runs inside the API process: every few seconds returns dead workers' jobs to the queue."""
import asyncio
import os

from backend.services import panel
from backend.utils.logger import get_logger

logger = get_logger(__name__)
INTERVAL_S = float(os.environ.get("PANEL_REAPER_INTERVAL_S", 2))


def _fail_paper(job: dict) -> None:
    """A paper job that died 3 times: mark the paper failed and refund the credit (same as a task failure)."""
    if job.get("kind") != "paper":
        return
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from backend.config import settings
    from backend.models.db_models import Paper, User
    engine = create_engine(settings.DATABASE_URL.replace("sqlite+aiosqlite", "sqlite"))
    with sessionmaker(engine)() as db:
        paper = db.query(Paper).filter(Paper.id == job["id"]).first()
        if paper and paper.status != "complete":
            paper.status, paper.error_message = "failed", job.get("error")
            user = db.query(User).filter(User.id == paper.user_id).first()
            if user:
                user.credits_remaining += 1
            db.commit()


def reap_once() -> list:
    from backend.tasks.panel_worker import resend
    return panel.get_store().reap(resend, on_failed=_fail_paper)


async def run() -> None:
    while True:
        try:
            moved = await asyncio.to_thread(reap_once)
            if moved:
                logger.info("panel_reaper_requeued", moved=moved)
        except Exception as e:  # noqa: BLE001 - the reaper must never die
            logger.error("panel_reaper_failed", error=str(e))
        await asyncio.sleep(INTERVAL_S)
