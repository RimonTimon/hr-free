"""Mock Interview & Proctoring Security Agent.

Computes objective proctoring integrity scores from browser security telemetry
and synthesizes final recruiter reports combining AI evaluation with exam integrity.
"""

from __future__ import annotations

from typing import Any


def evaluate_security(payload: dict[str, Any]) -> dict[str, Any]:
    telemetry = payload.get("securityTelemetry", {}) or {}
    answers = payload.get("answers", []) or []

    tab_switches = max(0, int(telemetry.get("tabSwitches", 0)))
    focus_losses = max(0, int(telemetry.get("focusLosses", 0)))
    paste_attempts = max(0, int(telemetry.get("pasteAttempts", 0)))
    fullscreen_exits = max(0, int(telemetry.get("fullscreenExits", 0)))
    total_duration_sec = max(1, int(telemetry.get("totalDurationSec", 60)))

    flags: list[str] = []
    penalty = 0

    if tab_switches > 0:
        penalty += min(40, tab_switches * 12)
        flags.append(f"Switched browser tab {tab_switches} time(s) during exam")
    if paste_attempts > 0:
        penalty += min(35, paste_attempts * 15)
        flags.append(f"Detected {paste_attempts} clipboard paste attempt(s)")
    if fullscreen_exits > 0:
        penalty += min(20, fullscreen_exits * 8)
        flags.append(f"Exited fullscreen mode {fullscreen_exits} time(s)")
    if focus_losses > 2:
        penalty += min(15, (focus_losses - 2) * 4)
        flags.append(f"Window focus lost {focus_losses} times")

    total_chars = sum(len(str(a.get("answerText", "")).strip()) for a in answers)
    chars_per_sec = total_chars / max(total_duration_sec, 1)
    if total_chars > 300 and chars_per_sec > 18:
        penalty += 15
        flags.append(f"Unusually high typing velocity ({chars_per_sec:.1f} chars/sec)")

    integrity_score = max(0, min(100, 100 - penalty))
    if integrity_score >= 85:
        risk_level = "Low Risk"
    elif integrity_score >= 60:
        risk_level = "Moderate Risk"
    else:
        risk_level = "High Risk"

    return {
        "agent": "mock_interview_agent",
        "integrityScore": integrity_score,
        "riskLevel": risk_level,
        "flags": flags,
        "metrics": {
            "tabSwitches": tab_switches,
            "focusLosses": focus_losses,
            "pasteAttempts": paste_attempts,
            "fullscreenExits": fullscreen_exits,
            "totalDurationSec": total_duration_sec,
            "charsPerSecond": round(chars_per_sec, 2),
        },
    }


def synthesize_report(payload: dict[str, Any]) -> dict[str, Any]:
    security = evaluate_security(payload)
    ai_eval = payload.get("aiEvaluation", {}) or {}

    technical_score = max(0, min(100, int(round(float(ai_eval.get("technicalScore", 0))))))
    communication_score = max(0, min(100, int(round(float(ai_eval.get("communicationScore", 0))))))
    integrity_score = security["integrityScore"]

    # Combined weighted hiring readiness score
    overall_score = int(round((technical_score * 0.55) + (communication_score * 0.25) + (integrity_score * 0.20)))

    if integrity_score < 50:
        verdict = "Flagged for Review"
    elif overall_score >= 80:
        verdict = "Strong Hire"
    elif overall_score >= 65:
        verdict = "Recommended"
    else:
        verdict = "Not Recommended"

    return {
        "agent": "mock_interview_agent",
        "overallScore": overall_score,
        "technicalScore": technical_score,
        "communicationScore": communication_score,
        "integrityScore": integrity_score,
        "riskLevel": security["riskLevel"],
        "securityFlags": security["flags"],
        "verdict": verdict,
        "summary": str(ai_eval.get("summary", "")).strip()[:800],
        "strengths": [str(s).strip()[:160] for s in (ai_eval.get("strengths", []) or [])][:5],
        "concerns": [str(c).strip()[:160] for c in (ai_eval.get("concerns", []) or [])][:5],
        "questionBreakdown": (ai_eval.get("questionBreakdown", []) or [])[:10],
    }
