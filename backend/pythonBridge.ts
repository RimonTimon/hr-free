import { spawn } from 'child_process';
import path from 'path';
import { StringDecoder } from 'string_decoder';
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

const MAX_CONCURRENT_PYTHON = 4;
const MAX_WARM_WORKERS = 2;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;
const MAX_STDERR_BYTES = 512 * 1024;

const ENV_SENSITIVE_ACTIONS = new Set(['email_health', 'verify_smtp', 'send_emails']);

let activePythonJobs = 0;
const pendingPythonQueue: Array<() => void> = [];

function acquirePythonSlot(): Promise<void> {
  if (activePythonJobs < MAX_CONCURRENT_PYTHON) {
    activePythonJobs += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    pendingPythonQueue.push(() => {
      activePythonJobs += 1;
      resolve();
    });
  });
}

function releasePythonSlot(): void {
  activePythonJobs = Math.max(0, activePythonJobs - 1);
  const next = pendingPythonQueue.shift();
  if (next) {
    next();
  }
}

interface WarmWorker {
  child: ReturnType<typeof spawn>;
  busy: boolean;
  dead: boolean;
  buffer: string;
  reqSeq: number;
  current?: {
    id: string;
    timer: ReturnType<typeof setTimeout>;
    resolve: (val: unknown) => void;
    reject: (err: Error) => void;
  };
}

const warmWorkers: WarmWorker[] = [];
let workerQueue: Array<() => void> = [];
let warmWorkerDisabled = false;

function destroyWarmWorker(w: WarmWorker, reason: string): void {
  if (w.dead) return;
  w.dead = true;
  w.busy = false;
  const idx = warmWorkers.indexOf(w);
  if (idx >= 0) warmWorkers.splice(idx, 1);
  if (w.current) {
    const cur = w.current;
    w.current = undefined;
    clearTimeout(cur.timer);
    cur.reject(new Error(reason));
  }
  try {
    w.child.kill('SIGKILL');
  } catch {
    // Process already exited
  }
  const next = workerQueue.shift();
  if (next) next();
}

function spawnWarmWorker(scriptPath: string): WarmWorker {
  const child = spawn('python3', [scriptPath, '--worker'], {
    cwd: import.meta.dirname,
    env: process.env,
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.unref?.();

  const worker: WarmWorker = {
    child,
    busy: false,
    dead: false,
    buffer: '',
    reqSeq: 0,
  };

  const stdoutDecoder = new StringDecoder('utf8');

  child.stdout?.on('data', (chunk: Buffer) => {
    if (worker.dead) return;
    worker.buffer += stdoutDecoder.write(chunk);
    if (worker.buffer.length > MAX_STDOUT_BYTES) {
      destroyWarmWorker(worker, 'Python worker output exceeded size limit');
      return;
    }
    const nlIdx = worker.buffer.indexOf('\n');
    if (nlIdx === -1) return;
    const line = worker.buffer.slice(0, nlIdx).trim();
    worker.buffer = worker.buffer.slice(nlIdx + 1);
    const cur = worker.current;
    if (!cur) return;
    worker.current = undefined;
    worker.busy = false;
    clearTimeout(cur.timer);
    try {
      const parsed = JSON.parse(line) as { id?: string; ok?: boolean; result?: unknown; error?: string };
      if (!parsed.ok) {
        cur.reject(new Error(parsed.error || 'Python worker returned error'));
      } else {
        cur.resolve(parsed.result);
      }
    } catch {
      cur.reject(new Error('Invalid JSON returned from Python worker'));
    } finally {
      const next = workerQueue.shift();
      if (next) next();
    }
  });

  child.stderr?.on('data', () => {
    // Drain stderr so child never blocks on pipe buffer
  });

  child.on('error', (err) => {
    destroyWarmWorker(worker, err.message);
  });

  child.on('close', (code) => {
    destroyWarmWorker(worker, `Python worker exited (${code ?? 'null'})`);
  });

  warmWorkers.push(worker);
  return worker;
}

function acquireWarmWorker(scriptPath: string): Promise<WarmWorker> {
  const idle = warmWorkers.find((w) => !w.dead && !w.busy);
  if (idle) {
    idle.busy = true;
    return Promise.resolve(idle);
  }
  if (warmWorkers.length < MAX_WARM_WORKERS) {
    const created = spawnWarmWorker(scriptPath);
    created.busy = true;
    return Promise.resolve(created);
  }
  return new Promise<WarmWorker>((resolve) => {
    workerQueue.push(() => {
      const avail = warmWorkers.find((w) => !w.dead && !w.busy);
      if (avail) {
        avail.busy = true;
        resolve(avail);
        return;
      }
      const created = spawnWarmWorker(scriptPath);
      created.busy = true;
      resolve(created);
    });
  });
}

async function runViaWarmWorker<T>(
  scriptPath: string,
  action: string,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<T> {
  const worker = await acquireWarmWorker(scriptPath);
  if (worker.dead) {
    throw new Error('Python worker died before handling request');
  }
  worker.reqSeq += 1;
  const reqId = `${worker.reqSeq}`;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      destroyWarmWorker(worker, `Python agent '${action}' timed out after ${timeoutMs}ms`);
    }, timeoutMs);
    worker.current = {
      id: reqId,
      timer,
      resolve: (val) => resolve(val as T),
      reject,
    };
    try {
      worker.child.stdin?.write(`${JSON.stringify({ id: reqId, action, payload })}\n`);
    } catch (err) {
      destroyWarmWorker(worker, err instanceof Error ? err.message : 'Failed to write to Python worker');
    }
  });
}

