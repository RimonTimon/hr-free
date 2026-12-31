"""Job Post, Section-Level Refinement & Pre-Publish Quality Review Agent.

Produces structured, seniority-calibrated, real-world job advertisements across
11 professional sections while strictly avoiding fabricated company facts,
salary numbers, benefits, deadlines, or degrees.

Also provides deterministic pre-publish quality review covering completeness,
clarity, seniority-vs-experience consistency, duplicates, unsupported AI claims,
and potentially biased or discriminatory language.
"""

from __future__ import annotations

import datetime as _dt
import json
import re
from typing import Any

_VALID_SECTIONS = {
    "all",
    "companyOverview",
    "summary",
    "aboutTheRole",
    "aboutTheTeam",
    "responsibilities",
    "requiredQualifications",
    "preferredQualifications",
    "skills",
    "compensationBenefits",
    "benefitsPresentation",
    "workingEnvironment",
    "careerGrowth",
    "additionalInfo",
    "applicationInstructions",
    "facebookPost",
    "linkedinPost",
}

_EDUCATION_MODE_LABELS = {
    "mandatory": "Mandatory degree required",
    "preferred": "Degree preferred (not mandatory)",
    "equivalent": "Equivalent practical experience accepted",
    "none": "No specific degree required",
    "custom": "Custom education requirement",
}

_WORK_ARRANGEMENT_LABELS = {
    "on_site": "On-site",
    "hybrid": "Hybrid",
    "remote": "Remote",
}

_SENIORITY_LABELS = {
    "intern": "Intern / Trainee",
    "entry": "Entry-Level",
    "junior": "Junior",
    "mid": "Mid-Level",
    "senior": "Senior",
    "lead": "Lead / Staff",
    "manager": "Manager",
    "director": "Director / Head",
}

_SENIORITY_GUIDANCE = {
    "intern": "Focus on learning objectives, guided execution, foundational skills, and mentorship. Keep requirements accessible.",
    "entry": "Focus on core execution, reliability, curiosity, and structured onboarding. Avoid demanding years of prior leadership.",
    "junior": "Focus on independent delivery of scoped tasks, collaboration, and steady skill growth with peer review.",
    "mid": "Focus on end-to-end ownership of features/accounts/processes, sound judgment, and cross-functional collaboration.",
    "senior": "Focus on high-impact problem solving, technical or domain standards, mentoring peers, and measurable business outcomes.",
    "lead": "Focus on architecture/strategy, guiding a team of specialists, unblocking complex initiatives, and raising quality bars.",
    "manager": "Focus on people leadership, roadmap/target delivery, hiring/coaching, cross-department alignment, and budget/KPI accountability.",
    "director": "Focus on multi-team strategy, organizational scaling, executive communication, governance, and long-term business impact.",
}


def _normalize_str_list(raw: Any, limit: int = 15, max_len: int = 60) -> list[str]:
    if isinstance(raw, str):
        items = [s.strip() for s in re.split(r"[,;\n]+", raw) if s.strip()]
    elif isinstance(raw, list):
        items = [str(s).strip() for s in raw if str(s).strip()]
    else:
        items = []
    seen: set[str] = set()
    clean: list[str] = []
    for item in items:
        s = re.sub(r"\s+", " ", item).strip()[:max_len]
        if s and s.lower() not in seen:
            seen.add(s.lower())
            clean.append(s)
        if len(clean) >= limit:
            break
    return clean


def _normalize_skills_input(raw_skills: Any) -> list[str]:
    return _normalize_str_list(raw_skills, limit=15, max_len=48)


def _format_work_arrangement(raw: Any) -> str:
    key = str(raw or "").strip().lower()
    return _WORK_ARRANGEMENT_LABELS.get(key, "")


def _format_seniority(raw: Any) -> str:
    key = str(raw or "").strip().lower()
    return _SENIORITY_LABELS.get(key, "")


def _build_fact_salary(payload: dict[str, Any]) -> tuple[bool, str]:
    disclosed = bool(payload.get("salaryDisclosed", False))
    raw_range = str(payload.get("salaryRange", "")).strip()[:80]
    currency = str(payload.get("salaryCurrency", "")).strip()[:10]
    period = str(payload.get("salaryPeriod", "")).strip().lower()
    sal_min = payload.get("salaryMin")
    sal_max = payload.get("salaryMax")
    negotiable = bool(payload.get("salaryNegotiable", False))

    if not disclosed:
        return False, "Not disclosed"

    if not raw_range and (isinstance(sal_min, (int, float)) or isinstance(sal_max, (int, float))):
        if isinstance(sal_min, (int, float)) and isinstance(sal_max, (int, float)) and sal_max >= sal_min:
            raw_range = f"{int(sal_min):,} - {int(sal_max):,}"
        elif isinstance(sal_min, (int, float)):
            raw_range = f"From {int(sal_min):,}"
        elif isinstance(sal_max, (int, float)):
            raw_range = f"Up to {int(sal_max):,}"

    if not raw_range or raw_range.lower() in {"not disclosed", "undisclosed", "n/a", "none"}:
        return False, "Not disclosed"

    label = raw_range
    if currency and currency.lower() not in label.lower():
        label = f"{currency} {label}"
    if period and period in {"monthly", "annual", "hourly", "project"} and period not in label.lower():
        suffix = {"monthly": "/ month", "annual": "/ year", "hourly": "/ hour", "project": "/ project"}[period]
        label = f"{label} {suffix}"
    if negotiable and "negotiable" not in label.lower():
        label = f"{label} (Negotiable)"
    return True, label[:80]


def _build_experience_display(payload: dict[str, Any]) -> str:
    exp_text = str(payload.get("experienceLevel", "")).strip()[:60]
    min_raw = payload.get("experienceYearsMin")
    max_raw = payload.get("experienceYearsMax")
    min_y = int(min_raw) if isinstance(min_raw, (int, float)) and min_raw >= 0 else None
    max_y = int(max_raw) if isinstance(max_raw, (int, float)) and max_raw >= 0 else None
    seniority_label = _format_seniority(payload.get("seniorityLevel"))

    if min_y is not None and max_y is not None and max_y >= min_y:
        yrs = f"{min_y}-{max_y} years" if min_y != max_y else f"{min_y}+ years"
        if seniority_label:
            return f"{seniority_label} ({yrs})"[:60]
        return f"{yrs}"[:60]
    if min_y is not None:
        yrs = f"{min_y}+ years"
        return f"{seniority_label} ({yrs})"[:60] if seniority_label else yrs
    return exp_text or seniority_label or "Mid-Level"


def _infer_domain_from_role(role_title: str, department: str, skills: list[str]) -> str:
    text = f"{role_title} {department} {' '.join(skills)}".lower()
    if any(k in text for k in ["sales", "business development", "bd", "account executive", "closer", "crm", "revenue"]):
        return "sales"
    if any(k in text for k in ["marketing", "seo", "social media", "brand", "growth", "content", "meta ads", "digital"]):
        return "marketing"
    if any(k in text for k in ["hr", "human resource", "talent", "recruit", "people ops"]):
        return "hr"
    if any(k in text for k in ["finance", "accountant", "accounting", "audit", "tax", "bookkeeping", "treasury"]):
        return "finance"
    if any(k in text for k in ["operations", "supply chain", "logistics", "procurement", "project manager", "coordinator"]):
        return "operations"
    if any(k in text for k in ["design", "ui", "ux", "graphic", "figma", "product design", "creative"]):
        return "design"
    if any(k in text for k in ["support", "customer success", "service", "call center", "helpdesk"]):
        return "support"
    return "tech"


