"""Mock Interview, Conversational Empathy & Proctoring Security Agent.

Provides:
- Deterministic bilingual (EN/BN) candidate intent classification
  (strong_answer, partial_or_brief, dont_know_or_skip, clarification_request, off_topic)
- Standardized 6-question scored technical/responsibility core blueprint generator
- Personalized 3-question unscored warm-up/project/experience generator
- Human-like adaptive follow-up and single gentle conceptual pivot engine
- Topic-bundled fairness-locked evaluation (core scored only; warm-up qualitative only)
- Objective browser proctoring security integrity scoring
"""

from __future__ import annotations

import re
from typing import Any


def _tokens(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9#+.]{2,}|[\u0980-\u09ff]{2,}", text.lower()))


DONT_KNOW_PATTERNS = [
    r"\bi\s*(?:do\s*not|don'?t|dont)\s*know\b",
    r"\bno\s+idea\b",
    r"\bnot\s+sure\b",
    r"\bunsure\b",
    r"\bhaven'?t\s+(?:used|worked|tried|touched)\b",
    r"\bhave\s+not\s+(?:used|worked|tried|touched)\b",
    r"\bnever\s+(?:used|worked|tried)\b",
    r"\bno\s+(?:experience|knowledge|background|exposure)\b",
    r"\bnot\s+familiar\b",
    r"\bunfamiliar\b",
    r"\bcan'?t\s+(?:answer|recall|remember|explain)\b",
    r"\bcannot\s+(?:answer|recall|remember|explain)\b",
    r"\bunable\s+to\s+answer\b",
    r"^\s*(?:please\s+)?(?:skip|pass)(?:\s+(?:this\s+question|the\s+question|this\s+one|this|question|for\s+now|please))*\s*[.!?।]*\s*$",
    r"\b(?:want\s+to|would\s+like\s+to|prefer\s+to|can\s+i|let'?s)\s+(?:skip|pass)\b",
    r"\bdon'?t\s+remember\b",
    r"জানি\s*না",
    r"জানিনা",
    r"ধারণা\s*নেই",
    r"নিশ্চিত\s*নই",
    r"অভিজ্ঞতা\s*নেই",
    r"ব্যবহার\s*করিনি",
    r"কাজ\s*করিনি",
    r"শিখিনি",
    r"পারব\s*না",
    r"পারবো\s*না",
    r"মনে\s*পড়ছে\s*না",
    r"মনে\s*নেই",
    r"স্কিপ\s*(?:করতে\s*চাই|করুন|প্লিজ)?",
    r"এড়িয়ে\s*যেতে\s*চাই",
]

CLARIFICATION_REQUEST_PATTERNS = [
    r"\bcan\s+you\s+(?:rephrase|repeat|clarify|explain)\b",
    r"\bcould\s+you\s+(?:rephrase|repeat|clarify|explain)\b",
    r"\bwhat\s+do\s+you\s+mean\b",
    r"\bmore\s+context\b",
    r"আবার\s*বলুন",
    r"ব্যাখ্যা\s*করুন",
    r"সহজভাবে\s*বলবেন",
]

CLARIFICATION_SHORT_PATTERNS = [
    r"\bdidn'?t\s+understand\b",
    r"\bdid\s+not\s+understand\b",
    r"\bnot\s+clear\b",
    r"বুঝিনি",
    r"বুঝতে\s*পারিনি",
    r"পরিষ্কার\s*নয়",
]

OFF_TOPIC_SINGLE_TOKENS = {
    "hi", "hello", "hey", "ok", "okay", "yes", "no", "test", "testing",
    "asdf", "qwerty", "abc", "123", "none", "na", "n/a", "...", "..", "-",
    "হ্যাঁ", "না", "হুম", "ওকে", "ঠিক আছে",
}


def _skill_mentioned(skill: str, text_lower: str) -> bool:
    s = (skill or "").strip().lower()
    if not s:
        return False
    t = (text_lower or "").lower()
    # Handle tokens with punctuation like C#, C++, Node.js while preventing "go" matching "good"
    esc = re.escape(s)
    pattern = rf"(?<![a-z0-9\u0980-\u09ff]){esc}(?![a-z0-9\u0980-\u09ff])"
    return bool(re.search(pattern, t))


def detect_intent_label(answer_text: str, required_skills: list[str] | None = None) -> str:
    clean = re.sub(r"\s+", " ", str(answer_text or "")).strip()
    if not clean:
        return "dont_know_or_skip"

    lower = clean.lower()
    words = re.findall(r"\S+", clean)
    word_count = len(words)

    # Check explicit clarification request first (avoid misfiring on past-tense stories like "I didn't understand at first, so I...")
    if word_count <= 28:
        for pat in CLARIFICATION_REQUEST_PATTERNS:
            if re.search(pat, lower):
                return "clarification_request"
    if word_count <= 12:
        for pat in CLARIFICATION_SHORT_PATTERNS:
            if re.search(pat, lower):
                return "clarification_request"

    # Check bare "sorry" / "idk" / "pass" / "skip" without letting normal polite answers misfire
    if re.fullmatch(r"[\s.!?,।]*(?:sorry|i'?m sorry|i am sorry|my apologies|my bad|pass|skip|idk|সরি|দুঃখিত)[\s.!?,।]*", lower):
        return "dont_know_or_skip"

    has_dont_know_phrase = any(re.search(pat, lower) for pat in DONT_KNOW_PATTERNS)
    if has_dont_know_phrase:
        if word_count <= 20:
            return "dont_know_or_skip"
        tech_hits = sum(1 for s in (required_skills or []) if _skill_mentioned(s, lower))
        if tech_hits == 0 and word_count <= 32:
            return "dont_know_or_skip"

    # Check trivial/off-topic/gibberish replies
    alnum_only = re.sub(r"[^a-zA-Z0-9\u0980-\u09ff]", "", lower)
    if len(alnum_only) <= 2:
        return "off_topic"
    if word_count <= 2 and lower.strip(".,!?। ") in OFF_TOPIC_SINGLE_TOKENS:
        return "off_topic"
    if re.fullmatch(r"[0-9\s.,!?-]+", clean):
        return "off_topic"

    # Check strong vs partial answer using boundary-aware skill matching
    skill_matches = sum(1 for s in (required_skills or []) if _skill_mentioned(s, lower))
    if word_count >= 30 or (word_count >= 12 and skill_matches >= 2) or (word_count >= 16 and skill_matches >= 1):
        return "strong_answer"
    return "partial_or_brief"


def classify_candidate_intent(payload: dict[str, Any]) -> dict[str, Any]:
    answer_text = str(payload.get("candidateAnswer", "")).strip()
    required_skills = [str(s).strip() for s in (payload.get("requiredSkills", []) or []) if str(s).strip()]
    intent = detect_intent_label(answer_text, required_skills)
    return {
        "agent": "mock_interview_agent",
        "detectedIntent": intent,
    }


def _clean_list(items: Any, limit: int = 12) -> list[str]:
    if not isinstance(items, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for raw in items:
        s = re.sub(r"\s+", " ", str(raw or "")).strip()
        if not s:
            continue
        key = s.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(s)
        if len(out) >= limit:
            break
    return out


def _difficulty_tier(experience_level: str, job_title: str = "") -> str:
    combined = f"{experience_level or ''} {job_title or ''}".lower()
    if re.search(r"\b(intern|trainee|fresher|entry|junior|jr\.?|graduate|0\s*[-–]\s*1|0\s*[-–]\s*2|1\s*year)\b", combined):
        return "junior"
    if re.search(r"\b(senior|sr\.?|lead|staff|principal|architect|director|head|vp|manager|6\+|7\+|8\+|10\+)\b", combined):
        return "senior"
    return "mid"


def _is_technical_role(job_title: str, department: str, required_skills: list[str]) -> bool:
    combined = f"{job_title or ''} {department or ''} {' '.join(required_skills or [])}".lower()
    non_tech_hints = (
        "sales", "business development", "marketing", "seo", "content writer",
        "copywriter", "hr", "human resource", "recruiter", "talent",
        "accountant", "accounting", "finance", "audit", "admin",
        "customer support", "customer service", "reception", "operations executive",
        "graphic design", "video editor", "social media",
    )
    tech_hints = (
        "engineer", "developer", "programmer", "software", "backend", "frontend",
        "fullstack", "full-stack", "devops", "sre", "cloud", "data scientist",
        "machine learning", "ml ", "ai engineer", "qa ", "automation", "security",
        "python", "javascript", "typescript", "react", "node", "java", "django",
        "fastapi", "sql", "docker", "kubernetes", "aws", "git", "api",
    )
    if any(t in combined for t in tech_hints):
        return True
    if any(n in combined for n in non_tech_hints):
        return False
    return True


def _anchored_rubric(target: str, tier: str, language: str, focus: str) -> str:
    if language == "bn":
        lvl = "জুনিয়র" if tier == "junior" else "সিনিয়র" if tier == "senior" else "মিড-লেভেল"
        return (
            f"{lvl} মানদণ্ড ({target}): {focus} "
            "০–২৪: উত্তর নেই/অপ্রাসঙ্গিক/ভুল। "
            "২৫–৪৯: কেবল প্রাথমিক ধারণা বা ট্রান্সফারেবল যুক্তি। "
            "৫০–৭৪: বাস্তবসম্মত সঠিক পদ্ধতি, কিছু ঘাটতি থাকতে পারে। "
            "৭৫–১০০: স্পষ্ট উদাহরণ, ট্রেড-অফ ও ঝুঁকি বিবেচনাসহ গভীর উত্তর।"
        )
    lvl = "Junior" if tier == "junior" else "Senior" if tier == "senior" else "Mid-level"
    return (
        f"{lvl} anchor ({target}): {focus} "
        "0-24: Missing/off-topic/incorrect. "
        "25-49: Surface-level or conceptual pivot reasoning only. "
        "50-74: Practical, accurate approach with minor gaps or missing trade-offs. "
        "75-100: Concrete, level-appropriate depth covering trade-offs and edge cases."
    )


def fallback_generate_core_questions(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip() or "Role"
    department = str(payload.get("department", "")).strip()
    experience_level = str(payload.get("experienceLevel", "")).strip()
    responsibilities = _clean_list(payload.get("responsibilities", []), 10)
    required_skills = _clean_list(payload.get("requiredSkills", []), 12)
    language = str(payload.get("language", "en")).strip().lower()

    tier = _difficulty_tier(experience_level, job_title)
    is_tech = _is_technical_role(job_title, department, required_skills)

    skills = required_skills or [job_title]
    resps = responsibilities or [
        f"Deliver reliable, maintainable {job_title} outcomes",
        (
            "Debug production issues and protect system reliability"
            if is_tech
            else f"Resolve urgent workflow issues and protect {job_title} quality"
        ),
    ]

    def pick_skill(idx: int) -> str:
        return skills[idx % len(skills)]

    def pick_resp(idx: int) -> str:
        return resps[idx % len(resps)]

    s0, s1, s2, s3, s4 = pick_skill(0), pick_skill(1), pick_skill(2), pick_skill(3), pick_skill(4)
    r0, r1 = pick_resp(0), pick_resp(1)

    if language == "bn":
        if is_tech:
            q1 = (
                f"{job_title} পদের জন্য {s0} ব্যবহার করে একটি ছোট ও নির্ভরযোগ্য কাজ কীভাবে সাজাবেন?"
                if tier == "junior"
                else f"{job_title} পদের জন্য {s0} ব্যবহার করে একটি প্রোডাকশন-মানের কাজ কীভাবে ডিজাইন করবেন? গুরুত্বপূর্ণ ট্রেড-অফগুলো সংক্ষেপে বলুন।"
            )
            q2 = (
                f"{s1} নিয়ে কাজ করার সময় আপনি কীভাবে পরিষ্কার ও সহজে বোঝা যায় এমন সমাধান তৈরি করেন?"
                if tier == "junior"
                else f"বাস্তব কোনো ফিচার বা ওয়ার্কফ্লো বানানোর সময় {s1} ব্যবহার করে আপনি পারফরম্যান্স ও রক্ষণাবেক্ষণযোগ্যতা কীভাবে বজায় রাখেন?"
            )
            q4 = f"{s2} ব্যবহার করার সময় কোন সাধারণ ভুল বা বটলনেক বেশি দেখা যায় এবং আপনি তা কীভাবে প্রতিরোধ করেন?"
            q5 = (
                f"ধরুন \"{r1}\" সংশ্লিষ্ট কাজে {s3}-এ একটি বাগ বা সমস্যা দেখা দিল। কীভাবে ধাপে ধাপে সেটি খুঁজে ঠিক করবেন?"
                if tier == "junior"
                else f"ধরুন প্রোডাকশনে \"{r1}\" সংশ্লিষ্ট একটি সমস্যা হঠাৎ দেখা দিল যেখানে {s3} যুক্ত আছে। আপনি কীভাবে রুট কজ খুঁজে সমাধান করবেন?"
            )
            q6 = (
                f"কোনো কাজ শেষ করার আগে {s4} ও টেস্টিংয়ের ক্ষেত্রে কোন ২-৩টি বিষয় অবশ্যই চেক করেন?"
                if tier == "junior"
                else f"সিস্টেম বা টিম বড় হওয়ার সাথে সাথে {s4} এবং টেস্টিং/সিকিউরিটির মান ধরে রাখতে আপনি কোন নীতিগুলো অনুসরণ করেন?"
            )
        else:
            q1 = f"{job_title} পদের জন্য {s0} ব্যবহার করে আপনার প্রতিদিনের কাজ কীভাবে পরিকল্পিত ও কার্যকরভাবে করবেন?"
            q2 = f"বাস্তব কাজে {s1} ব্যবহার করার সময় মান ও সময়ানুবর্তিতা বজায় রাখতে আপনি কোন পদ্ধতি অনুসরণ করেন?"
            q4 = f"{s2} সংক্রান্ত কাজে সাধারণত কী কী ভুল বা বাধা দেখা যায় এবং আপনি সেগুলো কীভাবে এড়িয়ে চলেন?"
            q5 = f"ধরুন \"{r1}\" নিয়ে হঠাৎ একটি জরুরি সমস্যা দেখা দিল যেখানে {s3} যুক্ত। আপনি কীভাবে পরিস্থিতি সামলে সমাধান করবেন?"
            q6 = f"কাজের চাপ বা টিমের আকার বাড়লে {s4} এবং কাজের মান ও গোপনীয়তা ধরে রাখতে আপনি কী করেন?"

        core = [
            {
                "id": "core-1",
                "section": "core_scored",
                "scored": True,
                "category": "Core Skill",
                "targetSkillOrResp": s0,
                "question": q1,
                "rubric": _anchored_rubric(s0, tier, "bn", "বাস্তব প্রয়োগ ও ট্রেড-অফ/পরিকল্পনা বোঝাপড়া।"),
                "pivotGuidance": f"{s0}-এর সাথে সরাসরি অভিজ্ঞতা না থাকলে, একই ধরনের সমস্যা সমাধানে অন্য কোনো টুল বা পদ্ধতি কীভাবে ব্যবহার করবেন তা জানতে চান।",
                "timeLimitSec": 180,
            },
            {
                "id": "core-2",
                "section": "core_scored",
                "scored": True,
                "category": "Practical Implementation",
                "targetSkillOrResp": s1,
                "question": q2,
                "rubric": _anchored_rubric(s1, tier, "bn", "হ্যান্ডস-অন অভ্যাস ও স্পষ্ট কার্যপদ্ধতি।"),
                "pivotGuidance": f"সরাসরি {s1} ব্যবহার না করে থাকলে, যেকোনো কাজে মান ও ধারাবাহিকতা ভালো রাখার মৌলিক কৌশল জিজ্ঞাসা করুন।",
                "timeLimitSec": 180,
            },
            {
                "id": "core-3",
                "section": "core_scored",
                "scored": True,
                "category": "Role Responsibility",
                "targetSkillOrResp": r0,
                "question": f"এই পদের একটি মূল দায়িত্ব হলো: \"{r0}\"। প্রথম ৩০ দিনে কাজটি সফলভাবে সামলাতে আপনার ধাপে ধাপে পরিকল্পনা কী হবে?",
                "rubric": _anchored_rubric(r0, tier, "bn", "অগ্রাধিকার নির্ধারণ ও বাস্তবসম্মত ৩০-দিনের পরিকল্পনা।"),
                "pivotGuidance": "নতুন কোনো বড় দায়িত্ব শুরু করার সময় কীভাবে ঝুঁকি চিহ্নিত ও অগ্রাধিকার সাজান তা সাধারণ উদাহরণসহ জানতে চান।",
                "timeLimitSec": 180,
            },
            {
                "id": "core-4",
                "section": "core_scored",
                "scored": True,
                "category": "Risk & Process" if not is_tech else "Architecture & Tooling",
                "targetSkillOrResp": s2,
                "question": q4,
                "rubric": _anchored_rubric(s2, tier, "bn", "সীমাবদ্ধতা বোঝা ও প্রতিরোধমূলক চিন্তা।"),
                "pivotGuidance": f"{s2} না জানা থাকলে, কাজে সাধারণ বাধা খুঁজে বের করতে ও ভুল কমাতে কী কী চেক করেন তা জানতে চান।",
                "timeLimitSec": 180,
            },
            {
                "id": "core-5",
                "section": "core_scored",
                "scored": True,
                "category": "Problem Solving" if not is_tech else "Reliability & Debugging",
                "targetSkillOrResp": f"{s3} / {r1}",
                "question": q5,
                "rubric": _anchored_rubric(f"{s3} / {r1}", tier, "bn", "রুট কজ বিশ্লেষণ, দ্রুত মিটিগেশন ও পুনরাবৃত্তি রোধ।"),
                "pivotGuidance": "নির্দিষ্ট টুলটির কথা বাদ দিয়ে, হঠাৎ কোনো জরুরি সমস্যা এলে কীভাবে ধাপে ধাপে তদন্ত ও স্থিতিশীল করবেন তা জিজ্ঞাসা করুন।",
                "timeLimitSec": 180,
            },
            {
                "id": "core-6",
                "section": "core_scored",
                "scored": True,
                "category": "Quality & Scale",
                "targetSkillOrResp": s4,
                "question": q6,
                "rubric": _anchored_rubric(s4, tier, "bn", "মান, নিরাপত্তা ও স্কেল করার শৃঙ্খলা।"),
                "pivotGuidance": "যেকোনো প্রজেক্ট বড় হলে মান ও নিরাপত্তা বজায় রাখার জন্য কোন ২-৩টি অভ্যাস সবচেয়ে জরুরি মনে করেন তা জানতে চান।",
                "timeLimitSec": 180,
            },
        ]
    else:
        if is_tech:
            q1 = (
                f"For this {job_title} role, how would you approach building a clean, reliable basic feature using {s0}?"
                if tier == "junior"
                else f"How would you design a production-ready workflow using {s0} for this {job_title} role, and what key trade-offs would you watch closely?"
            )
            q2 = (
                f"When working with {s1}, what practical habits help you keep your work accurate, readable, and easy for teammates to review?"
                if tier == "junior"
                else f"When building features with {s1}, how do you structure your work to stay fast, reliable, and easy for teammates to maintain?"
            )
            q4 = (
                f"What is one common mistake people run into with {s2}, and how do you avoid or double-check against it?"
                if tier == "junior"
                else f"What common pitfalls, bottlenecks, or failure modes come up with {s2}, and how do you guard against them?"
            )
            q5 = (
                f"Suppose a bug pops up in \"{r1}\" involving {s3}. Walk through the steps you would take to find the cause and ask for help or fix it safely."
                if tier == "junior"
                else f"Imagine a live issue hits \"{r1}\" where {s3} is involved. Walk through how you would diagnose the root cause, stabilize it, and prevent it from coming back."
            )
            q6 = (
                f"Before calling a task using {s4} finished, what 2-3 checks do you run to protect quality and security?"
                if tier == "junior"
                else f"As traffic or team size grows, how do you maintain quality, security, and scalability around {s4}?"
            )
        else:
            q1 = (
                f"For this {job_title} role, how would you plan and execute a day-to-day task using {s0} accurately?"
                if tier == "junior"
                else f"How would you design a reliable, repeatable process using {s0} for this {job_title} role, and what trade-offs matter most?"
            )
            q2 = f"When delivering work with {s1}, how do you stay organized, hit deadlines, and keep quality consistent for your team?"
            q4 = f"What common mistakes, delays, or blind spots happen with {s2}, and how do you catch them early?"
            q5 = f"Imagine an urgent problem hits \"{r1}\" involving {s3}. Walk through how you would investigate the issue, communicate with stakeholders, and prevent it from recurring."
            q6 = f"As workload or team size grows, how do you maintain quality, compliance, and consistency around {s4}?"

        core = [
            {
                "id": "core-1",
                "section": "core_scored",
                "scored": True,
                "category": "Core Skill",
                "targetSkillOrResp": s0,
                "question": q1,
                "rubric": _anchored_rubric(s0, tier, "en", "Practical application and reasoning."),
                "pivotGuidance": f"If unfamiliar with {s0} specifically, ask how they would solve the same underlying problem using a similar tool or pattern they know.",
                "timeLimitSec": 180,
            },
            {
                "id": "core-2",
                "section": "core_scored",
                "scored": True,
                "category": "Practical Implementation",
                "targetSkillOrResp": s1,
                "question": q2,
                "rubric": _anchored_rubric(s1, tier, "en", "Hands-on execution habits, clarity, and maintainability."),
                "pivotGuidance": f"If they haven't used {s1}, ask what practices help them keep any work clean, accurate, and dependable.",
                "timeLimitSec": 180,
            },
            {
                "id": "core-3",
                "section": "core_scored",
                "scored": True,
                "category": "Role Responsibility",
                "targetSkillOrResp": r0,
                "question": f"One primary responsibility in this role is: \"{r0}\". How would you approach owning that in your first 30 days?",
                "rubric": _anchored_rubric(r0, tier, "en", "Prioritization and realistic first-30-day execution."),
                "pivotGuidance": "Ask how they generally break down an unfamiliar responsibility and decide what to tackle first.",
                "timeLimitSec": 180,
            },
            {
                "id": "core-4",
                "section": "core_scored",
                "scored": True,
                "category": "Risk & Process" if not is_tech else "Architecture & Tooling",
                "targetSkillOrResp": s2,
                "question": q4,
                "rubric": _anchored_rubric(s2, tier, "en", "Pitfall awareness and proactive prevention."),
                "pivotGuidance": f"If they lack direct {s2} exposure, ask conceptually how they spot bottlenecks and prevent silent mistakes in a multi-step workflow.",
                "timeLimitSec": 180,
            },
            {
                "id": "core-5",
                "section": "core_scored",
                "scored": True,
                "category": "Problem Solving" if not is_tech else "Reliability & Debugging",
                "targetSkillOrResp": f"{s3} / {r1}",
                "question": q5,
                "rubric": _anchored_rubric(f"{s3} / {r1}", tier, "en", "Calm triage, root-cause isolation, and prevention."),
                "pivotGuidance": "Drop the specific tool name and ask how they calmly isolate and resolve an urgent problem step by step.",
                "timeLimitSec": 180,
            },
            {
                "id": "core-6",
                "section": "core_scored",
                "scored": True,
                "category": "Quality & Scale",
                "targetSkillOrResp": s4,
                "question": q6,
                "rubric": _anchored_rubric(s4, tier, "en", "Quality, security/compliance, and scaling discipline."),
                "pivotGuidance": "Ask for the 2-3 habits they always rely on to protect quality and reliability when a project or workload grows.",
                "timeLimitSec": 180,
            },
        ]

    return {
        "agent": "mock_interview_agent",
        "questions": core,
    }


def fallback_generate_warmup_questions(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip() or "Role"
    experience_level = str(payload.get("experienceLevel", "")).strip()
    candidate_skills = _clean_list(payload.get("candidateSkills", []), 6)
    candidate_summary = str(payload.get("candidateSummary", "")).strip()
    language = str(payload.get("language", "en")).strip().lower()

    tier = _difficulty_tier(experience_level, job_title)
    skill_hint = ", ".join(candidate_skills[:2])
    has_bg = bool(candidate_summary or skill_hint)

    if language == "bn":
        warmups = [
            {
                "id": "warmup-1",
                "section": "warmup_unscored",
                "scored": False,
                "category": "Warm-Up",
                "targetSkillOrResp": "Background & Motivation",
                "question": f"স্বাগতম! শুরুতে সংক্ষেপে আপনার সম্পর্কে বলুন এবং এই {job_title} পদটি আপনাকে কেন আকর্ষণ করেছে?",
                "rubric": "অমূল্যায়িত (Unscored): শুধু ব্যক্তিগত প্রেক্ষাপট ও আগ্রহ বোঝার জন্য।",
                "pivotGuidance": "সহজভাবে আপনার বর্তমান পড়াশোনা বা কাজের অভিজ্ঞতা নিয়ে ২-৩ লাইন বলুন।",
                "timeLimitSec": 150,
            },
            {
                "id": "warmup-2",
                "section": "warmup_unscored",
                "scored": False,
                "category": "Experience & Project",
                "targetSkillOrResp": "Past Project",
                "question": (
                    f"আপনার সিভিতে {skill_hint} সংক্রান্ত অভিজ্ঞতা দেখা যাচ্ছে। এমন একটি প্রজেক্ট বা কাজের কথা বলুন যেটি নিয়ে আপনি গর্বিত—আপনার মূল ভূমিকা কী ছিল?"
                    if skill_hint
                    else "এমন একটি প্রজেক্ট বা কাজের অভিজ্ঞতা শেয়ার করুন যেটি নিয়ে আপনি সবচেয়ে গর্বিত—সেখানে আপনার ভূমিকা কী ছিল?"
                ),
                "rubric": "অমূল্যায়িত (Unscored): প্রার্থীর বাস্তব কাজের প্রেক্ষাপট বোঝার জন্য।",
                "pivotGuidance": "বড় কোনো প্রজেক্ট না থাকলে, একাডেমিক বা পার্সোনাল যেকোনো ছোট কাজের উদাহরণ দিন।",
                "timeLimitSec": 150,
            },
            {
                "id": "warmup-3",
                "section": "warmup_unscored",
                "scored": False,
                "category": "Working Style",
                "targetSkillOrResp": "Learning & Collaboration",
                "question": (
                    "নতুন কোনো টেকনোলজি বা অপরিচিত দায়িত্ব সামনে এলে আপনি সাধারণত কীভাবে তা শিখে কাজে লাগান?"
                    if has_bg
                    else "টিমে কাজ করার সময় আপনি কীভাবে যোগাযোগ ও সময় ব্যবস্থাপনা সামলান?"
                ),
                "rubric": "অমূল্যায়িত (Unscored): কাজের ধরন ও শেখার মানসিকতা বোঝার জন্য।",
                "pivotGuidance": "নতুন কিছু শেখার ক্ষেত্রে আপনার নিজের সাধারণ কৌশলটি শেয়ার করুন।",
                "timeLimitSec": 120,
            },
        ]
    else:
        warmups = [
            {
                "id": "warmup-1",
                "section": "warmup_unscored",
                "scored": False,
                "category": "Warm-Up",
                "targetSkillOrResp": "Background & Motivation",
                "question": f"Welcome! To start us off casually, tell me a bit about yourself and what sparked your interest in this {job_title} role.",
                "rubric": "Unscored warm-up: gathers background context and motivation only.",
                "pivotGuidance": "Feel free to share just 2-3 lines about what you've been working on or learning recently.",
                "timeLimitSec": 150,
            },
            {
                "id": "warmup-2",
                "section": "warmup_unscored",
                "scored": False,
                "category": "Experience & Project",
                "targetSkillOrResp": "Past Project",
                "question": (
                    f"I noticed experience with {skill_hint} in your profile. Could you walk me through one project or piece of work you're proud of and your exact part in it?"
                    if skill_hint
                    else (
                        "Tell me about a coursework, personal, or freelance project you're proud of—what problem were you solving and what was your role?"
                        if tier == "junior"
                        else "Tell me about a project or past work experience you're proud of—what problem were you solving and what was your role?"
                    )
                ),
                "rubric": "Unscored warm-up: understands real project ownership and context only.",
                "pivotGuidance": "If you haven't done a large workplace project yet, a university, freelance, or personal project works great too.",
                "timeLimitSec": 150,
            },
            {
                "id": "warmup-3",
                "section": "warmup_unscored",
                "scored": False,
                "category": "Working Style",
                "targetSkillOrResp": "Learning & Collaboration",
                "question": (
                    "When you run into a tool or problem you haven't seen before, how do you typically ramp up and get unstuck?"
                    if has_bg
                    else "How do you usually collaborate with teammates when priorities shift or deadlines get tight?"
                ),
                "rubric": "Unscored warm-up: captures working style and learning habits only.",
                "pivotGuidance": "Just share the habit or first step that usually works best for you.",
                "timeLimitSec": 120,
            },
        ]

    return {
        "agent": "mock_interview_agent",
        "questions": warmups,
    }


def fallback_generate_questions(payload: dict[str, Any]) -> dict[str, Any]:
    mode = str(payload.get("mode", "full")).strip().lower()
    if mode == "core_only":
        return fallback_generate_core_questions(payload)
    if mode == "warmup_only":
        return fallback_generate_warmup_questions(payload)

    warmups = fallback_generate_warmup_questions(payload)["questions"]
    core = fallback_generate_core_questions(payload)["questions"]
    return {
        "agent": "mock_interview_agent",
        "questions": warmups + core,
    }


def _pivot_question_text(
    current_q: dict[str, Any],
    job_title: str,
    required_skills: list[str],
    language: str,
) -> str:
    guidance = str(current_q.get("pivotGuidance", "")).strip()
    target = str(current_q.get("targetSkillOrResp", "")).strip() or job_title

    if language == "bn":
        has_bn = bool(re.search(r"[\u0980-\u09FF]", guidance))
        if guidance and has_bn:
            direct_bn = (
                guidance
                .replace("কীভাবে ব্যবহার করবেন তা জানতে চান।", "কীভাবে ব্যবহার করবেন?")
                .replace("কীভাবে সাজান তা সাধারণ উদাহরণসহ জানতে চান।", "কীভাবে সাজান?")
                .replace("কী কী চেক করেন তা জানতে চান।", "কী কী চেক করেন?")
                .replace("তা সাধারণ উদাহরণসহ জানতে চান।", "—একটি সাধারণ উদাহরণসহ বলবেন কি?")
                .replace("তা জানতে চান।", "?")
                .replace("জানতে চান।", "?")
            )
            return f"কোনো নির্দিষ্ট টুলের বাইরে, সাধারণ ধারণা থেকে চিন্তা করলে—{direct_bn}"
        return f"{target} সরাসরি ব্যবহার না করে থাকলে, একই ধরনের সমস্যা আপনি অন্য কোনো পদ্ধতি বা সাধারণ লজিক দিয়ে কীভাবে সমাধান করবেন?"
    if guidance:
        has_bn_only = bool(re.search(r"[\u0980-\u09FF]", guidance))
        if not has_bn_only:
            cleaned_g = re.sub(
                r"^(?:ask|prompt)\s+(?:them\s+to\s+|how\s+they\s+would\s+|how\s+they\s+)",
                "how would you ",
                guidance,
                flags=re.IGNORECASE,
            ).strip()
            cleaned_g = re.sub(r"\bthey\s+would\b", "you would", cleaned_g, flags=re.IGNORECASE)
            cleaned_g = re.sub(r"\btheir\b", "your", cleaned_g, flags=re.IGNORECASE)
            cleaned_g = re.sub(r"\bthey\b", "you", cleaned_g, flags=re.IGNORECASE)
            cleaned_g = re.sub(r"\bhow would you\s+would\b", "how would you", cleaned_g, flags=re.IGNORECASE)
            if cleaned_g.lower().startswith(("if ", "drop ", "focus on ")):
                return (
                    f"No problem skipping the exact tool name. From a practical angle, if you had to handle a similar challenge around {target} using concepts you already know, how would you approach it?"
                )
            if cleaned_g.lower().startswith("how would you "):
                return f"Taking a step back from the specific tool—{cleaned_g.rstrip('.')}?"
            if "?" in cleaned_g:
                return cleaned_g
    fallback_skill = next((s for s in required_skills if s.lower() not in target.lower()), "")
    if fallback_skill:
        return f"Setting {target} aside for a moment, how would you tackle that kind of problem conceptually—or using something closer to {fallback_skill}?"
    return f"Setting {target} aside for a moment, how would you reason through that problem conceptually using tools or habits you're already comfortable with?"


def generate_followup_question(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip() or "Role"
    required_skills = _clean_list(payload.get("requiredSkills", []), 12)
    responsibilities = _clean_list(payload.get("responsibilities", []), 8)
    candidate_answer = str(payload.get("candidateAnswer", "")).strip()
    current_q = payload.get("currentQuestion") or {}
    next_planned = payload.get("nextPlannedQuestion") or {}
    topic_state = payload.get("currentTopicState") or {}
    covered_skills = {s.lower() for s in _clean_list(payload.get("coveredSkills", []), 20)}
    language = str(payload.get("language", "en")).strip().lower()

    parent_id = str(current_q.get("id") or payload.get("parentQuestionId") or payload.get("questionId") or "q-1")
    current_section = str(current_q.get("section") or ("warmup_unscored" if current_q.get("scored") is False else "core_scored"))
    current_scored = bool(current_q.get("scored", current_section != "warmup_unscored"))
    target_label = str(current_q.get("targetSkillOrResp") or job_title)

    follow_up_used = bool(topic_state.get("followUpUsed", False))
    pivot_used = bool(topic_state.get("pivotUsed", False))
    clarification_used = bool(topic_state.get("clarificationUsed", False))

    intent = str(payload.get("detectedIntent", "")).strip() or detect_intent_label(candidate_answer, required_skills)
    next_question_text = str(next_planned.get("question", "")).strip()
    has_next = bool(next_question_text)

    def advance_response(ack_en: str, ack_bn: str) -> dict[str, Any]:
        ack = ack_bn if language == "bn" else ack_en
        if has_next:
            return {
                "agent": "mock_interview_agent",
                "detectedIntent": intent,
                "acknowledgement": ack,
                "action": "next_topic",
                "isFollowUp": False,
                "turnType": "main",
                "parentQuestionId": str(next_planned.get("id", "q-next")),
                "scored": bool(next_planned.get("scored", next_planned.get("section") != "warmup_unscored")),
                "category": str(next_planned.get("category", "Role Assessment")),
                "question": next_question_text,
                "rubric": str(next_planned.get("rubric", "")),
                "timeLimitSec": int(next_planned.get("timeLimitSec", 180) or 180),
            }
        return {
            "agent": "mock_interview_agent",
            "detectedIntent": intent,
            "acknowledgement": ack,
            "action": "complete",
            "isFollowUp": False,
            "turnType": "main",
            "parentQuestionId": "complete",
            "scored": False,
            "category": "Completed",
            "question": "",
            "rubric": "",
            "timeLimitSec": 0,
        }

    # 1. Clarification request -> politely simplify once without penalizing
    if intent == "clarification_request" and not clarification_used:
        orig_q = str(current_q.get("question") or payload.get("previousQuestion") or "").strip()
        if language == "bn":
            ack = "অবশ্যই, আরও সহজভাবে বলছি।"
            rephrased = f"সহজভাবে বললে: {target_label} নিয়ে আপনার অভিজ্ঞতা বা চিন্তাভাবনা জানতে চাই—একটি ছোট বাস্তব উদাহরণ দিলেও হবে। ({orig_q[:220]})"
        else:
            ack = "Of course—let me put that a bit more simply."
            rephrased = f"In short, I'd love to hear how you'd approach {target_label} in plain practical terms—even a small example or rough step-by-step plan works great."
        return {
            "agent": "mock_interview_agent",
            "detectedIntent": intent,
            "acknowledgement": ack,
            "action": "clarification",
            "isFollowUp": True,
            "turnType": "clarification",
            "parentQuestionId": parent_id,
            "scored": current_scored,
            "category": "Clarification",
            "question": rephrased,
            "rubric": str(current_q.get("rubric", "")),
            "timeLimitSec": 150,
        }

    # 2. Honest "I don't know" / "sorry" / skip -> warm acknowledgement + 1 gentle pivot, else move on gracefully
    if intent == "dont_know_or_skip":
        if not pivot_used:
            if language == "bn":
                ack = f"কোনো সমস্যাই নেই, সৎভাবে জানানোর জন্য ধন্যবাদ—সব টুল আগে থেকে জানা থাকা জরুরি নয়।"
            else:
                ack = f"No worries at all—I really appreciate your honesty, and it's totally fine if you haven't used this directly."
            return {
                "agent": "mock_interview_agent",
                "detectedIntent": intent,
                "acknowledgement": ack,
                "action": "pivot",
                "isFollowUp": True,
                "turnType": "pivot",
                "parentQuestionId": parent_id,
                "scored": current_scored,
                "category": "Alternative Angle",
                "question": _pivot_question_text(current_q, job_title, required_skills, language),
                "rubric": f"Assess transferable reasoning or problem-solving intuition related to {target_label} (partial credit eligible).",
                "timeLimitSec": 150,
            }
        return advance_response(
            "Totally fair—thank you for being upfront. Let's move right along to the next topic.",
            "একদম ঠিক আছে, সৎভাবে বলার জন্য ধন্যবাদ। চলুন পরের প্রশ্নটিতে যাই।",
        )

    # 3. Off-topic or gibberish -> polite redirect once, else move on
    if intent == "off_topic":
        if not pivot_used:
            if language == "bn":
                ack = "মনে হচ্ছে উত্তরটি প্রশ্নটার সাথে মেলেনি বা অসম্পূর্ণ রয়ে গেছে।"
                q_text = f"{target_label} সম্পর্কে সংক্ষেপে আপনার ধারণা বা অভিজ্ঞতা শেয়ার করবেন কি? জানা না থাকলে নির্দ্বিধায় বলতে পারেন।"
            else:
                ack = "It looks like that reply may have been accidental or incomplete."
                q_text = f"Would you like to share a quick thought on {target_label}? And if you're not sure, feel free to just say so and we'll move on."
            return {
                "agent": "mock_interview_agent",
                "detectedIntent": intent,
                "acknowledgement": ack,
                "action": "pivot",
                "isFollowUp": True,
                "turnType": "pivot",
                "parentQuestionId": parent_id,
                "scored": current_scored,
                "category": "Alternative Angle",
                "question": q_text,
                "rubric": str(current_q.get("rubric", "")),
                "timeLimitSec": 120,
            }
        return advance_response(
            "No problem—let's keep things moving to the next question.",
            "কোনো সমস্যা নেই—চলুন পরের প্রশ্নটিতে এগিয়ে যাই।",
        )

    # 4. Partial or brief answer -> 1 encouraging focused follow-up, else advance
    if intent == "partial_or_brief" and not follow_up_used and not pivot_used:
        if language == "bn":
            ack = "ভালো শুরু! বিষয়টি আরেকটু ভালোভাবে বুঝতে চাই।"
            q_text = (
                f"এই অভিজ্ঞতা বা {target_label} নিয়ে একটি ছোট বাস্তব উদাহরণ দেবেন—ঠিক কোন অংশটি আপনি নিজে করেছিলেন বা কী চ্যালেঞ্জ এসেছিল?"
                if current_scored
                else "বেশ ভালো! এর মধ্যে সবচেয়ে আকর্ষণীয় বা চ্যালেঞ্জিং অংশটি আপনার কাছে কী ছিল?"
            )
        else:
            ack = "Good start—thanks for sharing that."
            q_text = (
                f"Could you add one quick concrete detail on {target_label}—for instance, a decision you made or a trade-off you ran into?"
                if current_scored
                else "I'd love to hear just a bit more—what was the most interesting challenge or takeaway from that experience?"
            )
        return {
            "agent": "mock_interview_agent",
            "detectedIntent": intent,
            "acknowledgement": ack,
            "action": "followup",
            "isFollowUp": True,
            "turnType": "followup",
            "parentQuestionId": parent_id,
            "scored": current_scored,
            "category": "Follow-up",
            "question": q_text,
            "rubric": f"Probe concrete depth on {target_label} without penalizing concise opening replies.",
            "timeLimitSec": 150,
        }

    # 5. Strong answer on a scored core question -> probe once only if candidate named an uncovered required skill
    ans_lower = candidate_answer.lower()
    mentioned_new_skill = next(
        (s for s in required_skills if _skill_mentioned(s, ans_lower) and s.lower() not in covered_skills),
        None,
    )
    if (
        intent == "strong_answer"
        and current_scored
        and not follow_up_used
        and not pivot_used
        and mentioned_new_skill
        and has_next
    ):
        resp_hint = responsibilities[0] if responsibilities else f"keeping {job_title} systems reliable"
        if language == "bn":
            ack = f"খুব স্পষ্ট ব্যাখ্যা! আপনি {mentioned_new_skill}-এর কথা দারুণভাবে তুলে ধরেছেন।"
            q_text = f"সংক্ষেপে একটি ফলো-আপ: {mentioned_new_skill} নিয়ে কাজ করার সময় কোনো কঠিন এজ-কেস বা বাগ কীভাবে সামলেছিলেন?"
        else:
            ack = f"That was a really clear walkthrough—especially your point on {mentioned_new_skill}."
            q_text = f"One quick follow-up before we move on: what was the trickiest edge case or bottleneck you hit with {mentioned_new_skill} when {resp_hint.lower()}?"
        return {
            "agent": "mock_interview_agent",
            "detectedIntent": intent,
            "acknowledgement": ack,
            "action": "followup",
            "isFollowUp": True,
            "turnType": "followup",
            "parentQuestionId": parent_id,
            "scored": current_scored,
            "category": "Follow-up",
            "question": q_text,
            "rubric": f"Verify hands-on edge-case experience with {mentioned_new_skill}.",
            "timeLimitSec": 150,
        }

    # 6. Default: warm transition to next planned question (or complete)
    if current_scored:
        return advance_response(
            "Thanks for walking through that—that gives me a clear sense of your approach.",
            "সুন্দরভাবে ব্যাখ্যা করার জন্য ধন্যবাদ—আপনার কাজের ধরনটা পরিষ্কার হলো।",
        )
    return advance_response(
        "Great to hear about your background—thanks for sharing that!",
        "আপনার অভিজ্ঞতা শুনে ভালো লাগলো—শেয়ার করার জন্য ধন্যবাদ!",
    )


def _score_bundle(
    bundle: dict[str, Any],
    role_tokens: set[str],
    job_title: str,
) -> tuple[int, int, str]:
    q_text = str(bundle.get("question", ""))
    rubric = str(bundle.get("rubric", ""))
    target_skill = str(bundle.get("targetSkillOrResp", ""))
    turns = bundle.get("turns", []) or []

    if not turns:
        return 0, 0, "No answer was submitted for this core topic."

    combined_parts: list[str] = []
    honest_unknown_count = 0
    substantive_turns = 0
    pivot_answered = False

    for t in turns:
        ans = str(t.get("answerText", "")).strip()
        if not ans or ans == "(No answer provided)":
            continue
        intent = str(t.get("detectedIntent", "")).strip() or detect_intent_label(ans)
        t_type = str(t.get("turnType", "main"))
        if intent == "dont_know_or_skip":
            honest_unknown_count += 1
        elif intent != "clarification_request" and intent != "off_topic":
            combined_parts.append(ans)
            substantive_turns += 1
            if t_type == "pivot":
                pivot_answered = True

    if not combined_parts:
        if honest_unknown_count > 0:
            return 0, 65, f"Candidate honestly noted unfamiliarity with {target_skill or 'this topic'} and declined politely (no technical evidence scored)."
        return 0, 0, "No substantive answer was submitted for this core topic."

    combined_ans = " ".join(combined_parts)
    words = re.findall(r"\S+", combined_ans)
    word_count = len(words)
    ans_tokens = _tokens(combined_ans)
    target_tokens = role_tokens.union(_tokens(q_text + " " + rubric + " " + target_skill))
    overlap_ratio = len(ans_tokens.intersection(target_tokens)) / max(min(len(target_tokens), 8), 1)

    # Favor relevance & concrete substance over sheer length
    depth_score = min(40, int(round((min(word_count, 55) / 55.0) * 40)))
    relevance_score = min(60, int(round(min(overlap_ratio * 1.4, 1.0) * 60)))
    raw_score = max(20, min(95, depth_score + relevance_score))

    # If the candidate admitted not knowing the main tool but reasoned on the pivot, grant fair partial credit (capped at 68)
    if honest_unknown_count > 0 and pivot_answered:
        topic_score = max(25, min(68, int(round(raw_score * 0.8))))
        feedback = (
            f"Candidate was honest about unfamiliarity with the exact tool and earned partial credit "
            f"for reasoning through the conceptual pivot ({word_count} words)."
        )
    else:
        topic_score = raw_score
        if topic_score >= 75:
            feedback = f"Solid coverage of {target_skill or job_title} across {word_count} words with strong role alignment."
        elif topic_score >= 55:
            feedback = f"Reasonable answer ({word_count} words); could add deeper implementation trade-offs for {target_skill or job_title}."
        else:
            feedback = f"Brief response ({word_count} words) with limited technical depth on {target_skill or job_title}."

    sentences = [s for s in re.split(r"[.!?।\n]+", combined_ans) if s.strip()]
    comm_score = max(
        35,
        min(95, int(round(min(word_count / 45.0, 1.0) * 60 + min(len(sentences) / 2.0, 1.0) * 35))),
    )
    if honest_unknown_count > 0 and substantive_turns > 0:
        comm_score = min(95, comm_score + 5)

    return topic_score, comm_score, feedback


def fallback_evaluate_answers(payload: dict[str, Any]) -> dict[str, Any]:
    job_title = str(payload.get("jobTitle", "Role")).strip()
    required_skills = _clean_list(payload.get("requiredSkills", []), 12)
    responsibilities = _clean_list(payload.get("responsibilities", []), 8)
    role_tokens = _tokens(" ".join(required_skills + responsibilities + [job_title]))

    core_bundles = payload.get("coreBundles", []) or []
    warmup_bundles = payload.get("warmUpBundles", []) or []

    # New topic-bundled standardized mode (6 scored core + 3 unscored warm-up)
    if isinstance(core_bundles, list) and len(core_bundles) > 0:
        breakdown: list[dict[str, Any]] = []
        tech_scores: list[int] = []
        comm_scores: list[int] = []
        honest_pivot_count = 0

        for idx, bundle in enumerate(core_bundles):
            qid = str(bundle.get("questionId", f"core-{idx + 1}"))
            score, comm, feedback = _score_bundle(bundle, role_tokens, job_title)
            if "honest about unfamiliarity" in feedback or "honestly noted unfamiliarity" in feedback:
                honest_pivot_count += 1
            tech_scores.append(score)
            comm_scores.append(comm)
            breakdown.append({
                "questionId": qid,
                "targetSkillOrResp": str(bundle.get("targetSkillOrResp", "")),
                "score": score,
                "scored": True,
                "feedback": feedback,
            })

        warmup_notes: list[dict[str, Any]] = []
        for idx, wb in enumerate(warmup_bundles):
            turns = wb.get("turns", []) or []
            joined = " ".join(str(t.get("answerText", "")).strip() for t in turns if str(t.get("answerText", "")).strip())
            wc = len(re.findall(r"\S+", joined))
            if joined:
                note_text = f"Shared {wc} word(s) on {wb.get('targetSkillOrResp', 'background')} (excluded from technical and communication scores)."
            else:
                note_text = "No warm-up response recorded (excluded from technical and communication scores)."
            warmup_notes.append({
                "questionId": str(wb.get("questionId", f"warmup-{idx + 1}")),
                "category": str(wb.get("category", "Warm-Up")),
                "question": str(wb.get("question", "")),
                "note": note_text,
            })

        avg_tech = int(round(sum(tech_scores) / max(len(tech_scores), 1)))
        avg_comm = int(round(sum(comm_scores) / max(len(comm_scores), 1)))
        answered_core = sum(1 for s in tech_scores if s > 0)

        strengths: list[str] = []
        concerns: list[str] = []
        if answered_core == len(core_bundles):
            strengths.append(f"Completed all {len(core_bundles)} standardized core assessment topics.")
        if avg_tech >= 70:
            strengths.append("Strong technical depth across the locked core role topics.")
        if avg_comm >= 70:
            strengths.append("Clear, thoughtful communication throughout the conversation.")
        if honest_pivot_count > 0:
            strengths.append("Demonstrated honest self-awareness when encountering unfamiliar tools.")
        if answered_core < len(core_bundles):
            concerns.append(f"Left {len(core_bundles) - answered_core} core topic(s) unanswered.")
        if avg_tech < 60:
            concerns.append("Core technical answers lacked sufficient hands-on depth.")

        warmup_summary = (
            f"Completed {sum(1 for w in warmup_bundles if (w.get('turns') or []))} of {len(warmup_bundles)} unscored warm-up & background prompts. "
            "These responses provide qualitative context only and are excluded from both technical and communication scores."
        )

        return {
            "technicalScore": avg_tech,
            "communicationScore": avg_comm,
            "summary": (
                f"Fairness-locked evaluation across {len(core_bundles)} standardized core topic(s) for {job_title}. "
                f"Technical {avg_tech}/100, Communication {avg_comm}/100 "
                f"({len(warmup_bundles)} warm-up topic(s) excluded from all scores)."
            ),
            "strengths": strengths[:5],
            "concerns": concerns[:5],
            "questionBreakdown": breakdown[:30],
            "warmUpContext": {
                "summary": warmup_summary,
                "highlights": [w["note"] for w in warmup_notes[:3]],
                "notes": warmup_notes[:6],
            },
            "scoredCoreCount": len(core_bundles),
            "unscoredWarmUpCount": len(warmup_bundles),
            "coreScoringMode": "standardized_core_only",
        }

    # Legacy flat qaPairs fallback (for older 4-question interviews)
    qa_pairs = payload.get("qaPairs", []) or []
    breakdown = []
    tech_scores = []
    comm_scores = []

    for idx, qa in enumerate(qa_pairs):
        qid = str(qa.get("questionId", f"q-{idx + 1}"))
        ans = str(qa.get("candidateAnswer", "")).strip()
        bundle = {
            "questionId": qid,
            "question": str(qa.get("question", "")),
            "rubric": str(qa.get("rubric", "")),
            "targetSkillOrResp": job_title,
            "turns": [{"answerText": ans, "turnType": "main"}],
        }
        score, comm, feedback = _score_bundle(bundle, role_tokens, job_title)
        tech_scores.append(score)
        comm_scores.append(comm)
        breakdown.append({"questionId": qid, "score": score, "scored": True, "feedback": feedback})

    avg_tech = int(round(sum(tech_scores) / max(len(tech_scores), 1)))
    avg_comm = int(round(sum(comm_scores) / max(len(comm_scores), 1)))
    answered_count = sum(1 for s in tech_scores if s > 0)

    strengths = []
    concerns = []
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
        "summary": f"Evaluation across {len(qa_pairs)} question(s) for {job_title}. Technical alignment {avg_tech}/100 and clarity {avg_comm}/100.",
        "strengths": strengths[:5],
        "concerns": concerns[:5],
        "questionBreakdown": breakdown[:30],
        "scoredCoreCount": len(qa_pairs),
        "unscoredWarmUpCount": 0,
        "coreScoringMode": "legacy_all_scored",
    }


def evaluate_security(payload: dict[str, Any]) -> dict[str, Any]:
    telemetry = payload.get("securityTelemetry", {}) or {}
    answers = payload.get("answers", []) or []
    turn_timings = payload.get("turnTimings", []) or []

    tab_switches = max(0, int(telemetry.get("tabSwitches", 0)))
    focus_losses = max(0, int(telemetry.get("focusLosses", 0)))
    paste_attempts = max(0, int(telemetry.get("pasteAttempts", 0)))
    fullscreen_exits = max(0, int(telemetry.get("fullscreenExits", 0)))
    page_reloads = max(0, int(telemetry.get("pageReloads", 0)))
    total_duration_sec = max(1, int(telemetry.get("totalDurationSec", 60)))

    flags: list[str] = []
    penalty = 0

    if tab_switches > 0:
        # First switch may be an accidental OS notification/alt-tab; scale gently
        tab_penalty = 6 if tab_switches == 1 else 6 + ((tab_switches - 1) * 12)
        penalty += min(40, tab_penalty)
        flags.append(f"Switched browser tab {tab_switches} time(s) during exam")
    if paste_attempts > 0:
        penalty += min(35, paste_attempts * 15)
        flags.append(f"Blocked {paste_attempts} clipboard paste attempt(s)")
    if fullscreen_exits > 0:
        penalty += min(20, fullscreen_exits * 8)
        flags.append(f"Exited fullscreen mode {fullscreen_exits} time(s)")
    if page_reloads > 0:
        # Grant 1 grace reload for flaky internet/browser crashes; still log neutrally for transparency
        if page_reloads > 1:
            penalty += min(30, (page_reloads - 1) * 10)
            flags.append(f"Reloaded exam page {page_reloads} time(s) during assessment (1 grace reload excluded)")
        else:
            flags.append("Reloaded exam page 1 time during assessment (grace allowance applied, no penalty)")
    # Avoid double-penalizing window blur events triggered simultaneously by tab switches
    excess_focus_losses = max(0, focus_losses - tab_switches)
    if excess_focus_losses > 2:
        penalty += min(15, (excess_focus_losses - 2) * 4)
        flags.append(f"Window focus lost {focus_losses} times ({excess_focus_losses} outside tab switches)")

    total_chars = sum(len(str(a.get("answerText", "")).strip()) for a in answers)
    chars_per_sec = total_chars / max(total_duration_sec, 1)
    # Threshold accounts for voice dictation / IME / Bengali phonetic input bursts
    if total_chars > 400 and chars_per_sec > 25:
        penalty += 15
        flags.append(f"Unusually high typing velocity ({chars_per_sec:.1f} chars/sec)")

    fast_turn_bursts = 0
    superhuman_wpm_turns = 0
    max_turn_wpm = 0

    if isinstance(turn_timings, list) and len(turn_timings) > 0:
        for t in turn_timings:
            if not isinstance(t, dict):
                continue
            elapsed_sec = max(0, int(t.get("elapsedSec", 0) or 0))
            word_count = max(0, int(t.get("wordCount", 0) or 0))
            chars_count = max(0, int(t.get("charsCount", 0) or 0))
            wpm = max(0, int(t.get("wpm", 0) or 0))
            if wpm == 0 and elapsed_sec > 0 and word_count > 0:
                wpm = int(round(word_count / (elapsed_sec / 60.0)))
            max_turn_wpm = max(max_turn_wpm, wpm)
            if elapsed_sec <= 2 and (word_count >= 14 or chars_count >= 75):
                fast_turn_bursts += 1
            elif word_count >= 35 and wpm > 260:
                superhuman_wpm_turns += 1
    else:
        for a in answers:
            if not isinstance(a, dict):
                continue
            ans_txt = str(a.get("answerText", "")).strip()
            sec = max(0, int(a.get("secondsSpent", 0) or 0))
            words = len(re.findall(r"\S+", ans_txt))
            if sec <= 2 and (words >= 14 or len(ans_txt) >= 75):
                fast_turn_bursts += 1
            elif sec > 0 and words >= 35:
                wpm = int(round(words / (sec / 60.0)))
                max_turn_wpm = max(max_turn_wpm, wpm)
                if wpm > 260:
                    superhuman_wpm_turns += 1

    if fast_turn_bursts > 0:
        penalty += min(30, fast_turn_bursts * 14)
        flags.append(
            f"Submitted substantial response in <= 2s ({fast_turn_bursts} turn(s)) — verify for pasted/injected text"
        )
    if superhuman_wpm_turns > 0:
        penalty += min(25, superhuman_wpm_turns * 12)
        flags.append(
            f"Very high answer velocity ({max_turn_wpm} WPM across {superhuman_wpm_turns} turn(s)) — may reflect dictation or automated input"
        )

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
            "fastTurnBursts": fast_turn_bursts,
            "maxTurnWpm": max_turn_wpm,
        },
    }


def synthesize_report(payload: dict[str, Any]) -> dict[str, Any]:
    security = evaluate_security(payload)
    ai_eval = payload.get("aiEvaluation", {}) or {}

    technical_score = max(0, min(100, int(round(float(ai_eval.get("technicalScore", 0))))))
    communication_score = max(0, min(100, int(round(float(ai_eval.get("communicationScore", 0))))))
    integrity_score = security["integrityScore"]

    # Decouple proctoring integrity from candidate competence score (70% Technical, 30% Communication)
    overall_score = int(round((technical_score * 0.70) + (communication_score * 0.30)))

    if integrity_score < 50:
        verdict = "Flagged for Review"
    elif overall_score >= 80:
        verdict = "Strong Hire"
    elif overall_score >= 65:
        verdict = "Recommended"
    else:
        verdict = "Not Recommended"

    fallback_used = bool(payload.get("fallbackUsed", False))
    raw_source = str(payload.get("scoringSource", "")).strip()
    scoring_source = raw_source if raw_source in ("ai", "ai_partial_fallback", "heuristic_fallback") else (
        "heuristic_fallback" if fallback_used else "ai"
    )

    result: dict[str, Any] = {
        "agent": "mock_interview_agent",
        "overallScore": overall_score,
        "technicalScore": technical_score,
        "communicationScore": communication_score,
        "integrityScore": integrity_score,
        "integrityDecoupled": True,
        "fallbackUsed": fallback_used,
        "scoringSource": scoring_source,
        "riskLevel": security["riskLevel"],
        "securityFlags": security["flags"],
        "verdict": verdict,
        "summary": str(ai_eval.get("summary", "")).strip()[:800],
        "strengths": [str(s).strip()[:160] for s in (ai_eval.get("strengths", []) or [])][:5],
        "concerns": [str(c).strip()[:160] for c in (ai_eval.get("concerns", []) or [])][:5],
        "questionBreakdown": (ai_eval.get("questionBreakdown", []) or [])[:30],
        "scoredCoreCount": int(ai_eval.get("scoredCoreCount", 0) or 0),
        "unscoredWarmUpCount": int(ai_eval.get("unscoredWarmUpCount", 0) or 0),
        "coreScoringMode": str(ai_eval.get("coreScoringMode", "legacy_all_scored")),
    }

    warmup_ctx = ai_eval.get("warmUpContext")
    if isinstance(warmup_ctx, dict):
        result["warmUpContext"] = {
            "summary": str(warmup_ctx.get("summary", "")).strip()[:500],
            "highlights": [str(h).strip()[:180] for h in (warmup_ctx.get("highlights", []) or [])][:5],
            "notes": [
                {
                    "questionId": str(n.get("questionId", ""))[:64],
                    "category": str(n.get("category", "Warm-Up"))[:40],
                    "question": str(n.get("question", ""))[:320],
                    "note": str(n.get("note", ""))[:320],
                }
                for n in (warmup_ctx.get("notes", []) or [])[:6]
                if isinstance(n, dict)
            ],
        }

    return result
