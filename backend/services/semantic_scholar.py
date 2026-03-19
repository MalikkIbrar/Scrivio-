import httpx
from backend.utils.retry import async_retry


@async_retry
async def search_semantic_scholar(query: str, limit: int = 5) -> list[dict]:
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(
            "https://api.semanticscholar.org/graph/v1/paper/search",
            params={
                "query": query,
                "limit": limit,
                "fields": "title,authors,year,abstract,externalIds,openAccessPdf",
            },
        )
        r.raise_for_status()
        data = r.json()
        results = []
        for p in data.get("data", []):
            doi = p.get("externalIds", {}).get("DOI", "")
            url = (
                p.get("openAccessPdf", {}).get("url", "")
                or f"https://www.semanticscholar.org/paper/{p.get('paperId', '')}"
            )
            results.append({
                "title": p.get("title", ""),
                "authors": [a["name"] for a in p.get("authors", [])],
                "year": str(p.get("year", "")),
                "abstract": p.get("abstract", ""),
                "doi": doi,
                "url": url,
                "source": "semantic_scholar",
            })
        return results
