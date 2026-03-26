import json as _json
import redis as _redis_mod
from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
from openai import AsyncOpenAI
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.config import settings

logger = get_logger(__name__)


def _pub_writer(paper_id: str, message: str, progress: int = 55):
    try:
        r = _redis_mod.from_url(settings.REDIS_URL)
        payload = _json.dumps({"event": "agent_update", "data": {"agent": "writer", "progress": progress, "message": message}})
        r.rpush(f"paper:{paper_id}:events", payload)
        r.expire(f"paper:{paper_id}:events", 3600)
        r.close()
    except Exception:
        pass

CITATION_RULE = """CITATION RULE — ABSOLUTE AND NON-NEGOTIABLE:
Every factual claim must be supported by a source from the provided list below.
Use ONLY the authors, years, and titles from the list — never invent any.
Format in-text citations correctly (e.g. Author et al., Year).
DO NOT include a References or Bibliography section in your output — that is generated separately.
DO NOT write [CITATION NEEDED] if a relevant source exists in the list."""


def _build_system_prompt(state: PaperState) -> str:
    revision_prefix = ""
    if state.get("revision_instructions"):
        issues = "; ".join(
            f"{r.get('section', '')}: {r.get('suggested_fix', '')}"
            for r in state["revision_instructions"]
        )
        revision_prefix = f"REVISION REQUIRED — fix these specific issues: {issues}\n\n"

    return f"""{revision_prefix}You are an expert academic writer producing formal, peer-review-quality content.
{CITATION_RULE}
Format all citations in {state['citation_style']} style.
Write in formal academic English. Use appropriate passive voice. No colloquialisms."""


async def _write_section_groq(llm, section: dict, state: PaperState, sources_text: str) -> str:
    target_words = section.get("target_words", 500)
    key_points = section.get("key_points", [])
    title = section.get("section_title", "")

    # Handle references section specially — build from structured data, never LLM
    if title.lower() in ("references", "bibliography"):
        citations = state.get("citations", [])
        lines = []
        for i, c in enumerate(citations, 1):
            authors_list = c.get("authors") or []
            if not authors_list:
                authors_str = "Unknown Author"
            elif len(authors_list) <= 3:
                authors_str = ", ".join(authors_list[:-1] + ["& " + authors_list[-1]]) if len(authors_list) > 1 else authors_list[0]
            else:
                authors_str = ", ".join(authors_list[:3]) + " et al."
            year = c.get("year") or "n.d."
            t = c.get("title") or "Untitled"
            doi = c.get("doi", "")
            url = c.get("url", "")
            ref = f"[{i}] {authors_str} ({year}). {t}."
            if doi and doi.startswith("10."):
                ref += f" https://doi.org/{doi}"
            elif url:
                ref += f" {url}"
            lines.append(ref)
        return "\n".join(lines)

    user_msg = f"""Write the '{title}' section of an academic {state['paper_type']}.
Target length: {target_words} words.
Key points to cover: {', '.join(key_points) if key_points else 'as appropriate'}
DO NOT include a References or Bibliography list at the end. Cite inline only (e.g. Author et al., Year).
Available sources — use ONLY these, never invent author names or years:
{sources_text[:2000]}"""

    # Split large sections
    if target_words > 3000:
        mid = target_words // 2
        part1 = await llm.ainvoke([
            SystemMessage(content=_build_system_prompt(state)),
            HumanMessage(content=user_msg + f"\n\nWrite the first half (~{mid} words)."),
        ])
        part2 = await llm.ainvoke([
            SystemMessage(content=_build_system_prompt(state)),
            HumanMessage(content=user_msg + f"\n\nWrite the second half (~{mid} words), continuing from the first half."),
        ])
        return part1.content + "\n\n" + part2.content

    response = await llm.ainvoke([
        SystemMessage(content=_build_system_prompt(state)),
        HumanMessage(content=user_msg),
    ])
    return response.content


