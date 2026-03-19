import httpx
import xml.etree.ElementTree as ET
from backend.utils.retry import async_retry


@async_retry
async def search_arxiv(query: str, max_results: int = 5) -> list[dict]:
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(
            "https://export.arxiv.org/api/query",
            params={"search_query": f"all:{query}", "max_results": max_results},
        )
        r.raise_for_status()
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        root = ET.fromstring(r.text)
        results = []
        for entry in root.findall("atom:entry", ns):
            results.append({
                "title": entry.findtext("atom:title", "", ns).strip(),
                "authors": [
                    a.findtext("atom:name", "", ns)
                    for a in entry.findall("atom:author", ns)
                ],
                "year": entry.findtext("atom:published", "", ns)[:4],
                "abstract": entry.findtext("atom:summary", "", ns).strip(),
                "url": entry.findtext("atom:id", "", ns),
                "doi": "",
                "source": "arxiv",
            })
        return results
