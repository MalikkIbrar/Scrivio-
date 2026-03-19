from fastapi import APIRouter
from backend.config import settings

router = APIRouter()


@router.get("/health")
async def health():
    return {"status": "ok", "version": "1.0.0", "environment": settings.ENVIRONMENT}
