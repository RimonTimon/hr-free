"""24-Hour Data Retention & Compact History Agent.

Enforces privacy-first lifecycle: keeps a minimal hiring history summary after a job closes
and identifies all CV records & mock interview payloads eligible for automatic 24-hour purge.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any


def build_retention_plan(payload: dict[str, Any]) -> dict[str, Any]:
    job = payload.get("job", {}) or {}
    applications = payload.get("applications", []) or []
    interviews = payload.get("interviews", []) or []
    retention_hours = max(1, min(168, int(payload.get("retentionHours", 24))))

    now_utc = datetime.now(timezone.utc)
    completed_at_iso = str(job.get("completedAtIso", "")).strip()
    if completed_at_iso:
        try:
            completed_dt = datetime.fromisoformat(completed_at_iso.replace("Z", "+00:00"))
        except Exception:
            completed_dt = now_utc
    else:
        completed_dt = now_utc

    purge_after_dt = completed_dt + timedelta(hours=retention_hours)
    is_due = now_utc >= purge_after_dt
    remaining_seconds = max(0, int((purge_after_dt - now_utc).total_seconds()))

    shortlisted = [a for a in applications if a.get("status") in ("shortlisted", "interview_sent", "final_review", "invited_main")]
    invited = [a for a in applications if a.get("status") == "invited_main"]
    invited_names = [str(a.get("fullName", "")).strip()[:60] for a in invited[:15] if a.get("fullName")]

    compact_history = {
        "jobId": str(job.get("id", "")),
        "jobTitle": (str(job.get("title", "")).strip() or "Untitled Role")[:120],
        "companyName": (str(job.get("companyName", "")).strip() or "HireMe Partner")[:100],
        "department": (str(job.get("department", "")).strip() or "General")[:60],
        "totalApplicants": len(applications),
        "shortlistedCount": len(shortlisted),
        "interviewedCount": len([i for i in interviews if i.get("status") in ("submitted", "evaluated")]),
        "invitedTopCount": len(invited),
        "invitedCandidateNames": invited_names,
        "retentionHours": retention_hours,
        "completedAtIso": completed_dt.isoformat(),
        "purgeAfterIso": purge_after_dt.isoformat(),
    }

    return {
        "agent": "retention_cleanup_agent",
        "isDueForPurge": is_due,
        "remainingSeconds": remaining_seconds,
        "compactHistory": compact_history,
        "applicationIdsToPurge": [str(a.get("id", "")) for a in applications if a.get("id")],
        "interviewIdsToPurge": [str(i.get("id", "")) for i in interviews if i.get("id")],
    }