def _company_facts_line(payload: dict[str, Any]) -> str:
    parts: list[str] = []
    industry = str(payload.get("companyIndustry", "")).strip()[:80]
    size = str(payload.get("companySize", "")).strip()[:40]
    country = str(payload.get("companyCountry", "")).strip()[:60]
    website = str(payload.get("companyWebsite", "")).strip()[:120]
    if industry:
        parts.append(f"Industry: {industry}")
    if size:
        parts.append(f"Company Size: {size} employees")
    if country:
        parts.append(f"HQ/Country: {country}")
    if website:
        parts.append(f"Website: {website}")
    return " | ".join(parts)


def build_job_prompt(payload: dict[str, Any]) -> dict[str, Any]:
    company_name = str(payload.get("companyName", "Our Company")).strip()[:100] or "Our Company"
    company_overview = str(payload.get("companyOverview", "")).strip()[:1200]
    company_facts = _company_facts_line(payload)
    role_title = str(payload.get("roleTitle", "")).strip()[:120]
    department = str(payload.get("department", "")).strip()[:80] or "General"
    location = str(payload.get("location", "")).strip()[:100] or "Unspecified"
    work_arrangement = _format_work_arrangement(payload.get("workArrangement"))
    employment_type = str(payload.get("employmentType", "Full-time")).strip()[:40] or "Full-time"
    seniority_key = str(payload.get("seniorityLevel", "")).strip().lower()
    seniority_label = _format_seniority(seniority_key)
    experience_display = _build_experience_display(payload)
    vacancies = payload.get("vacancies")
    vacancies_str = str(int(vacancies)) if isinstance(vacancies, (int, float)) and vacancies >= 1 else "Not specified"
    deadline = str(payload.get("applicationDeadline", "")).strip()[:20] or "Not specified"
    reporting_to = str(payload.get("reportingTo", "")).strip()[:100] or "Not specified"
    work_schedule = str(payload.get("workSchedule", "")).strip()[:140] or "Not specified"

    job_category = str(payload.get("jobCategory", "")).strip()[:80]
    posting_date = str(payload.get("postingDate", "")).strip()[:20]
    working_days = str(payload.get("workingDays", "")).strip()[:100]
    working_hours = str(payload.get("workingHours", "")).strip()[:100]
    shift_info = str(payload.get("shiftInfo", "")).strip()[:100]
    probation = str(payload.get("probationPeriod", "")).strip()[:80]
    contract_duration = str(payload.get("contractDuration", "")).strip()[:80]
    workplace_loc = str(payload.get("workplaceLocation", "")).strip()[:140]
    remote_cond = str(payload.get("remoteConditions", "")).strip()[:300]
    perf_bonus = str(payload.get("performanceBonus", "")).strip()[:160]
    other_comp = str(payload.get("otherCompensation", "")).strip()[:240]
    edu_mode = str(payload.get("educationMode", "")).strip().lower()
    edu_notes = str(payload.get("educationNotes", "")).strip()[:300]
    about_team_in = str(payload.get("aboutTheTeam", "")).strip()[:800]
    career_growth_in = str(payload.get("careerGrowth", "")).strip()[:800]
    additional_info_in = str(payload.get("additionalInfo", "")).strip()[:800]

    salary_disclosed, salary_display = _build_fact_salary(payload)
    benefits = _normalize_str_list(payload.get("benefits", []), limit=15, max_len=80)
    edu_required = str(payload.get("educationRequired", "")).strip()[:240]
    edu_preferred = str(payload.get("educationPreferred", "")).strip()[:240]
    key_skills = _normalize_skills_input(payload.get("keySkills", []))
    preferred_skills = _normalize_skills_input(payload.get("preferredSkills", []))
    soft_skills = _normalize_str_list(payload.get("softSkills", []), limit=10, max_len=48)
    notes = str(payload.get("notes", "")).strip()[:1500]
    tone = str(payload.get("tone", "professional")).strip().lower()
    language = str(payload.get("language", "en")).strip().lower()
    refine_instruction = str(payload.get("refineInstruction", "")).strip()[:500]
    target_section = str(payload.get("targetSection", "all")).strip()
    if target_section not in _VALID_SECTIONS:
        target_section = "all"
    existing_draft = payload.get("existingDraft") if isinstance(payload.get("existingDraft"), dict) else None

    lang_instruction = (
        "Write all prose (companyOverview, summary, aboutTheRole, aboutTheTeam, responsibilities, qualifications, preferredQualifications, workingEnvironment, careerGrowth, additionalInfo, applicationInstructions, facebookPost, and linkedinPost) "
        "in clear, natural, professional Bengali (বাংলা), keeping standard industry/technical skill names in English."
        if language == "bn"
        else "Write all prose in crisp, natural, authentic professional English tailored to the exact industry and department."
    )

    tone_instruction = {
        "startup": "Use a direct, transparent, growth-oriented voice focused on ownership and real outcomes.",
        "executive": "Use a polished, authoritative corporate/enterprise voice focused on leadership, governance, and measurable business outcomes.",
    }.get(
        tone,
        "Use a clear, respectful, practical recruitment voice—concrete, balanced, and free of buzzwords (no 'rockstar', 'ninja', 'guru', 'young & energetic', or repetitive bullet starters).",
    )

    seniority_note = _SENIORITY_GUIDANCE.get(
        seniority_key,
        "Calibrate scope, autonomy, and qualifications fairly to match the stated experience level.",
    )

    accuracy_guardrails = (
        "STRICT FACTUAL ACCURACY & STYLE RULES (MANDATORY):\n"
        "- NEVER invent company history, founding year, funding, client counts, office perks, awards, team size, or career-growth promises not provided by the recruiter.\n"
        "- NEVER invent salary figures, bonuses, equity, or insurance benefits. If salary is NOT disclosed, keep compensation unspecified ('Not disclosed') and do NOT invent a number or promise.\n"
        "- NEVER invent application deadlines, shift hours, probation periods, contract durations, reporting managers, or mandatory degrees not supplied by the recruiter.\n"
        "- If optional fields (companyOverview, aboutTheTeam, careerGrowth, additionalInfo, workingEnvironment, benefits) lack supplied facts, leave them empty string '' or empty array [] rather than writing generic fluff.\n"
        "- Keep Required Qualifications & Required Skills STRICTLY separate from Preferred Qualifications & Preferred Skills — never move a preferred item into required fields.\n"
        "- DO NOT start multiple responsibility bullets with the same verb or phrase (never repeat 'Own and deliver', 'Responsible for', or 'Manage and'). Vary natural, role-specific action verbs.\n"
        "- Never include discriminatory criteria (age limits, gender, marital status, religion, nationality, or appearance).\n"
        "- Social posts: linkedinPost must be structured and crisp for LinkedIn (no hype/emoji spam); facebookPost must be readable and concise for Facebook (minimal/zero emojis, max 5 hashtags). Include '{{APPLY_LINK}}' in both."
    )

    edu_mode_label = _EDUCATION_MODE_LABELS.get(edu_mode, "Not specified")
    skills_str = (
        ", ".join(key_skills)
        if key_skills
        else "(Suggest 5-7 realistic core skills strictly tied to the role title and department; keep them practical and non-bloated)"
    )
    pref_skills_str = ", ".join(preferred_skills) if preferred_skills else "(None specified — optionally list 0-4 realistic bonus skills, clearly nice-to-have)"
    soft_skills_str = ", ".join(soft_skills) if soft_skills else "(Suggest 3-5 relevant interpersonal strengths calibrated to seniority)"
    benefits_str = ", ".join(benefits) if benefits else "Not specified (do NOT fabricate benefits)"

    refine_block = ""
    if existing_draft and (refine_instruction or target_section != "all"):
        section_hint = (
            f"TARGET SECTION TO IMPROVE: {target_section}. Keep all other sections faithful to the current draft."
            if target_section != "all"
            else "Refine the full draft according to the recruiter instruction while preserving verified facts."
        )
        refine_block = (
            f"\n\nREFINEMENT MODE:\n{section_hint}\n"
            f"Recruiter Instruction: {refine_instruction or f'Improve clarity, specificity, and professional quality for {target_section}.'}\n"
            f"Current Draft JSON: {json.dumps(existing_draft, ensure_ascii=False)[:9500]}\n"
        )
    elif refine_instruction:
        refine_block = f"\nAdditional Copy Instruction: {refine_instruction}\n"

    prompt = (
        "You are HireMe's Principal Recruitment Copywriter Agent.\n"
        f"{lang_instruction}\n"
        f"{tone_instruction}\n"
        f"Seniority Calibration: {seniority_note}\n"
        "Stay strictly relevant to the company's actual domain and department — never inject software engineering jargon into non-technical roles.\n\n"
        f"{accuracy_guardrails}\n\n"
        "VERIFIED RECRUITER FACTS:\n"
        f"- Company Name: {company_name}\n"
        f"- Verified Company Profile Facts: {company_facts or 'None provided'}\n"
        f"- Existing Company Overview: {company_overview or 'None provided'}\n"
        f"- Role Title: {role_title}\n"
        f"- Department / Category: {department}{(' / ' + job_category) if job_category else ''}\n"
        f"- Seniority Level: {seniority_label or 'Unspecified'}\n"
        f"- Employment Type: {employment_type}\n"
        f"- Work Arrangement: {work_arrangement or 'Unspecified'}\n"
        f"- Location / Workplace: {location}{(' — ' + workplace_loc) if workplace_loc else ''}\n"
        f"- Remote Conditions: {remote_cond or 'Not specified'}\n"
        f"- Working Schedule: {work_schedule}\n"
        f"- Working Days / Hours / Shift: {' | '.join(x for x in [working_days, working_hours, shift_info] if x) or 'Not specified'}\n"
        f"- Probation / Contract: {' | '.join(x for x in [probation, contract_duration] if x) or 'Not specified'}\n"
        f"- Number of Vacancies: {vacancies_str}\n"
        f"- Posting Date / Deadline: {posting_date or 'Not specified'} / {deadline}\n"
        f"- Experience Requirement: {experience_display}\n"
        f"- Education Mode: {edu_mode_label}\n"
        f"- Mandatory Education: {edu_required or 'Not specified (do not invent a degree requirement)'}\n"
        f"- Preferred Education: {edu_preferred or 'Not specified'}\n"
        f"- Education Notes: {edu_notes or 'None'}\n"
        f"- Salary Disclosed: {'Yes — ' + salary_display if salary_disclosed else 'No (Not disclosed — do NOT mention any salary figure or claim Competitive)'}\n"
        f"- Performance Bonus / Other Compensation: {' | '.join(x for x in [perf_bonus, other_comp] if x) or 'Not specified'}\n"
        f"- Provided Benefits & Allowances: {benefits_str}\n"
        f"- Reports To: {reporting_to}\n"
        f"- About the Team (if provided): {about_team_in or 'None provided'}\n"
        f"- Career Growth Context (if provided): {career_growth_in or 'None provided'}\n"
        f"- Additional Info (if provided): {additional_info_in or 'None provided'}\n"
        f"- Required Core/Technical Skills (MUST-HAVE): {skills_str}\n"
        f"- Preferred / Bonus Skills (NICE-TO-HAVE): {pref_skills_str}\n"
        f"- Soft Skills: {soft_skills_str}\n"
        f"- Hiring Manager Context / Goals: {notes or 'Not provided'}\n"
        f"{refine_block}\n\n"
        "Return strict JSON containing all of these fields:\n"
        "1. companyOverview: 1-3 factual sentences about the company using ONLY verified facts (empty string '' if insufficient facts).\n"
        "2. summary: 2-3 crisp sentences summarizing the role purpose, team context, and core impact.\n"
        "3. aboutTheRole: 1 concise paragraph describing day-to-day scope, collaboration, and practical expectations.\n"
        "4. aboutTheTeam: Brief factual paragraph about the team ONLY if supplied by recruiter (else '').\n"
        "5. responsibilities: 5 to 8 specific, concrete responsibilities. Start EVERY bullet with a DIFFERENT natural action verb appropriate to the seniority.\n"
        "6. qualifications: 3 to 5 MUST-HAVE required qualifications matching the stated experience and education mode ONLY.\n"
        "7. preferredQualifications: 0 to 4 NICE-TO-HAVE bonus qualifications that never disqualify strong applicants.\n"
        "8. requiredSkills: 5 to 10 concise MUST-HAVE skill names (CV screening gate — never put bonus skills here).\n"
        "9. preferredSkills: 0 to 8 concise NICE-TO-HAVE bonus skill names (distinct from requiredSkills).\n"
        "10. softSkills: 3 to 6 concise interpersonal/behavioral strengths relevant to the role.\n"
        "11. workingEnvironment: Short factual note on work arrangement, schedule, shift, probation, and remote setup using ONLY supplied facts (else '').\n"
        "12. careerGrowth: Concise factual note on growth/learning opportunities ONLY if context was supplied (else '').\n"
        "13. additionalInfo: Any extra verified policy/logistics note provided (else '').\n"
        "14. applicationInstructions: Clear 1-2 sentence instruction explaining how to apply via the HireMe CV drop link and mentioning deadline ONLY if provided.\n"
        "15. semanticAliases: 8 to 16 strings formatted as 'canonical term => synonym1 | synonym2 | synonym3'.\n"
        "16. facebookPost: Clean, scannable Facebook hiring post (no excessive emojis, salary ONLY if disclosed, deadline ONLY if provided, exact '{{APPLY_LINK}}', max 5 hashtags).\n"
        "17. linkedinPost: Polished, professional LinkedIn hiring post (structured bullets, business-like tone, no hype/emoji spam, exact '{{APPLY_LINK}}', 3-5 industry hashtags)."
    )

    return {
        "agent": "job_post_agent",
        "prompt": prompt,
        "normalizedSkills": key_skills,
        "targetSection": target_section,
    }


