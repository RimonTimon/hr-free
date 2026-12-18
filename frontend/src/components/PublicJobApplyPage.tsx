import React, { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { Upload, CheckCircle2, FileText, ArrowLeft, Loader2, ChevronDown, X, Copy, Check, ExternalLink } from 'lucide-react';
import { db, generateSafeId, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiExtractCv, apiPrepareApplication, apiRollbackPrepareApplication, ApiError } from '../lib/api';
import type { JobPost } from '../types';

interface PublicJobApplyPageProps {
  jobId: string;
  onNavigate: (path: string) => void;
}

const MAX_COMPRESSED_CV_CHARS = 2400;

function compressCvTextClient(raw: string, maxChars = MAX_COMPRESSED_CV_CHARS): string {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const boilerplateRe =
    /^(curriculum\s+vitae|resume|cv|biodata|page\s+\d+(?:\s+of\s+\d+)?|references?\s*(?:are\s+)?available\s+(?:on|upon)\s+request\.?|i\s+hereby\s+declare.*|declaration\s*:?|[-=_*~•·]{3,})$/i;
  const seen = new Set<string>();
  const kept: string[] = [];

  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.replace(/\s+/g, ' ').replace(/^[\s|•·-]+|[\s|•·-]+$/g, '');
    if (line.length < 2 || boilerplateRe.test(line)) continue;
    const low = line.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    kept.push(line);
  }

  const compact = kept.join('\n');
  if (compact.length <= maxChars) return compact;
  const head = Math.floor(maxChars * 0.7);
  const tail = maxChars - head - 5;
  return `${compact.slice(0, head).trimEnd()}\n...\n${compact.slice(-tail).trimStart()}`;
}

const applyCopy = {
  home: 'Home',
  portalLabel: 'Application Portal',
  loadingRole: 'Loading role...',
  unavailableTitle: 'Position Unavailable',
  returnHome: 'Return Home',
  applyHeading: 'Submit Your Application',
  applySub: 'Upload your resume to auto-fill details — no account required.',
  pasteText: 'Paste CV text',
  hideText: 'Hide text input',
  dropHint: 'Drop your CV here or click to browse',
  dropSub: 'PDF, DOCX, or TXT · Max 5 MB',
  parsing: 'Parsing & scanning resume...',
  removeFile: 'Remove file',
  autoFill: 'Auto-Fill',
  pastePlaceholder: 'Paste your CV text...',
  fullName: 'Full Name *',
  fullNamePlaceholder: 'Your full name',
  email: 'Email Address *',
  phone: 'Phone Number',
  phonePlaceholder: 'Phone number',
  experience: 'Experience (Years)',
  education: 'Education',
  educationPlaceholder: 'Highest degree & institution',
  skills: 'Key Skills (comma separated)',
  skillsPlaceholder: 'Skills relevant to this role',
  summary: 'Summary',
  summaryPlaceholder: 'Brief overview of your relevant background...',
  cvAttached: 'CV attached',
  autoPurgeNote: 'Your resume is automatically purged 24h after hiring concludes.',
  submitBtn: 'Submit Application',
  submittingBtn: 'Submitting...',
  responsibilities: 'Responsibilities',
  keySkills: 'Key Skills',
  qualifications: 'Qualifications',
  receivedTitle: 'Application Received',
  submittedFor: 'Submitted for',
  atWord: 'at',
} as const;

