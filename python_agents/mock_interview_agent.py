"""Mock Interview & Proctoring Security Agent.

Computes objective proctoring integrity scores from browser security telemetry
and synthesizes final recruiter reports combining AI evaluation with exam integrity.
"""

from __future__ import annotations

import re
from typing import Any


def _tokens(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9#+.]{2,}", text.lower()))


def evaluate_security(payload: dict[str, Any]) -> dict[str, Any]:
    telemetry = payload.get("securityTelemetry", {}) or {}
    answers = payload.get("answers", []) or []

    tab_switches = max(0, int(telemetry.get("tabSwitches", 0)))
    focus_losses = max(0, int(telemetry.get("focusLosses", 0)))
    paste_attempts = max(0, int(telemetry.get("pasteAttempts", 0)))
    fullscreen_exits = max(0, int(telemetry.get("fullscreenExits", 0)))
    page_reloads = max(0, int(telemetry.get("pageReloads", 0)))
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
    if page_reloads > 0:
        penalty += min(30, page_reloads * 10)
        flags.append(f"Reloaded exam page {page_reloads} time(s) during assessment")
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
            "pageReloads": page_reloads,
            "totalDurationSec": total_duration_sec,
            "charsPerSecond": round(chars_per_sec, 2),
        },
    }


def fallback_generate_questions(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip() or "Role"
    responsibilities = [str(r).strip() for r in (payload.get("responsibilities", []) or []) if str(r).strip()]
    required_skills = [str(s).strip() for s in (payload.get("requiredSkills", []) or []) if str(s).strip()]
    count = max(3, min(8, int(payload.get("questionCount", 4) or 4)))

    skills_top = required_skills[:3] or [job_title]
    resp_top = responsibilities[:2]

    bank = [
        {
            "id": "q-1",
            "category": "Technical Core",
            "question": f"For the {job_title} role, walk through a real project where you used {', '.join(skills_top[:2])}. What architecture choices and trade-offs did you make?",
            "rubric": f"Look for hands-on depth in {', '.join(skills_top[:2])}, concrete design decisions, and measurable outcomes.",
            "timeLimitSec": 180,
        },
        {
            "id": "q-2",
            "category": "Role Scenario",
            "question": (
                f"One key responsibility here is: \"{resp_top[0]}\". How would you approach this in your first 30 days, and what failure modes would you guard against?"
                if resp_top
                else f"Imagine a production issue affects reliability in a {job_title} system you own. How do you diagnose, mitigate, and prevent recurrence?"
            ),
            "rubric": "Assesses structured problem solving, debugging discipline, and alignment with role responsibilities.",
            "timeLimitSec": 180,
        },
        {
            "id": "q-3",
            "category": "Skill Deep-Dive",
            "question": f"How do you ensure code quality, security, and performance when working with {skills_top[-1]} in a team environment?",
            "rubric": f"Checks practical mastery of {skills_top[-1]}, testing/validation habits, and security awareness.",
            "timeLimitSec": 180,
        },
        {
            "id": "q-4",
            "category": "Collaboration",
            "question": (
                f"Considering \"{resp_top[1]}\", tell me about a time you balanced tight deadlines with quality or disagreed on a technical decision."
                if len(resp_top) > 1
                else "Tell me about a time you had to learn an unfamiliar tool quickly or resolve conflicting stakeholder requirements under deadline."
            ),
            "rubric": "Evaluates communication clarity, ownership, and pragmatic collaboration.",
            "timeLimitSec": 150,
        },
    ]
    return {
        "agent": "mock_interview_agent",
        "questions": bank[:count],
    }


def generate_followup_question(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip() or "Role"
    required_skills = [str(s).strip() for s in (payload.get("requiredSkills", []) or []) if str(s).strip()]
    responsibilities = [str(r).strip() for r in (payload.get("responsibilities", []) or []) if str(r).strip()]
    candidate_answer = str(payload.get("candidateAnswer", "")).strip()
    next_planned = payload.get("nextPlannedQuestion") or {}
    turn_index = int(payload.get("turnIndex", 1) or 1)

    ans_lower = candidate_answer.lower()
    mentioned_skills = [s for s in required_skills if s.lower() in ans_lower]
    unmentioned_skills = [s for s in required_skills if s.lower() not in ans_lower]

    # Ask an adaptive follow-up on early turns if the answer is brief or mentions a core skill to probe deeper
    if turn_index in (1, 3) and candidate_answer:
        if len(candidate_answer) < 120:
            target = unmentioned_skills[0] if unmentioned_skills else (required_skills[0] if required_skills else job_title)
            return {
                "agent": "mock_interview_agent",
                "isFollowUp": True,
                "category": "Follow-up",
                "question": f"Could you share a concrete example from your own work—specifically how you applied {target} or handled an edge case in practice?",
                "rubric": f"Verify authentic hands-on depth in {target} beyond surface-level definitions.",
                "timeLimitSec": 150,
            }
        if mentioned_skills:
            focus_skill = mentioned_skills[0]
            resp_hint = responsibilities[0] if responsibilities else f"delivering reliable {job_title} work"
            return {
                "agent": "mock_interview_agent",
                "isFollowUp": True,
                "category": "Follow-up",
                "question": f"You mentioned {focus_skill} in your answer. What was the trickiest bottleneck or bug you faced with {focus_skill}, and how does that prepare you for {resp_hint}?",
                "rubric": f"Probe real debugging/architecture experience with {focus_skill} tied to role responsibilities.",
                "timeLimitSec": 150,
            }

    planned_q = str(next_planned.get("question", "")).strip()
    if planned_q:
        return {
            "agent": "mock_interview_agent",
            "isFollowUp": False,
            "category": str(next_planned.get("category", "Role Assessment")),
            "question": planned_q,
            "rubric": str(next_planned.get("rubric", "")),
            "timeLimitSec": int(next_planned.get("timeLimitSec", 180) or 180),
        }

    target_skill = unmentioned_skills[0] if unmentioned_skills else (required_skills[0] if required_skills else job_title)
    return {
        "agent": "mock_interview_agent",
        "isFollowUp": True,
        "category": "Follow-up",
        "question": f"Before we wrap up, how would you measure success in your first 60 days as {job_title} using {target_skill}?",
        "rubric": "Assesses role ownership, metrics mindset, and practical readiness.",
        "timeLimitSec": 150,
    }


def fallback_evaluate_answers(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip()
    qa_pairs = payload.get("qaPairs", []) or []
    required_skills = [str(s).strip() for s in (payload.get("requiredSkills", []) or []) if str(s).strip()]
    responsibilities = [str(r).strip() for r in (payload.get("responsibilities", []) or []) if str(r).strip()]

    role_tokens = _tokens(" ".join(required_skills + responsibilities + [job_title]))
    breakdown: list[dict[str, Any]] = []
    tech_scores: list[int] = []
    comm_scores: list[int] = []

    for idx, qa in enumerate(qa_pairs):
        qid = str(qa.get("questionId", f"q-{idx + 1}"))
        q_text = str(qa.get("question", ""))
        rubric = str(qa.get("rubric", ""))
        ans = str(qa.get("candidateAnswer", "")).strip()

        if not ans or ans == "(No answer provided)":
            breakdown.append({
                "questionId": qid,
                "score": 0,
                "feedback": "No answer was submitted for this question.",
            })
            tech_scores.append(0)
            comm_scores.append(0)
            continue

        words = re.findall(r"\S+", ans)
        word_count = len(words)
        ans_tokens = _tokens(ans)
        target_tokens = role_tokens.union(_tokens(q_text + " " + rubric))
        overlap_ratio = len(ans_tokens.intersection(target_tokens)) / max(min(len(target_tokens), 8), 1)

        depth_score = min(55, int(round((min(word_count, 55) / 55.0) * 55)))
        relevance_score = min(45, int(round(min(overlap_ratio * 1.4, 1.0) * 45)))
        q_score = max(15, min(95, depth_score + relevance_score))

        # Communication clarity based on sentence structure and adequate length
        sentences = [s for s in re.split(r"[.!?।\n]+", ans) if s.strip()]
        comm_score = max(20, min(95, int(round(min(word_count / 45.0, 1.0) * 65 + min(len(sentences) / 2.0, 1.0) * 30))))

        tech_scores.append(q_score)
        comm_scores.append(comm_score)
        feedback = (
            f"Answered in {word_count} words with strong role keyword coverage."
            if q_score >= 70
            else f"Answered in {word_count} words; could include deeper technical specifics for {job_title}."
        )
        breakdown.append({"questionId": qid, "score": q_score, "feedback": feedback})

    avg_tech = int(round(sum(tech_scores) / max(len(tech_scores), 1)))
    avg_comm = int(round(sum(comm_scores) / max(len(comm_scores), 1)))
    answered_count = sum(1 for s in tech_scores if s > 0)

    strengths: list[str] = []
    concerns: list[str] = []
    if answered_count == len(qa_pairs) and answered_count > 0:
        strengths.append("Completed all interview prompts without skipping.")
    if avg_tech >= 70:
        strengths.append("Strong alignment with role skills and technical context.")
    if avg_comm >= 70:
        strengths.append("Clear, structured written explanations.")
    if answered_count < len(qa_pairs):
        concerns.append(f"Skipped {len(qa_pairs) - answered_count} question(s).")
    if avg_tech < 60:
        concerns.append("Responses lacked sufficient role-specific technical depth.")

    return {
        "technicalScore": avg_tech,
        "communicationScore": avg_comm,
        "summary": f"Deterministic Python evaluation across {len(qa_pairs)} question(s) for {job_title}. Technical alignment {avg_tech}/100 and clarity {avg_comm}/100.",
        "strengths": strengths[:5],
        "concerns": concerns[:5],
        "questionBreakdown": breakdown[:10],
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
