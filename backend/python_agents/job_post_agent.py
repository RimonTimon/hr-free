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
        "5. 8 to 16 semanticAliases strings formatted strictly as 'canonical term => synonym1 | synonym2 | synonym3' "
        "mapping the role's key skills and core responsibility intents to alternative CV phrasing, abbreviations, and domain equivalents (include Bengali terms if language is bn).\n"
        "6. An engaging Facebook job post copy optimized for reach and candidate clicks, "
        "including a clear call-to-action placeholder '{{APPLY_LINK}}' and 4-5 relevant hashtags."
    )

    return {
        "agent": "job_post_agent",
        "prompt": prompt,
        "normalizedSkills": [str(s).strip() for s in key_skills[:15]],
    }


def _fallback_semantic_aliases(skills: list[str], responsibilities: list[str], role_title: str) -> list[str]:
    aliases: list[str] = []
    corpus = " ".join([role_title] + skills + responsibilities).lower()
    preset_clusters = [
        ("database optimization", ["query tuning", "sql indexing", "latency reduction", "schema design", "query optimization"]),
        ("api development", ["rest api", "restful services", "http endpoints", "microservices", "backend integration"]),
        ("frontend architecture", ["ui components", "responsive design", "state management", "single page application", "web interface"]),
        ("cloud & deployment", ["ci/cd", "docker", "containers", "cloud hosting", "production release", "devops"]),
        ("b2b sales", ["enterprise sales", "client acquisition", "account management", "lead closing", "revenue growth"]),
        ("digital marketing", ["performance marketing", "campaign optimization", "seo", "meta ads", "growth marketing"]),
        ("financial analysis", ["financial modeling", "budgeting", "forecasting", "accounting", "reconciliation"]),
        ("people operations", ["talent acquisition", "human resources", "recruitment", "onboarding", "employee relations"]),
    ]
    for canonical, syns in preset_clusters:
        if any(tok in corpus for tok in [canonical.split()[0]] + syns[:2]):
            aliases.append(f"{canonical} => {' | '.join(syns)}")
    for sk in skills[:8]:
        clean = sk.strip()
        if clean:
            aliases.append(f"{clean.lower()} => {clean.lower()}")
    deduped: list[str] = []
    seen: set[str] = set()
    for a in aliases:
        low = a.lower()
        if low not in seen:
            seen.add(low)
            deduped.append(a[:180])
        if len(deduped) >= 25:
            break
    return deduped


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

    raw_aliases = generated.get("semanticAliases", []) or []
    clean_aliases: list[str] = []
    seen_alias: set[str] = set()
    for item in raw_aliases:
        line = re.sub(r"\s+", " ", str(item)).strip()[:180]
        if line and line.lower() not in seen_alias:
            seen_alias.add(line.lower())
            clean_aliases.append(line)
        if len(clean_aliases) >= 25:
            break

    if not clean_aliases:
        clean_aliases = _fallback_semantic_aliases(
            clean_skills[:12],
            responsibilities,
            str(payload.get("roleTitle", "") or ""),
        )

    return {
        "agent": "job_post_agent",
        "summary": str(generated.get("summary", "")).strip()[:1200],
        "responsibilities": responsibilities,
        "requiredSkills": clean_skills[:12],
        "qualifications": qualifications,
        "semanticAliases": clean_aliases[:25],
        "facebookPost": fb_post[:2500],
    }
