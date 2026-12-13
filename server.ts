import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import nodemailer from 'nodemailer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { Type } from '@google/genai';
import { geminiRotator, RotationStrategy } from './server/geminiRotator.ts';
import { getPythonAgentTelemetry, runPythonAgent } from './server/pythonBridge.ts';
import { requireFirebaseAuth, requireSuperAdmin } from './server/authVerify.ts';

const PORT = 3000;
const MODEL_PRIMARY = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Lightweight in-memory rate limiter for public CV extraction endpoint
const rateBucket = new Map<string, { count: number; resetAt: number }>();

function pruneRateBucket(now = Date.now()): void {
  for (const [key, entry] of rateBucket.entries()) {
    if (now > entry.resetAt) {
      rateBucket.delete(key);
    }
  }
}

setInterval(() => pruneRateBucket(), 15 * 60_000).unref();

function checkPublicRateLimit(ip: string, maxRequests = 25, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  if (rateBucket.size > 200) {
    pruneRateBucket(now);
  }
  const entry = rateBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedExt = ['.pdf', '.docx', '.txt', '.md'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowedExt.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, DOCX, and TXT resume files are supported.'));
    }
  },
});

function parseGeminiJson<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  const trimmed = rawText.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(trimmed) as T;
}

// ---------------------------------------------------------------------------
// 1. AI Job Post & Facebook Copy Generator (Company Authenticated)
// ---------------------------------------------------------------------------
app.post('/api/agents/generate-job', requireFirebaseAuth, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.roleTitle || typeof body.roleTitle !== 'string' || body.roleTitle.trim().length < 2) {
      res.status(400).json({ error: 'Please provide a valid Role Title.' });
      return;
    }

    const prepared = await runPythonAgent<{ prompt: string; normalizedSkills: string[] }>(
      'build_job_prompt',
      body
    );

    let parsed: Record<string, unknown> = {};
    let usedSlotId = 'python-fallback';

    try {
      const geminiRes = await geminiRotator.generateContent({
        model: MODEL_PRIMARY,
        contents: prepared.prompt,
        config: {
          systemInstruction:
            'You are HireMe AI Job Architect. Return strictly structured JSON matching the requested schema with clear, authentic hiring copy.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              responsibilities: { type: Type.ARRAY, items: { type: Type.STRING } },
              requiredSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
              qualifications: { type: Type.ARRAY, items: { type: Type.STRING } },
              facebookPost: { type: Type.STRING },
            },
            required: ['summary', 'responsibilities', 'requiredSkills', 'qualifications', 'facebookPost'],
          },
        },
      });
      usedSlotId = geminiRes.usedSlotId;
      parsed = parseGeminiJson<Record<string, unknown>>(geminiRes.response.text, {});
    } catch (geminiErr) {
      console.warn(
        '[generate-job] Gemini unavailable, using deterministic template:',
        geminiErr instanceof Error ? geminiErr.message : String(geminiErr)
      );
      const companyName = String(body.companyName || 'Our Company').trim();
      const roleTitle = String(body.roleTitle || 'Specialist').trim();
      const location = String(body.location || 'Remote / Hybrid').trim();
      const salary = String(body.salaryRange || 'Competitive').trim();
      const skills = prepared.normalizedSkills.length > 0 ? prepared.normalizedSkills : [roleTitle];
      parsed = {
        summary: `${companyName} is looking for a motivated ${roleTitle} (${String(body.experienceLevel || 'Mid-Level')}) in ${location}. You will work closely with the team using ${skills.slice(0, 4).join(', ')} to deliver reliable outcomes.`,
        responsibilities: [
          `Design, build, and maintain core deliverables for the ${roleTitle} role using ${skills.slice(0, 3).join(', ')}.`,
          'Collaborate across engineering and product teams to ship features on schedule.',
          'Write clean, testable, and well-documented solutions with strong attention to reliability.',
          'Participate in code/work reviews and continuously improve team workflows.',
        ],
        requiredSkills: skills,
        qualifications: [
          `Hands-on experience relevant to ${roleTitle} (${String(body.experienceLevel || 'Mid-Level')}).`,
          `Proficiency with ${skills.slice(0, 3).join(', ')}.`,
          'Strong problem-solving skills and clear written communication.',
        ],
        facebookPost: `We're Hiring: ${roleTitle} at ${companyName}!\n\nLocation: ${location} | Compensation: ${salary}\nKey Skills: ${skills.slice(0, 5).join(', ')}\n\nDrop your CV in 30 seconds (no sign-up needed):\n{{APPLY_LINK}}\n\n#Hiring #${roleTitle.replace(/[^a-zA-Z0-9]+/g, '')} #Careers #HireMe`,
      };
    }

    const finalized = await runPythonAgent<Record<string, unknown>>('finalize_job_post', {
      generated: parsed,
      applyUrl: typeof body.applyUrl === 'string' ? body.applyUrl : '',
    });

    res.json({
      ...finalized,
      meta: {
        model: usedSlotId === 'python-fallback' ? 'python-fallback' : MODEL_PRIMARY,
        rotatedSlot: usedSlotId,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate job post';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 2. Public CV Upload & AI Structured Data Extraction (Candidate Portal)
// ---------------------------------------------------------------------------
app.post('/api/agents/extract-cv', upload.single('cvFile'), async (req, res) => {
  try {
    const clientIp = req.ip || 'unknown';
    if (!checkPublicRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many CV uploads. Please wait a few minutes and try again.' });
      return;
    }

    const file = req.file;
    const rawTextInput = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';

    if (!file && rawTextInput.length < 30) {
      res.status(400).json({ error: 'Please upload a PDF/DOCX/TXT resume or paste at least 30 characters of CV text.' });
      return;
    }

    const fileBase64 = file ? file.buffer.toString('base64') : '';
    const fileName = file ? file.originalname : 'pasted-resume.txt';
    const mimeType = file ? file.mimetype : 'text/plain';

    // Step 1: Python Document Parser handles DOCX/TXT parsing & contact heuristics
    const parsedDoc = await runPythonAgent<{
      sourceFormat: string;
      cleanedText: string;
      heuristics: {
        fullName: string;
        email: string;
        phone: string;
        yearsExperience: number;
        skills: string[];
      };
    }>('parse_document', {
      fileName,
      mimeType,
      rawText: rawTextInput,
      fileBase64,
    });

    const isPdf = file && (fileName.toLowerCase().endsWith('.pdf') || mimeType.includes('pdf'));
    const contents = isPdf
      ? {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: fileBase64,
              },
            },
            {
              text: 'Extract this candidate CV into structured JSON: fullName, email, phone, yearsExperience (integer), education (concise degree/institution), skills (array of max 15 skills), summary (2-3 sentence career overview), and fullExtractedText (clean readable resume text up to 9000 characters).',
            },
          ],
        }
      : `Extract this candidate CV into structured JSON (fullName, email, phone, yearsExperience, education, skills, summary, fullExtractedText):\n\n${parsedDoc.cleanedText}`;

    let aiData: {
      fullName?: string;
      email?: string;
      phone?: string;
      yearsExperience?: number;
      education?: string;
      skills?: string[];
      summary?: string;
      fullExtractedText?: string;
    } = {};
    let usedSlotId = 'python-fallback';
    let fallbackUsed = false;
    let fallbackReason = '';

    try {
      const geminiResult = await geminiRotator.generateContent({
        model: MODEL_PRIMARY,
        contents,
        config: {
          systemInstruction:
            'You are HireMe CV Data Extraction Agent. Accurately extract structured candidate information without inventing facts.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              fullName: { type: Type.STRING },
              email: { type: Type.STRING },
              phone: { type: Type.STRING },
              yearsExperience: { type: Type.INTEGER },
              education: { type: Type.STRING },
              skills: { type: Type.ARRAY, items: { type: Type.STRING } },
              summary: { type: Type.STRING },
              fullExtractedText: { type: Type.STRING },
            },
            required: ['fullName', 'email', 'skills', 'summary'],
          },
        },
      });
      usedSlotId = geminiResult.usedSlotId;
      aiData = parseGeminiJson<typeof aiData>(geminiResult.response.text, {});
    } catch (geminiErr) {
      fallbackUsed = true;
      fallbackReason = isPdf && parsedDoc.cleanedText.length < 30 ? 'pdf_requires_gemini' : 'gemini_unavailable';
      const msg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
      console.warn('[extract-cv] Gemini unavailable, falling back to Python heuristics:', msg);
    }

    const mergedSkills = Array.from(
      new Set([...(aiData.skills || []), ...(parsedDoc.heuristics?.skills || [])])
    )
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);

    const finalText = (aiData.fullExtractedText || parsedDoc.cleanedText || rawTextInput).slice(0, 10000);
    const fallbackSummary = finalText
      ? finalText.replace(/\s+/g, ' ').trim().slice(0, 320)
      : '';

    res.json({
      fullName: (aiData.fullName || parsedDoc.heuristics?.fullName || '').slice(0, 100),
      email: (aiData.email || parsedDoc.heuristics?.email || '').slice(0, 120),
      phone: (aiData.phone || parsedDoc.heuristics?.phone || '').slice(0, 40),
      yearsExperience: Math.max(
        0,
        Math.min(50, Number(aiData.yearsExperience ?? parsedDoc.heuristics?.yearsExperience ?? 0) || 0)
      ),
      education: (aiData.education || '').slice(0, 200),
      skills: mergedSkills,
      summary: (aiData.summary || fallbackSummary).slice(0, 700),
      cvText: finalText,
      cvFileName: fileName.slice(0, 120),
      meta: {
        sourceFormat: parsedDoc.sourceFormat,
        rotatedSlot: usedSlotId,
        fallbackUsed,
        ...(fallbackReason ? { fallbackReason } : {}),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to extract CV data';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 3. AI CV Screening, Skill Matching & Ranking (Company Authenticated)
// ---------------------------------------------------------------------------
app.post('/api/agents/screen-candidates', requireFirebaseAuth, async (req, res) => {
  try {
    const { job, candidates, shortlistThreshold = 70 } = req.body || {};
    if (!job || !Array.isArray(candidates) || candidates.length === 0) {
      res.status(400).json({ error: 'Job details and at least one candidate are required.' });
      return;
    }

    const allCandidates = candidates.slice(0, 500) as Array<Record<string, unknown>>;

    // Step 1: Python deterministic skill & responsibility coverage baseline across ALL applicants
    const baseline = await runPythonAgent<{ baselines: Record<string, unknown>[] }>(
      'compute_baseline_match',
      { job, candidates: allCandidates }
    );

    // Step 2: Batch Gemini semantic match evaluation in chunks of 20 so no applicant is skipped
    const CHUNK_SIZE = 20;
    const aiEvaluations: Record<string, unknown>[] = [];
    let lastUsedSlotId = 'python-fallback';

    for (let i = 0; i < allCandidates.length; i += CHUNK_SIZE) {
      const chunk = allCandidates.slice(i, i + CHUNK_SIZE);
      const screeningPrompt = JSON.stringify({
        job: {
          title: job.title,
          department: job.department,
          experienceLevel: job.experienceLevel,
          responsibilities: job.responsibilities || [],
          requiredSkills: job.requiredSkills || [],
          qualifications: job.qualifications || [],
        },
        candidates: chunk.map((c) => ({
          candidateId: c.id,
          fullName: c.fullName,
          yearsExperience: c.yearsExperience,
          education: c.education,
          skills: c.skills || [],
          summary: c.summary || '',
          cvExcerpt: String(c.cvText || '').slice(0, 1400),
        })),
      });

      try {
        const { response, usedSlotId } = await geminiRotator.generateContent({
          model: MODEL_PRIMARY,
          contents: `Evaluate every candidate against the job responsibilities and required skills. Return a JSON array with one evaluation object per candidateId.\n\n${screeningPrompt}`,
          config: {
            systemInstruction:
              'You are HireMe AI Screening & Ranking Agent. Score candidates objectively (0-100) based on real evidence of required skills, relevant responsibilities, and depth of experience.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  candidateId: { type: Type.STRING },
                  aiScore: { type: Type.INTEGER },
                  skillMatchScore: { type: Type.INTEGER },
                  responsibilityMatchScore: { type: Type.INTEGER },
                  matchedSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                  missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
                  reasoning: { type: Type.STRING },
                  recommendedShortlist: { type: Type.BOOLEAN },
                },
                required: [
                  'candidateId',
                  'aiScore',
                  'skillMatchScore',
                  'responsibilityMatchScore',
                  'reasoning',
                  'recommendedShortlist',
                ],
              },
            },
          },
        });

        lastUsedSlotId = usedSlotId;
        const chunkEvaluations = parseGeminiJson<Record<string, unknown>[]>(response.text, []);
        if (Array.isArray(chunkEvaluations)) {
          aiEvaluations.push(...chunkEvaluations);
        }
      } catch (geminiErr) {
        console.warn(
          '[screen-candidates] Gemini unavailable for chunk, falling back to Python deterministic ranking:',
          geminiErr instanceof Error ? geminiErr.message : String(geminiErr)
        );
        break;
      }
    }

    // Step 3: Python Agent blends deterministic coverage + AI evaluation and assigns strict rank
    const ranked = await runPythonAgent<{ rankedCandidates: Record<string, unknown>[] }>(
      'merge_and_rank',
      {
        baselines: baseline.baselines,
        aiEvaluations,
        shortlistThreshold,
      }
    );

    res.json({
      rankedCandidates: ranked.rankedCandidates,
      meta: {
        model: lastUsedSlotId === 'python-fallback' ? 'python-fallback' : MODEL_PRIMARY,
        rotatedSlot: lastUsedSlotId,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to screen candidates';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 4. AI Mock Interview Question Generator (Company Authenticated + Python Fallback)
// ---------------------------------------------------------------------------
app.post('/api/agents/generate-interview', requireFirebaseAuth, async (req, res) => {
  try {
    const {
      jobTitle,
      responsibilities = [],
      requiredSkills = [],
      candidateSummary = '',
      questionCount = 4,
      language = 'en',
    } = req.body || {};

    if (!jobTitle) {
      res.status(400).json({ error: 'Job title is required to generate mock interview questions.' });
      return;
    }

    const count = Math.max(3, Math.min(8, Number(questionCount) || 4));
    const langHint =
      language === 'bn'
        ? 'Write questions in clear professional Bengali (keeping technical terms in English).'
        : 'Write questions in clear, concise professional English.';

    let questions: Array<{
      id: string;
      category: string;
      question: string;
      rubric: string;
      timeLimitSec: number;
    }> = [];
    let usedSlotId = 'python-fallback';
    let fallbackUsed = false;

    try {
      const geminiRes = await geminiRotator.generateContent({
        model: MODEL_PRIMARY,
        contents: `${langHint}
Create ${count} high-signal mock interview questions for the role "${jobTitle}".
Key Responsibilities: ${JSON.stringify(responsibilities.slice(0, 8))}
Required Skills: ${JSON.stringify(requiredSkills.slice(0, 12))}
Candidate Background: ${String(candidateSummary).slice(0, 500)}

Mix practical technical/role-specific questions, real-world scenario problem-solving, and structured behavioral questions. Include a short grading rubric and recommended time limit (in seconds, between 120 and 240) for each question.`,
        config: {
          systemInstruction:
            'You are HireMe AI Interview Designer. Produce concise, non-generic role assessment questions with clear evaluation criteria.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                category: { type: Type.STRING },
                question: { type: Type.STRING },
                rubric: { type: Type.STRING },
                timeLimitSec: { type: Type.INTEGER },
              },
              required: ['id', 'category', 'question', 'rubric', 'timeLimitSec'],
            },
          },
        },
      });

      usedSlotId = geminiRes.usedSlotId;
      questions = parseGeminiJson<Record<string, unknown>[]>(geminiRes.response.text, []).map((q, idx) => ({
        id: `q-${idx + 1}`,
        category: String(q.category || 'Technical').slice(0, 40),
        question: String(q.question || '').slice(0, 600),
        rubric: String(q.rubric || '').slice(0, 400),
        timeLimitSec: Math.max(90, Math.min(300, Number(q.timeLimitSec) || 180)),
      }));
    } catch (geminiErr) {
      fallbackUsed = true;
      console.warn(
        '[generate-interview] Gemini unavailable, using Python fallback:',
        geminiErr instanceof Error ? geminiErr.message : String(geminiErr)
      );
    }

    if (questions.length === 0) {
      fallbackUsed = true;
      usedSlotId = 'python-fallback';
      const pyFallback = await runPythonAgent<{
        questions: Array<{
          id: string;
          category: string;
          question: string;
          rubric: string;
          timeLimitSec: number;
        }>;
      }>('fallback_generate_questions', {
        jobTitle,
        responsibilities,
        requiredSkills,
        questionCount: count,
      });
      questions = pyFallback.questions || [];
    }

    res.json({
      questions,
      meta: {
        model: fallbackUsed ? 'python-fallback' : MODEL_PRIMARY,
        rotatedSlot: usedSlotId,
        fallbackUsed,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate mock interview questions';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 4b. Dynamic Conversational Follow-Up Question (Candidate Exam Room + Fallback)
// ---------------------------------------------------------------------------
app.post('/api/agents/followup-question', async (req, res) => {
  try {
    const clientIp = req.ip || 'unknown';
    if (!checkPublicRateLimit(`followup:${clientIp}`, 90, 15 * 60_000)) {
      res.status(429).json({ error: 'Too many follow-up requests. Please wait a moment.' });
      return;
    }

    const {
      jobTitle = 'Role',
      requiredSkills = [],
      responsibilities = [],
      previousQuestion = '',
      candidateAnswer = '',
      nextPlannedQuestion = null,
      turnIndex = 1,
      language = 'en',
    } = req.body || {};

    if (!String(candidateAnswer || '').trim()) {
      res.status(400).json({ error: 'Candidate answer is required to continue the interview.' });
      return;
    }

    let result: {
      isFollowUp?: boolean;
      category?: string;
      question?: string;
      rubric?: string;
      timeLimitSec?: number;
    } = {};
    let usedSlotId = 'python-fallback';
    let fallbackUsed = false;

    const langHint =
      language === 'bn'
        ? 'Respond in clear professional Bengali (keeping technical terms in English).'
        : 'Respond in clear, natural conversational English.';

    try {
      const geminiRes = await geminiRotator.generateContent({
        model: MODEL_PRIMARY,
        contents: `${langHint}
You are conducting a conversational mock interview for "${String(jobTitle)}".
Required Skills: ${JSON.stringify(Array.isArray(requiredSkills) ? requiredSkills.slice(0, 10) : [])}
Responsibilities: ${JSON.stringify(Array.isArray(responsibilities) ? responsibilities.slice(0, 6) : [])}
Turn Completed: ${Number(turnIndex) || 1}
Question Just Asked: ${String(previousQuestion).slice(0, 500)}
Candidate's Answer: ${String(candidateAnswer).slice(0, 1800)}
Next Planned Question (optional): ${nextPlannedQuestion ? JSON.stringify(nextPlannedQuestion) : 'None'}

Decide the next interviewer message:
- If turnIndex is 1 or 3, OR the candidate's answer was brief or mentioned a skill worth probing, set isFollowUp=true and ask ONE focused follow-up question digging into their real implementation, trade-off, or edge case tied to requiredSkills/responsibilities.
- Otherwise, if Next Planned Question is provided, set isFollowUp=false and introduce/ask that planned topic cleanly.`,
        config: {
          systemInstruction:
            'You are HireMe Conversational Interviewer. Keep questions concise (1-2 sentences), realistic, and directly grounded in what the candidate wrote.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isFollowUp: { type: Type.BOOLEAN },
              category: { type: Type.STRING },
              question: { type: Type.STRING },
              rubric: { type: Type.STRING },
              timeLimitSec: { type: Type.INTEGER },
            },
            required: ['isFollowUp', 'category', 'question', 'rubric', 'timeLimitSec'],
          },
        },
      });
      usedSlotId = geminiRes.usedSlotId;
      result = parseGeminiJson<typeof result>(geminiRes.response.text, {});
    } catch (geminiErr) {
      fallbackUsed = true;
      console.warn(
        '[followup-question] Gemini unavailable, using Python fallback:',
        geminiErr instanceof Error ? geminiErr.message : String(geminiErr)
      );
    }

    if (!result.question || !String(result.question).trim()) {
      fallbackUsed = true;
      usedSlotId = 'python-fallback';
      result = await runPythonAgent<typeof result>('generate_followup', {
        jobTitle,
        requiredSkills,
        responsibilities,
        previousQuestion,
        candidateAnswer,
        nextPlannedQuestion,
        turnIndex,
      });
    }

    res.json({
      isFollowUp: Boolean(result.isFollowUp),
      category: String(result.category || (result.isFollowUp ? 'Follow-up' : 'Role Assessment')).slice(0, 40),
      question: String(result.question || '').slice(0, 600),
      rubric: String(result.rubric || '').slice(0, 400),
      timeLimitSec: Math.max(90, Math.min(300, Number(result.timeLimitSec) || 150)),
      meta: {
        model: fallbackUsed ? 'python-fallback' : MODEL_PRIMARY,
        rotatedSlot: usedSlotId,
        fallbackUsed,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate follow-up question';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 5. AI Mock Interview + Proctoring Security Evaluator (Company Auth + Python Fallback)
// ---------------------------------------------------------------------------
app.post('/api/agents/evaluate-interview', requireFirebaseAuth, async (req, res) => {
  try {
    const {
      jobTitle,
      questions = [],
      answers = [],
      securityTelemetry = {},
      requiredSkills = [],
      responsibilities = [],
    } = req.body || {};

    const hasQuestions = Array.isArray(questions) && questions.length > 0;
    const hasAnswers = Array.isArray(answers) && answers.length > 0;
    if (!hasQuestions && !hasAnswers) {
      res.status(400).json({ error: 'Interview questions and answers are required.' });
      return;
    }

    const qaPairs: Array<{
      questionId: string;
      category: string;
      question: string;
      rubric: string;
      candidateAnswer: string;
      secondsSpent: number;
    }> = [];

    const seenIds = new Set<string>();

    // First include all submitted answers (preserving dynamic follow-up questionText)
    if (Array.isArray(answers)) {
      for (let i = 0; i < answers.length; i += 1) {
        const ans = (answers[i] || {}) as Record<string, unknown>;
        const qid = String(ans.questionId || `q-${i + 1}`);
        seenIds.add(qid);
        const matchedQ = (Array.isArray(questions) ? questions : []).find(
          (q: Record<string, unknown>) => q.id === qid
        ) as Record<string, unknown> | undefined;

        qaPairs.push({
          questionId: qid,
          category: String(ans.category || matchedQ?.category || (ans.isFollowUp ? 'Follow-up' : 'Technical')),
          question: String(ans.questionText || matchedQ?.question || qid),
          rubric: String(matchedQ?.rubric || 'Evaluate technical depth, clarity, and direct relevance to the question.'),
          candidateAnswer: String(ans.answerText || '').slice(0, 2500) || '(No answer provided)',
          secondsSpent: Number(ans.secondsSpent || 0),
        });
      }
    }

    // Include any planned questions not present in answers (only if no follow-up chat replaced them)
    if (qaPairs.length === 0 && Array.isArray(questions)) {
      for (const q of questions as Array<Record<string, unknown>>) {
        const qid = String(q.id || '');
        if (!seenIds.has(qid)) {
          qaPairs.push({
            questionId: qid,
            category: String(q.category || 'Technical'),
            question: String(q.question || ''),
            rubric: String(q.rubric || ''),
            candidateAnswer: '(No answer provided)',
            secondsSpent: 0,
          });
        }
      }
    }

    let aiEvaluation: Record<string, unknown> = {};
    let usedSlotId = 'python-fallback';
    let fallbackUsed = false;

    try {
      const geminiRes = await geminiRotator.generateContent({
        model: MODEL_PRIMARY,
        contents: `Grade this mock interview for "${jobTitle || 'Role'}". Evaluate every answer strictly against its rubric.\n\n${JSON.stringify(qaPairs)}`,
        config: {
          systemInstruction:
            'You are HireMe AI Interview Evaluator. Grade rigorously and fairly (0-100) for technical accuracy and communication clarity, citing concrete evidence from the candidate answers.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              technicalScore: { type: Type.INTEGER },
              communicationScore: { type: Type.INTEGER },
              summary: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              concerns: { type: Type.ARRAY, items: { type: Type.STRING } },
              questionBreakdown: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionId: { type: Type.STRING },
                    score: { type: Type.INTEGER },
                    feedback: { type: Type.STRING },
                  },
                  required: ['questionId', 'score', 'feedback'],
                },
              },
            },
            required: ['technicalScore', 'communicationScore', 'summary', 'strengths', 'concerns', 'questionBreakdown'],
          },
        },
      });
      usedSlotId = geminiRes.usedSlotId;
      aiEvaluation = parseGeminiJson<Record<string, unknown>>(geminiRes.response.text, {});
    } catch (geminiErr) {
      fallbackUsed = true;
      console.warn(
        '[evaluate-interview] Gemini unavailable, using Python fallback:',
        geminiErr instanceof Error ? geminiErr.message : String(geminiErr)
      );
    }

    if (typeof aiEvaluation.technicalScore !== 'number') {
      fallbackUsed = true;
      usedSlotId = 'python-fallback';
      aiEvaluation = await runPythonAgent<Record<string, unknown>>('fallback_evaluate_answers', {
        jobTitle: jobTitle || 'Role',
        qaPairs,
        requiredSkills,
        responsibilities,
      });
    }

    // Python Mock Interview Agent computes objective Proctoring Security Integrity Score & Verdict
    const report = await runPythonAgent<Record<string, unknown>>('synthesize_report', {
      aiEvaluation,
      answers,
      securityTelemetry,
    });

    res.json({
      report,
      meta: {
        model: fallbackUsed ? 'python-fallback' : MODEL_PRIMARY,
        rotatedSlot: usedSlotId,
        fallbackUsed,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to evaluate mock interview';
    res.status(500).json({ error: msg });
  }
});

function buildSmtpTransporter() {
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const transporter = smtpConfigured
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT || 587) === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      })
    : null;
  return { smtpConfigured, transporter };
}

// ---------------------------------------------------------------------------
// 6. Top-N Main Interview Email Dispatcher (Company Authenticated)
// ---------------------------------------------------------------------------
app.post('/api/agents/send-invites', requireFirebaseAuth, async (req, res) => {
  try {
    const { companyName, jobTitle, interviewDate, interviewTime, meetingLink, customMessage, recipients } =
      req.body || {};

    if (!Array.isArray(recipients) || recipients.length === 0) {
      res.status(400).json({ error: 'At least one candidate recipient is required.' });
      return;
    }

    const boundedRecipients = recipients.slice(0, 50);
    const { smtpConfigured, transporter } = buildSmtpTransporter();

    const results: Array<{
      candidateId: string;
      fullName: string;
      email: string;
      status: 'sent_smtp' | 'queued_ready' | 'failed';
      subject: string;
      bodyPreview: string;
      error?: string;
    }> = [];

    for (const r of boundedRecipients) {
      const fullName = String(r.fullName || 'Candidate').slice(0, 100);
      const email = String(r.email || '').trim().slice(0, 140);
      const subject = `Main Interview Invitation — ${String(jobTitle || 'Open Role')} at ${String(companyName || 'HireMe')}`;
      const textBody = [
        `Dear ${fullName},`,
        '',
        `Congratulations! Following our AI-assisted screening and evaluation for the ${jobTitle} position at ${companyName}, you have been selected among our top candidates for the main interview.`,
        '',
        `Date: ${interviewDate || 'To be confirmed'}`,
        `Time: ${interviewTime || 'To be confirmed'}`,
        meetingLink ? `Meeting Link / Location: ${meetingLink}` : '',
        customMessage ? `\nNote from the hiring team:\n${customMessage}` : '',
        '',
        'Please reply to confirm your availability.',
        '',
        `Best regards,`,
        `${companyName} Hiring Team (via HireMe)`,
      ]
        .filter(Boolean)
        .join('\n');

      if (!email || !email.includes('@')) {
        results.push({
          candidateId: String(r.id || ''),
          fullName,
          email,
          status: 'failed',
          subject,
          bodyPreview: textBody,
          error: 'Invalid email address',
        });
        continue;
      }

      if (transporter) {
        try {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: email,
            subject,
            text: textBody,
          });
          results.push({
            candidateId: String(r.id || ''),
            fullName,
            email,
            status: 'sent_smtp',
            subject,
            bodyPreview: textBody,
          });
        } catch (sendErr) {
          results.push({
            candidateId: String(r.id || ''),
            fullName,
            email,
            status: 'failed',
            subject,
            bodyPreview: textBody,
            error: sendErr instanceof Error ? sendErr.message : 'SMTP delivery failed',
          });
        }
      } else {
        results.push({
          candidateId: String(r.id || ''),
          fullName,
          email,
          status: 'queued_ready',
          subject,
          bodyPreview: textBody,
        });
      }
    }

    res.json({
      smtpConfigured,
      dispatchedCount: results.filter((r) => r.status !== 'failed').length,
      results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to dispatch interview invitations';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 6b. Bulk AI Mock Exam Invite & Schedule Reminder Dispatcher
// ---------------------------------------------------------------------------
app.post('/api/agents/send-mock-invites', requireFirebaseAuth, async (req, res) => {
  try {
    const { companyName, jobTitle, scheduledAtText = '', customMessage = '', recipients } = req.body || {};
    if (!Array.isArray(recipients) || recipients.length === 0) {
      res.status(400).json({ error: 'At least one shortlisted candidate is required.' });
      return;
    }

    const boundedRecipients = recipients.slice(0, 50);
    const { smtpConfigured, transporter } = buildSmtpTransporter();
    const results: Array<{
      candidateId: string;
      fullName: string;
      email: string;
      status: 'sent_smtp' | 'queued_ready' | 'failed';
      subject: string;
      bodyPreview: string;
      error?: string;
    }> = [];

    for (const r of boundedRecipients) {
      const fullName = String(r.fullName || 'Candidate').slice(0, 100);
      const email = String(r.email || '').trim().slice(0, 140);
      const interviewUrl = String(r.interviewUrl || '').trim();
      const subject = `AI Mock Interview Link — ${String(jobTitle || 'Open Role')} at ${String(companyName || 'HireMe')}`;
      const scheduleLine = scheduledAtText
        ? `Scheduled Window: Available starting ${scheduledAtText}`
        : 'Availability: Open immediately (complete in a single sitting)';

      const textBody = [
        `Dear ${fullName},`,
        '',
        `You have been shortlisted for the ${jobTitle} role at ${companyName}!`,
        `As the next step, please complete your short AI conversational mock interview using the private link below:`,
        '',
        `Exam Link: ${interviewUrl}`,
        scheduleLine,
        '',
        'Important Proctoring Notes:',
        '- Complete the interview in one sitting without reloading or switching browser tabs.',
        '- Clipboard paste is disabled during the assessment.',
        customMessage ? `\nNote from ${companyName}:\n${customMessage}` : '',
        '',
        `Best of luck,`,
        `${companyName} Hiring Team (via HireMe)`,
      ]
        .filter(Boolean)
        .join('\n');

      if (!email || !email.includes('@')) {
        results.push({
          candidateId: String(r.id || ''),
          fullName,
          email,
          status: 'failed',
          subject,
          bodyPreview: textBody,
          error: 'Invalid email address',
        });
        continue;
      }

      if (transporter) {
        try {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: email,
            subject,
            text: textBody,
          });
          results.push({
            candidateId: String(r.id || ''),
            fullName,
            email,
            status: 'sent_smtp',
            subject,
            bodyPreview: textBody,
          });
        } catch (sendErr) {
          results.push({
            candidateId: String(r.id || ''),
            fullName,
            email,
            status: 'failed',
            subject,
            bodyPreview: textBody,
            error: sendErr instanceof Error ? sendErr.message : 'SMTP delivery failed',
          });
        }
      } else {
        results.push({
          candidateId: String(r.id || ''),
          fullName,
          email,
          status: 'queued_ready',
          subject,
          bodyPreview: textBody,
        });
      }
    }

    res.json({
      smtpConfigured,
      dispatchedCount: results.filter((r) => r.status !== 'failed').length,
      results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to dispatch mock exam links';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 6c. Constructive Rejection / Feedback Email Dispatcher (Non-Selected)
// ---------------------------------------------------------------------------
app.post('/api/agents/send-feedback', requireFirebaseAuth, async (req, res) => {
  try {
    const { companyName, jobTitle, customMessage = '', recipients } = req.body || {};
    if (!Array.isArray(recipients) || recipients.length === 0) {
      res.status(400).json({ error: 'At least one candidate recipient is required.' });
      return;
    }

    const boundedRecipients = recipients.slice(0, 50);
    const { smtpConfigured, transporter } = buildSmtpTransporter();
    const results: Array<{
      candidateId: string;
      fullName: string;
      email: string;
      status: 'sent_smtp' | 'queued_ready' | 'failed';
      subject: string;
      bodyPreview: string;
      error?: string;
    }> = [];

    for (const r of boundedRecipients) {
      const fullName = String(r.fullName || 'Candidate').slice(0, 100);
      const email = String(r.email || '').trim().slice(0, 140);
      const aiScore = Number(r.aiScore || 0);
      const mockScore = Number(r.mockScore || 0);
      const missingSkills = Array.isArray(r.missingSkills)
        ? r.missingSkills.map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 5)
        : [];
      const reasoning = String(r.aiReasoning || '').trim();

      const subject = `Application Update & Feedback — ${String(jobTitle || 'Open Role')} at ${String(companyName || 'HireMe')}`;
      const feedbackLines: string[] = [];
      if (aiScore > 0) feedbackLines.push(`- CV & Skill Match Score: ${aiScore}/100`);
      if (mockScore > 0) feedbackLines.push(`- Mock Interview Score: ${mockScore}/100`);
      if (missingSkills.length > 0) {
        feedbackLines.push(`- Recommended Focus Areas: ${missingSkills.join(', ')}`);
      }
      if (reasoning) {
        feedbackLines.push(`- Screening Summary: ${reasoning}`);
      }
      if (feedbackLines.length === 0) {
        feedbackLines.push(
          '- Other applicants matched closer to our immediate project requirements for this hiring cycle.'
        );
      }

      const textBody = [
        `Dear ${fullName},`,
        '',
        `Thank you for applying for the ${jobTitle} position at ${companyName} and sharing your profile with us.`,
        `While we are moving forward with other finalists for this round, we want to share transparent feedback from our evaluation so it helps your next application:`,
        '',
        ...feedbackLines,
        customMessage ? `\nAdditional note from ${companyName}:\n${customMessage}` : '',
        '',
        'We appreciate your time and encourage you to apply again as new roles open.',
        '',
        `Warm regards,`,
        `${companyName} Hiring Team (via HireMe)`,
      ]
        .filter(Boolean)
        .join('\n');

      if (!email || !email.includes('@')) {
        results.push({
          candidateId: String(r.id || ''),
          fullName,
          email,
          status: 'failed',
          subject,
          bodyPreview: textBody,
          error: 'Invalid email address',
        });
        continue;
      }

      if (transporter) {
        try {
          await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: email,
            subject,
            text: textBody,
          });
          results.push({
            candidateId: String(r.id || ''),
            fullName,
            email,
            status: 'sent_smtp',
            subject,
            bodyPreview: textBody,
          });
        } catch (sendErr) {
          results.push({
            candidateId: String(r.id || ''),
            fullName,
            email,
            status: 'failed',
            subject,
            bodyPreview: textBody,
            error: sendErr instanceof Error ? sendErr.message : 'SMTP delivery failed',
          });
        }
      } else {
        results.push({
          candidateId: String(r.id || ''),
          fullName,
          email,
          status: 'queued_ready',
          subject,
          bodyPreview: textBody,
        });
      }
    }

    res.json({
      smtpConfigured,
      dispatchedCount: results.filter((r) => r.status !== 'failed').length,
      results,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to dispatch candidate feedback';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 7. 24-Hour Auto-Cleanup & Compact History Planner (Company / Admin)
// ---------------------------------------------------------------------------
app.post('/api/agents/plan-retention', requireFirebaseAuth, async (req, res) => {
  try {
    const plan = await runPythonAgent<Record<string, unknown>>('build_retention_plan', req.body || {});
    res.json(plan);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to plan retention cleanup';
    res.status(500).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 8. Super Admin — Python Agents & Free AI Key Rotation Control
// ---------------------------------------------------------------------------
app.get('/api/admin/agent-status', requireSuperAdmin, async (_req, res) => {
  try {
    const pythonHealth = await runPythonAgent<{ ok: boolean; runtime: string; agents: string[] }>('health');
    res.json({
      pythonRuntime: pythonHealth.runtime,
      pythonOk: pythonHealth.ok,
      agents: pythonHealth.agents,
      agentTelemetry: getPythonAgentTelemetry(),
      keyRotation: geminiRotator.getPublicStatus(),
      smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to read agent status';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/admin/rotation-strategy', requireSuperAdmin, (req, res) => {
  const { strategy, toggleSlotId, enabled, resetCooldowns } = req.body || {};
  if (strategy) {
    geminiRotator.setStrategy(strategy as RotationStrategy);
  }
  if (typeof toggleSlotId === 'string' && typeof enabled === 'boolean') {
    geminiRotator.toggleSlot(toggleSlotId, enabled);
  }
  if (resetCooldowns) {
    geminiRotator.resetCooldowns();
  }
  res.json({ keyRotation: geminiRotator.getPublicStatus() });
});

app.post('/api/admin/test-rotation', requireSuperAdmin, async (_req, res) => {
  try {
    const start = Date.now();
    const { response, usedSlotId, usedEnvVar } = await geminiRotator.generateContent({
      model: MODEL_PRIMARY,
      contents: 'Respond with exactly the word READY.',
    });
    res.json({
      ok: true,
      reply: (response.text || '').trim().slice(0, 40),
      usedSlotId,
      usedEnvVar,
      latencyMs: Date.now() - start,
      keyRotation: geminiRotator.getPublicStatus(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Rotation ping failed';
    res.status(500).json({ error: msg });
  }
});

// Global error handler for Multer / JSON errors
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  next(err);
});

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getFirebaseConfigMeta(): { projectId: string; databaseId: string } | null {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
    if (!parsed.projectId || !parsed.firestoreDatabaseId) return null;
    return { projectId: parsed.projectId, databaseId: parsed.firestoreDatabaseId };
  } catch {
    return null;
  }
}

async function injectJobOgMeta(html: string, jobId: string): Promise<string> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(jobId)) return html;
  const fb = getFirebaseConfigMeta();
  if (!fb) return html;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const url = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/${fb.databaseId}/documents/jobs/${jobId}`;
    const resp = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (!resp.ok) return html;

    const docData = (await resp.json()) as {
      fields?: Record<string, { stringValue?: string }>;
    };
    const fields = docData.fields;
    if (!fields || fields.status?.stringValue !== 'published') return html;

    const title = fields.title?.stringValue || 'Open Role';
    const companyName = fields.companyName?.stringValue || 'HireMe';
    const location = fields.location?.stringValue || '';
    const summary = fields.summary?.stringValue || '';

    const pageTitle = escapeHtmlAttr(`${title} — ${companyName} | HireMe`);
    const desc = escapeHtmlAttr(
      `${companyName}${location ? ` (${location})` : ''} is hiring for ${title}. ${summary}`.slice(0, 220)
    );

    return html
      .replace(/<title>[^<]*<\/title>/, `<title>${pageTitle}</title>`)
      .replace(
        /<meta name="description" content="[^"]*"\s*\/>/,
        `<meta name="description" content="${desc}" />`
      )
      .replace(
        /<meta property="og:title" content="[^"]*"\s*\/>/,
        `<meta property="og:title" content="${pageTitle}" />`
      )
      .replace(
        /<meta property="og:description" content="[^"]*"\s*\/>/,
        `<meta property="og:description" content="${desc}" />`
      );
  } catch {
    return html;
  }
}

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('/apply/:jobId', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        const withOg = await injectJobOgMeta(transformed, req.params.jobId);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(withOg);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.get('/apply/:jobId', async (req, res) => {
      const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
      const withOg = await injectJobOgMeta(indexHtml, req.params.jobId);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(withOg);
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HireMe server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
