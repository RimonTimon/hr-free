"""CV Document Parser Agent.

Extracts clean UTF-8 text from DOCX, TXT, and fallback text payloads using Python stdlib,
and extracts deterministic contact/skill metadata to augment AI CV extraction.
"""

from __future__ import annotations

import base64
import io
import re
import xml.etree.ElementTree as ET
import zipfile
import zlib
from typing import Any

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{2,4}\)?[\s\-]?)?\d{3,4}[\s\-]?\d{3,5}")
EXP_RE = re.compile(r"(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:experience|exp)?", re.IGNORECASE)

COMMON_SKILLS = [
    "Python", "JavaScript", "TypeScript", "React", "Next.js", "Node.js", "Express",
    "Django", "FastAPI", "Flask", "PostgreSQL", "MySQL", "MongoDB", "Firebase",
    "Docker", "Kubernetes", "AWS", "GCP", "Azure", "Git", "GraphQL", "REST API",
    "Tailwind CSS", "Figma", "UI/UX", "Machine Learning", "Data Analysis", "SQL",
    "Java", "Spring Boot", "C#", ".NET", "Go", "Rust", "PHP", "Laravel",
    "Flutter", "React Native", "Android", "iOS", "Swift", "Kotlin",
    "Digital Marketing", "SEO", "Content Strategy", "Sales", "CRM", "Excel",
    "Accounting", "Financial Modeling", "HR Management", "Recruiting", "Agile", "Scrum",
]


MAX_DOCX_XML_BYTES = 2 * 1024 * 1024  # 2 MB uncompressed XML limit to block Zip Bombs
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def _extract_docx_text(raw_bytes: bytes) -> str:
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        return ""
    paragraphs: list[str] = []
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as archive:
        if "word/document.xml" not in archive.namelist():
            return ""
        info = archive.getinfo("word/document.xml")
        if info.file_size > MAX_DOCX_XML_BYTES:
            return ""
        with archive.open(info, "r") as zf:
            xml_content = zf.read(MAX_DOCX_XML_BYTES + 1)
        if len(xml_content) > MAX_DOCX_XML_BYTES:
            return ""
    # Block DOCTYPE / ENTITY declarations to prevent XML entity expansion attacks
    head_sample = xml_content[:4096].upper()
    if b"<!DOCTYPE" in head_sample or b"<!ENTITY" in head_sample:
        return ""
    root = ET.fromstring(xml_content)
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    for para in root.findall(".//w:p", ns):
        texts = [node.text for node in para.findall(".//w:t", ns) if node.text]
        line = "".join(texts).strip()
        if line:
            paragraphs.append(line)
            if len(paragraphs) >= 1500:
                break
    return "\n".join(paragraphs)


def _extract_pdf_text_stdlib(raw_bytes: bytes) -> str:
    """Lightweight pure-stdlib PDF text extractor for compressed FlateDecode text streams."""
    chunks: list[str] = []
    total_chars = 0
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw_bytes[:MAX_UPLOAD_BYTES], re.DOTALL):
        stream_data = m.group(1)
        if len(stream_data) > 2 * 1024 * 1024:
            continue
        decoded = stream_data
        try:
            decoded = zlib.decompress(stream_data)
        except Exception:
            pass
        # Extract literal strings inside PDF text operators (Tj / TJ)
        for lit in re.findall(rb"\(([^()\\]*(?:\\.[^()\\]*)*)\)", decoded[:512 * 1024]):
            s = lit.replace(rb"\(", b"(").replace(rb"\)", b")").replace(rb"\\", b"\\")
            text = s.decode("latin1", errors="ignore").strip()
            if len(text) >= 2 and any(ch.isalnum() for ch in text):
                chunks.append(text)
                total_chars += len(text) + 1
                if total_chars >= 11000:
                    return " ".join(chunks)
    if chunks:
        return " ".join(chunks)
    ascii_chunks = re.findall(rb"[A-Za-z0-9@.,:;+\-/() \n]{6,}", raw_bytes[: 2 * 1024 * 1024])
    return " ".join(chunk.decode("ascii", errors="ignore") for chunk in ascii_chunks[:400])


def _clean_text(text: str) -> str:
    # Remove NUL and non-printable control characters except newline/tab
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()[:12000]


MAX_COMPRESSED_CV_CHARS = 2400

