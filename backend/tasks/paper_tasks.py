import asyncio
import json
import time
from datetime import datetime
from backend.tasks.celery_app import celery_app
from backend.config import settings
from backend.utils.logger import get_logger

logger = get_logger(__name__)

PROGRESS_MAP = {
    "orchestrator": 10,
    "researcher": 25,
    "outline_planner": 35,
    "writer": 60,
    "graph_placer": 70,
    "reviewer": 80,
    "humanizer": 95,
}

AGENT_MESSAGES = {
    "orchestrator": "Setting up paper parameters...",
    "researcher": "Searching academic databases...",
    "outline_planner": "Planning paper structure...",
    "writer": "Writing paper sections...",
    "graph_placer": "Placing figures...",
    "reviewer": "Reviewing quality...",
    "humanizer": "Finalizing paper...",
}


def _publish(paper_id: str, event: str, agent: str, progress: int, message: str = ""):
    import redis as redis_lib
    r = redis_lib.from_url(settings.REDIS_URL)
    payload = json.dumps({
        "event": event,
        "data": {"agent": agent, "progress": progress, "message": message},
    })
    r.rpush(f"paper:{paper_id}:events", payload)
    r.expire(f"paper:{paper_id}:events", 3600)
    try:  # every agent update is proof of progress for the Panel's stuck detection
        from backend.services import panel
        panel.get_store().progress(panel.worker_identity())
    except Exception:  # noqa: BLE001
        pass


async def _run_pipeline(paper_id: str, initial_state_dict: dict, publish_fn) -> dict:
    from backend.graph.pipeline import compiled_pipeline

    # Publish initial progress
    publish_fn(paper_id, "agent_update", "orchestrator", 5, "Starting pipeline...")

    # Run the full pipeline
    final_state = await compiled_pipeline.ainvoke(initial_state_dict)

    # Publish final agent progress
    agent = final_state.get("agent_status", "humanizer")
    # Clean up error suffix if present
    agent_clean = agent.replace("_error", "")
    progress = PROGRESS_MAP.get(agent_clean, 95)
    publish_fn(paper_id, "agent_update", agent_clean, progress, AGENT_MESSAGES.get(agent_clean, "Processing..."))

    return final_state


@celery_app.task(bind=True, max_retries=0, name="tasks.generate_paper")
def generate_paper_task(self, paper_id: str, initial_state_dict: dict):
    import redis as redis_lib
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from backend.models.db_models import Paper, User

    from backend.services import panel
    store, wid = panel.get_store(), panel.worker_identity()
    # Lease the job. A duplicate delivery (redelivered message, reaper re-send) for a job another worker
    # holds or has finished is dropped here: a paper never runs on two workers at once.
    if not store.claim(paper_id, wid, title=initial_state_dict.get("topic", paper_id)):
        logger.info("duplicate_delivery_dropped", paper_id=paper_id)
        return

    # Publish start
    _publish(paper_id, "agent_update", "orchestrator", 5, "Starting pipeline...")

    try:
        # Mark as running immediately so polling can distinguish queued vs in-progress
        sync_url = settings.DATABASE_URL.replace("sqlite+aiosqlite", "sqlite")
        engine = create_engine(sync_url)
        Session = sessionmaker(engine)
        with Session() as db:
            paper = db.query(Paper).filter(Paper.id == paper_id).first()
            if paper:
                paper.status = "running"
                db.commit()
        # Run async pipeline in sync context
        final_state = asyncio.run(_run_pipeline(paper_id, initial_state_dict, _publish))

        # Build sections from draft_sections
        draft_sections = final_state.get("draft_sections", [])
        sections = [{"title": s.get("title", ""), "content": s.get("content", "")} for s in draft_sections]

        result_json = {
            "final_paper": final_state.get("final_paper", ""),
            "citations": final_state.get("citations", []),
            "figures": final_state.get("figures", []),
            "sections": sections,
            "errors": final_state.get("errors", []),
            "revision_count": final_state.get("revision_count", 0),
            "topic": final_state.get("topic", initial_state_dict.get("topic", "")),
        }

        word_count = len(final_state.get("final_paper", "").split())

        # Post-process: remove duplicate reference blocks from final paper
        import re as _re
        final_paper = final_state.get("final_paper", "")
        # Keep only the LAST occurrence of a References/Bibliography block
        ref_pattern = _re.compile(
            r'(\n{1,2}(?:#{1,3}\s*)?(?:References|Bibliography)\s*\n(?:(?:\[\d+\][^\n]*\n?)+|\n)*)',
            _re.IGNORECASE
        )
        ref_matches = list(ref_pattern.finditer(final_paper))
        if len(ref_matches) > 1:
            # Remove all but the last
            for m in reversed(ref_matches[:-1]):
                final_paper = final_paper[:m.start()] + final_paper[m.end():]
            final_state = dict(final_state)
            final_state["final_paper"] = final_paper
            word_count = len(final_paper.split())

        # Update DB using sync SQLAlchemy
        sync_url = settings.DATABASE_URL.replace("sqlite+aiosqlite", "sqlite")
        engine = create_engine(sync_url)
        Session = sessionmaker(engine)
        with Session() as db:
            paper = db.query(Paper).filter(Paper.id == paper_id).first()
            if paper:
                paper.status = "complete"
                paper.result_json = result_json
                paper.word_count = word_count
                paper.completed_at = datetime.utcnow()
                paper.revision_count = final_state.get("revision_count", 0)
                db.commit()

        store.complete(paper_id, wid, f"Paper complete — {word_count} words")
        _publish(paper_id, "complete", "humanizer", 100, f"Paper complete — {word_count} words")
        logger.info("paper_complete", paper_id=paper_id, word_count=word_count)

    except Exception as e:
        if panel.looks_rate_limited(e):
            # 429 / quota from Groq or DeepSeek is not a failure: keep the credit, put the job back,
            # and retry when the provider's window reopens.
            reset_at = panel.reset_time_for(e)
            if store.release_rate_limited(paper_id, wid, reset_at):
                _publish(paper_id, "agent_update", "pipeline", 0, "Rate limited by the model API - will retry automatically")
                from backend.tasks.panel_worker import resend
                resend(store.get_job(paper_id), countdown=max(1.0, reset_at - time.time()))
                return
        store.fail(paper_id, wid, str(e))
        logger.error("paper_task_failed", paper_id=paper_id, error=str(e))
        _publish(paper_id, "error", "pipeline", 0, f"Pipeline failed: {str(e)}")

        # Update DB to failed + refund credit
        try:
            sync_url = settings.DATABASE_URL.replace("sqlite+aiosqlite", "sqlite")
            engine = create_engine(sync_url)
            Session = sessionmaker(engine)
            with Session() as db:
                paper = db.query(Paper).filter(Paper.id == paper_id).first()
                if paper:
                    paper.status = "failed"
                    paper.error_message = str(e)
                    db.commit()
                    # Refund credit
                    user = db.query(User).filter(User.id == paper.user_id).first()
                    if user:
                        user.credits_remaining += 1
                        db.commit()
        except Exception as db_err:
            logger.error("db_update_failed", error=str(db_err))
