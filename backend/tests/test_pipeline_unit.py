"""Unit tests for individual pipeline agents with mocked LLM calls."""
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from backend.graph.state import initial_state
from backend.tests.mock_llm import (
    APPROVED_REVIEW, REJECTED_REVIEW, OUTLINE_RESPONSE,
    SECTION_CONTENT, HUMANIZER_RESPONSE, SAMPLE_CITATIONS,
)


def _make_state(**kwargs):
    return initial_state(
        paper_id=kwargs.get("paper_id", "unit-test-id"),
        topic=kwargs.get("topic", "transformer architectures in NLP"),
        paper_type=kwargs.get("paper_type", "research_paper"),
        citation_style=kwargs.get("citation_style", "apa"),
        quality_level=kwargs.get("quality_level", "standard"),
    )


# ── Orchestrator ──────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_orchestrator_sets_quality_threshold():
    from backend.agents.orchestrator import run_orchestrator
    state = _make_state(quality_level="publication_ready")
    result = await run_orchestrator(state)
    assert result["quality_threshold"] >= 80


@pytest.mark.asyncio
async def test_orchestrator_sets_word_count():
    from backend.agents.orchestrator import run_orchestrator
    state = _make_state(paper_type="thesis_chapter")
    result = await run_orchestrator(state)
    assert result["target_word_count"] > 0


@pytest.mark.asyncio
async def test_orchestrator_sets_agent_status():
    from backend.agents.orchestrator import run_orchestrator
    state = _make_state()
    result = await run_orchestrator(state)
    assert result["agent_status"] == "orchestrator"


# ── Researcher ────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_researcher_aggregates_sources(mock_semantic_scholar, mock_arxiv, mock_crossref, mock_pubmed):
    from backend.agents.researcher import run_researcher
    state = _make_state()

    mock_llm_resp = MagicMock()
    mock_llm_resp.content = "query one\nquery two\nquery three"

    mock_summary = MagicMock()
    mock_summary.content = "Summary of research findings."

    with patch("backend.agents.researcher.search_semantic_scholar", return_value=mock_semantic_scholar), \
         patch("backend.agents.researcher.search_arxiv", return_value=mock_arxiv), \
         patch("backend.agents.researcher.search_crossref", return_value=mock_crossref), \
         patch("backend.agents.researcher.search_pubmed", return_value=mock_pubmed), \
         patch("backend.agents.researcher.crawl_url", return_value="crawled content"), \
         patch("langchain_core.language_models.chat_models.BaseChatModel.ainvoke",
               new_callable=AsyncMock, return_value=mock_llm_resp):

        result = await run_researcher(state)

    assert len(result["citations"]) > 0
    assert result["research_findings"] != {}
    assert result["agent_status"] == "researcher"


@pytest.mark.asyncio
async def test_researcher_handles_empty_sources():
    from backend.agents.researcher import run_researcher
    state = _make_state()

    mock_llm_resp = MagicMock()
    mock_llm_resp.content = "query one\nquery two\nquery three"

    with patch("backend.agents.researcher.search_semantic_scholar", return_value=[]), \
         patch("backend.agents.researcher.search_arxiv", return_value=[]), \
         patch("backend.agents.researcher.search_crossref", return_value=[]), \
         patch("backend.agents.researcher.search_pubmed", return_value=[]), \
         patch("backend.agents.researcher.crawl_url", return_value=""), \
         patch("langchain_core.language_models.chat_models.BaseChatModel.ainvoke",
               new_callable=AsyncMock, return_value=mock_llm_resp):

        result = await run_researcher(state)

    assert isinstance(result["citations"], list)


# ── Outline Planner ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_outline_planner_produces_sections():
    from backend.agents.outline_planner import run_outline_planner
    state = _make_state()
    state["research_findings"] = {"sources": SAMPLE_CITATIONS, "summary": "Test summary"}
    state["citations"] = SAMPLE_CITATIONS

    with patch("langchain_core.language_models.chat_models.BaseChatModel.ainvoke",
               new_callable=AsyncMock, return_value=OUTLINE_RESPONSE):
        result = await run_outline_planner(state)

    assert isinstance(result["outline"], list)
    assert len(result["outline"]) > 0
    assert result["agent_status"] == "outline_planner"


@pytest.mark.asyncio
async def test_outline_planner_sections_have_required_fields():
    from backend.agents.outline_planner import run_outline_planner
    state = _make_state()
    state["research_findings"] = {"sources": SAMPLE_CITATIONS, "summary": "Test summary"}
    state["citations"] = SAMPLE_CITATIONS

    with patch("langchain_core.language_models.chat_models.BaseChatModel.ainvoke",
               new_callable=AsyncMock, return_value=OUTLINE_RESPONSE):
        result = await run_outline_planner(state)

    for section in result["outline"]:
        assert "section_title" in section
        assert "target_words" in section


