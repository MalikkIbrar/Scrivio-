import asyncio
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from backend.models.database import create_all_tables
from backend.config import settings
from backend.api import papers, upload, users, health
from backend.api import panel as panel_api
from backend.services import panel_reaper


@asynccontextmanager
async def lifespan(app: FastAPI):
    os.makedirs(settings.DATA_DIR, exist_ok=True)
    os.makedirs(str(settings.uploads_dir), exist_ok=True)
    await create_all_tables()
    reaper = asyncio.create_task(panel_reaper.run())  # returns dead workers' jobs to the queue
    yield
    reaper.cancel()


app = FastAPI(
    title="ResearchPilot API",
    version="1.0.0",
    description="Multi-agent AI academic paper writer",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL, "http://localhost:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(papers.router, prefix="/api/v1")
app.include_router(upload.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(health.router, prefix="/api/v1")
app.include_router(panel_api.router)  # /api/panel/* (shared contract, no /v1)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"message": "Internal server error", "code": "SERVER_ERROR", "recoverable": False},
    )
