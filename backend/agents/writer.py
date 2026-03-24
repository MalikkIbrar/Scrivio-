from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
from openai import AsyncOpenAI
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.config import settings

logger = get_logger(__name__)

CITATION_RULE = """CITATION RULE — ABSOLUTE AND NON-NEGOTIABLE:
Every factual claim must be supported by a source from the research_findings provided.
Use the available sources to support claims — they are real, verified papers.
NEVER invent author names, journal titles, DOIs, years, or page numbers.
A fabricated citation is academic fraud. It is strictly forbidden.
Only write [CITATION NEEDED] if a claim is highly specific and genuinely has NO matching source in the list provided."""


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

    # Handle references section specially
    if title.lower() in ("references", "bibliography"):
        citations = state.get("citations", [])
        lines = []
        for i, c in enumerate(citations, 1):
            authors = ", ".join(c.get("authors", []))
            year = c.get("year", "")
            t = c.get("title", "")
            url = c.get("url", "")
            doi = c.get("doi", "")
            ref = f"[{i}] {authors} ({year}). {t}."
            if doi:
                ref += f" DOI: {doi}"
            elif url:
                ref += f" {url}"
            lines.append(ref)
        return "\n".join(lines)

    user_msg = f"""Write the '{title}' section of an academic {state['paper_type']}.
Target length: {target_words} words.
Key points to cover: {', '.join(key_points) if key_points else 'as appropriate'}
Available sources (use these for citations, do not invent others):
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
        sources_text = "\n".join(
            f"- {s.get('title','(no title)')} ({s.get('year','')}) by {', '.join((s.get('authors') or [])[:2])}: {s.get('abstract','')[:150]}"
            for s in sources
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

        for section in outline:
            title = section.get("section_title", "")
            if use_deepseek:
                if title.lower() in ("references", "bibliography"):
                    content = "\n".join(
                        f"[{i}] {', '.join(c.get('authors', []))} ({c.get('year', '')}). {c.get('title', '')}. {c.get('url', '')}"
                        for i, c in enumerate(state.get("citations", []), 1)
                    )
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
                                    f"You MUST cite from these sources — do NOT write [CITATION NEEDED] if a source below is relevant:\n{sources_text[:1500]}"
                                )},
                            ],
                            temperature=0.7,
                            max_tokens=1200,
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
                                        f"You MUST cite from these sources — do NOT write [CITATION NEEDED] if a source below is relevant:\n{sources_text[:1500]}"
                                    )},
                                ],
                                temperature=0.7,
                                max_tokens=1200,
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
                                    f"You MUST cite from these sources — do NOT write [CITATION NEEDED] if a source below is relevant:\n{sources_text[:1500]}"
                                )},
                            ],
                            temperature=0.7,
                            max_tokens=1200,
                        )
                        content = resp.choices[0].message.content
                    else:
                        raise

            draft_sections.append({"title": title, "content": content})
            full_draft_parts.append(f"## {title}\n\n{content}")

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
