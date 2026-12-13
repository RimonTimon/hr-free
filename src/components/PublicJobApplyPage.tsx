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
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-lg font-bold text-slate-950 whitespace-nowrap shrink-0"
          >
            HireMe
          </a>
          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 truncate">
            <span>Candidate Application Portal</span>
            <span aria-hidden="true">·</span>
            <span>{job?.companyName || 'Direct CV Drop'}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-950 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Home</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-700 mx-auto mb-3" />
            <p className="text-sm text-slate-600">Loading job details...</p>
          </div>
        ) : loadError || !job ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
            <h1 className="font-display text-xl font-bold text-slate-950">Position Unavailable</h1>
            <p className="mt-2 text-sm text-slate-600">{loadError}</p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Return to HireMe
            </button>
          </div>
        ) : submittedRef ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
            <CheckCircle2 className="w-12 h-12 text-emerald-700 mx-auto mb-4" />
            <h1 className="font-display text-2xl font-bold text-slate-950">CV Submitted Successfully</h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Your application for <span className="font-semibold text-slate-900">{job.title}</span> at{' '}
              <span className="font-semibold text-slate-900">{job.companyName}</span> has been received. Our AI screening system will evaluate your skills against the role requirements, and shortlisted candidates will receive a mock interview link.
            </p>
            <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 font-mono tabular-nums">
              Reference ID: {submittedRef}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Privacy notice: Your CV data is automatically purged 24 hours after this hiring round closes.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: Job Details */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
              <p className="text-xs font-medium text-blue-700">{job.companyName}</p>
              <h1 className="mt-1 font-display text-2xl font-bold text-slate-950">{job.title}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{job.department}</span>
                <span aria-hidden="true">·</span>
                <span>{job.location}</span>
                <span aria-hidden="true">·</span>
                <span>{job.employmentType}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{job.salaryRange}</span>
              </div>

              <p className="mt-5 text-sm text-slate-700 leading-relaxed">{job.summary}</p>

              <div className="mt-6 pt-6 border-t border-slate-200">
                <h2 className="font-display text-sm font-semibold text-slate-950 mb-3">
                  Key Responsibilities
                </h2>
                <ul className="space-y-2 text-sm text-slate-600 list-disc pl-5">
                  {job.responsibilities.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-6 border-t border-slate-200">
                <h2 className="font-display text-sm font-semibold text-slate-950 mb-2">
                  Required Skills
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {job.requiredSkills.join(' · ')}
                </p>
              </div>

              {job.qualifications.length > 0 && (
                <div className="mt-6 pt-6 border-t border-slate-200">
                  <h2 className="font-display text-sm font-semibold text-slate-950 mb-3">
                    Qualifications
                  </h2>
                  <ul className="space-y-2 text-sm text-slate-600 list-disc pl-5">
                    {job.qualifications.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Right: CV Drop & Extraction Form */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
              <h2 className="font-display text-xl font-bold text-slate-950">Drop Your CV</h2>
              <p className="mt-1 text-sm text-slate-600">
                Upload a PDF, DOCX, or TXT resume to auto-extract your profile with AI, or paste your CV text below.
              </p>

              {/* Upload Dropzone */}
              <div className="mt-6">
                <label className="block border border-dashed border-slate-300 rounded-lg p-6 text-center cursor-pointer hover:border-blue-600 hover:bg-slate-50 transition-colors">
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <Upload className="w-6 h-6 text-blue-700 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-900">
                    {selectedFile ? selectedFile.name : 'Click to upload CV (PDF, DOCX, or TXT)'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Max 5 MB · Extracted instantly by HireMe Python & AI Agent
                  </p>
                </label>

                <div className="mt-4">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Or paste CV text directly
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={3}
                      value={pastedCv}
                      onChange={(e) => setPastedCv(e.target.value)}
                      placeholder="Paste your resume summary, experience, and skills here..."
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => void handleExtractCv()}
                      className="px-4 py-2 text-sm font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 self-start"
                    >
                      {extracting ? 'Extracting...' : 'Auto-Fill with AI'}
                    </button>
                  </div>
                </div>

                {extracting && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-blue-700 font-medium">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Reading CV document and extracting structured skills...</span>
                  </div>
                )}
                {extractNotice && (
                  <p className="mt-3 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 font-medium">
                    {extractNotice}
                  </p>
                )}
                {extractError && (
                  <p className="mt-3 text-xs text-red-700 font-medium">{extractError}</p>
                )}
              </div>

              <form onSubmit={handleSubmitApplication} className="mt-6 pt-6 border-t border-slate-200 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Tanvir Ahmed"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={140}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="candidate@example.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+880 17XX-XXXXXX"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Years of Experience
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={yearsExperience}
                      onChange={(e) => setYearsExperience(Number(e.target.value) || 0)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Education
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={education}
                    onChange={(e) => setEducation(e.target.value)}
                    placeholder="B.Sc. in Computer Science, BUET"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Key Skills (comma separated)
                  </label>
                  <input
                    type="text"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    placeholder="React, TypeScript, Python, Firebase, PostgreSQL"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Professional Summary / Extracted Highlights
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Brief overview of your relevant projects and impact..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                {cvText && (
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="font-mono tabular-nums">
                      Extracted CV content ready ({cvText.length.toLocaleString()} characters)
                    </span>
                  </div>
                )}

                {submitError && (
                  <p className="text-sm text-red-700 font-medium">{submitError}</p>
                )}

                <div className="pt-2 flex items-center justify-between gap-4">
                  <p className="text-xs text-slate-500">
                    CV data auto-deletes 24h after hiring closes.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || extracting}
                    className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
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
