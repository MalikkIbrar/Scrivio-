from pydantic_settings import BaseSettings
from pathlib import Path


class Settings(BaseSettings):
    GROQ_API_KEY: str = ""
    DEEPSEEK_API_KEY: str = ""
    DATABASE_URL: str = "sqlite+aiosqlite:///data/researchpilot.db"
    REDIS_URL: str = "redis://localhost:6379/0"
    FRONTEND_URL: str = "http://localhost:3000"
    ENVIRONMENT: str = "development"
    APP_SECRET_KEY: str = "dev-secret-change-in-production"
    DATA_DIR: str = "./data"

    @property
    def is_development(self) -> bool:
        return self.ENVIRONMENT == "development"

    @property
    def uploads_dir(self) -> Path:
        return Path(self.DATA_DIR) / "uploads"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