def _varied_seniority_verbs(seniority_key: str) -> list[str]:
    return {
        "intern": ["Assist with", "Support", "Prepare", "Learn to maintain", "Document"],
        "entry": ["Support", "Prepare", "Execute", "Track", "Coordinate"],
        "junior": ["Deliver", "Build", "Maintain", "Collaborate on", "Document"],
        "mid": ["Manage", "Execute", "Optimize", "Coordinate", "Improve"],
        "senior": ["Lead", "Architect", "Drive", "Mentor peers on", "Standardize"],
        "lead": ["Architect", "Guide", "Unblock", "Establish standards for", "Scale"],
        "manager": ["Oversee", "Plan", "Coach teams on", "Align", "Report on"],
        "director": ["Direct", "Define strategy for", "Scale", "Govern", "Align leadership on"],
    }.get(seniority_key, ["Manage", "Deliver", "Coordinate", "Improve", "Track"])


def build_fallback_job_post(payload: dict[str, Any]) -> dict[str, Any]:
    company_name = str(payload.get("companyName", "Our Company")).strip()[:100] or "Our Company"
    company_overview_in = str(payload.get("companyOverview", "")).strip()[:1200]
    role_title = str(payload.get("roleTitle", "Specialist")).strip()[:120] or "Specialist"
    department = str(payload.get("department", "")).strip()[:80] or "General"
    location = str(payload.get("location", "")).strip()[:100] or "Unspecified"
    work_arrangement = _format_work_arrangement(payload.get("workArrangement"))
    employment_type = str(payload.get("employmentType", "Full-time")).strip()[:40] or "Full-time"
    seniority_key = str(payload.get("seniorityLevel", "")).strip().lower()
    experience_display = _build_experience_display(payload)
    salary_disclosed, salary_display = _build_fact_salary(payload)
    deadline = str(payload.get("applicationDeadline", "")).strip()[:20]
    work_schedule = str(payload.get("workSchedule", "")).strip()[:140]
    reporting_to = str(payload.get("reportingTo", "")).strip()[:100]
    edu_required = str(payload.get("educationRequired", "")).strip()[:240]
    edu_preferred = str(payload.get("educationPreferred", "")).strip()[:240]
    notes = str(payload.get("notes", "")).strip()[:500]
    language = str(payload.get("language", "en")).strip().lower()

    skills = _normalize_skills_input(payload.get("keySkills", []))
    pref_skills = _normalize_skills_input(payload.get("preferredSkills", []))
    soft_skills = _normalize_str_list(payload.get("softSkills", []), limit=10, max_len=48)
    domain = _infer_domain_from_role(role_title, department, skills)

    domain_defaults: dict[str, dict[str, Any]] = {
        "sales": {
            "skills": ["B2B Sales", "Lead Generation", "Pipeline Management", "Client Negotiation", "CRM"],
            "soft": ["Persuasive Communication", "Relationship Building", "Goal Orientation", "Active Listening"],
            "resps": [
                f"Prospect outreach, discovery calls, and structured deal progression for {company_name}.",
                "Maintain an accurate sales pipeline, follow-up cadence, and conversion forecast in CRM.",
                "Translate client requirements into tailored commercial proposals with internal stakeholders.",
                "Track monthly revenue targets, renewals, and objection trends across key accounts.",
                "Share market and competitor feedback regularly with leadership to refine positioning.",
            ],
        },
        "marketing": {
            "skills": ["Campaign Management", "Content Strategy", "Meta & Google Ads", "SEO", "Analytics"],
            "soft": ["Creative Problem-Solving", "Clear Writing", "Data-Driven Thinking", "Collaboration"],
            "resps": [
                f"Multi-channel growth, brand, and lead-generation campaigns for {company_name}.",
                "Develop campaign messaging, landing copy, and monthly content calendars aligned with goals.",
                "Monitor acquisition metrics, conversion funnels, and budget efficiency weekly.",
                "Coordinate with sales and design teammates to ship timely launches and creative tests.",
                "Report actionable campaign learnings and prioritize experiments for audience growth.",
            ],
        },
        "hr": {
            "skills": ["Talent Acquisition", "Candidate Screening", "Onboarding", "Employee Relations", "HR Policies"],
            "soft": ["Empathy", "Confidentiality", "Structured Communication", "Conflict Resolution"],
            "resps": [
                f"End-to-end hiring coordination from role briefing and screening to interview scheduling at {company_name}.",
                "Smooth employee onboarding, personnel documentation, and policy compliance workflows.",
                "Partner with department leads to align hiring scorecards and fair evaluation standards.",
                "Maintain accurate HR records and respond promptly to team inquiries.",
                "Support retention, feedback cycles, and practical workplace engagement programs.",
            ],
        },
        "finance": {
            "skills": ["Financial Reporting", "Accounting", "Reconciliation", "Budgeting", "Excel / Spreadsheets"],
            "soft": ["Attention to Detail", "Analytical Rigor", "Integrity", "Time Management"],
            "resps": [
                f"Accurate monthly financial statements, reconciliations, and variance analyses for {company_name}.",
                "Accounts payable/receivable, invoicing workflows, and expense documentation.",
                "Annual budgeting, cash-flow tracking, and internal/statutory audit readiness.",
                "Compliance with applicable tax, VAT, and financial control procedures.",
                "Structured reporting to leadership highlighting cost trends and working-capital status.",
            ],
        },
        "operations": {
            "skills": ["Operations Management", "Process Optimization", "Vendor Coordination", "Project Tracking", "Reporting"],
            "soft": ["Ownership", "Cross-Team Coordination", "Prioritization", "Calm Problem-Solving"],
            "resps": [
                f"Daily operational workflows and cross-functional deliverables at {company_name}.",
                "Process bottlenecks, SOP documentation, and turnaround-time improvements.",
                "Milestone tracking, vendor commitments, and resource coordination against schedule.",
                "Operational reporting and concise status updates for leadership decisions.",
                "Proactive blocker resolution while preserving quality and service standards.",
            ],
        },
        "design": {
            "skills": ["UI/UX Design", "Figma", "Wireframing & Prototyping", "Design Systems", "Visual Hierarchy"],
            "soft": ["User Empathy", "Visual Critique", "Collaboration", "Adaptability"],
            "resps": [
                f"Clear, accessible user interfaces and cohesive visual assets for {company_name}.",
                "User flows, wireframes, and interactive prototypes grounded in product goals.",
                "Consistent typography, spacing, and reusable component standards.",
                "Design reviews with stakeholders to address feedback and polish shipped work.",
                "Usability checks and iterative refinements based on real user behavior.",
            ],
        },
        "support": {
            "skills": ["Customer Support", "Issue Resolution", "Written Communication", "CRM / Ticketing", "SLA Management"],
            "soft": ["Patience", "Empathy", "Clear Explanation", "Composure"],
            "resps": [
                f"Timely, accurate, and empathetic support for {company_name} customers across active channels.",
                "Root-cause troubleshooting and clean escalation of complex cases with complete context.",
                "Accurate ticket documentation and updates to internal help guides.",
                "Trend tracking of recurring customer questions shared with product and operations leads.",
                "Consistent adherence to response-time and customer-satisfaction standards.",
            ],
        },
        "tech": {
            "skills": ["System Design", "Problem Solving", "Testing & QA", "Documentation", "Git / Version Control"],
            "soft": ["Analytical Thinking", "Clear Technical Writing", "Collaboration", "Accountability"],
            "resps": [
                f"Reliable technical deliverables and production features for the {role_title} scope at {company_name}.",
                f"Hands-on execution across {', '.join(skills[:3]) if skills else role_title} with measurable quality gains.",
                "Collaborative task scoping, code/design reviews, and predictable milestone delivery.",
                "Automated testing, troubleshooting, and concise operational documentation.",
                "Continuous improvements to maintainability, performance, and system reliability.",
            ],
        },
    }

    chosen = domain_defaults.get(domain, domain_defaults["tech"])
    effective_skills = skills if skills else chosen["skills"]
    effective_soft = soft_skills if soft_skills else chosen["soft"]
    verbs = _varied_seniority_verbs(seniority_key)
    resps: list[str] = []
    for idx, line in enumerate(chosen["resps"]):
        verb = verbs[idx % len(verbs)]
        # Strip leading verb phrase overlap gracefully so bullets read naturally and never repeat starters
        lowered_body = line[0].lower() + line[1:] if line else ""
        for existing_verb in ("maintain ", "translate ", "track ", "share ", "develop ", "monitor ", "coordinate ", "report ", "support ", "partner ", "compliance ", "collaborative ", "automated ", "continuous ", "proactive ", "design ", "usability ", "root-cause ", "accurate ", "consistent ", "process ", "milestone ", "operational "):
            if lowered_body.startswith(existing_verb) and existing_verb.strip() in {"maintain", "track", "develop", "monitor", "coordinate", "report", "support", "share", "translate", "partner"}:
                resps.append(line)
                break
        else:
            resps.append(f"{verb} {lowered_body}")
    if notes:
        resps[0] = f"{resps[0]} Focus: {notes[:140]}"

    # Company overview: strictly factual, never invent mission/history
    if company_overview_in:
        company_overview = company_overview_in
    else:
        fact_bits: list[str] = []
        industry = str(payload.get("companyIndustry", "")).strip()[:80]
        size = str(payload.get("companySize", "")).strip()[:40]
        country = str(payload.get("companyCountry", "")).strip()[:60]
        if industry:
            fact_bits.append(f"operating in {industry}")
        if size:
            fact_bits.append(f"with a team of {size} employees")
        if country:
            fact_bits.append(f"based in {country}")
        company_overview = (
            f"{company_name} is an organization {', '.join(fact_bits)}." if fact_bits else ""
        )

    loc_clause = f"{location} ({work_arrangement})" if work_arrangement else location
    working_days = str(payload.get("workingDays", "")).strip()[:100]
    working_hours = str(payload.get("workingHours", "")).strip()[:100]
    shift_info = str(payload.get("shiftInfo", "")).strip()[:100]
    probation = str(payload.get("probationPeriod", "")).strip()[:80]
    remote_cond = str(payload.get("remoteConditions", "")).strip()[:300]
    work_env_parts: list[str] = []
    if work_arrangement:
        work_env_parts.append(f"Work arrangement: {work_arrangement} ({location}).")
    elif location and location != "Unspecified":
        work_env_parts.append(f"Location: {location}.")
    if work_schedule:
        work_env_parts.append(f"Schedule: {work_schedule}.")
    elif working_days or working_hours:
        work_env_parts.append(f"Schedule: {' · '.join(x for x in [working_days, working_hours] if x)}.")
    if shift_info:
        work_env_parts.append(f"Shift: {shift_info}.")
    if probation:
        work_env_parts.append(f"Probation: {probation}.")
    if remote_cond:
        work_env_parts.append(remote_cond)
    if reporting_to:
        work_env_parts.append(f"Reports to: {reporting_to}.")
    working_env = " ".join(work_env_parts)[:600]

    tag_role = re.sub(r"[^a-zA-Z0-9]+", "", role_title) or "Hiring"
    tag_dept = re.sub(r"[^a-zA-Z0-9]+", "", department) or "Careers"

    req_quals: list[str] = [
        f"Relevant experience aligned with {role_title} ({experience_display}).",
        f"Practical working proficiency in {', '.join(effective_skills[:3])}.",
    ]
    if edu_required:
        req_quals.append(f"Mandatory education: {edu_required}.")
    pref_quals: list[str] = []
    if edu_preferred:
        pref_quals.append(f"Preferred educational background: {edu_preferred}.")
    if pref_skills:
        pref_quals.append(f"Familiarity with {', '.join(pref_skills[:3])} is a plus (not mandatory).")

    if language == "bn":
        summary = (
            f"{company_name}-এ {department} টিমের জন্য একজন দক্ষ {role_title} ({experience_display}) নিয়োগ দেওয়া হচ্ছে। "
            f"{loc_clause} ভিত্তিক এই {employment_type} ভূমিকায় আপনি {', '.join(effective_skills[:4])} ব্যবহার করে গুরুত্বপূর্ণ ফলাফল অর্জনে কাজ করবেন।"
        )
        about_the_role = (
            f"এই ভূমিকায় আপনি {department} বিভাগের মূল লক্ষ্য বাস্তবায়নে সরাসরি অবদান রাখবেন এবং টিমের সাথে সমন্বয় করে কাজের মান নিশ্চিত করবেন।"
            + (f" বিশেষ প্রেক্ষাপট: {notes[:180]}" if notes else "")
        )
        req_quals_bn = [
            f"{role_title} বা সংশ্লিষ্ট {department} কাজে অভিজ্ঞতা ({experience_display})।",
            f"{', '.join(effective_skills[:3])}-এ বাস্তব দক্ষতা।",
        ]
        if edu_required:
            req_quals_bn.append(f"প্রয়োজনীয় শিক্ষাগত যোগ্যতা: {edu_required}।")
        req_quals = req_quals_bn
        pref_quals_bn: list[str] = []
        if edu_preferred:
            pref_quals_bn.append(f"পছন্দনীয় শিক্ষাগত পটভূমি: {edu_preferred}।")
        if pref_skills:
            pref_quals_bn.append(f"{', '.join(pref_skills[:3])} জানা থাকলে অতিরিক্ত সুবিধা (বাধ্যতামূলক নয়)।")
        pref_quals = pref_quals_bn
        app_instructions = (
            "নিচের আবেদন ফর্মে আপনার আপডেট করা সিভি আপলোড করুন (কোনো অ্যাকাউন্ট প্রয়োজন নেই)।"
            + (f" আবেদনের শেষ তারিখ: {deadline}।" if deadline else "")
        )
        fb_lines = [
            f"নিয়োগ বিজ্ঞপ্তি: {role_title} — {company_name}",
            "",
            f"বিভাগ: {department} | ধরন: {employment_type}",
            f"অবস্থান: {loc_clause}",
            f"অভিজ্ঞতা: {experience_display}",
        ]
        if salary_disclosed:
            fb_lines.append(f"বেতন: {salary_display}")
        if deadline:
            fb_lines.append(f"আবেদনের শেষ তারিখ: {deadline}")
        fb_lines.extend([
            f"মূল দক্ষতা: {', '.join(effective_skills[:5])}",
            "",
            "সরাসরি সিভি জমা দিন (কোনো সাইন-আপ প্রয়োজন নেই):",
            "{{APPLY_LINK}}",
            "",
            f"#Hiring #JobOpening #{tag_role} #{tag_dept} #HireMe",
        ])
        fb_post = "\n".join(fb_lines)
    else:
        summary = (
            f"{company_name} is hiring a {role_title} ({experience_display}) to join the {department} team "
            f"({employment_type}, {loc_clause}). In this role, you will apply {', '.join(effective_skills[:4])} "
            "to deliver consistent, measurable outcomes alongside teammates."
        )
        about_the_role = (
            f"Joining our {department} function, you will take clear ownership of core day-to-day deliverables, "
            "collaborate closely with internal stakeholders, and build dependable workflows over your first 90 days."
            + (f" Role context: {notes[:180]}" if notes else "")
        )
        app_instructions = (
            "Upload your latest resume (PDF, DOCX, or TXT) using the application form on this page — no account required. "
            "You will receive a private status link right after submitting."
            + (f" Application deadline: {deadline}." if deadline else "")
        )
        fb_lines = [
            f"We're Hiring: {role_title} at {company_name}",
            "",
            f"Department: {department} · Type: {employment_type}",
            f"Location: {loc_clause}",
            f"Experience: {experience_display}",
        ]
        if salary_disclosed:
            fb_lines.append(f"Compensation: {salary_display}")
        if deadline:
            fb_lines.append(f"Deadline: {deadline}")
        fb_lines.extend([
            f"Core Skills: {', '.join(effective_skills[:5])}",
            "",
            "Apply directly with your CV (no account required):",
            "{{APPLY_LINK}}",
            "",
            f"#Hiring #{tag_role} #{tag_dept} #Careers #HireMe",
        ])
        fb_post = "\n".join(fb_lines)

    if language == "bn":
        li_lines = [
            f"{company_name}-এ নতুন সুযোগ: {role_title}",
            "",
            summary,
            "",
            f"বিভাগ: {department}",
            f"অবস্থান: {loc_clause} ({employment_type})",
            f"অভিজ্ঞতা: {experience_display}",
        ]
        if salary_disclosed:
            li_lines.append(f"বেতন: {salary_display}")
        if deadline:
            li_lines.append(f"আবেদনের শেষ তারিখ: {deadline}")
        li_lines.extend([
            "",
            f"প্রয়োজনীয় দক্ষতা: {', '.join(effective_skills[:6])}",
            "",
            "আবেদন লিংক: {{APPLY_LINK}}",
            "",
            f"#Hiring #{tag_role} #{tag_dept} #Careers",
        ])
        li_post = "\n".join(li_lines)
    else:
        li_lines = [
            f"Hiring: {role_title} at {company_name}",
            "",
            summary,
            "",
            f"- Department: {department}",
            f"- Location: {loc_clause} · {employment_type}",
            f"- Experience: {experience_display}",
        ]
        if salary_disclosed:
            li_lines.append(f"- Compensation: {salary_display}")
        if deadline:
            li_lines.append(f"- Application Deadline: {deadline}")
        li_lines.extend([
            f"- Core Skills: {', '.join(effective_skills[:6])}",
            "",
            "Submit your resume directly (no account needed):",
            "{{APPLY_LINK}}",
            "",
            f"#Hiring #{tag_role} #{tag_dept} #Careers",
        ])
        li_post = "\n".join(li_lines)

    about_team = str(payload.get("aboutTheTeam", "")).strip()[:800]
    career_growth = str(payload.get("careerGrowth", "")).strip()[:800]
    additional_info = str(payload.get("additionalInfo", "")).strip()[:800]

    return {
        "companyOverview": company_overview,
        "summary": summary,
        "aboutTheRole": about_the_role,
        "aboutTheTeam": about_team,
        "responsibilities": resps,
        "qualifications": req_quals,
        "preferredQualifications": pref_quals,
        "requiredSkills": effective_skills[:10],
        "preferredSkills": pref_skills[:8],
        "softSkills": effective_soft[:6],
        "workingEnvironment": working_env,
        "careerGrowth": career_growth,
        "additionalInfo": additional_info,
        "applicationInstructions": app_instructions,
        "facebookPost": fb_post,
        "linkedinPost": li_post,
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
        ("operations management", ["process improvement", "vendor coordination", "sop", "project tracking", "supply chain"]),
        ("customer support", ["client success", "ticket resolution", "sla", "helpdesk", "customer service"]),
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


def _clean_lines(raw: Any, limit: int, max_len: int) -> list[str]:
    if not isinstance(raw, list):
        return []
    seen: set[str] = set()
    out: list[str] = []
    for item in raw:
        text = re.sub(r"\s+", " ", str(item)).strip()[:max_len]
        if text and text.lower() not in seen:
            seen.add(text.lower())
            out.append(text)
        if len(out) >= limit:
            break
    return out


def finalize_job_post(payload: dict[str, Any]) -> dict[str, Any]:
    generated = payload.get("generated", {}) or {}
    existing = payload.get("existingDraft") if isinstance(payload.get("existingDraft"), dict) else None
    target_section = str(payload.get("targetSection", "all")).strip()
    if target_section not in _VALID_SECTIONS:
        target_section = "all"
    apply_url = str(payload.get("applyUrl", "")).strip()

    def pick_str(key: str, max_len: int, force_from_gen: bool = False) -> str:
        val = str(generated.get(key, "") or "").strip()
        if target_section != "all" and existing and not force_from_gen:
            return str(existing.get(key, "") or "").strip()[:max_len]
        return val[:max_len]

    def pick_list(key: str, limit: int, max_len: int, force_from_gen: bool = False) -> list[str]:
        if target_section != "all" and existing and not force_from_gen:
            return _clean_lines(existing.get(key, []), limit, max_len)
        return _clean_lines(generated.get(key, []), limit, max_len)

    company_overview = pick_str("companyOverview", 1200, target_section == "companyOverview")
    summary = pick_str("summary", 1500, target_section == "summary")
    about_the_role = pick_str("aboutTheRole", 1200, target_section == "aboutTheRole")
    about_the_team = pick_str("aboutTheTeam", 800, target_section == "aboutTheTeam")
    responsibilities = pick_list("responsibilities", 12, 240, target_section == "responsibilities")
    qualifications = pick_list("qualifications", 10, 240, target_section == "requiredQualifications")
    preferred_qualifications = pick_list("preferredQualifications", 10, 240, target_section == "preferredQualifications")
    required_skills = pick_list("requiredSkills", 15, 48, target_section == "skills")
    preferred_skills = pick_list("preferredSkills", 15, 48, target_section == "skills")
    soft_skills = pick_list("softSkills", 10, 48, target_section == "skills")
    working_env = pick_str("workingEnvironment", 600, target_section in {"workingEnvironment", "compensationBenefits", "benefitsPresentation"})
    career_growth = pick_str("careerGrowth", 800, target_section == "careerGrowth")
    additional_info = pick_str("additionalInfo", 800, target_section == "additionalInfo")
    app_instructions = pick_str("applicationInstructions", 600, target_section == "applicationInstructions")

    # Guarantee preferred skills never duplicate required skills (protects CV screening gate)
    req_lower = {s.lower() for s in required_skills}
    preferred_skills = [s for s in preferred_skills if s.lower() not in req_lower]

    def inject_apply_link(text: str) -> str:
        clean = text.strip()
        if apply_url:
            if "{{APPLY_LINK}}" in clean:
                clean = clean.replace("{{APPLY_LINK}}", apply_url)
            elif clean and apply_url not in clean:
                clean = f"{clean}\n\nApply now: {apply_url}"
        return clean[:3000]

    raw_fb = inject_apply_link(
        str(generated.get("facebookPost", "") or "")
        if (target_section in {"all", "facebookPost"} or not existing)
        else str(existing.get("facebookPost", "") or "")
    )
    raw_li = inject_apply_link(
        str(generated.get("linkedinPost", "") or "")
        if (target_section in {"all", "linkedinPost"} or not existing)
        else str(existing.get("linkedinPost", "") or "")
    )

    clean_aliases = _clean_lines(generated.get("semanticAliases", []), 25, 180)
    if not clean_aliases and existing:
        clean_aliases = _clean_lines(existing.get("semanticAliases", []), 25, 180)
    if not clean_aliases:
        clean_aliases = _fallback_semantic_aliases(
            required_skills[:12],
            responsibilities,
            str(payload.get("roleTitle", "") or ""),
        )

    return {
        "agent": "job_post_agent",
        "targetSection": target_section,
        "companyOverview": company_overview,
        "summary": summary,
        "aboutTheRole": about_the_role,
        "aboutTheTeam": about_the_team,
        "responsibilities": responsibilities,
        "qualifications": qualifications,
        "preferredQualifications": preferred_qualifications,
        "requiredSkills": required_skills,
        "preferredSkills": preferred_skills,
        "softSkills": soft_skills,
        "workingEnvironment": working_env,
        "careerGrowth": career_growth,
        "additionalInfo": additional_info,
        "applicationInstructions": app_instructions,
        "semanticAliases": clean_aliases,
        "facebookPost": raw_fb,
        "linkedinPost": raw_li,
    }


# ---------------------------------------------------------------------------
# Deterministic Pre-Publish AI Content Quality Review
# ---------------------------------------------------------------------------

_VAGUE_RESP_PATTERNS = [
    r"\bother duties as assigned\b",
    r"\bvarious tasks\b",
    r"\bad[- ]?hoc tasks\b",
    r"\bdo whatever it takes\b",
    r"\bown key deliverables\b",
    r"\band more\.?$",
    r"\betc\.?$",
]

_BIASED_OR_BUZZWORD_PATTERNS = [
    (r"\brockstar\b|\bninja\b|\bguru\b|\bwizard\b|\bsuperhero\b", "Buzzword phrasing", "Replace hype terms with concrete role outcomes and skills."),
    (r"\byoung\s+(?:and\s+)?energetic\b|\bfresh\s+blood\b|\bdigital\s+native\b", "Age-coded language", "Describe the actual energy, pace, or tool proficiency needed instead of age-related phrasing."),
    (r"\b(?:only\s+)?(?:male|female|men|women)\s+(?:candidates?|preferred|only|required)\b", "Gender-restrictive phrasing", "Remove gender restrictions unless legally required by the specific role jurisdiction."),
    (r"\b(?:unmarried|single|married)\s+(?:only|preferred|candidates?)\b", "Marital-status bias", "Remove marital status requirements to keep hiring merit-based."),
    (r"\bage\s*(?:limit|between|under|below|max|maximum)?\s*[:=-]?\s*\d{2}\b", "Age restriction", "Focus on required experience and competencies instead of candidate age."),
    (r"\bnative\s+(?:english|speaker)\b", "Potentially restrictive language phrasing", "Prefer 'fluent written and spoken English' unless native-level nuance is strictly required."),
    (r"\bwork\s+under\s+(?:extreme\s+)?pressure\b|\bfast[- ]paced\s+ninja\b", "Vague pressure framing", "Clarify real deadlines or peak periods instead of generic stress phrasing."),
]

_SALARY_NUMBER_RE = re.compile(
    r"(?:bdt|tk|taka|usd|eur|gbp|\$|€|£|৳)\s*\d[\d,.]*|\d[\d,]{3,}\s*(?:bdt|tk|taka|usd|k\b|per\s+month|/month|/yr|/year)",
    re.IGNORECASE,
)


def _extract_min_exp_from_text(text: str) -> float | None:
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:\+|-\s*\d+(?:\.\d+)?)?\s*years?", text.lower())
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            return None
    return None


