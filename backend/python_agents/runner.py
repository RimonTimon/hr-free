"""CLI Runner for HireMe Python Backend Agents.

Invoked safely from Node.js/Express via spawn('python3', ['python_agents/runner.py', '<action>'])
with JSON stdin/stdout IPC. Never uses shell interpolation.
"""

from __future__ import annotations

import json
import sys
from typing import Any, Callable

from document_parser import parse_document
from job_post_agent import build_fallback_job_post, build_job_prompt, finalize_job_post, review_job_post
from cv_screening_agent import compute_baseline_match, merge_and_rank
from mock_interview_agent import (
    classify_candidate_intent,
    evaluate_security,
    fallback_evaluate_answers,
    fallback_generate_core_questions,
    fallback_generate_questions,
    fallback_generate_warmup_questions,
    generate_followup_question,
    synthesize_report,
)
from retention_cleanup_agent import build_retention_plan
from email_agent import email_health, send_emails, verify_smtp

ACTIONS: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
    "health": lambda _payload: {
        "ok": True,
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        "agents": [
            "document_parser",
            "job_post_agent",
            "cv_screening_agent",
            "mock_interview_agent",
            "retention_cleanup_agent",
            "email_agent",
        ],
    },
    "parse_document": parse_document,
    "build_job_prompt": build_job_prompt,
    "build_fallback_job_post": build_fallback_job_post,
    "finalize_job_post": finalize_job_post,
    "review_job_post": review_job_post,
    "compute_baseline_match": compute_baseline_match,
    "merge_and_rank": merge_and_rank,
    "evaluate_security": evaluate_security,
    "synthesize_report": synthesize_report,
    "generate_followup": generate_followup_question,
    "classify_candidate_intent": classify_candidate_intent,
    "fallback_generate_questions": fallback_generate_questions,
    "fallback_generate_core_questions": fallback_generate_core_questions,
    "fallback_generate_warmup_questions": fallback_generate_warmup_questions,
    "fallback_evaluate_answers": fallback_evaluate_answers,
    "build_retention_plan": build_retention_plan,
    "email_health": email_health,
    "verify_smtp": verify_smtp,
    "send_emails": send_emails,
}


def _run_worker_loop() -> None:
    """Persistent NDJSON worker mode: processes requests line-by-line with zero startup overhead."""
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = ""
        try:
            req = json.loads(line)
            req_id = str(req.get("id", ""))
            action = str(req.get("action", "")).strip()
            payload = req.get("payload")
            if not isinstance(payload, dict):
                payload = {}
            handler = ACTIONS.get(action)
            if handler is None:
                resp: dict[str, Any] = {"id": req_id, "ok": False, "error": f"Unknown agent action: {action}"}
            else:
                resp = {"id": req_id, "ok": True, "result": handler(payload)}
        except Exception as exc:
            resp = {"id": req_id, "ok": False, "error": str(exc)[:400]}
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def main() -> None:
    if len(sys.argv) < 2:
        sys.stdout.write(json.dumps({"error": "Missing action argument"}))
        sys.exit(1)

    action = sys.argv[1].strip()
    if action == "--worker":
        _run_worker_loop()
        return

    handler = ACTIONS.get(action)
    if handler is None:
        sys.stdout.write(json.dumps({"error": f"Unknown agent action: {action}"}))
        sys.exit(1)

    raw_input = sys.stdin.read().strip()
    payload: dict[str, Any] = json.loads(raw_input) if raw_input else {}
    result = handler(payload)
    sys.stdout.write(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
