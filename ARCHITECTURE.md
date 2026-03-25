# Scrivio — System Architecture

This document explains how every part of Scrivio works, how the pieces connect, and why each decision was made. Read this before touching any core code.

---

## High-Level Flow

```
User types topic
      │
      ▼
Frontend (React)
  └─ POST /api/v1/papers/create
        │
        ▼
  FastAPI (uvicorn)
  └─ Creates Paper row (status=queued)
  └─ Dispatches Celery task
  └─ Returns paper_id + stream_url
        │
        ▼
  Celery Worker (separate process)
  └─ Runs LangGraph pipeline (7 agents, ~10-13 min)
  └─ Each agent publishes progress to Redis
  └─ On complete: writes result_json to SQLite
        │
        ▼
  SSE Stream (EventSourceResponse)
  └─ Frontend polls Redis list every 0.5s
  └─ Sends events to browser as they arrive
        │
        ▼
Frontend receives events
  └─ Updates agent cards (RUNNING → COMPLETE)
  └─ Posts chat messages per agent
  └─ Polls DB every 5s for completion
  └─ On complete: fetches full paper, shows link
```

---

## Backend Architecture

### FastAPI App (`backend/main.py`)

The entry point. Registers 5 routers:
- `/api/v1/papers` — paper CRUD, streaming, export
- `/api/v1/upload` — PDF and image upload
- `/api/v1/users` — register, login, credits
- `/api/v1/health` — health check
- CORS configured for `localhost:5173` and `localhost:3000`

Startup: creates all SQLite tables via `Base.metadata.create_all()`.

### Database (`backend/models/`)

**SQLite via aiosqlite + SQLAlchemy async**. Three tables:

```
users
  id (UUID string, PK)
  email (nullable — dev mode uses sub="dev-user-id")
  password_hash
  plan (free/pro)
  credits_remaining (int, default 3)
  created_at

papers
  id (UUID string, PK)
  user_id (FK → users)
  topic (string)
  name (human-readable title, generated from topic)
  paper_type (research_paper | literature_review | thesis_chapter | conference | report)
  citation_style (apa | mla | chicago | ieee | harvard)
  quality_level (quick_draft | standard | publication_ready)
  status (queued | running | complete | failed)
  result_json (JSON — final paper, sections, citations, figures)
  word_count (int)
  error_message (string, nullable)
  revision_count (int)
  created_at / completed_at

uploaded_files
  id (UUID string, PK)
  user_id (FK → users)
  paper_id (FK → papers, nullable)
  file_type (pdf | graph)
  filename
  content_json (JSON — {chunks: [...]} for PDFs, {base64: "..."} for images)
  file_size_bytes
  created_at
```

**Why SQLite?** Zero infrastructure. The app runs entirely locally. For production, swap `sqlite+aiosqlite` for `postgresql+asyncpg` in `DATABASE_URL`.

### Authentication (`backend/utils/auth.py`, `backend/api/deps.py`)

PyJWT. Every request requires `Authorization: Bearer <token>`.

In development, `dev-token` is accepted and maps to `sub="dev-user-id"`. The `get_or_create_user()` function in `credit_service.py` creates the user row on first use.

`get_current_user` dependency decodes the JWT and returns `{"sub": user_id}`. All route handlers use `Depends(get_current_user)`.

### Paper Creation Flow (`backend/api/papers.py`)

```
POST /api/v1/papers/create
  1. Validate request (topic, paper_type, quality_level)
  2. get_or_create_user() — find or create user row
  3. Check credits_remaining >= 1
  4. Create Paper row (status=queued)
  5. deduct_credit() — credits_remaining -= 1
  6. Load uploaded file content from DB (if file_ids provided)
  7. Build initial LangGraph state dict
  8. generate_paper_task.delay(paper_id, state_dict) — dispatch to Celery
  9. Return {paper_id, name, status, stream_url, estimated_minutes}
```

### Celery Task (`backend/tasks/paper_tasks.py`)

Runs in a separate process. Uses `asyncio.run()` to execute the async LangGraph pipeline synchronously (Celery workers are sync).

```
generate_paper_task(paper_id, initial_state_dict)
  1. Publish "Starting pipeline..." to Redis
  2. Set paper.status = "running" in SQLite
  3. asyncio.run(_run_pipeline(...))
     └─ compiled_pipeline.ainvoke(state)  ← LangGraph runs all 7 agents
  4. Post-process: deduplicate reference sections
  5. Write result_json + word_count to SQLite (status=complete)
  6. Publish "complete" event to Redis
  On error:
  7. Set status=failed, refund credit
  8. Publish "error" event to Redis
```

**Why Celery?** Paper generation takes 10-13 minutes. FastAPI can't block a request handler for that long. Celery runs the pipeline in a background worker process, keeping the API responsive.

