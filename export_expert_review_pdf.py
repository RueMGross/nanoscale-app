#!/usr/bin/env python3

from __future__ import annotations

import html
import re
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, StyleSheet1, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


ROOT = Path("/Users/rgross/Documents/ev_surface_crowding_model")
SOURCE = ROOT / "expert_review_brief.md"
OUTPUT = ROOT / "expert_review_brief.pdf"


LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")


def build_styles() -> StyleSheet1:
    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            name="MemoTitle",
            parent=styles["Title"],
            fontName="Helvetica-Bold",
            fontSize=20,
            leading=24,
            alignment=TA_CENTER,
            textColor=colors.HexColor("#1f2330"),
            spaceAfter=10,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MemoHeading1",
            parent=styles["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=18,
            textColor=colors.HexColor("#246a73"),
            spaceBefore=10,
            spaceAfter=5,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MemoHeading2",
            parent=styles["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=11.5,
            leading=14.5,
            textColor=colors.HexColor("#dd6e42"),
            spaceBefore=8,
            spaceAfter=3,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MemoBody",
            parent=styles["BodyText"],
            fontName="Helvetica",
            fontSize=9.6,
            leading=13.4,
            textColor=colors.HexColor("#1f2330"),
            spaceAfter=4,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MemoBullet",
            parent=styles["BodyText"],
            fontName="Helvetica",
            fontSize=9.6,
            leading=13.4,
            leftIndent=12,
            firstLineIndent=0,
            bulletIndent=0,
            textColor=colors.HexColor("#1f2330"),
            spaceAfter=2,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MemoNumbered",
            parent=styles["BodyText"],
            fontName="Helvetica",
            fontSize=9.4,
            leading=13.2,
            leftIndent=12,
            firstLineIndent=0,
            textColor=colors.HexColor("#1f2330"),
            spaceAfter=2,
        )
    )
    styles.add(
        ParagraphStyle(
            name="MemoSmall",
            parent=styles["BodyText"],
            fontName="Helvetica-Oblique",
            fontSize=8.5,
            leading=11,
            textColor=colors.HexColor("#5d6474"),
            spaceAfter=6,
        )
    )
    return styles


def convert_inline_markup(text: str) -> str:
    escaped = html.escape(text, quote=False)

    def repl(match: re.Match[str]) -> str:
        label = html.escape(match.group(1), quote=False)
        href = html.escape(match.group(2), quote=True)
        return f'<link href="{href}" color="#246a73">{label}</link>'

    return LINK_RE.sub(repl, escaped)


def parse_blocks(raw_text: str):
    paragraph_lines: list[str] = []

    def flush_paragraph():
        nonlocal paragraph_lines
        if paragraph_lines:
            text = " ".join(line.strip() for line in paragraph_lines).strip()
            paragraph_lines = []
            if text:
                yield ("body", text)

    lines = raw_text.splitlines()
    for line in lines:
        stripped = line.strip()
        if not stripped:
            yield from flush_paragraph()
            continue
        if stripped.startswith("# "):
            yield from flush_paragraph()
            yield ("title", stripped[2:].strip())
            continue
        if stripped.startswith("## "):
            yield from flush_paragraph()
            yield ("h1", stripped[3:].strip())
            continue
        if stripped.startswith("### "):
            yield from flush_paragraph()
            yield ("h2", stripped[4:].strip())
            continue
        if stripped.startswith("- "):
            yield from flush_paragraph()
            yield ("bullet", stripped[2:].strip())
            continue
        if re.match(r"^\d+\.\s", stripped):
            yield from flush_paragraph()
            yield ("numbered", stripped)
            continue
        paragraph_lines.append(stripped)

    yield from flush_paragraph()


def add_page_chrome(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(colors.HexColor("#d7ccb8"))
    canvas.setLineWidth(0.5)
    canvas.line(doc.leftMargin, A4[1] - 16 * mm, A4[0] - doc.rightMargin, A4[1] - 16 * mm)
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#6a7180"))
    canvas.drawString(doc.leftMargin, 10 * mm, "Expert Review Brief")
    canvas.drawRightString(A4[0] - doc.rightMargin, 10 * mm, f"Page {canvas.getPageNumber()}")
    canvas.restoreState()


def build_pdf():
    styles = build_styles()
    story = []
    raw_text = SOURCE.read_text(encoding="utf-8")

    first_title = True
    for block_type, text in parse_blocks(raw_text):
        formatted = convert_inline_markup(text)
        if block_type == "title":
            style_name = "MemoTitle" if first_title else "MemoHeading1"
            story.append(Paragraph(formatted, styles[style_name]))
            first_title = False
            if style_name == "MemoTitle":
                story.append(Spacer(1, 4))
        elif block_type == "h1":
            story.append(Paragraph(formatted, styles["MemoHeading1"]))
        elif block_type == "h2":
            story.append(Paragraph(formatted, styles["MemoHeading2"]))
        elif block_type == "bullet":
            story.append(Paragraph(formatted, styles["MemoBullet"], bulletText="•"))
        elif block_type == "numbered":
            story.append(Paragraph(formatted, styles["MemoNumbered"]))
        else:
            style = styles["MemoSmall"] if text.lower().startswith("prepared for expert review") else styles["MemoBody"]
            story.append(Paragraph(formatted, style))

    doc = SimpleDocTemplate(
        str(OUTPUT),
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=22 * mm,
        bottomMargin=16 * mm,
        title="Expert Review Brief",
        author="OpenAI Codex",
    )
    doc.build(story, onFirstPage=add_page_chrome, onLaterPages=add_page_chrome)


if __name__ == "__main__":
    build_pdf()
    print(OUTPUT)
