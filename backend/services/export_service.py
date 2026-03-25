import io
from docx import Document
from docx.shared import Pt
from backend.utils.logger import get_logger

logger = get_logger(__name__)


def export_to_docx(result_json: dict) -> bytes:
    doc = Document()
    sections = result_json.get("sections", [])
    citations = result_json.get("citations", [])
    figures = result_json.get("figures", [])

    for section in sections:
        doc.add_heading(section.get("title", ""), level=1)
        content = section.get("content", "")
        for para in content.split("\n\n"):
            if para.strip():
                doc.add_paragraph(para.strip())

    if figures:
        doc.add_heading("Figures", level=1)
        for fig in figures:
            p = doc.add_paragraph(fig.get("caption", ""))
            p.runs[0].italic = True

    if citations:
        doc.add_heading("References", level=1)
        for i, cite in enumerate(citations, 1):
            authors = ", ".join(cite.get("authors", []))
            year = cite.get("year", "")
            title = cite.get("title", "")
            url = cite.get("url", "")
            doc.add_paragraph(f"[{i}] {authors} ({year}). {title}. {url}")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def export_to_latex(result_json: dict) -> str:
    sections = result_json.get("sections", [])
    citations = result_json.get("citations", [])

    lines = [
        r"\documentclass{article}",
        r"\usepackage[margin=1in]{geometry}",
        r"\usepackage{hyperref}",
        r"\usepackage{natbib}",
        r"\usepackage{graphicx}",
        r"\begin{document}",
        "",
    ]

    for section in sections:
        title = section.get("title", "").replace("&", r"\&").replace("%", r"\%")
        content = section.get("content", "").replace("&", r"\&").replace("%", r"\%")
        lines.append(f"\\section{{{title}}}")
        lines.append(content)
        lines.append("")

    if citations:
        lines.append(r"\begin{thebibliography}{99}")
        for i, cite in enumerate(citations, 1):
            authors = ", ".join(cite.get("authors", []))
            year = cite.get("year", "")
            title = cite.get("title", "")
            url = cite.get("url", "")
            lines.append(f"\\bibitem{{ref{i}}} {authors} ({year}). \\textit{{{title}}}. \\url{{{url}}}")
        lines.append(r"\end{thebibliography}")

    lines.append(r"\end{document}")
    return "\n".join(lines)


def export_to_pdf(result_json: dict) -> bytes:
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
    from reportlab.lib.enums import TA_LEFT, TA_JUSTIFY

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter,
                            leftMargin=inch, rightMargin=inch,
                            topMargin=inch, bottomMargin=inch)
    styles = getSampleStyleSheet()
    heading_style = ParagraphStyle("Heading", parent=styles["Heading1"], fontSize=14, spaceAfter=8)
    body_style = ParagraphStyle("Body", parent=styles["Normal"], fontSize=11, leading=16,
                                alignment=TA_JUSTIFY, spaceAfter=6)
    ref_style = ParagraphStyle("Ref", parent=styles["Normal"], fontSize=9, leading=13, spaceAfter=4)

    story = []
    sections = result_json.get("sections", [])
    citations = result_json.get("citations", [])

    for section in sections:
        title = section.get("title", "")
        content = section.get("content", "")
        story.append(Paragraph(title, heading_style))
        story.append(Spacer(1, 4))
        for para in content.split("\n\n"):
            para = para.strip()
            if para:
                # Escape XML special chars for reportlab
                para = para.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                story.append(Paragraph(para, body_style))
        story.append(Spacer(1, 12))

    if citations:
        story.append(Paragraph("References", heading_style))
        story.append(Spacer(1, 4))
        for i, cite in enumerate(citations, 1):
            authors = ", ".join(cite.get("authors", []))
            year = cite.get("year", "")
            title = cite.get("title", "")
            url = cite.get("url", "")
            ref_text = f"[{i}] {authors} ({year}). {title}. {url}"
            ref_text = ref_text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            story.append(Paragraph(ref_text, ref_style))

    doc.build(story)
    return buf.getvalue()


