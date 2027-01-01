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
import type {
  InterviewAnswer,
  InterviewQuestion,
  MockInterviewSession,
  SecurityTelemetry,
  TopicFollowUpState,
  TurnTimingEntry,
} from '../types';

interface MockInterviewExamPageProps {
  interviewId: string;
  onNavigate: (path: string) => void;
}

type InterviewTurnType = 'main' | 'followup' | 'pivot' | 'clarification';

interface ChatMessage {
  id: string;
  role: 'interviewer' | 'candidate';
  text: string;
  acknowledgement?: string;
  category?: string;
  isFollowUp?: boolean;
  turnType?: InterviewTurnType;
  section?: 'warmup_unscored' | 'core_scored';
  scored?: boolean;
  questionId: string;
}

interface ActivePrompt {
  id: string;
  parentQuestionId: string;
  section?: 'warmup_unscored' | 'core_scored';
  scored: boolean;
  category: string;
  targetSkillOrResp?: string;
  question: string;
  rubric: string;
  pivotGuidance?: string;
  timeLimitSec: number;
  isFollowUp: boolean;
  turnType: InterviewTurnType;
}

const EMPTY_TOPIC_STATE: TopicFollowUpState = {
  followUpUsed: false,
  pivotUsed: false,
  clarificationUsed: false,
};

