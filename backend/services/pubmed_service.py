import httpx
import xml.etree.ElementTree as ET
from backend.utils.retry import async_retry


async def _fetch_pubmed_dois(ids: list[str], client: httpx.AsyncClient) -> dict[str, str]:
    """Fetch DOIs for a list of PubMed IDs via efetch XML."""
    if not ids:
        return {}
    try:
        r = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi",
            params={"db": "pubmed", "id": ",".join(ids), "retmode": "xml", "rettype": "abstract"},
            timeout=20,
        )
        r.raise_for_status()
        root = ET.fromstring(r.text)
        doi_map: dict[str, str] = {}
        for article in root.findall(".//PubmedArticle"):
            pmid_el = article.find(".//PMID")
            if pmid_el is None:
                continue
            pmid = pmid_el.text or ""
            # DOI is in ArticleId with IdType="doi"
            for aid in article.findall(".//ArticleId"):
                if aid.get("IdType") == "doi" and aid.text:
                    doi_map[pmid] = aid.text.strip()
                    break
        return doi_map
    except Exception:
        return {}


@async_retry
async def search_pubmed(query: str, max_results: int = 5) -> list[dict]:
    async with httpx.AsyncClient(timeout=15) as client:
        search_r = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi",
            params={"db": "pubmed", "term": query, "retmax": max_results, "retmode": "json"},
        )
        search_r.raise_for_status()
        ids = search_r.json().get("esearchresult", {}).get("idlist", [])
        if not ids:
            return []

        summary_r = await client.get(
            "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi",
            params={"db": "pubmed", "id": ",".join(ids), "retmode": "json"},
        )
        summary_r.raise_for_status()
        result_data = summary_r.json().get("result", {})
        uids = result_data.get("uids", [])

        # Fetch DOIs in parallel with summaries
        doi_map = await _fetch_pubmed_dois(ids, client)

        results = []
        for uid in uids:
            item = result_data.get(uid, {})
            results.append({
                "title": item.get("title", ""),
                "authors": [a.get("name", "") for a in item.get("authors", [])],
                "year": item.get("pubdate", "")[:4],
                "doi": doi_map.get(uid, ""),
                "url": f"https://pubmed.ncbi.nlm.nih.gov/{uid}/",
                "abstract": "",
                "source": "pubmed",
            })
        return results