def review_job_post(payload: dict[str, Any]) -> dict[str, Any]:
    title = str(payload.get("roleTitle", "")).strip()
    location = str(payload.get("location", "")).strip()
    work_arrangement = str(payload.get("workArrangement", "")).strip().lower()
    seniority = str(payload.get("seniorityLevel", "")).strip().lower()
    experience_level = str(payload.get("experienceLevel", "")).strip()
    min_exp_raw = payload.get("experienceYearsMin")
    max_exp_raw = payload.get("experienceYearsMax")
    min_exp = float(min_exp_raw) if isinstance(min_exp_raw, (int, float)) else _extract_min_exp_from_text(experience_level)
    max_exp = float(max_exp_raw) if isinstance(max_exp_raw, (int, float)) else None

    salary_disclosed = bool(payload.get("salaryDisclosed", False))
    salary_range = str(payload.get("salaryRange", "")).strip()
    benefits = _normalize_str_list(payload.get("benefits", []), limit=15, max_len=80)
    deadline = str(payload.get("applicationDeadline", "")).strip()
    edu_required = str(payload.get("educationRequired", "")).strip()
    company_overview = str(payload.get("companyOverview", "")).strip()
    summary = str(payload.get("summary", "")).strip()
    about_the_role = str(payload.get("aboutTheRole", "")).strip()
    responsibilities = _clean_lines(payload.get("responsibilities", []), 20, 300)
    qualifications = _clean_lines(payload.get("qualifications", []), 20, 300)
    preferred_quals = _clean_lines(payload.get("preferredQualifications", []), 20, 300)
    required_skills = _clean_lines(payload.get("requiredSkills", []), 25, 60)
    preferred_skills = _clean_lines(payload.get("preferredSkills", []), 25, 60)
    working_env = str(payload.get("workingEnvironment", "")).strip()
    app_instructions = str(payload.get("applicationInstructions", "")).strip()
    fb_post = str(payload.get("facebookPost", "")).strip()

    issues: list[dict[str, str]] = []
    strengths: list[str] = []
    score = 100

    def add_issue(severity: str, category: str, title_msg: str, detail: str, suggestion: str, field: str, issue_status: str = "") -> None:
        nonlocal score
        penalty = {"error": 14, "warning": 6, "tip": 2}.get(severity, 4)
        score = max(0, score - penalty)
        resolved_status = issue_status or (
            "Missing Information"
            if category == "completeness"
            else ("Potential Issue" if severity == "error" else "Needs Review")
        )
        issues.append({
            "id": f"{category}_{len(issues) + 1}",
            "severity": severity,
            "status": resolved_status,
            "category": category,
            "title": title_msg,
            "detail": detail,
            "suggestion": suggestion,
            "field": field,
        })

    # 1. Missing essential information
    if len(title) < 3:
        add_issue("error", "completeness", "Role title is too short", "Candidates search by standard, descriptive titles.", "Use a clear title like 'Senior Backend Engineer' or 'Accounts Executive'.", "title")
    if len(summary) < 60:
        add_issue("warning", "completeness", "Role summary is brief", f"Summary is {len(summary)} characters.", "Write 2-3 concrete sentences explaining why this role exists and its core impact.", "summary")
    else:
        strengths.append("Clear, concise role summary is ready for mobile readers.")

    if len(responsibilities) < 3:
        add_issue("error", "completeness", "Too few responsibilities", f"Only {len(responsibilities)} responsibility bullet(s) listed.", "Add 5-7 specific, outcome-focused responsibilities.", "responsibilities")
    elif 5 <= len(responsibilities) <= 9:
        strengths.append(f"{len(responsibilities)} well-scoped responsibilities listed.")

    if not required_skills:
        add_issue("error", "completeness", "Missing required skills", "HireMe's AI CV ranker uses Required Skills as the primary screening gate.", "Add 5-8 essential skills candidates must have.", "requiredSkills")
    elif len(required_skills) > 10:
        add_issue("warning", "requirements", "Many mandatory skills listed", f"{len(required_skills)} skills are marked as required, which can filter out strong applicants.", "Move nice-to-have tools to Preferred Skills so CV screening stays fair.", "requiredSkills")
    else:
        strengths.append(f"Focused set of {len(required_skills)} required skills protects screening quality.")

    if not company_overview:
        add_issue("tip", "completeness", "Company overview is empty", "Candidates evaluate employer credibility before applying.", "Add 2-3 factual sentences about your industry, team, or product.", "companyOverview")

    if not work_arrangement:
        add_issue("tip", "completeness", "Work arrangement not selected", "Specifying On-site, Hybrid, or Remote boosts candidate trust and conversion.", "Select On-site, Hybrid, or Remote in Role Basics.", "workArrangement")

    if not app_instructions:
        add_issue("tip", "completeness", "Application instructions missing", "Clear next steps reduce drop-off.", "Mention CV upload format and whether a deadline applies.", "applicationInstructions")

    # 2. Vague responsibilities
    raw_resps = payload.get("responsibilities", []) or []
    vague_hits = []
    short_hits = []
    for r in raw_resps:
        text = str(r).strip()
        if not text:
            continue
        if len(text) < 28:
            short_hits.append(text)
        for pat in _VAGUE_RESP_PATTERNS:
            if re.search(pat, text, re.IGNORECASE):
                vague_hits.append(text)
                break
    if vague_hits:
        add_issue("warning", "clarity", "Vague responsibility wording detected", f"Generic phrasing found in: \"{vague_hits[0][:90]}\".", "Replace generic filler with concrete deliverables, systems, or team outcomes.", "responsibilities")
    if len(short_hits) >= 2:
        add_issue("warning", "clarity", "Responsibilities lack detail", f"{len(short_hits)} bullets are under 28 characters.", "Expand each bullet to explain what the person owns and the expected outcome.", "responsibilities")

    opener_counts: dict[str, int] = {}
    for r in raw_resps:
        words = re.findall(r"[a-zA-Z]+", str(r).lower())
        if len(words) >= 2:
            opener = f"{words[0]} {words[1]}"
            opener_counts[opener] = opener_counts.get(opener, 0) + 1
    repeated_openers = [(op, cnt) for op, cnt in opener_counts.items() if cnt >= 3]
    if repeated_openers:
        op, cnt = repeated_openers[0]
        add_issue("warning", "clarity", "Repetitive responsibility starters", f"{cnt} bullets start with \"{op}...\".", "Vary action verbs across bullets so responsibilities read naturally.", "responsibilities", "Needs Review")

    # 3. Seniority vs experience conflict
    if min_exp is not None and max_exp is not None and min_exp > max_exp:
        add_issue("error", "consistency", "Experience range is inverted", f"Minimum ({min_exp:g} yrs) exceeds maximum ({max_exp:g} yrs).", "Swap or adjust min/max experience years.", "experience")
    if seniority in {"intern", "entry"} and min_exp is not None and min_exp >= 2:
        add_issue("error", "consistency", "Seniority conflicts with experience", f"Marked as {_SENIORITY_LABELS.get(seniority, seniority)} but requires {min_exp:g}+ years.", "Lower experience requirement or change seniority level to Junior/Mid-Level.", "experience")
    elif seniority == "junior" and min_exp is not None and min_exp >= 4:
        add_issue("error", "consistency", "Junior role asks for senior experience", f"Marked Junior but requires {min_exp:g}+ years.", "Adjust seniority to Mid-Level/Senior or reduce required years to 1-2.", "experience")
    elif seniority in {"senior", "lead", "manager", "director"} and min_exp is not None and min_exp <= 1:
        add_issue("warning", "consistency", "Senior title with very low experience", f"Marked {_SENIORITY_LABELS.get(seniority, seniority)} with only {min_exp:g} year(s) required.", "Confirm whether this title matches the expected years of experience.", "experience")
    elif seniority and min_exp is not None:
        strengths.append("Seniority level aligns well with stated experience expectations.")

    # 4. Overly restrictive education requirements
    if edu_required and seniority in {"intern", "entry", "junior", "mid"}:
        if re.search(r"\b(?:ph\.?d|doctorate|master'?s|m\.?sc|mba)\b", edu_required, re.IGNORECASE):
            add_issue("warning", "requirements", "Potentially overly restrictive degree", f"Mandatory '{edu_required[:60]}' may narrow qualified applicants for a {seniority or 'non-executive'} role.", "Consider moving advanced degrees to Preferred Education unless legally mandated.", "educationRequired")

    # 5. Duplicates & required-vs-preferred overlap
    req_set = {s.lower() for s in required_skills}
    pref_overlap = [s for s in preferred_skills if s.lower() in req_set]
    if pref_overlap:
        add_issue("warning", "duplicates", "Skills duplicated across Required & Preferred", f"Repeated: {', '.join(pref_overlap[:4])}.", "Keep each skill in either Required (must-have) or Preferred (bonus), not both.", "preferredSkills")

    seen_r: set[str] = set()
    dup_resps = []
    for r in raw_resps:
        key = re.sub(r"\W+", " ", str(r).lower()).strip()
        if key and key in seen_r:
            dup_resps.append(str(r).strip())
        if key:
            seen_r.add(key)
    if dup_resps:
        add_issue("warning", "duplicates", "Duplicate responsibility lines", f"Repeated line found: \"{dup_resps[0][:70]}\".", "Remove duplicate bullets so the posting stays crisp.", "responsibilities")

    # 6. Compensation & benefits transparency
    if not salary_disclosed or not salary_range or salary_range.lower() in {"not disclosed", "undisclosed"}:
        add_issue("warning", "transparency", "Compensation is not disclosed", "Postings without salary ranges typically see lower application rates.", "Disclose a realistic range if approved, or confirm 'Not disclosed' intentionally.", "salaryRange")
    else:
        strengths.append("Salary transparency is enabled for candidates.")
    if not benefits:
        add_issue("tip", "transparency", "Benefits and allowances are blank", "Candidates weigh leave policies, bonuses, insurance, and growth support.", "Add any verified benefits you actually offer (never add placeholders).", "benefits")

    # 7. Metadata consistency (deadline & remote wording)
    if deadline:
        try:
            d_obj = _dt.date.fromisoformat(deadline[:10])
            if d_obj < _dt.date.today():
                add_issue("error", "consistency", "Application deadline is in the past", f"Selected deadline ({deadline}) has already passed.", "Update the deadline to a future date or leave it blank.", "applicationDeadline")
        except ValueError:
            add_issue("warning", "consistency", "Deadline date format looks unusual", f"'{deadline}' is not in YYYY-MM-DD format.", "Use the date picker to select a valid deadline.", "applicationDeadline")

    if work_arrangement == "remote" and re.search(r"\b(?:daily\s+commute|on-?site\s+attendance|in[- ]office\s+5\s+days)\b", f"{about_the_role} {working_env}", re.IGNORECASE):
        add_issue("error", "consistency", "Remote role conflicts with on-site text", "Work arrangement is Remote, but text mentions daily office attendance.", "Align the work arrangement and working environment description.", "workingEnvironment")

    # 8. Potentially unsupported / hallucinated facts check
    combined_prose = "\n".join([company_overview, summary, about_the_role, working_env, app_instructions, fb_post])
    if (not salary_disclosed or not salary_range or salary_range.lower() == "not disclosed") and _SALARY_NUMBER_RE.search(combined_prose):
        add_issue("error", "accuracy", "Salary figure detected while salary is undisclosed", "Prose or social copy mentions a numeric compensation figure even though salary disclosure is off.", "Remove the unverified figure or enable salary disclosure with the approved range.", "facebookPost")

    if not edu_required and not payload.get("educationPreferred") and any(
        re.search(r"\b(?:must have|mandatory|required)\b.*\b(?:bachelor|master|phd|b\.?sc|m\.?sc|mba|degree)\b", q, re.IGNORECASE)
        for q in qualifications
    ):
        add_issue("warning", "accuracy", "Verify mandatory degree claim", "Generated qualifications require a specific degree, but no mandatory education was entered in the form.", "Confirm this degree is truly mandatory or soften/remove it.", "qualifications")

    if not deadline and re.search(r"\b(?:deadline|apply\s+before|closes?\s+on)\s*[:=-]?\s*(?:\d{1,2}[/-]\d{1,2}|\w+\s+\d{1,2},?\s*\d{4})", combined_prose, re.IGNORECASE):
        add_issue("error", "accuracy", "Unverified deadline mentioned in copy", "A specific deadline date appears in the text even though no deadline field is set.", "Remove the date or enter the real deadline in Role Basics.", "applicationDeadline")

    # 9. Discriminatory or buzzword language
    all_check_text = "\n".join([title, summary, about_the_role] + responsibilities + qualifications + preferred_quals + [fb_post])
    for pattern, label, fix_hint in _BIASED_OR_BUZZWORD_PATTERNS:
        m = re.search(pattern, all_check_text, re.IGNORECASE)
        if m:
            sev = "error" if label in {"Gender-restrictive phrasing", "Marital-status bias", "Age restriction"} else "warning"
            add_issue(sev, "inclusivity", label, f"Found \"{m.group(0)}\" in draft text.", fix_hint, "summary")

    # 10. Social copy check
    li_post = str(payload.get("linkedinPost", "")).strip()
    if not fb_post:
        add_issue("tip", "distribution", "Facebook post copy is empty", "Ready-to-share copy speeds up hiring promotion.", "Generate or write concise Facebook copy with your apply link.", "facebookPost", "Missing Information")
    if not li_post:
        add_issue("tip", "distribution", "LinkedIn post copy is empty", "Separate LinkedIn copy keeps outreach professional.", "Generate or write a structured LinkedIn post.", "linkedinPost", "Missing Information")

    if preferred_quals or preferred_skills:
        strengths.append("Required and preferred criteria are clearly separated for fairer screening.")

    error_count = sum(1 for i in issues if i["severity"] == "error")
    warn_count = sum(1 for i in issues if i["severity"] == "warning")
    missing_count = sum(1 for i in issues if i.get("status") == "Missing Information" and i["severity"] in {"error", "warning"})
    ready = error_count == 0 and score >= 70

    if error_count > 0:
        overall_status = "Potential Issue"
        review_summary = f"Found {error_count} critical issue(s) and {warn_count} suggestion(s) worth reviewing before publishing."
    elif missing_count > 0:
        overall_status = "Missing Information"
        review_summary = f"Missing {missing_count} helpful detail(s) and {warn_count} optional suggestion(s) to strengthen clarity."
    elif warn_count > 0:
        overall_status = "Needs Review"
        review_summary = f"Solid draft with {warn_count} optional improvement(s) to boost clarity and applicant quality."
    else:
        overall_status = "Complete"
        review_summary = "Ready to publish — structured, consistent, and free of common hiring issues."

    return {
        "agent": "job_post_agent",
        "score": int(score),
        "status": overall_status,
        "readyToPublish": ready,
        "summary": review_summary,
        "strengths": strengths[:5],
        "issues": issues,
    }
