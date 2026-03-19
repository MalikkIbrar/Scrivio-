import httpx
from backend.utils.retry import async_retry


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

        results = []
        for uid in uids:
            item = result_data.get(uid, {})
            results.append({
                "title": item.get("title", ""),
                "authors": [a.get("name", "") for a in item.get("authors", [])],
                "year": item.get("pubdate", "")[:4],
                "doi": "",
                "url": f"https://pubmed.ncbi.nlm.nih.gov/{uid}/",
                "abstract": "",
                "source": "pubmed",
            })
        return results
