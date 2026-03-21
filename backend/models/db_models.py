import uuid
from datetime import datetime
from sqlalchemy import String, Integer, DateTime, JSON, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from backend.models.database import Base


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=new_uuid)
    email: Mapped[str | None] = mapped_column(String, unique=True, nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String, nullable=True)
    plan: Mapped[str] = mapped_column(String, default="free")
    credits_remaining: Mapped[int] = mapped_column(Integer, default=3)
    credits_reset_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    papers: Mapped[list["Paper"]] = relationship("Paper", back_populates="user")


class Paper(Base):
    __tablename__ = "papers"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"))
    topic: Mapped[str] = mapped_column(String)
    name: Mapped[str] = mapped_column(String, default="Untitled Paper")
    paper_type: Mapped[str] = mapped_column(String)
    citation_style: Mapped[str] = mapped_column(String, default="apa")
    quality_level: Mapped[str] = mapped_column(String, default="standard")
    status: Mapped[str] = mapped_column(String, default="queued")
    result_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    error_message: Mapped[str | None] = mapped_column(String, nullable=True)
    word_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    revision_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    user: Mapped["User"] = relationship("User", back_populates="papers")
    uploaded_files: Mapped[list["UploadedFile"]] = relationship("UploadedFile", back_populates="paper")


class UploadedFile(Base):
    __tablename__ = "uploaded_files"

    id: Mapped[str] = mapped_column(String, primary_key=True, default=new_uuid)
    paper_id: Mapped[str | None] = mapped_column(String, ForeignKey("papers.id"), nullable=True)
    user_id: Mapped[str] = mapped_column(String, ForeignKey("users.id"))
    file_type: Mapped[str] = mapped_column(String)  # "pdf" or "graph"
    filename: Mapped[str] = mapped_column(String)
    content_json: Mapped[dict] = mapped_column(JSON)
    file_size_bytes: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    paper: Mapped["Paper | None"] = relationship("Paper", back_populates="uploaded_files")
