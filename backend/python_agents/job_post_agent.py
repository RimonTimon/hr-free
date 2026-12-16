"""Job Post & Facebook Distribution Agent.

Prepares domain-calibrated prompt templates and formats AI-generated job posts
with Facebook-ready hooks, clean hashtags, and apply links.
"""

from __future__ import annotations

import re
from typing import Any


def _normalize_skills_input(raw_skills: Any) -> list[str]:
    if isinstance(raw_skills, str):
        items = [s.strip() for s in raw_skills.split(",") if s.strip()]
    elif isinstance(raw_skills, list):
        items = [str(s).strip() for s in raw_skills if str(s).strip()]
    else:
        items = []
    seen: set[str] = set()
    clean: list[str] = []
    for item in items:
        s = re.sub(r"\s+", " ", item).strip()[:48]
        if s and s.lower() not in seen:
            seen.add(s.lower())
            clean.append(s)
        if len(clean) >= 15:
            break
    return clean


def build_job_prompt(payload: dict[str, Any]) -> dict[str, Any]:
    company_name = str(payload.get("companyName", "Our Company")).strip()[:100] or "Our Company"
    role_title = str(payload.get("roleTitle", "")).strip()[:120]
    department = str(payload.get("department", "")).strip()[:80] or "General"
    location = str(payload.get("location", "")).strip()[:100] or "Flexible / Remote"
    employment_type = str(payload.get("employmentType", "Full-time")).strip()[:40] or "Full-time"
    experience_level = str(payload.get("experienceLevel", "Mid-Level (2-4 years)")).strip()[:60] or "Mid-Level"
    salary_range = str(payload.get("salaryRange", "")).strip()[:80] or "Competitive / Negotiable"
    tone = str(payload.get("tone", "professional")).strip().lower()
    key_skills = _normalize_skills_input(payload.get("keySkills", []))
    skills_str = ", ".join(key_skills) if key_skills else "(Infer 6-8 realistic skills strictly from the role title, department, and notes)"
    notes = str(payload.get("notes", "")).strip()[:1200]
    language = str(payload.get("language", "en")).strip().lower()
    refine_instruction = str(payload.get("refineInstruction", "")).strip()[:400]
    existing_draft = payload.get("existingDraft") if isinstance(payload.get("existingDraft"), dict) else None

    lang_instruction = (
        "Write all copy (summary, responsibilities, qualifications, and social post) in clear, natural, professional Bengali (বাংলা) "
        "while keeping standard industry/technical skill names in English."
        if language == "bn"
        else "Write all copy in crisp, modern, authentic professional English tailored to the exact industry and department."
    )

    tone_instruction = {
        "startup": "Use an energetic, transparent, growth-oriented startup voice focused on ownership and real impact.",
        "executive": "Use a polished, authoritative corporate/enterprise voice focused on leadership, governance, and measurable outcomes.",
    }.get(
        tone,
        "Use a clear, respectful, practical hiring voice—direct, concrete, and free of empty buzzwords (no 'rockstar', 'ninja', 'guru', or generic filler).",
    )

    refine_block = ""
    if existing_draft and refine_instruction:
        import json

        refine_block = (
            "\n\nREFINEMENT MODE — Improve the existing draft below according to the recruiter's instruction while keeping accurate facts:\n"
            f"Recruiter Instruction: {refine_instruction}\n"
            f"Current Draft JSON: {json.dumps(existing_draft, ensure_ascii=False)[:2500]}\n"
        )
    elif refine_instruction:
        refine_block = f"\nAdditional Copy Instruction: {refine_instruction}\n"

    prompt = (
        "You are HireMe's Senior Recruitment Copywriter Agent.\n"
        f"{lang_instruction}\n"
        f"{tone_instruction}\n"
        "Stay strictly relevant to the company's actual domain and department — never inject software engineering jargon into non-technical roles.\n\n"
        f"Company: {company_name}\n"
        f"Role Title: {role_title}\n"
        f"Department / Function: {department}\n"
        f"Location: {location}\n"
        f"Employment Type: {employment_type}\n"
        f"Experience Level: {experience_level}\n"
        f"Compensation: {salary_range}\n"
        f"Requested Core Skills: {skills_str}\n"
        f"Hiring Manager Context / Goals: {notes or f'Looking for a dependable {role_title} to own key {department} outcomes and collaborate effectively with the team.'}"
        f"{refine_block}\n\n"
        "Return strict JSON with:\n"
        "1. summary: 2-3 clear, concrete sentences explaining why this role matters at this company and what success looks like.\n"
        "2. responsibilities: 5 to 7 specific, action-oriented responsibilities grounded in the role title, department, and context.\n"
        "3. requiredSkills: 6 to 10 prioritized, concise skill names (avoid duplicates or full sentences).\n"
        "4. qualifications: 3 to 5 clear, fair qualifications matching the stated experience level.\n"
        "5. semanticAliases: 8 to 16 strings formatted strictly as 'canonical term => synonym1 | synonym2 | synonym3' "
        "mapping key skills and core responsibility intents to real CV phrasing and abbreviations (include Bengali equivalents if language is bn).\n"
        "6. facebookPost: A high-clarity, scannable social hiring post (structured with short hook, key role facts, 2-3 highlights, "
        "exact placeholder '{{APPLY_LINK}}' for the CV drop link, and 4-5 relevant hashtags)."
    )

    return {
        "agent": "job_post_agent",
        "prompt": prompt,
        "normalizedSkills": key_skills,
    }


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


