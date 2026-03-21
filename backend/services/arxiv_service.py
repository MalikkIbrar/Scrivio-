import httpx
import xml.etree.ElementTree as ET
from backend.utils.retry import async_retry


def _extract_arxiv_doi(entry: ET.Element, ns: dict) -> str:
    """Extract DOI from ArXiv entry — it's in a <link> tag with title='doi'."""
    for link in entry.findall("atom:link", ns):
        if link.get("title") == "doi":
            href = link.get("href", "")
            # href is like https://doi.org/10.1234/something
            if "doi.org/" in href:
                return href.split("doi.org/")[-1]
    # Fallback: check <arxiv:doi> element
    doi_el = entry.find("{http://arxiv.org/schemas/atom}doi")
    if doi_el is not None and doi_el.text:
        return doi_el.text.strip()
    return ""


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
            arxiv_url = entry.findtext("atom:id", "", ns)
            doi = _extract_arxiv_doi(entry, ns)
            results.append({
                "title": entry.findtext("atom:title", "", ns).strip(),
                "authors": [
                    a.findtext("atom:name", "", ns)
                    for a in entry.findall("atom:author", ns)
                ],
                "year": entry.findtext("atom:published", "", ns)[:4],
                "abstract": entry.findtext("atom:summary", "", ns).strip(),
                "url": arxiv_url,
                "doi": doi,
                "source": "arxiv",
            })
        return results
