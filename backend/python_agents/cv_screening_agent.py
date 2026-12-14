"""CV Screening & Candidate Ranking Agent.

Performs deterministic skill/responsibility coverage analysis and merges with Gemini AI
semantic scores to produce reproducible, explainable rankings and shortlist decisions.
"""

from __future__ import annotations

import re
from typing import Any


def _tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9#+.]{2,}", text.lower()))


def compute_baseline_match(payload: dict[str, Any]) -> dict[str, Any]:
    job = payload.get("job", {})
    candidates = payload.get("candidates", []) or []

    required_skills = [str(s).strip() for s in (job.get("requiredSkills", []) or []) if str(s).strip()]
    responsibilities_text = " ".join(str(r) for r in (job.get("responsibilities", []) or []))
    resp_tokens = _tokenize(responsibilities_text)

    results: list[dict[str, Any]] = []
    for cand in candidates:
        cand_id = str(cand.get("id", ""))
        cand_skills = [str(s).strip() for s in (cand.get("skills", []) or []) if str(s).strip()]
        cv_text = str(cand.get("cvText", "") or cand.get("summary", ""))
        combined_text = f"{' '.join(cand_skills)} {cv_text}".lower()
        cand_tokens = _tokenize(combined_text)

        matched_skills: list[str] = []
        missing_skills: list[str] = []
        for req in required_skills:
            req_l = req.lower()
            if req_l in combined_text or req_l in [s.lower() for s in cand_skills]:
                matched_skills.append(req)
            else:
                missing_skills.append(req)

        skill_ratio = (len(matched_skills) / len(required_skills)) if required_skills else 0.5
        resp_overlap = (
            len(resp_tokens.intersection(cand_tokens)) / max(len(resp_tokens), 1)
            if resp_tokens
            else 0.4
        )
        baseline_score = int(round(min(100.0, (skill_ratio * 70.0) + (min(resp_overlap * 2.5, 1.0) * 30.0))))

        results.append({
            "candidateId": cand_id,
            "baselineScore": baseline_score,
            "matchedSkills": matched_skills[:12],
            "missingSkills": missing_skills[:12],
            "skillCoveragePct": int(round(skill_ratio * 100)),
        })

    return {
        "agent": "cv_screening_agent",
        "baselines": results,
    }


def merge_and_rank(payload: dict[str, Any]) -> dict[str, Any]:
    baselines = {b["candidateId"]: b for b in (payload.get("baselines", []) or [])}
    ai_scores = payload.get("aiEvaluations", []) or []
    shortlist_threshold = int(payload.get("shortlistThreshold", 70))

    seen_ids: set[str] = set()
    merged: list[dict[str, Any]] = []
    for item in ai_scores:
        cid = str(item.get("candidateId", ""))
        if not cid or cid in seen_ids:
            continue
        seen_ids.add(cid)
        base = baselines.get(cid, {})
        ai_score = max(0, min(100, int(round(float(item.get("aiScore", 0))))))
        base_score = int(base.get("baselineScore", ai_score))
        # Weighted blend: 75% Gemini semantic evaluation + 25% deterministic skill coverage
        final_score = int(round((ai_score * 0.75) + (base_score * 0.25)))

        merged.append({
            "candidateId": cid,
            "aiScore": final_score,
            "skillMatchScore": int(item.get("skillMatchScore", base.get("skillCoveragePct", final_score))),
            "responsibilityMatchScore": int(item.get("responsibilityMatchScore", ai_score)),
            "matchedSkills": (item.get("matchedSkills") or base.get("matchedSkills") or [])[:10],
            "missingSkills": (item.get("missingSkills") or base.get("missingSkills") or [])[:10],
            "aiReasoning": str(item.get("reasoning", "")).strip()[:600],
            "recommendedShortlist": bool(item.get("recommendedShortlist", final_score >= shortlist_threshold)),
        })

    for cid, base in baselines.items():
        if cid and cid not in seen_ids:
            seen_ids.add(cid)
            base_score = int(base.get("baselineScore", 0))
            merged.append({
                "candidateId": cid,
                "aiScore": base_score,
                "skillMatchScore": int(base.get("skillCoveragePct", base_score)),
                "responsibilityMatchScore": base_score,
                "matchedSkills": (base.get("matchedSkills") or [])[:10],
                "missingSkills": (base.get("missingSkills") or [])[:10],
                "aiReasoning": "Scored using deterministic Python skill & responsibility coverage.",
                "recommendedShortlist": base_score >= shortlist_threshold,
            })

    merged.sort(key=lambda row: (-row["aiScore"], -row["skillMatchScore"]))
    for idx, row in enumerate(merged, start=1):
        row["aiRank"] = idx

    return {
        "agent": "cv_screening_agent",
        "rankedCandidates": merged,
    }
