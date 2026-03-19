import json
from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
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


async def run_outline_planner(state: PaperState) -> dict:
    logger.info("agent_started", agent="outline_planner", paper_id=state["paper_id"])
    try:
        llm = ChatGroq(
            api_key=settings.GROQ_API_KEY,
            model="llama-3.1-8b-instant",
            temperature=0.3,
        )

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

        response = await llm.ainvoke([
            SystemMessage(content=system_prompt),
            HumanMessage(content=user_msg),
        ])

        # Parse JSON from response
        content = response.content.strip()
        # Extract JSON array if wrapped in markdown
        if "```" in content:
            content = content.split("```")[1]
            if content.startswith("json"):
                content = content[4:]
        outline = json.loads(content.strip())

        return {"agent_status": "outline_planner", "outline": outline}
    except Exception as e:
        logger.error("agent_failed", agent="outline_planner", error=str(e))
        # Fallback: use template directly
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
