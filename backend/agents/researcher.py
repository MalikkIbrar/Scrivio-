import asyncio
import difflib
from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.services.semantic_scholar import search_semantic_scholar
from backend.services.arxiv_service import search_arxiv
from backend.services.crossref_service import search_crossref, enrich_dois
from backend.services.pubmed_service import search_pubmed
from backend.services.crawl_service import crawl_url
from backend.config import settings

logger = get_logger(__name__)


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
        try:
            query_response = await llm.ainvoke([
                SystemMessage(content="Generate exactly 3 diverse academic search queries for the given topic. Return only the queries, one per line, no numbering."),
                HumanMessage(content=f"Topic: {state['topic']}"),
            ])
        except Exception as q_err:
            if "429" in str(q_err) and ("tokens per day" in str(q_err).lower() or "TPD" in str(q_err)):
                logger.warning("researcher_70b_tpd_exceeded_switching_to_8b")
                llm = ChatGroq(api_key=settings.GROQ_API_KEY, model="llama-3.1-8b-instant", temperature=0.3)
                query_response = await llm.ainvoke([
                    SystemMessage(content="Generate exactly 3 diverse academic search queries for the given topic. Return only the queries, one per line, no numbering."),
                    HumanMessage(content=f"Topic: {state['topic']}"),
                ])
            else:
                raise
        queries = [q.strip() for q in query_response.content.strip().split("\n") if q.strip()][:3]
        if not queries:
            queries = [state["topic"]]

        # 12 parallel API calls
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
                # Filter out any entries with missing title
                all_sources.extend(s for s in r if s and s.get("title"))

        # Deduplicate and keep top 10
        unique_sources = _deduplicate(all_sources)[:10]

        # Enrich any citations missing DOIs via CrossRef title lookup
        unique_sources = await enrich_dois(unique_sources)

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
        sources_text = "\n".join(
            f"- {s.get('title','(no title)')} ({s.get('year','')}) by {', '.join((s.get('authors') or [])[:2])}: {s.get('abstract','')[:200]}"
            for s in unique_sources
        )
        try:
            summary_response = await llm.ainvoke([
                SystemMessage(content="You are a research assistant. Summarize the key themes and findings from these academic sources in 3-4 paragraphs."),
                HumanMessage(content=f"Topic: {state['topic']}\n\nSources:\n{sources_text}"),
            ])
            summary_text = summary_response.content
        except Exception as s_err:
            if "429" in str(s_err) and ("tokens per day" in str(s_err).lower() or "TPD" in str(s_err)):
                logger.warning("researcher_summary_70b_tpd_switching_to_8b")
                llm8b = ChatGroq(api_key=settings.GROQ_API_KEY, model="llama-3.1-8b-instant", temperature=0.3)
                summary_response = await llm8b.ainvoke([
                    SystemMessage(content="You are a research assistant. Summarize the key themes and findings from these academic sources in 3-4 paragraphs."),
                    HumanMessage(content=f"Topic: {state['topic']}\n\nSources:\n{sources_text}"),
                ])
                summary_text = summary_response.content
            else:
                raise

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
        return {"errors": errors, "agent_status": "researcher_error"}
