import httpx
from backend.utils.retry import async_retry


@async_retry
async def search_crossref(query: str, rows: int = 5) -> list[dict]:
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(
            "https://api.crossref.org/works",
            params={"query": query, "rows": rows},
            headers={"User-Agent": "ResearchPilot/1.0 (mailto:contact@researchpilot.app)"},
        )
        r.raise_for_status()
        items = r.json().get("message", {}).get("items", [])
        results = []
        for item in items:
            authors = item.get("author", [])
            results.append({
                "title": item.get("title", [""])[0],
                "authors": [
                    f"{a.get('given', '')} {a.get('family', '')}".strip()
                    for a in authors
                ],
                "year": str(
                    item.get("published", {}).get("date-parts", [[""]])[0][0]
                ),
                "doi": item.get("DOI", ""),
                "url": item.get("URL", ""),
                "abstract": "",
                "source": "crossref",
            })
        return results
