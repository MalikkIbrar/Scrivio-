# Scrivio — AI Research Paper Generator

Scrivio is a full-stack AI agent system that generates complete, peer-review-quality academic papers from a single topic prompt. It orchestrates 7 specialized agents across a LangGraph pipeline, streams live progress to the browser, and exports finished papers in Word, PDF, LaTeX, Markdown, or a structured project ZIP.

---

## What It Does

1. You type a research topic in the Brain Chat
2. 7 AI agents run in sequence: search academic databases → plan structure → write sections → place figures → review quality → humanize prose
3. You watch each agent's progress live on the Dashboard
4. When complete, you get a 4,000–6,000 word paper with real citations (DOIs from CrossRef, ArXiv, PubMed, Semantic Scholar)
5. Export to Word / PDF / LaTeX / Markdown / Project ZIP

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui, Framer Motion |
| Backend | FastAPI, Python 3.11, LangGraph, Celery |
| LLMs | DeepSeek (`deepseek-chat`) for writing/reviewing, Groq (`llama-3.3-70b`) for research/planning |
| Academic APIs | Semantic Scholar, ArXiv, CrossRef, PubMed (all free, no key required) |
| Database | SQLite via aiosqlite + SQLAlchemy async |
| Queue | Redis + Celery (task queue for paper generation) |
| Streaming | Server-Sent Events (SSE) via `sse-starlette` |
| Auth | PyJWT, `dev-token` accepted in development |
| Exports | python-docx, ReportLab, zipfile |

---

## Quick Start

### Prerequisites

- Python 3.11+
- Node.js 18+ / Bun
- Redis running locally (`redis-server`)
- A virtual environment at `~/rp_venv`

### 1. Clone and install

```bash
git clone git@github.com:MalikkIbrar/Scrivio-.git
cd Scrivio-

# Backend
python -m venv ~/rp_venv
~/rp_venv/bin/pip install -r backend/requirements.txt

# Frontend
cd frontend && npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env and set:
# GROQ_API_KEY=your_groq_key
# DEEPSEEK_API_KEY=your_deepseek_key
```

### 3. Start all services

```bash
# Terminal 1 — Backend API
nohup ~/rp_venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8000 > /tmp/uvicorn.log 2>&1 &

# Terminal 2 — Celery worker (paper generation runs here)
nohup ~/rp_venv/bin/celery -A backend.tasks.celery_app worker --loglevel=info --concurrency=2 > /tmp/celery.log 2>&1 &

# Terminal 3 — Frontend dev server
cd frontend && nohup npx vite --port 5173 --host > /tmp/vite.log 2>&1 &
```

### 4. Open the app

```
http://localhost:5173
```

The backend API is at `http://localhost:8000`. API docs at `http://localhost:8000/docs`.

---

## API Keys

