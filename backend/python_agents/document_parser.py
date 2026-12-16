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

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,24}")
PHONE_RE = re.compile(
    r"(?<!\d)(?:\+\d{1,3}[\s\-.]?(?:\(?\d{2,4}\)?[\s\-.]?)\d{3,4}[\s\-.]?\d{3,5}|01[3-9]\d{8}|(?:\+?\d{1,3}[\s\-.])?\(\d{3}\)[\s\-.]?\d{3}[\s\-.]\d{4}|\d{3,4}[\-\s]\d{3,4}[\-\s]\d{3,5})(?!\d)"
)
EXP_RE = re.compile(r"(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:experience|exp)?", re.IGNORECASE)

IGNORED_VENDOR_EMAIL_DOMAINS = {
    "indiantypefoundry.com",
    "monotype.com",
    "adobe.com",
    "apple.com",
    "microsoft.com",
    "canva.com",
    "figma.com",
    "google.com",
    "w3.org",
    "purl.org",
    "openxmlformats.org",
    "example.com",
    "example.org",
    "example.net",
}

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


def _is_readable_cv_text(text: str) -> bool:
    """Reject binary font/PDF mojibake (e.g. Latin-1 extended byte soup)."""
    sample = re.sub(r"\s+", "", text or "")
    if len(sample) < 12:
        return False
    ascii_alnum = sum(1 for ch in sample if ("a" <= ch.lower() <= "z") or ("0" <= ch <= "9"))
    bengali = sum(1 for ch in sample if "\u0980" <= ch <= "\u09FF")
    normal_punct = sum(1 for ch in sample if ch in ".,;:-_+/@()#&'\"!?*%$[]")
    weird = sum(
        1
        for ch in sample
        if (0x80 <= ord(ch) <= 0x02FF) or ord(ch) == 0xFFFD or ord(ch) < 32
    )
    readable_ratio = (ascii_alnum + bengali + normal_punct) / len(sample)
    weird_ratio = weird / len(sample)
    alnum_ratio = (ascii_alnum + bengali) / len(sample)
    return readable_ratio >= 0.80 and weird_ratio <= 0.08 and alnum_ratio >= 0.45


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


def _decode_pdf_literal(raw_lit: bytes) -> str:
    s = (
        raw_lit.replace(rb"\(", b"(")
        .replace(rb"\)", b")")
        .replace(rb"\\", b"\\")
        .replace(rb"\n", b"\n")
        .replace(rb"\r", b" ")
        .replace(rb"\t", b" ")
    )
    if s.startswith(b"\xfe\xff"):
        try:
            return s[2:].decode("utf-16-be", errors="ignore").strip()
        except Exception:
            return ""
    # Reject high-byte binary font glyph streams immediately
    if any(b < 9 or (13 < b < 32) or b >= 127 for b in s):
        try:
            utf = s.decode("utf-8", errors="strict").strip()
            return utf if _is_readable_cv_text(utf) or len(utf) <= 12 else ""
        except Exception:
            return ""
    return s.decode("ascii", errors="ignore").strip()


def _extract_pdf_text_stdlib(raw_bytes: bytes) -> str:
    """Strict pure-stdlib fallback PDF text extractor.

    Only inspects zlib-decompressed page content streams containing BT...ET text blocks
    and explicitly skips embedded font programs/images and binary mojibake.
    """
    chunks: list[str] = []
    total_chars = 0
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw_bytes[:MAX_UPLOAD_BYTES], re.DOTALL):
        stream_data = m.group(1)
        if len(stream_data) > 2 * 1024 * 1024:
            continue

        # Must decompress cleanly OR look like uncompressed PDF page operators (BT...ET)
        decoded = b""
        try:
            decoded = zlib.decompress(stream_data)
        except Exception:
            if b"BT" in stream_data and b"ET" in stream_data and (b"Tj" in stream_data or b"TJ" in stream_data):
                decoded = stream_data
            else:
                continue

        # Skip embedded OpenType/TrueType/PostScript fonts or binary payloads
        head = decoded[:32]
        if (
            head.startswith((b"OTTO", b"\x00\x01\x00\x00", b"true", b"ttcf", b"%!PS", b"\x89PNG", b"\xff\xd8\xff"))
            or b"indiantypefoundry" in decoded[:4096].lower()
            or b"Copyright" in decoded[:1024] and b"Font" in decoded[:1024]
        ):
            continue

        text_blocks = re.findall(rb"\bBT\b(.*?)\bET\b", decoded[:512 * 1024], re.DOTALL)
        if not text_blocks:
            continue

        for block in text_blocks:
            for lit in re.findall(rb"\(([^()\\]*(?:\\.[^()\\]*)*)\)", block):
                text = _decode_pdf_literal(lit)
                if text and any(ch.isalnum() for ch in text):
                    chunks.append(text)
                    total_chars += len(text) + 1
                    if total_chars >= 11000:
                        joined = " ".join(chunks)
                        return joined if _is_readable_cv_text(joined) else ""

    joined = " ".join(chunks).strip()
    if len(joined) >= 30 and _is_readable_cv_text(joined):
        return joined
    return ""


def _clean_text(text: str) -> str:
    # Remove NUL, replacement chars, and non-printable control characters except newline/tab
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]", "", text)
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


def _pick_candidate_email(text: str) -> str:
    for match in EMAIL_RE.finditer(text):
        email = match.group(0).strip()
        domain = email.split("@", 1)[1].lower()
        if any(domain == d or domain.endswith("." + d) for d in IGNORED_VENDOR_EMAIL_DOMAINS):
            continue
        return email
    return ""


def _pick_candidate_phone(text: str) -> str:
    for match in PHONE_RE.finditer(text):
        raw_phone = match.group(0).strip()
        digits = re.sub(r"\D", "", raw_phone)
        if 10 <= len(digits) <= 15:
            return raw_phone
    return ""


def parse_document(payload: dict[str, Any]) -> dict[str, Any]:
    file_name = str(payload.get("fileName", "")).strip()
    mime_type = str(payload.get("mimeType", "")).strip().lower()
    raw_text = str(payload.get("rawText", "")).strip()
    file_base64 = str(payload.get("fileBase64", "")).strip()

    extracted = raw_text
    source_format = "text"

    if raw_text:
        lower_name = file_name.lower()
        if lower_name.endswith(".pdf") or "pdf" in mime_type:
            source_format = "pdf_text"
    elif file_base64:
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
            extracted = fallback[:10000] if fallback else ""
            if extracted:
                source_format = "pdf_text"

    cleaned = _clean_text(extracted)
    if cleaned and not _is_readable_cv_text(cleaned):
        cleaned = ""

    compressed = compress_cv_text(cleaned, max_chars=MAX_COMPRESSED_CV_CHARS)
    original_chars = len(cleaned)
    compressed_chars = len(compressed)
    saved_pct = (
        max(0, round(((original_chars - compressed_chars) / original_chars) * 100))
        if original_chars > compressed_chars and original_chars > 0
        else 0
    )

    candidate_email = _pick_candidate_email(cleaned)
    candidate_phone = _pick_candidate_phone(cleaned)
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
            "email": candidate_email,
            "phone": candidate_phone,
            "yearsExperience": years_exp,
            "skills": detected_skills,
        },
    }
