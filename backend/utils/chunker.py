def chunk_text(text: str, max_tokens: int = 500, overlap: int = 50) -> list[str]:
    """Split text into overlapping chunks. Estimates 1 token = 0.75 words."""
    words = text.split()
    max_words = int(max_tokens * 0.75)
    overlap_words = int(overlap * 0.75)

    if len(words) <= max_words:
        return [text] if text.strip() else []

    chunks = []
    start = 0
    while start < len(words):
        end = min(start + max_words, len(words))
        chunk = " ".join(words[start:end])
        chunks.append(chunk)
        if end == len(words):
            break
        start += max_words - overlap_words

    return chunks
