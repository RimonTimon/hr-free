"""Built-in Python Google Mail SMTP Email Agent (Stdlib smtplib).

Supports zero-dependency transactional email delivery using Python's built-in
`smtplib`, `ssl`, and `email.message.EmailMessage`:
  1. Google Mail SMTP (`smtp.gmail.com` on port 587 STARTTLS or 465 SSL with App Password)
  2. Live SMTP credential verification (`verify_smtp`)
  3. Safe `queued_ready` fallback when Gmail SMTP is not yet configured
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
from email.utils import formataddr, formatdate, make_msgid, parseaddr
from typing import Any
from urllib.parse import urlparse

DEFAULT_GMAIL_HOST = "smtp.gmail.com"
STRICT_EMAIL_RE = re.compile(
    r"^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$"
)
APPS_SCRIPT_URL_RE = re.compile(
    r"^https://script\.google\.com/macros/s/[a-zA-Z0-9_-]{10,200}/exec$"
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
    msg = re.sub(r"AIza[0-9A-Za-z_-]{20,}", "[REDACTED_KEY]", raw)
    msg = re.sub(r"gsk_[0-9A-Za-z_-]{16,}", "[REDACTED_KEY]", msg)
    msg = re.sub(r"sk-[0-9A-Za-z_-]{16,}", "[REDACTED_KEY]", msg)
    return msg[:260] or "Google Mail SMTP delivery failed"


def _format_smtp_error(exc: Exception) -> tuple[str, bool]:
    raw = str(exc or "")
    lower = raw.lower()
    if (
        isinstance(exc, smtplib.SMTPAuthenticationError)
        or "535" in raw
        or "5.7.8" in raw
        or "username and password not accepted" in lower
        or "invalid credentials" in lower
    ):
        return (
            "Gmail rejected the email or App Password (535). Enable 2-Step Verification on your Google Account and use a 16-character App Password (not your regular Gmail login password).",
            True,
        )
    if "534" in raw or "5.7.9" in raw or "application-specific password required" in lower:
        return (
            "Google requires a 16-character App Password for SMTP access. Generate one at myaccount.google.com/apppasswords.",
            True,
        )
    if (
        isinstance(exc, TimeoutError)
        or "timed out" in lower
        or "etimedout" in lower
        or "econnrefused" in lower
        or "network is unreachable" in lower
    ):
        return (
            "Could not connect to smtp.gmail.com on this port (connection timed out). Try switching between port 587 (TLS) and 465 (SSL).",
            False,
        )
    return (_sanitize_error(raw), False)


def _normalize_google_host(explicit_host: str) -> str:
    raw = explicit_host.strip().lower()
    if not raw:
        return DEFAULT_GMAIL_HOST
    if raw in ("smtp.gmail.com", "smtp-relay.gmail.com"):
        return raw
    allow_local = (
        os.environ.get("NODE_ENV", "").strip().lower() != "production"
        or os.environ.get("ALLOW_LOCAL_SMTP_TEST", "").strip().lower() == "true"
    )
    if allow_local and raw in ("localhost", "127.0.0.1"):
        return raw
    return DEFAULT_GMAIL_HOST


def _normalize_google_pass(smtp_host: str, raw_pass: str) -> str:
    cleaned = re.sub(r"[\r\n\0\u200b-\u200d\ufeff\xa0]+", "", raw_pass).strip()
    if not cleaned:
        return ""
    if "gmail.com" in smtp_host.lower():
        return re.sub(r"\s+", "", cleaned)[:200]
    return cleaned[:200]


def _normalize_port(explicit_port: str | int) -> int:
    try:
        port = int(str(explicit_port).strip() or "587")
    except ValueError:
        port = 587
    if port in (465, 587):
        return port
    allow_local = (
        os.environ.get("NODE_ENV", "").strip().lower() != "production"
        or os.environ.get("ALLOW_LOCAL_SMTP_TEST", "").strip().lower() == "true"
    )
    if allow_local and 1 <= port <= 65535:
        return port
    return 587


def _normalize_apps_script_url(raw_url: str) -> str:
    cleaned = str(raw_url or "").strip()
    if not cleaned:
        return ""
    try:
        parsed = urlparse(cleaned)
        if parsed.scheme != "https" or parsed.netloc != "script.google.com":
            return ""
        norm_path = re.sub(r"^/macros/u/\d+/s/", "/macros/s/", parsed.path)
        canonical = f"https://script.google.com{norm_path}"
        return canonical if APPS_SCRIPT_URL_RE.match(canonical) else ""
    except Exception:
        return ""


def get_email_config(override: dict[str, Any] | None = None) -> dict[str, Any]:
    ovr = override or {}
    delivery_method = str(
        ovr.get("deliveryMethod") or os.environ.get("EMAIL_DELIVERY_METHOD", "smtp")
    ).strip().lower()
    if delivery_method != "apps_script":
        delivery_method = "smtp"

    raw_user = str(ovr.get("smtpUser") or os.environ.get("SMTP_USER", "")).strip()
    _, parsed_user = parseaddr(raw_user)
    smtp_user = (parsed_user or raw_user).strip().lower()

    sender_name = _sanitize_header(
        ovr.get("senderName") or os.environ.get("SMTP_SENDER_NAME") or "HireMe",
        80,
    ) or "HireMe"

    raw_from = str(ovr.get("smtpFrom") or os.environ.get("SMTP_FROM") or smtp_user).strip()
    parsed_from_name, parsed_from_addr = parseaddr(raw_from)
    smtp_from_addr = (parsed_from_addr or smtp_user).strip().lower()
    if parsed_from_name and not ovr.get("senderName") and not os.environ.get("SMTP_SENDER_NAME"):
        sender_name = _sanitize_header(parsed_from_name, 80) or sender_name

    apps_script_url = _normalize_apps_script_url(
        str(ovr.get("appsScriptUrl") or os.environ.get("APPS_SCRIPT_URL", ""))
    )
    apps_script_secret = _sanitize_header(
        ovr.get("appsScriptSecret") or os.environ.get("APPS_SCRIPT_SECRET", ""),
        200,
    )

    if delivery_method == "apps_script":
        configured = bool(apps_script_url and len(apps_script_secret) >= 8)
        if configured:
            primary = "python_smtp"
            label = "Google Apps Script (HTTPS Gmail)"
            host_display = "script.google.com (HTTPS 443)"
        else:
            primary = "manual"
            label = "Not Configured (Browser Dispatch Fallback)"
            host_display = ""

        return {
            "configured": configured,
            "deliveryMethod": "apps_script",
            "primaryProvider": primary,
            "providerLabel": label,
            "hostDisplay": host_display,
            "_internal": {
                "deliveryMethod": "apps_script",
                "appsScriptUrl": apps_script_url,
                "appsScriptSecret": apps_script_secret,
                "smtpHost": "script.google.com",
                "smtpPort": 443,
                "smtpUser": smtp_user,
                "smtpPass": "",
                "smtpFromAddr": smtp_from_addr,
                "senderName": sender_name,
            },
        }

    raw_host = str(ovr.get("smtpHost") or os.environ.get("SMTP_HOST", "")).strip()
    smtp_host = _normalize_google_host(raw_host) if (raw_host or smtp_user) else ""

    smtp_port = _normalize_port(ovr.get("smtpPort") or os.environ.get("SMTP_PORT", "587"))
    raw_pass = str(ovr.get("smtpPass") or os.environ.get("SMTP_PASS", ""))
    smtp_pass = _normalize_google_pass(smtp_host or DEFAULT_GMAIL_HOST, raw_pass)

    configured = bool(
        smtp_host
        and smtp_user
        and smtp_pass
        and _is_valid_email(smtp_user)
        and _is_valid_email(smtp_from_addr)
    )

    if configured:
        primary = "python_smtp"
        label = f"Google Mail SMTP ({smtp_host}:{smtp_port})"
        host_display = f"{smtp_host}:{smtp_port}"
    else:
        primary = "manual"
        label = "Not Configured (Browser Dispatch Fallback)"
        host_display = ""

    return {
        "configured": configured,
        "deliveryMethod": "smtp",
        "primaryProvider": primary,
        "providerLabel": label,
        "hostDisplay": host_display,
        "_internal": {
            "deliveryMethod": "smtp",
            "appsScriptUrl": "",
            "appsScriptSecret": "",
            "smtpHost": smtp_host or DEFAULT_GMAIL_HOST,
            "smtpPort": smtp_port,
            "smtpUser": smtp_user,
            "smtpPass": smtp_pass,
            "smtpFromAddr": smtp_from_addr,
            "senderName": sender_name,
        },
    }


def email_health(_payload: dict[str, Any]) -> dict[str, Any]:
    cfg = get_email_config()
    return {
        "agent": "email_agent",
        "smtpConfigured": cfg["configured"],
        "emailProvider": cfg["primaryProvider"],
        "emailProviderLabel": cfg["providerLabel"],
        "smtpHost": cfg["hostDisplay"],
    }


def _open_python_smtp(
    internal: dict[str, Any], allow_local_insecure: bool = False, timeout: int = 12
) -> smtplib.SMTP:
    host = internal["smtpHost"]
    port = int(internal["smtpPort"])
    ctx = ssl.create_default_context()
    if port == 465:
        conn: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=timeout, context=ctx)
        conn.ehlo()
    else:
        conn = smtplib.SMTP(host, port, timeout=timeout)
        conn.ehlo()
        if conn.has_extn("starttls"):
            conn.starttls(context=ctx)
            conn.ehlo()
        elif not (allow_local_insecure and host in ("localhost", "127.0.0.1")):
            conn.quit()
            raise RuntimeError("SMTP server does not support STARTTLS encryption.")

    auth_mechs = str(conn.esmtp_features.get("auth", "")).upper().split()
    if "PLAIN" in auth_mechs:
        conn.esmtp_features["auth"] = "PLAIN"
    elif "LOGIN" in auth_mechs:
        conn.esmtp_features["auth"] = "LOGIN"

    conn.login(internal["smtpUser"], internal["smtpPass"])
    return conn


_ALLOWED_APPS_SCRIPT_HOSTS = ("script.google.com", "script.googleusercontent.com")


class _StrictAppsScriptRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlparse(str(newurl or ""))
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or host not in _ALLOWED_APPS_SCRIPT_HOSTS:
            raise urllib.error.HTTPError(
                newurl, code, "Blocked redirect to untrusted host", headers, fp
            )
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _call_apps_script(
    url: str, secret: str, body: dict[str, Any], timeout: int = 12
) -> dict[str, Any]:
    safe_url = _normalize_apps_script_url(url)
    if not safe_url:
        return {"ok": False, "error": "Invalid Google Apps Script Web App URL."}
    req_body = json.dumps({**body, "secret": secret}).encode("utf-8")
    req = urllib.request.Request(
        safe_url,
        data=req_body,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "Accept": "application/json",
        },
        method="POST",
    )
    opener = urllib.request.build_opener(_StrictAppsScriptRedirectHandler())
    try:
        with opener.open(req, timeout=timeout) as resp:
            final_url = resp.geturl() or ""
            raw_text = resp.read().decode("utf-8", errors="replace").strip()
    except urllib.error.HTTPError as http_err:
        err_body = http_err.read().decode("utf-8", errors="replace")[:200]
        return {"ok": False, "error": f"Apps Script HTTP {http_err.code}: {err_body}"}
    except Exception as exc:
        return {"ok": False, "error": _sanitize_error(str(exc))}

    if "accounts.google.com" in final_url or raw_text.lstrip().startswith("<"):
        return {
            "ok": False,
            "error": "Google Apps Script returned a sign-in or HTML page instead of JSON. In Deploy -> Manage deployments, set 'Execute as: Me' and 'Who has access: Anyone', then redeploy.",
        }
    try:
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass
    return {"ok": False, "error": f"Unexpected response from Google Apps Script: {raw_text[:160]}"}


def verify_smtp(payload: dict[str, Any]) -> dict[str, Any]:
    cfg = get_email_config(payload if isinstance(payload, dict) else None)
    internal = cfg["_internal"]
    if internal.get("deliveryMethod") == "apps_script":
        if not cfg["configured"]:
            return {
                "ok": False,
                "authError": False,
                "error": "Enter a valid Google Apps Script Web App URL and Webhook Secret.",
            }
        return _call_apps_script(
            internal["appsScriptUrl"],
            internal["appsScriptSecret"],
            {"action": "verify"},
            timeout=10,
        )

    if not cfg["configured"]:
        return {
            "ok": False,
            "authError": False,
            "error": "Enter a valid Gmail address and 16-character Google App Password.",
        }

    allow_local = internal["smtpHost"] in ("localhost", "127.0.0.1")
    conn: smtplib.SMTP | None = None
    try:
        conn = _open_python_smtp(internal, allow_local_insecure=allow_local, timeout=8)
        conn.noop()
        return {
            "ok": True,
            "host": internal["smtpHost"],
            "port": internal["smtpPort"],
            "user": internal["smtpUser"],
        }
    except Exception as exc:
        err_msg, auth_err = _format_smtp_error(exc)
        return {
            "ok": False,
            "authError": auth_err,
            "error": err_msg,
        }
    finally:
        if conn is not None:
            try:
                conn.quit()
            except Exception:
                pass


def _send_via_python_smtp(
    conn: smtplib.SMTP,
    internal: dict[str, Any],
    to_name: str,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str = "",
    sender_display_name: str = "",
    reply_to: str = "",
) -> None:
    msg = EmailMessage()
    sender_addr = internal["smtpFromAddr"] or internal["smtpUser"]
    display_name = _sanitize_header(sender_display_name or internal["senderName"] or "HireMe", 80) or "HireMe"
    domain = sender_addr.split("@")[1] if "@" in sender_addr else "gmail.com"

    msg["From"] = formataddr((display_name, sender_addr))
    msg["To"] = formataddr((to_name, to_email)) if to_name else to_email
    if reply_to and _is_valid_email(reply_to) and reply_to.lower() != sender_addr.lower():
        msg["Reply-To"] = reply_to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=domain)
    msg.set_content(text_body, subtype="plain", charset="utf-8")
    if html_body:
        msg.add_alternative(html_body, subtype="html", charset="utf-8")
    conn.send_message(msg)


def send_emails(payload: dict[str, Any]) -> dict[str, Any]:
    raw_recipients = payload.get("recipients") or []
    if not isinstance(raw_recipients, list):
        raw_recipients = []

    cfg = get_email_config(payload.get("smtpConfig") if isinstance(payload.get("smtpConfig"), dict) else None)
    internal = cfg["_internal"]
    primary: str = cfg["primaryProvider"]
    allow_local = internal["smtpHost"] in ("localhost", "127.0.0.1")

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
            reply_to = _sanitize_header(raw.get("replyTo", ""), 140).lower()
            sender_display_name = _sanitize_header(raw.get("senderName", ""), 80)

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

            if not cfg["configured"]:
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

            if internal.get("deliveryMethod") == "apps_script":
                sender_addr = internal["smtpFromAddr"] or internal["smtpUser"]
                safe_reply = reply_to if (reply_to and _is_valid_email(reply_to) and reply_to.lower() != sender_addr.lower()) else ""
                script_res = _call_apps_script(
                    internal["appsScriptUrl"],
                    internal["appsScriptSecret"],
                    {
                        "action": "send",
                        "to": email_addr,
                        "toName": full_name,
                        "subject": subject,
                        "textBody": text_body,
                        "htmlBody": html_body,
                        "senderName": sender_display_name or internal["senderName"] or "HireMe",
                        "replyTo": safe_reply,
                    },
                    timeout=15,
                )
                if script_res.get("ok"):
                    results.append(
                        {
                            "candidateId": cand_id,
                            "fullName": full_name,
                            "email": email_addr,
                            "status": "sent_smtp",
                            "provider": "python_smtp",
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
                            "provider": "python_smtp",
                            "subject": subject,
                            "bodyPreview": text_body,
                            "error": str(script_res.get("error") or "Google Apps Script delivery failed"),
                        }
                    )
                continue

            delivered = False
            last_error = ""

            for attempt in range(2):
                try:
                    if smtp_conn is None:
                        if smtp_connect_err and attempt == 0:
                            raise RuntimeError(smtp_connect_err)
                        smtp_conn = _open_python_smtp(internal, allow_local_insecure=allow_local)
                        smtp_connect_err = ""
                    _send_via_python_smtp(
                        smtp_conn,
                        internal,
                        full_name,
                        email_addr,
                        subject,
                        text_body,
                        html_body,
                        sender_display_name=sender_display_name,
                        reply_to=reply_to,
                    )
                    delivered = True
                    break
                except smtplib.SMTPServerDisconnected as disc_exc:
                    last_error = _sanitize_error(str(disc_exc))
                    smtp_conn = None
                    if attempt == 0:
                        continue
                except Exception as exc:
                    formatted_err, auth_err = _format_smtp_error(exc)
                    last_error = formatted_err
                    if smtp_conn is None and auth_err:
                        smtp_connect_err = formatted_err
                    if smtp_conn is not None:
                        try:
                            smtp_conn.quit()
                        except Exception:
                            pass
                        smtp_conn = None
                    break

            if delivered:
                results.append(
                    {
                        "candidateId": cand_id,
                        "fullName": full_name,
                        "email": email_addr,
                        "status": "sent_smtp",
                        "provider": "python_smtp",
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
                        "provider": "python_smtp",
                        "subject": subject,
                        "bodyPreview": text_body,
                        "error": last_error or "Google Mail SMTP delivery failed",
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