**Why Redis?** Celery uses Redis as its message broker. We also use Redis lists (`paper:{id}:events`) to stream progress events from the worker to the SSE endpoint. The worker pushes events; the SSE endpoint reads them.

### LangGraph Pipeline (`backend/graph/pipeline.py`)

LangGraph is a state machine framework built on top of LangChain. The pipeline is a directed graph of agent nodes.

```
orchestrator → researcher → outline_planner → writer → graph_placer → reviewer
                                                                           │
                                              ┌────────────────────────────┤
                                              │ should_revise?             │
                                              │  score < 75 AND            │
                                              │  revision_count < 3        │
                                              ▼                            ▼
                                           writer (revision)          humanizer → END
```

Each node is wrapped with `_wrap()` which publishes a Redis progress event before the agent runs. This is how the frontend gets per-agent updates.

**State** (`backend/graph/state.py`): A `TypedDict` that flows through every node. Each agent reads from state and returns a dict of updates. LangGraph merges the updates into the state automatically.

Key state fields:
- `paper_id`, `topic`, `paper_type`, `citation_style`, `quality_level`
- `research_findings` — output of researcher (sources + summary)
- `outline` — list of section dicts from outline_planner
- `draft_sections` — list of {title, content} from writer
- `current_draft` — full draft string (for reviewer/humanizer)
- `review_result` — {score, approved, issues} from reviewer
- `revision_instructions` — list of {section, suggested_fix}
- `final_paper` — humanized final output
- `citations` — list of citation dicts with DOI/URL
- `errors` — accumulated error messages

### The 7 Agents

#### 1. Orchestrator (`backend/agents/orchestrator.py`)
Sets `quality_threshold` (75 for standard, 85 for publication_ready) and `target_word_count` (3000/4000/6000). Passes state through unchanged otherwise.

#### 2. Researcher (`backend/agents/researcher.py`)
- Uses Groq `llama-3.3-70b` to generate 3 diverse search queries from the topic
- Falls back to DeepSeek if Groq returns 401/429
- Runs 12 parallel API calls: 3 queries × 4 sources (Semantic Scholar, ArXiv, CrossRef, PubMed)
- Deduplicates by DOI and title similarity (>85% = duplicate)
- Calls `enrich_dois()` — CrossRef title lookup for any citation missing a DOI
- Generates a research summary with Groq/DeepSeek
- Returns top 10 unique sources

**DOI enrichment**: ArXiv papers have DOIs in their `<link title="doi">` tag. PubMed DOIs come from `efetch` XML. Any remaining missing DOIs get a CrossRef title lookup with 0.80 similarity threshold.

#### 3. Outline Planner (`backend/agents/outline_planner.py`)
- Uses Groq `llama-3.1-8b-instant` (fast, cheap)
- Falls back to DeepSeek on Groq failure
- Returns a JSON array of section objects: `{section_title, target_words, key_points, citations_to_use}`
- Falls back to a hardcoded template if LLM fails (ensures pipeline never breaks)

Templates by paper type:
- `research_paper`: Abstract, Introduction, Literature Review, Methodology, Results, Discussion, Conclusion, References
- `literature_review`: Abstract, Introduction, Search Strategy, Thematic Analysis, Synthesis, Research Gaps, Conclusion, References
- etc.

#### 4. Writer (`backend/agents/writer.py`)
The most complex agent. Writes each section from the outline.

**Model selection**:
- `standard` / `publication_ready` → DeepSeek `deepseek-chat`
- `quick_draft` → Groq `llama-3.3-70b` (falls back to DeepSeek on 401)

**Chunking**: Sections > 800 words are split into chunks. Each chunk gets a continuation prompt with the last 120 chars of the previous chunk to maintain flow.

**Citation rule**: Every prompt explicitly says "DO NOT include a References section — cite inline only (Author et al., Year)". The References section is built from structured data, never by the LLM.

**Sources text**: Passed to every section prompt as a numbered list with full author names, year, title, and DOI/URL — so the model never has to guess citation data.

**Token limits**: `max_tokens=2000` for normal sections, `2500` for chunks. Previously 1200 which caused mid-sentence cutoffs.

#### 5. Graph Placer (`backend/agents/graph_placer.py`)
Analyzes the draft and user-uploaded images. Inserts `[FIGURE: filename | caption]` markers at appropriate section boundaries. If no images were uploaded, passes through unchanged.

#### 6. Reviewer (`backend/agents/reviewer.py`)
Uses DeepSeek to score the paper on 5 criteria (0-20 each):
- academic_tone, logic_flow, citation_density, completeness, argument_strength

Returns JSON: `{score, approved, issues: [{section, problem, suggested_fix}]}`.

