import React, { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ShieldAlert,
  ShieldCheck,
  Clock,
  CheckCircle2,
  Maximize2,
  Loader2,
  Send,
  CalendarClock,
  MessageSquare,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ApiError, apiFollowupQuestion, apiRecordInterviewTurn } from '../lib/api';
import type { InterviewAnswer, MockInterviewSession, SecurityTelemetry, TurnTimingEntry } from '../types';

interface MockInterviewExamPageProps {
  interviewId: string;
  onNavigate: (path: string) => void;
}

interface ChatMessage {
  id: string;
  role: 'interviewer' | 'candidate';
  text: string;
  category?: string;
  isFollowUp?: boolean;
  questionId: string;
}

interface ActivePrompt {
  id: string;
  category: string;
  question: string;
  rubric: string;
  timeLimitSec: number;
  isFollowUp: boolean;
}

function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const MockInterviewExamPage: React.FC<MockInterviewExamPageProps> = ({
  interviewId,
  onNavigate,
}) => {
  const [session, setSession] = useState<MockInterviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [started, setStarted] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [answersList, setAnswersList] = useState<InterviewAnswer[]>([]);
  const [plannedCursor, setPlannedCursor] = useState(1);
  const [activeQuestion, setActiveQuestion] = useState<ActivePrompt | null>(null);
  const [draftText, setDraftText] = useState('');
  const [sendingTurn, setSendingTurn] = useState(false);
  const [chatComplete, setChatComplete] = useState(false);

  const [currentElapsedSec, setCurrentElapsedSec] = useState(0);
  const [remainingSec, setRemainingSec] = useState(180);
  const [submitting, setSubmitting] = useState(false);
  const [submittedDone, setSubmittedDone] = useState(false);
  const [confirmFinishEarly, setConfirmFinishEarly] = useState(false);
  const [turnTimings, setTurnTimings] = useState<TurnTimingEntry[]>([]);
  const [serverExpired, setServerExpired] = useState(false);

  const [telemetry, setTelemetry] = useState<SecurityTelemetry>({
    tabSwitches: 0,
    focusLosses: 0,
    pasteAttempts: 0,
    fullscreenExits: 0,
    pageReloads: 0,
    totalDurationSec: 0,
    userAgentSummary: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : '',
  });
  const [securityNotice, setSecurityNotice] = useState('');
  const examStartEpochRef = useRef<number>(Date.now());
  const wasFullscreenRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const draftKey = `hireme_exam_draft_${interviewId}`;

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setLoading(true);
    setError('');
    let initializedLocal = false;

    const unsubscribe = onSnapshot(
      doc(db, 'interviews', interviewId),
      (snap) => {
        if (!snap.exists()) {
          setSession(null);
          setError('This interview link is invalid or has expired.');
          setLoading(false);
          return;
        }
        const data = { id: snap.id, ...(snap.data() as Omit<MockInterviewSession, 'id'>) };
        setSession(data);
        if (Array.isArray(data.turnTimings)) {
          setTurnTimings(data.turnTimings);
        }

        if (data.status === 'submitted' || data.status === 'evaluated') {
          setSubmittedDone(true);
          try {
            localStorage.removeItem(draftKey);
          } catch {
            // Ignore storage errors
          }
          setLoading(false);
          return;
        }

        if (!initializedLocal) {
          initializedLocal = true;
          setTelemetry((prev) => ({
            ...prev,
            scheduledAtIso: data.securityTelemetry?.scheduledAtIso ?? null,
            language: data.securityTelemetry?.language || 'en',
            requiredSkills: data.securityTelemetry?.requiredSkills || [],
            responsibilities: data.securityTelemetry?.responsibilities || [],
          }));

          let restored = false;
          try {
            const rawDraft = localStorage.getItem(draftKey);
            if (rawDraft) {
              const draft = JSON.parse(rawDraft) as {
                started?: boolean;
                chatMessages?: ChatMessage[];
                answersList?: InterviewAnswer[];
                plannedCursor?: number;
                activeQuestion?: ActivePrompt | null;
                draftText?: string;
                currentElapsedSec?: number;
                telemetry?: Partial<SecurityTelemetry>;
                examStartEpoch?: number;
                chatComplete?: boolean;
              };
              if (Array.isArray(draft.chatMessages)) setChatMessages(draft.chatMessages);
              if (Array.isArray(draft.answersList)) setAnswersList(draft.answersList);
              if (typeof draft.plannedCursor === 'number') setPlannedCursor(draft.plannedCursor);
              if (draft.activeQuestion !== undefined) setActiveQuestion(draft.activeQuestion);
              if (typeof draft.draftText === 'string') setDraftText(draft.draftText);
              if (typeof draft.currentElapsedSec === 'number') setCurrentElapsedSec(draft.currentElapsedSec);
              if (typeof draft.chatComplete === 'boolean') setChatComplete(draft.chatComplete);
              if (typeof draft.examStartEpoch === 'number') {
                examStartEpochRef.current = draft.examStartEpoch;
              }
              if (draft.started) {
                const reloadCount = (draft.telemetry?.pageReloads || 0) + 1;
                setTelemetry((prev) => ({
                  ...prev,
                  tabSwitches: Math.max(prev.tabSwitches, draft.telemetry?.tabSwitches || 0),
                  focusLosses: Math.max(prev.focusLosses, draft.telemetry?.focusLosses || 0),
                  pasteAttempts: Math.max(prev.pasteAttempts, draft.telemetry?.pasteAttempts || 0),
                  fullscreenExits: Math.max(prev.fullscreenExits, draft.telemetry?.fullscreenExits || 0),
                  pageReloads: reloadCount,
                }));
                setSecurityNotice('Page reload logged in security telemetry.');
                setStarted(true);
                restored = true;
                const qLimit = draft.activeQuestion?.timeLimitSec || 180;
                setRemainingSec(Math.max(0, qLimit - (draft.currentElapsedSec || 0)));
              }
            }
          } catch {
            // Ignore malformed local draft
          }
          if (!restored && data.questions.length > 0) {
            setRemainingSec(data.questions[0].timeLimitSec || 180);
          }
        } else {
          // Keep scheduledAtIso & metadata synced live if updated before candidate starts
          setTelemetry((prev) => ({
            ...prev,
            scheduledAtIso: data.securityTelemetry?.scheduledAtIso ?? prev.scheduledAtIso ?? null,
            language: data.securityTelemetry?.language || prev.language || 'en',
          }));
        }
        setLoading(false);
      },
      () => {
        setError('Unable to open this interview session.');
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [interviewId, draftKey]);

  useEffect(() => {
    if (!started || submittedDone || !session) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({
          started,
          chatMessages,
          answersList,
          plannedCursor,
          activeQuestion,
          draftText,
          currentElapsedSec,
          chatComplete,
          telemetry,
          examStartEpoch: examStartEpochRef.current,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    draftKey,
    started,
    submittedDone,
    session,
    chatMessages,
    answersList,
    plannedCursor,
    activeQuestion,
    draftText,
    currentElapsedSec,
    chatComplete,
    telemetry,
  ]);

  useEffect(() => {
    if (!started || submittedDone) return;

    const handleVisibility = () => {
      if (document.hidden) {
        setTelemetry((prev) => ({ ...prev, tabSwitches: prev.tabSwitches + 1 }));
        setSecurityNotice('Tab switch recorded.');
      }
    };

    const handleBlur = () => {
      setTelemetry((prev) => ({ ...prev, focusLosses: prev.focusLosses + 1 }));
    };

    const handleFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      if (wasFullscreenRef.current && !isFs) {
        setTelemetry((prev) => ({ ...prev, fullscreenExits: prev.fullscreenExits + 1 }));
        setSecurityNotice('Fullscreen exit recorded.');
      }
      wasFullscreenRef.current = isFs;
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [started, submittedDone]);

  useEffect(() => {
    if (!started || submittedDone || chatComplete || !activeQuestion) return;
    const timer = window.setInterval(() => {
      setCurrentElapsedSec((prev) => prev + 1);
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [started, submittedDone, chatComplete, activeQuestion]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, sendingTurn]);

  const scheduledIso = session?.securityTelemetry?.scheduledAtIso || null;
  const scheduledMs = scheduledIso ? new Date(scheduledIso).getTime() : 0;
  const isLockedUntilSchedule = Boolean(scheduledMs && !Number.isNaN(scheduledMs) && nowTick < scheduledMs);
  const expiresAtMs = session?.expiresAt?.toMillis ? session.expiresAt.toMillis() : 0;
  const isExpired = Boolean((expiresAtMs && nowTick > expiresAtMs) || serverExpired);

  const maxTurns = session ? Math.min(8, Math.max(session.questions.length, 3) + 1) : 5;

  const handleStartExam = async () => {
    if (!session || isLockedUntilSchedule || isExpired || session.questions.length === 0) return;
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

    void apiRecordInterviewTurn({
      interviewId: session.id,
      phase: 'start',
    }).catch((err) => {
      if (err instanceof ApiError && (err.status === 410 || err.expired)) {
        setServerExpired(true);
      }
    });

    const firstQ = session.questions[0];
    const initialPrompt: ActivePrompt = {
      id: firstQ.id,
      category: firstQ.category,
      question: firstQ.question,
      rubric: firstQ.rubric,
      timeLimitSec: firstQ.timeLimitSec || 180,
      isFollowUp: false,
    };

    setActiveQuestion(initialPrompt);
    setChatMessages([
      {
        id: `msg-${firstQ.id}`,
        role: 'interviewer',
        text: firstQ.question,
        category: firstQ.category,
        isFollowUp: false,
        questionId: firstQ.id,
      },
    ]);
    setPlannedCursor(1);
    setCurrentElapsedSec(0);
    setRemainingSec(initialPrompt.timeLimitSec);
    setStarted(true);
  };

  const handlePasteAttempt = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setTelemetry((prev) => ({ ...prev, pasteAttempts: prev.pasteAttempts + 1 }));
    setSecurityNotice('Paste blocked and logged.');
  };

  const handleSendAnswer = async () => {
    if (!session || !activeQuestion || sendingTurn || chatComplete || isExpired) return;
    const cleanAnswer = draftText.trim();
    if (!cleanAnswer) return;

    const newAnswer: InterviewAnswer = {
      questionId: activeQuestion.id,
      questionText: activeQuestion.question.slice(0, 400),
      category: activeQuestion.category.slice(0, 40),
      isFollowUp: activeQuestion.isFollowUp,
      answerText: cleanAnswer.slice(0, 2500),
      secondsSpent: currentElapsedSec,
    };

    const nextAnswersList = [...answersList, newAnswer];
    const candidateBubble: ChatMessage = {
      id: `cand-${Date.now()}`,
      role: 'candidate',
      text: cleanAnswer,
      questionId: activeQuestion.id,
    };

    setAnswersList(nextAnswersList);
    setChatMessages((prev) => [...prev, candidateBubble]);
    setDraftText('');

    const nextPlanned = session.questions[plannedCursor] || null;
    const shouldWrapUp =
      nextAnswersList.length >= maxTurns ||
      (!nextPlanned && nextAnswersList.length >= session.questions.length + 1);

    if (shouldWrapUp) {
      setSendingTurn(true);
      try {
        const rec = await apiRecordInterviewTurn({
          interviewId: session.id,
          phase: 'answer',
          questionId: activeQuestion.id,
          turnIndex: nextAnswersList.length,
          answerText: cleanAnswer,
          clientElapsedSec: currentElapsedSec,
        });
        if (Array.isArray(rec.turnTimings) && rec.turnTimings.length > 0) {
          setTurnTimings(rec.turnTimings);
          void updateDoc(doc(db, 'interviews', session.id), {
            turnTimings: rec.turnTimings,
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 410 || err.expired)) {
          setServerExpired(true);
          setSendingTurn(false);
          return;
        }
      } finally {
        setSendingTurn(false);
      }

      setActiveQuestion(null);
      setChatComplete(true);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `wrap-${Date.now()}`,
          role: 'interviewer',
          text: `All prompts complete, ${session.candidateFirstName}. Click Submit Interview below to finish.`,
          category: 'Completed',
          questionId: 'complete',
        },
      ]);
      return;
    }

    setSendingTurn(true);
    try {
      const followup = await apiFollowupQuestion({
        interviewId: session.id,
        jobTitle: session.jobTitle,
        requiredSkills: session.securityTelemetry?.requiredSkills || [],
        responsibilities: session.securityTelemetry?.responsibilities || [],
        previousQuestion: activeQuestion.question,
        questionId: activeQuestion.id,
        candidateAnswer: cleanAnswer,
        clientElapsedSec: currentElapsedSec,
        nextPlannedQuestion: nextPlanned,
        turnIndex: nextAnswersList.length,
        language: telemetry.language || session.securityTelemetry?.language || 'en',
      });

      if (Array.isArray(followup.turnTimings) && followup.turnTimings.length > 0) {
        setTurnTimings(followup.turnTimings);
        void updateDoc(doc(db, 'interviews', session.id), {
          turnTimings: followup.turnTimings,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      const usedPlanned = !followup.isFollowUp && Boolean(nextPlanned);
      const nextQId =
        usedPlanned && nextPlanned ? nextPlanned.id : `followup-${nextAnswersList.length + 1}`;

      if (usedPlanned) {
        setPlannedCursor((c) => c + 1);
      }

      const nextPrompt: ActivePrompt = {
        id: nextQId,
        category: followup.category,
        question: followup.question,
        rubric: followup.rubric,
        timeLimitSec: followup.timeLimitSec || 150,
        isFollowUp: followup.isFollowUp,
      };

      setActiveQuestion(nextPrompt);
      setCurrentElapsedSec(0);
      setRemainingSec(nextPrompt.timeLimitSec);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `int-${Date.now()}-${nextAnswersList.length}`,
          role: 'interviewer',
          text: nextPrompt.question,
          category: nextPrompt.category,
          isFollowUp: nextPrompt.isFollowUp,
          questionId: nextPrompt.id,
        },
      ]);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.expired)) {
        setServerExpired(true);
        return;
      }
      if (nextPlanned) {
        const nextPrompt: ActivePrompt = {
          id: nextPlanned.id,
          category: nextPlanned.category,
          question: nextPlanned.question,
          rubric: nextPlanned.rubric,
          timeLimitSec: nextPlanned.timeLimitSec || 180,
          isFollowUp: false,
        };
        setPlannedCursor((c) => c + 1);
        setActiveQuestion(nextPrompt);
        setCurrentElapsedSec(0);
        setRemainingSec(nextPrompt.timeLimitSec);
        setChatMessages((prev) => [
          ...prev,
          {
            id: `int-fallback-${Date.now()}`,
            role: 'interviewer',
            text: nextPrompt.question,
            category: nextPrompt.category,
            isFollowUp: false,
            questionId: nextPrompt.id,
          },
        ]);
      } else {
        setActiveQuestion(null);
        setChatComplete(true);
      }
    } finally {
      setSendingTurn(false);
    }
  };

  const handleSubmitExam = async () => {
    if (!session || submitting) return;
    setSubmitting(true);
    setError('');

    const totalDurationSec = Math.max(1, Math.round((Date.now() - examStartEpochRef.current) / 1000));
    const finalTelemetry: SecurityTelemetry = {
      ...telemetry,
      scheduledAtIso: session.securityTelemetry?.scheduledAtIso ?? telemetry.scheduledAtIso ?? null,
      language: session.securityTelemetry?.language || telemetry.language || 'en',
      requiredSkills: session.securityTelemetry?.requiredSkills || telemetry.requiredSkills || [],
      responsibilities: session.securityTelemetry?.responsibilities || telemetry.responsibilities || [],
      totalDurationSec,
    };

    let latestTimings = [...turnTimings];
    let finalAnswers = [...answersList];
    if (activeQuestion && draftText.trim()) {
      const draftAnswerText = draftText.trim().slice(0, 2500);
      finalAnswers.push({
        questionId: activeQuestion.id,
        questionText: activeQuestion.question.slice(0, 400),
        category: activeQuestion.category.slice(0, 40),
        isFollowUp: activeQuestion.isFollowUp,
        answerText: draftAnswerText,
        secondsSpent: currentElapsedSec,
      });
      try {
        const rec = await apiRecordInterviewTurn({
          interviewId: session.id,
          phase: 'answer',
          questionId: activeQuestion.id,
          turnIndex: finalAnswers.length,
          answerText: draftAnswerText,
          clientElapsedSec: currentElapsedSec,
        });
        if (Array.isArray(rec.turnTimings) && rec.turnTimings.length > 0) {
          latestTimings = rec.turnTimings;
          setTurnTimings(rec.turnTimings);
        }
      } catch (err) {
        if (err instanceof ApiError && (err.status === 410 || err.expired)) {
          setServerExpired(true);
          setSubmitting(false);
          return;
        }
      }
    }
    finalAnswers = finalAnswers.slice(0, 10);

    const path = `interviews/${session.id}`;
    try {
      await updateDoc(doc(db, 'interviews', session.id), {
        answers: finalAnswers,
        securityTelemetry: finalTelemetry,
        ...(latestTimings.length > 0 ? { turnTimings: latestTimings.slice(0, 10) } : {}),
        status: 'submitted',
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAnswersList(finalAnswers);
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
        setError('Unable to submit answers. Please try again.');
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
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="text-center">
          <Loader2 className="w-5 h-5 animate-spin text-neutral-900 mx-auto mb-2.5" />
          <p className="text-xs text-neutral-500">Loading interview...</p>
        </div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
          <h1 className="font-display text-lg font-semibold tracking-tight text-neutral-950">
            Session Unavailable
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600">{error}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors"
          >
            Return Home
          </button>
        </div>
      </div>
    );
  }

  if (isExpired && !submittedDone) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
          <ShieldAlert className="w-8 h-8 text-amber-700 mx-auto mb-3" />
          <h1 className="font-display text-lg font-semibold tracking-tight text-neutral-950">
            Interview Window Expired
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
            This mock interview link for <span className="font-medium text-neutral-950">{session.jobTitle}</span> closed
            {expiresAtMs ? ` on ${new Date(expiresAtMs).toLocaleString()}` : ''}. Please contact {session.companyName} if you need a new invitation.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors"
          >
            Return Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900 flex flex-col">
      <header className="sticky top-0 z-20 bg-white/85 backdrop-blur-md border-b border-black/[0.06]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-neutral-950 whitespace-nowrap shrink-0">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-neutral-950 text-[11px] font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-xs text-neutral-500 truncate">
            <span className="truncate">{session.companyName}</span>
            <span aria-hidden="true">/</span>
            <span className="text-neutral-800 font-medium truncate">{session.jobTitle}</span>
          </div>
          {started && !submittedDone ? (
            <div className="flex items-center gap-3 font-mono text-xs font-medium tabular-nums text-neutral-950 shrink-0">
              <span className="text-neutral-500">
                {Math.min(answersList.length + (chatComplete ? 0 : 1), maxTurns)}/{maxTurns}
              </span>
              {!chatComplete && (
                <div
                  className={`flex items-center gap-1.5 ${
                    remainingSec === 0
                      ? 'text-red-600'
                      : remainingSec <= 30
                        ? 'text-amber-700'
                        : 'text-neutral-950'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{formatTimer(remainingSec)}</span>
                  {remainingSec === 0 && (
                    <span className="hidden sm:inline font-sans text-[11px] font-medium">
                      · Time elapsed — send when ready
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <span className="text-xs text-neutral-500 whitespace-nowrap shrink-0">
              Interview Room
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8">
        {submittedDone ? (
          <div className="saas-surface rounded-xl p-8 sm:p-10 text-center max-w-md mx-auto">
            <CheckCircle2 className="w-9 h-9 text-emerald-700 mx-auto mb-4" />
            <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
              Interview Submitted
            </h1>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              Delivered to <span className="font-medium text-neutral-950">{session.companyName}</span>.
            </p>
            <div className="mt-6 pt-5 border-t border-black/[0.06] flex flex-wrap justify-center gap-3 text-xs text-neutral-500 font-mono tabular-nums">
              <span>Answered: {answersList.length || session.answers?.length || session.questions.length}</span>
              <span>·</span>
              <span>Tabs: {telemetry.tabSwitches || session.securityTelemetry?.tabSwitches || 0}</span>
              <span>·</span>
              <span>Focus: {telemetry.focusLosses || session.securityTelemetry?.focusLosses || 0}</span>
              <span>·</span>
              <span>Reloads: {telemetry.pageReloads || session.securityTelemetry?.pageReloads || 0}</span>
            </div>
          </div>
        ) : !started ? (
          <div className="saas-surface rounded-xl p-7 sm:p-9 max-w-xl mx-auto">
            <p className="text-xs font-medium text-neutral-500">{session.companyName}</p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-neutral-950">
              {session.jobTitle}
            </h1>
            <p className="mt-1.5 text-sm text-neutral-600">
              Candidate: <span className="font-medium text-neutral-950">{session.candidateFirstName}</span> ·{' '}
              <span className="font-mono tabular-nums">{maxTurns}</span> turns
            </p>

            {isLockedUntilSchedule && (
              <div className="mt-5 rounded-xl bg-amber-50/70 border border-amber-200/80 p-4 flex items-start gap-3">
                <CalendarClock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-medium text-amber-950">
                    Opens {new Date(scheduledMs).toLocaleString()}
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold text-amber-950 tabular-nums">
                    {formatCountdown(scheduledMs, nowTick)}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-black/[0.06] space-y-3 text-xs text-neutral-600">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Adaptive follow-up prompts based on your answers</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Tab switches, focus changes, paste attempts, and turn pacing are logged</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Maximize2 className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Complete in one sitting without reloading</span>
              </div>
              {expiresAtMs > 0 && (
                <div className="flex items-center gap-2.5 text-neutral-700">
                  <CalendarClock className="w-4 h-4 text-neutral-400 shrink-0" />
                  <span>Link closes {new Date(expiresAtMs).toLocaleString()}</span>
                </div>
              )}
            </div>

            <div className="mt-7 flex items-center justify-end">
              <button
                type="button"
                disabled={isLockedUntilSchedule}
                onClick={() => void handleStartExam()}
                className="px-5 py-2.5 text-sm font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                {isLockedUntilSchedule ? 'Locked Until Scheduled Time' : 'Begin Interview'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="saas-surface rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-2 text-neutral-800 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Proctoring Active</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-neutral-500 font-mono tabular-nums">
                <span>Tabs: {telemetry.tabSwitches}</span>
                <span>·</span>
                <span>Focus: {telemetry.focusLosses}</span>
                <span>·</span>
                <span>Paste: {telemetry.pasteAttempts}</span>
                <span>·</span>
                <span>FS Exits: {telemetry.fullscreenExits}</span>
                <span>·</span>
                <span>Reloads: {telemetry.pageReloads || 0}</span>
              </div>
            </div>

            {securityNotice && (
              <div className="bg-amber-50/80 border border-amber-200/80 rounded-lg px-4 py-2 flex items-center gap-2 text-xs font-medium text-amber-800">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{securityNotice}</span>
              </div>
            )}

            <div className="saas-surface rounded-xl flex flex-col overflow-hidden">
              {/* Segmented Turn Progress Strip */}
              <div className="px-5 py-3 border-b border-black/[0.06] bg-white flex items-center gap-1.5">
                {Array.from({ length: maxTurns }).map((_, idx) => {
                  const completed = idx < answersList.length;
                  const active = !chatComplete && idx === answersList.length;
                  return (
                    <div
                      key={idx}
                      className={`h-1 flex-1 rounded-full transition-colors ${
                        completed ? 'bg-neutral-950' : active ? 'bg-neutral-500' : 'bg-neutral-200'
                      }`}
                    />
                  );
                })}
              </div>

              <div className="p-5 sm:p-6 space-y-4 max-h-[54vh] min-h-[320px] overflow-y-auto bg-[#FAFAFA]/60">
                {chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'candidate' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'candidate'
                          ? 'bg-neutral-950 text-white rounded-br-sm'
                          : 'bg-white border border-black/[0.07] text-neutral-900 rounded-bl-sm'
                      }`}
                    >
                      {msg.role === 'interviewer' && (
                        <p className="text-[11px] font-medium text-neutral-400 mb-1">
                          {msg.isFollowUp ? 'Follow-up' : msg.category || 'Interviewer'}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                ))}

                {sendingTurn && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-black/[0.07] rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs text-neutral-500 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-700" />
                      <span>Next question...</span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="border-t border-black/[0.06] bg-white p-4 sm:p-5">
                {chatComplete ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <p className="text-xs text-neutral-600 font-mono tabular-nums">
                      {answersList.length} response(s) recorded
                    </p>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmitExam()}
                      className="px-5 py-2 text-sm font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                    >
                      {submitting ? 'Submitting...' : 'Submit Interview'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <textarea
                      rows={3}
                      maxLength={2500}
                      disabled={sendingTurn || submitting}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      onPaste={handlePasteAttempt}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !sendingTurn && draftText.trim()) {
                          e.preventDefault();
                          void handleSendAnswer();
                        }
                      }}
                      placeholder="Write your answer (Ctrl+Enter to send)..."
                      className="saas-input p-3.5 leading-relaxed disabled:bg-neutral-50"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 text-xs text-neutral-400 font-mono tabular-nums">
                        <span>{draftText.length} / 2500</span>
                        <span>·</span>
                        <span>{formatTimer(currentElapsedSec)}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        {answersList.length >= Math.min(2, session.questions.length) &&
                          (confirmFinishEarly ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={submitting || sendingTurn}
                                onClick={() => void handleSubmitExam()}
                                className="px-3 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors disabled:opacity-50"
                              >
                                Confirm Finish?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmFinishEarly(false)}
                                className="px-2.5 py-2 text-xs font-medium text-neutral-600 hover:text-neutral-950"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={submitting || sendingTurn}
                              onClick={() => setConfirmFinishEarly(true)}
                              className="px-3.5 py-2 text-xs font-medium text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg transition-colors disabled:opacity-50"
                            >
                              Finish Early
                            </button>
                          ))}
                        <button
                          type="button"
                          disabled={sendingTurn || !draftText.trim()}
                          onClick={() => void handleSendAnswer()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-45 transition-colors"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{sendingTurn ? 'Sending...' : 'Send Answer'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
