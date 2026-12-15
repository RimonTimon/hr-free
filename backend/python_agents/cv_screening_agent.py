"""CV Screening & Two-Stage Token-Saving Candidate Ranking Agent.

Stage 1 (Zero AI Tokens):
  Deterministically scores ALL applicants using:
    1. Required Skills match (with boundary & common alias normalization)
    2. Additional job-post-relevant skills & keywords (from title, department,
       responsibilities, qualifications, plus optional recruiter-specified skills)
    3. Years of experience vs job experienceLevel + education/qualification fit
  Selects only the Top-K candidates (`aiTopLimit`, e.g. Top 10-20) for LLM semantic
  evaluation, eliminating wasted AI tokens on lower-fit CVs.

Stage 2 (Merge & Rank):
  Blends LLM semantic scores (75%) + deterministic coverage (25%) for the Top-K
  evaluated finalists, and cleanly ranks the remaining pre-filtered tail below
  them using deterministic scores without spending any LLM tokens.
"""

from __future__ import annotations

import re
from typing import Any


_STOPWORDS = {
    "and", "the", "for", "with", "that", "this", "from", "into", "your", "our",
    "you", "are", "will", "have", "has", "had", "not", "but", "all", "can",
    "use", "using", "used", "work", "working", "team", "teams", "role", "strong",
    "good", "high", "skills", "skill", "experience", "experienced", "years",
    "year", "ability", "build", "building", "develop", "developing", "manage",
    "managing", "maintain", "maintaining", "ensure", "deliver", "delivering",
    "solutions", "systems", "clean", "best", "practices", "across", "closely",
    "relevant", "equivalent", "degree", "required", "preferred", "plus",
    "knowledge", "understanding", "proficiency", "proficient", "solid",
}

_SKILL_ALIASES: dict[str, tuple[str, ...]] = {
    "javascript": ("javascript", "js", "ecmascript", "es6"),
    "typescript": ("typescript", "ts"),
    "react": ("react", "reactjs", "react.js"),
    "next.js": ("next.js", "nextjs", "next"),
    "node.js": ("node.js", "nodejs", "node"),
    "python": ("python", "py", "python3"),
    "postgresql": ("postgresql", "postgres", "psql"),
    "mongodb": ("mongodb", "mongo"),
    "kubernetes": ("kubernetes", "k8s"),
    "docker": ("docker", "dockerfile", "containers"),
    "aws": ("aws", "amazon web services"),
    "gcp": ("gcp", "google cloud", "google cloud platform"),
    "firebase": ("firebase", "firestore"),
    "tailwind css": ("tailwind", "tailwindcss", "tailwind css"),
    "rest api": ("rest", "rest api", "restful"),
    "graphql": ("graphql", "gql"),
    "ci/cd": ("ci/cd", "cicd", "github actions", "gitlab ci"),
    "c++": ("c++", "cpp"),
    "c#": ("c#", "csharp", ".net", "dotnet"),
}


def _tokenize(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9#+.]{2,}", text.lower())
        if tok not in _STOPWORDS and not tok.isdigit()
    }


def _term_present(term: str, combined_lower: str, cand_tokens: set[str], cand_skills_lower: set[str]) -> bool:
    clean = term.strip().lower()
    if not clean:
        return False

    variants = list(_SKILL_ALIASES.get(clean, ()))
    if clean not in variants:
        variants.insert(0, clean)

    for variant in variants:
        if variant in cand_skills_lower:
            return True
        if len(variant) <= 3:
            # Avoid false substring positives like 'r', 'c', 'go', 'ts' inside words
            pattern = r"(?<![a-z0-9])" + re.escape(variant) + r"(?![a-z0-9])"
            if re.search(pattern, combined_lower):
                return True
        else:
            if variant in combined_lower or variant in cand_tokens:
                return True
    return False


def _parse_required_experience(experience_level: str) -> tuple[float, float]:
    text = (experience_level or "").lower()
    range_match = re.search(r"(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)", text)
    if range_match:
        return float(range_match.group(1)), float(range_match.group(2))

    plus_match = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:yrs?|years?)", text)
    if plus_match:
        val = float(plus_match.group(1))
        return val, val + 4.0

    if any(k in text for k in ("principal", "staff", "lead", "architect", "director")):
        return 6.0, 15.0
    if "senior" in text or "sr" in text:
        return 4.0, 10.0
    if "mid" in text or "intermediate" in text:
        return 2.0, 5.0
    if any(k in text for k in ("junior", "jr", "entry", "fresher", "intern", "graduate")):
        return 0.0, 2.0
    return 1.0, 5.0