_BOILERPLATE_LINE_RE = re.compile(
    r"^(?:"
    r"curriculum\s+vitae|resume|cv|biodata|"
    r"page\s+\d+(?:\s+of\s+\d+)?|"
    r"references?\s*(?:are\s+)?available\s+(?:on|upon)\s+request\.?|"
    r"i\s+hereby\s+declare\s+that.*|"
    r"declaration\s*:?|"
    r"[-=_*~•·]{3,}"
    r")$",
    re.IGNORECASE,
)


def compress_cv_text(text: str, max_chars: int = MAX_COMPRESSED_CV_CHARS) -> str:
    """Compact CV text into a dense, AI-ready digest (~75-80% smaller for Firestore)."""
    cleaned = _clean_text(text)
    if not cleaned:
        return ""

    seen_lines: set[str] = set()
    kept_lines: list[str] = []
    for raw_line in cleaned.split("\n"):
        line = re.sub(r"\s+", " ", raw_line).strip(" \t|•·-")
        if len(line) < 2 or _BOILERPLATE_LINE_RE.match(line):
            continue
        low = line.lower()
        if low in seen_lines:
            continue
        seen_lines.add(low)
        kept_lines.append(line)

    compact = "\n".join(kept_lines)
    if len(compact) <= max_chars:
        return compact

    # Preserve start (70% core experience/skills) and tail (30% education/certs)
    head_len = int(max_chars * 0.70)
    tail_len = max_chars - head_len - 5
    return f"{compact[:head_len].rstrip()}\n...\n{compact[-tail_len:].lstrip()}"


def parse_document(payload: dict[str, Any]) -> dict[str, Any]:
    file_name = str(payload.get("fileName", "")).strip()
    mime_type = str(payload.get("mimeType", "")).strip().lower()
    raw_text = str(payload.get("rawText", "")).strip()
    file_base64 = str(payload.get("fileBase64", "")).strip()

    extracted = raw_text
    source_format = "text"

    if file_base64:
        try:
            raw_bytes = base64.b64decode(file_base64, validate=True)[:MAX_UPLOAD_BYTES]
        except Exception:
            raw_bytes = b""

        lower_name = file_name.lower()
        if lower_name.endswith(".docx") or "wordprocessingml" in mime_type:
            source_format = "docx"
            try:
                extracted = _extract_docx_text(raw_bytes)
            except Exception:
                extracted = ""
        elif lower_name.endswith(".txt") or lower_name.endswith(".md") or "text/plain" in mime_type:
            source_format = "txt"
            extracted = raw_bytes.decode("utf-8", errors="ignore")
        elif lower_name.endswith(".pdf") or "pdf" in mime_type:
            source_format = "pdf_needs_multimodal"
            fallback = _extract_pdf_text_stdlib(raw_bytes)
            extracted = raw_text or fallback[:10000]

    cleaned = _clean_text(extracted)
    compressed = compress_cv_text(cleaned, max_chars=MAX_COMPRESSED_CV_CHARS)
    original_chars = len(cleaned)
    compressed_chars = len(compressed)
    saved_pct = (
        max(0, round(((original_chars - compressed_chars) / original_chars) * 100))
        if original_chars > compressed_chars and original_chars > 0
        else 0
    )

    email_match = EMAIL_RE.search(cleaned)
    phone_match = PHONE_RE.search(cleaned)
    exp_matches = [int(m) for m in EXP_RE.findall(cleaned) if int(m) <= 45]
    years_exp = max(exp_matches) if exp_matches else 0

    lower_cleaned = cleaned.lower()
    detected_skills = [
        skill for skill in COMMON_SKILLS
        if re.search(rf"(?<![a-z0-9]){re.escape(skill.lower())}(?![a-z0-9])", lower_cleaned)
    ][:15]

    lines = [ln.strip() for ln in cleaned.split("\n") if ln.strip()]
    guessed_name = ""
    if lines and len(lines[0]) <= 50 and "@" not in lines[0] and not any(ch.isdigit() for ch in lines[0]):
        guessed_name = lines[0]

    return {
        "agent": "document_parser",
        "sourceFormat": source_format,
        "cleanedText": compressed,
        "charCount": compressed_chars,
        "originalCharCount": original_chars,
        "compressionSavedPct": saved_pct,
        "heuristics": {
            "fullName": guessed_name,
            "email": email_match.group(0) if email_match else "",
            "phone": phone_match.group(0).strip() if phone_match else "",
            "yearsExperience": years_exp,
            "skills": detected_skills,
        },
    }
