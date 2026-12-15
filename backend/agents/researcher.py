import asyncio
import difflib
from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
from openai import AsyncOpenAI
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.services.semantic_scholar import search_semantic_scholar
from backend.services.arxiv_service import search_arxiv
from backend.services.crossref_service import search_crossref, enrich_dois
from backend.services.pubmed_service import search_pubmed
from backend.services.crawl_service import crawl_url
from backend.config import settings

logger = get_logger(__name__)


def _pub(paper_id: str, message: str, progress: int = 20):
    """Publish a sub-step progress event to Redis."""
    try:
        import json, redis as _r
        r = _r.from_url(settings.REDIS_URL)
        payload = json.dumps({"event": "agent_update", "data": {"agent": "researcher", "progress": progress, "message": message}})
        r.rpush(f"paper:{paper_id}:events", payload)
        r.expire(f"paper:{paper_id}:events", 3600)
        r.close()
    except Exception:
        pass


async def _llm_invoke_with_fallback(groq_llm, messages: list, paper_id: str, task: str) -> str:
    """Try Groq first; fall back to DeepSeek on 401/429/expired errors."""
    try:
        resp = await groq_llm.ainvoke(messages)
        return resp.content
    except Exception as e:
        err = str(e)
        from backend.services.panel import note_rate_limit
        note_rate_limit("Groq", e)
        if "401" in err or "429" in err or "expired" in err.lower() or "invalid" in err.lower() or "TPD" in err:
            logger.warning("researcher_groq_failed_switching_to_deepseek", task=task, paper_id=paper_id, error=err[:80])
            ds = AsyncOpenAI(api_key=settings.DEEPSEEK_API_KEY, base_url="https://api.deepseek.com/v1")
            ds_msgs = [{"role": ("system" if m.type == "system" else "user"), "content": m.content} for m in messages]
            resp = await ds.chat.completions.create(
                model="deepseek-chat", messages=ds_msgs, temperature=0.3, max_tokens=500
            )
            return resp.choices[0].message.content
        raise


def _deduplicate(sources: list[dict]) -> list[dict]:
    seen_dois = set()
    seen_titles = []
    unique = []
    for s in sources:
        doi = s.get("doi", "").strip()
        title = s.get("title", "").lower().strip()
        if doi and doi in seen_dois:
            continue
        is_dup = any(
            difflib.SequenceMatcher(None, title, t).ratio() > 0.85
            for t in seen_titles
        )
        if is_dup:
            continue
        if doi:
            seen_dois.add(doi)
        seen_titles.append(title)
        unique.append(s)
    return unique


async def run_researcher(state: PaperState) -> dict:
    logger.info("agent_started", agent="researcher", paper_id=state["paper_id"])
    try:
        llm = ChatGroq(
            api_key=settings.GROQ_API_KEY,
            model="llama-3.3-70b-versatile",
            temperature=0.3,
        )

        # Generate 3 diverse search queries
        _pub(state["paper_id"], "Generating search queries...", 18)
        try:
            query_content = await _llm_invoke_with_fallback(llm, [
                SystemMessage(content="Generate exactly 3 diverse academic search queries for the given topic. Return only the queries, one per line, no numbering."),
                HumanMessage(content=f"Topic: {state['topic']}"),
            ], state["paper_id"], "query_generation")
        except Exception as q_err:
            logger.warning("researcher_query_gen_failed", error=str(q_err)[:80])
            query_content = state["topic"]  # fallback: use topic directly
        queries = [q.strip() for q in query_content.strip().split("\n") if q.strip()][:3]
        if not queries:
            queries = [state["topic"]]

        # 12 parallel API calls
        _pub(state["paper_id"], f"Querying Semantic Scholar, ArXiv, CrossRef, PubMed ({len(queries)} queries)...", 20)
        tasks = []
        for q in queries:
            tasks.append(search_semantic_scholar(q))
            tasks.append(search_arxiv(q))
            tasks.append(search_crossref(q))
            tasks.append(search_pubmed(q))

        results = await asyncio.gather(*tasks, return_exceptions=True)

        all_sources = []
        for r in results:
            if isinstance(r, list):
                # Filter out any entries with missing title or None
                all_sources.extend(s for s in r if s is not None and isinstance(s, dict) and s.get("title"))

        # Deduplicate and keep top 10
        unique_sources = _deduplicate(all_sources)[:10]
        _pub(state["paper_id"], f"Found {len(unique_sources)} unique sources — enriching DOIs...", 22)

        # Enrich any citations missing DOIs via CrossRef title lookup
        try:
            unique_sources = await enrich_dois(unique_sources)
        except Exception as enrich_err:
            logger.warning("enrich_dois_failed", error=str(enrich_err)[:80])
        # Filter out any None that may have slipped through
        unique_sources = [s for s in unique_sources if s is not None and isinstance(s, dict)]
        _pub(state["paper_id"], f"DOI enrichment complete — {sum(1 for s in unique_sources if s.get('doi'))} of {len(unique_sources)} have DOIs", 23)

        errors = list(state.get("errors", []))
        if len(unique_sources) < 4:
            errors.append("researcher: fewer than 4 sources found — paper may have limited citations")

        # Crawl top 3 open-access PDFs
        crawl_tasks = []
        crawl_indices = []
        for i, src in enumerate(unique_sources[:3]):
            url = src.get("url", "")
            if url and ("pdf" in url.lower() or "arxiv" in url.lower()):
                crawl_tasks.append(crawl_url(url))
                crawl_indices.append(i)

        if crawl_tasks:
            crawl_results = await asyncio.gather(*crawl_tasks, return_exceptions=True)
            for idx, cr in zip(crawl_indices, crawl_results):
                if isinstance(cr, str) and cr:
                    unique_sources[idx]["full_text"] = cr

        # Generate research summary
        _pub(state["paper_id"], "Synthesizing research findings into summary...", 24)
        sources_text = "\n".join(
            f"- {s.get('title','(no title)')} ({s.get('year','')}) by {', '.join((s.get('authors') or [])[:2])}: {s.get('abstract','')[:200]}"
            for s in unique_sources
        )
        try:
            summary_text = await _llm_invoke_with_fallback(llm, [
                SystemMessage(content="You are a research assistant. Summarize the key themes and findings from these academic sources in 3-4 paragraphs."),
                HumanMessage(content=f"Topic: {state['topic']}\n\nSources:\n{sources_text}"),
            ], state["paper_id"], "summary")
        except Exception as s_err:
            logger.warning("researcher_summary_failed", error=str(s_err)[:80])
            summary_text = f"Research on {state['topic']} drawing from {len(unique_sources)} academic sources."

        research_findings = {
            "sources": unique_sources,
            "summary": summary_text,
        }

        return {
            "agent_status": "researcher",
            "research_findings": research_findings,
            "citations": unique_sources,
            "errors": errors,
        }
    except Exception as e:
        logger.error("agent_failed", agent="researcher", error=str(e))
        errors = list(state.get("errors", []))
        errors.append(f"researcher: {str(e)}")
        # Return empty but valid state so pipeline can continue
        return {
            "errors": errors,
            "agent_status": "researcher_error",
            "research_findings": {"sources": [], "summary": f"Research on {state.get('topic', '')} — sources unavailable due to API error."},
            "citations": [],
        }
