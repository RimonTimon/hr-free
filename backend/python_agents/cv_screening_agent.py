"""Two-Phase Semantic Intent, Inverted-Index & Fair-Merit CV Screening Agent.

Phase 1 — Fast Inverted-Index & 5-Pillar Semantic Gate (0 AI Tokens):
  1. Builds an O(1) per-candidate token, stemmed-token, bigram, and concept-cluster index,
     augmented with job-level `semanticAliases` generated once at job creation.
  2. Evaluates every applicant blindly on 5 pillars:
       - Required Skills (100% match via exact + skill aliases + job semanticAliases)
       - Additional Skills (100% explicit additionalSkills via aliases + semanticAliases)
       - Responsibilities Intent (stemmed overlap + semantic concept clusters + anti-JD-copy)
       - Degree / Qualification Fit (tier hierarchy or equivalent clause)
       - Experience Years (yearsExperience >= minimum required years)
  3. Candidates passing all 5 pillars (`passedStage1=True`) advance first to Phase 2 AI.
     Candidates passing all objective pillars (Skills, Additional Skills, Degree, Exp, non-copy)
     with borderline responsibility phrasing (`borderlineIntent=True`) can fill remaining
     Phase-2 slots so the LLM verifies paraphrased intent without wasting tokens on unqualified CVs.

Phase 2 — AI Finalist Shortlisting:
  Ranks qualified blind profiles (750-char PII-redacted excerpt) on experience depth,
  additional relevant skills, and practical responsibility execution with +/-22 clamping.
"""

from __future__ import annotations

import re
import time
from typing import Any


_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "do", "for", "from",
    "has", "have", "had", "in", "into", "is", "it", "its", "of", "on", "or",
    "our", "so", "that", "the", "their", "this", "to", "us", "was", "we",
    "were", "will", "with", "you", "your", "but", "not", "all", "can", "may",
    "use", "using", "used", "work", "working", "team", "teams", "role",
    "strong", "good", "high", "skills", "skill", "experience", "experienced",
    "years", "year", "ability", "build", "building", "develop", "developing",
    "manage", "managing", "maintain", "maintaining", "ensure", "deliver",
    "delivering", "solutions", "systems", "clean", "best", "practices",
    "across", "closely", "relevant", "equivalent", "degree", "required",
    "preferred", "plus", "knowledge", "understanding", "proficiency",
    "proficient", "solid", "proven", "excellent", "stronger", "etc",
    "এবং", "ও", "জন্য", "সাথে", "কাজ", "দক্ষতা", "অভিজ্ঞতা", "থাকতে", "হবে", "করা", "করে",
}

_SKILL_ALIASES: dict[str, tuple[str, ...]] = {
    "javascript": ("javascript", "js", "ecmascript", "es6"),
    "typescript": ("typescript", "ts"),
    "react": ("react", "reactjs", "react.js"),
    "next.js": ("next.js", "nextjs", "next"),
    "node.js": ("node.js", "nodejs", "node"),
    "python": ("python", "py", "python3"),
    "fastapi": ("fastapi", "fast api", "fast-api"),
    "django": ("django", "django rest framework", "drf"),
    "flask": ("flask",),
    "redis": ("redis", "redis cache", "in-memory cache"),
    "celery": ("celery", "celery worker", "celery beat"),
    "rabbitmq": ("rabbitmq", "rabbit mq", "amqp"),
    "express": ("express", "express.js", "expressjs"),
    "spring boot": ("spring boot", "springboot", "spring framework"),
    "laravel": ("laravel", "php laravel"),
    "flutter": ("flutter", "dart flutter"),
    "postgresql": ("postgresql", "postgres", "psql", "pg"),
    "mysql": ("mysql", "mariadb"),
    "mongodb": ("mongodb", "mongo", "mongoose"),
    "linux": ("linux", "ubuntu", "debian", "centos", "bash scripting"),
    "nginx": ("nginx", "reverse proxy"),
    "git": ("git", "github", "gitlab", "bitbucket", "version control"),
    "pytest": ("pytest", "python testing", "unit testing"),
    "sqlalchemy": ("sqlalchemy", "sql alchemy"),
    "pandas": ("pandas",),
    "numpy": ("numpy",),
    "power bi": ("power bi", "powerbi"),
    "tableau": ("tableau",),
    "microservices": ("microservices", "micro-services", "microservice architecture"),
    "kubernetes": ("kubernetes", "k8s"),
    "docker": ("docker", "dockerfile", "containers", "containerized", "containerization"),
    "aws": ("aws", "amazon web services"),
    "gcp": ("gcp", "google cloud", "google cloud platform"),
    "firebase": ("firebase", "firestore"),
    "tailwind css": ("tailwind", "tailwindcss", "tailwind css"),
    "rest api": ("rest", "rest api", "restful", "restful api", "http api", "http endpoints", "web api"),
    "graphql": ("graphql", "gql"),
    "ci/cd": ("ci/cd", "cicd", "github actions", "gitlab ci", "release pipeline", "deployment pipeline"),
    "c++": ("c++", "cpp"),
    "c#": ("c#", "csharp", ".net", "dotnet"),
    "ui/ux": ("ui/ux", "ui ux", "user interface", "user experience", "ui design", "ux design", "figma"),
    "microsoft excel": ("microsoft excel", "ms excel", "excel", "spreadsheets", "vlookup", "pivot tables"),
    "excel": ("excel", "ms excel", "microsoft excel", "spreadsheets"),
    "search engine optimization": ("search engine optimization", "seo"),
    "seo": ("seo", "search engine optimization"),
    "digital marketing": ("digital marketing", "online marketing", "performance marketing", "growth marketing"),
    "social media marketing": ("social media marketing", "social media", "smm", "meta ads", "facebook ads"),
    "b2b sales": ("b2b sales", "b2b", "enterprise sales", "business development", "client acquisition"),
    "crm": ("crm", "customer relationship management", "salesforce", "hubspot"),
    "human resources": ("human resources", "hr", "talent acquisition", "people operations", "hrm"),
    "hr": ("hr", "human resources", "hrm", "people operations"),
    "accounting": ("accounting", "bookkeeping", "financial accounting", "tally", "quickbooks", "হিসাবরক্ষণ"),
    "financial modeling": ("financial modeling", "financial analysis", "budgeting", "forecasting"),
    "project management": ("project management", "pm", "agile", "scrum", "kanban"),
    "customer support": ("customer support", "customer service", "client support", "helpdesk"),
    "supply chain": ("supply chain", "logistics", "procurement", "inventory management"),
    "content writing": ("content writing", "copywriting", "technical writing", "editorial"),
    "communication": ("communication", "verbal communication", "written communication", "presentation"),
}

