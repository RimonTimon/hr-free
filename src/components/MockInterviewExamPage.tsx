import React, { useEffect, useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { ShieldAlert, ShieldCheck, Clock, CheckCircle2, Maximize2, Loader2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { InterviewAnswer, MockInterviewSession, SecurityTelemetry } from '../types';

interface MockInterviewExamPageProps {
  interviewId: string;
  onNavigate: (path: string) => void;
}

export const MockInterviewExamPage: React.FC<MockInterviewExamPageProps> = ({
  interviewId,
  onNavigate,
}) => {
  const [session, setSession] = useState<MockInterviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [started, setStarted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<string, string>>({});
  const [timeSpentMap, setTimeSpentMap] = useState<Record<string, number>>({});
  const [remainingSec, setRemainingSec] = useState(180);
  const [submitting, setSubmitting] = useState(false);
  const [submittedDone, setSubmittedDone] = useState(false);

  // Real browser proctoring telemetry
  const [telemetry, setTelemetry] = useState<SecurityTelemetry>({
    tabSwitches: 0,
    focusLosses: 0,
    pasteAttempts: 0,
    fullscreenExits: 0,
    totalDurationSec: 0,
    userAgentSummary: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : '',
  });
  const [securityNotice, setSecurityNotice] = useState('');
  const examStartEpochRef = useRef<number>(Date.now());
  const wasFullscreenRef = useRef(false);
  const draftKey = `hireme_exam_draft_${interviewId}`;

  useEffect(() => {
    let active = true;
    async function loadInterview() {
      setLoading(true);
      setError('');
      try {
        const snap = await getDoc(doc(db, 'interviews', interviewId));
        if (!active) return;
        if (!snap.exists()) {
          setError('This mock interview link is invalid or has expired after the 24-hour retention purge.');
          return;
        }
        const data = { id: snap.id, ...(snap.data() as Omit<MockInterviewSession, 'id'>) };
        setSession(data);
        if (data.status === 'submitted' || data.status === 'evaluated') {
          setSubmittedDone(true);
          try {
            localStorage.removeItem(draftKey);
          } catch {
            // Ignore storage errors
          }
        } else {
          let restored = false;
          try {
            const rawDraft = localStorage.getItem(draftKey);
            if (rawDraft) {
              const draft = JSON.parse(rawDraft) as {
                started?: boolean;
                currentIndex?: number;
                answersMap?: Record<string, string>;
                timeSpentMap?: Record<string, number>;
                telemetry?: Partial<SecurityTelemetry>;
                examStartEpoch?: number;
              };
              if (draft.answersMap) setAnswersMap(draft.answersMap);
              if (draft.timeSpentMap) setTimeSpentMap(draft.timeSpentMap);
              if (typeof draft.currentIndex === 'number' && draft.currentIndex >= 0 && draft.currentIndex < data.questions.length) {
                setCurrentIndex(draft.currentIndex);
              }
              if (draft.telemetry) {
                setTelemetry((prev) => ({
                  ...prev,
                  tabSwitches: Math.max(prev.tabSwitches, draft.telemetry?.tabSwitches || 0),
                  focusLosses: Math.max(prev.focusLosses, draft.telemetry?.focusLosses || 0),
                  pasteAttempts: Math.max(prev.pasteAttempts, draft.telemetry?.pasteAttempts || 0),
                  fullscreenExits: Math.max(prev.fullscreenExits, draft.telemetry?.fullscreenExits || 0),
                }));
              }
              if (typeof draft.examStartEpoch === 'number') {
                examStartEpochRef.current = draft.examStartEpoch;
              }
              if (draft.started) {
                setStarted(true);
                restored = true;
                const q = data.questions[draft.currentIndex || 0];
                const spent = draft.timeSpentMap?.[q?.id || ''] || 0;
                setRemainingSec(Math.max(0, (q?.timeLimitSec || 180) - spent));
              }
            }
          } catch {
            // Ignore malformed local draft
          }
          if (!restored && data.questions.length > 0) {
            setRemainingSec(data.questions[0].timeLimitSec || 180);
          }
        }
      } catch {
        if (!active) return;
        setError('Unable to open this interview session.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadInterview();
    return () => {
      active = false;
    };
  }, [interviewId, draftKey]);

  // Persist exam draft & proctoring telemetry locally while exam is active
  useEffect(() => {
    if (!started || submittedDone || !session) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          started,
          currentIndex,
          answersMap,
          timeSpentMap,
          telemetry,
          examStartEpoch: examStartEpochRef.current,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [draftKey, started, submittedDone, session, currentIndex, answersMap, timeSpentMap, telemetry]);

  // Real proctoring monitors active while exam is running
  useEffect(() => {
    if (!started || submittedDone) return;

    const handleVisibility = () => {
      if (document.hidden) {
        setTelemetry((prev) => ({ ...prev, tabSwitches: prev.tabSwitches + 1 }));
        setSecurityNotice('Tab switch recorded in exam security log.');
      }
    };

    const handleBlur = () => {
      setTelemetry((prev) => ({ ...prev, focusLosses: prev.focusLosses + 1 }));
    };

    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      if (wasFullscreenRef.current && !isFs) {
        setTelemetry((prev) => ({ ...prev, fullscreenExits: prev.fullscreenExits + 1 }));
        setSecurityNotice('Fullscreen exit recorded in exam security log.');
      }
      wasFullscreenRef.current = isFs;
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [started, submittedDone]);

  // Live countdown & per-question elapsed time
  useEffect(() => {
    if (!started || submittedDone || !session) return;
    const currentQ = session.questions[currentIndex];
    if (!currentQ) return;

    const timer = window.setInterval(() => {
      setTimeSpentMap((prev) => ({
        ...prev,
        [currentQ.id]: (prev[currentQ.id] || 0) + 1,
      }));
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [started, submittedDone, session, currentIndex]);

  const handleStartExam = async () => {
    if (!session) return;
    examStartEpochRef.current = Date.now();
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        wasFullscreenRef.current = true;
      }
    } catch {
      // Fullscreen may be restricted inside iframe; continue gracefully
    }

    try {
      await updateDoc(doc(db, 'interviews', session.id), {
        status: 'in_progress',
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Proceed even if already in_progress
    }

    setStarted(true);
    setRemainingSec(session.questions[0]?.timeLimitSec || 180);
  };

  const handleSelectQuestion = (nextIdx: number) => {
    if (!session || nextIdx < 0 || nextIdx >= session.questions.length) return;
    setCurrentIndex(nextIdx);
    const q = session.questions[nextIdx];
    const spent = timeSpentMap[q.id] || 0;
    setRemainingSec(Math.max(0, (q.timeLimitSec || 180) - spent));
  };

  const handlePasteAttempt = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setTelemetry((prev) => ({ ...prev, pasteAttempts: prev.pasteAttempts + 1 }));
    setSecurityNotice('Clipboard paste is disabled and logged for exam integrity.');
  };

  const handleSubmitExam = async () => {
    if (!session || submitting) return;
    setSubmitting(true);
    setError('');

    const totalDurationSec = Math.max(1, Math.round((Date.now() - examStartEpochRef.current) / 1000));
    const finalTelemetry: SecurityTelemetry = {
      ...telemetry,
      totalDurationSec,
    };

    const answers: InterviewAnswer[] = session.questions.map((q) => ({
      questionId: q.id,
      answerText: (answersMap[q.id] || '').trim().slice(0, 2500),
      secondsSpent: timeSpentMap[q.id] || 0,
    }));

    const path = `interviews/${session.id}`;
    try {
      await updateDoc(doc(db, 'interviews', session.id), {
        answers,
        securityTelemetry: finalTelemetry,
        status: 'submitted',
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // Ignore storage errors
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen().catch(() => undefined);
      }
      setSubmittedDone(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch {
        setError('Unable to submit exam answers. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center">
          <Loader2 className="w-6 h-6 animate-spin text-blue-700 mx-auto mb-3" />
          <p className="text-sm text-slate-600">Preparing secure interview room...</p>
        </div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
          <h1 className="font-display text-xl font-bold text-slate-950">Interview Session Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            Back to HireMe
          </button>
        </div>
      </div>
    );
  }

  const currentQuestion = session.questions[currentIndex];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <span className="font-display text-lg font-bold text-slate-950 whitespace-nowrap shrink-0">
            HireMe Exam Room
          </span>
          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 truncate">
            <span>{session.companyName}</span>
            <span aria-hidden="true">·</span>
            <span>{session.jobTitle}</span>
          </div>
          {started && !submittedDone ? (
            <div className="flex items-center gap-2 font-mono text-sm font-semibold tabular-nums text-slate-900 shrink-0">
              <Clock className="w-4 h-4 text-blue-700" />
              <span>{formatTimer(remainingSec)}</span>
            </div>
          ) : (
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
              Proctored Assessment
            </span>
          )}
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        {submittedDone ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center max-w-xl mx-auto">
            <CheckCircle2 className="w-12 h-12 text-emerald-700 mx-auto mb-4" />
            <h1 className="font-display text-2xl font-bold text-slate-950">
              Mock Interview Submitted
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Thank you, <span className="font-semibold text-slate-900">{session.candidateFirstName}</span>. Your answers and proctoring integrity log have been locked and delivered to{' '}
              <span className="font-semibold text-slate-900">{session.companyName}</span> for AI evaluation. Top-performing candidates will receive a main interview email directly.
            </p>
            <div className="mt-6 pt-5 border-t border-slate-200 flex flex-wrap justify-center gap-4 text-xs text-slate-500 font-mono tabular-nums">
              <span>Questions: {session.questions.length}</span>
              <span>·</span>
              <span>Tab Switches: {telemetry.tabSwitches || session.securityTelemetry?.tabSwitches || 0}</span>
              <span>·</span>
              <span>Paste Attempts: {telemetry.pasteAttempts || session.securityTelemetry?.pasteAttempts || 0}</span>
            </div>
          </div>
        ) : !started ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 max-w-2xl mx-auto">
            <p className="text-xs font-medium text-blue-700">AI Mock Interview Briefing</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-slate-950">
              Welcome, {session.candidateFirstName}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Role: <span className="font-semibold text-slate-900">{session.jobTitle}</span> at{' '}
              <span className="font-semibold text-slate-900">{session.companyName}</span> ·{' '}
              <span className="font-mono tabular-nums">{session.questions.length}</span> questions
            </p>

            <div className="mt-6 pt-6 border-t border-slate-200 space-y-3 text-sm text-slate-700">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <p>
                  <span className="font-semibold text-slate-900">Active Proctoring:</span> Browser tab switches, window focus loss, fullscreen exits, and clipboard paste attempts are automatically recorded and included in your report.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Maximize2 className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <p>
                  <span className="font-semibold text-slate-900">Single Attempt Lock:</span> Once submitted, responses are permanently locked and sent to the hiring team for AI scoring.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Clock className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <p>
                  <span className="font-semibold text-slate-900">Structured Timing:</span> Each question displays a recommended timer. Write clear, original responses in your own words.
                </p>
              </div>
            </div>

            <div className="mt-8 flex items-center justify-end">
              <button
                type="button"
                onClick={() => void handleStartExam()}
                className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors"
              >
                Begin Proctored Interview
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Security Telemetry Bar */}
            <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-2 text-slate-700 font-medium">
                <ShieldCheck className="w-4 h-4 text-blue-700" />
                <span>Proctoring Active</span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-slate-600 font-mono tabular-nums">
                <span>Tab Switches: {telemetry.tabSwitches}</span>
                <span>·</span>
                <span>Paste Blocked: {telemetry.pasteAttempts}</span>
                <span>·</span>
                <span>Fullscreen Exits: {telemetry.fullscreenExits}</span>
              </div>
            </div>

            {securityNotice && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-amber-800">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{securityNotice}</span>
              </div>
            )}

            {/* Question Stepper Tabs */}
            <div className="flex flex-wrap items-center gap-2">
              {session.questions.map((q, idx) => {
                const answered = Boolean((answersMap[q.id] || '').trim());
                const active = idx === currentIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleSelectQuestion(idx)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors font-mono tabular-nums whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : answered
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Q{idx + 1}
                  </button>
                );
              })}
            </div>

            {/* Active Question Panel */}
            {currentQuestion && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
                <div className="flex items-center justify-between gap-4 text-xs text-slate-500 mb-3">
                  <span>
                    Question {currentIndex + 1} of {session.questions.length} · {currentQuestion.category}
                  </span>
                  <span className="font-mono tabular-nums">
                    Recommended: {Math.round(currentQuestion.timeLimitSec / 60)} min
                  </span>
                </div>

                <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-950 leading-snug">
                  {currentQuestion.question}
                </h2>

                <div className="mt-6">
                  <label className="block text-xs font-medium text-slate-700 mb-2">
                    Your Answer (clipboard paste disabled)
                  </label>
                  <textarea
                    rows={8}
                    maxLength={2500}
                    value={answersMap[currentQuestion.id] || ''}
                    onChange={(e) =>
                      setAnswersMap((prev) => ({
                        ...prev,
                        [currentQuestion.id]: e.target.value,
                      }))
                    }
                    onPaste={handlePasteAttempt}
                    placeholder="Type your detailed, original answer here..."
                    className="w-full rounded-lg border border-slate-300 p-4 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                    <span>{(answersMap[currentQuestion.id] || '').length} / 2500 chars</span>
                    <span>Elapsed: {formatTimer(timeSpentMap[currentQuestion.id] || 0)}</span>
                  </div>
                </div>

                <div className="mt-6 pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => handleSelectQuestion(currentIndex - 1)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    Previous
                  </button>

                  {currentIndex < session.questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => handleSelectQuestion(currentIndex + 1)}
                      className="px-5 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Next Question
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmitExam()}
                      className="px-6 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      {submitting ? 'Submitting Exam...' : 'Submit Final Answers'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
