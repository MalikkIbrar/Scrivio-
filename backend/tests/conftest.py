import sys
import os
import asyncio
import pytest
from unittest.mock import MagicMock

# Ensure workspace root is on sys.path so `backend.xxx` imports resolve
_workspace_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _workspace_root not in sys.path:
    sys.path.insert(0, _workspace_root)

# Set test env before any backend imports — only override if not already set
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("APP_SECRET_KEY", "test-secret-key")
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
# Do NOT override real API keys — let them come from .env
# os.environ.setdefault leaves real keys intact if already loaded

from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from fastapi.testclient import TestClient
from backend.main import app
from backend.api.deps import get_current_user, get_db
from backend.models.database import Base


async def mock_current_user():
    return {"sub": "test-user-id", "email": "test@test.com"}


app.dependency_overrides[get_current_user] = mock_current_user


@pytest.fixture
def test_client():
    """Each test gets a fresh in-memory SQLite DB."""
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

    async def _setup():
        import backend.models.db_models  # noqa: register models
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    loop.run_until_complete(_setup())

    async def override_get_db():
        async with SessionLocal() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app, raise_server_exceptions=False) as client:
        yield client

    app.dependency_overrides.pop(get_db, None)

    async def _teardown():
        await engine.dispose()

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    loop.run_until_complete(_teardown())


@pytest.fixture
def mock_groq_response():
    m = MagicMock()
    m.content = "This is a mock LLM response for testing purposes."
    return m


@pytest.fixture
def mock_semantic_scholar():
    return [
        {
            "title": "Attention Is All You Need",
            "authors": ["Vaswani, A.", "Shazeer, N."],
            "year": "2017",
            "abstract": "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks.",
            "doi": "10.48550/arXiv.1706.03762",
            "url": "https://arxiv.org/abs/1706.03762",
            "source": "semantic_scholar",
        },
        {
            "title": "BERT: Pre-training of Deep Bidirectional Transformers",
            "authors": ["Devlin, J.", "Chang, M."],
            "year": "2019",
            "abstract": "We introduce a new language representation model called BERT.",
            "doi": "10.48550/arXiv.1810.04805",
            "url": "https://arxiv.org/abs/1810.04805",
            "source": "semantic_scholar",
        },
    ]


@pytest.fixture
def mock_arxiv():
    return [
        {
            "title": "GPT-4 Technical Report",
            "authors": ["OpenAI"],
            "year": "2023",
            "abstract": "We report the development of GPT-4.",
            "url": "https://arxiv.org/abs/2303.08774",
            "doi": "",
            "source": "arxiv",
        }
    ]


@pytest.fixture
def mock_crossref():
    return [
        {
            "title": "Language Models are Few-Shot Learners",
            "authors": ["Brown, T.", "Mann, B."],
            "year": "2020",
            "doi": "10.48550/arXiv.2005.14165",
            "url": "https://arxiv.org/abs/2005.14165",
            "abstract": "",
            "source": "crossref",
        }
    ]


@pytest.fixture
def mock_pubmed():
    return [
        {
            "title": "Deep learning in medical imaging",
            "authors": ["Litjens, G."],
            "year": "2017",
            "doi": "",
            "url": "https://pubmed.ncbi.nlm.nih.gov/28778026/",
            "abstract": "",
            "source": "pubmed",
        }
    ]


@pytest.fixture
def mock_crawl4ai():
    return "This is extracted text from a crawled academic paper for testing."


@pytest.fixture
def sample_paper_state():
    from backend.graph.state import initial_state
    return initial_state(
        paper_id="test-paper-id",
        topic="transformer architectures in NLP",
        paper_type="research_paper",
        citation_style="apa",
        quality_level="standard",
    )
