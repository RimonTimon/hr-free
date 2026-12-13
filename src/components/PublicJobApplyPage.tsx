import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Upload, CheckCircle2, FileText, ArrowLeft, Loader2 } from 'lucide-react';
import { db, generateSafeId, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiExtractCv } from '../lib/api';
import type { JobPost } from '../types';

interface PublicJobApplyPageProps {
  jobId: string;
  onNavigate: (path: string) => void;
}

export const PublicJobApplyPage: React.FC<PublicJobApplyPageProps> = ({ jobId, onNavigate }) => {
  const [job, setJob] = useState<JobPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Extraction & form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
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

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedRef, setSubmittedRef] = useState('');

  useEffect(() => {
    let active = true;
    async function loadJob() {
      setLoading(true);
      setLoadError('');
      try {
        const snap = await getDoc(doc(db, 'jobs', jobId));
        if (!active) return;
        if (!snap.exists()) {
          setLoadError('This job posting could not be found or has been archived.');
        } else {
          const data = { id: snap.id, ...(snap.data() as Omit<JobPost, 'id'>) };
          if (data.status !== 'published') {
            setLoadError('This position is no longer accepting new CV submissions.');
          } else {
            setJob(data);
          }
        }
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error && err.message.includes('permission')
            ? 'This job posting is currently closed or private.'
            : 'Unable to load job details right now.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadJob();
    return () => {
      active = false;
    };
  }, [jobId]);

  const handleExtractCv = async (fileOverride?: File | null) => {
    const fileToUse = fileOverride !== undefined ? fileOverride : selectedFile;
    if (!fileToUse && pastedCv.trim().length < 30) {
      setExtractError('Upload a PDF, DOCX, or TXT resume, or paste at least 30 characters of CV text.');
      return;
    }
    setExtractError('');
    setExtractNotice('');
    setExtracting(true);
    try {
      const data = await apiExtractCv(fileToUse, pastedCv);
      setFullName(data.fullName || fullName);
      setEmail(data.email || email);
      setPhone(data.phone || phone);
      setYearsExperience(data.yearsExperience || 0);
      setEducation(data.education || '');
      setSkillsText((data.skills || []).join(', '));
      setSummary(data.summary || '');
      setCvText(data.cvText || pastedCv);
      setCvFileName(data.cvFileName || fileToUse?.name || 'pasted-cv.txt');

      if (data.meta?.fallbackUsed) {
        if (data.meta.fallbackReason === 'pdf_requires_gemini') {
          setExtractNotice(
            'PDF text could not be read automatically right now. Please paste your CV summary or key skills below before submitting.'
          );
        } else {
          setExtractNotice(
            'Fields were pre-filled using our local document parser. Please verify your details before submitting.'
          );
        }
      }
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'CV extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setExtractError('Resume file must be under 5 MB.');
      return;
    }
    setSelectedFile(file);
    void handleExtractCv(file);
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
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      setSubmitError('Please enter a valid email address.');
      return;
    }

    const effectiveCvText = (cvText || pastedCv || summary).trim().slice(0, 12000);
    if (effectiveCvText.length < 20) {
      setSubmitError('Please upload a CV, paste your resume text, or write a brief summary (at least 20 characters).');
      return;
    }

    const appliedStorageKey = `hireme_applied_${job.id}`;
    try {
      const priorList = JSON.parse(localStorage.getItem(appliedStorageKey) || '[]') as string[];
      if (Array.isArray(priorList) && priorList.includes(normalizedEmail)) {
        setSubmitError('An application with this email has already been submitted for this role from this browser.');
        return;
      }
    } catch {
      // Ignore storage read errors
    }

    const skills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const appId = generateSafeId('app');
    const path = `jobs/${job.id}/applications/${appId}`;
    setSubmitting(true);
    try {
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        const priorList = JSON.parse(localStorage.getItem(appliedStorageKey) || '[]') as string[];
        const nextList = Array.isArray(priorList) ? Array.from(new Set([...priorList, normalizedEmail])) : [normalizedEmail];
        localStorage.setItem(appliedStorageKey, JSON.stringify(nextList));
      } catch {
        // Ignore storage write errors
      }
      setSubmittedRef(appId);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch {
        setSubmitError('Unable to submit application. Please verify your fields and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900">
      <header className="sticky top-0 z-20 bg-[#FAFAFA]/85 backdrop-blur-md border-b border-black/[0.06]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-[17px] font-bold tracking-tight text-neutral-950 whitespace-nowrap shrink-0"
          >
            HireMe
          </a>
          <div className="hidden sm:flex items-center gap-2.5 text-xs text-neutral-500 truncate">
            <span>{job?.companyName || 'Direct CV Drop'}</span>
            <span aria-hidden="true">·</span>
            <span>Candidate Application</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-neutral-600 hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 lg:py-12">
        {loading ? (
          <div className="bg-white border border-black/[0.07] rounded-xl p-12 text-center">
            <Loader2 className="w-5 h-5 animate-spin text-neutral-900 mx-auto mb-2.5" />
            <p className="text-xs text-neutral-500">Loading position details...</p>
          </div>
        ) : loadError || !job ? (
          <div className="bg-white border border-black/[0.07] rounded-xl p-10 text-center max-w-lg mx-auto">
            <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
              Position Unavailable
            </h1>
            <p className="mt-2 text-sm text-neutral-600">{loadError}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors"
            >
              Return to HireMe
            </button>
          </div>
        ) : submittedRef ? (
          <div className="bg-white border border-black/[0.07] rounded-xl p-10 text-center max-w-lg mx-auto">
            <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto mb-4" />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-950">
              CV Submitted
            </h1>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              Your application for <span className="font-medium text-neutral-950">{job.title}</span> at{' '}
              <span className="font-medium text-neutral-950">{job.companyName}</span> has been recorded. Shortlisted candidates will receive a private mock interview link.
            </p>
            <div className="mt-6 pt-5 border-t border-black/[0.06] text-xs text-neutral-500 font-mono tabular-nums">
              Reference · {submittedRef}
            </div>
            <p className="mt-2 text-xs text-neutral-400">
              Raw CV data is automatically purged 24 hours after this hiring round closes.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Left: Editorial Job Specification (no heavy box) */}
            <section className="lg:col-span-5 lg:sticky lg:top-20 space-y-6">
              <div>
                <p className="text-xs font-medium text-blue-600">{job.companyName}</p>
                <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
                  {job.title}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                  <span>{job.department}</span>
                  <span aria-hidden="true">·</span>
                  <span>{job.location}</span>
                  <span aria-hidden="true">·</span>
                  <span>{job.employmentType}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-neutral-700">{job.salaryRange}</span>
                </div>
              </div>

              <p className="text-sm text-neutral-600 leading-relaxed">{job.summary}</p>

              <div className="pt-5 border-t border-black/[0.06]">
                <h2 className="font-display text-xs font-semibold text-neutral-950 mb-3">
                  Key Responsibilities
                </h2>
                <ul className="space-y-2 text-sm text-neutral-600 list-disc pl-4">
                  {job.responsibilities.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="pt-5 border-t border-black/[0.06]">
                <h2 className="font-display text-xs font-semibold text-neutral-950 mb-2">
                  Required Skills
                </h2>
                <p className="text-sm text-neutral-700 leading-relaxed">
                  {job.requiredSkills.join(' · ')}
                </p>
              </div>

              {job.qualifications.length > 0 && (
                <div className="pt-5 border-t border-black/[0.06]">
                  <h2 className="font-display text-xs font-semibold text-neutral-950 mb-3">
                    Qualifications
                  </h2>
                  <ul className="space-y-2 text-sm text-neutral-600 list-disc pl-4">
                    {job.qualifications.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Right: Streamlined CV Drop & Submission Surface */}
            <section className="lg:col-span-7 bg-white border border-black/[0.07] rounded-xl p-6 sm:p-8">
              <h2 className="font-display text-lg font-semibold tracking-tight text-neutral-950">
                Submit Application
              </h2>
              <p className="mt-1 text-xs text-neutral-500">
                Upload a PDF, DOCX, or TXT resume to auto-fill your details, or paste your CV below.
              </p>

              <div className="mt-6">
                <label className="block border border-dashed border-black/[0.15] rounded-xl p-6 text-center cursor-pointer hover:border-neutral-950 hover:bg-neutral-50/70 transition-colors">
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <Upload className="w-5 h-5 text-neutral-700 mx-auto mb-2" />
                  <p className="text-sm font-medium text-neutral-950">
                    {selectedFile ? selectedFile.name : 'Click to upload CV (PDF, DOCX, or TXT)'}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    Max 5 MB · Extracted automatically
                  </p>
                </label>

                <div className="mt-4">
                  <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                    Or paste CV text
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={3}
                      value={pastedCv}
                      onChange={(e) => setPastedCv(e.target.value)}
                      placeholder="Paste your resume summary, experience, and skills..."
                      className="saas-input flex-1"
                    />
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => void handleExtractCv()}
                      className="px-4 py-2 text-xs font-medium text-neutral-900 bg-neutral-100 hover:bg-neutral-200 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 self-start"
                    >
                      {extracting ? 'Extracting...' : 'Auto-Fill'}
                    </button>
                  </div>
                </div>

                {extracting && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-neutral-700 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Reading CV and extracting structured skills...</span>
                  </div>
                )}
                {extractNotice && (
                  <p className="mt-3 text-xs text-neutral-700 bg-neutral-50 border border-black/[0.08] rounded-lg px-3 py-2">
                    {extractNotice}
                  </p>
                )}
                {extractError && (
                  <p className="mt-3 text-xs text-red-600 font-medium">{extractError}</p>
                )}
              </div>

              <form onSubmit={handleSubmitApplication} className="mt-6 pt-6 border-t border-black/[0.06] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Tanvir Ahmed"
                      className="saas-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={140}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="candidate@example.com"
                      className="saas-input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+880 17XX-XXXXXX"
                      className="saas-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                      Years of Experience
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
                  <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                    Education
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={education}
                    onChange={(e) => setEducation(e.target.value)}
                    placeholder="B.Sc. in Computer Science, BUET"
                    className="saas-input"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                    Key Skills (comma separated)
                  </label>
                  <input
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder="React, TypeScript, Python, Firebase, PostgreSQL"
                    className="saas-input"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                    Professional Summary
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Brief overview of your relevant projects and impact..."
                    className="saas-input"
                  />
                </div>

                {cvText && (
                  <div className="flex items-center gap-2 text-xs text-neutral-500">
                    <FileText className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span className="font-mono tabular-nums">
                      Extracted CV content ready ({cvText.length.toLocaleString()} chars)
                    </span>
                  </div>
                )}

                {submitError && (
                  <p className="text-xs text-red-600 font-medium">{submitError}</p>
                )}

                <div className="pt-3 flex items-center justify-between gap-4">
                  <p className="text-xs text-neutral-400">
                    Auto-deleted 24h after hiring closes.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || extracting}
                    className="px-5 py-2 text-sm font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {submitting ? 'Submitting...' : 'Submit Application'}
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
