import json
from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
from openai import AsyncOpenAI
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.config import settings

logger = get_logger(__name__)

TEMPLATES = {
    "research_paper": ["Abstract", "Introduction", "Literature Review", "Methodology", "Results", "Discussion", "Conclusion", "References"],
    "literature_review": ["Abstract", "Introduction", "Search Strategy", "Thematic Analysis", "Synthesis", "Research Gaps", "Conclusion", "References"],
    "thesis_chapter": ["Chapter Introduction", "Background", "Theoretical Framework", "Methodology", "Findings", "Discussion", "Chapter Summary"],
    "conference": ["Abstract", "Introduction", "Related Work", "Proposed Approach", "Evaluation", "Conclusion", "References"],
    "report": ["Executive Summary", "Background", "Analysis", "Findings", "Recommendations", "Conclusion"],
}


async def _plan_with_deepseek(system_prompt: str, user_msg: str) -> list:
    """Fallback outline planning using DeepSeek when Groq is unavailable."""
    client = AsyncOpenAI(
        api_key=settings.DEEPSEEK_API_KEY,
        base_url="https://api.deepseek.com/v1",
    )
    resp = await client.chat.completions.create(
        model="deepseek-chat",
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_msg},
        ],
        temperature=0.3,
        max_tokens=4000,  # outline JSON can be large — was 2000, caused truncation
    )
    content = resp.choices[0].message.content.strip()
    if "```" in content:
        content = content.split("```")[1]
        if content.startswith("json"):
            content = content[4:]
    return json.loads(content.strip())


async def run_outline_planner(state: PaperState) -> dict:
    logger.info("agent_started", agent="outline_planner", paper_id=state["paper_id"])
    try:
        template = TEMPLATES.get(state["paper_type"], TEMPLATES["research_paper"])
        target_words = state["target_word_count"]
        sources = state.get("research_findings", {}).get("sources", [])
        source_titles = [s["title"] for s in sources[:8]]

        system_prompt = f"""You are an academic outline planner. Create a detailed outline for a {state['paper_type']}.
Required sections in order: {', '.join(template)}
Total target word count: {target_words}
Abstract is always 250 words. References section is 0 words (auto-generated).
Distribute remaining words proportionally across other sections.

Respond ONLY with valid JSON array. Each item must have:
- section_title (string, must match one of the required sections)
- section_type (string)
- target_words (integer)
- key_points (array of strings, 3-5 points)
- citations_to_use (array of strings from available sources)"""

        user_msg = f"""Topic: {state['topic']}
Citation style: {state['citation_style']}
Available sources: {json.dumps(source_titles)}
Research summary: {state.get('research_findings', {}).get('summary', '')[:500]}"""

        # Try Groq first, fall back to DeepSeek on any auth/rate error
        outline = None
        try:
            llm = ChatGroq(
                api_key=settings.GROQ_API_KEY,
                model="llama-3.1-8b-instant",
                temperature=0.3,
            )
            response = await llm.ainvoke([
                SystemMessage(content=system_prompt),
                HumanMessage(content=user_msg),
            ])
            content = response.content.strip()
            if "```" in content:
                content = content.split("```")[1]
                if content.startswith("json"):
                    content = content[4:]
            outline = json.loads(content.strip())
        except Exception as groq_err:
            err_str = str(groq_err)
            from backend.services.panel import note_rate_limit
            note_rate_limit("Groq", groq_err)
            if "401" in err_str or "429" in err_str or "expired" in err_str.lower() or "invalid" in err_str.lower():
                logger.warning("outline_planner_groq_failed_switching_to_deepseek", error=err_str[:80])
                outline = await _plan_with_deepseek(system_prompt, user_msg)
            else:
                raise

        return {"agent_status": "outline_planner", "outline": outline}
    except Exception as e:
        logger.error("agent_failed", agent="outline_planner", error=str(e))
        # Last-resort fallback: use template with empty key_points
        template = TEMPLATES.get(state["paper_type"], TEMPLATES["research_paper"])
        target = state["target_word_count"]
        n = max(len(template) - 2, 1)
        per_section = (target - 250) // n
        outline = []
        for sec in template:
            words = 250 if sec == "Abstract" else (0 if sec == "References" else per_section)
            outline.append({
                "section_title": sec,
                "section_type": sec.lower().replace(" ", "_"),
                "target_words": words,
                "key_points": [],
                "citations_to_use": [],
            })
        errors = list(state.get("errors", []))
        errors.append(f"outline_planner: {str(e)} — using template fallback")
        return {"agent_status": "outline_planner", "outline": outline, "errors": errors}
