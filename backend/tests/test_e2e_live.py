"""End-to-end pipeline test — runs the full LangGraph pipeline with mocked
external APIs (search + crawl) but real LLM calls to Groq and DeepSeek.
"""
import pytest
from unittest.mock import AsyncMock, patch

from backend.graph.state import initial_state
from backend.graph.pipeline import compiled_pipeline
from backend.tests.mock_llm import MOCK_RESEARCH_FINDINGS, SAMPLE_CITATIONS
from backend.config import settings

skip_if_no_keys = pytest.mark.skipif(
    not settings.GROQ_API_KEY
    or len(settings.GROQ_API_KEY) < 10
    or not settings.DEEPSEEK_API_KEY
    or len(settings.DEEPSEEK_API_KEY) < 10,
    reason="GROQ_API_KEY or DEEPSEEK_API_KEY not set",
)


@pytest.mark.asyncio
@skip_if_no_keys
async def test_full_pipeline_quick_draft():
    """Run the full pipeline for a quick_draft paper with mocked search APIs."""
    mock_sources = MOCK_RESEARCH_FINDINGS["sources"]

    with (
        patch("backend.agents.researcher.search_semantic_scholar", new=AsyncMock(return_value=mock_sources[:2])),
        patch("backend.agents.researcher.search_arxiv", new=AsyncMock(return_value=mock_sources[2:3])),
        patch("backend.agents.researcher.search_crossref", new=AsyncMock(return_value=mock_sources[3:])),
        patch("backend.agents.researcher.search_pubmed", new=AsyncMock(return_value=[])),
        patch("backend.agents.researcher.crawl_url", new=AsyncMock(return_value="")),
    ):
        state = initial_state(
            paper_id="e2e-test-001",
            topic="transformer architectures in NLP",
            paper_type="conference",
            citation_style="apa",
            quality_level="quick_draft",
        )
        result = await compiled_pipeline.ainvoke(state)

    # Core assertions
    assert result["completed"] is True
    assert result["final_paper"], "final_paper must not be empty"
    assert len(result["final_paper"]) > 500
    assert result["research_findings"]["sources"], "must have sources"
    assert result["outline"], "must have outline"
    assert result["current_draft"], "must have draft"
    assert result["review_result"], "must have review result"
    assert "score" in result["review_result"]

    print(f"\n[E2E] Paper length: {len(result['final_paper'])} chars")
    print(f"[E2E] Review score: {result['review_result']['score']}")
    print(f"[E2E] Revision count: {result['revision_count']}")
    print(f"[E2E] Errors: {result['errors']}")
    print(f"[E2E] Final paper preview:\n{result['final_paper'][:300]}")


@pytest.mark.asyncio
@skip_if_no_keys
async def test_pipeline_state_transitions():
    """Verify agent_status progresses correctly through the pipeline."""
    mock_sources = MOCK_RESEARCH_FINDINGS["sources"]

    with (
        patch("backend.agents.researcher.search_semantic_scholar", new=AsyncMock(return_value=mock_sources[:2])),
        patch("backend.agents.researcher.search_arxiv", new=AsyncMock(return_value=mock_sources[2:3])),
        patch("backend.agents.researcher.search_crossref", new=AsyncMock(return_value=mock_sources[3:])),
        patch("backend.agents.researcher.search_pubmed", new=AsyncMock(return_value=[])),
        patch("backend.agents.researcher.crawl_url", new=AsyncMock(return_value="")),
    ):
        state = initial_state(
            paper_id="e2e-test-002",
            topic="BERT pre-training methods",
            paper_type="report",
            citation_style="mla",
            quality_level="standard",
        )
        result = await compiled_pipeline.ainvoke(state)

    # Final state should be humanizer (last node before END)
    assert result["agent_status"] in ("humanizer", "humanizer_error")
    assert result["completed"] is True
    # revision_count should be 0-3
    assert 0 <= result["revision_count"] <= 3