async def run_writer(state: PaperState) -> dict:
    logger.info("agent_started", agent="writer", paper_id=state["paper_id"])
    try:
        sources = state.get("research_findings", {}).get("sources", [])
        # Full citation data so the model never has to guess author names or years
        sources_text = "\n".join(
            f"- [{i}] {', '.join((s.get('authors') or [])[:3])} ({s.get('year','n.d.')}). "
            f"\"{s.get('title','')}\". "
            f"{'DOI: ' + s.get('doi') if s.get('doi') else s.get('url','')}"
            f" | Abstract: {s.get('abstract','')[:120]}"
            for i, s in enumerate(sources, 1)
        )

        # Use DeepSeek for standard and publication_ready; Groq only for quick_draft
        use_deepseek = state["quality_level"] in ("standard", "publication_ready")

        if use_deepseek:
            client = AsyncOpenAI(
                api_key=settings.DEEPSEEK_API_KEY,
                base_url="https://api.deepseek.com/v1",
            )
        else:
            llm = ChatGroq(
                api_key=settings.GROQ_API_KEY,
                model="llama-3.3-70b-versatile",
                temperature=0.7,
            )

        outline = state.get("outline", [])
        draft_sections = []
        full_draft_parts = []
        total_sections = len([s for s in outline if s.get("section_title", "").lower() not in ("references", "bibliography")])
        written_count = 0

        for section in outline:
            title = section.get("section_title", "")
            # Publish per-section progress
            if title.lower() not in ("references", "bibliography"):
                pct = 55 + int((written_count / max(total_sections, 1)) * 15)
                _pub_writer(state["paper_id"], f"Writing '{title}'... ({written_count + 1}/{total_sections})", pct)
            if use_deepseek:
                if title.lower() in ("references", "bibliography"):
                    # Build clean references from structured citation data
                    lines = []
                    for i, c in enumerate(state.get("citations", []), 1):
                        authors_list = c.get("authors") or []
                        # Format: Last, F., Last, F., & Last, F.
                        if not authors_list:
                            authors_str = "Unknown Author"
                        elif len(authors_list) == 1:
                            authors_str = authors_list[0]
                        elif len(authors_list) <= 3:
                            authors_str = ", ".join(authors_list[:-1]) + ", & " + authors_list[-1]
                        else:
                            authors_str = ", ".join(authors_list[:3]) + " et al."

                        year = c.get("year") or "n.d."
                        t = c.get("title") or "Untitled"
                        doi = c.get("doi", "")
                        url = c.get("url", "")

                        ref = f"[{i}] {authors_str} ({year}). {t}."
                        if doi and doi.startswith("10."):
                            ref += f" https://doi.org/{doi}"
                        elif url:
                            ref += f" {url}"
                        lines.append(ref)
                    content = "\n".join(lines)
                else:
                    target_words = section.get("target_words", 500)
                    key_points = section.get("key_points", [])
                    sys_prompt = _build_system_prompt(state)
                    # Chunk: write in ≤800-word pieces to stay within token limits
                    chunk_size = 800
                    if target_words <= chunk_size:
                        resp = await client.chat.completions.create(
                            model="deepseek-chat",
                            messages=[
                                {"role": "system", "content": sys_prompt},
                                {"role": "user", "content": (
                                    f"Write the '{title}' section (~{target_words} words).\n"
                                    f"Key points: {', '.join(key_points) if key_points else 'as appropriate'}\n"
                                    f"DO NOT include a References or Bibliography list at the end.\n"
                                    f"Cite inline only (e.g. Author et al., Year).\n"
                                    f"Available sources — use ONLY these, never invent:\n{sources_text[:2000]}"
                                )},
                            ],
                            temperature=0.7,
                            max_tokens=2000,
                        )
                        content = resp.choices[0].message.content
                    else:
                        # Split into chunks, each ≤800 words
                        parts = []
                        remaining = target_words
                        chunk_num = 1
                        total_chunks = -(-target_words // chunk_size)  # ceiling div
                        prev_ending = ""
                        while remaining > 0:
                            this_chunk = min(chunk_size, remaining)
                            continuation = (
                                f" Continue seamlessly from: \"{prev_ending[-120:]}\"" if prev_ending else ""
                            )
                            resp = await client.chat.completions.create(
                                model="deepseek-chat",
                                messages=[
                                    {"role": "system", "content": sys_prompt},
                                    {"role": "user", "content": (
                                        f"Write part {chunk_num}/{total_chunks} of the '{title}' section "
                                        f"(~{this_chunk} words).{continuation}\n"
                                        f"Key points: {', '.join(key_points) if key_points else 'as appropriate'}\n"
                                        f"DO NOT include a References or Bibliography list at the end.\n"
                                        f"Cite inline only (e.g. Author et al., Year).\n"
                                        f"Available sources — use ONLY these, never invent:\n{sources_text[:2000]}"
                                    )},
                                ],
                                temperature=0.7,
                                max_tokens=2500,
                            )
                            chunk_text = resp.choices[0].message.content
                            parts.append(chunk_text)
                            prev_ending = chunk_text
                            remaining -= this_chunk
                            chunk_num += 1
                        content = "\n\n".join(parts)
            else:
                try:
                    content = await _write_section_groq(llm, section, state, sources_text)
                except Exception as section_err:
                    err_str = str(section_err)
                    # Fall back to DeepSeek on any Groq failure (401, 429, TPD, etc.)
                    if "401" in err_str or "429" in err_str or "tokens per day" in err_str.lower() or "TPD" in err_str or "rate_limit" in err_str.lower() or "invalid_api_key" in err_str.lower() or "expired_api_key" in err_str.lower():
                        logger.warning("writer_groq_failed_switching_to_deepseek", section=title, error=err_str[:100])
                        ds_client = AsyncOpenAI(
                            api_key=settings.DEEPSEEK_API_KEY,
                            base_url="https://api.deepseek.com/v1",
                        )
                        resp = await ds_client.chat.completions.create(
                            model="deepseek-chat",
                            messages=[
                                {"role": "system", "content": _build_system_prompt(state)},
                                {"role": "user", "content": (
                                    f"Write the '{title}' section (~{section.get('target_words', 500)} words).\n"
                                    f"Key points: {', '.join(section.get('key_points', [])) or 'as appropriate'}\n"
                                    f"DO NOT include a References or Bibliography list at the end.\n"
                                    f"Cite inline only (e.g. Author et al., Year).\n"
                                    f"Available sources — use ONLY these, never invent:\n{sources_text[:2000]}"
                                )},
                            ],
                            temperature=0.7,
                            max_tokens=2000,
                        )
                        content = resp.choices[0].message.content
                    else:
                        raise

            draft_sections.append({"title": title, "content": content})
            full_draft_parts.append(f"## {title}\n\n{content}")
            if title.lower() not in ("references", "bibliography"):
                written_count += 1

        current_draft = "\n\n---\n\n".join(full_draft_parts)
        revision_count = state.get("revision_count", 0)
        if state.get("review_result"):
            revision_count += 1

        return {
            "agent_status": "writer",
            "draft_sections": draft_sections,
            "current_draft": current_draft,
            "revision_count": revision_count,
        }
    except Exception as e:
        logger.error("agent_failed", agent="writer", error=str(e))
        errors = list(state.get("errors", []))
        errors.append(f"writer: {str(e)}")
        return {"errors": errors, "agent_status": "writer_error"}
