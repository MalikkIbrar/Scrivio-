import uuid
import json
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sse_starlette.sse import EventSourceResponse
from backend.api.deps import get_db, get_current_user
from backend.models.db_models import Paper, UploadedFile
from backend.models.schemas import (
    PaperCreateRequest, PaperCreateResponse, PaperStatusResponse,
    PaperResultResponse, RegenerateRequest,
)
from backend.services.credit_service import get_or_create_user, deduct_credit
from backend.services.sse_service import stream_paper_status
from backend.services.export_service import export
from backend.graph.state import initial_state
from backend.tasks.paper_tasks import generate_paper_task

router = APIRouter(prefix="/papers")


def generate_paper_name(topic: str) -> str:
    """Generate a human-readable paper name from the topic."""
    words = topic.strip().split()
    name_words = [w.capitalize() for w in words[:7]]
    name = " ".join(name_words)
    if len(words) > 7:
        name += "..."
    return name


@router.get("")
async def list_papers(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all papers for the current user, newest first."""
    result = await db.execute(
        select(Paper)
        .where(Paper.user_id == current_user["sub"])
        .order_by(Paper.created_at.desc())
    )
    papers = result.scalars().all()
    return [
        {
            "paper_id": p.id,
            "name": p.name,
            "topic": p.topic,
            "status": p.status,
            "word_count": p.word_count,
            "citation_count": len((p.result_json or {}).get("citations", [])) if p.result_json else 0,
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "completed_at": p.completed_at.isoformat() if p.completed_at else None,
        }
        for p in papers
    ]


@router.post("/create", response_model=PaperCreateResponse)
async def create_paper(
    req: PaperCreateRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user = await get_or_create_user(current_user["sub"], db)

    if user.credits_remaining < 1:
        raise HTTPException(status_code=402, detail="Insufficient credits")

    paper_id = str(uuid.uuid4())
    paper = Paper(
        id=paper_id,
        user_id=user.id,
        topic=req.topic,
        name=generate_paper_name(req.topic),
        paper_type=req.paper_type,
        citation_style=req.citation_style,
        quality_level=req.quality_level,
        status="queued",
    )
    db.add(paper)

    # Deduct credit
    await deduct_credit(user.id, db)
    await db.flush()

    # Load uploaded file content
    user_context = []
    user_graphs = []

    if req.file_ids:
        result = await db.execute(
            select(UploadedFile).where(UploadedFile.id.in_(req.file_ids))
        )
        for f in result.scalars().all():
            chunks = f.content_json.get("chunks", [])
            user_context.append({"filename": f.filename, "chunks": chunks})

    if req.graph_ids:
        result = await db.execute(
            select(UploadedFile).where(UploadedFile.id.in_(req.graph_ids))
        )
        for f in result.scalars().all():
            user_graphs.append({
                "filename": f.filename,
                "base64": f.content_json.get("base64", ""),
            })

    # Build initial state
    state = initial_state(
        paper_id=paper_id,
        topic=req.topic,
        paper_type=req.paper_type,
        citation_style=req.citation_style,
        quality_level=req.quality_level,
        user_context=user_context,
        user_graphs=user_graphs,
    )

    # Dispatch Celery task
    from backend.services import panel
    try:
        panel.get_store().enqueue(paper_id, req.topic[:80], "tasks.generate_paper", [paper_id, dict(state)])
    except Exception:  # noqa: BLE001 - Panel bookkeeping must never block paper creation
        pass
    generate_paper_task.delay(paper_id, dict(state))

    estimated = {"quick_draft": 3, "standard": 8, "publication_ready": 15}.get(req.quality_level, 8)

    return PaperCreateResponse(
        paper_id=paper_id,
        name=generate_paper_name(req.topic),
        status="queued",
        stream_url=f"/api/v1/papers/{paper_id}/stream",
        estimated_minutes=estimated,
    )


@router.delete("/{paper_id}")
async def cancel_paper(
    paper_id: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Cancel a running or queued paper and refund the credit."""
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    if paper.user_id != current_user["sub"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if paper.status not in ("queued", "running"):
        raise HTTPException(status_code=400, detail="Only queued or running papers can be cancelled")

    paper.status = "failed"
    paper.error_message = "Cancelled by user"

    # Refund credit
    from backend.services.credit_service import get_or_create_user
    user = await get_or_create_user(current_user["sub"], db)
    user.credits_remaining += 1
    await db.flush()

    return {"status": "cancelled", "paper_id": paper_id}


@router.get("/{paper_id}/events")
async def get_paper_events(
    paper_id: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return all published events for a paper — Redis first, DB synthetic fallback."""
    from backend.config import settings as cfg

    # Try Redis first
    events = []
    redis_error = None
    try:
        import redis as _redis
        r = _redis.from_url(cfg.REDIS_URL)
        raw = r.lrange(f"paper:{paper_id}:events", 0, -1)
        r.close()
        events = [json.loads(item) for item in raw if item]
    except Exception as e:
        redis_error = str(e)
        import logging
        logging.getLogger("uvicorn").warning(f"Redis events fetch failed for {paper_id}: {e}")

    if events:
        return {"events": events, "source": "redis"}

    if redis_error:
        import logging
        logging.getLogger("uvicorn").warning(f"Falling back to db_synthetic. Redis error: {redis_error}")

    # Redis empty or expired — build synthetic events from DB status
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")

    agent_sequence = [
        ("orchestrator",    5,  "Setting up paper parameters..."),
        ("researcher",      20, "Searching academic databases..."),
        ("outline_planner", 35, "Planning paper structure..."),
        ("writer",          55, "Writing paper sections..."),
        ("graph_placer",    70, "Placing figures..."),
        ("reviewer",        80, "Reviewing quality..."),
        ("humanizer",       92, "Finalizing and humanizing paper..."),
    ]
    synthetic = []
    if paper.status in ("complete", "running", "failed"):
        for agent, progress, message in agent_sequence:
            synthetic.append({"event": "agent_update", "data": {"agent": agent, "progress": progress, "message": message}})
        if paper.status == "complete":
            synthetic.append({"event": "complete", "data": {"agent": "humanizer", "progress": 100, "message": f"Paper complete — {paper.word_count or 0} words"}})

    return {"events": synthetic, "source": "db_synthetic"}


@router.get("/{paper_id}/stream")
async def stream_paper(
    paper_id: str,
    current_user: dict = Depends(get_current_user),
):
    return EventSourceResponse(
        stream_paper_status(paper_id),
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/{paper_id}")
async def get_paper(
    paper_id: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")

    if paper.status != "complete":
        return PaperStatusResponse(
            paper_id=paper_id,
            name=paper.name,
            status=paper.status,
            agent_status=None,
            word_count=paper.word_count,
        )

    rj = paper.result_json or {}
    return PaperResultResponse(
        paper_id=paper_id,
        name=paper.name,
        status=paper.status,
        word_count=paper.word_count,
        final_paper=rj.get("final_paper", ""),
        citations=rj.get("citations", []),
        figures=rj.get("figures", []),
        sections=rj.get("sections", []),
    )


@router.post("/{paper_id}/regenerate")
async def regenerate_section(
    paper_id: str,
    req: RegenerateRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    if paper.user_id != current_user["sub"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if paper.status != "complete":
        raise HTTPException(status_code=400, detail="Paper must be complete to regenerate sections")

    rj = paper.result_json or {}
    sections = rj.get("sections", [])

    # Find the section
    section_idx = next(
        (i for i, s in enumerate(sections) if s.get("title", "").lower() == req.section_title.lower()),
        None,
    )
    if section_idx is None:
        raise HTTPException(status_code=404, detail=f"Section '{req.section_title}' not found")

    # Plain save — instructions prefixed with REPLACE_CONTENT: just stores the text directly
    if req.instructions.startswith("REPLACE_CONTENT:"):
        new_content = req.instructions[len("REPLACE_CONTENT:"):]
        sections[section_idx]["content"] = new_content
        rj["sections"] = sections
        paper.result_json = rj
        await db.flush()
        return {"section_title": req.section_title, "content": new_content}

    # Re-run writer on just this section
    from backend.agents.writer import _write_section_groq
    from langchain_groq import ChatGroq
    from backend.config import settings as cfg

    llm = ChatGroq(api_key=cfg.GROQ_API_KEY, model="llama-3.3-70b-versatile", temperature=0.7)

    # Build a minimal state for the writer
    from backend.graph.state import initial_state as mk_state
    mini_state = mk_state(
        paper_id=paper_id,
        topic=rj.get("topic") or paper.topic,
        paper_type=paper.paper_type,
        citation_style=paper.citation_style,
        quality_level=paper.quality_level,
    )
    mini_state["citations"] = rj.get("citations", [])
    mini_state["research_findings"] = {"sources": rj.get("citations", []), "summary": ""}
    mini_state["revision_instructions"] = [{"section": req.section_title, "suggested_fix": req.instructions}]

    section_obj = {"section_title": req.section_title, "target_words": 600, "key_points": [req.instructions]}
    sources_text = "\n".join(
        f"- {c.get('title', '')} ({c.get('year', '')})"
        for c in rj.get("citations", [])[:8]
    )
    new_content = await _write_section_groq(llm, section_obj, mini_state, sources_text)

    sections[section_idx]["content"] = new_content
    rj["sections"] = sections
    paper.result_json = rj
    await db.flush()

    return {"section_title": req.section_title, "content": new_content}


@router.get("/{paper_id}/export/{fmt}")
async def export_paper(
    paper_id: str,
    fmt: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if fmt not in ("docx", "pdf", "latex", "markdown", "zip"):
        raise HTTPException(status_code=400, detail="Format must be one of: docx, pdf, latex, markdown, zip")

    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if not paper:
        raise HTTPException(status_code=404, detail="Paper not found")
    if paper.user_id != current_user["sub"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if paper.status != "complete":
        raise HTTPException(status_code=400, detail="Paper not complete yet")

    content, content_type = export(paper.result_json or {}, fmt, paper.name or "paper")
    if fmt == "zip":
        ext = "zip"
    else:
        ext = "tex" if fmt == "latex" else fmt
    filename = f"{(paper.name or 'paper').replace(' ', '_')[:30]}.{ext}"

    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
