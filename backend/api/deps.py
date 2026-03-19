from fastapi import Header, HTTPException
from backend.utils.auth import verify_token
from backend.models.database import AsyncSessionLocal
from backend.config import settings
import redis.asyncio as aioredis


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_redis():
    r = aioredis.from_url(settings.REDIS_URL)
    try:
        yield r
    finally:
        await r.aclose()


async def get_current_user(authorization: str = Header(default="Bearer dev-token")):
    token = authorization.replace("Bearer ", "").strip()
    try:
        return verify_token(token)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))