def _extract_additional_relevant_terms(job: dict[str, Any], required_skills: list[str], extra_skills: list[str]) -> list[str]:
    req_lower = {s.lower().strip() for s in required_skills}
    ordered: list[str] = []
    seen: set[str] = set(req_lower)

    for s in extra_skills:
        clean = str(s).strip()
        if clean and clean.lower() not in seen:
            seen.add(clean.lower())
            ordered.append(clean)

    # Extract domain/role keywords from title, department, responsibilities, qualifications
    title_dept = f"{job.get('title', '')} {job.get('department', '')}"
    resp_qual = " ".join(
        [str(r) for r in (job.get("responsibilities", []) or [])]
        + [str(q) for q in (job.get("qualifications", []) or [])]
    )
    for tok in re.findall(r"[A-Za-z0-9#+.]{2,}", f"{title_dept} {resp_qual}"):
        low = tok.lower()
        if low in _STOPWORDS or low in seen or low.isdigit():
            continue
        seen.add(low)
        ordered.append(low)
        if len(ordered) >= 28:
            break

    return ordered


def compute_baseline_match(payload: dict[str, Any]) -> dict[str, Any]:
    job = payload.get("job", {}) or {}
    candidates = payload.get("candidates", []) or []
    extra_skills = [str(s).strip() for s in (payload.get("additionalSkills", []) or []) if str(s).strip()]
    ai_top_limit = max(1, min(50, int(payload.get("aiTopLimit", 20) or 20)))

    required_skills = [str(s).strip() for s in (job.get("requiredSkills", []) or []) if str(s).strip()]
    additional_terms = _extract_additional_relevant_terms(job, required_skills, extra_skills)

    qual_text = " ".join(str(q) for q in (job.get("qualifications", []) or []))
    qual_tokens = _tokenize(qual_text)
    min_exp, max_exp = _parse_required_experience(str(job.get("experienceLevel", "")))

    results: list[dict[str, Any]] = []
    for cand in candidates:
        cand_id = str(cand.get("id", ""))
        cand_skills = [str(s).strip() for s in (cand.get("skills", []) or []) if str(s).strip()]
        cand_skills_lower = {s.lower() for s in cand_skills}
        education = str(cand.get("education", "") or "")
        summary = str(cand.get("summary", "") or "")
        cv_text = str(cand.get("cvText", "") or summary)
        combined_lower = f"{' '.join(cand_skills)} {education} {summary} {cv_text}".lower()
        cand_tokens = _tokenize(combined_lower)

        # 1. Required Skills (0..45 pts)
        matched_skills: list[str] = []
        missing_skills: list[str] = []
        for req in required_skills:
            if _term_present(req, combined_lower, cand_tokens, cand_skills_lower):
                matched_skills.append(req)
            else:
                missing_skills.append(req)

        skill_ratio = (len(matched_skills) / len(required_skills)) if required_skills else 0.55
        req_pts = skill_ratio * 45.0

        # 2. Additional Job-Relevant Skills & Responsibilities/Qualifications Keywords (0..30 pts)
        additional_matched: list[str] = []
        for term in additional_terms:
            if _term_present(term, combined_lower, cand_tokens, cand_skills_lower):
                additional_matched.append(term)

        if additional_terms:
            # Having 40%+ of broad additional keywords represents strong role alignment
            add_ratio = min(len(additional_matched) / max(min(len(additional_terms), 10), 1), 1.0)
        else:
            add_ratio = 0.5
        add_pts = add_ratio * 30.0

        # 3. Experience Years + Qualification Alignment (0..25 pts)
        try:
            years_exp = max(0.0, min(50.0, float(cand.get("yearsExperience", 0) or 0)))
        except (TypeError, ValueError):
            years_exp = 0.0

        if min_exp <= 0:
            exp_ratio = 1.0 if years_exp <= max_exp + 3 else 0.85
        elif years_exp >= min_exp:
            # Slight bonus stability if well-matched within/above range
            exp_ratio = 1.0
        else:
            exp_ratio = max(0.0, years_exp / min_exp)

        if qual_tokens:
            edu_tokens = _tokenize(f"{education} {cv_text}")
            qual_overlap = min(len(qual_tokens.intersection(edu_tokens)) / max(min(len(qual_tokens), 6), 1), 1.0)
        else:
            qual_overlap = 0.7 if education.strip() else 0.4

        exp_pts = (exp_ratio * 18.0) + (qual_overlap * 7.0)
        exp_pct = int(round(((exp_ratio * 0.75) + (qual_overlap * 0.25)) * 100))

        baseline_score = int(round(min(100.0, max(0.0, req_pts + add_pts + exp_pts))))
        resp_match_est = int(round(min(100.0, (add_ratio * 70.0) + (exp_ratio * 30.0))))

        results.append({
            "candidateId": cand_id,
            "baselineScore": baseline_score,
            "matchedSkills": matched_skills[:12],
            "missingSkills": missing_skills[:12],
            "additionalMatchedSkills": additional_matched[:10],
            "skillCoveragePct": int(round(skill_ratio * 100)),
            "additionalCoveragePct": int(round(add_ratio * 100)),
            "experienceScore": exp_pct,
            "responsibilityMatchEst": resp_match_est,
            "yearsExperience": years_exp,
        })

    # Pre-sort deterministically so server picks only the Top-K for LLM screening
    sorted_baselines = sorted(
        results,
        key=lambda r: (
            -r["baselineScore"],
            -r["skillCoveragePct"],
            -r["experienceScore"],
            -r["additionalCoveragePct"],
        ),
    )
    pre_shortlisted_ids = [r["candidateId"] for r in sorted_baselines[:ai_top_limit] if r["candidateId"]]

    return {
        "agent": "cv_screening_agent",
        "baselines": sorted_baselines,
        "preShortlistedIds": pre_shortlisted_ids,
        "totalCandidates": len(sorted_baselines),
        "aiTopLimit": ai_top_limit,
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
        # Weighted blend: 75% AI semantic evaluation + 25% deterministic skill/experience coverage
        final_score = int(round((ai_score * 0.75) + (base_score * 0.25)))

        merged.append({
            "candidateId": cid,
            "aiScore": final_score,
            "skillMatchScore": max(0, min(100, int(item.get("skillMatchScore", base.get("skillCoveragePct", final_score))))),
            "responsibilityMatchScore": max(
                0, min(100, int(item.get("responsibilityMatchScore", base.get("responsibilityMatchEst", ai_score))))
            ),
            "matchedSkills": (item.get("matchedSkills") or base.get("matchedSkills") or [])[:12],
            "missingSkills": (item.get("missingSkills") or base.get("missingSkills") or [])[:12],
            "aiReasoning": str(item.get("reasoning", "")).strip()[:600],
            "recommendedShortlist": bool(item.get("recommendedShortlist", final_score >= shortlist_threshold)),
            "aiEvaluated": True,
        })

    # Remaining candidates were filtered out in Stage 1 (or fallback if AI unavailable) -> 0 AI tokens used
    ai_was_used = len(seen_ids) > 0
    for cid, base in baselines.items():
        if cid and cid not in seen_ids:
            seen_ids.add(cid)
            base_score = int(base.get("baselineScore", 0))
            skill_pct = int(base.get("skillCoveragePct", base_score))
            exp_pct = int(base.get("experienceScore", 0))
            extra_matched = base.get("additionalMatchedSkills") or []
            extra_note = f"; extra role matches: {', '.join(extra_matched[:4])}" if extra_matched else ""
            reason = (
                f"Stage-1 pre-filter score {base_score}% (Skills {skill_pct}%, Experience fit {exp_pct}%{extra_note}). Skipped AI deep-rank to save tokens."
                if ai_was_used
                else f"Scored locally (Skills {skill_pct}%, Experience fit {exp_pct}%{extra_note})."
            )
            merged.append({
                "candidateId": cid,
                "aiScore": base_score,
                "skillMatchScore": skill_pct,
                "responsibilityMatchScore": int(base.get("responsibilityMatchEst", base_score)),
                "matchedSkills": (base.get("matchedSkills") or [])[:12],
                "missingSkills": (base.get("missingSkills") or [])[:12],
                "aiReasoning": reason[:600],
                "recommendedShortlist": False if ai_was_used else (base_score >= shortlist_threshold),
                "aiEvaluated": False,
            })

    # AI-vetted Top-K candidates always rank cleanly above locally pre-filtered tail
    merged.sort(key=lambda row: (0 if row["aiEvaluated"] else 1, -row["aiScore"], -row["skillMatchScore"]))
    for idx, row in enumerate(merged, start=1):
        row["aiRank"] = idx

    return {
        "agent": "cv_screening_agent",
        "rankedCandidates": merged,
    }
