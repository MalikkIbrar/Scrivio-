import asyncio
import difflib
import httpx
from backend.utils.retry import async_retry

_CROSSREF_HEADERS = {
    "User-Agent": "ResearchPilot/1.0 (mailto:contact@researchpilot.app)"
}


@async_retry
async def search_crossref(query: str, rows: int = 5) -> list[dict]:
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(
            "https://api.crossref.org/works",
            params={"query": query, "rows": rows},
            headers=_CROSSREF_HEADERS,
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


async def _lookup_doi_by_title(title: str, client: httpx.AsyncClient) -> str:
    """Query CrossRef for a single title and return the best-matching DOI."""
    try:
        r = await client.get(
            "https://api.crossref.org/works",
            params={"query.title": title, "rows": 3, "select": "DOI,title,score"},
            headers=_CROSSREF_HEADERS,
            timeout=10,
        )
        r.raise_for_status()
        items = r.json().get("message", {}).get("items", [])
        for item in items:
            candidate = item.get("title", [""])[0].lower()
            similarity = difflib.SequenceMatcher(None, title.lower(), candidate).ratio()
            if similarity >= 0.80:
                doi = item.get("DOI", "")
                if doi:
                    return doi
    except Exception:
        pass
    return ""


async def enrich_dois(citations: list[dict]) -> list[dict]:
    """
    For every citation missing a DOI, attempt a CrossRef title lookup.
    Runs up to 5 lookups concurrently to stay polite to the API.
    Mutates and returns the list in-place.
    """
    missing = [c for c in citations if not c.get("doi") and c.get("title")]
    if not missing:
        return citations

    sem = asyncio.Semaphore(5)

    async def _enrich_one(citation: dict, client: httpx.AsyncClient) -> None:
        async with sem:
            doi = await _lookup_doi_by_title(citation["title"], client)
            if doi:
                citation["doi"] = doi
                # Also set a canonical URL if none exists
                if not citation.get("url"):
                    citation["url"] = f"https://doi.org/{doi}"

    async with httpx.AsyncClient(timeout=15) as client:
        await asyncio.gather(*[_enrich_one(c, client) for c in missing])

    return citations