If `score >= threshold` → `approved=true` → pipeline proceeds to humanizer.
If `score < threshold` AND `revision_count < 3` → pipeline loops back to writer with `revision_instructions`.
After 3 revisions, `approved` is forced to `true` to prevent infinite loops.

#### 7. Humanizer (`backend/agents/humanizer.py`)
Uses DeepSeek to rewrite each paragraph (>50 words) to sound more naturally human-written. Varies sentence length, mixes active/passive voice. Never changes citations, technical terms, or factual claims.

Skips: headings, reference list entries, figure markers.

### Academic API Services

| Service | File | Notes |
|---|---|---|
| Semantic Scholar | `semantic_scholar.py` | Returns DOI from `externalIds.DOI` |
| ArXiv | `arxiv_service.py` | Parses `<link title="doi">` for DOI |
| CrossRef | `crossref_service.py` | Search + `enrich_dois()` for missing DOIs |
| PubMed | `pubmed_service.py` | `esearch` + `esummary` + `efetch` for DOIs |

All use `@async_retry` decorator (3 retries, exponential backoff).

### SSE Streaming (`backend/services/sse_service.py`)

```python
async def stream_paper_status(paper_id):
    r = aioredis.from_url(REDIS_URL)
    key = f"paper:{paper_id}:events"
    index = 0
    while True:
        events = await r.lrange(key, index, -1)  # read new events
        for event in events:
            yield event_str  # raw JSON — EventSourceResponse adds "data: " prefix
            index += 1
            if event is complete/error: return
        await asyncio.sleep(0.5)  # poll Redis every 500ms
        # heartbeat comment every 15s to keep connection alive
```

**Why Redis list?** The Celery worker (separate process) can't share memory with the FastAPI process. Redis is the IPC mechanism. The worker `rpush`es events; the SSE endpoint `lrange`s them.

**Why not WebSocket?** SSE is simpler for one-way server→client streaming. The frontend only needs to receive events, not send them during generation.

### Export Service (`backend/services/export_service.py`)

| Format | Library | Notes |
|---|---|---|
| DOCX | python-docx | Headings + paragraphs |
| PDF | ReportLab | Justified body text, heading styles |
| LaTeX | string formatting | `\documentclass{article}` + `\section{}` |
| Markdown | string formatting | `## heading` + content |
| ZIP | zipfile | All 4 formats + `references.bib` + `README.md` |

The ZIP creates a structured project folder named after the paper title.

---

## Frontend Architecture

### State Management (`frontend/src/hooks/useResearchStore.ts`)

Single custom hook that owns all application state. No Redux, no Zustand — just `useState` + `useCallback` + `useRef`.

Key state:
- `agents[]` — 7 agent cards with status/progress/lastMessage
- `messages[]` — Brain Chat messages
- `isProcessing` — whether a paper is being generated
- `currentPaper` — full paper result (set on completion)
- `activePaperId` — paper_id of the currently running paper
- `connectionStatus` — connected/disconnected/error

