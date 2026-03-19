"""Tests real API connectivity to Groq and DeepSeek.
Requires real API keys in .env — skipped automatically if keys are not set.
"""
import pytest
import json
import sys
import os

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
from backend.config import settings

skip_if_no_groq = pytest.mark.skipif(
    not settings.GROQ_API_KEY or len(settings.GROQ_API_KEY) < 10,
    reason="GROQ_API_KEY not set",
)
skip_if_no_deepseek = pytest.mark.skipif(
    not settings.DEEPSEEK_API_KEY or len(settings.DEEPSEEK_API_KEY) < 10,
    reason="DEEPSEEK_API_KEY not set",
)


@pytest.mark.asyncio
@skip_if_no_groq
async def test_groq_llama_8b_responds():
    from langchain_groq import ChatGroq
    llm = ChatGroq(model="llama-3.1-8b-instant", api_key=settings.GROQ_API_KEY, temperature=0.1)
    result = await llm.ainvoke("Say exactly: GROQ_OK")
    assert "GROQ_OK" in result.content
    print(f"\nGroq llama-8b response: {result.content}")


@pytest.mark.asyncio
@skip_if_no_groq
async def test_groq_mixtral_responds():
    from langchain_groq import ChatGroq
    llm = ChatGroq(model="llama-3.3-70b-versatile", api_key=settings.GROQ_API_KEY, temperature=0.1)
    result = await llm.ainvoke("Say exactly: LLAMA70B_OK")
    assert "LLAMA70B_OK" in result.content
    print(f"\nGroq llama-3.3-70b response: {result.content}")


@pytest.mark.asyncio
@skip_if_no_groq
async def test_groq_llama_70b_responds():
    from langchain_groq import ChatGroq
    llm = ChatGroq(model="llama-3.3-70b-versatile", api_key=settings.GROQ_API_KEY, temperature=0.1)
    result = await llm.ainvoke("Say exactly: LLAMA70B_OK")
    assert "LLAMA70B_OK" in result.content
    print(f"\nGroq llama-3.3-70b response: {result.content}")


@pytest.mark.asyncio
@skip_if_no_deepseek
async def test_deepseek_reviewer_responds():
    from openai import AsyncOpenAI
    client = AsyncOpenAI(api_key=settings.DEEPSEEK_API_KEY, base_url="https://api.deepseek.com/v1")
    response = await client.chat.completions.create(
        model="deepseek-chat",
        messages=[{"role": "user", "content": 'Respond with only this JSON: {"status": "DEEPSEEK_OK"}'}],
        temperature=0.1,
        max_tokens=50,
    )
    content = response.choices[0].message.content
    data = json.loads(content)
    assert data["status"] == "DEEPSEEK_OK"
    print(f"\nDeepSeek response: {content}")


@pytest.mark.asyncio
@skip_if_no_groq
async def test_groq_vision_responds():
    from langchain_groq import ChatGroq
    from langchain_core.messages import HumanMessage
    import base64
    import io

    # Generate a valid 10x10 PNG using PIL
    try:
        from PIL import Image
        img = Image.new("RGB", (10, 10), color=(200, 200, 200))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        png_bytes = buf.getvalue()
    except ImportError:
        # Fallback: a valid 10x10 white PNG (pre-generated)
        import zlib, struct
        def make_png(w, h):
            def chunk(name, data):
                c = zlib.crc32(name + data) & 0xffffffff
                return struct.pack(">I", len(data)) + name + data + struct.pack(">I", c)
            raw = b"\x00" + b"\xff" * (w * 3) 
            raw = raw * h
            compressed = zlib.compress(raw)
            return (b"\x89PNG\r\n\x1a\n"
                    + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                    + chunk(b"IDAT", compressed)
                    + chunk(b"IEND", b""))
        png_bytes = make_png(10, 10)

    b64 = base64.b64encode(png_bytes).decode()

    llm = ChatGroq(model="meta-llama/llama-4-scout-17b-16e-instruct", api_key=settings.GROQ_API_KEY, temperature=0.1)
    msg = HumanMessage(content=[
        {"type": "text", "text": "Is this a scientific graph? Answer only: yes or no"},
        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}},
    ])
    result = await llm.ainvoke([msg])
    assert result.content.lower().strip().rstrip(".") in ["yes", "no"]
    print(f"\nVision response: {result.content}")