async function runViaCliSpawn<T>(
  scriptPath: string,
  action: string,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<T> {
  const childEnv = ENV_SENSITIVE_ACTIONS.has(action)
    ? { ...process.env, ...emailConfigManager.getEffectiveEmailEnv() }
    : process.env;

  return await new Promise<T>((resolve, reject) => {
    const child = spawn('python3', [scriptPath, action], {
      cwd: import.meta.dirname,
      env: childEnv,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      fail(new Error(`Python agent '${action}' timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return;
      stdoutBytes += chunk.length;
      if (stdoutBytes > MAX_STDOUT_BYTES) {
        child.kill('SIGKILL');
        fail(new Error(`Python agent '${action}' output exceeded ${MAX_STDOUT_BYTES} bytes`));
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (settled || stderrBytes >= MAX_STDERR_BYTES) return;
      const remaining = MAX_STDERR_BYTES - stderrBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      stderrBytes += slice.length;
      stderrChunks.push(slice);
    });

    child.on('error', (err) => {
      fail(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');

      if (code !== 0) {
        reject(new Error(stderr.trim() || stdout.trim() || `Python agent exited with code ${code}`));
        return;
      }

      try {
        resolve(JSON.parse(stdout) as T);
      } catch {
        reject(new Error(`Invalid JSON returned from Python agent '${action}'`));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function runPythonAgent<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 15000
): Promise<T> {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Disallowed Python agent action: ${action}`);
  }

  await acquirePythonSlot();
  const scriptPath = path.resolve(import.meta.dirname, 'python_agents', 'runner.py');
  const agentKey = mapActionToAgent(action);
  try {
    let parsed: T;
    if (!ENV_SENSITIVE_ACTIONS.has(action) && !warmWorkerDisabled) {
      try {
        parsed = await runViaWarmWorker<T>(scriptPath, action, payload, timeoutMs);
      } catch (workerErr) {
        const msg = workerErr instanceof Error ? workerErr.message : String(workerErr);
        if (/timed out/i.test(msg)) {
          throw workerErr;
        }
        if (/Unknown agent action: --worker/i.test(msg)) {
          warmWorkerDisabled = true;
        }
        // Fallback once to single-shot CLI if worker transport failed
        parsed = await runViaCliSpawn<T>(scriptPath, action, payload, timeoutMs);
      }
    } else {
      parsed = await runViaCliSpawn<T>(scriptPath, action, payload, timeoutMs);
    }

    if (agentKey && agentTelemetry[agentKey]) {
      agentTelemetry[agentKey].calls += 1;
      agentTelemetry[agentKey].lastRunAt = new Date().toISOString();
      agentTelemetry[agentKey].lastError = null;
    }
    return parsed;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (agentKey && agentTelemetry[agentKey]) {
      agentTelemetry[agentKey].lastError = errMsg;
    }
    throw err;
  } finally {
    releasePythonSlot();
  }
}
