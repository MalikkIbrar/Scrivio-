from pydantic import BaseModel, field_validator
from typing import Optional, Literal


VALID_PAPER_TYPES = {"research_paper", "literature_review", "thesis_chapter", "conference", "report"}
VALID_CITATION_STYLES = {"apa", "mla", "chicago", "ieee", "harvard"}
VALID_QUALITY_LEVELS = {"quick_draft", "standard", "publication_ready"}


class PaperCreateRequest(BaseModel):
    topic: str
    paper_type: str  # research_paper | literature_review | thesis_chapter | conference | report
    citation_style: str = "apa"
    quality_level: str = "standard"
    file_ids: list[str] = []
    graph_ids: list[str] = []

    @field_validator("topic")
    @classmethod
    def topic_not_empty(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("topic must not be empty")
        return v.strip()

    @field_validator("paper_type")
    @classmethod
    def paper_type_valid(cls, v: str) -> str:
        if v not in VALID_PAPER_TYPES:
            raise ValueError(f"paper_type must be one of: {', '.join(sorted(VALID_PAPER_TYPES))}")
        return v


class PaperCreateResponse(BaseModel):
    paper_id: str
    name: str
    status: str
    stream_url: str
    estimated_minutes: int


class PaperStatusResponse(BaseModel):
    paper_id: str
    name: Optional[str] = "Untitled Paper"
    status: str
    progress: Optional[int] = None
    agent_status: Optional[str] = None
    word_count: Optional[int] = None


class CitationItem(BaseModel):
    title: str
    authors: list[str]
    year: str
    doi: str
    url: str
    source: str
    abstract: Optional[str] = ""


class FigureItem(BaseModel):
    filename: str
    caption: str
    section_placement: str


class SectionItem(BaseModel):
    title: str
    content: str


class PaperResultResponse(BaseModel):
    paper_id: str
    name: Optional[str] = "Untitled Paper"
    status: str
    progress: Optional[int] = 100
    agent_status: Optional[str] = None
    word_count: Optional[int] = None
    final_paper: str
    citations: list[dict] = []
    figures: list[dict] = []
    sections: list[dict] = []


class RegenerateRequest(BaseModel):
    section_title: str
    instructions: str


class UploadResponse(BaseModel):
    file_id: str
    filename: str
    file_type: str
    chunks_count: int


class CreditsResponse(BaseModel):
    credits_remaining: int
    plan: str


class ErrorResponse(BaseModel):
    message: str
    code: str
    recoverable: bool = True


class RegisterRequest(BaseModel):
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    token: str
    user_id: str
