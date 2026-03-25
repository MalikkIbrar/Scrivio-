import re
from openai import AsyncOpenAI
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.config import settings

logger = get_logger(__name__)

HUMANIZE_PROMPT = """Rewrite this academic paragraph to sound more naturally human-written.
Vary sentence lengths. Mix active and passive voice naturally.
Keep all technical terms, all citations, all factual claims exactly unchanged.
Only change the style, not the content.
Return only the rewritten paragraph — no preamble, no explanation."""


async def run_humanizer(state: PaperState) -> dict:
    logger.info("agent_started", agent="humanizer", paper_id=state["paper_id"])
    try:
        client = AsyncOpenAI(
            api_key=settings.DEEPSEEK_API_KEY,
            base_url="https://api.deepseek.com/v1",
        )

        draft = state.get("current_draft", "")

        # Strip any stray inline reference blocks the writer may have appended
        # (lines starting with [1], [2] etc. outside the dedicated References section)
        import re
        def _strip_inline_refs(text: str) -> str:
            """Remove reference list blocks that appear inside body sections."""
            # Match blocks like "\n\nReferences\n[1] ..." or "\n\n[1] Author..."
            text = re.sub(r'\n{1,2}(?:References|Bibliography)\n(?:\[\d+\][^\n]+\n?)+', '', text, flags=re.IGNORECASE)
            return text

        paragraphs = draft.split("\n\n")
        humanized_parts = []
        in_references = False

        for para in paragraphs:
            # Detect References section header — don't humanize it
            if re.match(r'^#{0,3}\s*(References|Bibliography)\s*$', para.strip(), re.IGNORECASE):
                in_references = True
                humanized_parts.append(para)
                continue

            # Don't humanize reference list entries or headings
            if in_references or para.startswith("#") or para.startswith("[FIGURE") or re.match(r'^\[\d+\]', para.strip()):
                humanized_parts.append(para)
                continue

            in_references = False  # reset if we hit a new section header

            # Only rewrite substantive paragraphs (> 50 words)
            if len(para.split()) > 50:
            if len(para.split()) > 50:
                try:
                    resp = await client.chat.completions.create(
                        model="deepseek-chat",
                        messages=[
                            {"role": "system", "content": HUMANIZE_PROMPT},
                            {"role": "user", "content": para[:2000]},
                        ],
                        temperature=0.8,
                        max_tokens=800,
                    )
                    humanized_parts.append(resp.choices[0].message.content)
                except Exception:
                    humanized_parts.append(para)
            else:
                humanized_parts.append(para)

        final_paper = "\n\n".join(humanized_parts)

        return {
            "agent_status": "humanizer",
            "final_paper": final_paper,
            "completed": True,
        }
    except Exception as e:
        logger.error("agent_failed", agent="humanizer", error=str(e))
        errors = list(state.get("errors", []))
        errors.append(f"humanizer: {str(e)}")
        return {
            "errors": errors,
            "agent_status": "humanizer_error",
            "final_paper": state.get("current_draft", ""),
            "completed": True,
        }
