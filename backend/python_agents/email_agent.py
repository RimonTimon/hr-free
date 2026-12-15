"""Built-in Python Email Delivery Agent (Stdlib smtplib + Free HTTPS APIs).

Supports zero-dependency transactional email delivery using Python's built-in
`smtplib`, `ssl`, `email.message.EmailMessage`, and `urllib.request`:
  1. Brevo Transactional API (300 free emails/day over HTTPS port 443)
  2. Resend API (100 free emails/day over HTTPS port 443)
  3. Built-in Python `smtplib` (Gmail App Password, Outlook, Zoho, custom SMTP)
  4. Safe `queued_ready` fallback when server credentials are not configured
"""

from __future__ import annotations

import json
import os
import re
import smtplib
import ssl
import urllib.error
import urllib.request
from email.message import EmailMessage
from email.utils import formataddr, parseaddr
from typing import Any

STRICT_EMAIL_RE = re.compile(
    r"^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$"
)


def _sanitize_header(value: Any, max_len: int = 180) -> str:
    cleaned = re.sub(r"[\r\n\0]+", " ", str(value or ""))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_len]


def _is_valid_email(email: str) -> bool:
    if not email or "\r" in email or "\n" in email or "\0" in email:
        return False
    return bool(STRICT_EMAIL_RE.match(email))


def _sanitize_error(raw: str) -> str:
    msg = re.sub(r"xkeysib-[0-9A-Za-z_-]{12,}", "[REDACTED_KEY]", raw)
    msg = re.sub(r"re_[0-9A-Za-z_-]{12,}", "[REDACTED_KEY]", msg)
    msg = re.sub(r"AIza[0-9A-Za-z_-]{20,}", "[REDACTED_KEY]", msg)
    msg = re.sub(r"gsk_[0-9A-Za-z_-]{16,}", "[REDACTED_KEY]", msg)
    msg = re.sub(r"sk-[0-9A-Za-z_-]{16,}", "[REDACTED_KEY]", msg)
    return msg[:220] or "Email delivery failed"


def _detect_smtp_host(smtp_user: str, explicit_host: str, explicit_port: str) -> tuple[str, int]:
    host = explicit_host.strip()
    domain = smtp_user.split("@")[1].lower() if "@" in smtp_user else ""

    if not host and domain:
        if domain in ("gmail.com", "googlemail.com"):
            host = "smtp.gmail.com"
        elif domain in ("outlook.com", "hotmail.com", "live.com"):
            host = "smtp-mail.outlook.com"
        elif domain in ("yahoo.com", "yahoo.co.uk"):
            host = "smtp.mail.yahoo.com"
        elif domain in ("zoho.com", "zohomail.com"):
            host = "smtp.zoho.com"

    try:
        port = int(explicit_port) if explicit_port.strip() else 587
    except ValueError:
        port = 587
    if port <= 0 or port > 65535:
        port = 587

    return host, port


