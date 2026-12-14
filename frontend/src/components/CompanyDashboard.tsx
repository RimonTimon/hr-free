import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Briefcase,
  Users,
  ShieldCheck,
  Mail,
  Clock,
  LayoutDashboard,
  Plus,
  Copy,
  Check,
  ExternalLink,
  Share2,
  Menu,
  X,
  LogOut,
  Loader2,
  Trash2,
  SlidersHorizontal,
  Search,
  Command,
} from 'lucide-react';
import { db, generateSafeId } from '../lib/firebase';
import {
  apiEvaluateInterview,
  apiGenerateInterview,
  apiGenerateJobPost,
  apiPlanRetention,
  apiScreenCandidates,
  apiSendCandidateFeedback,
  apiSendMockInvites,
  apiSendTopInvites,
  type EmailDispatchItemResult,
} from '../lib/api';
import { t } from '../lib/i18n';
import {
  SUPER_ADMIN_EMAIL,
  type CandidateApplication,
  type EmailDispatchRecord,
  type HiringHistoryRecord,
  type JobPost,
  type LanguageCode,
  type MockInterviewSession,
  type UserProfile,
} from '../types';

interface CompanyDashboardProps {
  user: User;
  profile: UserProfile | null;
  onProfileUpdate: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

type TabKey = 'overview' | 'jobs' | 'candidates' | 'interviews' | 'mailer' | 'retention';

function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diff === 0) return 'Due now';
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CompanyDashboard: React.FC<CompanyDashboardProps> = ({
  user,
  profile,
  onProfileUpdate,
  onSignOut,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [lang, setLang] = useState<LanguageCode>('en');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Command palette (Cmd+K / Ctrl+K)
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [interviews, setInterviews] = useState<MockInterviewSession[]>([]);
  const [histories, setHistories] = useState<HiringHistoryRecord[]>([]);
  const [dispatches, setDispatches] = useState<EmailDispatchRecord[]>([]);

  const [loadingData, setLoadingData] = useState(true);
  const [loadingApps, setLoadingApps] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Company name quick edit
  const [companyNameInput, setCompanyNameInput] = useState(
    profile?.companyName || `${user.displayName || 'My'} Company`
  );

  // Job studio form
  const [roleTitle, setRoleTitle] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [location, setLocation] = useState('Dhaka / Remote');
  const [employmentType, setEmploymentType] = useState('Full-time');
  const [experienceLevel, setExperienceLevel] = useState('Mid-Level (2-4 years)');
  const [salaryRange, setSalaryRange] = useState('BDT 70,000 - 110,000 / month');
  const [skillsInput, setSkillsInput] = useState('React, TypeScript, Python, Firebase, REST API');
  const [jobNotes, setJobNotes] = useState('');
  const [jobLang, setJobLang] = useState<LanguageCode>('en');
  const [generatedDraft, setGeneratedDraft] = useState<{
    summary: string;
    responsibilities: string[];
    requiredSkills: string[];
    qualifications: string[];
    facebookPost: string;
    rotatedSlot?: string;
  } | null>(null);
  const [generatingJob, setGeneratingJob] = useState(false);
  const [publishingJob, setPublishingJob] = useState(false);

  // Candidate filtering & inspector drawer
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CandidateApplication['status']>('all');
  const [screeningLoading, setScreeningLoading] = useState(false);
  const [inspectedApp, setInspectedApp] = useState<CandidateApplication | null>(null);
  const [seedingSample, setSeedingSample] = useState(false);

  // Mock interview generation, scheduling & evaluation drawer
  const [creatingInterviewFor, setCreatingInterviewFor] = useState<string>('');
  const [bulkCreatingMocks, setBulkCreatingMocks] = useState(false);
  const [mockScheduleMode, setMockScheduleMode] = useState<'now' | '2h' | 'custom'>('now');
  const [mockCustomTime, setMockCustomTime] = useState('');
  const [mockInviteResults, setMockInviteResults] = useState<EmailDispatchItemResult[]>([]);
  const [evaluatingInterviewId, setEvaluatingInterviewId] = useState<string>('');
  const [selectedInterviewReport, setSelectedInterviewReport] = useState<MockInterviewSession | null>(null);

  // Top-N Mailer & Non-Selected Feedback
  const [topN, setTopN] = useState(5);
  const [interviewDate, setInterviewDate] = useState('2026-12-20');
  const [interviewTime, setInterviewTime] = useState('11:00 AM (BST)');
  const [meetingLink, setMeetingLink] = useState('https://meet.google.com/hireme-panel');
  const [customMessage, setCustomMessage] = useState(
    'Please bring a valid photo ID and be ready for a 30-minute technical & culture conversation.'
  );
  const [dispatchingEmails, setDispatchingEmails] = useState(false);
  const [lastDispatchResults, setLastDispatchResults] = useState<EmailDispatchItemResult[]>([]);
  const [feedbackCustomMessage, setFeedbackCustomMessage] = useState('');
  const [feedbackDispatching, setFeedbackDispatching] = useState(false);
  const [feedbackResults, setFeedbackResults] = useState<EmailDispatchItemResult[]>([]);

  // Retention / 24h cleanup
  const [retentionBusyJobId, setRetentionBusyJobId] = useState('');

  const isSuperAdmin =
    Boolean(user.emailVerified) &&
    ((user.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() ||
      profile?.role === 'super_admin');
  const isPendingReview = !isSuperAdmin && profile?.verificationStatus === 'pending_review';

  useEffect(() => {
    if (profile?.companyName) {
      setCompanyNameInput(profile.companyName);
    }
  }, [profile?.companyName]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut + Escape dismissal for command palette & drawers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        setCommandQuery('');
        return;
      }
      if (e.key === 'Escape') {
        if (commandOpen) {
          setCommandOpen(false);
        } else if (inspectedApp) {
          setInspectedApp(null);
        } else if (selectedInterviewReport) {
          setSelectedInterviewReport(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, inspectedApp, selectedInterviewReport]);

  const showBanner = (text: string, type: 'info' | 'error' = 'info') => {
    setBannerMsg({ type, text });
  };

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(''), 1800);
    } catch {
      showBanner('Copy blocked by browser permissions. Please copy manually.', 'error');
    }
  };

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [jobsSnap, interviewsSnap, historiesSnap, dispatchesSnap] = await Promise.all([
        getDocs(query(collection(db, 'jobs'), where('companyId', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'interviews'), where('companyId', '==', user.uid), limit(100))),
        getDocs(query(collection(db, 'hiring_histories'), where('companyId', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'email_dispatches'), where('companyId', '==', user.uid), limit(50))),
      ]);

      const jobList = jobsSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setJobs(jobList);

      setSelectedJobId((prev) => {
        if (prev && jobList.some((j) => j.id === prev)) return prev;
        return jobList[0]?.id || '';
      });

      const intList = interviewsSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MockInterviewSession, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setInterviews(intList);

      const histList = historiesSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setHistories(histList);

      const dispList = dispatchesSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<EmailDispatchRecord, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setDispatches(dispList);
    } catch (err) {
      console.error('Failed to load workspace data:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to load workspace data right now.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [user.uid]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const loadApplicationsForJob = useCallback(
    async (jobId: string) => {
      if (!jobId) {
        setApplications([]);
        return;
      }
      setLoadingApps(true);
      const path = `jobs/${jobId}/applications`;
      try {
        const snap = await getDocs(
          query(
            collection(db, 'jobs', jobId, 'applications'),
            where('companyId', '==', user.uid),
            limit(100)
          )
        );
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CandidateApplication, 'id'>) }))
          .sort((a, b) => {
            if (a.aiRank > 0 && b.aiRank > 0) return a.aiRank - b.aiRank;
            if (b.aiScore !== a.aiScore) return b.aiScore - a.aiScore;
            return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
          });
        setApplications(list);
      } catch (err) {
        console.error(`Failed to load applications for ${path}:`, err);
        showBanner(err instanceof Error ? err.message : 'Unable to load candidate applications.', 'error');
      } finally {
        setLoadingApps(false);
      }
    },
    [user.uid]
  );

  useEffect(() => {
    void loadApplicationsForJob(selectedJobId);
  }, [selectedJobId, loadApplicationsForJob]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) || null,
    [jobs, selectedJobId]
  );

  const jobInterviews = useMemo(
    () => interviews.filter((i) => !selectedJobId || i.jobId === selectedJobId),
    [interviews, selectedJobId]
  );

  const filteredApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((app) => {
      if (statusFilter !== 'all' && app.status !== statusFilter) return false;
      if (!q) return true;
      return (
        app.fullName.toLowerCase().includes(q) ||
        app.email.toLowerCase().includes(q) ||
        app.skills.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [applications, searchQuery, statusFilter]);

  const rankedForMailer = useMemo(() => {
    return [...applications]
      .filter((a) => a.status !== 'rejected')
      .sort((a, b) => {
        const scoreA = a.mockScore > 0 ? a.aiScore * 0.5 + a.mockScore * 0.5 : a.aiScore;
        const scoreB = b.mockScore > 0 ? b.aiScore * 0.5 + b.mockScore * 0.5 : b.aiScore;
        return scoreB - scoreA;
      })
      .slice(0, Math.max(1, topN));
  }, [applications, topN]);

  const nonSelectedForFeedback = useMemo(() => {
    const selectedIds = new Set(rankedForMailer.map((c) => c.id));
    return applications.filter((a) => !selectedIds.has(a.id));
  }, [applications, rankedForMailer]);

  const shortlistedPendingMock = useMemo(() => {
    return applications.filter(
      (a) => !a.interviewId && (a.status === 'shortlisted' || (a.status === 'submitted' && a.aiScore >= 70))
    );
  }, [applications]);

  const getApplyUrl = (jobId: string) => `${window.location.origin}/apply/${jobId}`;
  const getInterviewUrl = (interviewId: string) => `${window.location.origin}/interview/${interviewId}`;
  const getFacebookShareHref = (job: JobPost) => {
    const url = encodeURIComponent(getApplyUrl(job.id));
    const quote = encodeURIComponent(job.facebookPost || `We're hiring: ${job.title} at ${job.companyName}!`);
    return `https://www.facebook.com/sharer/sharer.php?u=${url}&quote=${quote}`;
  };
  const getLinkedInShareHref = (job: JobPost) =>
    `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(getApplyUrl(job.id))}`;
  const getXShareHref = (job: JobPost) => {
    const text = encodeURIComponent(`We're hiring: ${job.title} at ${job.companyName}! Drop your CV directly:`);
    const url = encodeURIComponent(getApplyUrl(job.id));
    return `https://twitter.com/intent/tweet?text=${text}&url=${url}`;
  };

  const resolveScheduledIso = (): string | null => {
    if (mockScheduleMode === '2h') {
      return new Date(Date.now() + 2 * 3600_000).toISOString();
    }
    if (mockScheduleMode === 'custom' && mockCustomTime) {
      const parsed = new Date(mockCustomTime);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
    return null;
  };

  // Auto-purge any completed jobs past their 24h retention timestamp
  const executePurgeForJob = useCallback(
    async (job: JobPost) => {
      setRetentionBusyJobId(job.id);
      try {
        let deletedApps = 0;
        let deletedInterviews = 0;

        while (true) {
          const appSnap = await getDocs(
            query(collection(db, 'jobs', job.id, 'applications'), where('companyId', '==', user.uid), limit(100))
          );
          if (appSnap.empty) break;
          const batch = writeBatch(db);
          appSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          deletedApps += appSnap.size;
        }

        while (true) {
          const intSnap = await getDocs(
            query(
              collection(db, 'interviews'),
              where('companyId', '==', user.uid),
              where('jobId', '==', job.id),
              limit(100)
            )
          );
          if (intSnap.empty) break;
          const batch = writeBatch(db);
          intSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          deletedInterviews += intSnap.size;
        }

        await updateDoc(doc(db, 'jobs', job.id), {
          status: 'purged',
          updatedAt: serverTimestamp(),
        });

        const histSnap = await getDocs(
          query(
            collection(db, 'hiring_histories'),
            where('companyId', '==', user.uid),
            where('jobId', '==', job.id),
            limit(25)
          )
        );
        for (const hDoc of histSnap.docs) {
          if (hDoc.data()?.retentionStatus !== 'purged') {
            await updateDoc(hDoc.ref, {
              retentionStatus: 'purged',
              purgedAt: serverTimestamp(),
            });
          }
        }

        await loadWorkspaceData();
        if (selectedJobId === job.id) {
          setApplications([]);
        }
        showBanner(
          `Purged ${deletedApps} CV(s) and ${deletedInterviews} mock interview record(s) for "${job.title}". Compact history preserved.`
        );
      } catch (err) {
        showBanner(err instanceof Error ? err.message : 'Unable to purge job data.', 'error');
      } finally {
        setRetentionBusyJobId('');
      }
    },
    [loadWorkspaceData, selectedJobId, user.uid]
  );

  // Trigger automatic cleanup for any completed job whose 24h window has elapsed
  useEffect(() => {
    const expiredJob = jobs.find(
      (j) => j.status === 'completed' && j.purgeAfterAt && j.purgeAfterAt.toMillis() <= Date.now()
    );
    if (expiredJob && !retentionBusyJobId) {
      void executePurgeForJob(expiredJob);
    }
  }, [jobs, retentionBusyJobId, executePurgeForJob]);

  const handleSaveCompanyName = async () => {
    const clean = companyNameInput.trim().slice(0, 120);
    if (!clean) return;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        companyName: clean,
        updatedAt: serverTimestamp(),
      });
      if (profile) {
        onProfileUpdate({ ...profile, companyName: clean });
      }
      showBanner('Company name updated.');
    } catch (err) {
      console.error('Failed to update company name:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to update company name.', 'error');
    }
  };

  // Generate AI Job Post via Python + Gemini
  const handleGenerateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPendingReview) {
      showBanner('Your workspace is pending review. Job generation unlocks after admin verification.', 'error');
      return;
    }
    if (!roleTitle.trim()) {
      showBanner('Enter a role title to generate a job post.', 'error');
      return;
    }
    setGeneratingJob(true);
    setBannerMsg(null);
    try {
      const skills = skillsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const data = await apiGenerateJobPost({
        companyName: companyNameInput.trim() || 'HireMe Partner',
        roleTitle: roleTitle.trim(),
        department,
        location,
        employmentType,
        experienceLevel,
        salaryRange,
        keySkills: skills,
        notes: jobNotes,
        language: jobLang,
        applyUrl: `${window.location.origin}/apply/{{JOB_ID}}`,
      });
      setGeneratedDraft({
        summary: data.summary,
        responsibilities: data.responsibilities,
        requiredSkills: data.requiredSkills,
        qualifications: data.qualifications,
        facebookPost: data.facebookPost,
        rotatedSlot: data.meta?.rotatedSlot,
      });
      showBanner(`AI job post drafted using Python Job Agent (API Pool ${data.meta?.rotatedSlot || 'slot-1'}).`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to generate job post.', 'error');
    } finally {
      setGeneratingJob(false);
    }
  };

  // Publish Job to Firestore & generate live Facebook / CV drop link
  const handlePublishJob = async () => {
    if (isPendingReview) {
      showBanner('Your workspace is pending review. Publishing jobs unlocks once verified.', 'error');
      return;
    }
    if (!generatedDraft || !roleTitle.trim()) return;
    setPublishingJob(true);
    const jobId = generateSafeId('job');
    const applyUrl = getApplyUrl(jobId);
    const finalFbPost = generatedDraft.facebookPost
      .replace(/\{\{JOB_ID\}\}/g, jobId)
      .replace(/\{\{APPLY_LINK\}\}/g, applyUrl);

    try {
      await setDoc(doc(db, 'jobs', jobId), {
        companyId: user.uid,
        companyName: (companyNameInput.trim() || 'HireMe Partner').slice(0, 120),
        title: roleTitle.trim().slice(0, 140),
        department: department.trim().slice(0, 80),
        location: location.trim().slice(0, 120),
        employmentType: employmentType.trim().slice(0, 40),
        experienceLevel: experienceLevel.trim().slice(0, 60),
        salaryRange: salaryRange.trim().slice(0, 80),
        summary: generatedDraft.summary.slice(0, 1500),
        responsibilities: generatedDraft.responsibilities.slice(0, 12),
        requiredSkills: generatedDraft.requiredSkills.slice(0, 15),
        qualifications: generatedDraft.qualifications.slice(0, 10),
        facebookPost: finalFbPost.slice(0, 3000),
        language: jobLang,
        status: 'published',
        completedAt: null,
        purgeAfterAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setGeneratedDraft(null);
      setRoleTitle('');
      setJobNotes('');
      await loadWorkspaceData();
      setSelectedJobId(jobId);
      setActiveTab('overview');
      showBanner('Job published! Share it directly on Facebook or copy the public CV drop link.');
    } catch (err) {
      console.error('Failed to publish job:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to publish job post.', 'error');
    } finally {
      setPublishingJob(false);
    }
  };

  // Explicit one-click sample pipeline seeder
  const handleLoadSamplePipeline = async () => {
    if (isPendingReview) {
      showBanner('Your workspace is pending review. Publishing sample jobs unlocks once verified.', 'error');
      return;
    }
    setSeedingSample(true);
    setBannerMsg(null);
    const jobId = generateSafeId('job');
    const applyUrl = getApplyUrl(jobId);
    const company = (companyNameInput.trim() || 'Northstar Digital').slice(0, 120);

    try {
      await setDoc(doc(db, 'jobs', jobId), {
        companyId: user.uid,
        companyName: company,
        title: 'Full-Stack Software Engineer (React & Python)',
        department: 'Engineering',
        location: 'Dhaka / Hybrid',
        employmentType: 'Full-time',
        experienceLevel: 'Mid-Level (2-4 years)',
        salaryRange: 'BDT 85,000 - 125,000 / month',
        summary:
          'We are hiring a Full-Stack Software Engineer to build scalable SaaS web dashboards in React/TypeScript and clean Python backend automation agents.',
        responsibilities: [
          'Build responsive TypeScript & React web applications with clean UX architecture',
          'Design and maintain Python backend automation services and REST APIs',
          'Optimize Firestore queries, security rules, and low-latency data pipelines',
          'Collaborate with product leads to ship reliable weekly releases',
        ],
        requiredSkills: ['React', 'TypeScript', 'Python', 'Firebase', 'REST API', 'Tailwind CSS'],
        qualifications: [
          '2+ years shipping production web applications',
          'Strong command of TypeScript, React hooks, and Python 3',
          'Experience with NoSQL databases and secure API design',
        ],
        facebookPost: `We're Hiring: Full-Stack Software Engineer (React & Python) at ${company}!\n\nLocation: Dhaka / Hybrid | Salary: BDT 85k–125k/mo\nDrop your CV in 30 seconds — no sign-up required:\n${applyUrl}\n\n#HiringDhaka #SoftwareEngineer #ReactJS #Python #HireMe`,
        language: 'en',
        status: 'published',
        completedAt: null,
        purgeAfterAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const sampleCandidates = [
        {
          fullName: 'Farhan Sadik',
          email: 'farhan.sadik.demo@example.com',
          phone: '+880 1711-000101',
          yearsExperience: 4,
          education: 'B.Sc. in CSE, BUET',
          skills: ['React', 'TypeScript', 'Python', 'FastAPI', 'Firebase', 'Tailwind CSS', 'REST API'],
          summary:
            'Full-stack engineer with 4 years building SaaS platforms using React, TypeScript, Firebase Firestore, and Python microservices.',
          cvText:
            'Farhan Sadik - Senior Full-Stack Engineer (4 years). Built multi-tenant B2B SaaS dashboards in React + TypeScript + Tailwind CSS. Engineered Python 3 automation pipelines, REST APIs, and Firebase Firestore security rules serving 25k monthly users.',
        },
        {
          fullName: 'Tasnim Jahan',
          email: 'tasnim.jahan.demo@example.com',
          phone: '+880 1812-000202',
          yearsExperience: 3,
          education: 'B.Sc. in Software Engineering, University of Dhaka',
          skills: ['React', 'TypeScript', 'Node.js', 'Tailwind CSS', 'PostgreSQL', 'REST API'],
          summary:
            'Frontend-leaning full-stack developer specializing in accessible React apps, design systems, and Node.js APIs with basic Python scripting.',
          cvText:
            'Tasnim Jahan - Full-Stack Developer (3 years). Led React + TypeScript UI architecture and REST API integration for fintech web portals. Experienced with Tailwind CSS, automated testing, and Python data scripts.',
        },
        {
          fullName: 'Mahmudul Hasan',
          email: 'mahmud.hasan.demo@example.com',
          phone: '+880 1913-000303',
          yearsExperience: 1,
          education: 'B.Sc. in IT, NSU',
          skills: ['HTML', 'CSS', 'JavaScript', 'WordPress', 'SEO'],
          summary:
            'Junior web designer focused on WordPress marketing sites, landing pages, and on-page SEO optimization.',
          cvText:
            'Mahmudul Hasan - Junior Web Developer (1 year). Built 12 WordPress business sites using HTML, CSS, JavaScript, and SEO plugins. Learning React basics.',
        },
      ];

      for (const c of sampleCandidates) {
        const appId = generateSafeId('app');
        await setDoc(doc(db, 'jobs', jobId, 'applications', appId), {
          jobId,
          companyId: user.uid,
          ...c,
          cvFileName: `${c.fullName.toLowerCase().replace(/\s+/g, '_')}_cv.pdf`,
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
      }

      await loadWorkspaceData();
      setSelectedJobId(jobId);
      setActiveTab('candidates');
      showBanner('Sample job & 3 candidate CVs created! Click "Rank & Shortlist with AI" to test screening.');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to seed sample pipeline.', 'error');
    } finally {
      setSeedingSample(false);
    }
  };

  // Run AI CV Screening & Ranking via Python + Gemini
  const handleRunAiScreening = async () => {
    if (!selectedJob || applications.length === 0) return;
    setScreeningLoading(true);
    setBannerMsg(null);
    try {
      const result = await apiScreenCandidates({
        job: {
          title: selectedJob.title,
          department: selectedJob.department,
          experienceLevel: selectedJob.experienceLevel,
          responsibilities: selectedJob.responsibilities,
          requiredSkills: selectedJob.requiredSkills,
          qualifications: selectedJob.qualifications,
        },
        candidates: applications.map((a) => ({
          id: a.id,
          fullName: a.fullName,
          yearsExperience: a.yearsExperience,
          education: a.education,
          skills: a.skills,
          summary: a.summary,
          cvText: a.cvText,
        })),
        shortlistThreshold: 70,
      });

      const batch = writeBatch(db);
      for (const item of result.rankedCandidates) {
        const existingApp = applications.find((a) => a.id === item.candidateId);
        if (!existingApp) continue;
        const nextStatus =
          existingApp.status === 'submitted'
            ? item.recommendedShortlist
              ? 'shortlisted'
              : 'submitted'
            : existingApp.status;
        batch.update(doc(db, 'jobs', selectedJob.id, 'applications', item.candidateId), {
          aiScore: item.aiScore,
          skillMatchScore: item.skillMatchScore,
          responsibilityMatchScore: item.responsibilityMatchScore,
          aiRank: item.aiRank,
          matchedSkills: item.matchedSkills.slice(0, 15),
          missingSkills: item.missingSkills.slice(0, 15),
          aiReasoning: item.aiReasoning.slice(0, 800),
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await loadApplicationsForJob(selectedJob.id);
      showBanner(
        `Ranked ${result.rankedCandidates.length} candidate(s) with Python CV Agent (API Pool ${result.meta?.rotatedSlot || 'slot-1'}).`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'AI screening failed.', 'error');
    } finally {
      setScreeningLoading(false);
    }
  };

  const handleUpdateAppStatus = async (app: CandidateApplication, status: CandidateApplication['status']) => {
    if (!selectedJob) return;
    try {
      await updateDoc(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await loadApplicationsForJob(selectedJob.id);
      if (inspectedApp?.id === app.id) {
        setInspectedApp({ ...app, status });
      }
    } catch (err) {
      console.error('Failed to update candidate status:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to update candidate status.', 'error');
    }
  };

  // Generate Dedicated AI Mock Interview Link for a single candidate
  const handleCreateMockInterview = async (app: CandidateApplication) => {
    if (!selectedJob) return;
    setCreatingInterviewFor(app.id);
    setBannerMsg(null);
    try {
      const generated = await apiGenerateInterview({
        jobTitle: selectedJob.title,
        responsibilities: selectedJob.responsibilities,
        requiredSkills: selectedJob.requiredSkills,
        candidateSummary: `${app.summary} Skills: ${app.skills.join(', ')}`,
        questionCount: 4,
        language: selectedJob.language,
      });

      const scheduledAtIso = resolveScheduledIso();
      const interviewId = generateSafeId('int');
      await setDoc(doc(db, 'interviews', interviewId), {
        jobId: selectedJob.id,
        companyId: user.uid,
        applicationId: app.id,
        candidateFirstName: app.fullName.split(' ')[0].slice(0, 80) || app.fullName.slice(0, 80),
        jobTitle: selectedJob.title,
        companyName: selectedJob.companyName,
        accessMode: 'token_link',
        status: 'pending',
        questions: generated.questions,
        answers: [],
        securityTelemetry: {
          tabSwitches: 0,
          focusLosses: 0,
          pasteAttempts: 0,
          fullscreenExits: 0,
          pageReloads: 0,
          totalDurationSec: 0,
          scheduledAtIso,
          requiredSkills: selectedJob.requiredSkills.slice(0, 15),
          responsibilities: selectedJob.responsibilities.slice(0, 12),
        },
        aiReport: null,
        startedAt: null,
        submittedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
        interviewId,
        status: 'interview_sent',
        updatedAt: serverTimestamp(),
      });

      const inviteRes = await apiSendMockInvites({
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        scheduledAtText: scheduledAtIso ? new Date(scheduledAtIso).toLocaleString() : '',
        recipients: [
          {
            id: app.id,
            fullName: app.fullName,
            email: app.email,
            interviewUrl: getInterviewUrl(interviewId),
          },
        ],
      }).catch(() => null);
      if (inviteRes?.results) {
        setMockInviteResults(inviteRes.results);
      }

      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(selectedJob.id)]);
      setInspectedApp(null);
      setActiveTab('interviews');
      showBanner(`Dedicated AI Mock Interview room created for ${app.fullName}.`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to create mock interview.', 'error');
    } finally {
      setCreatingInterviewFor('');
    }
  };

  // 1-Click Bulk Mock Interview Creator + Email Dispatch for all shortlisted candidates
  const handleBulkCreateMockInterviews = async () => {
    if (!selectedJob || shortlistedPendingMock.length === 0) return;
    setBulkCreatingMocks(true);
    setBannerMsg(null);
    try {
      const generated = await apiGenerateInterview({
        jobTitle: selectedJob.title,
        responsibilities: selectedJob.responsibilities,
        requiredSkills: selectedJob.requiredSkills,
        candidateSummary: `Shortlisted candidates for ${selectedJob.title}`,
        questionCount: 4,
        language: selectedJob.language,
      });

      const scheduledAtIso = resolveScheduledIso();
      const batch = writeBatch(db);
      const recipients: Array<{ id: string; fullName: string; email: string; interviewUrl: string }> = [];

      for (const app of shortlistedPendingMock.slice(0, 40)) {
        const interviewId = generateSafeId('int');
        batch.set(doc(db, 'interviews', interviewId), {
          jobId: selectedJob.id,
          companyId: user.uid,
          applicationId: app.id,
          candidateFirstName: app.fullName.split(' ')[0].slice(0, 80) || app.fullName.slice(0, 80),
          jobTitle: selectedJob.title,
          companyName: selectedJob.companyName,
          accessMode: 'token_link',
          status: 'pending',
          questions: generated.questions,
          answers: [],
          securityTelemetry: {
            tabSwitches: 0,
            focusLosses: 0,
            pasteAttempts: 0,
            fullscreenExits: 0,
            pageReloads: 0,
            totalDurationSec: 0,
            scheduledAtIso,
            requiredSkills: selectedJob.requiredSkills.slice(0, 15),
            responsibilities: selectedJob.responsibilities.slice(0, 12),
          },
          aiReport: null,
          startedAt: null,
          submittedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
          interviewId,
          status: 'interview_sent',
          updatedAt: serverTimestamp(),
        });

        recipients.push({
          id: app.id,
          fullName: app.fullName,
          email: app.email,
          interviewUrl: getInterviewUrl(interviewId),
        });
      }

      await batch.commit();

      const inviteRes = await apiSendMockInvites({
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        scheduledAtText: scheduledAtIso ? new Date(scheduledAtIso).toLocaleString() : '',
        recipients,
      });
      setMockInviteResults(inviteRes.results);

      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(selectedJob.id)]);
      setActiveTab('interviews');
      showBanner(
        inviteRes.smtpConfigured
          ? `Created & emailed ${recipients.length} mock interview room(s) via SMTP.`
          : `Created ${recipients.length} mock interview room(s). Email previews are ready in the Mock Interviews tab.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to send bulk mock interviews.', 'error');
    } finally {
      setBulkCreatingMocks(false);
    }
  };

  // Evaluate submitted Mock Interview + Security Proctoring Report
  const handleEvaluateInterview = async (session: MockInterviewSession) => {
    setEvaluatingInterviewId(session.id);
    setBannerMsg(null);
    try {
      const { report } = await apiEvaluateInterview({
        jobTitle: session.jobTitle,
        questions: session.questions as unknown as Array<Record<string, unknown>>,
        answers: session.answers as unknown as Array<Record<string, unknown>>,
        securityTelemetry: session.securityTelemetry as unknown as Record<string, unknown>,
        requiredSkills: session.securityTelemetry?.requiredSkills || selectedJob?.requiredSkills || [],
        responsibilities: session.securityTelemetry?.responsibilities || selectedJob?.responsibilities || [],
      });

      await updateDoc(doc(db, 'interviews', session.id), {
        aiReport: report,
        status: 'evaluated',
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
        mockScore: report.overallScore,
        integrityScore: report.integrityScore,
        updatedAt: serverTimestamp(),
      });

      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(session.jobId)]);
      setSelectedInterviewReport({ ...session, status: 'evaluated', aiReport: report });
      showBanner(`Evaluated ${session.candidateFirstName}'s exam: ${report.overallScore}/100 (${report.verdict}).`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to evaluate interview.', 'error');
    } finally {
      setEvaluatingInterviewId('');
    }
  };

  // Send transparent feedback emails to non-selected candidates
  const handleDispatchFeedback = async () => {
    if (!selectedJob || nonSelectedForFeedback.length === 0) return;
    setFeedbackDispatching(true);
    setBannerMsg(null);
    try {
      const res = await apiSendCandidateFeedback({
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        customMessage: feedbackCustomMessage,
        recipients: nonSelectedForFeedback.slice(0, 50).map((c) => ({
          id: c.id,
          fullName: c.fullName,
          email: c.email,
          aiScore: c.aiScore,
          mockScore: c.mockScore,
          missingSkills: c.missingSkills || [],
          aiReasoning: c.aiReasoning || '',
        })),
      });
      setFeedbackResults(res.results);

      const batch = writeBatch(db);
      for (const item of res.results) {
        if (item.status !== 'failed' && item.candidateId) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', item.candidateId), {
            status: 'rejected',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      await loadApplicationsForJob(selectedJob.id);

      showBanner(
        res.smtpConfigured
          ? `Sent transparent feedback emails to ${res.dispatchedCount} non-selected candidate(s).`
          : `Prepared ${res.dispatchedCount} feedback email(s). Open or send directly from the Mailer previews below.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to prepare feedback emails.', 'error');
    } finally {
      setFeedbackDispatching(false);
    }
  };

  // Top-N Main Interview Mailer
  const handleDispatchTopN = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob || rankedForMailer.length === 0) return;
    setDispatchingEmails(true);
    setBannerMsg(null);
    try {
      const res = await apiSendTopInvites({
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        interviewDate,
        interviewTime,
        meetingLink,
        customMessage,
        recipients: rankedForMailer.map((c) => ({
          id: c.id,
          fullName: c.fullName,
          email: c.email,
        })),
      });

      setLastDispatchResults(res.results);

      const batch = writeBatch(db);
      for (const item of res.results) {
        if (item.status !== 'failed' && item.candidateId) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', item.candidateId), {
            status: 'invited_main',
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();

      const dispatchId = generateSafeId('mail');
      await setDoc(doc(db, 'email_dispatches', dispatchId), {
        jobId: selectedJob.id,
        companyId: user.uid,
        jobTitle: selectedJob.title,
        topN,
        interviewDate: interviewDate.slice(0, 60),
        interviewTime: interviewTime.slice(0, 60),
        meetingLink: meetingLink.slice(0, 300),
        recipientCount: res.dispatchedCount,
        deliveryMode: res.smtpConfigured ? 'smtp' : 'queued_ready',
        createdAt: serverTimestamp(),
      });

      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(selectedJob.id)]);
      showBanner(
        res.smtpConfigured
          ? `Sent ${res.dispatchedCount} main interview invitation email(s) via SMTP.`
          : `Prepared ${res.dispatchedCount} main interview invitation(s). Configure SMTP in Settings > Secrets for direct sending, or open any ready email below.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to send invitations.', 'error');
    } finally {
      setDispatchingEmails(false);
    }
  };

  // Complete Hiring Process -> Compact Permanent History + 24h Auto-Purge Schedule
  const handleCompleteHiringProcess = async (job: JobPost) => {
    setRetentionBusyJobId(job.id);
    setBannerMsg(null);
    try {
      const [appSnap, intSnap] = await Promise.all([
        getDocs(query(collection(db, 'jobs', job.id, 'applications'), where('companyId', '==', user.uid), limit(100))),
        getDocs(
          query(
            collection(db, 'interviews'),
            where('companyId', '==', user.uid),
            where('jobId', '==', job.id),
            limit(100)
          )
        ),
      ]);

      const jobApps = appSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const jobInts = intSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      const plan = await apiPlanRetention({
        job: {
          id: job.id,
          title: job.title,
          companyName: job.companyName,
          department: job.department,
        },
        applications: jobApps,
        interviews: jobInts,
        retentionHours: 24,
      });

      const purgeAfterDate = new Date(plan.compactHistory.purgeAfterIso);
      const purgeTimestamp = Timestamp.fromDate(purgeAfterDate);

      await updateDoc(doc(db, 'jobs', job.id), {
        status: 'completed',
        completedAt: serverTimestamp(),
        purgeAfterAt: purgeTimestamp,
        updatedAt: serverTimestamp(),
      });

      const historyId = generateSafeId('hist');
      await setDoc(doc(db, 'hiring_histories', historyId), {
        jobId: job.id,
        companyId: user.uid,
        jobTitle: plan.compactHistory.jobTitle,
        companyName: plan.compactHistory.companyName,
        department: plan.compactHistory.department,
        totalApplicants: plan.compactHistory.totalApplicants,
        shortlistedCount: plan.compactHistory.shortlistedCount,
        interviewedCount: plan.compactHistory.interviewedCount,
        invitedTopCount: plan.compactHistory.invitedTopCount,
        invitedCandidateNames: plan.compactHistory.invitedCandidateNames,
        retentionHours: plan.compactHistory.retentionHours,
        retentionStatus: 'scheduled_24h',
        completedAt: serverTimestamp(),
        purgeAfterAt: purgeTimestamp,
        purgedAt: null,
        createdAt: serverTimestamp(),
      });

      await loadWorkspaceData();
      setActiveTab('retention');
      showBanner(
        `Hiring closed for "${job.title}". Compact summary saved; all CVs & interview answers will auto-purge in 24 hours.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to complete hiring process.', 'error');
    } finally {
      setRetentionBusyJobId('');
    }
  };

  const navItems: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'overview', label: t(lang, 'overview'), icon: LayoutDashboard },
    { key: 'jobs', label: t(lang, 'jobStudio'), icon: Briefcase },
    { key: 'candidates', label: t(lang, 'applicants'), icon: Users },
    { key: 'interviews', label: t(lang, 'interviews'), icon: ShieldCheck },
    { key: 'mailer', label: t(lang, 'mailer'), icon: Mail },
    { key: 'retention', label: t(lang, 'retention'), icon: Clock },
  ];

  const activeJobsCount = jobs.filter((j) => j.status === 'published').length;
  const scheduledPurgeCount = jobs.filter((j) => j.status === 'completed').length;
  const shortlistedCount = applications.filter((a) =>
    ['shortlisted', 'interview_sent', 'invited_main'].includes(a.status)
  ).length;

  // Filtered entries for Cmd+K Command Palette
  const cmdMatches = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    const views = navItems.filter((item) => !q || item.label.toLowerCase().includes(q));
    const jobMatches = jobs
      .filter((j) => !q || j.title.toLowerCase().includes(q) || j.department.toLowerCase().includes(q))
      .slice(0, 5);
    const appMatches = applications
      .filter(
        (a) =>
          !q ||
          a.fullName.toLowerCase().includes(q) ||
          a.skills.some((s) => s.toLowerCase().includes(q))
      )
      .slice(0, 5);
    return { views, jobMatches, appMatches };
  }, [commandQuery, navItems, jobs, applications]);

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900 flex">
      {/* Desktop Sidebar (248px Linear-grade rail) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[248px] bg-[#F7F7F8] border-r border-black/[0.06] shrink-0">
        <div className="h-14 px-4 flex items-center justify-between border-b border-black/[0.06]">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-neutral-950 whitespace-nowrap"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-neutral-950 text-[11px] font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </button>

          <div className="flex items-center p-0.5 bg-black/[0.05] rounded-md">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                lang === 'en' ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                lang === 'bn' ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              বাং
            </button>
          </div>
        </div>

        {/* Cmd+K Quick Jump Trigger */}
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => {
              setCommandQuery('');
              setCommandOpen(true);
            }}
            className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-neutral-500 bg-white border border-black/[0.08] rounded-lg hover:border-black/[0.16] hover:text-neutral-800 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-neutral-400" />
              <span>Quick jump...</span>
            </span>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono text-neutral-400 bg-neutral-100 rounded border border-black/[0.06]">
              <Command className="w-2.5 h-2.5" />K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-[13px] rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-black/[0.06] text-neutral-950 font-medium'
                    : 'text-neutral-600 hover:text-neutral-950 hover:bg-black/[0.03]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-neutral-950' : 'text-neutral-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          {isSuperAdmin && (
            <div className="pt-3 mt-3 border-t border-black/[0.06]">
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium text-neutral-700 hover:text-neutral-950 hover:bg-black/[0.04] rounded-lg transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0 text-blue-600" />
                <span>{t(lang, 'superAdmin')}</span>
              </button>
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-black/[0.06] space-y-2.5">
          <div className="px-1 min-w-0">
            <p className="text-xs font-medium text-neutral-900 truncate">{profile?.companyName || companyNameInput}</p>
            <p className="text-[11px] text-neutral-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-black/[0.08] hover:bg-neutral-100 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5 text-neutral-500" />
            <span>{t(lang, 'signOut')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/25 backdrop-blur-[1px]" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-[#F7F7F8] h-full flex flex-col z-10 border-r border-black/[0.08]">
            <div className="h-14 px-4 flex items-center justify-between border-b border-black/[0.06]">
              <span className="font-display text-sm font-bold text-neutral-950">HireMe</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-neutral-500 hover:text-neutral-950"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg ${
                      active ? 'bg-black/[0.06] text-neutral-950 font-medium' : 'text-neutral-600 hover:bg-black/[0.03]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('/admin');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-black/[0.04] rounded-lg mt-2"
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0 text-blue-600" />
                  <span>{t(lang, 'superAdmin')}</span>
                </button>
              )}
            </nav>
            <div className="p-4 border-t border-black/[0.06] flex items-center justify-between gap-2">
              <div className="flex items-center p-0.5 bg-black/[0.05] rounded-md">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2 py-1 text-xs font-medium rounded ${lang === 'en' ? 'bg-white text-neutral-950' : 'text-neutral-500'}`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('bn')}
                  className={`px-2 py-1 text-xs font-medium rounded ${lang === 'bn' ? 'bg-white text-neutral-950' : 'text-neutral-500'}`}
                >
                  বাং
                </button>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="px-3 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-black/[0.08] rounded-lg"
              >
                {t(lang, 'signOut')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Translucent Breadcrumb Header */}
        <header className="sticky top-0 z-20 h-14 bg-white/85 backdrop-blur-md border-b border-black/[0.06] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-neutral-600 hover:text-neutral-950"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-[13px] truncate">
              <span className="text-neutral-400 hidden sm:inline">Workspace</span>
              <span className="text-neutral-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-neutral-950 truncate">
                {navItems.find((n) => n.key === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {jobs.length > 0 && activeTab !== 'jobs' && (
              <select
                value={selectedJobId}
                onChange={(e) => setSelectedJobId(e.target.value)}
                aria-label="Select active job pipeline"
                className="max-w-[160px] sm:max-w-[240px] rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-800 focus:outline-none focus:border-neutral-900 truncate"
              >
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} ({j.status})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'createJob')}</span>
              <span className="sm:hidden">New Job</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          {isPendingReview && (
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                <span>
                  Your company workspace is currently queued for verification review. Publishing new job posts and AI actions will unlock automatically once approved.
                </span>
              </div>
              <span className="font-mono text-[11px] font-medium text-amber-800 whitespace-nowrap shrink-0">
                Pending Review
              </span>
            </div>
          )}

          {bannerMsg && (
            <div
              className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-4 text-xs font-medium ${
                bannerMsg.type === 'error'
                  ? 'bg-red-50/70 border-red-200/80 text-red-800'
                  : 'bg-white border-black/[0.08] text-neutral-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    bannerMsg.type === 'error' ? 'bg-red-500' : 'bg-blue-600'
                  }`}
                />
                <span>{bannerMsg.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setBannerMsg(null)}
                className="text-neutral-500 hover:text-neutral-950 underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {loadingData ? (
            <div className="saas-surface rounded-xl p-12 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-neutral-500 mx-auto mb-3" />
              <p className="text-xs text-neutral-500">Loading HireMe workspace...</p>
            </div>
          ) : (
            <>
              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Unified 4-Column Hairline KPI Bar */}
                  <div className="saas-surface rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-black/[0.06]">
                    <div className="p-5">
                      <p className="text-[11px] font-medium text-neutral-500 uppercase tracking-wider">
                        Published Jobs
                      </p>
                      <p className="mt-2 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                        {activeJobsCount}
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-[11px] font-medium text-neutral-500 uppercase tracking-wider">
                        CVs in Selected Job
                      </p>
                      <p className="mt-2 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                        {applications.length}
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-[11px] font-medium text-neutral-500 uppercase tracking-wider">
                        AI Shortlisted
                      </p>
                      <p className="mt-2 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                        {shortlistedCount}
                      </p>
                    </div>
                    <div className="p-5">
                      <p className="text-[11px] font-medium text-neutral-500 uppercase tracking-wider">
                        Pending 24h Purge
                      </p>
                      <p className="mt-2 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                        {scheduledPurgeCount}
                      </p>
                    </div>
                  </div>

                  {/* Company Profile & Verification Summary Bar */}
                  <div className="saas-surface rounded-xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div className="flex-1 max-w-md">
                        <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                          Company Name (shown on social shares & candidate CV portal)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            maxLength={120}
                            value={companyNameInput}
                            onChange={(e) => setCompanyNameInput(e.target.value)}
                            className="saas-input"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveCompanyName()}
                            className="px-3.5 py-2 text-xs font-medium text-neutral-800 bg-neutral-100 hover:bg-neutral-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={seedingSample || isPendingReview}
                        onClick={() => void handleLoadSamplePipeline()}
                        className="px-3.5 py-2 text-xs font-medium text-neutral-700 bg-white border border-black/[0.1] rounded-lg hover:bg-neutral-50 hover:border-black/[0.18] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {seedingSample ? 'Loading sample...' : t(lang, 'loadSample')}
                      </button>
                    </div>

                    <div className="pt-3 border-t border-black/[0.05] flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-500">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1.5 font-medium text-neutral-800">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              profile?.verificationStatus === 'domain_verified'
                                ? 'bg-emerald-500'
                                : profile?.verificationStatus === 'website_verified'
                                  ? 'bg-blue-600'
                                  : profile?.verificationStatus === 'pending_review'
                                    ? 'bg-amber-500'
                                    : 'bg-neutral-400'
                            }`}
                          />
                          <span>
                            {profile?.verificationStatus === 'domain_verified'
                              ? 'Domain Verified'
                              : profile?.verificationStatus === 'website_verified'
                                ? 'Website Verified'
                                : profile?.verificationStatus === 'pending_review'
                                  ? 'Pending Review'
                                  : 'Verified Workspace'}
                          </span>
                        </span>
                        {profile?.country && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{profile.country}</span>
                          </>
                        )}
                        {profile?.industry && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{profile.industry}</span>
                          </>
                        )}
                        {profile?.companySize && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{profile.companySize} employees</span>
                          </>
                        )}
                      </div>

                      {profile?.companyWebsite && /^https?:\/\//i.test(profile.companyWebsite) && (
                        <a
                          href={profile.companyWebsite}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-neutral-600 hover:text-neutral-950 transition-colors"
                        >
                          <span className="truncate max-w-[220px]">
                            {profile.companyWebsite.replace(/^https?:\/\//i, '')}
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Jobs Ledger Table */}
                  <div className="saas-surface rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-black/[0.06] flex items-center justify-between gap-4">
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Your Hiring Pipelines
                      </h2>
                      <span className="text-xs text-neutral-400 font-mono tabular-nums">
                        {jobs.length} total
                      </span>
                    </div>

                    {jobs.length === 0 ? (
                      <div className="p-12 text-center">
                        <p className="text-sm font-medium text-neutral-900">No job posts yet</p>
                        <p className="mt-1 text-xs text-neutral-500 max-w-md mx-auto">
                          Create your first AI-written job post to share on Facebook, or load a sample hiring pipeline to test ranking immediately.
                        </p>
                        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setActiveTab('jobs')}
                            className="px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800"
                          >
                            {t(lang, 'createJob')}
                          </button>
                          <button
                            type="button"
                            disabled={seedingSample}
                            onClick={() => void handleLoadSamplePipeline()}
                            className="px-4 py-2 text-xs font-medium text-neutral-700 bg-white border border-black/[0.1] rounded-lg hover:bg-neutral-50"
                          >
                            {t(lang, 'loadSample')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-black/[0.06] text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                              <th className="py-2.5 px-5">Role & Department</th>
                              <th className="py-2.5 px-4">Status</th>
                              <th className="py-2.5 px-4">Share & CV Drop</th>
                              <th className="py-2.5 px-5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/[0.05] text-sm">
                            {jobs.map((job) => (
                              <tr key={job.id} className="group hover:bg-neutral-50/70 transition-colors">
                                <td className="py-3 px-5">
                                  <p className="font-medium text-neutral-950 text-[13px]">{job.title}</p>
                                  <p className="text-xs text-neutral-500 mt-0.5">
                                    {job.department} · {job.location} · {job.salaryRange}
                                  </p>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1.5 text-xs text-neutral-700">
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        job.status === 'published'
                                          ? 'bg-emerald-500'
                                          : job.status === 'completed'
                                            ? 'bg-amber-500'
                                            : 'bg-neutral-400'
                                      }`}
                                    />
                                    <span>
                                      {job.status === 'published'
                                        ? 'Published'
                                        : job.status === 'completed'
                                          ? '24h Purge'
                                          : job.status === 'purged'
                                            ? 'Purged'
                                            : 'Draft'}
                                    </span>
                                  </span>
                                </td>
                                <td className="py-3 px-4">
                                  {job.status === 'published' ? (
                                    <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
                                      <a
                                        href={getFacebookShareHref(job)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 hover:text-neutral-950 transition-colors whitespace-nowrap"
                                      >
                                        <Share2 className="w-3 h-3" />
                                        <span>Facebook</span>
                                      </a>
                                      <a
                                        href={getLinkedInShareHref(job)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="hover:text-neutral-950 transition-colors whitespace-nowrap"
                                      >
                                        LinkedIn
                                      </a>
                                      <a
                                        href={getXShareHref(job)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="hover:text-neutral-950 transition-colors whitespace-nowrap"
                                      >
                                        X
                                      </a>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void copyToClipboard(
                                            job.facebookPost || `${job.title} at ${job.companyName}\n${getApplyUrl(job.id)}`,
                                            `post-${job.id}`
                                          )
                                        }
                                        className="inline-flex items-center gap-1 hover:text-neutral-950 transition-colors whitespace-nowrap"
                                      >
                                        {copiedId === `post-${job.id}` ? (
                                          <Check className="w-3 h-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                        <span>{copiedId === `post-${job.id}` ? 'Post Copied' : 'Copy Post'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void copyToClipboard(getApplyUrl(job.id), `url-${job.id}`)}
                                        className="inline-flex items-center gap-1 hover:text-neutral-950 transition-colors whitespace-nowrap"
                                      >
                                        {copiedId === `url-${job.id}` ? (
                                          <Check className="w-3 h-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                        <span>{copiedId === `url-${job.id}` ? 'Copied' : t(lang, 'copyApplyLink')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onNavigate(`/apply/${job.id}`)}
                                        className="inline-flex items-center gap-1 hover:text-neutral-950 transition-colors whitespace-nowrap"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        <span>{t(lang, 'previewPortal')}</span>
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-neutral-400">Portal closed</span>
                                  )}
                                </td>
                                <td className="py-3 px-5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedJobId(job.id);
                                      setActiveTab('candidates');
                                    }}
                                    className="text-xs font-medium text-neutral-600 group-hover:text-neutral-950 hover:underline transition-colors"
                                  >
                                    Manage CVs →
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: AI JOB STUDIO & SOCIAL PUBLISHER */}
              {activeTab === 'jobs' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleGenerateJob}
                    className="lg:col-span-5 saas-surface rounded-xl p-6 space-y-4"
                  >
                    <div>
                      <h2 className="font-display text-base font-semibold text-neutral-950">
                        AI Job Post Studio
                      </h2>
                      <p className="mt-1 text-xs text-neutral-500 leading-relaxed">
                        Drafts structured role criteria for AI CV scoring plus ready-to-share social recruitment copy.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">Role Title *</label>
                      <input
                        type="text"
                        required
                        maxLength={140}
                        value={roleTitle}
                        onChange={(e) => setRoleTitle(e.target.value)}
                        placeholder="e.g. Senior React & Python Engineer"
                        className="saas-input"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">Department</label>
                        <input
                          type="text"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">Employment Type</label>
                        <select
                          value={employmentType}
                          onChange={(e) => setEmploymentType(e.target.value)}
                          className="saas-input"
                        >
                          <option>Full-time</option>
                          <option>Part-time</option>
                          <option>Contract</option>
                          <option>Internship</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">Location</label>
                        <input
                          type="text"
                          value={location}
                          onChange={(e) => setLocation(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">Experience</label>
                        <input
                          type="text"
                          value={experienceLevel}
                          onChange={(e) => setExperienceLevel(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">Salary Range</label>
                      <input
                        type="text"
                        value={salaryRange}
                        onChange={(e) => setSalaryRange(e.target.value)}
                        className="saas-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        Core Skills (comma separated)
                      </label>
                      <input
                        type="text"
                        value={skillsInput}
                        onChange={(e) => setSkillsInput(e.target.value)}
                        className="saas-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">Post Language</label>
                      <div className="flex items-center gap-1 p-0.5 bg-neutral-100 rounded-lg w-fit">
                        <button
                          type="button"
                          onClick={() => setJobLang('en')}
                          className={`px-3 py-1 text-xs font-medium rounded-md ${
                            jobLang === 'en' ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-600'
                          }`}
                        >
                          English
                        </button>
                        <button
                          type="button"
                          onClick={() => setJobLang('bn')}
                          className={`px-3 py-1 text-xs font-medium rounded-md ${
                            jobLang === 'bn' ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-600'
                          }`}
                        >
                          বাংলা (Bengali)
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        Extra Role Context (Optional)
                      </label>
                      <textarea
                        rows={3}
                        value={jobNotes}
                        onChange={(e) => setJobNotes(e.target.value)}
                        placeholder="Mention team size, perks, or key projects..."
                        className="saas-input"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={generatingJob || isPendingReview}
                      className="w-full py-2.5 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors disabled:opacity-50"
                    >
                      {generatingJob ? 'Generating with Python AI Agent...' : 'Generate Job & Social Post'}
                    </button>
                  </form>

                  {/* Preview & Publish Panel */}
                  <div className="lg:col-span-7 saas-surface rounded-xl p-6">
                    {!generatedDraft ? (
                      <div className="py-20 text-center max-w-md mx-auto">
                        <Briefcase className="w-7 h-7 text-neutral-300 mx-auto mb-3" />
                        <h3 className="font-display text-sm font-semibold text-neutral-900">
                          Ready to draft your next job post
                        </h3>
                        <p className="mt-1.5 text-xs text-neutral-500 leading-relaxed">
                          Fill in the role brief on the left and click Generate. You will get an editable job specification, skill weights for AI ranking, and ready-to-share copy.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-5">
                        <div className="flex items-center justify-between gap-4 pb-4 border-b border-black/[0.06]">
                          <div>
                            <h3 className="font-display text-base font-semibold text-neutral-950">{roleTitle}</h3>
                            <p className="text-xs text-neutral-500 mt-0.5">
                              {companyNameInput} · {location} · {salaryRange}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={publishingJob || isPendingReview}
                            onClick={() => void handlePublishJob()}
                            className="px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {publishingJob ? 'Publishing...' : 'Publish & Get Link'}
                          </button>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1">
                            Role Summary
                          </label>
                          <textarea
                            rows={3}
                            value={generatedDraft.summary}
                            onChange={(e) =>
                              setGeneratedDraft({ ...generatedDraft, summary: e.target.value })
                            }
                            className="saas-input"
                          />
                        </div>

                        <div>
                          <p className="text-xs font-medium text-neutral-600 mb-1.5">
                            Responsibilities ({generatedDraft.responsibilities.length})
                          </p>
                          <ul className="space-y-1.5 text-[13px] text-neutral-700 list-disc pl-5">
                            {generatedDraft.responsibilities.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <p className="text-xs font-medium text-neutral-600 mb-1">
                            Required Skills (used by AI CV Ranker)
                          </p>
                          <p className="text-xs font-mono text-neutral-800">
                            {generatedDraft.requiredSkills.join(' · ')}
                          </p>
                        </div>

                        <div className="pt-4 border-t border-black/[0.06]">
                          <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                            Social Share Post Copy (CV Drop URL auto-inserted on Publish)
                          </label>
                          <textarea
                            rows={6}
                            value={generatedDraft.facebookPost}
                            onChange={(e) =>
                              setGeneratedDraft({ ...generatedDraft, facebookPost: e.target.value })
                            }
                            className="saas-input leading-relaxed"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: CANDIDATES & AI SHORTLIST RANKING */}
              {activeTab === 'candidates' && (
                <div className="space-y-5">
                  {!selectedJob ? (
                    <div className="saas-surface rounded-xl p-12 text-center">
                      <p className="text-sm font-medium text-neutral-900">Select or create a job first</p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('jobs')}
                        className="mt-4 px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg"
                      >
                        Go to AI Job Studio
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Job Action Toolbar */}
                      <div className="saas-surface rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="min-w-0">
                          <h2 className="font-display text-base font-semibold text-neutral-950 truncate">
                            {selectedJob.title}
                          </h2>
                          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-neutral-500">
                            <span className="font-mono tabular-nums">{applications.length} CVs</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">Skills: {selectedJob.requiredSkills.slice(0, 5).join(', ')}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {selectedJob.status === 'published' && (
                            <>
                              <a
                                href={getFacebookShareHref(selectedJob)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-black/[0.09] rounded-lg hover:bg-neutral-50 whitespace-nowrap"
                              >
                                <Share2 className="w-3 h-3" />
                                <span>Facebook</span>
                              </a>
                              <a
                                href={getLinkedInShareHref(selectedJob)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-black/[0.09] rounded-lg hover:bg-neutral-50 whitespace-nowrap"
                              >
                                <span>LinkedIn</span>
                              </a>
                              <a
                                href={getXShareHref(selectedJob)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-black/[0.09] rounded-lg hover:bg-neutral-50 whitespace-nowrap"
                              >
                                <span>X</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => onNavigate(`/apply/${selectedJob.id}`)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-700 bg-white border border-black/[0.09] rounded-lg hover:bg-neutral-50 whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{t(lang, 'previewPortal')}</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={screeningLoading || applications.length === 0}
                            onClick={() => void handleRunAiScreening()}
                            className="px-3.5 py-1.5 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-40 whitespace-nowrap"
                          >
                            {screeningLoading ? 'AI Ranking in progress...' : t(lang, 'rankWithAi')}
                          </button>
                        </div>
                      </div>

                      {/* 1-Click Bulk Mock Interview Scheduler */}
                      {applications.length > 0 && (
                        <div className="saas-surface rounded-xl px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="text-xs">
                            <p className="font-medium text-neutral-900">
                              1-Click Bulk Mock Exam & Invite ({shortlistedPendingMock.length} shortlisted ready)
                            </p>
                            <p className="text-neutral-500 mt-0.5">
                              Create chat-based mock interviews for all shortlisted candidates and prepare/send exam links.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <select
                              value={mockScheduleMode}
                              onChange={(e) => setMockScheduleMode(e.target.value as 'now' | '2h' | 'custom')}
                              aria-label="Mock interview start schedule"
                              className="rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-800"
                            >
                              <option value="now">Start Immediately</option>
                              <option value="2h">Lock for +2 Hours</option>
                              <option value="custom">Custom Start Time</option>
                            </select>
                            {mockScheduleMode === 'custom' && (
                              <input
                                type="datetime-local"
                                value={mockCustomTime}
                                onChange={(e) => setMockCustomTime(e.target.value)}
                                className="rounded-lg border border-black/[0.1] px-2.5 py-1.5 text-xs"
                              />
                            )}
                            <button
                              type="button"
                              disabled={bulkCreatingMocks || shortlistedPendingMock.length === 0}
                              onClick={() => void handleBulkCreateMockInterviews()}
                              className="px-3 py-1.5 text-xs font-medium text-neutral-900 bg-neutral-100 hover:bg-neutral-200 rounded-lg disabled:opacity-40 whitespace-nowrap transition-colors"
                            >
                              {bulkCreatingMocks
                                ? 'Creating Exams...'
                                : `Send Mock Exams (${shortlistedPendingMock.length})`}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Search & Status Filters */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-sm">
                          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search candidate name, email, or skill..."
                            className="saas-input pl-8 py-1.5 text-xs"
                          />
                        </div>

                        <div className="flex items-center gap-1 p-0.5 bg-neutral-200/60 rounded-lg overflow-x-auto">
                          {(
                            [
                              ['all', 'All'],
                              ['shortlisted', 'Shortlisted'],
                              ['interview_sent', 'Mock Sent'],
                              ['invited_main', 'Invited Main'],
                            ] as const
                          ).map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setStatusFilter(val)}
                              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                statusFilter === val
                                  ? 'bg-white text-neutral-950 shadow-2xs'
                                  : 'text-neutral-600 hover:text-neutral-950'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* High-Density Candidate Data Grid */}
                      <div className="saas-surface rounded-xl overflow-hidden">
                        {loadingApps ? (
                          <div className="p-8 text-center text-xs text-neutral-500">Loading CVs...</div>
                        ) : filteredApplications.length === 0 ? (
                          <div className="p-12 text-center">
                            <p className="text-sm font-medium text-neutral-900">No CVs received yet</p>
                            <p className="mt-1 text-xs text-neutral-500">
                              Share your social post or open the Candidate CV Drop Page to submit resumes.
                            </p>
                            {selectedJob.status === 'published' && (
                              <button
                                type="button"
                                onClick={() => onNavigate(`/apply/${selectedJob.id}`)}
                                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg"
                              >
                                Open Public CV Drop Page
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="border-b border-black/[0.06] text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                                  <th className="py-2.5 px-4">Rank</th>
                                  <th className="py-2.5 px-4">Candidate</th>
                                  <th className="py-2.5 px-4 text-right">AI Match</th>
                                  <th className="py-2.5 px-4 text-right">Mock / Integrity</th>
                                  <th className="py-2.5 px-4">Status</th>
                                  <th className="py-2.5 px-4 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-black/[0.05] text-sm">
                                {filteredApplications.map((app) => (
                                  <tr key={app.id} className="group hover:bg-neutral-50/70 transition-colors">
                                    <td className="py-3 px-4 font-mono text-xs font-medium text-neutral-500 tabular-nums">
                                      {app.aiRank > 0 ? `#${app.aiRank}` : '—'}
                                    </td>
                                    <td className="py-3 px-4">
                                      <button
                                        type="button"
                                        onClick={() => setInspectedApp(app)}
                                        className="font-medium text-[13px] text-neutral-950 hover:text-blue-600 text-left transition-colors"
                                      >
                                        {app.fullName}
                                      </button>
                                      <p className="text-xs text-neutral-500 mt-0.5">
                                        {app.yearsExperience} yrs · {app.skills.slice(0, 4).join(', ')}
                                      </p>
                                    </td>
                                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                                      <span
                                        className={`font-semibold ${
                                          app.aiScore >= 75
                                            ? 'text-emerald-700'
                                            : app.aiScore >= 50
                                              ? 'text-amber-700'
                                              : 'text-neutral-500'
                                        }`}
                                      >
                                        {app.aiScore > 0 ? `${app.aiScore}%` : 'Pending'}
                                      </span>
                                    </td>
                                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-neutral-600">
                                      {app.mockScore > 0
                                        ? `${app.mockScore}% / ${app.integrityScore}%`
                                        : app.interviewId
                                          ? 'Link Sent'
                                          : '—'}
                                    </td>
                                    <td className="py-3 px-4 whitespace-nowrap text-xs text-neutral-700">
                                      <span className="inline-flex items-center gap-1.5">
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full ${
                                            app.status === 'invited_main' || app.status === 'shortlisted'
                                              ? 'bg-emerald-500'
                                              : app.status === 'interview_sent'
                                                ? 'bg-blue-500'
                                                : app.status === 'rejected'
                                                  ? 'bg-red-500'
                                                  : 'bg-neutral-400'
                                          }`}
                                        />
                                        <span className="capitalize">{app.status.replace('_', ' ')}</span>
                                      </span>
                                    </td>
                                    <td className="py-3 px-4 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-3 text-xs text-neutral-500">
                                        <button
                                          type="button"
                                          onClick={() => setInspectedApp(app)}
                                          className="group-hover:text-neutral-950 hover:underline transition-colors"
                                        >
                                          Inspect CV
                                        </button>
                                        {!app.interviewId ? (
                                          <button
                                            type="button"
                                            disabled={creatingInterviewFor === app.id}
                                            onClick={() => void handleCreateMockInterview(app)}
                                            className="font-medium text-neutral-800 hover:text-neutral-950 hover:underline disabled:opacity-50"
                                          >
                                            {creatingInterviewFor === app.id ? 'Creating...' : 'Send Mock Exam'}
                                          </button>
                                        ) : (
                                          (() => {
                                            const linkedInt = interviews.find((i) => i.id === app.interviewId);
                                            return (
                                              <>
                                                {linkedInt?.aiReport && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setSelectedInterviewReport(linkedInt);
                                                      setActiveTab('interviews');
                                                    }}
                                                    className="font-medium text-neutral-900 hover:underline"
                                                  >
                                                    Report
                                                  </button>
                                                )}
                                                {linkedInt?.status === 'submitted' && !linkedInt.aiReport && (
                                                  <button
                                                    type="button"
                                                    disabled={evaluatingInterviewId === linkedInt.id}
                                                    onClick={() => void handleEvaluateInterview(linkedInt)}
                                                    className="font-medium text-blue-600 hover:underline disabled:opacity-50"
                                                  >
                                                    {evaluatingInterviewId === linkedInt.id ? 'Grading...' : 'Grade Exam'}
                                                  </button>
                                                )}
                                                <button
                                                  type="button"
                                                  onClick={() => onNavigate(`/interview/${app.interviewId}`)}
                                                  className="hover:text-neutral-950 hover:underline"
                                                >
                                                  Open Exam
                                                </button>
                                              </>
                                            );
                                          })()
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 4: MOCK INTERVIEWS & PROCTORING SECURITY REPORTS */}
              {activeTab === 'interviews' && (
                <div className="space-y-6">
                  <div className="saas-surface rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between gap-4">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          AI Mock Interviews & Security Proctoring
                        </h2>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          Each shortlisted candidate receives an isolated exam link. Run AI evaluation once submitted to view proctoring integrity reports.
                        </p>
                      </div>
                      <span className="font-mono text-xs text-neutral-400 tabular-nums shrink-0">
                        {jobInterviews.length} sessions
                      </span>
                    </div>

                    {jobInterviews.length === 0 ? (
                      <div className="p-12 text-center">
                        <p className="text-sm font-medium text-neutral-900">No mock interviews created yet</p>
                        <p className="mt-1 text-xs text-neutral-500">
                          Go to Applicants & Ranking and click "Send Mock Exam" on any shortlisted candidate.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-black/[0.06] text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                              <th className="py-2.5 px-5">Candidate & Role</th>
                              <th className="py-2.5 px-4">Exam Status</th>
                              <th className="py-2.5 px-4 text-right">Overall / Integrity</th>
                              <th className="py-2.5 px-4">Security Telemetry</th>
                              <th className="py-2.5 px-5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/[0.05] text-sm">
                            {jobInterviews.map((item) => (
                              <tr key={item.id} className="group hover:bg-neutral-50/70 transition-colors">
                                <td className="py-3 px-5">
                                  <p className="font-medium text-neutral-950 text-[13px]">{item.candidateFirstName}</p>
                                  <p className="text-xs text-neutral-500">{item.jobTitle}</p>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap text-xs text-neutral-700">
                                  <span className="inline-flex items-center gap-1.5">
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        item.status === 'evaluated'
                                          ? 'bg-emerald-500'
                                          : item.status === 'submitted'
                                            ? 'bg-blue-500'
                                            : 'bg-amber-500'
                                      }`}
                                    />
                                    <span className="capitalize">{item.status.replace('_', ' ')}</span>
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                                  {item.aiReport ? (
                                    <span className="font-semibold text-neutral-950">
                                      {item.aiReport.overallScore}% / {item.aiReport.integrityScore}%
                                    </span>
                                  ) : (
                                    <span className="text-neutral-400">Pending</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-xs text-neutral-500 font-mono tabular-nums">
                                  Tabs: {item.securityTelemetry?.tabSwitches || 0} · Paste:{' '}
                                  {item.securityTelemetry?.pasteAttempts || 0} · FS:{' '}
                                  {item.securityTelemetry?.fullscreenExits || 0} · Reload:{' '}
                                  {item.securityTelemetry?.pageReloads || 0}
                                </td>
                                <td className="py-3 px-5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-3 text-xs text-neutral-500">
                                    <button
                                      type="button"
                                      onClick={() => void copyToClipboard(getInterviewUrl(item.id), `int-${item.id}`)}
                                      className="hover:text-neutral-950 transition-colors"
                                    >
                                      {copiedId === `int-${item.id}` ? 'Copied Link' : 'Copy Exam URL'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onNavigate(`/interview/${item.id}`)}
                                      className="hover:text-neutral-950 hover:underline transition-colors"
                                    >
                                      Open Exam
                                    </button>
                                    {item.status === 'submitted' && (
                                      <button
                                        type="button"
                                        disabled={evaluatingInterviewId === item.id}
                                        onClick={() => void handleEvaluateInterview(item)}
                                        className="px-2.5 py-1 font-medium text-white bg-neutral-950 rounded-md hover:bg-neutral-800 disabled:opacity-50"
                                      >
                                        {evaluatingInterviewId === item.id ? 'Grading...' : 'Run AI Report'}
                                      </button>
                                    )}
                                    {item.aiReport && (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedInterviewReport(item)}
                                        className="font-medium text-neutral-950 hover:underline"
                                      >
                                        View Report →
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Mock Interview Email Invite Previews */}
                  {mockInviteResults.length > 0 && (
                    <div className="saas-surface rounded-xl p-5 space-y-3">
                      <h3 className="font-display text-sm font-semibold text-neutral-950">
                        Mock Exam Invite Dispatch ({mockInviteResults.length})
                      </h3>
                      {mockInviteResults.map((res) => (
                        <div
                          key={res.candidateId || res.email}
                          className="pt-3 border-t border-black/[0.06] first:border-t-0 first:pt-0 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-neutral-900 truncate">
                              {res.fullName} ({res.email})
                            </p>
                            <p className="text-neutral-500 truncate">{res.subject}</p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span
                              className={`font-medium ${
                                res.status === 'sent_smtp'
                                  ? 'text-emerald-700'
                                  : res.status === 'queued_ready'
                                    ? 'text-blue-600'
                                    : 'text-red-700'
                              }`}
                            >
                              {res.status === 'sent_smtp'
                                ? 'Sent via SMTP'
                                : res.status === 'queued_ready'
                                  ? 'Ready to Mail'
                                  : 'Failed'}
                            </span>
                            <a
                              href={`mailto:${encodeURIComponent(res.email)}?subject=${encodeURIComponent(res.subject)}&body=${encodeURIComponent(res.bodyPreview)}`}
                              className="font-medium text-neutral-900 underline"
                            >
                              Open Mail
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: TOP-N MAIN INTERVIEW MAILER */}
              {activeTab === 'mailer' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleDispatchTopN}
                    className="lg:col-span-5 saas-surface rounded-xl p-6 space-y-4"
                  >
                    <div>
                      <h2 className="font-display text-base font-semibold text-neutral-950">
                        Top-N Main Interview Mailer
                      </h2>
                      <p className="mt-1 text-xs text-neutral-500">
                        Choose how many top-ranked candidates (e.g., Top 5 or Top 10) to invite to the main interview.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                        Select Top N Candidates
                      </label>
                      <div className="flex items-center gap-2">
                        {[3, 5, 10].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setTopN(preset)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-lg border font-mono tabular-nums transition-colors ${
                              topN === preset
                                ? 'bg-neutral-950 text-white border-neutral-950'
                                : 'bg-white text-neutral-700 border-black/[0.1] hover:bg-neutral-50'
                            }`}
                          >
                            Top {preset}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={topN}
                          onChange={(e) => setTopN(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                          className="w-20 saas-input py-1.5 text-xs font-mono tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">Interview Date</label>
                        <input
                          type="date"
                          required
                          value={interviewDate}
                          onChange={(e) => setInterviewDate(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-600 mb-1">Time</label>
                        <input
                          type="text"
                          required
                          value={interviewTime}
                          onChange={(e) => setInterviewTime(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        Meeting Link or Office Venue
                      </label>
                      <input
                        type="text"
                        value={meetingLink}
                        onChange={(e) => setMeetingLink(e.target.value)}
                        className="saas-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-600 mb-1">
                        Additional Instructions
                      </label>
                      <textarea
                        rows={3}
                        value={customMessage}
                        onChange={(e) => setCustomMessage(e.target.value)}
                        className="saas-input"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={dispatchingEmails || rankedForMailer.length === 0 || !selectedJob}
                      className="w-full py-2.5 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-40 transition-colors"
                    >
                      {dispatchingEmails
                        ? 'Dispatching Invitations...'
                        : `Send Main Interview Invite to Top ${rankedForMailer.length}`}
                    </button>
                  </form>

                  <div className="lg:col-span-7 space-y-6">
                    {/* Selected Top-N Preview */}
                    <div className="saas-surface rounded-xl overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-black/[0.06] flex items-center justify-between">
                        <h3 className="font-display text-sm font-semibold text-neutral-950">
                          Auto-Selected Top {rankedForMailer.length} Candidates
                        </h3>
                        <span className="text-xs text-neutral-400">Ranked by AI CV + Mock Score</span>
                      </div>
                      {rankedForMailer.length === 0 ? (
                        <div className="p-8 text-center text-xs text-neutral-500">
                          No eligible candidates in this job yet.
                        </div>
                      ) : (
                        <div className="divide-y divide-black/[0.05]">
                          {rankedForMailer.map((cand, idx) => (
                            <div key={cand.id} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                              <div>
                                <p className="font-medium text-neutral-950 text-[13px]">
                                  <span className="font-mono text-xs text-neutral-400 mr-2 tabular-nums">
                                    #{idx + 1}
                                  </span>
                                  {cand.fullName}
                                </p>
                                <p className="text-xs text-neutral-500">{cand.email}</p>
                              </div>
                              <div className="text-right font-mono text-xs tabular-nums text-neutral-600">
                                CV {cand.aiScore}% {cand.mockScore > 0 ? `· Exam ${cand.mockScore}%` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Dispatch Output */}
                    {lastDispatchResults.length > 0 && (
                      <div className="saas-surface rounded-xl p-5 space-y-3">
                        <h3 className="font-display text-sm font-semibold text-neutral-950">
                          Latest Dispatch Batch
                        </h3>
                        {lastDispatchResults.map((res) => (
                          <div
                            key={res.candidateId || res.email}
                            className="pt-3 border-t border-black/[0.06] first:border-t-0 first:pt-0 flex items-center justify-between gap-4 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-neutral-900 truncate">
                                {res.fullName} ({res.email})
                              </p>
                              <p className="text-neutral-500 truncate">{res.subject}</p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span
                                className={`font-medium ${
                                  res.status === 'sent_smtp'
                                    ? 'text-emerald-700'
                                    : res.status === 'queued_ready'
                                      ? 'text-blue-600'
                                      : 'text-red-700'
                                }`}
                              >
                                {res.status === 'sent_smtp'
                                  ? 'Sent via SMTP'
                                  : res.status === 'queued_ready'
                                    ? 'Ready to Mail'
                                    : 'Failed'}
                              </span>
                              <a
                                href={`mailto:${encodeURIComponent(res.email)}?subject=${encodeURIComponent(res.subject)}&body=${encodeURIComponent(res.bodyPreview)}`}
                                className="font-medium text-neutral-900 underline"
                              >
                                Open Mail
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Non-Selected Candidate Feedback Mailer */}
                    <div className="saas-surface rounded-xl p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm font-semibold text-neutral-950">
                            Non-Selected Candidate Feedback ({nonSelectedForFeedback.length})
                          </h3>
                          <p className="text-xs text-neutral-500 mt-0.5">
                            Send polite score & missing-skill feedback so rejected candidates know why they were not selected.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={feedbackDispatching || nonSelectedForFeedback.length === 0 || !selectedJob}
                          onClick={() => void handleDispatchFeedback()}
                          className="px-3.5 py-2 text-xs font-medium text-neutral-900 bg-neutral-100 hover:bg-neutral-200 rounded-lg disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
                        >
                          {feedbackDispatching
                            ? 'Preparing Feedback...'
                            : `Send Feedback (${nonSelectedForFeedback.length})`}
                        </button>
                      </div>

                      {nonSelectedForFeedback.length > 0 && (
                        <>
                          <input
                            type="text"
                            value={feedbackCustomMessage}
                            onChange={(e) => setFeedbackCustomMessage(e.target.value)}
                            placeholder="Optional closing encouragement message for non-selected candidates..."
                            className="saas-input text-xs"
                          />
                          <div className="divide-y divide-black/[0.05] border border-black/[0.07] rounded-lg max-h-48 overflow-y-auto">
                            {nonSelectedForFeedback.map((cand) => (
                              <div key={cand.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                                <div className="min-w-0">
                                  <p className="font-medium text-neutral-900 truncate">{cand.fullName}</p>
                                  <p className="text-neutral-500 truncate">
                                    Missing: {cand.missingSkills?.slice(0, 3).join(', ') || 'Role alignment gap'}
                                  </p>
                                </div>
                                <span className="font-mono text-neutral-500 shrink-0 tabular-nums">
                                  CV {cand.aiScore}%{cand.mockScore > 0 ? ` · Exam ${cand.mockScore}%` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      )}

                      {feedbackResults.length > 0 && (
                        <div className="pt-3 border-t border-black/[0.06] space-y-2">
                          <p className="text-xs font-medium text-neutral-600">Feedback Email Batch</p>
                          {feedbackResults.map((res) => (
                            <div
                              key={res.candidateId || res.email}
                              className="flex items-center justify-between gap-4 text-xs py-1"
                            >
                              <span className="text-neutral-800 truncate">
                                {res.fullName} ({res.email})
                              </span>
                              <div className="flex items-center gap-3 shrink-0">
                                <span
                                  className={`font-medium ${
                                    res.status === 'sent_smtp'
                                      ? 'text-emerald-700'
                                      : res.status === 'queued_ready'
                                        ? 'text-blue-600'
                                        : 'text-red-700'
                                  }`}
                                >
                                  {res.status === 'sent_smtp'
                                    ? 'Sent via SMTP'
                                    : res.status === 'queued_ready'
                                      ? 'Ready to Mail'
                                      : 'Failed'}
                                </span>
                                <a
                                  href={`mailto:${encodeURIComponent(res.email)}?subject=${encodeURIComponent(res.subject)}&body=${encodeURIComponent(res.bodyPreview)}`}
                                  className="font-medium text-neutral-900 underline"
                                >
                                  Open Mail
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Audit History */}
                    {dispatches.length > 0 && (
                      <div className="saas-surface rounded-xl p-5">
                        <h3 className="font-display text-sm font-semibold text-neutral-950 mb-3">
                          Email Dispatch Audit Log
                        </h3>
                        <div className="divide-y divide-black/[0.05] text-xs">
                          {dispatches.slice(0, 6).map((d) => (
                            <div key={d.id} className="py-2.5 flex items-center justify-between gap-4">
                              <div>
                                <p className="font-medium text-neutral-900">{d.jobTitle}</p>
                                <p className="text-neutral-500">
                                  Top {d.topN} · {d.interviewDate} at {d.interviewTime}
                                </p>
                              </div>
                              <span className="font-mono text-neutral-600 tabular-nums">
                                {d.recipientCount} invited
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 6: 24-HOUR AUTO-PURGE & COMPACT HIRING HISTORY */}
              {activeTab === 'retention' && (
                <div className="space-y-6">
                  <div className="saas-surface rounded-xl p-6">
                    <h2 className="font-display text-base font-semibold text-neutral-950">
                      Hiring Completion & 24-Hour Automatic Data Purge
                    </h2>
                    <p className="mt-1 text-xs text-neutral-500 max-w-2xl leading-relaxed">
                      When you finish a hiring round, HireMe stores a compact permanent history summary and automatically purges all raw CVs and mock interview payloads after 24 hours to safeguard candidate privacy.
                    </p>

                    <div className="mt-6 divide-y divide-black/[0.06] border-t border-black/[0.06]">
                      {jobs.filter((j) => j.status === 'published' || j.status === 'completed').length === 0 ? (
                        <p className="py-6 text-xs text-neutral-500">
                          No active or scheduled-purge jobs right now.
                        </p>
                      ) : (
                        jobs
                          .filter((j) => j.status === 'published' || j.status === 'completed')
                          .map((job) => {
                            const purgeMs = job.purgeAfterAt?.toMillis?.() || 0;
                            return (
                              <div
                                key={job.id}
                                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                              >
                                <div>
                                  <p className="font-medium text-neutral-950 text-sm">{job.title}</p>
                                  <p className="text-xs text-neutral-500 mt-0.5">
                                    {job.status === 'published' ? (
                                      'Hiring currently active'
                                    ) : (
                                      <span className="font-mono text-amber-700 font-medium tabular-nums">
                                        Auto-purge countdown: {formatCountdown(purgeMs, nowTick)}
                                      </span>
                                    )}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  {job.status === 'published' ? (
                                    <button
                                      type="button"
                                      disabled={retentionBusyJobId === job.id}
                                      onClick={() => void handleCompleteHiringProcess(job)}
                                      className="px-4 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      {retentionBusyJobId === job.id
                                        ? 'Closing...'
                                        : t(lang, 'completeHiring')}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={retentionBusyJobId === job.id}
                                      onClick={() => void executePurgeForJob(job)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50/80 border border-red-200/80 rounded-lg hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>
                                        {retentionBusyJobId === job.id ? 'Purging...' : t(lang, 'purgeNow')}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                      )}
                    </div>
                  </div>

                  {/* Compact Permanent History Archive */}
                  <div className="saas-surface rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-black/[0.06] flex items-center justify-between">
                      <h3 className="font-display text-sm font-semibold text-neutral-950">
                        Permanent Compact Hiring History
                      </h3>
                      <span className="font-mono text-xs text-neutral-400 tabular-nums">
                        {histories.length} archived
                      </span>
                    </div>
                    {histories.length === 0 ? (
                      <div className="p-8 text-center text-xs text-neutral-500">
                        Completed hiring summaries will appear here once you close a role.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-black/[0.06] text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                              <th className="py-2.5 px-5">Role</th>
                              <th className="py-2.5 px-4 text-right">CVs / Shortlisted / Invited</th>
                              <th className="py-2.5 px-4">Invited Top Candidates</th>
                              <th className="py-2.5 px-5 text-right">Data Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-black/[0.05] text-xs">
                            {histories.map((h) => (
                              <tr key={h.id} className="hover:bg-neutral-50/70">
                                <td className="py-3 px-5">
                                  <p className="font-medium text-neutral-950 text-[13px]">{h.jobTitle}</p>
                                  <p className="text-neutral-500">{h.department}</p>
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700">
                                  {h.totalApplicants} / {h.shortlistedCount} / {h.invitedTopCount}
                                </td>
                                <td className="py-3 px-4 text-neutral-600">
                                  {h.invitedCandidateNames.length > 0
                                    ? h.invitedCandidateNames.join(', ')
                                    : 'No main invites recorded'}
                                </td>
                                <td className="py-3 px-5 text-right whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1.5 text-neutral-700">
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        h.retentionStatus === 'purged' ? 'bg-emerald-500' : 'bg-amber-500'
                                      }`}
                                    />
                                    <span>
                                      {h.retentionStatus === 'purged'
                                        ? 'CVs Purged (Summary Kept)'
                                        : '24h Timer Running'}
                                    </span>
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* SLIDE-OVER INSPECTOR DRAWER: CANDIDATE CV DOSSIER */}
      {inspectedApp && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-black/20 backdrop-blur-[1px]"
            onClick={() => setInspectedApp(null)}
          />
          <aside className="relative z-10 w-full max-w-xl bg-white h-full border-l border-black/[0.08] shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-black/[0.06] flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                  Candidate CV Dossier
                </p>
                <h3 className="font-display text-lg font-semibold text-neutral-950 truncate mt-0.5">
                  {inspectedApp.fullName}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {inspectedApp.email} · {inspectedApp.phone || 'No phone'} ·{' '}
                  {inspectedApp.yearsExperience} yrs · {inspectedApp.education || 'Education N/A'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedApp(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-900 rounded-md"
                aria-label="Close CV inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {inspectedApp.aiScore > 0 && (
                <div className="grid grid-cols-3 divide-x divide-black/[0.06] border border-black/[0.07] rounded-xl bg-[#FAFAFA]">
                  <div className="p-4">
                    <p className="text-[11px] text-neutral-500">Overall AI Match</p>
                    <p className="font-mono text-xl font-semibold text-neutral-950 tabular-nums mt-1">
                      {inspectedApp.aiScore}%
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-[11px] text-neutral-500">Skills / Scope</p>
                    <p className="font-mono text-sm font-semibold text-neutral-900 tabular-nums mt-1.5">
                      {inspectedApp.skillMatchScore}% · {inspectedApp.responsibilityMatchScore}%
                    </p>
                  </div>
                  <div className="p-4">
                    <p className="text-[11px] text-neutral-500">Status</p>
                    <p className="text-xs font-medium text-neutral-900 capitalize mt-1.5">
                      {inspectedApp.status.replace('_', ' ')}
                    </p>
                  </div>
                </div>
              )}

              {inspectedApp.aiScore > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="font-medium text-neutral-600 mb-1">Matched Skills</p>
                    <p className="text-emerald-700 leading-relaxed">
                      {inspectedApp.matchedSkills.join(', ') || 'None detected'}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-neutral-600 mb-1">Missing Skills</p>
                    <p className="text-amber-700 leading-relaxed">
                      {inspectedApp.missingSkills.join(', ') || 'None missing'}
                    </p>
                  </div>
                </div>
              )}

              {inspectedApp.aiReasoning && (
                <div>
                  <p className="text-xs font-medium text-neutral-600 mb-1">AI Screening Assessment</p>
                  <p className="text-[13px] text-neutral-700 leading-relaxed">{inspectedApp.aiReasoning}</p>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-neutral-600 mb-1.5">
                  Extracted CV Content ({inspectedApp.cvFileName})
                </p>
                <pre className="text-xs text-neutral-700 bg-[#FAFAFA] border border-black/[0.07] rounded-lg p-4 whitespace-pre-wrap font-sans leading-relaxed">
                  {inspectedApp.cvText || inspectedApp.summary}
                </pre>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-black/[0.06] bg-[#FAFAFA] flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleUpdateAppStatus(inspectedApp, 'shortlisted')}
                className="px-3.5 py-2 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800"
              >
                Shortlist Candidate
              </button>
              <button
                type="button"
                onClick={() => void handleUpdateAppStatus(inspectedApp, 'rejected')}
                className="px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50"
              >
                Mark Not Selected
              </button>
              {!inspectedApp.interviewId && (
                <button
                  type="button"
                  disabled={creatingInterviewFor === inspectedApp.id}
                  onClick={() => void handleCreateMockInterview(inspectedApp)}
                  className="px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-black/[0.1] rounded-lg hover:bg-neutral-100"
                >
                  {creatingInterviewFor === inspectedApp.id ? 'Generating...' : 'Generate Mock Exam'}
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* SLIDE-OVER INSPECTOR DRAWER: AI EXAM & PROCTORING REPORT */}
      {selectedInterviewReport?.aiReport && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-black/20 backdrop-blur-[1px]"
            onClick={() => setSelectedInterviewReport(null)}
          />
          <aside className="relative z-10 w-full max-w-2xl bg-white h-full border-l border-black/[0.08] shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-black/[0.06] flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-blue-600">
                  AI Exam & Proctoring Report
                </p>
                <h3 className="font-display text-lg font-semibold text-neutral-950 truncate mt-0.5">
                  {selectedInterviewReport.candidateFirstName} — {selectedInterviewReport.aiReport.verdict}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {selectedInterviewReport.jobTitle} · Risk Assessment:{' '}
                  <span
                    className={
                      selectedInterviewReport.aiReport.riskLevel === 'Low Risk'
                        ? 'text-emerald-700 font-medium'
                        : selectedInterviewReport.aiReport.riskLevel === 'Moderate Risk'
                          ? 'text-amber-700 font-medium'
                          : 'text-red-700 font-medium'
                    }
                  >
                    {selectedInterviewReport.aiReport.riskLevel}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInterviewReport(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-900 rounded-md"
                aria-label="Close proctoring report"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06] border border-black/[0.07] rounded-xl bg-[#FAFAFA]">
                <div className="p-4">
                  <p className="text-[11px] text-neutral-500">Overall</p>
                  <p className="font-mono text-xl font-semibold text-neutral-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.overallScore}%
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-[11px] text-neutral-500">Technical</p>
                  <p className="font-mono text-xl font-semibold text-neutral-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.technicalScore}%
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-[11px] text-neutral-500">Communication</p>
                  <p className="font-mono text-xl font-semibold text-neutral-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.communicationScore}%
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-[11px] text-neutral-500">Integrity</p>
                  <p className="font-mono text-xl font-semibold text-emerald-700 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.integrityScore}%
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-neutral-600 mb-1">Executive Summary</p>
                <p className="text-[13px] text-neutral-700 leading-relaxed">
                  {selectedInterviewReport.aiReport.summary}
                </p>
              </div>

              {selectedInterviewReport.aiReport.securityFlags.length > 0 && (
                <div className="pt-4 border-t border-black/[0.06]">
                  <p className="text-xs font-medium text-red-700 mb-2">Security Flags Logged</p>
                  <ul className="space-y-1 text-xs text-red-800 list-disc pl-5">
                    {selectedInterviewReport.aiReport.securityFlags.map((flag, idx) => (
                      <li key={idx}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-4 border-t border-black/[0.06] space-y-4">
                <p className="text-xs font-medium text-neutral-600">Question-by-Question Grading</p>
                {selectedInterviewReport.aiReport.questionBreakdown.map((qb, i) => {
                  const qObj = selectedInterviewReport.questions.find((q) => q.id === qb.questionId);
                  const aObj = selectedInterviewReport.answers.find((a) => a.questionId === qb.questionId);
                  return (
                    <div key={qb.questionId || i} className="pt-3 border-t border-black/[0.05] first:border-t-0 first:pt-0">
                      <div className="flex items-center justify-between gap-4">
                        <p className="text-[13px] font-medium text-neutral-950">
                          Q{i + 1}{aObj?.isFollowUp ? ' (Follow-up)' : ''}. {aObj?.questionText || qObj?.question || qb.questionId}
                        </p>
                        <span className="font-mono text-xs font-semibold text-neutral-900 tabular-nums shrink-0">
                          {qb.score}/100
                        </span>
                      </div>
                      {aObj?.answerText && (
                        <p className="mt-1.5 text-xs text-neutral-500 bg-[#FAFAFA] border border-black/[0.05] rounded-md px-3 py-2">
                          Answer: {aObj.answerText.slice(0, 260)}
                          {aObj.answerText.length > 260 ? '...' : ''}
                        </p>
                      )}
                      <p className="mt-1.5 text-xs text-neutral-600">{qb.feedback}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* CMD+K QUICK JUMP COMMAND PALETTE */}
      {commandOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4">
          <div
            className="fixed inset-0 bg-black/25 backdrop-blur-[1px]"
            onClick={() => setCommandOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg bg-white border border-black/[0.1] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-black/[0.06]">
              <Search className="w-4 h-4 text-neutral-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="Jump to view, hiring pipeline, or candidate..."
                className="w-full text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none bg-transparent"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="text-[11px] font-mono text-neutral-400 px-1.5 py-0.5 border border-black/[0.08] rounded"
              >
                ESC
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-3 text-xs">
              {cmdMatches.views.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                    Workspace Views
                  </p>
                  {cmdMatches.views.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.key);
                          setCommandOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 text-left"
                      >
                        <Icon className="w-3.5 h-3.5 text-neutral-400" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {cmdMatches.jobMatches.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                    Job Pipelines
                  </p>
                  {cmdMatches.jobMatches.map((j) => (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => {
                        setSelectedJobId(j.id);
                        setActiveTab('candidates');
                        setCommandOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 text-left"
                    >
                      <span className="truncate font-medium">{j.title}</span>
                      <span className="text-[11px] font-mono text-neutral-400 shrink-0">{j.status}</span>
                    </button>
                  ))}
                </div>
              )}

              {cmdMatches.appMatches.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                    Candidates in Selected Role
                  </p>
                  {cmdMatches.appMatches.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setActiveTab('candidates');
                        setInspectedApp(a);
                        setCommandOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 text-left"
                    >
                      <span className="truncate font-medium">{a.fullName}</span>
                      <span className="font-mono text-[11px] text-neutral-400 shrink-0">
                        {a.aiScore > 0 ? `${a.aiScore}%` : a.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {cmdMatches.views.length === 0 &&
                cmdMatches.jobMatches.length === 0 &&
                cmdMatches.appMatches.length === 0 && (
                  <p className="py-6 text-center text-neutral-400">No matching views, jobs, or candidates.</p>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