Key refs (survive re-renders, don't trigger re-renders):
- `stopStreamRef` — function to abort the SSE fetch
- `pollIntervalRef` — setInterval handle for DB polling

**`sendMessage()` flow**:
1. Add user message to chat
2. Set Brain card to PENDING immediately
3. `POST /api/v1/papers/create` → get paper_id
4. Start SSE stream → `onEvent` updates agent cards + posts chat messages
5. Start 5s poll interval → checks DB status, rotates working hints
6. On complete (SSE or poll): fetch full paper, post completion message

**`cancelPaper()` flow**:
1. `DELETE /api/v1/papers/:id`
2. Stop SSE stream (abort controller)
3. Clear poll interval
4. Reset all agents to IDLE
5. Post "Research cancelled" message

### Component Tree

```
App
├── AppSidebar (nav links)
└── Routes
    ├── Dashboard
    │   ├── AgentCard × 7 (left panel)
    │   └── ChatPanel (right panel)
    │       ├── Message list (ReactMarkdown)
    │       ├── File attachment chips
    │       └── Auto-expanding textarea input
    ├── HistoryPage (lists all papers from API)
    ├── OutputPage (loads paper by ID, inline editing)
    ├── PapersPage (My Library — reference PDF uploads)
    ├── SettingsPage (API keys, backend URL)
    └── DocsPage (architecture overview)
```

### API Client (`frontend/src/api/client.ts`)

All backend calls go through this single file. Uses native `fetch`. No axios.

SSE streaming uses `fetch` + `ReadableStream` + `AbortController` (not `EventSource`) because `EventSource` can't send auth headers.

SSE parsing:
```
buffer += decoded chunk
split on "\n\n"
for each part:
  strip "data: " prefix
  JSON.parse → {event, data}
  dispatch to onEvent/onComplete/onError
```

### Agent Card Updates

Two mechanisms work together:

1. **SSE events** (real-time, from Redis): When an agent starts, the pipeline publishes `{event: "agent_update", data: {agent, progress, message}}`. The frontend maps agent names to card IDs and sets `status: "running"`. Previous running agent gets `status: "complete"`.

2. **Poll interval** (5s fallback): Rotates working hints on the currently active card (e.g. "Writing Abstract..." → "Drafting Introduction..."). Also checks DB for completion. Handles the case where SSE drops or the paper was queued waiting for a worker.

---

## Data Flow Diagram

```
Browser                    FastAPI                  Celery Worker           Redis
  │                           │                          │                    │
  │── POST /papers/create ───►│                          │                    │
  │◄── {paper_id, stream_url} │                          │                    │
  │                           │── task.delay() ─────────►│                    │
  │── GET /papers/:id/stream ►│                          │                    │
  │                           │◄── lrange(events) ───────────────────────────►│
  │                           │                          │── rpush(event) ───►│
  │◄── data: {agent_update} ──│                          │                    │
  │                           │                          │── rpush(event) ───►│
  │◄── data: {agent_update} ──│                          │                    │
  │                           │                          │── rpush(complete) ►│
  │◄── data: {complete} ──────│                          │                    │
  │                           │                          │                    │
  │── GET /papers/:id ────────►│                         │                    │
  │◄── {final_paper, ...} ────│                          │                    │
```

---

## Configuration (`backend/config.py`)

All config via environment variables (`.env` file):

| Variable | Default | Description |
|---|---|---|
| `GROQ_API_KEY` | required | Groq API key |
| `DEEPSEEK_API_KEY` | required | DeepSeek API key |
| `DATABASE_URL` | `sqlite+aiosqlite:///./data/researchpilot.db` | SQLAlchemy URL |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection |
| `JWT_SECRET` | `dev-secret-key` | JWT signing key |
| `ENVIRONMENT` | `development` | `development` accepts `dev-token` |
| `UPLOADS_DIR` | `./data/uploads` | Where uploaded files are stored |

Uses Pydantic `BaseSettings` with `extra = "ignore"` so unknown env vars don't crash startup.

---

## Error Handling Strategy

| Layer | Strategy |
|---|---|
| Academic APIs | `@async_retry` — 3 retries, exponential backoff, silent fail returns `[]` |
| Groq 401/429 | All agents fall back to DeepSeek automatically |
| LLM JSON parse | Reviewer falls back to `{score: 75, approved: True}` to avoid infinite loops |
| Outline planner | Falls back to hardcoded template if LLM fails |
| Writer section | Falls back to DeepSeek if Groq fails |
| Pipeline crash | Celery catches exception, sets `status=failed`, refunds credit |
| SSE drop | Frontend poll interval detects completion from DB |
| Cancel | `DELETE /papers/:id` marks failed + refunds credit |

---

## Known Limitations

1. **Single-user SQLite**: Works fine locally. For multi-user production, migrate to PostgreSQL.
2. **Celery concurrency=2**: Two papers can run simultaneously. More workers = more API rate limit pressure.
3. **No paper cancellation in Celery**: Cancelling marks the DB row as failed but the Celery task keeps running until it finishes or errors. The frontend stops showing progress, but the worker is still consuming API credits. A proper fix requires Celery task revocation + worker signal handling.
4. **DeepSeek rate limits**: The writer makes many sequential API calls. If DeepSeek rate-limits, sections may be delayed. The retry decorator handles transient errors.
5. **ArXiv preprints**: Papers only on ArXiv (never formally published) have no DOI. This is correct behavior — they genuinely don't have one.

---

## Adding a New Agent

1. Create `backend/agents/my_agent.py` with `async def run_my_agent(state: PaperState) -> dict`
2. Add the node to `backend/graph/pipeline.py`: `graph.add_node("my_agent", _wrap("my_agent", run_my_agent))`
3. Add edges: `graph.add_edge("previous_agent", "my_agent")` and `graph.add_edge("my_agent", "next_agent")`
4. Add progress info to `AGENT_PROGRESS` dict in `pipeline.py`
5. Add agent card mapping in `useResearchStore.ts` `agentMap`
6. Add working hints in `WORKING_HINTS` in `useResearchStore.ts`

---

## Adding a New Export Format

1. Add `export_to_xyz(result_json)` function in `backend/services/export_service.py`
2. Add the format to the `export()` dispatcher function
3. Add the format to the allowed list in `backend/api/papers.py` `export_paper()`
4. Add the format to the `exportPaper()` type in `frontend/src/api/client.ts`
5. Add a button in `frontend/src/pages/OutputPage.tsx`
