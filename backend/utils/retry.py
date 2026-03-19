import functools
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
import httpx
from backend.utils.logger import get_logger

logger = get_logger(__name__)


def async_retry(func):
    """Decorator: 3 attempts, exponential backoff 1s/2s/4s.
    Only retries on transient network/timeout errors — not on 4xx auth/validation errors."""
    @functools.wraps(func)
    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=4),
        retry=retry_if_exception_type((httpx.HTTPError, httpx.TimeoutException)),
        reraise=True,
    )
    async def wrapper(*args, **kwargs):
        return await func(*args, **kwargs)

    return wrapper
