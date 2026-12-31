import React, { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { Upload, CheckCircle2, FileText, ArrowLeft, Loader2, ChevronDown, X, Copy, Check, ExternalLink } from 'lucide-react';
import { db, generateSafeId, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiExtractCv, apiPrepareApplication, apiRollbackPrepareApplication, ApiError } from '../lib/api';
import { isJobDeadlineExpired } from '../lib/workflow';
import { JobPostingPreview } from './JobPostingPreview';
import type { CandidateStructuredProfile, CustomApplicationField, CustomFieldResponse, JobPost, PublicCompanyProfile } from '../types';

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

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const applyCopy = {
  home: 'Home',
  portalLabel: 'Application Portal',
  loadingRole: 'Loading role...',
  unavailableTitle: 'Position Unavailable',
  returnHome: 'Return Home',
  applyJump: 'Apply for this role',
  applyHeading: 'Submit Your Application',
  applySub: 'Upload your resume to auto-fill details — no account required.',
  pasteText: 'Paste CV text',
  hideText: 'Hide text input',
  dropHint: 'Drop your CV here or click to browse',
  dropSub: 'PDF, DOCX, or TXT · Max 5 MB',
  parsing: 'Parsing & scanning resume...',
  replaceFile: 'Replace',
  removeFile: 'Remove',
  autoFill: 'Auto-Fill from Text',
  pastePlaceholder: 'Paste your full CV or resume text here...',
  fullName: 'Full Name',
  fullNamePlaceholder: 'Your full name',
  email: 'Email Address',
  phone: 'Phone Number',
  phonePlaceholder: 'Phone number',
  experience: 'Years of Experience',
  education: 'Education',
  educationPlaceholder: 'Highest degree & institution',
  skills: 'Key Skills',
  skillsHint: 'Comma separated',
  skillsPlaceholder: 'Skills relevant to this role',
  summary: 'Professional Summary',
  summaryPlaceholder: 'Brief overview of your relevant background and strengths...',
  cvAttached: 'CV attached',
  autoPurgeNote: 'Your resume is automatically deleted 24 hours after hiring concludes.',
  submitBtn: 'Submit Application',
  submittingBtn: 'Submitting...',
  aboutRole: 'About the Role',
  responsibilities: 'Key Responsibilities',
  keySkills: 'Required Skills',
  qualifications: 'Qualifications',
  receivedTitle: 'Application Received',
  submittedFor: 'Submitted for',
  atWord: 'at',
  optional: 'Optional',
} as const;

export const PublicJobApplyPage: React.FC<PublicJobApplyPageProps> = ({ jobId, onNavigate }) => {
  const [job, setJob] = useState<JobPost | null>(null);
  const [publicCompany, setPublicCompany] = useState<PublicCompanyProfile | null>(null);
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
  const [showStructuredDetails, setShowStructuredDetails] = useState(false);
  const [githubUrl, setGithubUrl] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [otherLinksText, setOtherLinksText] = useState('');
  const [workExpText, setWorkExpText] = useState('');
  const [projectsText, setProjectsText] = useState('');
  const [certificationsText, setCertificationsText] = useState('');
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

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
    const cid = job?.companyId;
    if (!cid || !/^[a-zA-Z0-9_-]{1,128}$/.test(cid)) {
      setPublicCompany(null);
      return;
    }
    const unsubPub = onSnapshot(
      doc(db, 'public_companies', cid),
      (snap) => {
        setPublicCompany(snap.exists() ? (snap.data() as PublicCompanyProfile) : null);
      },
      () => setPublicCompany(null)
    );
    return () => unsubPub();
  }, [job?.companyId]);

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
          const pubState = data.postingDetails?.publishingState;
          const deadline = data.postingDetails?.applicationDeadline;
          const deadlineExpired = isJobDeadlineExpired(deadline);
          if (data.status !== 'published' || (pubState && pubState !== 'active') || deadlineExpired) {
            setJob((prev) => (prev && submittedRef ? prev : null));
            setLoadError(
              pubState === 'archived'
                ? 'This job posting has been archived and is no longer accepting applications.'
                : pubState === 'paused'
                  ? 'Applications are temporarily paused for this role. Please check back later.'
                  : deadlineExpired
                    ? `The application deadline (${deadline}) has passed. This role is no longer accepting new applications.`
                    : data.status === 'screening' || data.status === 'mock_interview' || data.status === 'final_interview'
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
      const sp = data.structuredProfile;
      if (sp) {
        if (sp.githubUrl) setGithubUrl(sp.githubUrl);
        if (sp.portfolioUrl) setPortfolioUrl(sp.portfolioUrl);
        if (sp.otherLinks?.length) setOtherLinksText(sp.otherLinks.join('\n'));
        if (sp.workExperience?.length) setWorkExpText(sp.workExperience.join('\n'));
        if (sp.projects?.length) setProjectsText(sp.projects.join('\n'));
        if (sp.certifications?.length) setCertificationsText(sp.certifications.join('\n'));
        if (
          sp.githubUrl ||
          sp.portfolioUrl ||
          sp.workExperience?.length ||
          sp.projects?.length ||
          sp.certifications?.length
        ) {
          setShowStructuredDetails(true);
        }
      }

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
          `Details auto-filled and separated into structured fields (~${data.meta.compressionSavedPct}% smaller). Please review before submitting.`
        );
      } else {
        setExtractNotice('Details auto-filled from your CV. Please verify each section before submitting.');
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
    if (isJobDeadlineExpired(job.postingDetails?.applicationDeadline)) {
      setSubmitError(
        `The application deadline (${job.postingDetails?.applicationDeadline}) has passed. New applications are closed.`
      );
      return;
    }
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

    const customFields: CustomApplicationField[] = (job.postingDetails?.applicationFields || []).slice(0, 15);
    for (const field of customFields) {
      const rawVal = (customValues[field.id] || '').trim();
      if (field.required && !rawVal) {
        setSubmitError(`Please complete required field: ${field.label}.`);
        return;
      }
      if (rawVal && field.type === 'url' && !/^https?:\/\//i.test(rawVal)) {
        setSubmitError(`Please enter a valid http(s) URL for: ${field.label}.`);
        return;
      }
    }

    const customResponses: CustomFieldResponse[] = customFields
      .map((field) => ({
        fieldId: field.id,
        label: field.label.slice(0, 100),
        type: field.type,
        value: (customValues[field.id] || '').trim().slice(0, 600),
      }))
      .filter((r) => r.value.length > 0);

    const safeLines = (raw: string, limit: number, maxLen = 200) =>
      raw
        .split('\n')
        .map((s) => s.trim().slice(0, maxLen))
        .filter(Boolean)
        .slice(0, limit);
    const safeUrl = (raw: string) => {
      const trimmed = raw.trim().slice(0, 200);
      return /^https?:\/\//i.test(trimmed) ? trimmed : '';
    };

    const candidateProfile: CandidateStructuredProfile = {
      ...(safeLines(workExpText, 8).length > 0 ? { workExperience: safeLines(workExpText, 8) } : {}),
      ...(safeLines(projectsText, 6).length > 0 ? { projects: safeLines(projectsText, 6) } : {}),
      ...(safeLines(certificationsText, 6, 160).length > 0
        ? { certifications: safeLines(certificationsText, 6, 160) }
        : {}),
      ...(safeUrl(githubUrl) ? { githubUrl: safeUrl(githubUrl) } : {}),
      ...(safeUrl(portfolioUrl) ? { portfolioUrl: safeUrl(portfolioUrl) } : {}),
      ...(safeLines(otherLinksText, 6).filter((u) => /^https?:\/\//i.test(u)).length > 0
        ? { otherLinks: safeLines(otherLinksText, 6).filter((u) => /^https?:\/\//i.test(u)) }
        : {}),
    };
    const hasProfileData = Object.keys(candidateProfile).length > 0;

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
        ...(hasProfileData ? { candidateProfile } : {}),
        ...(customResponses.length > 0 ? { customResponses } : {}),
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

  const scrollToForm = () => {
    const el = document.getElementById('application-form');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 overflow-x-clip">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-zinc-950/[0.08]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2.5 font-display text-[15px] font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-zinc-950 text-xs font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </a>

          <div className="hidden md:flex items-center justify-center gap-2 text-xs text-zinc-500 min-w-0 max-w-md">
            <span className="truncate">{job?.companyName || applyCopy.portalLabel}</span>
            {job?.title && (
              <>
                <span aria-hidden="true" className="text-zinc-300 shrink-0">/</span>
                <span className="text-zinc-900 font-medium truncate">{job.title}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-medium text-zinc-600 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0 min-h-[44px] px-1 -mr-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{applyCopy.home}</span>
          </button>
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-14 sm:pt-10 sm:pb-20 lg:pt-14 lg:pb-24">
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] gap-10 lg:gap-14 xl:gap-16 items-start">
            <div className="space-y-6 py-1" aria-busy="true" aria-label={applyCopy.loadingRole}>
              <div className="space-y-3">
                <div className="h-3.5 w-28 rounded bg-zinc-200/80 animate-pulse" />
                <div className="h-9 w-4/5 rounded-md bg-zinc-200/80 animate-pulse" />
                <div className="h-4 w-3/5 rounded bg-zinc-200/70 animate-pulse" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-5 py-5 border-y border-zinc-950/[0.08]">
                <div className="h-9 rounded bg-zinc-200/60 animate-pulse" />
                <div className="h-9 rounded bg-zinc-200/60 animate-pulse" />
                <div className="h-9 rounded bg-zinc-200/60 animate-pulse" />
              </div>
              <div className="space-y-2.5">
                <div className="h-4 w-full rounded bg-zinc-200/60 animate-pulse" />
                <div className="h-4 w-11/12 rounded bg-zinc-200/60 animate-pulse" />
                <div className="h-4 w-4/5 rounded bg-zinc-200/60 animate-pulse" />
              </div>
            </div>
            <div className="saas-surface rounded-2xl p-6 sm:p-8 lg:p-9 space-y-5">
              <div className="h-6 w-48 rounded bg-zinc-200/80 animate-pulse" />
              <div className="h-32 w-full rounded-xl bg-zinc-100 animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="h-11 rounded-lg bg-zinc-100 animate-pulse" />
                <div className="h-11 rounded-lg bg-zinc-100 animate-pulse" />
              </div>
              <div className="h-11 rounded-lg bg-zinc-100 animate-pulse" />
              <div className="h-24 rounded-lg bg-zinc-100 animate-pulse" />
            </div>
          </div>
        ) : loadError || !job ? (
          <div className="saas-surface rounded-2xl p-6 sm:p-10 text-center max-w-md mx-auto my-8 sm:my-14">
            <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
              {applyCopy.unavailableTitle}
            </h1>
            <p className="mt-3 text-sm text-red-900 bg-red-50 border border-red-200 rounded-lg px-4 py-3 leading-relaxed">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 saas-btn-primary w-full sm:w-auto min-h-[44px] px-6 py-2.5 text-sm whitespace-nowrap"
            >
              {applyCopy.returnHome}
            </button>
          </div>
        ) : submittedRef ? (
          <div className="saas-surface rounded-2xl p-6 sm:p-10 max-w-xl mx-auto my-6 sm:my-12">
            <div className="text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto mb-5">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950">
                {applyCopy.receivedTitle}
              </h1>
              <p className="mt-2.5 text-[15px] text-zinc-600 leading-relaxed max-w-md mx-auto">
                {applyCopy.submittedFor}{' '}
                <span className="font-semibold text-zinc-950">{job.title}</span> {applyCopy.atWord}{' '}
                <span className="font-semibold text-zinc-950">{job.companyName}</span>.
              </p>
              <div className="mt-5 inline-flex items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900 font-mono tabular-nums font-medium break-all">
                Confirmation · {submittedRef}
              </div>
            </div>
            {submittedStatusToken && (
              <div className="mt-8 pt-6 border-t border-zinc-950/[0.08] space-y-4">
                <div>
                  <p className="text-sm font-semibold text-zinc-950">Track Your Application Live</p>
                  <p className="mt-1 text-xs sm:text-[13px] text-zinc-500 leading-relaxed">
                    Bookmark your private status page to see real-time screening updates without creating an account.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/status/${submittedStatusToken}`;
                      void navigator.clipboard.writeText(url);
                      setCopiedStatusLink(true);
                      window.setTimeout(() => setCopiedStatusLink(false), 2000);
                    }}
                    className="saas-btn-secondary w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-xs sm:text-sm whitespace-nowrap"
                  >
                    {copiedStatusLink ? (
                      <>
                        <Check className="w-4 h-4 text-zinc-950" />
                        <span>Copied Link</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Copy Tracker Link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/status/${submittedStatusToken}`)}
                    className="saas-btn-primary w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-xs sm:text-sm whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open Live Tracker</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] gap-10 lg:gap-14 xl:gap-16 items-start">
            {/* Left: Professional Career-Page Job Posting */}
            <JobPostingPreview
              job={job}
              mode="public"
              onApplyClick={scrollToForm}
              applyButtonLabel={applyCopy.applyJump}
              companyVerified={publicCompany?.verificationBadgeStatus === 'verified'}
              companyProfileUrl={job.companyId ? `/company/${encodeURIComponent(job.companyId)}` : undefined}
              companyLogoUrl={publicCompany?.logoUrl}
              companyBrandColor={publicCompany?.brandColor}
            />

            {/* Right: Sticky CV Upload & Application Form */}
            <section
              id="application-form"
              className="min-w-0 scroll-mt-20 lg:sticky lg:top-24 saas-surface rounded-2xl p-5 sm:p-8 lg:p-9"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 sm:gap-4">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold tracking-tight text-zinc-950">
                    {applyCopy.applyHeading}
                  </h2>
                  <p className="mt-1 text-xs sm:text-[13px] text-zinc-500 leading-relaxed">
                    {applyCopy.applySub}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 self-start min-h-[36px] sm:min-h-[32px] text-xs font-medium text-zinc-700 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0 underline underline-offset-4 decoration-zinc-300 hover:decoration-zinc-950"
                >
                  <span>{showPasteBox ? applyCopy.hideText : applyCopy.pasteText}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showPasteBox ? 'rotate-180' : ''}`} />
                </button>
              </div>

              <div className="mt-6">
                <label
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`block border border-dashed rounded-xl px-5 py-7 sm:px-6 sm:py-8 text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-zinc-950 bg-zinc-100'
                      : selectedFile && !extracting
                        ? 'border-zinc-950/25 bg-zinc-50'
                        : 'border-zinc-950/20 bg-zinc-50/70 hover:border-zinc-950/60 hover:bg-zinc-100/60'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <div className="w-11 h-11 rounded-xl bg-zinc-950 text-white flex items-center justify-center mx-auto mb-3.5">
                    {extracting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : selectedFile ? (
                      <FileText className="w-4 h-4" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                  </div>
                  <p className="text-sm font-semibold text-zinc-950 break-words px-1">
                    {extracting
                      ? applyCopy.parsing
                      : selectedFile
                        ? selectedFile.name
                        : applyCopy.dropHint}
                  </p>
                  <p className="mt-1.5 text-xs text-zinc-500">
                    {selectedFile && !extracting
                      ? `${formatFileSize(selectedFile.size)} · Click to replace file`
                      : applyCopy.dropSub}
                  </p>
                </label>

                {selectedFile && !extracting && (
                  <div className="mt-2.5 flex items-center justify-end gap-4">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-zinc-600 hover:text-zinc-950 transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{applyCopy.replaceFile}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearFile}
                      className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-zinc-500 hover:text-zinc-950 transition-colors whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{applyCopy.removeFile}</span>
                    </button>
                  </div>
                )}

                {showPasteBox && (
                  <div className="mt-4 space-y-2.5">
                    <textarea
                      rows={4}
                      value={pastedCv}
                      onChange={(e) => setPastedCv(e.target.value)}
                      placeholder={applyCopy.pastePlaceholder}
                      className="saas-input min-h-[104px] px-3.5 py-2.5 text-[16px] sm:text-sm leading-relaxed"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={extracting}
                        onClick={() => void handleExtractCv(null)}
                        className="saas-btn-secondary w-full sm:w-auto min-h-[42px] px-4 py-2 text-xs sm:text-[13px] whitespace-nowrap"
                      >
                        {extracting ? applyCopy.parsing : applyCopy.autoFill}
                      </button>
                    </div>
                  </div>
                )}

                {extractNotice && (
                  <p
                    role="status"
                    className="mt-3.5 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 font-medium leading-relaxed"
                  >
                    {extractNotice}
                  </p>
                )}
                {extractError && (
                  <p
                    role="alert"
                    className="mt-3.5 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 font-medium leading-relaxed"
                  >
                    {extractError}
                  </p>
                )}
              </div>

              <form onSubmit={handleSubmitApplication} className="mt-7 pt-7 border-t border-zinc-950/[0.08] space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                  <div>
                    <label htmlFor="apply-full-name" className="block text-xs font-medium text-zinc-700 mb-2">
                      {applyCopy.fullName} <span className="text-zinc-400">*</span>
                    </label>
                    <input
                      id="apply-full-name"
                      type="text"
                      required
                      autoComplete="name"
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={applyCopy.fullNamePlaceholder}
                      className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="apply-email" className="block text-xs font-medium text-zinc-700 mb-2">
                      {applyCopy.email} <span className="text-zinc-400">*</span>
                    </label>
                    <input
                      id="apply-email"
                      type="email"
                      required
                      autoComplete="email"
                      maxLength={140}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@email.com"
                      className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                  <div>
                    <label htmlFor="apply-phone" className="block text-xs font-medium text-zinc-700 mb-2">
                      {applyCopy.phone}
                    </label>
                    <input
                      id="apply-phone"
                      type="tel"
                      autoComplete="tel"
                      maxLength={40}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={applyCopy.phonePlaceholder}
                      className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="apply-experience" className="block text-xs font-medium text-zinc-700 mb-2">
                      {applyCopy.experience}
                    </label>
                    <input
                      id="apply-experience"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={50}
                      value={yearsExperience}
                      onChange={(e) => setYearsExperience(Number(e.target.value) || 0)}
                      className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="apply-education" className="block text-xs font-medium text-zinc-700 mb-2">
                    {applyCopy.education}
                  </label>
                  <input
                    id="apply-education"
                    type="text"
                    maxLength={240}
                    value={education}
                    onChange={(e) => setEducation(e.target.value)}
                    placeholder={applyCopy.educationPlaceholder}
                    className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm"
                  />
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <label htmlFor="apply-skills" className="block text-xs font-medium text-zinc-700">
                      {applyCopy.skills}
                    </label>
                    <span className="text-[11px] text-zinc-400">{applyCopy.skillsHint}</span>
                  </div>
                  <input
                    id="apply-skills"
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder={applyCopy.skillsPlaceholder}
                    className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm"
                  />
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <label htmlFor="apply-summary" className="block text-xs font-medium text-zinc-700">
                      {applyCopy.summary}
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                      {summary.length}/1000
                    </span>
                  </div>
                  <textarea
                    id="apply-summary"
                    rows={4}
                    maxLength={1000}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder={applyCopy.summaryPlaceholder}
                    className="saas-input min-h-[108px] px-3.5 py-2.5 text-[16px] sm:text-sm leading-relaxed resize-y"
                  />
                </div>

                {/* Structured Editable CV Details (Projects, Experience, Certifications, Links) */}
                <div className="pt-3 border-t border-zinc-950/[0.08] space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowStructuredDetails((v) => !v)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <div>
                      <p className="text-xs font-semibold text-zinc-900">
                        Links, Experience &amp; Projects ({applyCopy.optional})
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Separate from your summary — review or add GitHub, portfolio, certifications, and roles.
                      </p>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                        showStructuredDetails ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {showStructuredDetails && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                            GitHub URL
                          </label>
                          <input
                            type="url"
                            value={githubUrl}
                            onChange={(e) => setGithubUrl(e.target.value)}
                            placeholder="https://github.com/username"
                            className="saas-input text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                            Portfolio URL
                          </label>
                          <input
                            type="url"
                            value={portfolioUrl}
                            onChange={(e) => setPortfolioUrl(e.target.value)}
                            placeholder="https://yourportfolio.com"
                            className="saas-input text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                          Other Links (one URL per line)
                        </label>
                        <textarea
                          rows={2}
                          value={otherLinksText}
                          onChange={(e) => setOtherLinksText(e.target.value)}
                          placeholder="https://linkedin.com/in/..."
                          className="saas-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                          Work Experience Highlights (one per line)
                        </label>
                        <textarea
                          rows={3}
                          value={workExpText}
                          onChange={(e) => setWorkExpText(e.target.value)}
                          placeholder="Role — Company (Years)"
                          className="saas-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                          Projects (one per line)
                        </label>
                        <textarea
                          rows={2}
                          value={projectsText}
                          onChange={(e) => setProjectsText(e.target.value)}
                          placeholder="Project Name — short outcome"
                          className="saas-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                          Certifications (one per line)
                        </label>
                        <textarea
                          rows={2}
                          value={certificationsText}
                          onChange={(e) => setCertificationsText(e.target.value)}
                          placeholder="Certificate Name — Issuer"
                          className="saas-input text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Job-Specific Custom Application Form Fields */}
                {(job.postingDetails?.applicationFields || []).length > 0 && (
                  <div className="pt-4 border-t border-zinc-950/[0.08] space-y-4">
                    <div>
                      <p className="text-xs font-semibold text-zinc-950">Additional Questions</p>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Requested by {job.companyName} for this position.
                      </p>
                    </div>
                    {(job.postingDetails?.applicationFields || []).slice(0, 15).map((field) => {
                      const val = customValues[field.id] || '';
                      const setVal = (nextVal: string) =>
                        setCustomValues((prev) => ({ ...prev, [field.id]: nextVal }));
                      return (
                        <div key={field.id} className="space-y-1">
                          <label className="block text-xs font-medium text-zinc-700">
                            {field.label}
                            {field.required && <span className="text-zinc-400 ml-0.5">*</span>}
                          </label>
                          {field.description && (
                            <p className="text-[11px] text-zinc-500">{field.description}</p>
                          )}
                          {field.type === 'long_text' ? (
                            <textarea
                              rows={3}
                              required={field.required}
                              maxLength={600}
                              value={val}
                              onChange={(e) => setVal(e.target.value)}
                              placeholder={field.placeholder || ''}
                              className="saas-input text-sm leading-relaxed"
                            />
                          ) : field.type === 'dropdown' ? (
                            <select
                              required={field.required}
                              value={val}
                              onChange={(e) => setVal(e.target.value)}
                              className="saas-input text-sm min-h-[44px]"
                            >
                              <option value="">Select an option...</option>
                              {(field.options || []).map((opt, idx) => (
                                <option key={idx} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : field.type === 'multiple_choice' ? (
                            <div className="flex flex-wrap gap-3 pt-1">
                              {(field.options || []).map((opt, idx) => (
                                <label
                                  key={idx}
                                  className="inline-flex items-center gap-2 text-xs text-zinc-800 cursor-pointer"
                                >
                                  <input
                                    type="radio"
                                    name={`custom_${field.id}`}
                                    checked={val === opt}
                                    onChange={() => setVal(opt)}
                                    className="text-zinc-950 focus:ring-zinc-900"
                                  />
                                  <span>{opt}</span>
                                </label>
                              ))}
                            </div>
                          ) : field.type === 'yes_no' ? (
                            <div className="flex items-center gap-5 pt-1">
                              {['Yes', 'No'].map((choice) => (
                                <label
                                  key={choice}
                                  className="inline-flex items-center gap-2 text-xs text-zinc-800 cursor-pointer"
                                >
                                  <input
                                    type="radio"
                                    name={`custom_${field.id}`}
                                    checked={val === choice}
                                    onChange={() => setVal(choice)}
                                    className="text-zinc-950 focus:ring-zinc-900"
                                  />
                                  <span>{choice}</span>
                                </label>
                              ))}
                            </div>
                          ) : field.type === 'file' ? (
                            <div className="space-y-1">
                              <input
                                type="file"
                                accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) {
                                    setVal(`${f.name} (${formatFileSize(f.size)})`);
                                  }
                                }}
                                className="block w-full text-xs text-zinc-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-zinc-300 file:text-xs file:font-medium file:bg-white file:text-zinc-800 hover:file:bg-zinc-50"
                              />
                              {val && (
                                <p className="text-[11px] text-zinc-500">Selected: {val}</p>
                              )}
                            </div>
                          ) : (
                            <input
                              type={field.type === 'url' ? 'url' : field.type}
                              required={field.required}
                              maxLength={240}
                              value={val}
                              onChange={(e) => setVal(e.target.value)}
                              placeholder={field.placeholder || ''}
                              className="saas-input min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {cvText && (
                  <div className="flex items-center gap-2 text-xs text-zinc-600 pt-0.5">
                    <FileText className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="font-mono tabular-nums">
                      {applyCopy.cvAttached} ({cvText.length.toLocaleString()} chars)
                    </span>
                  </div>
                )}

                {submitError && (
                  <p
                    role="alert"
                    className="text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 font-medium leading-relaxed"
                  >
                    {submitError}
                  </p>
                )}

                {turnstileSiteKey && (
                  <div className="pt-1 overflow-x-auto">
                    <div ref={turnstileRef} />
                  </div>
                )}

                <div className="pt-5 border-t border-zinc-950/[0.08] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-4">
                  <p className="text-xs text-zinc-500 leading-relaxed max-w-[260px] sm:max-w-xs">
                    {applyCopy.autoPurgeNote}
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || extracting || (Boolean(turnstileSiteKey) && !turnstileToken)}
                    className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-lg text-white text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor:
                        job.postingDetails?.pageConfig?.brandColor &&
                        /^#[0-9a-fA-F]{6}$/.test(job.postingDetails.pageConfig.brandColor)
                          ? job.postingDetails.pageConfig.brandColor
                          : '#09090b',
                    }}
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
