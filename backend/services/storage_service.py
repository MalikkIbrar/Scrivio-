import aiofiles
from pathlib import Path
from backend.config import settings


async def save_file(paper_id: str, filename: str, content: bytes) -> str:
    dir_path = settings.uploads_dir / paper_id
    dir_path.mkdir(parents=True, exist_ok=True)
    file_path = dir_path / filename
    async with aiofiles.open(file_path, "wb") as f:
        await f.write(content)
    return str(file_path)


async def read_file(file_path: str) -> bytes:
    async with aiofiles.open(file_path, "rb") as f:
        return await f.read()