def get_email_config() -> dict[str, Any]:
    brevo_key = os.environ.get("BREVO_API_KEY", "").strip()
    brevo_sender_raw = (
        os.environ.get("BREVO_SENDER_EMAIL", "")
        or os.environ.get("SMTP_FROM", "")
        or os.environ.get("SMTP_USER", "")
    ).strip()
    _, brevo_sender_addr = parseaddr(brevo_sender_raw)

    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    resend_from = (
        os.environ.get("RESEND_FROM", "")
        or os.environ.get("SMTP_FROM", "")
        or os.environ.get("SMTP_USER", "")
        or "HireMe <onboarding@resend.dev>"
    ).strip()
    _, resend_from_addr = parseaddr(resend_from)

    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_pass = os.environ.get("SMTP_PASS", "").strip()
    smtp_host, smtp_port = _detect_smtp_host(
        smtp_user,
        os.environ.get("SMTP_HOST", ""),
        os.environ.get("SMTP_PORT", ""),
    )
    smtp_from = (os.environ.get("SMTP_FROM", "") or smtp_user).strip()
    _, smtp_from_addr = parseaddr(smtp_from)

    available: list[str] = []
    if brevo_key and _is_valid_email(brevo_sender_addr):
        available.append("brevo")
    if resend_key and _is_valid_email(resend_from_addr):
        available.append("resend")
    if smtp_host and smtp_user and smtp_pass and _is_valid_email(smtp_from_addr):
        available.append("python_smtp")

    primary = available[0] if available else "manual"
    if primary == "brevo":
        label = "Brevo Free API (300/day)"
        host_display = "api.brevo.com"
    elif primary == "resend":
        label = "Resend Free API (100/day)"
        host_display = "api.resend.com"
    elif primary == "python_smtp":
        label = f"Python smtplib ({smtp_host}:{smtp_port})"
        host_display = f"{smtp_host}:{smtp_port}"
    else:
        label = "Free Browser Dispatch (Gmail Web / .eml)"
        host_display = ""

    return {
        "configured": len(available) > 0,
        "primaryProvider": primary,
        "providerLabel": label,
        "availableProviders": available,
        "hostDisplay": host_display,
        "_internal": {
            "brevoKey": brevo_key,
            "brevoSenderName": _sanitize_header(parseaddr(brevo_sender_raw)[0] or "HireMe", 80),
            "brevoSenderEmail": brevo_sender_addr,
            "resendKey": resend_key,
            "resendFrom": resend_from,
            "smtpHost": smtp_host,
            "smtpPort": smtp_port,
            "smtpUser": smtp_user,
            "smtpPass": smtp_pass,
            "smtpFrom": smtp_from,
        },
    }


def email_health(_payload: dict[str, Any]) -> dict[str, Any]:
    cfg = get_email_config()
    return {
        "agent": "email_agent",
        "smtpConfigured": cfg["configured"],
        "emailProvider": cfg["primaryProvider"],
        "emailProviderLabel": cfg["providerLabel"],
        "availableProviders": cfg["availableProviders"],
        "smtpHost": cfg["hostDisplay"],
    }


def _send_via_brevo(
    internal: dict[str, Any],
    to_name: str,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str = "",
) -> None:
    payload: dict[str, Any] = {
        "sender": {
            "name": internal["brevoSenderName"] or "HireMe",
            "email": internal["brevoSenderEmail"],
        },
        "to": [{"email": to_email, "name": to_name or "Candidate"}],
        "subject": subject,
        "textContent": text_body,
    }
    if html_body:
        payload["htmlContent"] = html_body
    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "accept": "application/json",
            "content-type": "application/json",
            "api-key": internal["brevoKey"],
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        if resp.status >= 400:
            raise RuntimeError(f"Brevo returned HTTP {resp.status}")


def _send_via_resend(
    internal: dict[str, Any],
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str = "",
) -> None:
    payload: dict[str, Any] = {
        "from": internal["resendFrom"],
        "to": [to_email],
        "subject": subject,
        "text": text_body,
    }
    if html_body:
        payload["html"] = html_body
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {internal['resendKey']}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        if resp.status >= 400:
            raise RuntimeError(f"Resend returned HTTP {resp.status}")


def _open_python_smtp(internal: dict[str, Any]) -> smtplib.SMTP:
    host = internal["smtpHost"]
    port = int(internal["smtpPort"])
    ctx = ssl.create_default_context()
    if port == 465:
        conn: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=12, context=ctx)
    else:
        conn = smtplib.SMTP(host, port, timeout=12)
        conn.ehlo()
        if conn.has_extn("starttls"):
            conn.starttls(context=ctx)
            conn.ehlo()
    conn.login(internal["smtpUser"], internal["smtpPass"])
    return conn


def _send_via_python_smtp(
    conn: smtplib.SMTP,
    internal: dict[str, Any],
    to_name: str,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str = "",
) -> None:
    msg = EmailMessage()
    sender_name, sender_addr = parseaddr(internal["smtpFrom"])
    msg["From"] = formataddr((sender_name or "HireMe", sender_addr))
    msg["To"] = formataddr((to_name, to_email)) if to_name else to_email
    msg["Subject"] = subject
    msg.set_content(text_body, subtype="plain", charset="utf-8")
    if html_body:
        msg.add_alternative(html_body, subtype="html", charset="utf-8")
    conn.send_message(msg)


