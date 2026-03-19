import pytest
from unittest.mock import patch, MagicMock, AsyncMock


def test_health_endpoint(test_client):
    """GET /api/v1/health should return 200 with status ok."""
    response = test_client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert "version" in data


def test_get_nonexistent_paper(test_client):
    """GET /api/v1/papers/fake-id should return 404, not 500."""
    response = test_client.get("/api/v1/papers/fake-id-that-does-not-exist")
    assert response.status_code == 404


def test_get_credits(test_client):
    """GET /api/v1/users/credits should return 200 with credits_remaining."""
    response = test_client.get("/api/v1/users/credits")
    assert response.status_code == 200
    data = response.json()
    assert "credits_remaining" in data
    assert "plan" in data


def test_create_paper(test_client):
    """POST /api/v1/papers/create with valid data should return 200 with paper_id."""
    mock_task = MagicMock()
    mock_task.delay = MagicMock()

    with patch("backend.api.papers.generate_paper_task", mock_task):
        response = test_client.post(
            "/api/v1/papers/create",
            json={
                "topic": "transformer architectures in NLP",
                "paper_type": "research_paper",
                "citation_style": "apa",
                "quality_level": "standard",
            },
        )

    assert response.status_code == 200
    data = response.json()
    assert "paper_id" in data
    assert data["status"] == "queued"
    assert "stream_url" in data
