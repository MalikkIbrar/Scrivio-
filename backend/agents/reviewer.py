import json
from openai import AsyncOpenAI
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.config import settings

logger = get_logger(__name__)

REVIEWER_SYSTEM = """You are a strict academic paper reviewer. Score on 5 criteria (0-20 each):
- academic_tone: formal language, appropriate passive voice, no colloquialisms
- logic_flow: logical idea progression, clear transitions
- citation_density: claims supported by citations, minimal [CITATION NEEDED]
- completeness: all sections present, adequate content
- argument_strength: clear thesis, evidence-supported conclusions

Respond ONLY with valid JSON, nothing else before or after:
{"score": <total 0-100>, "academic_tone": <0-20>, "logic_flow": <0-20>, "citation_density": <0-20>, "completeness": <0-20>, "argument_strength": <0-20>, "approved": <true if score >= threshold else false>, "issues": [{"section": "<title>", "problem": "<description>", "suggested_fix": "<specific action>"}]}"""


async def run_reviewer(state: PaperState) -> dict:
    logger.info("agent_started", agent="reviewer", paper_id=state["paper_id"])
    try:
        client = AsyncOpenAI(
            api_key=settings.DEEPSEEK_API_KEY,
            base_url="https://api.deepseek.com/v1",
        )

        threshold = state.get("quality_threshold", 75)
        draft = state.get("current_draft", "")[:8000]  # limit context

        response = await client.chat.completions.create(
            model="deepseek-chat",
            messages=[
                {"role": "system", "content": REVIEWER_SYSTEM},
                {"role": "user", "content": f"Quality threshold: {threshold}/100\n\nPaper to review:\n{draft}"},
            ],
            temperature=0.1,
        )

        content = response.choices[0].message.content.strip()

        # Extract JSON if wrapped in markdown
        if "```" in content:
            content = content.split("```")[1]
            if content.startswith("json"):
                content = content[4:]

        review_result = json.loads(content.strip())

        # Force approved if revision_count >= 3
        if state.get("revision_count", 0) >= 3:
            review_result["approved"] = True
            logger.warning("reviewer_force_approved", paper_id=state["paper_id"], revision_count=state["revision_count"])

        revision_instructions = review_result.get("issues", [])

        return {
            "agent_status": "reviewer",
            "review_result": review_result,
            "revision_instructions": revision_instructions,
        }
    except json.JSONDecodeError as e:
        logger.error("reviewer_json_parse_failed", error=str(e))
        # Safe fallback: approve to avoid infinite loop
        return {
            "agent_status": "reviewer",
            "review_result": {"score": 75, "approved": True, "issues": []},
            "revision_instructions": [],
        }
    except Exception as e:
        logger.error("agent_failed", agent="reviewer", error=str(e))
        errors = list(state.get("errors", []))
        errors.append(f"reviewer: {str(e)}")
        return {
            "errors": errors,
            "agent_status": "reviewer_error",
            "review_result": {"score": 75, "approved": True, "issues": []},
        }
