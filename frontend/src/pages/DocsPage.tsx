import { motion } from "framer-motion";

const SECTIONS = [
  {
    title: "1. High-Level Architecture",
    content: `The system uses a **centralized Brain agent** (orchestrator) that manages specialized worker agents via a LangGraph state machine.

### Components
- **Brain Agent**: Manages state, parses intent, deploys workers, aggregates results
- **Web Searcher**: Crawlee-powered academic scraping (Semantic Scholar, arXiv, PubMed)
- **PDF Parser**: Docling/Unstructured for layout-aware extraction
- **RAG Retrieval**: Qdrant vector search for grounded data retrieval
- **Writer Agent**: Section-by-section drafting with RAG context
- **Data Scientist**: E2B sandbox for Python code execution (Matplotlib/Plotly)
- **Reviewer**: Citation verification and formatting (APA, IEEE)`,
  },
  {
    title: "2. Tech Stack",
    content: `| Layer | Technology | Purpose |
|-------|-----------|---------|
| Orchestration | **LangGraph** (Python) | Cyclic graphs, stateful memory, parallel execution |
| Worker Roles | **CrewAI** (inside LangGraph nodes) | Role-playing agent tasks |
| Scraping | **Crawlee** (Python) | Playwright headless browsing, proxy rotation |
| PDF Parsing | **Docling** (IBM) | Academic PDF layout understanding |
| Vector DB | **Qdrant** | Semantic search with metadata |
| Code Sandbox | **E2B** | Secure Python REPL for graph generation |
| Backend API | **FastAPI** | WebSocket + REST endpoints |
| Frontend | **React + Vite** (this app) | Real-time dashboard & chat |`,
  },
  {
    title: "3. API Contract",
    content: `### Backend Endpoints (FastAPI)

\`\`\`
POST /api/research/start
Body: { query: string, settings: { citationFormat: "APA"|"IEEE", focusAreas: string[] } }
Response: { sessionId: string }

WebSocket /ws/session/{sessionId}
Messages:
  → { type: "agent_status", agentId: string, status: "running"|"complete"|"error", message: string }
  → { type: "chat_message", role: "brain", content: string }
  ← { type: "user_message", content: string }
  → { type: "pipeline_complete", result: { sections: Section[], citations: Citation[], graphs: Graph[] } }

GET /api/session/{sessionId}/papers
Response: { papers: { title, authors, year, source, downloadUrl }[] }

GET /api/session/{sessionId}/output
Response: { markdown: string, citations: Citation[], graphs: string[] }

POST /api/settings/keys
Body: { brainLlmKey, workerLlmKey, embeddingKey, qdrantUrl, qdrantKey, e2bKey }
\`\`\``,
  },
  {
    title: "4. RAG Pipeline",
    content: `### Ingestion Flow
1. **Download** → Crawlee fetches PDFs from academic databases
2. **Parse** → Docling extracts text with metadata: \`{ source_file, page_number, paragraph, section }\`
3. **Chunk** → Semantic chunking (512 tokens, 50 token overlap) preserving metadata
4. **Embed** → Dense embeddings via \`text-embedding-3-small\` or Cohere
5. **Index** → Stored in Qdrant with payload metadata

### Retrieval Flow
1. Writer Agent drafts a claim
2. RAG Agent queries Qdrant with the claim as query
3. Top-K chunks returned with similarity scores
4. Writer incorporates grounded content with source metadata
5. Reviewer verifies: if claim can't be traced to a chunk → **deleted or rewritten**

### Zero-Hallucination Guarantee
- System prompt enforces: "Only use information from retrieved context"
- Every claim must have a traceable chunk with \`page_number\` and \`source_file\`
- Reviewer cross-references final output against vector DB`,
  },
  {
    title: "5. State Machine (LangGraph)",
    content: `\`\`\`
START → brain_analyze → PARALLEL[web_search, parse_existing] → rag_index → writer_draft
    → reviewer_verify → CONDITIONAL[needs_data? → data_scientist → writer_revise, done → OUTPUT]
\`\`\`

### Global State Dictionary
\`\`\`python
{
  "session_id": str,
  "query": str,
  "user_instructions": list[str],  # Updated live via chat
  "papers": list[Paper],
  "chunks": list[Chunk],
  "draft_sections": list[Section],
  "citations": list[Citation],
  "graphs": list[Graph],
  "agent_states": dict[str, AgentStatus],
  "errors": list[Error]
}
\`\`\`

### Live Chat Integration
User messages update \`user_instructions\` in the global state. Writer and Reviewer agents check this on each iteration, allowing real-time guidance without stopping the pipeline.`,
  },
  {
    title: "6. Connecting This Frontend",
    content: `### Steps to Connect
1. **Deploy your Python backend** (FastAPI + LangGraph) on Railway, Fly.io, or your server
2. **Set the Backend URL** in Settings → Brain Agent → Backend URL
3. **Configure API keys** for each service (LLM, embeddings, Qdrant, E2B)
4. The frontend connects via WebSocket for real-time agent status and chat

### Frontend ↔ Backend Communication
- **WebSocket**: Real-time agent status updates and bidirectional chat
- **REST**: Session management, paper downloads, output retrieval
- **File Downloads**: Generated graphs and final PDF output

### Environment Variables (Backend)
\`\`\`
BRAIN_LLM_API_KEY=
BRAIN_MODEL=gpt-4o
WORKER_LLM_API_KEY=
WORKER_MODEL=gpt-4o-mini
EMBEDDING_API_KEY=
EMBEDDING_MODEL=text-embedding-3-small
QDRANT_URL=
QDRANT_API_KEY=
E2B_API_KEY=
\`\`\``,
  },
];

export default function DocsPage() {
  return (
    <div className="max-w-3xl mx-auto p-6">
      <h1 className="font-display text-2xl font-bold text-foreground mb-1">System Architecture</h1>
      <p className="text-sm text-muted-foreground mb-8">
        Complete architecture documentation and API contracts for connecting your Python backend.
      </p>

      <div className="space-y-6">
        {SECTIONS.map((section, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="bg-card border border-border rounded-lg p-6"
          >
            <h2 className="font-display font-bold text-lg text-foreground mb-4">{section.title}</h2>
            <div className="prose prose-sm prose-invert max-w-none text-sm text-foreground/80 font-mono whitespace-pre-wrap">
              {section.content}
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