# ── Writer ────────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_writer_produces_draft():
    from backend.agents.writer import run_writer
    state = _make_state()
    state["research_findings"] = {"sources": SAMPLE_CITATIONS, "summary": "Test summary"}
    state["citations"] = SAMPLE_CITATIONS
    state["outline"] = [
        {"section_title": "Introduction", "section_type": "intro", "target_words": 400,
         "key_points": ["background", "motivation"], "citations_to_use": []},
        {"section_title": "Conclusion", "section_type": "conclusion", "target_words": 300,
         "key_points": ["summary"], "citations_to_use": []},
    ]

    mock_ds_resp = MagicMock()
    mock_ds_resp.choices = [MagicMock()]
    mock_ds_resp.choices[0].message.content = SECTION_CONTENT.content

    with patch("backend.agents.writer.AsyncOpenAI") as mock_openai_cls:
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_ds_resp)
        mock_openai_cls.return_value = mock_client
        result = await run_writer(state)

    assert result["current_draft"] != ""
    assert len(result["draft_sections"]) > 0
    assert result["agent_status"] == "writer"


@pytest.mark.asyncio
async def test_writer_no_fake_citations_when_empty():
    from backend.agents.writer import run_writer
    state = _make_state()
    state["research_findings"] = {"sources": [], "summary": "No sources."}
    state["citations"] = []
    state["outline"] = [
        {"section_title": "Introduction", "section_type": "intro", "target_words": 300,
         "key_points": ["overview"], "citations_to_use": []},
    ]

    mock_ds_resp = MagicMock()
    mock_ds_resp.choices = [MagicMock()]
    mock_ds_resp.choices[0].message.content = "Quantum computing uses qubits [CITATION NEEDED]. It differs from classical computing [CITATION NEEDED]."

    with patch("backend.agents.writer.AsyncOpenAI") as mock_openai_cls:
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_ds_resp)
        mock_openai_cls.return_value = mock_client
        result = await run_writer(state)

    assert "[CITATION NEEDED]" in result["current_draft"]
    assert len(state["citations"]) == 0


# ── Reviewer ─────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_reviewer_approved_result():
    from backend.agents.reviewer import run_reviewer
    state = _make_state()
    state["current_draft"] = "This is a well-written academic paper with proper citations."
    state["citations"] = SAMPLE_CITATIONS
    state["revision_count"] = 0

    mock_resp = MagicMock()
    mock_resp.choices = [MagicMock()]
    mock_resp.choices[0].message.content = APPROVED_REVIEW.choices[0].message.content

    with patch("backend.agents.reviewer.AsyncOpenAI") as mock_openai_cls:
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_resp)
        mock_openai_cls.return_value = mock_client
        result = await run_reviewer(state)

    assert result["review_result"]["approved"] is True
    assert result["review_result"]["score"] >= 75
    assert result["agent_status"] == "reviewer"


@pytest.mark.asyncio
async def test_reviewer_rejected_result():
    from backend.agents.reviewer import run_reviewer
    state = _make_state()
    state["current_draft"] = "This paper is bad and informal."
    state["citations"] = []
    state["revision_count"] = 0

    mock_resp = MagicMock()
    mock_resp.choices = [MagicMock()]
    mock_resp.choices[0].message.content = REJECTED_REVIEW.choices[0].message.content

    with patch("backend.agents.reviewer.AsyncOpenAI") as mock_openai_cls:
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_resp)
        mock_openai_cls.return_value = mock_client
        result = await run_reviewer(state)

    assert result["review_result"]["approved"] is False
    assert len(result["review_result"]["issues"]) > 0


# ── Humanizer ─────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_humanizer_produces_final_paper():
    from backend.agents.humanizer import run_humanizer
    state = _make_state()
    state["current_draft"] = "Draft content for humanization. " * 15  # >50 words to trigger rewrite
    state["citations"] = SAMPLE_CITATIONS
    state["draft_sections"] = [
        {"title": "Introduction", "content": "Introduction content."},
        {"title": "Conclusion", "content": "Conclusion content."},
    ]

    mock_ds_resp = MagicMock()
    mock_ds_resp.choices = [MagicMock()]
    mock_ds_resp.choices[0].message.content = HUMANIZER_RESPONSE.content

    with patch("backend.agents.humanizer.AsyncOpenAI") as mock_openai_cls:
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_ds_resp)
        mock_openai_cls.return_value = mock_client
        result = await run_humanizer(state)

    assert result["final_paper"] != ""
    assert result["completed"] is True
    assert result["agent_status"] == "humanizer"


# ── Conditions ────────────────────────────────────────────────────────────────

def test_should_revise_when_not_approved_and_under_limit():
    from backend.graph.conditions import should_revise
    state = _make_state()
    state["review_result"] = {"approved": False, "score": 55, "issues": [{"section": "Intro"}]}
    state["revision_count"] = 1
    assert should_revise(state) == "revise"


def test_should_proceed_when_approved():
    from backend.graph.conditions import should_revise
    state = _make_state()
    state["review_result"] = {"approved": True, "score": 85, "issues": []}
    state["revision_count"] = 0
    assert should_revise(state) == "proceed"


def test_should_proceed_when_revision_limit_reached():
    from backend.graph.conditions import should_revise
    state = _make_state()
    state["review_result"] = {"approved": False, "score": 55, "issues": []}
    state["revision_count"] = 3
    assert should_revise(state) == "proceed"
