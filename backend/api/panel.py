"""Shared Panel contract (identical to Foreman's):
   GET /api/panel/status  -> {workers, jobs, events}
   GET /api/panel/stream  -> SSE with the same payload whenever something changes
   POST /api/panel/jobs   -> queue a demo job (no API keys needed): {title, steps?, step_s?}
"""
import asyncio
import json

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from backend.services import panel as panel_store

router = APIRouter(prefix="/api/panel", tags=["panel"])


@router.get("/status")
async def panel_status() -> dict:
    return await asyncio.to_thread(lambda: panel_store.get_store().snapshot())


@router.get("/stream")
async def panel_stream(request: Request) -> StreamingResponse:
    async def gen():
        last, last_sent = None, 0.0
        loop = asyncio.get_event_loop()
        while not await request.is_disconnected():
            store = panel_store.get_store()
            ver = await asyncio.to_thread(store.version)
            now = loop.time()
            if ver != last or now - last_sent > 5:  # 5 s keep-alive also refreshes heartbeat ages
                last, last_sent = ver, now
                yield f"event: status\ndata: {json.dumps(await asyncio.to_thread(store.snapshot))}\n\n"
            await asyncio.sleep(0.5)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/jobs")
async def enqueue_demo_job(body: dict) -> dict:
    from backend.tasks.panel_worker import panel_demo_task
    job_id = panel_store.new_job_id()
    args = [job_id, int(body.get("steps", 8)), float(body.get("step_s", 1.0)), body["title"]]
    store = panel_store.get_store()
    await asyncio.to_thread(store.enqueue, job_id, body["title"], "tasks.panel_demo", args, "demo")
    panel_demo_task.apply_async(args=args)
    return {"id": job_id}