def export_to_markdown(result_json: dict) -> str:
    sections = result_json.get("sections", [])
    citations = result_json.get("citations", [])
    lines = []

    for section in sections:
        lines.append(f"## {section.get('title', '')}")
        lines.append("")
        lines.append(section.get("content", ""))
        lines.append("")

    if citations:
        lines.append("## References")
        lines.append("")
        for i, cite in enumerate(citations, 1):
            authors = ", ".join(cite.get("authors", []))
            year = cite.get("year", "")
            title = cite.get("title", "")
            url = cite.get("url", "")
            lines.append(f"[{i}] {authors} ({year}). {title}. {url}")

    return "\n".join(lines)


def export(result_json: dict, fmt: str, paper_name: str = "paper") -> tuple[bytes | str, str]:
    """Returns (content, content_type)."""
    if fmt == "docx":
        return export_to_docx(result_json), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    elif fmt == "pdf":
        return export_to_pdf(result_json), "application/pdf"
    elif fmt == "latex":
        return export_to_latex(result_json).encode(), "application/x-latex"
    elif fmt == "markdown":
        return export_to_markdown(result_json).encode(), "text/markdown"
    elif fmt == "zip":
        return export_to_zip(result_json, paper_name), "application/zip"
    else:
        raise ValueError(f"Unknown format: {fmt}")


def export_to_zip(result_json: dict, paper_name: str = "paper") -> bytes:
    """
    Creates a structured project zip:
      {paper_name}/
        paper.md
        paper.docx
        paper.tex
        references.bib
        exports/
          paper.pdf
        figures/          (placeholder — real figures if present)
        README.md
    """
    import zipfile
    import re

    safe_name = re.sub(r"[^\w\s-]", "", paper_name).strip().replace(" ", "_")[:40] or "paper"
    folder = f"{safe_name}/"

    md = export_to_markdown(result_json)
    docx_bytes = export_to_docx(result_json)
    tex = export_to_latex(result_json)
    pdf_bytes = export_to_pdf(result_json)

    # Build references.bib
    citations = result_json.get("citations", [])
    bib_lines = []
    for i, c in enumerate(citations, 1):
        key = f"ref{i}"
        authors = " and ".join(c.get("authors", []))
        title = c.get("title", "")
        year = c.get("year", "")
        doi = c.get("doi", "")
        url = c.get("url", "")
        bib_lines.append(f"@article{{{key},")
        bib_lines.append(f"  author = {{{authors}}},")
        bib_lines.append(f"  title  = {{{title}}},")
        bib_lines.append(f"  year   = {{{year}}},")
        if doi:
            bib_lines.append(f"  doi    = {{{doi}}},")
        if url:
            bib_lines.append(f"  url    = {{{url}}},")
        bib_lines.append("}")
        bib_lines.append("")
    bib = "\n".join(bib_lines)

    # README
    sections = result_json.get("sections", [])
    readme = f"""# {paper_name}

Generated by Scrivio Research Agent.

## Contents

| File | Description |
|------|-------------|
| `paper.md` | Full paper in Markdown |
| `paper.docx` | Word document |
| `paper.tex` | LaTeX source |
| `exports/paper.pdf` | PDF export |
| `references.bib` | BibTeX citations ({len(citations)} entries) |

## Sections ({len(sections)})

{chr(10).join(f"- {s.get('title','')}" for s in sections)}

## Citations ({len(citations)})

{chr(10).join(f"{i}. {c.get('title','')}" for i, c in enumerate(citations, 1))}
"""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"{folder}paper.md", md)
        zf.writestr(f"{folder}paper.docx", docx_bytes)
        zf.writestr(f"{folder}paper.tex", tex)
        zf.writestr(f"{folder}references.bib", bib)
        zf.writestr(f"{folder}exports/paper.pdf", pdf_bytes)
        zf.writestr(f"{folder}figures/.gitkeep", "")
        zf.writestr(f"{folder}README.md", readme)
    return buf.getvalue()
