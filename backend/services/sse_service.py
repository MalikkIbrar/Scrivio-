import asyncio
import json
import time
import redis.asyncio as aioredis
from backend.config import settings


async def stream_paper_status(paper_id: str):
    r = aioredis.from_url(settings.REDIS_URL)
    key = f"paper:{paper_id}:events"
    index = 0
    start = time.time()
    last_heartbeat = time.time()
    try:
        while True:
            now = time.time()
            if now - start > 1200:  # 20 min hard timeout
                yield json.dumps({"event": "error", "data": {"message": "Timeout after 20 minutes"}})
                break
            # Send SSE comment heartbeat every 15s to keep connection alive
            if now - last_heartbeat >= 15:
                yield ": heartbeat"
                last_heartbeat = now
            events = await r.lrange(key, index, -1)
            for event_bytes in events:
                event_str = event_bytes.decode()
                # Yield the raw JSON string — EventSourceResponse wraps it with "data: " prefix
                yield event_str
                index += 1
                parsed = json.loads(event_str)
                if parsed.get("event") in ("complete", "error"):
                    return
            await asyncio.sleep(0.5)
    finally:
        await r.aclose()
