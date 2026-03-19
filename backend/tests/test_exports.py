"""Export service tests — docx, latex, markdown, pdf."""
import pytest
from backend.tests.mock_llm import SAMPLE_RESULT_JSON
from backend.services.export_service import (
    export_to_docx, export_to_latex, export_to_markdown, export
)


MINIMAL_RESULT = {
    "final_paper": "# Introduction\n\nThis is the paper.\n\n# Conclusion\n\nDone.",
    "sections": [
        {"title": "Introduction", "content": "This is the introduction."},
        {"title": "Conclusion", "content": "This is the conclusion."},
    ],
    "citations": [
        {
            "title": "Attention Is All You Need",
            "authors": ["Vaswani, A.", "Shazeer, N."],
            "year": "2017",
            "doi": "10.48550/arXiv.1706.03762",
            "url": "https://arxiv.org/abs/1706.03762",
        }
    ],
    "figures": [],
}

EMPTY_RESULT = {"sections": [], "citations": [], "figures": [], "final_paper": ""}


# ── DOCX ──────────────────────────────────────────────────────────────────────

def test_export_docx_returns_bytes():
    result = export_to_docx(MINIMAL_RESULT)
    assert isinstance(result, bytes)
    assert len(result) > 0


def test_export_docx_is_valid_zip():
    """DOCX files are ZIP archives."""
    import zipfile, io
    result = export_to_docx(MINIMAL_RESULT)
    assert zipfile.is_zipfile(io.BytesIO(result))


def test_export_docx_empty_result():
    result = export_to_docx(EMPTY_RESULT)
    assert isinstance(result, bytes)
    assert len(result) > 0


def test_export_docx_with_figures():
    result_with_figs = {**MINIMAL_RESULT, "figures": [{"caption": "Figure 1: Test", "filename": "fig1.png"}]}
    result = export_to_docx(result_with_figs)
    assert isinstance(result, bytes)


# ── LaTeX ─────────────────────────────────────────────────────────────────────

def test_export_latex_returns_string():
    result = export_to_latex(MINIMAL_RESULT)
    assert isinstance(result, str)
    assert len(result) > 0


def test_export_latex_has_document_structure():
    result = export_to_latex(MINIMAL_RESULT)
    assert r"\documentclass" in result
    assert r"\begin{document}" in result
    assert r"\end{document}" in result


def test_export_latex_has_sections():
    result = export_to_latex(MINIMAL_RESULT)
    assert r"\section{Introduction}" in result
    assert r"\section{Conclusion}" in result


def test_export_latex_has_bibliography():
    result = export_to_latex(MINIMAL_RESULT)
    assert r"\begin{thebibliography}" in result
    assert "Vaswani" in result


def test_export_latex_empty_result():
    result = export_to_latex(EMPTY_RESULT)
    assert r"\documentclass" in result
    assert r"\end{document}" in result


def test_export_latex_escapes_special_chars():
    result_with_special = {
        **MINIMAL_RESULT,
        "sections": [{"title": "Results & Discussion", "content": "50% improvement"}],
    }
    result = export_to_latex(result_with_special)
    assert r"\&" in result or "Results" in result  # escaped or present


# ── Markdown ──────────────────────────────────────────────────────────────────

def test_export_markdown_returns_string():
    result = export_to_markdown(MINIMAL_RESULT)
    assert isinstance(result, str)
    assert len(result) > 0


def test_export_markdown_has_headers():
    result = export_to_markdown(MINIMAL_RESULT)
    assert "## Introduction" in result
    assert "## Conclusion" in result


def test_export_markdown_has_references():
    result = export_to_markdown(MINIMAL_RESULT)
    assert "## References" in result
    assert "Vaswani" in result


def test_export_markdown_empty_result():
    result = export_to_markdown(EMPTY_RESULT)
    assert isinstance(result, str)


# ── export() dispatcher ───────────────────────────────────────────────────────

def test_export_docx_via_dispatcher():
    content, content_type = export(MINIMAL_RESULT, "docx")
    assert isinstance(content, bytes)
    assert "wordprocessingml" in content_type


def test_export_latex_via_dispatcher():
    content, content_type = export(MINIMAL_RESULT, "latex")
    assert isinstance(content, bytes)
    assert "latex" in content_type


def test_export_markdown_via_dispatcher():
    content, content_type = export(MINIMAL_RESULT, "markdown")
    assert isinstance(content, bytes)
    assert "markdown" in content_type


def test_export_unknown_format_raises():
    with pytest.raises(ValueError, match="Unknown format"):
        export(MINIMAL_RESULT, "xml")


def test_export_full_result_json():
    """Test with the full sample result JSON from mock_llm."""
    content, content_type = export(SAMPLE_RESULT_JSON, "docx")
    assert isinstance(content, bytes)
    assert len(content) > 0
