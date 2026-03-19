from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.utils.validators import sanitize_topic

logger = get_logger(__name__)

WORD_COUNTS = {
    "research_paper": 4000,
    "literature_review": 3500,
    "thesis_chapter": 5000,
    "conference": 2500,
    "report": 3000,
}

QUALITY_THRESHOLDS = {
    "quick_draft": 60,
    "standard": 75,
    "publication_ready": 88,
}


async def run_orchestrator(state: PaperState) -> dict:
    logger.info("agent_started", agent="orchestrator", paper_id=state["paper_id"])
    try:
        topic = sanitize_topic(state["topic"])
        quality_threshold = QUALITY_THRESHOLDS.get(state["quality_level"], 75)
        target_word_count = WORD_COUNTS.get(state["paper_type"], 4000)

        return {
            "agent_status": "orchestrator",
            "topic": topic,
            "quality_threshold": quality_threshold,
            "target_word_count": target_word_count,
        }
    except Exception as e:
        logger.error("agent_failed", agent="orchestrator", error=str(e))
        errors = state.get("errors", [])
        errors.append(f"orchestrator: {str(e)}")
        return {"errors": errors, "agent_status": "orchestrator_error"}
