import structlog
import logging
from backend.config import settings


def configure_logging():
    shared_processors = [
        structlog.stdlib.add_log_level,
        structlog.contextvars.merge_contextvars,
    ]

    if settings.is_development:
        structlog.configure(
            processors=shared_processors + [
                structlog.dev.ConsoleRenderer(),
            ],
            wrapper_class=structlog.make_filtering_bound_logger(logging.DEBUG),
            context_class=dict,
            logger_factory=structlog.PrintLoggerFactory(),
        )
    else:
        structlog.configure(
            processors=shared_processors + [
                structlog.processors.TimeStamper(fmt="iso"),
                structlog.processors.JSONRenderer(),
            ],
            wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
            context_class=dict,
            logger_factory=structlog.PrintLoggerFactory(),
        )


configure_logging()


def get_logger(name: str):
    return structlog.get_logger(name)
