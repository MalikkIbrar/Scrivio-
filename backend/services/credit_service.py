import uuid
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.models.db_models import User
from backend.utils.logger import get_logger

logger = get_logger(__name__)


async def get_or_create_user(user_id: str, db: AsyncSession) -> User:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        user = User(id=user_id, credits_remaining=3, plan="free")
        db.add(user)
        await db.flush()
    return user


async def deduct_credit(user_id: str, db: AsyncSession) -> bool:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user or user.credits_remaining < 1:
        return False
    user.credits_remaining -= 1
    await db.flush()
    return True


async def refund_credit(user_id: str, db: AsyncSession) -> None:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user:
        user.credits_remaining += 1
        await db.flush()


async def get_credits(user_id: str, db: AsyncSession) -> int:
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    return user.credits_remaining if user else 0