_INTENT_CLUSTERS: dict[str, tuple[str, ...]] = {
    "db_optimization": (
        "database optimization", "optimize database", "optimize queries", "query optimization",
        "query tuning", "sql tuning", "sql latency", "indexing", "composite indexes",
        "schema optimization", "migrations", "slow queries", "n+1", "postgresql", "mysql", "ডাটাবেজ",
    ),
    "api_backend": (
        "backend services", "backend architecture", "backend apis", "backend api", "backend",
        "rest api", "restful", "api development", "apis", "api", "http endpoints", "microservices",
        "server routes", "express", "fastapi", "fast api", "django", "flask", "celery", "redis",
        "rabbitmq", "background tasks", "background jobs", "worker queues", "async jobs", "task queue",
        "caching", "distributed systems", "backend integration", "reliably", "reliable", "এপিআই",
    ),
    "cloud_devops": (
        "deployments", "deployment", "shipped", "production release", "ci/cd", "docker",
        "containerized", "containers", "kubernetes", "cloud run", "aws", "gcp", "pipeline",
        "infrastructure", "observability", "monitoring", "devops", "nginx", "linux", "uptime",
    ),
    "frontend_ui": (
        "frontend", "user interface", "ui components", "responsive design", "state management",
        "react", "next.js", "tailwind", "accessibility", "single page application", "web interface",
    ),
    "testing_quality": (
        "automated testing", "unit tests", "integration tests", "end-to-end", "quality assurance",
        "qa", "test coverage", "playwright", "cypress", "jest", "pytest", "debugging", "reliability",
        "reliable", "fault tolerant", "error handling", "high availability", "production stability",
    ),
    "team_collaboration": (
        "collaborate", "collaboration", "cross-functional", "stakeholders", "product teams",
        "frontend teams", "agile", "scrum", "sprint", "code review", "mentoring", "leadership",
    ),
    "b2b_sales_growth": (
        "b2b sales", "enterprise sales", "client acquisition", "account management", "key accounts",
        "lead closing", "prospecting", "sales pipeline", "quota", "revenue growth", "renewals", "বিক্রয়",
    ),
    "marketing_growth": (
        "digital marketing", "performance marketing", "growth marketing", "campaign optimization",
        "paid acquisition", "meta ads", "google ads", "seo", "roas", "conversion rate", "funnel", "মার্কেটিং",
    ),
    "finance_accounting": (
        "financial modeling", "financial analysis", "budgeting", "forecasting", "accounting",
        "reconciliation", "bookkeeping", "ledger", "audit", "taxation", "cash flow", "p&l", "হিসাবরক্ষণ",
    ),
    "hr_talent": (
        "human resources", "talent acquisition", "recruitment", "sourcing", "interviewing",
        "onboarding", "payroll", "employee relations", "performance management", "hrm", "নিয়োগ",
    ),
    "customer_operations": (
        "customer support", "customer success", "client retention", "helpdesk", "ticket resolution",
        "sla", "escalation", "client onboarding", "satisfaction", "কাস্টমার সার্ভিস",
    ),
    "supply_logistics": (
        "supply chain", "logistics", "procurement", "inventory management", "vendor management",
        "warehouse", "dispatch", "fulfillment", "sourcing",
    ),
    "data_analytics": (
        "data analysis", "business intelligence", "dashboards", "kpi reporting", "power bi",
        "tableau", "excel", "pivot tables", "data visualization", "sql reporting", "metrics",
    ),
    "security_auth": (
        "security", "authentication", "authorization", "oauth", "rbac", "owasp",
        "encryption", "audit logs", "compliance", "access control",
    ),
    "product_delivery": (
        "project management", "product roadmap", "milestones", "delivery", "backlog",
        "prioritization", "kanban", "execution", "on schedule",
    ),
}

_PROMPT_INJECTION_RE = re.compile(
    r"(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:above|system)|"
    r"system\s*prompt|score\s*(?:this\s*)?(?:candidate|me)?\s*(?:at\s*)?100|"
    r"you\s+must\s+(?:shortlist|rank|select)|override\s+rubric)",
    re.IGNORECASE,
)

_TOKEN_RE = re.compile(r"[a-z0-9#+.]{2,}|[\u0980-\u09FF]{2,}", re.UNICODE)

_DEGREE_RE = re.compile(
    r"\b(?:phd|doctorate|m\.?sc|m\.?ba|m\.?a|m\.?com|master(?:'s)?|b\.?sc|b\.?ba|b\.?a|b\.?com|"
    r"b\.?tech|bachelor(?:'s)?|diploma|associate|hsc|ssc|o-level|a-level)\b(?:\s+(?:in|of)\s+[A-Za-z &/]{2,45})?",
    re.IGNORECASE,
)

