from backend.graph.state import PaperState


def should_revise(state: PaperState) -> str:
    review = state.get("review_result", {})
    if not review.get("approved", True) and state.get("revision_count", 0) < 3:
        return "revise"
    return "proceed"
