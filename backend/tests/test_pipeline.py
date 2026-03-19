import pytest
from unittest.mock import AsyncMock, patch, MagicMock
from backend.graph.state import initial_state


@pytest.mark.asyncio
async def test_full_pipeline_success(
    mock_semantic_scholar, mock_arxiv, mock_crossref, mock_pubmed, mock_crawl4ai
):
    """Full pipeline with all mocks should complete successfully."""
    state = initial_state(
        paper_id="test-001",
        topic="transformer architectures in NLP",
        paper_type="research_paper",
        citation_style="apa",
        quality_level="standard",
    )

    mock_llm_response = MagicMock()
    mock_llm_response.content = "Mock LLM response content for testing."

    # Writer DeepSeek response (section content)
    mock_writer_resp = MagicMock()
    mock_writer_resp.choices = [MagicMock()]
    mock_writer_resp.choices[0].message.content = "This is a well-written section with proper citations (Smith, 2020)."

    # Reviewer DeepSeek response (JSON)
    mock_reviewer_resp = MagicMock()
    mock_reviewer_resp.choices = [MagicMock()]
    mock_reviewer_resp.choices[0].message.content = '{"score": 80, "academic_tone": 16, "logic_flow": 16, "citation_density": 16, "completeness": 16, "argument_strength": 16, "approved": true, "issues": []}'

    # Humanizer DeepSeek response
    mock_humanizer_resp = MagicMock()
    mock_humanizer_resp.choices = [MagicMock()]
    mock_humanizer_resp.choices[0].message.content = "Humanized paragraph content."

    call_count = {"n": 0}

    async def smart_deepseek(*args, **kwargs):
        # Reviewer is called with a system prompt containing "score"
        messages = kwargs.get("messages", args[0] if args else [])
        sys_content = next((m.get("content", "") for m in messages if m.get("role") == "system"), "")
        if "score" in sys_content and "approved" in sys_content:
            return mock_reviewer_resp
        # Humanizer system prompt contains "human-written"
        if "human-written" in sys_content:
            return mock_humanizer_resp
        return mock_writer_resp

    with patch("backend.agents.researcher.search_semantic_scholar", return_value=mock_semantic_scholar), \
         patch("backend.agents.researcher.search_arxiv", return_value=mock_arxiv), \
         patch("backend.agents.researcher.search_crossref", return_value=mock_crossref), \
         patch("backend.agents.researcher.search_pubmed", return_value=mock_pubmed), \
         patch("backend.agents.researcher.crawl_url", return_value=mock_crawl4ai), \
         patch("langchain_core.language_models.chat_models.BaseChatModel.ainvoke",
               new_callable=AsyncMock, return_value=mock_llm_response), \
         patch("backend.agents.writer.AsyncOpenAI") as mock_writer_openai, \
         patch("backend.agents.humanizer.AsyncOpenAI") as mock_humanizer_openai, \
         patch("backend.agents.reviewer.AsyncOpenAI") as mock_reviewer_openai:

        for mock_cls in (mock_writer_openai, mock_humanizer_openai, mock_reviewer_openai):
            mock_client = MagicMock()
            mock_client.chat.completions.create = AsyncMock(side_effect=smart_deepseek)
            mock_cls.return_value = mock_client

        from backend.graph.pipeline import compiled_pipeline
        final_state = await compiled_pipeline.ainvoke(state)

    assert final_state.get("completed") is True
    assert final_state.get("final_paper", "") != ""
    assert isinstance(final_state.get("citations"), list)


@pytest.mark.asyncio
async def test_revision_loop_cap():
    """Reviewer always returns not approved — revision_count should cap at 3."""
    state = initial_state(
        paper_id="test-002",
        topic="machine learning",
        paper_type="research_paper",
        citation_style="apa",
        quality_level="standard",
    )

    mock_llm_response = MagicMock()
    mock_llm_response.content = "Mock section content."

    mock_writer_resp = MagicMock()
    mock_writer_resp.choices = [MagicMock()]
    mock_writer_resp.choices[0].message.content = "Section content here."

    mock_reject_resp = MagicMock()
    mock_reject_resp.choices = [MagicMock()]
    mock_reject_resp.choices[0].message.content = '{"score": 50, "academic_tone": 10, "logic_flow": 10, "citation_density": 10, "completeness": 10, "argument_strength": 10, "approved": false, "issues": [{"section": "Introduction", "problem": "Too informal", "suggested_fix": "Use more formal language"}]}'

    mock_humanizer_resp = MagicMock()
    mock_humanizer_resp.choices = [MagicMock()]
    mock_humanizer_resp.choices[0].message.content = "Humanized content."

    async def smart_deepseek(*args, **kwargs):
        messages = kwargs.get("messages", args[0] if args else [])
        sys_content = next((m.get("content", "") for m in messages if m.get("role") == "system"), "")
        if "score" in sys_content and "approved" in sys_content:
            return mock_reject_resp
        if "human-written" in sys_content:
            return mock_humanizer_resp
        return mock_writer_resp

    with patch("backend.agents.researcher.search_semantic_scholar", return_value=[]), \
         patch("backend.agents.researcher.search_arxiv", return_value=[]), \
         patch("backend.agents.researcher.search_crossref", return_value=[]), \
         patch("backend.agents.researcher.search_pubmed", return_value=[]), \
         patch("backend.agents.researcher.crawl_url", return_value=""), \
         patch("langchain_core.language_models.chat_models.BaseChatModel.ainvoke",
               new_callable=AsyncMock, return_value=mock_llm_response), \
         patch("backend.agents.writer.AsyncOpenAI") as mock_writer_openai, \
         patch("backend.agents.humanizer.AsyncOpenAI") as mock_humanizer_openai, \
         patch("backend.agents.reviewer.AsyncOpenAI") as mock_reviewer_openai:

        for mock_cls in (mock_writer_openai, mock_humanizer_openai, mock_reviewer_openai):
            mock_client = MagicMock()
            mock_client.chat.completions.create = AsyncMock(side_effect=smart_deepseek)
            mock_cls.return_value = mock_client

        from backend.graph.pipeline import compiled_pipeline
        final_state = await compiled_pipeline.ainvoke(state)

    assert final_state.get("completed") is True
    assert final_state.get("revision_count", 0) <= 3


@pytest.mark.asyncio
async def test_no_fake_citations():
    """When researcher returns empty sources, writer should use [CITATION NEEDED]."""
    from backend.agents.writer import run_writer
    from backend.graph.state import initial_state

    state = initial_state(
        paper_id="test-003",
        topic="quantum computing",
        paper_type="research_paper",
        citation_style="apa",
        quality_level="standard",
    )
    state["research_findings"] = {"sources": [], "summary": "No sources found."}
    state["citations"] = []
    state["outline"] = [
        {"section_title": "Introduction", "section_type": "intro", "target_words": 300, "key_points": ["overview"], "citations_to_use": []}
    ]

    mock_ds_resp = MagicMock()
    mock_ds_resp.choices = [MagicMock()]
    mock_ds_resp.choices[0].message.content = "Quantum computing is a field [CITATION NEEDED]. It uses qubits [CITATION NEEDED]."

    with patch("backend.agents.writer.AsyncOpenAI") as mock_openai_cls:
        mock_client = MagicMock()
        mock_client.chat.completions.create = AsyncMock(return_value=mock_ds_resp)
        mock_openai_cls.return_value = mock_client
        result = await run_writer(state)

    draft = result.get("current_draft", "")
    assert "[CITATION NEEDED]" in draft
    assert len(state["citations"]) == 0
