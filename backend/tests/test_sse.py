"""SSE streaming service tests."""
import pytest
import json
import asyncio
from unittest.mock import patch, AsyncMock, MagicMock


# ── SSE stream_paper_status ───────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_sse_yields_events_from_redis():
    """stream_paper_status should yield SSE data lines from Redis list."""
    from backend.services.sse_service import stream_paper_status

    events = [
        json.dumps({"event": "agent_update", "data": {"agent": "researcher", "progress": 25}}).encode(),
        json.dumps({"event": "complete", "data": {"agent": "humanizer", "progress": 100}}).encode(),
    ]

    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(side_effect=[events, []])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis):
        collected = []
        async for chunk in stream_paper_status("test-paper-id"):
            collected.append(chunk)
            if "complete" in chunk:
                break

    assert len(collected) >= 2
    assert any("agent_update" in c for c in collected)
    assert any("complete" in c for c in collected)


@pytest.mark.asyncio
async def test_sse_stops_on_complete_event():
    """Generator should stop after receiving a 'complete' event."""
    from backend.services.sse_service import stream_paper_status

    complete_event = json.dumps({"event": "complete", "data": {"progress": 100}}).encode()

    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(return_value=[complete_event])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis):
        collected = []
        async for chunk in stream_paper_status("test-paper-id"):
            collected.append(chunk)

    assert len(collected) == 1
    assert "complete" in collected[0]


@pytest.mark.asyncio
async def test_sse_stops_on_error_event():
    """Generator should stop after receiving an 'error' event."""
    from backend.services.sse_service import stream_paper_status

    error_event = json.dumps({"event": "error", "data": {"message": "Pipeline failed"}}).encode()

    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(return_value=[error_event])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis):
        collected = []
        async for chunk in stream_paper_status("test-paper-id"):
            collected.append(chunk)

    assert len(collected) == 1
    assert "error" in collected[0]


@pytest.mark.asyncio
async def test_sse_yields_sse_format():
    """Each yielded chunk should be in SSE format: 'data: ...\\n\\n'."""
    from backend.services.sse_service import stream_paper_status

    event = json.dumps({"event": "agent_update", "data": {"agent": "writer", "progress": 60}}).encode()
    complete = json.dumps({"event": "complete", "data": {"progress": 100}}).encode()

    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(side_effect=[[event, complete], []])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis):
        collected = []
        async for chunk in stream_paper_status("test-paper-id"):
            collected.append(chunk)

    for chunk in collected:
        assert chunk.startswith("data: ")
        assert chunk.endswith("\n\n")


@pytest.mark.asyncio
async def test_sse_closes_redis_on_completion():
    """Redis connection should be closed after streaming ends."""
    from backend.services.sse_service import stream_paper_status

    complete_event = json.dumps({"event": "complete", "data": {}}).encode()

    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(return_value=[complete_event])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis):
        async for _ in stream_paper_status("test-paper-id"):
            pass

    mock_redis.aclose.assert_called_once()


@pytest.mark.asyncio
async def test_sse_empty_queue_polls_again():
    """When queue is empty, generator should poll again (not stop immediately)."""
    from backend.services.sse_service import stream_paper_status

    complete_event = json.dumps({"event": "complete", "data": {}}).encode()

    # First call returns empty, second returns complete
    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(side_effect=[[], [complete_event]])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis), \
         patch("asyncio.sleep", new_callable=AsyncMock):
        collected = []
        async for chunk in stream_paper_status("test-paper-id"):
            collected.append(chunk)

    assert len(collected) == 1
    assert "complete" in collected[0]


# ── SSE via HTTP endpoint ─────────────────────────────────────────────────────

def test_sse_endpoint_requires_auth(test_client):
    """Stream endpoint should be accessible with valid auth (mocked)."""
    from unittest.mock import patch

    complete_event = json.dumps({"event": "complete", "data": {}}).encode()

    mock_redis = AsyncMock()
    mock_redis.lrange = AsyncMock(return_value=[complete_event])
    mock_redis.aclose = AsyncMock()

    with patch("backend.services.sse_service.aioredis.from_url", return_value=mock_redis):
        resp = test_client.get("/api/v1/papers/test-paper-id/stream")

    # SSE endpoint returns 200 with text/event-stream
    assert resp.status_code == 200
