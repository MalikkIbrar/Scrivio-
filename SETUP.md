# ResearchPilot — Local Setup

## Prerequisites
- Python 3.11+
- Redis (installed natively)
- Node.js 18+

## Step 1 — Get API Keys (both free)

1. **GROQ_API_KEY** — https://console.groq.com — free account, no credit card required
2. **DEEPSEEK_API_KEY** — https://platform.deepseek.com — free $5 credit on signup

## Step 2 — Configure

```bash
cp .env.example .env
# Edit .env and add your GROQ_API_KEY and DEEPSEEK_API_KEY
```

## Step 3 — Install Redis

**Linux:**
```bash
sudo apt install redis-server
redis-server
```

**macOS:**
```bash
brew install redis
redis-server
```

**Windows:**
Use WSL (recommended) or download Redis for Windows from https://github.com/microsoftarchive/redis/releases

## Step 4 — Install Backend

```bash
cd backend
pip install -r requirements.txt
crawl4ai-setup
```

## Step 5 — Start Backend (3 terminals)

**Terminal 1 — Redis:**
```bash
redis-server
```

**Terminal 2 — FastAPI:**
```bash
cd backend
uvicorn main:app --reload --port 8000
```

**Terminal 3 — Celery Worker:**
```bash
cd backend
celery -A tasks.celery_app worker --loglevel=info
```

## Step 6 — Start Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend: http://localhost:5173
API: http://localhost:8000
API Docs: http://localhost:8000/docs

## Step 7 — Verify

```bash
curl http://localhost:8000/api/v1/health
```

Expected: `{"status":"ok","version":"1.0.0","environment":"development"}`

## Development Mode

In development mode (`ENVIRONMENT=development`), the API accepts `dev-token` as a valid
auth token. The frontend sends this automatically. No login required for local testing.

## Cost Per Paper

| Service | Cost |
|---------|------|
| Groq (6 agents) | $0.00 (free tier) |
| DeepSeek Reviewer | ~$0.001 |
| Total | ~$0.001 per paper |

## Free Academic APIs Used (no key required)

| API | Coverage |
|-----|----------|
| Semantic Scholar | 200M+ academic papers |
| ArXiv | CS, Physics, Math, Bio preprints |
| CrossRef | DOI verification and citation metadata |
| PubMed | Medical and biomedical papers |

## Running Tests

```bash
cd backend
pytest tests/ -v
```
