import base64
import uuid
from fastapi import APIRouter, UploadFile, File, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from backend.api.deps import get_db, get_current_user
from backend.models.db_models import UploadedFile
from backend.models.schemas import UploadResponse
from backend.utils.validators import validate_pdf, validate_image
from backend.utils.chunker import chunk_text

router = APIRouter(prefix="/upload")

MAX_PDF_SIZE = 10 * 1024 * 1024   # 10MB
MAX_IMG_SIZE = 5 * 1024 * 1024    # 5MB


@router.post("/files", response_model=list[UploadResponse])
async def upload_files(
    files: list[UploadFile] = File(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    results = []
    for file in files:
        content = await file.read()

        if len(content) > MAX_PDF_SIZE:
            raise HTTPException(status_code=400, detail=f"{file.filename}: exceeds 10MB limit")
        if not validate_pdf(content):
            raise HTTPException(status_code=400, detail=f"{file.filename}: not a valid PDF")

        # Extract text with PyMuPDF
        try:
            import fitz
            doc = fitz.open(stream=content, filetype="pdf")
            text = " ".join(page.get_text() for page in doc)
            page_count = len(doc)
            doc.close()
        except Exception as e:
            raise HTTPException(status_code=422, detail=f"Failed to extract text from {file.filename}: {str(e)}")

        chunks = chunk_text(text)
        file_id = str(uuid.uuid4())

        uploaded = UploadedFile(
            id=file_id,
            user_id=current_user["sub"],
            file_type="pdf",
            filename=file.filename or "upload.pdf",
            content_json={"chunks": chunks, "page_count": page_count},
            file_size_bytes=len(content),
        )
        db.add(uploaded)

        results.append(UploadResponse(
            file_id=file_id,
            filename=file.filename or "upload.pdf",
            file_type="pdf",
            chunks_count=len(chunks),
        ))

    await db.flush()
    return results


@router.post("/graphs", response_model=list[UploadResponse])
async def upload_graphs(
    files: list[UploadFile] = File(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    results = []
    for file in files:
        content = await file.read()

        if len(content) > MAX_IMG_SIZE:
            raise HTTPException(status_code=400, detail=f"{file.filename}: exceeds 5MB limit")
        if not validate_image(content):
            raise HTTPException(status_code=400, detail=f"{file.filename}: not a valid image (PNG/JPG/SVG)")

        b64 = base64.b64encode(content).decode()
        file_id = str(uuid.uuid4())

        uploaded = UploadedFile(
            id=file_id,
            user_id=current_user["sub"],
            file_type="graph",
            filename=file.filename or "graph.png",
            content_json={"base64": b64, "filename": file.filename},
            file_size_bytes=len(content),
        )
        db.add(uploaded)

        results.append(UploadResponse(
            file_id=file_id,
            filename=file.filename or "graph.png",
            file_type="graph",
            chunks_count=1,
        ))

    await db.flush()
    return results
