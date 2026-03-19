from backend.utils.retry import async_retry
from backend.utils.logger import get_logger

logger = get_logger(__name__)


@async_retry
async def crawl_url(url: str) -> str:
    """Crawl a URL and return clean markdown text for LLM consumption."""
    try:
        from crawl4ai import AsyncWebCrawler
        async with AsyncWebCrawler(verbose=False) as crawler:
            result = await crawler.arun(url=url)
            if result.success:
                return result.markdown[:3000]
            return ""
    except Exception as e:
        logger.warning("crawl_failed", url=url, error=str(e))
        return ""