def send_emails(payload: dict[str, Any]) -> dict[str, Any]:
    raw_recipients = payload.get("recipients") or []
    if not isinstance(raw_recipients, list):
        raw_recipients = []

    cfg = get_email_config()
    internal = cfg["_internal"]
    available: list[str] = cfg["availableProviders"]
    primary: str = cfg["primaryProvider"]

    smtp_conn: smtplib.SMTP | None = None
    smtp_connect_err = ""

    results: list[dict[str, Any]] = []

    try:
        for raw in raw_recipients[:50]:
            if not isinstance(raw, dict):
                continue
            cand_id = str(raw.get("candidateId", ""))
            full_name = _sanitize_header(raw.get("fullName", "Candidate"), 100) or "Candidate"
            email_addr = _sanitize_header(raw.get("email", ""), 140)
            subject = _sanitize_header(raw.get("subject", "HireMe Update"), 200) or "HireMe Update"
            text_body = str(raw.get("textBody", "")).replace("\r\n", "\n").strip()[:6000]
            html_body = str(raw.get("htmlBody", "")).strip()[:16000]

            if not _is_valid_email(email_addr):
                results.append(
                    {
                        "candidateId": cand_id,
                        "fullName": full_name,
                        "email": email_addr,
                        "status": "failed",
                        "provider": primary,
                        "subject": subject,
                        "bodyPreview": text_body,
                        "error": "Invalid email address",
                    }
                )
                continue

            if not available:
                results.append(
                    {
                        "candidateId": cand_id,
                        "fullName": full_name,
                        "email": email_addr,
                        "status": "queued_ready",
                        "provider": "manual",
                        "subject": subject,
                        "bodyPreview": text_body,
                    }
                )
                continue

            delivered_by = ""
            last_error = ""

            for provider in available:
                try:
                    if provider == "brevo":
                        _send_via_brevo(internal, full_name, email_addr, subject, text_body, html_body)
                        delivered_by = "brevo"
                        break
                    if provider == "resend":
                        _send_via_resend(internal, email_addr, subject, text_body, html_body)
                        delivered_by = "resend"
                        break
                    if provider == "python_smtp":
                        if smtp_conn is None and not smtp_connect_err:
                            try:
                                smtp_conn = _open_python_smtp(internal)
                            except Exception as conn_exc:
                                smtp_connect_err = _sanitize_error(str(conn_exc))
                        if smtp_conn is None:
                            raise RuntimeError(smtp_connect_err or "SMTP connection failed")
                        _send_via_python_smtp(
                            smtp_conn, internal, full_name, email_addr, subject, text_body, html_body
                        )
                        delivered_by = "python_smtp"
                        break
                except urllib.error.HTTPError as http_exc:
                    err_body = ""
                    try:
                        err_body = http_exc.read().decode("utf-8", errors="ignore")
                    except Exception:
                        pass
                    last_error = _sanitize_error(f"HTTP {http_exc.code}: {err_body or http_exc.reason}")
                except Exception as exc:
                    last_error = _sanitize_error(str(exc))
                    if provider == "python_smtp" and smtp_conn is not None:
                        try:
                            smtp_conn.quit()
                        except Exception:
                            pass
                        smtp_conn = None

            if delivered_by:
                results.append(
                    {
                        "candidateId": cand_id,
                        "fullName": full_name,
                        "email": email_addr,
                        "status": "sent_smtp",
                        "provider": delivered_by,
                        "subject": subject,
                        "bodyPreview": text_body,
                    }
                )
            else:
                results.append(
                    {
                        "candidateId": cand_id,
                        "fullName": full_name,
                        "email": email_addr,
                        "status": "failed",
                        "provider": primary,
                        "subject": subject,
                        "bodyPreview": text_body,
                        "error": last_error or "Email delivery failed",
                    }
                )
    finally:
        if smtp_conn is not None:
            try:
                smtp_conn.quit()
            except Exception:
                pass

    return {
        "agent": "email_agent",
        "smtpConfigured": cfg["configured"],
        "emailProvider": primary,
        "emailProviderLabel": cfg["providerLabel"],
        "smtpHost": cfg["hostDisplay"],
        "dispatchedCount": sum(1 for r in results if r.get("status") != "failed"),
        "results": results,
    }
