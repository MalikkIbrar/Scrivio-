"""Full route tests with async client and mocked dependencies."""
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi.testclient import TestClient
from backend.tests.mock_llm import SAMPLE_RESULT_JSON


# ── Auth / Users ──────────────────────────────────────────────────────────────

def test_get_credits_returns_schema(test_client):
    resp = test_client.get("/api/v1/users/credits")
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data["credits_remaining"], int)
    assert isinstance(data["plan"], str)


def test_register_and_login(test_client):
    # Register
    resp = test_client.post("/api/v1/users/register", json={
        "email": "newuser@example.com",
        "password": "securepassword123",
    })
    assert resp.status_code == 200
    data = resp.json()
    assert "token" in data
    assert "user_id" in data

    # Login with same credentials
    resp2 = test_client.post("/api/v1/users/login", json={
        "email": "newuser@example.com",
        "password": "securepassword123",
    })
    assert resp2.status_code == 200
    assert "token" in resp2.json()


def test_login_wrong_password(test_client):
    # Register first
    test_client.post("/api/v1/users/register", json={
        "email": "wrongpass@example.com",
        "password": "correctpassword",
    })
    resp = test_client.post("/api/v1/users/login", json={
        "email": "wrongpass@example.com",
        "password": "wrongpassword",
    })
    assert resp.status_code == 401


# ── Health ────────────────────────────────────────────────────────────────────

def test_health_returns_ok(test_client):
    resp = test_client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_health_has_version(test_client):
    resp = test_client.get("/api/v1/health")
    assert "version" in resp.json()


def test_health_has_environment(test_client):
    resp = test_client.get("/api/v1/health")
    assert "environment" in resp.json()


# ── Paper creation validation ─────────────────────────────────────────────────

def test_create_paper_empty_topic_fails(test_client):
    resp = test_client.post("/api/v1/papers/create", json={
        "topic": "",
        "paper_type": "research_paper",
    })
    assert resp.status_code == 422


def test_create_paper_whitespace_topic_fails(test_client):
    resp = test_client.post("/api/v1/papers/create", json={
        "topic": "   ",
        "paper_type": "research_paper",
    })
    assert resp.status_code == 422


def test_create_paper_invalid_type_fails(test_client):
    resp = test_client.post("/api/v1/papers/create", json={
        "topic": "machine learning",
        "paper_type": "invalid_type",
    })
    assert resp.status_code == 422


def test_create_paper_missing_topic_fails(test_client):
    resp = test_client.post("/api/v1/papers/create", json={
        "paper_type": "research_paper",
    })
    assert resp.status_code == 422


def test_create_paper_valid(test_client):
    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    with patch("backend.api.papers.generate_paper_task", mock_task):
        resp = test_client.post("/api/v1/papers/create", json={
            "topic": "deep learning in NLP",
            "paper_type": "research_paper",
            "citation_style": "apa",
            "quality_level": "standard",
        })
    assert resp.status_code == 200
    data = resp.json()
    assert "paper_id" in data
    assert data["status"] == "queued"
    assert "/stream" in data["stream_url"]
    assert data["estimated_minutes"] > 0


def test_create_paper_all_valid_types(test_client):
    """All valid paper_type values should be accepted (credits permitting)."""
    valid_types = ["research_paper", "literature_review", "thesis_chapter"]
    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    for pt in valid_types:
        with patch("backend.api.papers.generate_paper_task", mock_task):
            resp = test_client.post("/api/v1/papers/create", json={
                "topic": f"test topic for {pt}",
                "paper_type": pt,
            })
        assert resp.status_code == 200, f"Expected 200 for paper_type={pt}, got {resp.status_code}"

    # Remaining types should also pass validation (422 would mean invalid type)
    for pt in ["conference", "report"]:
        resp = test_client.post("/api/v1/papers/create", json={
            "topic": f"test topic for {pt}",
            "paper_type": pt,
        })
        # 402 = out of credits (valid type), 200 = success — both are acceptable here
        assert resp.status_code in (200, 402), f"Unexpected status {resp.status_code} for paper_type={pt}"


def test_create_paper_deducts_credit(test_client):
    # Get initial credits
    initial = test_client.get("/api/v1/users/credits").json()["credits_remaining"]

    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    with patch("backend.api.papers.generate_paper_task", mock_task):
        test_client.post("/api/v1/papers/create", json={
            "topic": "credit deduction test",
            "paper_type": "research_paper",
        })

    after = test_client.get("/api/v1/users/credits").json()["credits_remaining"]
    assert after == initial - 1


def test_create_paper_insufficient_credits(test_client):
    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    # Drain all 3 default credits
    for _ in range(3):
        with patch("backend.api.papers.generate_paper_task", mock_task):
            test_client.post("/api/v1/papers/create", json={
                "topic": "drain credits",
                "paper_type": "research_paper",
            })

    # 4th attempt should fail with 402
    resp = test_client.post("/api/v1/papers/create", json={
        "topic": "should fail",
        "paper_type": "research_paper",
    })
    assert resp.status_code == 402


# ── Paper retrieval ───────────────────────────────────────────────────────────

def test_get_nonexistent_paper_404(test_client):
    resp = test_client.get("/api/v1/papers/does-not-exist-at-all")
    assert resp.status_code == 404


def test_get_paper_queued_status(test_client):
    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    with patch("backend.api.papers.generate_paper_task", mock_task):
        create_resp = test_client.post("/api/v1/papers/create", json={
            "topic": "status check test",
            "paper_type": "research_paper",
        })
    paper_id = create_resp.json()["paper_id"]

    resp = test_client.get(f"/api/v1/papers/{paper_id}")
    assert resp.status_code == 200
    assert resp.json()["status"] == "queued"


# ── Export ────────────────────────────────────────────────────────────────────

def test_export_invalid_format(test_client):
    # Create a paper first
    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    with patch("backend.api.papers.generate_paper_task", mock_task):
        create_resp = test_client.post("/api/v1/papers/create", json={
            "topic": "export test",
            "paper_type": "research_paper",
        })
    paper_id = create_resp.json()["paper_id"]
    resp = test_client.get(f"/api/v1/papers/{paper_id}/export/xml")
    assert resp.status_code == 400


def test_export_not_complete_paper(test_client):
    mock_task = MagicMock()
    mock_task.delay = MagicMock()
    with patch("backend.api.papers.generate_paper_task", mock_task):
        create_resp = test_client.post("/api/v1/papers/create", json={
            "topic": "export incomplete test",
            "paper_type": "research_paper",
        })
    paper_id = create_resp.json()["paper_id"]
    resp = test_client.get(f"/api/v1/papers/{paper_id}/export/docx")
    assert resp.status_code == 400


# ── 500 never exposes traceback ───────────────────────────────────────────────

def test_500_never_exposes_traceback(test_client):
    """Global exception handler should return clean JSON, not a traceback."""
    from unittest.mock import patch

    with patch("backend.api.users.get_or_create_user", side_effect=RuntimeError("boom")):
        resp = test_client.get("/api/v1/users/credits")
    assert resp.status_code == 500
    body = resp.json()
    assert "traceback" not in str(body).lower()
    assert "Traceback" not in str(body)
    assert "message" in body
