"""Live agent tests — real LLM calls, mocked external APIs.
Each agent is tested in isolation with pre-built state.
"""
import pytest
from unittest.mock import AsyncMock, patch, MagicMock

from backend.graph.state import initial_state
from backend.tests.mock_llm import (
    MOCK_RESEARCH_FINDINGS,
    MOCK_OUTLINE,
    MOCK_FINAL_PAPER,
    SAMPLE_CITATIONS,
)
from backend.config import settings

skip_if_no_groq = pytest.mark.skipif(
    not settings.GROQ_API_KEY or len(settings.GROQ_API_KEY) < 10,
    reason="GROQ_API_KEY not set",
)
skip_if_no_deepseek = pytest.mark.skipif(
    not settings.DEEPSEEK_API_KEY or len(settings.DEEPSEEK_API_KEY) < 10,
    reason="DEEPSEEK_API_KEY not set",
)


def _base_state(**overrides):
    s = initial_state(
        paper_id="live-test-paper",
        topic="transformer architectures in NLP",
        paper_type="research_paper",
        citation_style="apa",
        quality_level="standard",
    )
    s.update(overrides)
    return s


# ── Orchestrator ──────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_orchestrator_sets_quality_threshold():
    from backend.agents.orchestrator import run_orchestrator
    state = _base_state()
    result = await run_orchestrator(state)
    assert result["agent_status"] == "orchestrator"
    assert result["quality_threshold"] == 75
    assert result["target_word_count"] == 4000


@pytest.mark.asyncio
async def test_orchestrator_publication_ready():
    from backend.agents.orchestrator import run_orchestrator
    state = _base_state(quality_level="publication_ready")
    result = await run_orchestrator(state)
    assert result["quality_threshold"] == 88


# ── Researcher ────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
@skip_if_no_groq
async def test_researcher_returns_sources_and_summary():
    from backend.agents.researcher import run_researcher

    mock_sources = MOCK_RESEARCH_FINDINGS["sources"]

    with (
        patch("backend.agents.researcher.search_semantic_scholar", new=AsyncMock(return_value=mock_sources[:2])),
        patch("backend.agents.researcher.search_arxiv", new=AsyncMock(return_value=mock_sources[2:3])),
        patch("backend.agents.researcher.search_crossref", new=AsyncMock(return_value=mock_sources[3:])),
        patch("backend.agents.researcher.search_pubmed", new=AsyncMock(return_value=[])),
        patch("backend.agents.researcher.crawl_url", new=AsyncMock(return_value="")),
    ):
        state = _base_state()
        result = await run_researcher(state)

    assert result["agent_status"] == "researcher"
    assert "research_findings" in result
    assert "sources" in result["research_findings"]
    assert "summary" in result["research_findings"]
    assert len(result["research_findings"]["sources"]) > 0
    assert len(result["research_findings"]["summary"]) > 50
    print(f"\nResearcher summary (first 100 chars): {result['research_findings']['summary'][:100]}")


# ── Outline Planner ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
@skip_if_no_groq
async def test_outline_planner_returns_valid_outline():
    from backend.agents.outline_planner import run_outline_planner
    state = _base_state(
        research_findings=MOCK_RESEARCH_FINDINGS,
        target_word_count=4000,
    )
    result = await run_outline_planner(state)
    assert result["agent_status"] == "outline_planner"
    outline = result["outline"]
    assert isinstance(outline, list)
    assert len(outline) >= 4
    for section in outline:
        assert "section_title" in section
        assert "target_words" in section
    print(f"\nOutline sections: {[s['section_title'] for s in outline]}")


# ── Writer ────────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
@skip_if_no_groq
async def test_writer_produces_draft():
    from backend.agents.writer import run_writer
    state = _base_state(
        research_findings=MOCK_RESEARCH_FINDINGS,
        outline=MOCK_OUTLINE[:3],  # just 3 sections to keep it fast
        citations=SAMPLE_CITATIONS,
    )
    result = await run_writer(state)
    assert result["agent_status"] == "writer"
    assert "current_draft" in result
    assert len(result["current_draft"]) > 200
    assert "draft_sections" in result
    assert len(result["draft_sections"]) == 3
    print(f"\nWriter draft length: {len(result['current_draft'])} chars")


# ── Reviewer ──────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
@skip_if_no_deepseek
async def test_reviewer_returns_score_and_approved():
    from backend.agents.reviewer import run_reviewer
    state = _base_state(
        current_draft=MOCK_FINAL_PAPER,
        quality_threshold=75,
        revision_count=0,
    )
    result = await run_reviewer(state)
    assert result["agent_status"] == "reviewer"
    review = result["review_result"]
    assert "score" in review
    assert "approved" in review
    assert isinstance(review["score"], (int, float))
    assert 0 <= review["score"] <= 100
    print(f"\nReviewer score: {review['score']}, approved: {review['approved']}")


@pytest.mark.asyncio
@skip_if_no_deepseek
async def test_reviewer_force_approves_after_3_revisions():
    from backend.agents.reviewer import run_reviewer
    state = _base_state(
        current_draft=MOCK_FINAL_PAPER[:500],  # short draft likely gets low score
        quality_threshold=99,  # impossibly high threshold
        revision_count=3,
    )
    result = await run_reviewer(state)
    # Should be force-approved regardless of score
    assert result["review_result"]["approved"] is True


# ── Humanizer ─────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
@skip_if_no_groq
async def test_humanizer_returns_final_paper():
    from backend.agents.humanizer import run_humanizer
    state = _base_state(
        current_draft=MOCK_FINAL_PAPER,
        draft_sections=[{"title": "Introduction", "content": "Test content."}],
    )
    result = await run_humanizer(state)
    assert result["agent_status"] == "humanizer"
    assert "final_paper" in result
    assert result["completed"] is True
    assert len(result["final_paper"]) > 100
    print(f"\nHumanizer output length: {len(result['final_paper'])} chars")


# ── Graph Placer ──────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_graph_placer_skips_when_no_graphs():
    from backend.agents.graph_placer import run_graph_placer
    state = _base_state(current_draft=MOCK_FINAL_PAPER, user_graphs=[])
    result = await run_graph_placer(state)
    assert result["agent_status"] == "graph_placer"
    # No graphs — draft should be unchanged
    assert "current_draft" not in result or result.get("current_draft") == MOCK_FINAL_PAPER
