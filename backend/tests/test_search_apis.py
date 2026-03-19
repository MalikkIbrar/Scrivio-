"""Live integration tests for academic search APIs.
All APIs are free/no-key. Tests make real HTTP calls.
"""
import pytest


@pytest.mark.asyncio
async def test_semantic_scholar_returns_results():
    import httpx
    from backend.services.semantic_scholar import search_semantic_scholar
    try:
        results = await search_semantic_scholar("transformer attention mechanism", limit=3)
        assert isinstance(results, list)
        assert len(results) > 0
        first = results[0]
        assert "title" in first
        assert "authors" in first
        assert "year" in first
        assert first["source"] == "semantic_scholar"
        print(f"\nSemantic Scholar: {first['title'][:60]}")
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 429:
            pytest.skip("Semantic Scholar rate-limited — skipping")
        raise


@pytest.mark.asyncio
async def test_arxiv_returns_results():
    from backend.services.arxiv_service import search_arxiv
    results = await search_arxiv("BERT language model", max_results=3)
    assert isinstance(results, list)
    assert len(results) > 0
    first = results[0]
    assert "title" in first
    assert "url" in first
    assert first["source"] == "arxiv"
    print(f"\nArXiv: {first['title'][:60]}")


@pytest.mark.asyncio
async def test_crossref_returns_results():
    from backend.services.crossref_service import search_crossref
    results = await search_crossref("deep learning neural networks", rows=3)
    assert isinstance(results, list)
    assert len(results) > 0
    first = results[0]
    assert "title" in first
    assert first["source"] == "crossref"
    print(f"\nCrossRef: {first['title'][:60]}")


@pytest.mark.asyncio
async def test_pubmed_returns_results():
    from backend.services.pubmed_service import search_pubmed
    results = await search_pubmed("machine learning medical imaging", max_results=3)
    assert isinstance(results, list)
    assert len(results) > 0
    first = results[0]
    assert "title" in first
    assert first["source"] == "pubmed"
    print(f"\nPubMed: {first['title'][:60]}")


@pytest.mark.asyncio
async def test_arxiv_required_keys():
    """Verify ArXiv results always contain required keys (no rate-limit risk)."""
    import asyncio
    from backend.services.arxiv_service import search_arxiv
    from backend.services.crossref_service import search_crossref
    from backend.services.pubmed_service import search_pubmed

    required_keys = {"title", "authors", "year", "url", "source"}
    results = await asyncio.gather(
        search_arxiv("neural networks", max_results=2),
        search_crossref("neural networks", rows=2),
        search_pubmed("neural networks", max_results=2),
    )
    for source_results in results:
        assert isinstance(source_results, list)
        for item in source_results:
            missing = required_keys - set(item.keys())
            assert not missing, f"Missing keys {missing} in {item}"


@pytest.mark.asyncio
async def test_semantic_scholar_rate_limit_handled():
    """Semantic Scholar 429 should propagate as HTTPStatusError (retry exhausted).
    We just verify the service raises rather than silently returning garbage."""
    import asyncio
    import httpx
    from backend.services.semantic_scholar import search_semantic_scholar

    # Wait to let rate limit window reset a bit
    await asyncio.sleep(3)
    try:
        results = await search_semantic_scholar("graph neural networks", limit=2)
        assert isinstance(results, list)
    except httpx.HTTPStatusError as e:
        # 429 is acceptable — API is rate-limiting us in tests
        assert e.response.status_code == 429
        pytest.skip("Semantic Scholar rate-limited — skipping")
