import base64
from langchain_groq import ChatGroq
from langchain_core.messages import HumanMessage
from backend.graph.state import PaperState
from backend.utils.logger import get_logger
from backend.config import settings

logger = get_logger(__name__)


async def run_graph_placer(state: PaperState) -> dict:
    logger.info("agent_started", agent="graph_placer", paper_id=state["paper_id"])
    try:
        user_graphs = state.get("user_graphs", [])
        if not user_graphs:
            return {"agent_status": "graph_placer"}

        llm = ChatGroq(
            api_key=settings.GROQ_API_KEY,
            model="meta-llama/llama-4-scout-17b-16e-instruct",
            temperature=0.2,
        )

        current_draft = state.get("current_draft", "")
        figures = list(state.get("figures", []))
        figure_count = len(figures) + 1

        for graph in user_graphs:
            filename = graph.get("filename", "figure")
            b64 = graph.get("base64", "")

            if not b64:
                current_draft += f"\n\n[FIGURE PLACEHOLDER: {filename}]"
                continue

            # Validate: is this a scientific graph?
            try:
                validation_msg = HumanMessage(
                    content=[
                        {"type": "text", "text": "Is this a scientific graph, chart, data figure, or table? Answer only: yes or no"},
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                    ]
                )
                val_response = await llm.ainvoke([validation_msg])
                is_scientific = "yes" in val_response.content.lower()
            except Exception as e:
                logger.warning("graph_validation_failed", filename=filename, error=str(e))
                is_scientific = False

            if not is_scientific:
                current_draft += f"\n\n[FIGURE PLACEHOLDER: {filename}]"
                continue

            # Generate caption
            try:
                caption_msg = HumanMessage(
                    content=[
                        {"type": "text", "text": f"Write a concise academic figure caption under 20 words for this image. Start with Figure {figure_count}:"},
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
                    ]
                )
                cap_response = await llm.ainvoke([caption_msg])
                caption = cap_response.content.strip()
            except Exception:
                caption = f"Figure {figure_count}: {filename}"

            # Determine best section placement
            try:
                placement_response = await llm.ainvoke([
                    HumanMessage(content=f"Given this paper draft, which section title is most relevant for placing a figure about '{filename}'? Reply with only the section title.\n\nDraft sections:\n{current_draft[:1000]}"),
                ])
                placement = placement_response.content.strip()
            except Exception:
                placement = "Results"

            # Insert figure tag after the relevant section heading
            tag = f"\n\n[FIGURE:{filename}|CAPTION:{caption}]\n\n"
            if f"## {placement}" in current_draft:
                current_draft = current_draft.replace(f"## {placement}", f"## {placement}{tag}", 1)
            else:
                current_draft += tag

            figures.append({
                "filename": filename,
                "caption": caption,
                "section_placement": placement,
            })
            figure_count += 1

        return {
            "agent_status": "graph_placer",
            "current_draft": current_draft,
            "figures": figures,
        }
    except Exception as e:
        logger.error("agent_failed", agent="graph_placer", error=str(e))
        errors = list(state.get("errors", []))
        errors.append(f"graph_placer: {str(e)}")
        return {"errors": errors, "agent_status": "graph_placer_error"}