function isStructuredSession(questions: InterviewQuestion[] | undefined): boolean {
  if (!Array.isArray(questions) || questions.length === 0) return false;
  return questions.some(
    (q) => q.section === 'warmup_unscored' || q.section === 'core_scored' || q.scored === false
  );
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
  const [topicStateMap, setTopicStateMap] = useState<Record<string, TopicFollowUpState>>({});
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
            candidateSummary: data.securityTelemetry?.candidateSummary || '',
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
                topicStateMap?: Record<string, TopicFollowUpState>;
                draftText?: string;
                currentElapsedSec?: number;
                telemetry?: Partial<SecurityTelemetry>;
                examStartEpoch?: number;
                chatComplete?: boolean;
              };
              if (Array.isArray(draft.chatMessages)) setChatMessages(draft.chatMessages);
              if (Array.isArray(draft.answersList)) setAnswersList(draft.answersList);
              if (typeof draft.plannedCursor === 'number') setPlannedCursor(draft.plannedCursor);
              if (draft.activeQuestion !== undefined) {
                setActiveQuestion(
                  draft.activeQuestion
                    ? { ...draft.activeQuestion, rubric: '', pivotGuidance: undefined }
                    : null
                );
              }
              if (draft.topicStateMap && typeof draft.topicStateMap === 'object') {
                setTopicStateMap(draft.topicStateMap);
              }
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
                setSecurityNotice(
                  reloadCount === 1
                    ? 'Page reloaded — your draft was restored (1 grace reload allowed).'
                    : 'Page reload logged — your draft was restored.'
                );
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
          topicStateMap,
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
    topicStateMap,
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

  const isStructured = isStructuredSession(session?.questions);
  const warmUpCount = session
    ? session.questions.filter((q) => q.section === 'warmup_unscored' || q.scored === false).length
    : 0;
  const coreCount = session ? Math.max(0, session.questions.length - warmUpCount) : 0;
  const totalTopics = session ? (isStructured ? session.questions.length : Math.min(8, Math.max(session.questions.length, 3) + 1)) : 5;
  const maxTotalTurns = isStructured && session ? Math.max(session.questions.length * 3, 27) : totalTopics;
  const scoredQuestions = session
    ? isStructured
      ? session.questions.filter((q) => q.section !== 'warmup_unscored' && q.scored !== false)
      : session.questions
    : [];
  const answeredScoredParentIds = new Set<string>(
    answersList.map((a) => a.parentQuestionId || a.questionId)
  );
  if (activeQuestion && draftText.trim()) {
    answeredScoredParentIds.add(activeQuestion.parentQuestionId || activeQuestion.id);
  }
  const unansweredCoreCount = scoredQuestions.filter((q) => !answeredScoredParentIds.has(q.id)).length;
  const completedTopicCount = (() => {
    if (!session) return 0;
    if (!isStructured) return Math.min(answersList.length, totalTopics);
    if (chatComplete) return session.questions.length;
    return Math.min(session.questions.length, Math.max(0, plannedCursor - 1));
  })();
  const currentTopicDisplayIndex = chatComplete
    ? totalTopics
    : Math.min(totalTopics, completedTopicCount + 1);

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
    const firstIsWarmUp = firstQ.section === 'warmup_unscored' || firstQ.scored === false;
    const firstSection: 'warmup_unscored' | 'core_scored' | undefined = isStructured
      ? firstIsWarmUp
        ? 'warmup_unscored'
        : 'core_scored'
      : firstQ.section;
    const initialPrompt: ActivePrompt = {
      id: firstQ.id,
      parentQuestionId: firstQ.id,
      section: firstSection,
      scored: !firstIsWarmUp,
      category: firstQ.category,
      targetSkillOrResp: firstQ.targetSkillOrResp,
      question: firstQ.question,
      rubric: '',
      timeLimitSec: firstQ.timeLimitSec || (firstIsWarmUp ? 150 : 180),
      isFollowUp: false,
      turnType: 'main',
    };

    const lang = session.securityTelemetry?.language || telemetry.language || 'en';
    const welcomeText = isStructured
      ? lang === 'bn'
        ? `স্বাগতম, ${session.candidateFirstName}! আমরা হালকা কিছু পরিচিতিমূলক প্রশ্ন দিয়ে শুরু করব (এগুলোতে নম্বর কাটা হবে না), তারপর মূল কারিগরি প্রশ্নগুলোতে যাব। কোনো টুল সম্পর্কে না জানলে নির্দ্বিধায় সৎভাবে বলবেন।`
        : `Welcome, ${session.candidateFirstName}! We'll start with ${warmUpCount} relaxed, unscored warm-up question${warmUpCount === 1 ? '' : 's'} before moving into ${coreCount} standardized role questions. Feel free to speak naturally—if you haven't used a specific tool, just say so honestly.`
      : undefined;

    setTopicStateMap({});
    setActiveQuestion(initialPrompt);
    setChatMessages([
      {
        id: `msg-${firstQ.id}`,
        role: 'interviewer',
        acknowledgement: welcomeText,
        text: firstQ.question,
        category: firstQ.category,
        isFollowUp: false,
        turnType: 'main',
        section: firstSection,
        scored: !firstIsWarmUp,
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

    const activeParentId = activeQuestion.parentQuestionId || activeQuestion.id;
    const newAnswer: InterviewAnswer = {
      questionId: activeQuestion.id,
      parentQuestionId: activeParentId,
      questionText: activeQuestion.question.slice(0, 400),
      category: activeQuestion.category.slice(0, 40),
      isFollowUp: activeQuestion.isFollowUp,
      turnType: activeQuestion.turnType,
      scored: activeQuestion.scored,
      answerText: cleanAnswer.slice(0, 2500),
      secondsSpent: currentElapsedSec,
    };

    const nextAnswersList = [...answersList, newAnswer];
    const candidateBubble: ChatMessage = {
      id: `cand-${Date.now()}`,
      role: 'candidate',
      text: cleanAnswer,
      turnType: activeQuestion.turnType,
      questionId: activeQuestion.id,
    };

    const nextHistory = [...chatMessages, candidateBubble]
      .slice(-8)
      .map((m) => ({
        role: m.role,
        text: m.text.slice(0, 320),
        turnType: m.turnType || (m.isFollowUp ? 'followup' : 'main'),
      }));

    setAnswersList(nextAnswersList);
    setChatMessages((prev) => [...prev, candidateBubble]);
    setDraftText('');

    const nextPlanned = session.questions[plannedCursor] || null;
    const currentState = topicStateMap[activeParentId] || EMPTY_TOPIC_STATE;
    const hardTurnCapReached = nextAnswersList.length >= maxTotalTurns;
    const legacyWrapUp =
      !isStructured &&
      (nextAnswersList.length >= totalTopics ||
        (!nextPlanned && nextAnswersList.length >= session.questions.length + 1));

    if (hardTurnCapReached || legacyWrapUp) {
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
          text: `Thank you for your thoughtful answers, ${session.candidateFirstName}. Please review and submit your assessment below.`,
          category: 'Completed',
          questionId: 'complete',
        },
      ]);
      return;
    }

    const coveredSkills = Array.from(
      new Set(
        session.questions
          .slice(0, plannedCursor)
          .map((q) => (q.targetSkillOrResp || q.category || '').trim())
          .filter(Boolean)
      )
    );

    setSendingTurn(true);
    try {
      const followup = await apiFollowupQuestion({
        interviewId: session.id,
        jobTitle: session.jobTitle,
        requiredSkills: session.securityTelemetry?.requiredSkills || [],
        responsibilities: session.securityTelemetry?.responsibilities || [],
        previousQuestion: activeQuestion.question,
        questionId: activeQuestion.id,
        parentQuestionId: activeParentId,
        currentQuestion: {
          id: activeParentId,
          section: activeQuestion.section,
          scored: activeQuestion.scored,
          category: activeQuestion.category,
          targetSkillOrResp: activeQuestion.targetSkillOrResp,
          question: activeQuestion.question,
        },
        currentTopicState: currentState,
        conversationHistory: nextHistory,
        coveredSkills,
        candidateSummary: session.securityTelemetry?.candidateSummary || telemetry.candidateSummary || '',
        candidateAnswer: cleanAnswer,
        clientElapsedSec: currentElapsedSec,
        nextPlannedQuestion: nextPlanned,
        turnIndex: nextAnswersList.length,
        language: telemetry.language || session.securityTelemetry?.language || 'en',
      });

      // Attach detectedIntent onto the answer we just submitted
      if (followup.detectedIntent) {
        const lastIdx = nextAnswersList.length - 1;
        setAnswersList((prev) =>
          prev.map((ans, idx) =>
            idx === lastIdx
              ? { ...ans, detectedIntent: followup.detectedIntent }
              : ans
          )
        );
      }

      if (Array.isArray(followup.turnTimings) && followup.turnTimings.length > 0) {
        setTurnTimings(followup.turnTimings);
        void updateDoc(doc(db, 'interviews', session.id), {
          turnTimings: followup.turnTimings,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      if (followup.action === 'complete') {
        setActiveQuestion(null);
        setChatComplete(true);
        setChatMessages((prev) => [
          ...prev,
          {
            id: `wrap-${Date.now()}`,
            role: 'interviewer',
            acknowledgement: followup.acknowledgement || undefined,
            text: `Thank you for taking the time to talk through these topics, ${session.candidateFirstName}. Please review and submit your assessment below.`,
            category: 'Completed',
            questionId: 'complete',
          },
        ]);
        return;
      }

      const isFollowUpTurn =
        followup.action === 'pivot' ||
        followup.action === 'followup' ||
        followup.action === 'clarification' ||
        followup.isFollowUp;

      if (isFollowUpTurn) {
        setTopicStateMap((prev) => {
          const prevSt = prev[activeParentId] || EMPTY_TOPIC_STATE;
          return {
            ...prev,
            [activeParentId]: {
              followUpUsed: prevSt.followUpUsed || followup.action === 'followup',
              pivotUsed: prevSt.pivotUsed || followup.action === 'pivot',
              clarificationUsed: prevSt.clarificationUsed || followup.action === 'clarification',
            },
          };
        });
      }

      const usedPlanned = !isFollowUpTurn && Boolean(nextPlanned);
      if (usedPlanned) {
        setPlannedCursor((c) => c + 1);
      }

      const targetQ = usedPlanned && nextPlanned ? nextPlanned : null;
      const targetIsWarmUp = targetQ
        ? targetQ.section === 'warmup_unscored' || targetQ.scored === false
        : !activeQuestion.scored;
      const nextSection: 'warmup_unscored' | 'core_scored' | undefined = targetQ
        ? isStructured
          ? targetIsWarmUp
            ? 'warmup_unscored'
            : 'core_scored'
          : targetQ.section
        : activeQuestion.section;

      const nextQId = targetQ
        ? targetQ.id
        : `${activeParentId}-${followup.turnType || 'followup'}-${nextAnswersList.length + 1}`;
      const nextParentId = targetQ ? targetQ.id : activeParentId;
      const nextTurnType: InterviewTurnType = targetQ ? 'main' : followup.turnType || 'followup';

      const nextPrompt: ActivePrompt = {
        id: nextQId,
        parentQuestionId: nextParentId,
        section: nextSection,
        scored: targetQ ? !targetIsWarmUp : activeQuestion.scored,
        category: targetQ ? targetQ.category : followup.category,
        targetSkillOrResp: targetQ ? targetQ.targetSkillOrResp : activeQuestion.targetSkillOrResp,
        question: followup.question || targetQ?.question || '',
        rubric: '',
        timeLimitSec: followup.timeLimitSec || targetQ?.timeLimitSec || 150,
        isFollowUp: isFollowUpTurn,
        turnType: nextTurnType,
      };

      setActiveQuestion(nextPrompt);
      setCurrentElapsedSec(0);
      setRemainingSec(nextPrompt.timeLimitSec);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `int-${Date.now()}-${nextAnswersList.length}`,
          role: 'interviewer',
          acknowledgement: followup.acknowledgement || undefined,
          text: nextPrompt.question,
          category: nextPrompt.category,
          isFollowUp: nextPrompt.isFollowUp,
          turnType: nextPrompt.turnType,
          section: nextPrompt.section,
          scored: nextPrompt.scored,
          questionId: nextPrompt.id,
        },
      ]);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.expired)) {
        setServerExpired(true);
        return;
      }
      if (nextPlanned) {
        const nextIsWarmUp = nextPlanned.section === 'warmup_unscored' || nextPlanned.scored === false;
        const nextPrompt: ActivePrompt = {
          id: nextPlanned.id,
          parentQuestionId: nextPlanned.id,
          section: isStructured
            ? nextIsWarmUp
              ? 'warmup_unscored'
              : 'core_scored'
            : nextPlanned.section,
          scored: !nextIsWarmUp,
          category: nextPlanned.category,
          targetSkillOrResp: nextPlanned.targetSkillOrResp,
          question: nextPlanned.question,
          rubric: '',
          timeLimitSec: nextPlanned.timeLimitSec || 180,
          isFollowUp: false,
          turnType: 'main',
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
            acknowledgement: 'Connection timed out while preparing a follow-up — moving to the next topic.',
            text: nextPrompt.question,
            category: nextPrompt.category,
            isFollowUp: false,
            turnType: 'main',
            section: nextPrompt.section,
            scored: nextPrompt.scored,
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
      candidateSummary: session.securityTelemetry?.candidateSummary || telemetry.candidateSummary || '',
      totalDurationSec,
    };

    let latestTimings = [...turnTimings];
    let finalAnswers = [...answersList];
    if (activeQuestion && draftText.trim()) {
      const draftAnswerText = draftText.trim().slice(0, 2500);
      finalAnswers.push({
        questionId: activeQuestion.id,
        parentQuestionId: activeQuestion.parentQuestionId || activeQuestion.id,
        questionText: activeQuestion.question.slice(0, 400),
        category: activeQuestion.category.slice(0, 40),
        isFollowUp: activeQuestion.isFollowUp,
        turnType: activeQuestion.turnType,
        scored: activeQuestion.scored,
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
    finalAnswers = finalAnswers.slice(0, 30);

    const path = `interviews/${session.id}`;
    try {
      await updateDoc(doc(db, 'interviews', session.id), {
        answers: finalAnswers,
        securityTelemetry: finalTelemetry,
        ...(latestTimings.length > 0 ? { turnTimings: latestTimings.slice(0, 30) } : {}),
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
          <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-2.5" />
          <p className="text-xs text-zinc-500">Loading assessment...</p>
        </div>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full saas-surface rounded-2xl p-8 text-center">
          <h1 className="font-display text-lg font-bold tracking-tight text-zinc-950">
            Session Unavailable
          </h1>
          <p className="mt-2.5 text-sm text-red-900 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {error || 'Unable to load this assessment session.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 saas-btn-primary px-4 py-2 text-xs"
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
        <div className="max-w-md w-full saas-surface rounded-2xl p-8 text-center">
          <ShieldAlert className="w-8 h-8 text-zinc-900 mx-auto mb-3" />
          <h1 className="font-display text-lg font-bold tracking-tight text-zinc-950">
            Assessment Window Closed
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600 leading-relaxed">
            This assessment link for <span className="font-semibold text-zinc-950">{session.jobTitle}</span> closed
            {expiresAtMs ? ` on ${new Date(expiresAtMs).toLocaleString()}` : ''}. Please contact {session.companyName} if you need a new invitation.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mt-6 saas-btn-primary px-4 py-2 text-xs"
          >
            Return Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 flex flex-col">
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-zinc-950/[0.08]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950 text-[11px] font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-xs text-zinc-500 truncate">
            <span className="truncate">{session.companyName}</span>
            <span aria-hidden="true">/</span>
            <span className="text-zinc-950 font-medium truncate">{session.jobTitle}</span>
          </div>
          {started && !submittedDone ? (
            <div className="flex items-center gap-3 font-mono text-xs font-semibold tabular-nums text-zinc-950 shrink-0">
              <span className="text-zinc-500">
                {isStructured ? `Topic ${currentTopicDisplayIndex}/${totalTopics}` : `${currentTopicDisplayIndex}/${totalTopics}`}
              </span>
              {!chatComplete && (
                <div
                  className={`flex items-center gap-1.5 ${
                    remainingSec === 0
                      ? 'text-zinc-950 font-bold underline decoration-2 underline-offset-4'
                      : remainingSec <= 30
                        ? 'text-zinc-900 font-bold'
                        : 'text-zinc-950'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{formatTimer(remainingSec)}</span>
                  {remainingSec === 0 && (
                    <span className="hidden sm:inline font-sans text-[11px] font-medium">
                      · Time elapsed — submit when ready
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <span className="text-xs font-medium text-zinc-500 whitespace-nowrap shrink-0">
              Assessment Room
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8">
        {submittedDone ? (
          <div className="saas-surface rounded-2xl p-8 sm:p-10 text-center max-w-md mx-auto">
            <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
              Assessment Submitted
            </h1>
            <p className="mt-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900 font-medium leading-relaxed">
              Your responses have been delivered to <span className="font-semibold">{session.companyName}</span>.
            </p>
            <div className="mt-6 pt-5 border-t border-zinc-950/[0.08] flex flex-wrap justify-center gap-3 text-xs text-zinc-500 font-mono tabular-nums">
              <span>Answered: {answersList.length || session.answers?.length || session.questions.length}</span>
              <span>·</span>
              <span>Tab switches: {telemetry.tabSwitches || session.securityTelemetry?.tabSwitches || 0}</span>
              <span>·</span>
              <span>Focus shifts: {telemetry.focusLosses || session.securityTelemetry?.focusLosses || 0}</span>
              <span>·</span>
              <span>Reloads: {telemetry.pageReloads || session.securityTelemetry?.pageReloads || 0}</span>
            </div>
          </div>
        ) : !started ? (
          <div className="saas-surface rounded-2xl p-7 sm:p-9 max-w-xl mx-auto">
            <p className="text-xs font-medium text-zinc-500">{session.companyName}</p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-zinc-950">
              {session.jobTitle}
            </h1>
            <p className="mt-1.5 text-sm text-zinc-600">
              Candidate: <span className="font-semibold text-zinc-950">{session.candidateFirstName}</span> ·{' '}
              <span className="font-mono tabular-nums">{totalTopics}</span>{' '}
              {isStructured
                ? `topics (${warmUpCount} unscored warm-up + ${coreCount} scored core)`
                : 'questions'}
            </p>

            {isLockedUntilSchedule && (
              <div className="mt-5 rounded-xl bg-zinc-100 border border-zinc-950/[0.12] p-4 flex items-start gap-3">
                <CalendarClock className="w-4 h-4 text-zinc-900 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-medium text-zinc-900">
                    Assessment window opens on {new Date(scheduledMs).toLocaleString()}
                  </p>
                  <p className="mt-1 font-mono text-base font-bold text-zinc-950 tabular-nums">
                    {formatCountdown(scheduledMs, nowTick)}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-zinc-950/[0.08] space-y-3 text-xs text-zinc-600">
              {isStructured && (
                <div className="rounded-lg bg-zinc-50 border border-zinc-950/[0.08] px-3.5 py-2.5 text-zinc-700 leading-relaxed">
                  Your first <span className="font-semibold text-zinc-950">{warmUpCount} warm-up &amp; background questions</span> are{' '}
                  <span className="font-semibold text-zinc-950">unscored</span> and give reviewers context about you.
                  All applicants answer the exact same <span className="font-semibold text-zinc-950">{coreCount} core role questions</span> for fairness.
                  If you haven&apos;t used a specific tool, it is completely okay to say so honestly—we&apos;ll offer one gentle alternative angle and keep moving.
                </div>
              )}
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-4 h-4 text-zinc-950 shrink-0" />
                <span>Natural conversation with empathetic follow-ups when helpful</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-zinc-950 shrink-0" />
                <span>Tab switches, focus changes, paste attempts, and pacing are verified</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Maximize2 className="w-4 h-4 text-zinc-500 shrink-0" />
                <span>Complete in one fullscreen sitting without refreshing the page</span>
              </div>
              {expiresAtMs > 0 && (
                <div className="flex items-center gap-2.5 text-zinc-700">
                  <CalendarClock className="w-4 h-4 text-zinc-500 shrink-0" />
                  <span>Assessment link closes on {new Date(expiresAtMs).toLocaleString()}</span>
                </div>
              )}
            </div>

            <div className="mt-7 flex items-center justify-end">
              <button
                type="button"
                disabled={isLockedUntilSchedule}
                onClick={() => void handleStartExam()}
                className="saas-btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0"
              >
                {isLockedUntilSchedule ? 'Locked Until Scheduled Time' : 'Begin Assessment'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="saas-surface rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-2 text-zinc-950 font-semibold">
                <ShieldCheck className="w-4 h-4 text-zinc-950" />
                <span>Proctoring Active</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-zinc-500 font-mono tabular-nums">
                <span>Tab switches: {telemetry.tabSwitches}</span>
                <span>·</span>
                <span>Focus shifts: {telemetry.focusLosses}</span>
                <span>·</span>
                <span>Blocked pastes: {telemetry.pasteAttempts}</span>
                <span>·</span>
                <span>Screen exits: {telemetry.fullscreenExits}</span>
                <span>·</span>
                <span>Reloads: {telemetry.pageReloads || 0}</span>
              </div>
            </div>

            {securityNotice && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-900 rounded-lg px-4 py-2 flex items-center gap-2 text-xs font-medium"
              >
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                <span>{securityNotice}</span>
              </div>
            )}

            <div className="saas-surface rounded-2xl flex flex-col overflow-hidden">
              {/* Segmented Topic Progress Strip */}
              <div className="px-5 py-3 border-b border-zinc-950/[0.08] bg-white space-y-2">
                {isStructured && !chatComplete && activeQuestion && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-zinc-900">
                      {activeQuestion.section === 'warmup_unscored' || !activeQuestion.scored
                        ? 'Warm-Up · Unscored'
                        : 'Core Assessment · Scored'}
                    </span>
                    <span className="font-mono text-zinc-500 tabular-nums">
                      Topic {currentTopicDisplayIndex} of {totalTopics}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  {Array.from({ length: totalTopics }).map((_, idx) => {
                    const completed = idx < completedTopicCount;
                    const active = !chatComplete && idx === completedTopicCount;
                    return (
                      <div
                        key={idx}
                        className={`h-1.5 flex-1 rounded-full transition-colors ${
                          completed ? 'bg-zinc-950' : active ? 'bg-zinc-500' : 'bg-zinc-200'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-4 max-h-[54vh] min-h-[320px] overflow-y-auto bg-zinc-50/70">
                {chatMessages.map((msg) => {
                  const turnLabel =
                    msg.turnType === 'pivot'
                      ? 'Alternative Angle'
                      : msg.turnType === 'clarification'
                        ? 'Clarification'
                        : msg.turnType === 'followup' || msg.isFollowUp
                          ? 'Follow-up'
                          : msg.category || 'Interviewer';
                  const phaseHint =
                    isStructured && msg.questionId !== 'complete' && msg.section
                      ? msg.section === 'warmup_unscored' || msg.scored === false
                        ? 'Unscored'
                        : 'Scored'
                      : null;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === 'candidate' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                          msg.role === 'candidate'
                            ? 'bg-zinc-950 text-white rounded-br-sm'
                            : 'bg-white border border-zinc-950/[0.08] text-zinc-900 rounded-bl-sm'
                        }`}
                      >
                        {msg.role === 'interviewer' && (
                          <p className="text-[11px] font-semibold text-zinc-500 mb-1">
                            {turnLabel}
                            {phaseHint ? <span className="font-normal text-zinc-400"> · {phaseHint}</span> : null}
                          </p>
                        )}
                        {msg.role === 'interviewer' && msg.acknowledgement && (
                          <p className="text-[13px] text-zinc-500 italic mb-2 pb-2 border-b border-zinc-950/[0.06] whitespace-pre-wrap">
                            {msg.acknowledgement}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      </div>
                    </div>
                  );
                })}

                {sendingTurn && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-zinc-950/[0.08] rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs text-zinc-500 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-950" />
                      <span>Preparing next prompt...</span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="border-t border-zinc-950/[0.08] bg-white p-4 sm:p-5">
                {chatComplete ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <p className="text-xs text-zinc-600 font-mono tabular-nums">
                      {answersList.length} response(s) recorded
                    </p>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmitExam()}
                      className="saas-btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0"
                    >
                      {submitting ? 'Submitting...' : 'Submit Assessment'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <textarea
                      rows={3}
                      maxLength={2500}
                      aria-label="Your interview answer"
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
                      placeholder="Write your answer naturally — or say honestly if you haven't used a tool yet (Ctrl+Enter to send)..."
                      className="saas-input p-3.5 leading-relaxed disabled:bg-zinc-50"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 text-xs text-zinc-400 font-mono tabular-nums">
                        <span>{draftText.length} / 2500</span>
                        <span>·</span>
                        <span>{formatTimer(currentElapsedSec)}</span>
                        {draftText.trim().length > 0 && (
                          <>
                            <span>·</span>
                            <span className="font-sans text-[11px] text-zinc-500">Draft saved</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2.5">
                        {answersList.length >= Math.min(2, session.questions.length) &&
                          (confirmFinishEarly ? (
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {unansweredCoreCount > 0 && (
                                <span
                                  role="alert"
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-300 px-2.5 py-1.5 text-[11px] font-medium text-amber-900"
                                >
                                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>
                                    {unansweredCoreCount} scored core topic{unansweredCoreCount === 1 ? '' : 's'} unanswered (will receive 0/100).
                                  </span>
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={submitting || sendingTurn}
                                onClick={() => void handleSubmitExam()}
                                className="px-3 py-2 text-xs font-semibold text-white bg-zinc-950 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-50"
                              >
                                Submit Anyway
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmFinishEarly(false)}
                                className="px-2.5 py-2 text-xs font-medium text-zinc-600 hover:text-zinc-950"
                              >
                                Continue
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={submitting || sendingTurn}
                              onClick={() => setConfirmFinishEarly(true)}
                              className="saas-btn-secondary px-3.5 py-2 text-xs"
                            >
                              Finish Early
                            </button>
                          ))}
                        <button
                          type="button"
                          disabled={sendingTurn || !draftText.trim()}
                          onClick={() => void handleSendAnswer()}
                          className="saas-btn-primary px-4 py-2 text-xs"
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