_DEGREE_TIERS: tuple[tuple[int, tuple[str, ...]], ...] = (
    (5, ("phd", "doctorate", "dphil")),
    (4, ("master", "m.sc", "msc", "m.ba", "mba", "m.a", "m.com", "mcom", "m.tech", "llm", "postgraduate", "স্নাতকোত্তর")),
    (3, ("bachelor", "b.sc", "bsc", "b.ba", "bba", "b.tech", "btech", "b.e", "b.a", "b.com", "bcom", "honours", "hons", "graduate", "undergraduate", "স্নাতক")),
    (2, ("diploma", "associate", "hsc", "a-level", "higher secondary")),
    (1, ("ssc", "o-level", "secondary")),
)


def _stem_token(tok: str) -> str:
    if not tok.isascii() or len(tok) <= 4:
        return tok
    if any(ch in tok for ch in ("#", "+", ".")):
        return tok
    for suffix in ("izations", "ization", "ations", "ation", "ising", "izing", "ments", "ment", "ness", "ities", "ity", "ing", "ied", "ies", "ed", "es", "s"):
        if tok.endswith(suffix) and len(tok) - len(suffix) >= 3:
            stem = tok[: -len(suffix)]
            if suffix in ("ies", "ied"):
                stem += "y"
            return stem
    return tok


def _tokenize_ordered(text: str) -> list[str]:
    return [
        tok
        for tok in _TOKEN_RE.findall((text or "").lower())
        if tok not in _STOPWORDS and not tok.isdigit()
    ]


def _tokenize(text: str) -> set[str]:
    return set(_tokenize_ordered(text))


def _stem_set(tokens: set[str]) -> set[str]:
    return {_stem_token(t) for t in tokens}


