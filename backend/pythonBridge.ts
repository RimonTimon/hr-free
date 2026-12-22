import { spawn } from 'child_process';
import path from 'path';
import { emailConfigManager } from './emailConfig.ts';

const ALLOWED_ACTIONS = new Set([
  'health',
  'parse_document',
  'build_job_prompt',
  'build_fallback_job_post',
  'finalize_job_post',
  'compute_baseline_match',
  'merge_and_rank',
  'evaluate_security',
  'synthesize_report',
  'generate_followup',
  'classify_candidate_intent',
  'fallback_generate_questions',
  'fallback_generate_core_questions',
  'fallback_generate_warmup_questions',
  'fallback_evaluate_answers',
  'build_retention_plan',
  'email_health',
  'verify_smtp',
  'send_emails',
]);

export interface PythonAgentStats {
  calls: number;
  lastRunAt: string | null;
  lastError: string | null;
}

const agentTelemetry: Record<string, PythonAgentStats> = {
  document_parser: { calls: 0, lastRunAt: null, lastError: null },
  job_post_agent: { calls: 0, lastRunAt: null, lastError: null },
  cv_screening_agent: { calls: 0, lastRunAt: null, lastError: null },
  mock_interview_agent: { calls: 0, lastRunAt: null, lastError: null },
  retention_cleanup_agent: { calls: 0, lastRunAt: null, lastError: null },
  email_agent: { calls: 0, lastRunAt: null, lastError: null },
};

function mapActionToAgent(action: string): string | null {
  if (action === 'parse_document') return 'document_parser';
  if (action === 'build_job_prompt' || action === 'build_fallback_job_post' || action === 'finalize_job_post') {
    return 'job_post_agent';
  }
  if (action === 'compute_baseline_match' || action === 'merge_and_rank') return 'cv_screening_agent';
  if (
    action === 'evaluate_security' ||
    action === 'synthesize_report' ||
    action === 'generate_followup' ||
    action === 'classify_candidate_intent' ||
    action === 'fallback_generate_questions' ||
    action === 'fallback_generate_core_questions' ||
    action === 'fallback_generate_warmup_questions' ||
    action === 'fallback_evaluate_answers'
  ) {
    return 'mock_interview_agent';
  }
  if (action === 'build_retention_plan') return 'retention_cleanup_agent';
  if (action === 'email_health' || action === 'verify_smtp' || action === 'send_emails') return 'email_agent';
  return null;
}

export function getPythonAgentTelemetry(): Record<string, PythonAgentStats> {
  return { ...agentTelemetry };
}

export async function runPythonAgent<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 15000
): Promise<T> {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Disallowed Python agent action: ${action}`);
  }

  const scriptPath = path.resolve(import.meta.dirname, 'python_agents', 'runner.py');
  const agentKey = mapActionToAgent(action);
  const childEnv =
    action === 'email_health' || action === 'verify_smtp' || action === 'send_emails'
      ? { ...process.env, ...emailConfigManager.getEffectiveEmailEnv() }
      : process.env;

  return new Promise<T>((resolve, reject) => {
    const child = spawn('python3', [scriptPath, action], {
      cwd: import.meta.dirname,
      env: childEnv,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        const errMsg = `Python agent '${action}' timed out after ${timeoutMs}ms`;
        if (agentKey && agentTelemetry[agentKey]) {
          agentTelemetry[agentKey].lastError = errMsg;
        }
        reject(new Error(errMsg));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (agentKey && agentTelemetry[agentKey]) {
          agentTelemetry[agentKey].lastError = err.message;
        }
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0) {
        const errMsg = stderr.trim() || stdout.trim() || `Python agent exited with code ${code}`;
        if (agentKey && agentTelemetry[agentKey]) {
          agentTelemetry[agentKey].lastError = errMsg;
        }
        reject(new Error(errMsg));
        return;
      }

      try {
        const parsed = JSON.parse(stdout) as T;
        if (agentKey && agentTelemetry[agentKey]) {
          agentTelemetry[agentKey].calls += 1;
          agentTelemetry[agentKey].lastRunAt = new Date().toISOString();
          agentTelemetry[agentKey].lastError = null;
        }
        resolve(parsed);
      } catch {
        const errMsg = `Invalid JSON returned from Python agent '${action}'`;
        if (agentKey && agentTelemetry[agentKey]) {
          agentTelemetry[agentKey].lastError = errMsg;
        }
        reject(new Error(errMsg));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}
