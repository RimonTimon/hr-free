"""Job Post & Facebook Distribution Agent.

Prepares domain-calibrated prompt templates and formats AI-generated job posts
with Facebook-ready hooks, clean hashtags, and apply links.
"""

from __future__ import annotations

import re
from typing import Any


def build_job_prompt(payload: dict[str, Any]) -> dict[str, Any]:
    company_name = str(payload.get("companyName", "Our Company")).strip()[:100]
    role_title = str(payload.get("roleTitle", "")).strip()[:120]
    department = str(payload.get("department", "Engineering")).strip()[:80]
    location = str(payload.get("location", "Remote / Dhaka")).strip()[:100]
    employment_type = str(payload.get("employmentType", "Full-time")).strip()[:40]
    experience_level = str(payload.get("experienceLevel", "Mid-Level (2-4 years)")).strip()[:60]
    salary_range = str(payload.get("salaryRange", "Competitive")).strip()[:80]
    key_skills = payload.get("keySkills", [])
    if isinstance(key_skills, str):
        key_skills = [s.strip() for s in key_skills.split(",") if s.strip()]
    skills_str = ", ".join(str(s).strip() for s in key_skills[:15])
    notes = str(payload.get("notes", "")).strip()[:800]
    language = str(payload.get("language", "en")).strip().lower()

    lang_instruction = (
        "Write the job description and Facebook post in clear, professional Bengali (বাংলা) "
        "while keeping standard technical skill names in English."
        if language == "bn"
        else "Write the job description and Facebook post in crisp, modern professional English."
    )

    prompt = (
        f"You are HireMe's Senior Recruitment Copywriter Agent.\n"
        f"{lang_instruction}\n\n"
        f"Company: {company_name}\n"
        f"Role Title: {role_title}\n"
        f"Department: {department}\n"
        f"Location: {location}\n"
        f"Employment Type: {employment_type}\n"
        f"Experience Level: {experience_level}\n"
        f"Compensation: {salary_range}\n"
        f"Target Skills: {skills_str}\n"
        f"Additional Context: {notes or 'Standard high-growth SaaS team expectations.'}\n\n"
        "Generate:\n"
        "1. A concise, authentic job summary (2-3 sentences).\n"
        "2. 5 to 7 concrete, measurable job responsibilities.\n"
        "3. 6 to 10 prioritized required skills (short skill names).\n"
        "4. 3 to 5 clear qualifications.\n"
        "5. An engaging Facebook job post copy optimized for reach and candidate clicks, "
        "including a clear call-to-action placeholder '{{APPLY_LINK}}' and 4-5 relevant hashtags."
    )

    return {
        "agent": "job_post_agent",
        "prompt": prompt,
        "normalizedSkills": [str(s).strip() for s in key_skills[:15]],
    }


def finalize_job_post(payload: dict[str, Any]) -> dict[str, Any]:
    generated = payload.get("generated", {})
    apply_url = str(payload.get("applyUrl", "")).strip()

    fb_post = str(generated.get("facebookPost", "")).strip()
    if apply_url:
        if "{{APPLY_LINK}}" in fb_post:
            fb_post = fb_post.replace("{{APPLY_LINK}}", apply_url)
        elif apply_url not in fb_post:
            fb_post = f"{fb_post}\n\nApply now: {apply_url}"

    # Normalize skill array to unique clean entries
    raw_skills = generated.get("requiredSkills", []) or []
    seen: set[str] = set()
    clean_skills: list[str] = []
    for item in raw_skills:
        s = re.sub(r"\s+", " ", str(item)).strip()[:48]
        if s and s.lower() not in seen:
            seen.add(s.lower())
            clean_skills.append(s)

    responsibilities = [
        re.sub(r"\s+", " ", str(r)).strip()[:240]
        for r in (generated.get("responsibilities", []) or [])
        if str(r).strip()
    ][:10]

    qualifications = [
        re.sub(r"\s+", " ", str(q)).strip()[:240]
        for q in (generated.get("qualifications", []) or [])
        if str(q).strip()
    ][:8]

    return {
        "agent": "job_post_agent",
        "summary": str(generated.get("summary", "")).strip()[:1200],
        "responsibilities": responsibilities,
        "requiredSkills": clean_skills[:12],
        "qualifications": qualifications,
        "facebookPost": fb_post[:2500],
    }