export const PublicJobApplyPage: React.FC<PublicJobApplyPageProps> = ({ jobId, onNavigate }) => {
  const [job, setJob] = useState<JobPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Extraction & upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedCv, setPastedCv] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [extractNotice, setExtractNotice] = useState('');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [yearsExperience, setYearsExperience] = useState(0);
  const [education, setEducation] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [summary, setSummary] = useState('');
  const [cvText, setCvText] = useState('');
  const [cvFileName, setCvFileName] = useState('');

  const turnstileSiteKey = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || '').trim();
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedRef, setSubmittedRef] = useState('');
  const [submittedStatusToken, setSubmittedStatusToken] = useState('');
  const [copiedStatusLink, setCopiedStatusLink] = useState(false);

  const resetTurnstileWidget = () => {
    if (!turnstileSiteKey) return;
    setTurnstileToken('');
    const wid = turnstileWidgetIdRef.current;
    if (wid) {
      (window.turnstile as { reset?: (id?: string) => void } | undefined)?.reset?.(wid);
    }
  };

  useEffect(() => {
    if (!turnstileSiteKey || loading || loadError || !job || submittedRef || !turnstileRef.current) return;
    let mounted = true;

    const renderWidget = () => {
      if (!mounted || !turnstileRef.current || !window.turnstile) return;
      if (turnstileWidgetIdRef.current && window.turnstile.remove) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'light',
        callback: (token: string) => {
          if (mounted) setTurnstileToken(token);
        },
        'expired-callback': () => {
          if (mounted) setTurnstileToken('');
        },
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src*="challenges.cloudflare.com/turnstile"]'
      );
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = renderWidget;
        document.head.appendChild(script);
      } else {
        existingScript.addEventListener('load', renderWidget);
      }
    }

    return () => {
      mounted = false;
      if (turnstileWidgetIdRef.current && window.turnstile?.remove) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [turnstileSiteKey, loading, loadError, job, submittedRef]);

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    const unsubscribe = onSnapshot(
      doc(db, 'jobs', jobId),
      (snap) => {
        if (!snap.exists()) {
          setJob(null);
          setLoadError('This job posting could not be found or has been archived.');
        } else {
          const data = { id: snap.id, ...(snap.data() as Omit<JobPost, 'id'>) };
          if (data.status !== 'published') {
            setJob((prev) => (prev && submittedRef ? prev : null));
            setLoadError(
              data.status === 'screening' || data.status === 'mock_interview' || data.status === 'final_interview'
                ? 'Applications are now closed — the hiring team has moved to screening and interviews.'
                : 'This position is no longer accepting new applications.'
            );
          } else {
            setLoadError('');
            setJob(data);
          }
        }
        setLoading(false);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : '';
        setJob(null);
        setLoadError(
          msg.toLowerCase().includes('permission')
            ? 'Applications are now closed — the hiring team has moved to screening or interviews.'
            : 'Unable to load job details right now.'
        );
        setLoading(false);
      }
    );
    return unsubscribe;
  }, [jobId, submittedRef]);

  const handleExtractCv = async (fileOverride?: File | null) => {
    const fileToUse = fileOverride !== undefined ? fileOverride : selectedFile;
    if (!fileToUse && pastedCv.trim().length < 30) {
      setExtractError('Upload a PDF, DOCX, or TXT file, or paste at least 30 characters of CV text.');
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setExtractError('Please complete the security verification check below, then click Auto-Fill or re-upload your CV.');
      return;
    }
    setExtractError('');
    setExtractNotice('');
    setExtracting(true);
    const tokenUsed = turnstileToken;
    try {
      const data = await apiExtractCv(fileToUse, pastedCv, job?.id || jobId, tokenUsed);
      setFullName(data.fullName || fullName);
      setEmail(data.email || email);
      setPhone(data.phone || phone);
      setYearsExperience(data.yearsExperience || 0);
      setEducation(data.education || '');
      setSkillsText((data.skills || []).join(', '));
      setSummary(data.summary || '');
      setCvText(data.cvText || compressCvTextClient(pastedCv));
      setCvFileName(data.cvFileName || fileToUse?.name || 'pasted-cv.txt');

      if (data.meta?.fallbackUsed) {
        if (data.meta.fallbackReason === 'pdf_requires_ocr' || data.meta.fallbackReason === 'pdf_requires_gemini') {
          setShowPasteBox(true);
          setExtractError('Scanned PDF could not be read automatically. Paste your CV text or verify fields below.');
        } else if (data.meta?.ocrUsed) {
          const ocrLabel = data.meta.ocrSource === 'openrouter_vision' ? 'OpenRouter Vision' : 'Tesseract';
          setExtractNotice(`OCR applied (${ocrLabel}) & fields auto-filled from document parser. Please review before submitting.`);
        } else {
          setExtractNotice('Fields auto-filled from document parser. Please review before submitting.');
        }
      } else if (data.meta?.ocrUsed) {
        const ocrLabel = data.meta.ocrSource === 'openrouter_vision' ? 'OpenRouter Vision' : 'Tesseract';
        setExtractNotice(`OCR applied (${ocrLabel}) — review extracted details below before submitting.`);
      } else if ((data.meta?.compressionSavedPct ?? 0) >= 15) {
        setExtractNotice(
          `CV parsed & compressed (~${data.meta.compressionSavedPct}% smaller) for fast review and minimal storage.`
        );
      }
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'CV extraction failed.');
    } finally {
      setExtracting(false);
      if (tokenUsed) {
        resetTurnstileWidget();
      }
    }
  };

  const processSelectedFile = (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setExtractError('Resume file must be under 5 MB.');
      return;
    }
    setSelectedFile(file);
    void handleExtractCv(file);
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setCvFileName('');
    setExtractError('');
    setExtractNotice('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    processSelectedFile(e.target.files?.[0] || null);
  };

  const handleDragOver = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] || null;
    processSelectedFile(file);
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!job || submitting || submittedRef) return;
    setSubmitError('');

    const cleanName = fullName.trim().slice(0, 120);
    const cleanEmail = email.trim().slice(0, 140);
    const normalizedEmail = cleanEmail.toLowerCase();
    if (cleanName.length < 2) {
      setSubmitError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$/.test(cleanEmail)) {
      setSubmitError('Please enter a valid email address (e.g. name@example.com).');
      return;
    }

    const effectiveCvText = compressCvTextClient(cvText || pastedCv || summary, MAX_COMPRESSED_CV_CHARS);
    if (effectiveCvText.length < 20) {
      setSubmitError('Upload a CV file or add at least 20 characters in your summary or pasted CV.');
      return;
    }

    const appliedStorageKey = `hireme_applied_${job.id}`;
    try {
      const priorList = JSON.parse(localStorage.getItem(appliedStorageKey) || '[]') as string[];
      if (Array.isArray(priorList) && priorList.includes(normalizedEmail)) {
        setSubmitError('An application with this email has already been submitted for this role.');
        return;
      }
    } catch {
      // Ignore storage read errors
    }

    if (turnstileSiteKey && !turnstileToken) {
      setSubmitError('Please complete the security verification check before submitting.');
      return;
    }

    const skills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const appId = generateSafeId('app');
    const path = `jobs/${job.id}/applications/${appId}`;
    setSubmitting(true);
    let preparedLock: { lockKey: string; statusToken: string } | null = null;
    const tokenUsed = turnstileToken;
    try {
      const prep = await apiPrepareApplication({
        jobId: job.id,
        email: cleanEmail,
        applicationId: appId,
        turnstileToken: tokenUsed,
      });
      preparedLock = { lockKey: prep.lockKey, statusToken: prep.statusToken };

      await setDoc(doc(db, 'jobs', job.id, 'applications', appId), {
        jobId: job.id,
        companyId: job.companyId,
        fullName: cleanName,
        email: cleanEmail,
        phone: phone.trim().slice(0, 40),
        yearsExperience: Math.max(0, Math.min(50, Number(yearsExperience) || 0)),
        education: education.trim().slice(0, 240),
        skills,
        summary: summary.trim().slice(0, 1000),
        cvText: effectiveCvText,
        cvFileName: (cvFileName || selectedFile?.name || 'cv-submission.txt').slice(0, 140),
        status: 'submitted',
        aiScore: 0,
        skillMatchScore: 0,
        responsibilityMatchScore: 0,
        aiRank: 0,
        matchedSkills: [],
        missingSkills: [],
        aiReasoning: '',
        interviewId: '',
        mockScore: 0,
        integrityScore: 0,
        reviewerNote: '',
        manualOverride: 'none',
        statusToken: prep.statusToken,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!prep.serverPersistedStatus) {
        try {
          await setDoc(doc(db, 'application_statuses', prep.statusToken), {
            jobId: job.id,
            companyId: job.companyId,
            jobTitle: job.title.slice(0, 140),
            companyName: job.companyName.slice(0, 120),
            stageLabel: 'Received',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal if status doc write is blocked
        }
      }

      try {
        const priorList = JSON.parse(localStorage.getItem(appliedStorageKey) || '[]') as string[];
        const nextList = Array.isArray(priorList) ? Array.from(new Set([...priorList, normalizedEmail])) : [normalizedEmail];
        localStorage.setItem(appliedStorageKey, JSON.stringify(nextList));
      } catch {
        // Ignore storage write errors
      }
      setSubmittedStatusToken(prep.statusToken);
      setSubmittedRef(appId);
    } catch (err) {
      if (preparedLock) {
        void apiRollbackPrepareApplication({
          jobId: job.id,
          lockKey: preparedLock.lockKey,
          statusToken: preparedLock.statusToken,
        });
      }
      if (tokenUsed) {
        resetTurnstileWidget();
      }
      if (err instanceof ApiError && err.status === 409) {
        setSubmitError(err.message || 'An application with this email has already been submitted for this role.');
      } else if (err instanceof ApiError) {
        setSubmitError(err.message || 'Unable to verify application. Please try again.');
      } else {
        const code = (err as { code?: string })?.code || '';
        const rawMsg = err instanceof Error ? err.message : '';
        if (code === 'permission-denied' || rawMsg.toLowerCase().includes('permission')) {
          setSubmitError(
            'CV intake has closed for this position (moved to screening/interviews), so new applications cannot be submitted.'
          );
        } else {
          try {
            handleFirestoreError(err, OperationType.CREATE, path);
          } catch {
            setSubmitError('Unable to submit application. Please check your details and try again.');
          }
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900">
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-zinc-950/[0.08]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950 text-[11px] font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </a>
          <div className="hidden sm:flex items-center gap-2 text-xs text-zinc-500 truncate">
            <span className="truncate">{job?.companyName || applyCopy.portalLabel}</span>
            {job?.title && (
              <>
                <span aria-hidden="true">/</span>
                <span className="text-zinc-950 font-medium truncate">{job.title}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{applyCopy.home}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 lg:py-12">
        {loading ? (
          <div className="saas-surface rounded-2xl p-12 text-center">
            <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-2.5" />
            <p className="text-xs text-zinc-500">{applyCopy.loadingRole}</p>
          </div>
        ) : loadError || !job ? (
          <div className="saas-surface rounded-2xl p-10 text-center max-w-md mx-auto">
            <h1 className="font-display text-lg font-bold tracking-tight text-zinc-950">
              {applyCopy.unavailableTitle}
            </h1>
            <p className="mt-2.5 text-sm text-red-900 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 saas-btn-primary px-4 py-2 text-xs whitespace-nowrap"
            >
              {applyCopy.returnHome}
            </button>
          </div>
        ) : submittedRef ? (
          <div className="saas-surface rounded-2xl p-8 sm:p-10 max-w-lg mx-auto">
            <div className="text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
                {applyCopy.receivedTitle}
              </h1>
              <p className="mt-2 text-sm text-zinc-600 leading-relaxed">
                {applyCopy.submittedFor}{' '}
                <span className="font-semibold text-zinc-950">{job.title}</span> {applyCopy.atWord}{' '}
                <span className="font-semibold text-zinc-950">{job.companyName}</span>.
              </p>
              <p className="mt-3 inline-block rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs text-emerald-900 font-mono tabular-nums font-medium">
                Confirmation · {submittedRef}
              </p>
            </div>
            {submittedStatusToken && (
              <div className="mt-6 pt-6 border-t border-zinc-950/[0.08] space-y-3.5">
                <div>
                  <p className="text-xs font-semibold text-zinc-950">Track Your Application Live</p>
                  <p className="mt-0.5 text-xs text-zinc-500 leading-relaxed">
                    Bookmark your private status page to see real-time screening updates without creating an account.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/status/${submittedStatusToken}`;
                      void navigator.clipboard.writeText(url);
                      setCopiedStatusLink(true);
                      window.setTimeout(() => setCopiedStatusLink(false), 2000);
                    }}
                    className="saas-btn-secondary px-3.5 py-2 text-xs"
                  >
                    {copiedStatusLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-zinc-950" />
                        <span>Copied Link</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Tracker Link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/status/${submittedStatusToken}`)}
                    className="saas-btn-primary px-4 py-2 text-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Live Tracker</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Left: Clean Role Brief */}
            <section className="lg:col-span-5 lg:sticky lg:top-20 space-y-5">
              <div>
                <p className="text-xs font-medium text-zinc-500">{job.companyName}</p>
                <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
                  {job.title}
                </h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-500">
                  <span>{job.department}</span>
                  <span aria-hidden="true">·</span>
                  <span>{job.location}</span>
                  <span aria-hidden="true">·</span>
                  <span>{job.employmentType}</span>
                  {job.experienceLevel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{job.experienceLevel}</span>
                    </>
                  )}
                  {job.salaryRange && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-zinc-800">{job.salaryRange}</span>
                    </>
                  )}
                </div>
              </div>

              <p className="text-sm text-zinc-600 leading-relaxed">{job.summary}</p>

              {job.responsibilities.length > 0 && (
                <div className="pt-4 border-t border-zinc-950/[0.08]">
                  <h2 className="font-display text-xs font-semibold text-zinc-500 mb-2.5">
                    {applyCopy.responsibilities}
                  </h2>
                  <ul className="space-y-1.5 text-[13px] text-zinc-700 list-disc pl-4 leading-relaxed">
                    {job.responsibilities.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {job.requiredSkills.length > 0 && (
                <div className="pt-4 border-t border-zinc-950/[0.08]">
                  <h2 className="font-display text-xs font-semibold text-zinc-500 mb-2">
                    {applyCopy.keySkills}
                  </h2>
                  <p className="text-[13px] text-zinc-800 leading-relaxed">
                    {job.requiredSkills.join(' · ')}
                  </p>
                </div>
              )}

              {job.qualifications.length > 0 && (
                <div className="pt-4 border-t border-zinc-950/[0.08]">
                  <h2 className="font-display text-xs font-semibold text-zinc-500 mb-2.5">
                    {applyCopy.qualifications}
                  </h2>
                  <ul className="space-y-1.5 text-[13px] text-zinc-700 list-disc pl-4 leading-relaxed">
                    {job.qualifications.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Right: Minimal SaaS CV Upload & Form */}
            <section className="lg:col-span-7 saas-surface rounded-2xl p-6 sm:p-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-bold tracking-tight text-zinc-950">
                    {applyCopy.applyHeading}
                  </h2>
                  <p className="mt-1 text-xs text-zinc-500">{applyCopy.applySub}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{showPasteBox ? applyCopy.hideText : applyCopy.pasteText}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showPasteBox ? 'rotate-180' : ''}`} />
                </button>
              </div>

              <div className="mt-5">
                <label
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`block border border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-zinc-950 bg-zinc-100'
                      : 'border-zinc-950/20 bg-zinc-50/70 hover:border-zinc-950 hover:bg-zinc-100/60'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white flex items-center justify-center mx-auto mb-3">
                    {extracting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                  </div>
                  <p className="text-sm font-semibold text-zinc-950 truncate px-2">
                    {extracting
                      ? applyCopy.parsing
                      : selectedFile
                        ? selectedFile.name
                        : applyCopy.dropHint}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    {applyCopy.dropSub}
                  </p>
                </label>

                {selectedFile && !extracting && (
                  <div className="mt-2 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleClearFile}
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-950 transition-colors whitespace-nowrap"
                    >
                      <X className="w-3 h-3" />
                      <span>{applyCopy.removeFile}</span>
                    </button>
                  </div>
                )}

                {showPasteBox && (
                  <div className="mt-3 flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={3}
                      value={pastedCv}
                      onChange={(e) => setPastedCv(e.target.value)}
                      placeholder={applyCopy.pastePlaceholder}
                      className="saas-input flex-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => void handleExtractCv(null)}
                      className="saas-btn-secondary px-4 py-2 text-xs whitespace-nowrap shrink-0 self-start"
                    >
                      {extracting ? applyCopy.parsing : applyCopy.autoFill}
                    </button>
                  </div>
                )}

                {extractNotice && (
                  <p
                    role="status"
                    className="mt-3 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 font-medium"
                  >
                    {extractNotice}
                  </p>
                )}
                {extractError && (
                  <p
                    role="alert"
                    className="mt-3 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg px-3 py-2 font-medium"
                  >
                    {extractError}
                  </p>
                )}
              </div>

              <form onSubmit={handleSubmitApplication} className="mt-6 pt-6 border-t border-zinc-950/[0.08] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                      {applyCopy.fullName}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={applyCopy.fullNamePlaceholder}
                      className="saas-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                      {applyCopy.email}
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={140}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@email.com"
                      className="saas-input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                      {applyCopy.phone}
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={applyCopy.phonePlaceholder}
                      className="saas-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                      {applyCopy.experience}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={yearsExperience}
                      onChange={(e) => setYearsExperience(Number(e.target.value) || 0)}
                      className="saas-input font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                    {applyCopy.education}
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={education}
                    onChange={(e) => setEducation(e.target.value)}
                    placeholder={applyCopy.educationPlaceholder}
                    className="saas-input"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                    {applyCopy.skills}
                  </label>
                  <input
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder={applyCopy.skillsPlaceholder}
                    className="saas-input"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                    {applyCopy.summary}
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder={applyCopy.summaryPlaceholder}
                    className="saas-input"
                  />
                </div>

                {cvText && (
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="font-mono tabular-nums">
                      {applyCopy.cvAttached} ({cvText.length.toLocaleString()} chars)
                    </span>
                  </div>
                )}

                {submitError && (
                  <p
                    role="alert"
                    className="text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg px-3 py-2 font-medium"
                  >
                    {submitError}
                  </p>
                )}

                {turnstileSiteKey && (
                  <div className="pt-1">
                    <div ref={turnstileRef} />
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
                  <span className="text-xs text-zinc-400">
                    {applyCopy.autoPurgeNote}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || extracting || (Boolean(turnstileSiteKey) && !turnstileToken)}
                    className="saas-btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0"
                  >
                    {submitting ? applyCopy.submittingBtn : applyCopy.submitBtn}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
