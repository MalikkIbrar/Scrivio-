def validate_pdf(data: bytes) -> bool:
    """Check PDF magic bytes."""
    return data[:4] == b"%PDF"


def validate_image(data: bytes) -> bool:
    """Check PNG, JPG, or SVG signatures."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return True
    if data[:3] == b"\xff\xd8\xff":
        return True
    if data[:4] == b"<svg" or b"<svg" in data[:100]:
        return True
    return False


def sanitize_topic(topic: str) -> str:
    """Strip and limit topic to 500 chars."""
    return topic.strip()[:500]
