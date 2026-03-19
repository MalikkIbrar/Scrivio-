from typing import TypedDict, Optional


class PaperState(TypedDict):
    paper_id: str
    topic: str
    paper_type: str
    citation_style: str
    quality_level: str
    quality_threshold: int
    target_word_count: int
    user_context: list[dict]
    user_graphs: list[dict]
    research_findings: dict
    outline: list[dict]
    draft_sections: list[dict]
    current_draft: str
    review_result: dict
    revision_count: int
    revision_instructions: list[dict]
    final_paper: str
    citations: list[dict]
    figures: list[dict]
    agent_status: str
    errors: list[str]
    completed: bool


def initial_state(
    paper_id: str,
    topic: str,
    paper_type: str,
    citation_style: str,
    quality_level: str,
    user_context: list[dict] | None = None,
    user_graphs: list[dict] | None = None,
) -> PaperState:
    return PaperState(
        paper_id=paper_id,
        topic=topic,
        paper_type=paper_type,
        citation_style=citation_style,
        quality_level=quality_level,
        quality_threshold=75,
        target_word_count=4000,
        user_context=user_context or [],
        user_graphs=user_graphs or [],
        research_findings={},
        outline=[],
        draft_sections=[],
        current_draft="",
        review_result={},
        revision_count=0,
        revision_instructions=[],
        final_paper="",
        citations=[],
        figures=[],
        agent_status="queued",
        errors=[],
        completed=False,
    )
