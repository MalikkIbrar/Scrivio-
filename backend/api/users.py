from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from passlib.context import CryptContext
from backend.api.deps import get_db, get_current_user
from backend.models.db_models import User
from backend.models.schemas import CreditsResponse, RegisterRequest, LoginRequest, TokenResponse
from backend.utils.auth import create_token
from backend.services.credit_service import get_or_create_user
import uuid

router = APIRouter(prefix="/users")
# Use sha256_crypt as primary to avoid bcrypt 72-byte limit issues on some systems
pwd_context = CryptContext(schemes=["sha256_crypt", "bcrypt"], deprecated="auto")


@router.get("/credits", response_model=CreditsResponse)
async def get_credits(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user = await get_or_create_user(current_user["sub"], db)
    return CreditsResponse(credits_remaining=user.credits_remaining, plan=user.plan)


@router.post("/register", response_model=TokenResponse)
async def register(req: RegisterRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == req.email))
    existing = result.scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    user = User(
        id=str(uuid.uuid4()),
        email=req.email,
        password_hash=pwd_context.hash(req.password),
        credits_remaining=3,
        plan="free",
    )
    db.add(user)
    await db.flush()
    token = create_token(user.id)
    return TokenResponse(token=token, user_id=user.id)


@router.post("/login", response_model=TokenResponse)
async def login(req: LoginRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == req.email))
    user = result.scalar_one_or_none()
    if not user or not user.password_hash:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not pwd_context.verify(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_token(user.id)
    return TokenResponse(token=token, user_id=user.id)