| Key | Where to get | Used by |
|---|---|---|
| `GROQ_API_KEY` | [console.groq.com](https://console.groq.com) | Researcher, Outline Planner, Graph Placer |
| `DEEPSEEK_API_KEY` | [platform.deepseek.com](https://platform.deepseek.com) | Writer, Reviewer, Humanizer |

Both have generous free tiers. No other keys required — all academic APIs (Semantic Scholar, ArXiv, CrossRef, PubMed) are free and keyless.

---

## Features

### Paper Generation
- Submit any research topic via Brain Chat
- Attach PDFs or images before submitting — agents analyze them first
- Watch 7 agent cards update live with what each agent is doing
- Cancel any running paper from Dashboard or History (credit refunded)

### Output
- Full paper: Abstract, Introduction, Literature Review, Methodology, Results, Discussion, Conclusion, References
- Real citations with DOIs from 4 academic databases
- 8/10 citations have verified DOIs on average

### Editing
- Click "Edit" on any section in the Output page
- Edit text directly, or type instructions and hit "Regenerate with AI"
- Reset to original if you don't like the result

### Exports
- Word (.docx)
- PDF (via ReportLab)
- LaTeX (.tex)
- Markdown (.md)
- **Project ZIP** — structured folder with all formats + `references.bib` + `README.md`

### History
- All generated papers saved to SQLite
- View, search, and re-open any past paper
- Running papers show live status with auto-refresh

---

## Project Structure

```
Scrivio-/
├── backend/
│   ├── agents/          # 7 LangGraph agent nodes
│   ├── api/             # FastAPI route handlers
│   ├── graph/           # LangGraph pipeline definition
│   ├── models/          # SQLAlchemy models + Pydantic schemas
│   ├── services/        # Academic API clients, SSE, exports
│   ├── tasks/           # Celery task (paper generation)
│   └── utils/           # Auth, retry, chunker, logger
├── frontend/
│   ├── src/
│   │   ├── components/  # AgentCard, ChatPanel, AppSidebar
│   │   ├── hooks/       # useResearchStore (main state)
│   │   ├── pages/       # Dashboard, History, OutputPage, etc.
│   │   └── api/         # client.ts (all API calls)
│   └── e2e/             # Playwright tests
├── data/
│   ├── researchpilot.db # SQLite database
│   └── uploads/         # Uploaded PDFs and images
├── ARCHITECTURE.md      # Detailed system architecture
└── SETUP.md             # Original setup notes
```

---

## Running Tests

```bash
# Backend unit + integration tests (mocked LLMs)
~/rp_venv/bin/pytest backend/tests/ -v

# Frontend Playwright tests (fast, no paper generation)
cd frontend && npx playwright test e2e/paper_generation.spec.ts --grep-invert "submits topic"

# Full end-to-end paper generation test (~13 min)
cd frontend && npx playwright test e2e/paper_generation.spec.ts --timeout=900000
```

---

## Credits System

Each user starts with 3 credits (free plan). Each paper costs 1 credit. Credits are refunded if a paper fails or is cancelled.

To reset credits in development:
```bash
sqlite3 data/researchpilot.db "UPDATE users SET credits_remaining = 10"
```

---

## License

MIT

---

## Operations Panel (`/panel`) and worker supervision

One page showing a live **workers grid** (state badge, current job, heartbeat age, rate-limit countdown), a **jobs board**
(waiting / in progress / done / failed) and a **live feed**. Data arrives over SSE (`GET /api/panel/stream`), never by polling.
Backends are configurable on the page (stored in the browser) or via `VITE_API_URL` / `VITE_FOREMAN_URL` / `VITE_PANEL_SOURCES`,
so **one Panel shows Scrivio and Foreman** - both expose the same contract: `GET /api/panel/status` and `GET /api/panel/stream`
returning `{workers, jobs, events}`.

How it stays honest and unattended:
- Celery workers beat a heartbeat into Redis (`backend/tasks/panel_worker.py`). No heartbeat for `PANEL_DEAD_AFTER_S` => the worker is shown **stopped**.
- A paper job is a **lease**: the Celery task claims it atomically; a duplicate delivery of a job someone else holds is dropped.
- The API-side reaper (`backend/services/panel_reaper.py`) returns a dead worker's job to **waiting** (attempts+1) and re-sends it; after 3 attempts the paper is failed and the credit refunded.
- Celery: `acks_late`, `reject_on_worker_lost`, soft/hard time limits and a broker visibility timeout above them are the safety net if the API is down.
- A 429/quota from Groq or DeepSeek marks the worker **rate_limited** with a reset time; the job is retried at the reset and no attempt is burned.

```bash
docker run -d --rm -p 6390:6379 redis:7-alpine
REDIS_URL=redis://127.0.0.1:6390/0 python scripts/panel_acceptance_demo.py   # kill -9 a worker -> stopped <10 s -> job re-queued -> other worker finishes it
python -m pytest backend/tests/test_panel.py                                   # re-queue after worker death, no double claim, rate limit (fakeredis)
cd frontend && npx playwright test e2e/panel.spec.ts                           # Panel UI
```