def build_fallback_job_post(payload: dict[str, Any]) -> dict[str, Any]:
    company_name = str(payload.get("companyName", "Our Company")).strip()[:100] or "Our Company"
    role_title = str(payload.get("roleTitle", "Specialist")).strip()[:120] or "Specialist"
    department = str(payload.get("department", "")).strip()[:80] or "General"
    location = str(payload.get("location", "")).strip()[:100] or "Flexible / Remote"
    employment_type = str(payload.get("employmentType", "Full-time")).strip()[:40] or "Full-time"
    experience_level = str(payload.get("experienceLevel", "Mid-Level (2-4 years)")).strip()[:60] or "Mid-Level"
    salary_range = str(payload.get("salaryRange", "")).strip()[:80] or "Competitive / Negotiable"
    notes = str(payload.get("notes", "")).strip()[:500]
    language = str(payload.get("language", "en")).strip().lower()

    skills = _normalize_skills_input(payload.get("keySkills", []))
    domain = _infer_domain_from_role(role_title, department, skills)

    domain_defaults: dict[str, dict[str, Any]] = {
        "sales": {
            "skills": ["B2B Sales", "Lead Generation", "Pipeline Management", "Client Negotiation", "CRM", "Account Management"],
            "resps": [
                f"Own end-to-end prospect outreach, discovery calls, and deal closing for {company_name}.",
                "Build and maintain a healthy, accurately forecasted sales pipeline in CRM.",
                "Partner with leadership to understand client needs and tailor clear commercial proposals.",
                "Track conversion metrics, follow up reliably, and build long-term customer relationships.",
                "Share market feedback with internal teams to strengthen positioning and retention.",
            ],
        },
        "marketing": {
            "skills": ["Campaign Management", "Content Strategy", "Meta & Google Ads", "SEO", "Analytics", "Copywriting"],
            "resps": [
                f"Plan and execute multi-channel growth and brand campaigns for {company_name}.",
                "Create clear, engaging campaign copy, landing assets, and social content calendars.",
                "Monitor campaign performance, CPA/ROAS, and conversion funnels to optimize spend.",
                "Collaborate with sales and design teams to launch timely product or hiring campaigns.",
                "Deliver weekly performance reports with actionable experiments for audience growth.",
            ],
        },
        "hr": {
            "skills": ["Talent Acquisition", "Candidate Screening", "Onboarding", "Employee Relations", "HR Policies", "Communication"],
            "resps": [
                f"Manage structured recruitment workflows from job scoping and CV screening to interview coordination at {company_name}.",
                "Support smooth employee onboarding, documentation, and HR policy compliance.",
                "Partner with department leads to forecast hiring needs and uphold fair evaluation standards.",
                "Maintain accurate personnel records and respond promptly to team inquiries.",
                "Improve candidate experience and internal engagement initiatives.",
            ],
        },
        "finance": {
            "skills": ["Financial Reporting", "Accounting", "Reconciliation", "Budgeting", "Excel / Spreadsheets", "Tax & Compliance"],
            "resps": [
                f"Prepare accurate monthly financial statements, reconciliations, and variance analyses for {company_name}.",
                "Manage accounts payable/receivable, invoicing workflows, and expense tracking.",
                "Support annual budgeting, cash-flow forecasting, and statutory audit readiness.",
                "Ensure compliance with local tax, VAT, and internal financial control policies.",
                "Partner with leadership to surface cost optimizations and financial insights.",
            ],
        },
        "operations": {
            "skills": ["Operations Management", "Process Optimization", "Vendor Coordination", "Project Tracking", "Reporting", "Cross-Team Execution"],
            "resps": [
                f"Coordinate daily operational workflows and cross-functional deliverables at {company_name}.",
                "Identify bottlenecks, document standard operating procedures, and improve turnaround times.",
                "Track milestones, vendor commitments, and resource allocation against schedule.",
                "Prepare clear operational dashboards and status updates for leadership.",
                "Resolve day-to-day execution blockers proactively while maintaining quality standards.",
            ],
        },
        "design": {
            "skills": ["UI/UX Design", "Figma", "Wireframing & Prototyping", "Design Systems", "Visual Hierarchy", "User Research"],
            "resps": [
                f"Design clear, intuitive interfaces and cohesive visual assets for {company_name}.",
                "Translate product requirements into user flows, wireframes, and interactive prototypes.",
                "Maintain consistent typography, spacing, and reusable component standards.",
                "Collaborate closely with stakeholders to review feedback and polish shipped work.",
                "Validate usability through structured reviews and iterative refinements.",
            ],
        },
        "support": {
            "skills": ["Customer Support", "Issue Resolution", "Written Communication", "CRM / Ticketing", "SLA Management", "Empathy"],
            "resps": [
                f"Deliver timely, empathetic, and accurate support to {company_name} customers across active channels.",
                "Investigate and resolve client issues cleanly while escalating complex cases with full context.",
                "Maintain crisp ticket documentation and contribute to help-center guides.",
                "Track recurring customer pain points and share insights with product and operations leads.",
                "Consistently meet response-time and customer-satisfaction targets.",
            ],
        },
        "tech": {
            "skills": ["System Design", "Problem Solving", "Testing & QA", "Documentation", "Git / Version Control", "Collaboration"],
            "resps": [
                f"Design, build, and maintain reliable deliverables for the {role_title} function at {company_name}.",
                f"Apply core expertise in {', '.join(skills[:3]) if skills else role_title} to deliver measurable improvements.",
                "Collaborate closely with cross-functional teammates to scope tasks and ship on schedule.",
                "Write clean, maintainable, well-tested work with clear documentation.",
                "Participate constructively in reviews and continuously raise quality and reliability.",
            ],
        },
    }

    chosen = domain_defaults.get(domain, domain_defaults["tech"])
    effective_skills = skills if skills else chosen["skills"]
    skill_preview = ", ".join(effective_skills[:4])
    resps = list(chosen["resps"])
    if notes:
        resps[0] = f"{resps[0]} Focus area: {notes[:160]}"

    tag_role = re.sub(r"[^a-zA-Z0-9]+", "", role_title) or "Hiring"
    tag_dept = re.sub(r"[^a-zA-Z0-9]+", "", department) or "Careers"

    if language == "bn":
        summary = (
            f"{company_name}-এ {department} টিমের জন্য একজন দক্ষ {role_title} ({experience_level}) নিয়োগ দেওয়া হচ্ছে। "
            f"{location} ভিত্তিক এই {employment_type} ভূমিকায় আপনি {skill_preview} ব্যবহার করে গুরুত্বপূর্ণ কাজের মান ও ফলাফল নিশ্চিত করবেন।"
        )
        if notes:
            summary = f"{summary} বিশেষ নির্দেশনা: {notes[:180]}"
        qualifications = [
            f"{role_title} বা সংশ্লিষ্ট {department} কাজে বাস্তব অভিজ্ঞতা ({experience_level})।",
            f"{', '.join(effective_skills[:3])}-এ প্রমাণিত দক্ষতা ও কাজের অভিজ্ঞতা।",
            "স্পষ্ট যোগাযোগ দক্ষতা, দায়িত্বশীলতা এবং টিমের সাথে সমন্বয় করে কাজ করার মানসিকতা।",
        ]
        fb_post = (
            f"নিয়োগ বিজ্ঞপ্তি: {role_title} — {company_name}\n\n"
            f"বিভাগ: {department} | ধরন: {employment_type}\n"
            f"অবস্থান: {location} | বেতন: {salary_range}\n"
            f"অভিজ্ঞতা: {experience_level}\n"
            f"মূল দক্ষতা: {', '.join(effective_skills[:5])}\n\n"
            "মাত্র ৩০ সেকেন্ডে আপনার সিভি জমা দিন (কোনো সাইন-আপ প্রয়োজন নেই):\n"
            "{{APPLY_LINK}}\n\n"
            f"#Hiring #JobOpening #{tag_role} #{tag_dept} #HireMe"
        )
    else:
        summary = (
            f"{company_name} is hiring a {role_title} ({experience_level}) to join our {department} team in {location} ({employment_type}). "
            f"You will take ownership of core {department.lower()} priorities using {skill_preview} and partner closely with teammates to deliver reliable outcomes."
        )
        if notes:
            summary = f"{summary} Key context: {notes[:180]}"
        qualifications = [
            f"Proven experience aligned with {role_title} ({experience_level}).",
            f"Hands-on proficiency with {', '.join(effective_skills[:3])}.",
            "Strong ownership, structured problem-solving, and clear written communication.",
        ]
        fb_post = (
            f"We're Hiring: {role_title} at {company_name}\n\n"
            f"Department: {department} · Type: {employment_type}\n"
            f"Location: {location} · Compensation: {salary_range}\n"
            f"Experience: {experience_level}\n"
            f"Core Skills: {', '.join(effective_skills[:5])}\n\n"
            "Apply in 30 seconds by dropping your CV (no account required):\n"
            "{{APPLY_LINK}}\n\n"
            f"#Hiring #{tag_role} #{tag_dept} #Careers #HireMe"
        )

    return {
        "summary": summary,
        "responsibilities": resps,
        "requiredSkills": effective_skills[:10],
        "qualifications": qualifications,
        "facebookPost": fb_post,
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