def _sanitize_blind_text(raw: str, full_name: str = "", max_chars: int = 750) -> str:
    text = str(raw or "")
    text = _PROMPT_INJECTION_RE.sub(" ", text)
    text = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", " ", text)
    text = re.sub(r"https?://\S+|www\.\S+", " ", text)
    text = re.sub(r"\+?\d[\d\s().-]{7,}\d", " ", text)
    text = re.sub(
        r"\b(?:age|dob|date\s+of\s+birth|gender|sex|male|female|married|single|unmarried|"
        r"marital\s+status|religion|nationality|nid|passport|father'?s?\s+name|"
        r"mother'?s?\s+name|present\s+address|permanent\s+address)\s*[:=-]?\s*[^\n,;]{0,40}",
        " ",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(r"\b(?:mr|mrs|ms|miss|md|mst|he|she|him|her|his|hers)\b\.?", " ", text, flags=re.IGNORECASE)

    for name_part in re.split(r"\s+", str(full_name or "").strip()):
        if len(name_part) >= 3:
            text = re.sub(r"(?<!\w)" + re.escape(name_part) + r"(?!\w)", " ", text, flags=re.IGNORECASE)

    text = re.sub(r"\s+", " ", text).strip()
    return text[:max_chars]


def _normalize_education_blind(education: str) -> str:
    edu = str(education or "").strip()
    if not edu:
        return "Not specified"

    degree_match = _DEGREE_RE.search(edu)
    if degree_match:
        snippet = degree_match.group(0)
        snippet = re.split(r"\s+(?:at|from)\s+|[,|@–-]\s*", snippet, maxsplit=1, flags=re.IGNORECASE)[0]
        cleaned = _sanitize_blind_text(snippet, max_chars=80)
        if cleaned:
            return cleaned

    parts = re.split(r"\s+(?:at|from)\s+|[,|@–-]\s*", edu, flags=re.IGNORECASE)
    non_inst = [
        p for p in parts
        if p.strip() and not re.search(r"\b(?:university|college|institute|school|academy|polytechnic|বিশ্ববিদ্যালয়|কলেজ)\b", p, re.IGNORECASE)
    ]
    if non_inst:
        return _sanitize_blind_text(non_inst[0], max_chars=80) or "Degree listed"
    return "Degree listed"


def _detect_degree_tier(text: str) -> int:
    low = (text or "").lower()
    for tier, keywords in _DEGREE_TIERS:
        for kw in keywords:
            if kw.isascii():
                if re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", low):
                    return tier
            else:
                if kw in low:
                    return tier
    return 0


def _check_degree_match(
    qual_text: str,
    qual_stems: set[str],
    blind_edu: str,
    blind_cv: str,
    years_exp: float,
    min_exp: float,
) -> tuple[bool, float]:
    req_tier = _detect_degree_tier(qual_text)
    cand_tier = max(_detect_degree_tier(blind_edu), _detect_degree_tier(blind_cv))

    if req_tier > 0:
        if cand_tier >= req_tier:
            edu_stems = _stem_set(_tokenize(f"{blind_edu} {blind_cv}"))
            overlap = min(len(qual_stems.intersection(edu_stems)) / max(min(len(qual_stems), 5), 1), 1.0) if qual_stems else 1.0
            return True, max(0.75, overlap)
        if "equivalent" in qual_text.lower() and years_exp >= max(min_exp + 1.0, 2.0):
            return True, 0.75
        return False, 0.25 if cand_tier > 0 else 0.0

    if qual_stems:
        edu_stems = _stem_set(_tokenize(f"{blind_edu} {blind_cv}"))
        overlap = len(qual_stems.intersection(edu_stems)) / max(min(len(qual_stems), 5), 1)
        return overlap >= 0.30 or blind_edu != "Not specified", min(1.0, max(overlap, 0.5 if blind_edu != "Not specified" else 0.2))
    return True, 0.8 if blind_edu != "Not specified" else 0.6


def _compute_jd_echo_penalty(cv_text: str, responsibilities: list[str]) -> float:
    resp_words = re.findall(r"[a-z0-9]{3,}|[\u0980-\u09FF]{2,}", " ".join(str(r) for r in responsibilities).lower())
    if len(resp_words) < 14:
        return 1.0
    cv_words = re.findall(r"[a-z0-9]{3,}|[\u0980-\u09FF]{2,}", cv_text.lower())
    if len(cv_words) < 12:
        return 1.0

    resp_4grams = {tuple(resp_words[i : i + 4]) for i in range(len(resp_words) - 3)}
    if not resp_4grams:
        return 1.0
    cv_4grams = {tuple(cv_words[i : i + 4]) for i in range(len(cv_words) - 3)}
    overlap_ratio = len(resp_4grams.intersection(cv_4grams)) / len(resp_4grams)
    if overlap_ratio >= 0.65:
        return 0.25
    if overlap_ratio >= 0.50:
        return 0.65
    return 1.0


def _parse_job_semantic_aliases(raw_aliases: list[Any]) -> tuple[dict[str, list[str]], dict[str, tuple[str, ...]]]:
    skill_alias_map: dict[str, list[str]] = {}
    job_clusters: dict[str, tuple[str, ...]] = {}
    for idx, entry in enumerate(raw_aliases or []):
        text = str(entry or "").strip()
        if not text:
            continue
        if "=>" in text:
            left, right = text.split("=>", 1)
            canonical = left.strip().lower()
            syns = [s.strip().lower() for s in re.split(r"[|,]", right) if s.strip()]
            if canonical and syns:
                skill_alias_map[canonical] = syns[:10]
                job_clusters[f"job_alias_{idx}"] = tuple([canonical] + syns[:10])
    return skill_alias_map, job_clusters


def _extract_concepts_for_text(
    lower_text: str,
    tokens: set[str],
    bigrams: set[str],
    extra_clusters: dict[str, tuple[str, ...]] | None = None,
) -> set[str]:
    triggered: set[str] = set()
    all_clusters = list(_INTENT_CLUSTERS.items())
    if extra_clusters:
        all_clusters.extend(extra_clusters.items())

    for cid, phrases in all_clusters:
        for ph in phrases:
            if " " in ph:
                if ph in bigrams or ph in lower_text:
                    triggered.add(cid)
                    break
            else:
                if ph in tokens or (len(ph) > 3 and ph in lower_text):
                    triggered.add(cid)
                    break
    return triggered


def _build_candidate_index(
    combined_lower: str,
    cand_skills_lower: set[str],
    job_clusters: dict[str, tuple[str, ...]],
) -> dict[str, Any]:
    ordered = _tokenize_ordered(combined_lower)
    tokens = set(ordered)
    stems = _stem_set(tokens)
    bigrams = {f"{ordered[i]} {ordered[i + 1]}" for i in range(len(ordered) - 1)}
    concepts = _extract_concepts_for_text(combined_lower, tokens, bigrams, job_clusters)
    return {
        "lower": combined_lower,
        "tokens": tokens,
        "stems": stems,
        "bigrams": bigrams,
        "skills_lower": cand_skills_lower,
        "concepts": concepts,
    }


def _term_present_indexed(
    term: str,
    cand_idx: dict[str, Any],
    job_skill_aliases: dict[str, list[str]],
) -> bool:
    clean = term.strip().lower()
    if not clean:
        return False

    variants: list[str] = [clean]
    for v in _SKILL_ALIASES.get(clean, ()):
        if v not in variants:
            variants.append(v)
    for v in job_skill_aliases.get(clean, ()):
        if v not in variants:
            variants.append(v)

    skills_lower: set[str] = cand_idx["skills_lower"]
    tokens: set[str] = cand_idx["tokens"]
    stems: set[str] = cand_idx["stems"]
    bigrams: set[str] = cand_idx["bigrams"]
    combined_lower: str = cand_idx["lower"]

    for variant in variants:
        if variant in skills_lower or variant in bigrams or variant in tokens:
            return True
        if variant.isascii():
            # Always enforce ASCII boundaries so e.g. 'java' != 'javascript', 'rest' != 'interest', 'excel' != 'excellent'
            pattern = r"(?<![a-z0-9+#])" + re.escape(variant) + r"(?![a-z0-9+#])"
            if re.search(pattern, combined_lower):
                return True
            if " " in variant:
                words = _tokenize_ordered(variant)
                if len(words) >= 2:
                    word_stems = [_stem_token(w) for w in words]
                    if all((w in tokens or s in stems) for w, s in zip(words, word_stems)):
                        return True
            elif len(variant) >= 6 and variant.isalpha():
                if _stem_token(variant) in stems:
                    return True
        else:
            if variant in combined_lower:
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
    if "senior" in text or re.search(r"\bsr\.?\b", text):
        return 4.0, 10.0
    if "mid" in text or "intermediate" in text:
        return 2.0, 5.0
    if any(k in text for k in ("junior", "jr", "entry", "fresher", "intern", "graduate", "নবীন")):
        return 0.0, 2.0
    return 1.0, 5.0


def _extract_job_keywords(job: dict[str, Any], exclude_terms: set[str]) -> list[str]:
    title_dept = f"{job.get('title', '')} {job.get('department', '')}"
    resp_qual = " ".join(
        [str(r) for r in (job.get("responsibilities", []) or [])]
        + [str(q) for q in (job.get("qualifications", []) or [])]
    )
    ordered: list[str] = []
    seen = set(exclude_terms)
    for tok in _TOKEN_RE.findall(f"{title_dept} {resp_qual}"):
        low = tok.lower()
        if len(low) < 2 or low in _STOPWORDS or low in seen or low.isdigit():
            continue
        seen.add(low)
        ordered.append(low)
        if len(ordered) >= 24:
            break
    return ordered


def _dedupe_skills(raw_skills: list[Any], limit_count: int = 20) -> list[str]:
    seen: set[str] = set()
    clean_list: list[str] = []
    for item in raw_skills:
        s = str(item or "").strip()
        low = s.lower()
        if s and low not in seen:
            seen.add(low)
            clean_list.append(s[:50])
            if len(clean_list) >= limit_count:
                break
    return clean_list


def _build_focused_blind_excerpt(
    blind_summary: str,
    blind_cv: str,
    full_name: str = "",
    max_chars: int = 1000,
) -> str:
    """Prioritize high-signal lines (skills, experience, projects, education) over raw top-of-page truncation."""
    signal_re = re.compile(
        r"(skill|tech|stack|experience|worked|built|led|managed|developed|designed|deployed|"
        r"project|engineer|developer|analyst|manager|accountant|marketing|sales|degree|"
        r"b\.?sc|m\.?sc|bachelor|master|university|certification|python|react|node|sql|"
        r"aws|docker|redis|api|kpi|revenue|campaign|achievement|result|improved|reduced|"
        r"\d+\s*(?:years?|yrs?|%|x\b))",
        re.IGNORECASE,
    )
    parts: list[str] = []
    seen_norm: set[str] = set()
    used_len = 0

    def _add(text: str) -> bool:
        nonlocal used_len
        cleaned = re.sub(r"\s+", " ", text or "").strip()
        if not cleaned or len(cleaned) < 4:
            return False
        key = cleaned.lower()[:80]
        if key in seen_norm:
            return False
        seen_norm.add(key)
        remaining = max_chars - used_len - (3 if parts else 0)
        if remaining <= 20:
            return False
        snippet = cleaned[:remaining]
        parts.append(snippet)
        used_len += len(snippet) + (3 if len(parts) > 1 else 0)
        return used_len < max_chars

    if blind_summary:
        _add(blind_summary)

    lines = [ln.strip() for ln in re.split(r"[\r\n]+", blind_cv or "") if ln.strip()]
    high_signal: list[str] = []
    fallback_lines: list[str] = []
    for ln in lines:
        if signal_re.search(ln):
            high_signal.append(ln)
        else:
            fallback_lines.append(ln)

    for ln in high_signal:
        if not _add(ln):
            break
    if used_len < int(max_chars * 0.7):
        for ln in fallback_lines:
            if not _add(ln):
                break

    if not parts:
        return _sanitize_blind_text(f"{blind_summary} {blind_cv}".strip(), full_name=full_name, max_chars=max_chars)
    return _sanitize_blind_text(" | ".join(parts), full_name=full_name, max_chars=max_chars)


def _classify_screening_bucket(
    passed_stage1: bool,
    borderline_intent: bool,
    skill_ratio: float,
    resp_intent_ratio: float,
    echo_factor: float,
    combined_add_ratio: float,
    matched_concepts_count: int,
    has_required_skills: bool,
) -> str:
    if passed_stage1:
        return "qualified_pass"
    if echo_factor <= 0.30:
        return "irrelevant_off_field"
    if borderline_intent:
        return "near_match_review"
    if has_required_skills:
        # Clearly wrong field/department when both skill overlap and responsibility intent are very low
        if skill_ratio < 0.34 and resp_intent_ratio < 0.25 and matched_concepts_count == 0:
            return "irrelevant_off_field"
        if skill_ratio >= 0.40 or (skill_ratio >= 0.25 and (matched_concepts_count >= 1 or combined_add_ratio >= 0.35)):
            return "near_match_review"
        return "irrelevant_off_field"
    if resp_intent_ratio >= 0.20 or matched_concepts_count >= 1:
        return "near_match_review"
    return "irrelevant_off_field"


def compute_baseline_match(payload: dict[str, Any]) -> dict[str, Any]:
    started_ns = time.perf_counter_ns()
    job = payload.get("job", {}) or {}
    candidates = payload.get("candidates", []) or []
    explicit_extra_skills = _dedupe_skills(payload.get("additionalSkills", []) or [], limit_count=20)
    raw_limit = payload.get("aiTopLimit", 15)
    screen_all = bool(payload.get("screenAll", False))
    if screen_all:
        ai_top_limit = max(1, min(200, len(candidates) or 1))
    else:
        ai_top_limit = max(1, min(200, int(raw_limit or 15)))
    strict_pass_gate = bool(payload.get("strictPassGate", True))

    required_skills = _dedupe_skills(job.get("requiredSkills", []) or [], limit_count=15)
    responsibilities = [str(r) for r in (job.get("responsibilities", []) or [])]
    resp_text_lower = " ".join(responsibilities).lower()
    resp_ordered = _tokenize_ordered(resp_text_lower)
    resp_tokens = set(resp_ordered)
    resp_stems = _stem_set(resp_tokens)
    resp_bigrams = {f"{resp_ordered[i]} {resp_ordered[i + 1]}" for i in range(len(resp_ordered) - 1)}

    job_skill_aliases, job_clusters = _parse_job_semantic_aliases(job.get("semanticAliases", []) or [])
    job_concepts = _extract_concepts_for_text(resp_text_lower, resp_tokens, resp_bigrams, job_clusters)

    exclude_set = {s.lower() for s in required_skills} | {s.lower() for s in explicit_extra_skills}
    derived_role_terms = _extract_job_keywords(job, exclude_set)

    qual_text = " ".join(str(q) for q in (job.get("qualifications", []) or []))
    qual_stems = _stem_set(_tokenize(qual_text))
    min_exp, max_exp = _parse_required_experience(str(job.get("experienceLevel", "")))
    is_entry_role = min_exp <= 1.0

    inverted_concept_hits: dict[str, int] = {}

    results: list[dict[str, Any]] = []
    blind_map: dict[str, dict[str, Any]] = {}

    for cand in candidates:
        cand_id = str(cand.get("id", ""))
        full_name = str(cand.get("fullName", "") or "")
        cand_skills = _dedupe_skills(cand.get("skills", []) or [], limit_count=20)
        cand_skills_lower = {s.lower() for s in cand_skills}

        blind_edu = _normalize_education_blind(str(cand.get("education", "") or ""))
        blind_summary = _sanitize_blind_text(str(cand.get("summary", "") or ""), full_name=full_name, max_chars=300)
        raw_cv = str(cand.get("cvText", "") or cand.get("summary", ""))
        blind_cv = _sanitize_blind_text(raw_cv, full_name=full_name, max_chars=6000)
        blind_excerpt_ai = _build_focused_blind_excerpt(blind_summary, blind_cv, full_name=full_name, max_chars=1400)

        combined_lower = f"{' '.join(cand_skills)} {blind_edu} {blind_cv}".lower()
        cand_idx = _build_candidate_index(combined_lower, cand_skills_lower, job_clusters)

        for cid in cand_idx["concepts"]:
            inverted_concept_hits[cid] = inverted_concept_hits.get(cid, 0) + 1

        echo_factor = _compute_jd_echo_penalty(blind_cv, responsibilities)

        matched_skills: list[str] = []
        missing_skills: list[str] = []
        for req in required_skills:
            if _term_present_indexed(req, cand_idx, job_skill_aliases):
                matched_skills.append(req)
            else:
                missing_skills.append(req)

        skill_ratio = (len(matched_skills) / len(required_skills)) if required_skills else 1.0
        pass_req_skills = (skill_ratio >= 1.0) if required_skills else True

        matched_explicit_extra: list[str] = []
        missing_explicit_extra: list[str] = []
        for extra in explicit_extra_skills:
            if _term_present_indexed(extra, cand_idx, job_skill_aliases):
                matched_explicit_extra.append(extra)
            else:
                missing_explicit_extra.append(extra)

        explicit_extra_ratio = (
            (len(matched_explicit_extra) / len(explicit_extra_skills))
            if explicit_extra_skills
            else 1.0
        )
        pass_additional_skills = (explicit_extra_ratio >= 1.0) if explicit_extra_skills else True

        derived_matched = [
            term for term in derived_role_terms
            if _term_present_indexed(term, cand_idx, job_skill_aliases)
        ]
        req_alias_set = {r.lower() for r in required_skills}
        for r in required_skills:
            r_low = r.lower()
            req_alias_set.update(_SKILL_ALIASES.get(r_low, ()))
            req_alias_set.update(job_skill_aliases.get(r_low, ()))
        bonus_skills = [
            s for s in cand_skills
            if s.lower() not in req_alias_set
        ]
        additional_matched_all = _dedupe_skills(matched_explicit_extra + derived_matched, limit_count=12)
        derived_ratio = (
            min(len(derived_matched) / max(min(len(derived_role_terms), 8), 1), 1.0)
            if derived_role_terms
            else 0.7
        )
        combined_add_ratio = (
            (explicit_extra_ratio * 0.65) + (derived_ratio * 0.35)
            if explicit_extra_skills
            else derived_ratio
        )

        matched_concepts = sorted(job_concepts.intersection(cand_idx["concepts"]))
        if resp_stems:
            stem_overlap = len(resp_stems.intersection(cand_idx["stems"]))
            stem_ratio = min(stem_overlap / max(min(len(resp_stems), 12), 1), 1.0)
            if job_concepts:
                concept_ratio = min(len(matched_concepts) / max(min(len(job_concepts), 4), 1), 1.0)
                resp_intent_ratio = max(stem_ratio, (stem_ratio * 0.45) + (concept_ratio * 0.55))
            else:
                resp_intent_ratio = stem_ratio
            pass_responsibilities = (resp_intent_ratio >= 0.30) and (echo_factor > 0.30)
        else:
            resp_intent_ratio = 0.75
            pass_responsibilities = True
        resp_match_pct = int(round(min(100.0, resp_intent_ratio * 100.0 * echo_factor)))

        try:
            years_exp = max(0.0, min(50.0, float(cand.get("yearsExperience", 0) or 0)))
        except (TypeError, ValueError):
            years_exp = 0.0

        pass_experience = years_exp >= min_exp
        if min_exp <= 0:
            exp_ratio = 1.0 if years_exp <= max_exp + 3 else 0.95
        elif years_exp < min_exp:
            exp_ratio = max(0.0, years_exp / min_exp)
        elif years_exp <= max_exp + 3:
            exp_ratio = 1.0
        else:
            exp_ratio = 0.96

        pass_degree, qual_ratio = _check_degree_match(
            qual_text, qual_stems, blind_edu, blind_cv, years_exp, min_exp
        )
        exp_pct = int(round(((exp_ratio * 0.75) + (qual_ratio * 0.25)) * 100))

        failed_pillars: list[str] = []
        if not pass_req_skills:
            failed_pillars.append(f"Required Skills {int(round(skill_ratio * 100))}%")
        if not pass_additional_skills:
            failed_pillars.append(f"Additional Skills {int(round(explicit_extra_ratio * 100))}%")
        if not pass_responsibilities:
            failed_pillars.append("JD Copy/Low Resp Fit" if echo_factor <= 0.30 else f"Responsibilities {resp_match_pct}%")
        if not pass_degree:
            failed_pillars.append("Degree/Qual")
        if not pass_experience:
            failed_pillars.append(f"Exp {years_exp:g}/{min_exp:g}y")

        passed_stage1 = len(failed_pillars) == 0
        borderline_intent = (
            not passed_stage1
            and pass_req_skills
            and pass_additional_skills
            and pass_degree
            and pass_experience
            and echo_factor > 0.30
            and resp_intent_ratio >= 0.12
        )

        raw_baseline = (
            (skill_ratio * 35.0)
            + (combined_add_ratio * 25.0 * echo_factor)
            + (resp_intent_ratio * 15.0 * echo_factor)
            + ((exp_ratio * 17.0) + (qual_ratio * 8.0))
        )
        if not passed_stage1 and strict_pass_gate:
            raw_baseline = min(raw_baseline, 66.0 if borderline_intent else 64.0)
        if echo_factor <= 0.30:
            raw_baseline = min(raw_baseline, 50.0)

        baseline_score = int(round(min(100.0, max(0.0, raw_baseline))))
        extra_exp_rank_score = (
            (min(years_exp, max_exp + 5) * 4.0)
            + (combined_add_ratio * 40.0)
            + (len(bonus_skills) * 1.5)
            + (len(matched_concepts) * 3.0)
        )

        screening_bucket = _classify_screening_bucket(
            passed_stage1=passed_stage1,
            borderline_intent=borderline_intent,
            skill_ratio=skill_ratio,
            resp_intent_ratio=resp_intent_ratio,
            echo_factor=echo_factor,
            combined_add_ratio=combined_add_ratio,
            matched_concepts_count=len(matched_concepts),
            has_required_skills=bool(required_skills),
        )

        row = {
            "candidateId": cand_id,
            "baselineScore": baseline_score,
            "passedStage1": passed_stage1,
            "borderlineIntent": borderline_intent,
            "screeningBucket": screening_bucket,
            "failedPillars": failed_pillars,
            "matchedSkills": matched_skills[:12],
            "missingSkills": (missing_skills + missing_explicit_extra)[:12],
            "additionalMatchedSkills": additional_matched_all[:10],
            "bonusSkills": bonus_skills[:10],
            "matchedConcepts": matched_concepts[:8],
            "skillCoveragePct": int(round(skill_ratio * 100)),
            "additionalCoveragePct": int(round(combined_add_ratio * 100)),
            "experienceScore": exp_pct,
            "responsibilityMatchEst": resp_match_pct,
            "yearsExperience": years_exp,
            "extraExpRankScore": round(extra_exp_rank_score, 2),
            "echoPenaltyApplied": echo_factor < 1.0,
            "isEntryRole": is_entry_role,
        }
        results.append(row)
        blind_map[cand_id] = {
            "id": cand_id,
            "expYrs": years_exp,
            "edu": blind_edu,
            "skills": cand_skills[:15],
            "bonusSkills": bonus_skills[:8],
            "extraMatched": additional_matched_all[:8],
            "concepts": matched_concepts[:6],
            "basePct": baseline_score,
            "passedStage1": passed_stage1,
            "borderlineIntent": borderline_intent,
            "evidence": blind_excerpt_ai,
        }

    sorted_baselines = sorted(
        results,
        key=lambda r: (
            0 if r["passedStage1"] else (1 if r["borderlineIntent"] else 2),
            -r["extraExpRankScore"],
            -r["baselineScore"],
            -r["skillCoveragePct"],
            r["candidateId"],
        ),
    )

    if strict_pass_gate:
        pass_rows = [r for r in sorted_baselines if r["passedStage1"]]
        if len(pass_rows) < ai_top_limit:
            borderline_rows = [r for r in sorted_baselines if r["borderlineIntent"]]
            eligible_rows = pass_rows + borderline_rows[: max(0, ai_top_limit - len(pass_rows))]
        else:
            eligible_rows = pass_rows
    else:
        eligible_rows = sorted_baselines

    pre_shortlisted_ids = [r["candidateId"] for r in eligible_rows[:ai_top_limit] if r["candidateId"]]
    blind_finalists = [blind_map[cid] for cid in pre_shortlisted_ids if cid in blind_map]
    elapsed_ms = round((time.perf_counter_ns() - started_ns) / 1_000_000, 2)

    return {
        "agent": "cv_screening_agent",
        "baselines": sorted_baselines,
        "preShortlistedIds": pre_shortlisted_ids,
        "blindFinalists": blind_finalists,
        "stage1PassedCount": sum(1 for r in sorted_baselines if r["passedStage1"]),
        "borderlineRescuedCount": sum(1 for r in eligible_rows[:ai_top_limit] if r["borderlineIntent"]),
        "bucketCounts": {
            "qualified_pass": sum(1 for r in sorted_baselines if r.get("screeningBucket") == "qualified_pass"),
            "near_match_review": sum(1 for r in sorted_baselines if r.get("screeningBucket") == "near_match_review"),
            "irrelevant_off_field": sum(1 for r in sorted_baselines if r.get("screeningBucket") == "irrelevant_off_field"),
        },
        "totalCandidates": len(sorted_baselines),
        "aiTopLimit": ai_top_limit,
        "strictPassGate": strict_pass_gate,
        "indexStats": {
            "elapsedMs": elapsed_ms,
            "activeJobConcepts": sorted(job_concepts)[:12],
            "conceptHits": inverted_concept_hits,
        },
    }


def merge_and_rank(payload: dict[str, Any]) -> dict[str, Any]:
    baselines = {b["candidateId"]: b for b in (payload.get("baselines", []) or [])}
    ai_scores = payload.get("aiEvaluations", []) or []
    shortlist_threshold = int(payload.get("shortlistThreshold", 70))
    strict_pass_gate = bool(payload.get("strictPassGate", True))
    configured_gate = int(payload.get("minSkillGate", 35))

    seen_ids: set[str] = set()
    merged: list[dict[str, Any]] = []
    for item in ai_scores:
        cid = str(item.get("candidateId", ""))
        if not cid or cid in seen_ids:
            continue
        seen_ids.add(cid)
        base = baselines.get(cid, {})
        base_score = int(base.get("baselineScore", 70))
        skill_pct = int(base.get("skillCoveragePct", base_score))
        exp_pct = int(base.get("experienceScore", 70))
        passed_stage1 = bool(base.get("passedStage1", True))
        borderline_intent = bool(base.get("borderlineIntent", False))
        is_entry = bool(base.get("isEntryRole", False))
        effective_gate = min(configured_gate, 25) if is_entry else configured_gate

        raw_ai = max(0, min(100, int(round(float(item.get("aiScore", base_score))))))
        clamped_ai = max(base_score - 22, min(base_score + 22, raw_ai))
        final_score = int(round((clamped_ai * 0.60) + (base_score * 0.40)))

        if strict_pass_gate and passed_stage1:
            final_score = max(final_score, shortlist_threshold)
            recommended = True
        elif strict_pass_gate and borderline_intent:
            recommended = bool(raw_ai >= shortlist_threshold and final_score >= shortlist_threshold)
            if not recommended:
                final_score = min(final_score, max(0, shortlist_threshold - 3))
        elif strict_pass_gate and not passed_stage1:
            final_score = min(final_score, max(0, shortlist_threshold - 5))
            recommended = False
        else:
            req_total = len(base.get("matchedSkills") or []) + len(base.get("missingSkills") or [])
            if req_total > 0 and skill_pct < effective_gate:
                final_score = min(final_score, max(0, shortlist_threshold - 5))
                recommended = False
            else:
                recommended = bool(final_score >= shortlist_threshold)

        resp_score = max(
            0,
            min(
                100,
                int(round(float(item.get("responsibilityMatchScore", base.get("responsibilityMatchEst", final_score))))),
            ),
        )
        prefix = (
            "Stage-1 PASS (100% job match) · "
            if passed_stage1
            else ("Semantic Intent Verified · " if (borderline_intent and recommended) else "")
        )
        reasoning = f"{prefix}{str(item.get('reasoning', '')).strip()}"

        merged_bucket = (
            "qualified_pass"
            if (passed_stage1 or (borderline_intent and recommended))
            else str(base.get("screeningBucket") or ("near_match_review" if borderline_intent else "irrelevant_off_field"))
        )

        merged.append({
            "candidateId": cid,
            "aiScore": final_score,
            "skillMatchScore": skill_pct,
            "responsibilityMatchScore": resp_score,
            "experienceScore": exp_pct,
            "matchedSkills": (base.get("matchedSkills") or [])[:12],
            "missingSkills": (base.get("missingSkills") or [])[:12],
            "aiReasoning": reasoning[:600],
            "recommendedShortlist": recommended,
            "aiEvaluated": True,
            "passedStage1": passed_stage1 or (borderline_intent and recommended),
            "screeningBucket": merged_bucket,
        })

    for cid, base in baselines.items():
        if cid and cid not in seen_ids:
            seen_ids.add(cid)
            base_score = int(base.get("baselineScore", 0))
            skill_pct = int(base.get("skillCoveragePct", base_score))
            exp_pct = int(base.get("experienceScore", 0))
            passed_stage1 = bool(base.get("passedStage1", False))
            failed_pillars = base.get("failedPillars") or []
            extra_matched = base.get("additionalMatchedSkills") or []
            extra_note = f"; extra skills: {', '.join(extra_matched[:4])}" if extra_matched else ""

            if passed_stage1:
                if len(ai_scores) > 0:
                    reason = (
                        f"Stage-1 PASS (Exp {base.get('yearsExperience', 0):g}y{extra_note}) — outside AI Top-K batch."
                    )
                    recommended = False
                else:
                    reason = (
                        f"Stage-1 PASS (100% Skills, Degree & Exp {base.get('yearsExperience', 0):g}y{extra_note})."
                    )
                    recommended = bool(base_score >= shortlist_threshold)
            else:
                fail_str = ", ".join(failed_pillars[:4]) if failed_pillars else "Below criteria"
                reason = (
                    f"Stage-1 NOT PASSED ({fail_str}). Skipped AI call to save tokens."
                )
                recommended = False

            merged.append({
                "candidateId": cid,
                "aiScore": base_score,
                "skillMatchScore": skill_pct,
                "responsibilityMatchScore": int(base.get("responsibilityMatchEst", base_score)),
                "experienceScore": exp_pct,
                "matchedSkills": (base.get("matchedSkills") or [])[:12],
                "missingSkills": (base.get("missingSkills") or [])[:12],
                "aiReasoning": reason[:600],
                "recommendedShortlist": recommended,
                "aiEvaluated": False,
                "passedStage1": passed_stage1,
                "screeningBucket": str(
                    base.get("screeningBucket") or ("qualified_pass" if passed_stage1 else "irrelevant_off_field")
                ),
            })

    merged.sort(
        key=lambda row: (
            0 if row["passedStage1"] else 1,
            0 if row["aiEvaluated"] else 1,
            -row["aiScore"],
            -row["skillMatchScore"],
            -row["responsibilityMatchScore"],
            -row.get("experienceScore", 0),
            row["candidateId"],
        )
    )
    for idx, row in enumerate(merged, start=1):
        row["aiRank"] = idx

    return {
        "agent": "cv_screening_agent",
        "rankedCandidates": merged,
    }
