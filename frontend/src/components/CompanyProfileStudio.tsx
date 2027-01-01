import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  ExternalLink,
  FileCheck2,
  Globe,
  History,
  Lock,
  MapPin,
  Palette,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { db, generateSafeId, hashEmailKey } from '../lib/firebase';
import { apiNotifyAdminEvent, apiValidateCompanyProfile } from '../lib/api';
import {
  COMPANY_COUNTRIES,
  COMPANY_INDUSTRIES,
  COMPANY_SIZES,
  COMPANY_TYPES,
  VERIFICATION_STATUS_META,
  buildPublicCompanyProjectionFields,
  computeCompanyCompletion,
} from '../lib/companyProfile';
import type {
  CompanyMemberInvite,
  CompanyMemberRecord,
  CompanyPrivateDoc,
  CompanyProfileDoc,
  CompanyProfileFields,
  CompanySectionKey,
  CompanyVerificationLog,
  CompanyVerificationStatus,
  CompanyWorkspaceRole,
  UserProfile,
} from '../types';
import { VerifiedCompanyBadge } from './VerifiedCompanyBadge';

interface CompanyProfileStudioProps {
  userUid: string;
  userEmail: string;
  userProfile: UserProfile | null;
  companyDoc: CompanyProfileDoc | null;
  workspaceRole?: CompanyWorkspaceRole;
  onSaved?: () => void;
  onProfileSync?: (updated: Partial<UserProfile>) => void;
}

const STEPS: Array<{
  key: CompanySectionKey;
  title: string;
  short: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'basic', title: 'Basic Company Information', short: 'Basic', icon: Building2 },
  { key: 'description', title: 'Company Description', short: 'About', icon: FileCheck2 },
  { key: 'business', title: 'Business Information', short: 'Business', icon: Globe },
  { key: 'contact', title: 'Official Contact Information', short: 'Contact', icon: Phone },
  { key: 'location', title: 'Address & Locations', short: 'Location', icon: MapPin },
  { key: 'branding', title: 'Branding & Social Links', short: 'Branding', icon: Palette },
];

const DOC_TYPES: Array<{ value: CompanyPrivateDoc['docType']; label: string }> = [
  { value: 'trade_license', label: 'Trade License' },
  { value: 'incorporation_cert', label: 'Certificate of Incorporation' },
  { value: 'tax_id', label: 'Tax / BIN / EIN Registration' },
  { value: 'domain_proof', label: 'Official Domain Verification Note' },
  { value: 'other', label: 'Other Supporting Record' },
];

const ROLE_LABELS: Record<CompanyWorkspaceRole, string> = {
  owner: 'Owner',
  hr_manager: 'HR Manager',
  hiring_manager: 'Hiring Manager',
};

function makeInitialForm(
  companyDoc: CompanyProfileDoc | null,
  userProfile: UserProfile | null,
  userEmail: string
): CompanyProfileFields {
  return {
    companyName: companyDoc?.companyName || userProfile?.companyName || '',
    industry: companyDoc?.industry || userProfile?.industry || '',
    companySize: companyDoc?.companySize || userProfile?.companySize || '',
    tagline: companyDoc?.tagline || '',
    description: companyDoc?.description || '',
    missionStatement: companyDoc?.missionStatement || '',
    companyType: companyDoc?.companyType || '',
    foundedYear: companyDoc?.foundedYear ?? null,
    website: companyDoc?.website || userProfile?.companyWebsite || '',
    registrationNumber: companyDoc?.registrationNumber || '',
    officialEmail: companyDoc?.officialEmail || userProfile?.hrReplyToEmail || userEmail || '',
    officialPhone: companyDoc?.officialPhone || '',
    contactPersonName: companyDoc?.contactPersonName || userProfile?.displayName || '',
    contactPersonRole: companyDoc?.contactPersonRole || userProfile?.recruiterRole || '',
    country: companyDoc?.country || userProfile?.country || '',
    city: companyDoc?.city || '',
    headquarters: companyDoc?.headquarters || '',
    officeLocations: Array.isArray(companyDoc?.officeLocations) ? companyDoc!.officeLocations! : [],
    logoUrl: companyDoc?.logoUrl || '',
    brandColor: companyDoc?.brandColor || '#09090b',
    linkedInUrl: companyDoc?.linkedInUrl || userProfile?.linkedInUrl || '',
    facebookUrl: companyDoc?.facebookUrl || '',
    twitterUrl: companyDoc?.twitterUrl || '',
  };
}

function formatTs(ts?: Timestamp | null): string {
  if (!ts) return '—';
  try {
    return ts.toDate().toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const CompanyProfileStudio: React.FC<CompanyProfileStudioProps> = ({
  userUid,
  userEmail,
  userProfile,
  companyDoc,
  workspaceRole = 'owner',
  onSaved,
  onProfileSync,
}) => {
  const isOwner = workspaceRole === 'owner';
  const canEditProfile = workspaceRole === 'owner' || workspaceRole === 'hr_manager';
  const [activeStep, setActiveStep] = useState<CompanySectionKey>('basic');
  const [form, setForm] = useState<CompanyProfileFields>(() =>
    makeInitialForm(companyDoc, userProfile, userEmail)
  );
  const [officeInput, setOfficeInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);

  // Private verification documents
  const [docs, setDocs] = useState<CompanyPrivateDoc[]>([]);
  const [docType, setDocType] = useState<CompanyPrivateDoc['docType']>('trade_license');
  const [docLabel, setDocLabel] = useState('');
  const [docRef, setDocRef] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [addingDoc, setAddingDoc] = useState(false);

  // Verification audit history
  const [historyLogs, setHistoryLogs] = useState<CompanyVerificationLog[]>([]);

  // Workspace members & email invites
  const [members, setMembers] = useState<CompanyMemberRecord[]>([]);
  const [invites, setInvites] = useState<CompanyMemberInvite[]>([]);
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteNameInput, setInviteNameInput] = useState('');
  const [inviteRoleInput, setInviteRoleInput] = useState<CompanyWorkspaceRole>('hr_manager');
  const [invitingMember, setInvitingMember] = useState(false);
  const [showUidForm, setShowUidForm] = useState(false);
  const [memberUidInput, setMemberUidInput] = useState('');
  const [memberEmailInput, setMemberEmailInput] = useState('');
  const [memberNameInput, setMemberNameInput] = useState('');
  const [memberRoleInput, setMemberRoleInput] = useState<CompanyWorkspaceRole>('hr_manager');
  const [addingMember, setAddingMember] = useState(false);

  const [subPanel, setSubPanel] = useState<'editor' | 'docs' | 'team' | 'history'>('editor');

  useEffect(() => {
    if (!dirty) {
      setForm(makeInitialForm(companyDoc, userProfile, userEmail));
    }
  }, [companyDoc, userProfile, userEmail, dirty]);

  useEffect(() => {
    if (!userUid) return;
    const unsubDocs = onSnapshot(
      query(collection(db, 'companies', userUid, 'private_docs'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setDocs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyPrivateDoc, 'id'>) })));
      },
      () => undefined
    );
    const unsubHistory = onSnapshot(
      query(collection(db, 'companies', userUid, 'verification_history'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setHistoryLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyVerificationLog, 'id'>) }))
        );
      },
      () => undefined
    );
    const unsubMembers = onSnapshot(
      query(collection(db, 'companies', userUid, 'members'), limit(50)),
      (snap) => {
        setMembers(snap.docs.map((d) => d.data() as CompanyMemberRecord));
      },
      () => undefined
    );
    const unsubInvites = onSnapshot(
      query(collection(db, 'companies', userUid, 'invites'), limit(50)),
      (snap) => {
        setInvites(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyMemberInvite, 'id'>) }))
        );
      },
      () => undefined
    );
    return () => {
      unsubDocs();
      unsubHistory();
      unsubMembers();
      unsubInvites();
    };
  }, [userUid]);

  const completion = useMemo(() => computeCompanyCompletion(form), [form]);
  const storedStatus: CompanyVerificationStatus =
    companyDoc?.companyVerificationStatus || completion.suggestedStatus;
  const statusMeta = VERIFICATION_STATUS_META[storedStatus];
  const isVerified = storedStatus === 'verified';

  const updateField = <K extends keyof CompanyProfileFields>(key: K, value: CompanyProfileFields[K]) => {
    setDirty(true);
    setBanner(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const addOfficeLocation = () => {
    const clean = officeInput.trim().slice(0, 100);
    if (!clean) return;
    const current = form.officeLocations || [];
    if (current.includes(clean) || current.length >= 10) return;
    updateField('officeLocations', [...current, clean]);
    setOfficeInput('');
  };

  const removeOfficeLocation = (loc: string) => {
    updateField(
      'officeLocations',
      (form.officeLocations || []).filter((item) => item !== loc)
    );
  };

  const persistProfile = async (requestVerificationAfter = false) => {
    if (!canEditProfile) {
      setBanner({ type: 'err', text: 'Only the workspace Owner or HR Manager can edit the company profile.' });
      return;
    }
    if (requestVerificationAfter && !isOwner) {
      setBanner({ type: 'err', text: 'Only the workspace Owner can submit the profile for verification.' });
      return;
    }
    setBanner(null);
    if (requestVerificationAfter) setRequesting(true);
    else setSaving(true);

    try {
      // Authoritative backend validation & completion recalculation (zero AI / zero scraping)
      const validated = await apiValidateCompanyProfile(form);
      const norm = validated.normalized;
      const comp = validated.completion;

      const companyRef = doc(db, 'companies', userUid);
      const pubRef = doc(db, 'public_companies', userUid);
      const [existingSnap, existingPubSnap] = await Promise.all([getDoc(companyRef), getDoc(pubRef)]);
      const prevStatus: CompanyVerificationStatus = existingSnap.exists()
        ? ((existingSnap.data().companyVerificationStatus as CompanyVerificationStatus) || 'incomplete')
        : 'incomplete';

      const coreIdentityKeys = [
        'companyName',
        'website',
        'registrationNumber',
        'officialEmail',
        'country',
        'companyType',
      ] as const;
      const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : {};
      const coreIdentityChanged =
        existingSnap.exists() &&
        coreIdentityKeys.some(
          (k) => String(existingData[k] || '').trim() !== String(norm[k] || '').trim()
        );

      if (prevStatus === 'verified' && coreIdentityChanged && !isOwner) {
        throw new Error(
          'Only the workspace Owner can edit core verified identity details (name, website, registration ID, email, country, or type).'
        );
      }

      let nextStatus: CompanyVerificationStatus = prevStatus;
      let includeRequestTs = false;
      let identityDemoted = false;

      if (requestVerificationAfter) {
        if (!comp.requiredComplete || comp.overallPercentage < 95) {
          throw new Error('Complete all required fields and reach at least 95% profile completion before requesting verification.');
        }
        nextStatus = 'pending_review';
        includeRequestTs = true;
      } else if (prevStatus === 'verified' && coreIdentityChanged) {
        nextStatus = 'changes_requested';
        identityDemoted = true;
      } else if (prevStatus === 'verified' || prevStatus === 'suspended' || prevStatus === 'pending_review') {
        // Owner never alters admin-locked status during non-core profile edits
        nextStatus = prevStatus;
      } else {
        nextStatus = comp.eligibleForVerification ? 'eligible' : 'incomplete';
      }

      const missingFields = [...comp.missingRequired, ...comp.missingOptional].slice(0, 30);

      const companyPayload: Record<string, unknown> = {
        companyId: userUid,
        ownerUid: userUid,
        companyName: norm.companyName,
        industry: norm.industry || '',
        companySize: norm.companySize || '',
        tagline: norm.tagline || '',
        description: norm.description || '',
        missionStatement: norm.missionStatement || '',
        companyType: norm.companyType || '',
        foundedYear: norm.foundedYear ?? null,
        website: norm.website || '',
        registrationNumber: norm.registrationNumber || '',
        officialEmail: norm.officialEmail || '',
        officialPhone: norm.officialPhone || '',
        contactPersonName: norm.contactPersonName || '',
        contactPersonRole: norm.contactPersonRole || '',
        country: norm.country || '',
        city: norm.city || '',
        headquarters: norm.headquarters || '',
        officeLocations: norm.officeLocations || [],
        logoUrl: norm.logoUrl || '',
        brandColor: norm.brandColor || '#09090b',
        linkedInUrl: norm.linkedInUrl || '',
        facebookUrl: norm.facebookUrl || '',
        twitterUrl: norm.twitterUrl || '',
        profileCompletion: comp.overallPercentage,
        requiredComplete: comp.requiredComplete,
        sectionCompletion: comp.sectionCompletion,
        missingFields,
        companyVerificationStatus: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (includeRequestTs) {
        companyPayload.verificationRequestedAt = serverTimestamp();
      }

      const pubFields = buildPublicCompanyProjectionFields(userUid, norm, comp.overallPercentage);
      if (identityDemoted) {
        const batch = writeBatch(db);
        batch.update(companyRef, companyPayload);
        if (existingPubSnap.exists()) {
          batch.update(pubRef, {
            ...pubFields,
            verificationBadgeStatus: 'none',
            trustedBadgeSource: '',
            verifiedAt: null,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(pubRef, {
            ...pubFields,
            verificationBadgeStatus: 'none',
            trustedBadgeSource: '',
            verifiedAt: null,
            updatedAt: serverTimestamp(),
          });
        }
        const logRef = doc(collection(db, 'companies', userUid, 'verification_history'));
        batch.set(logRef, {
          companyId: userUid,
          action: 'changes_requested',
          previousStatus: 'verified',
          nextStatus: 'changes_requested',
          actorUid: userUid,
          actorEmail: userEmail.toLowerCase(),
          actorRole: 'owner',
          reason: 'Core company identity details updated — re-verification required.',
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        if (!existingSnap.exists()) {
          await setDoc(companyRef, {
            ...companyPayload,
            createdAt: serverTimestamp(),
          });
        } else {
          await updateDoc(companyRef, companyPayload);
        }

        // Sync ONLY safe public fields; never touch verificationBadgeStatus or verifiedAt
        if (!existingPubSnap.exists()) {
          await setDoc(pubRef, {
            ...pubFields,
            verificationBadgeStatus: 'none',
            verifiedAt: null,
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(pubRef, {
            ...pubFields,
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Sync safe summary fields to users/{uid} so dashboard header, overview & job studio share one source of truth
      if (isOwner) {
        const userSyncPayload: Partial<UserProfile> = {
          companyName: norm.companyName,
          ...(norm.website ? { companyWebsite: norm.website.slice(0, 200) } : {}),
          ...(norm.country ? { country: norm.country.slice(0, 80) } : {}),
          ...(norm.companySize ? { companySize: norm.companySize } : {}),
          ...(norm.industry ? { industry: norm.industry.slice(0, 80) } : {}),
          ...(norm.linkedInUrl ? { linkedInUrl: norm.linkedInUrl.slice(0, 240) } : {}),
        };
        await updateDoc(doc(db, 'users', userUid), {
          ...userSyncPayload,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
        onProfileSync?.(userSyncPayload);
      }

      // Ensure owner exists in members subcollection foundation
      const normalizedOwnerEmail = (userEmail || '').trim().toLowerCase();
      if (normalizedOwnerEmail.length >= 5) {
        const ownerMemberRef = doc(db, 'companies', userUid, 'members', userUid);
        const ownerMemberSnap = await getDoc(ownerMemberRef);
        if (!ownerMemberSnap.exists()) {
          await setDoc(ownerMemberRef, {
            uid: userUid,
            companyId: userUid,
            email: normalizedOwnerEmail,
            displayName: userProfile?.displayName || norm.contactPersonName || '',
            role: 'owner',
            addedByUid: userUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      }

      if (includeRequestTs) {
        await addDoc(collection(db, 'companies', userUid, 'verification_history'), {
          companyId: userUid,
          action: 'requested',
          previousStatus: prevStatus,
          nextStatus: 'pending_review',
          actorUid: userUid,
          actorEmail: userEmail.toLowerCase(),
          actorRole: 'owner',
          reason: `Company profile reached ${comp.overallPercentage}% completion (95%+ eligible) and was submitted for Super Admin verification.`,
          createdAt: serverTimestamp(),
        });
        void apiNotifyAdminEvent({
          event: 'verification_requested',
          companyName: norm.companyName,
          contactEmail: norm.officialEmail || userEmail,
          companyWebsite: norm.website || '',
          adminUrl: `${window.location.origin}/admin`,
        });
      }

      setForm(norm);
      setDirty(false);
      setBanner({
        type: 'ok',
        text: requestVerificationAfter
          ? 'Verification request submitted. A Super Admin will review your company profile shortly.'
          : identityDemoted
            ? 'Saved. Core identity details changed — your Trusted badge is paused until re-verified.'
            : `Company profile saved (${comp.overallPercentage}% complete).`,
      });
      onSaved?.();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save company profile.',
      });
    } finally {
      setSaving(false);
      setRequesting(false);
    }
  };

  const handleAddDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) {
      setBanner({ type: 'err', text: 'Only the workspace Owner can upload verification records.' });
      return;
    }
    const label = docLabel.trim().slice(0, 120);
    const refNote = docRef.trim().slice(0, 400);
    const url = docUrl.trim();
    if (label.length < 2) {
      setBanner({ type: 'err', text: 'Please enter a short document label.' });
      return;
    }
    if (url && !/^https:\/\/.+/i.test(url)) {
      setBanner({ type: 'err', text: 'Document link must start with https:// or be left blank.' });
      return;
    }
    setAddingDoc(true);
    setBanner(null);
    try {
      await setDoc(doc(db, 'companies', userUid, 'private_docs', generateSafeId('doc')), {
        companyId: userUid,
        docType,
        label,
        referenceNote: refNote,
        ...(url ? { documentUrl: url.slice(0, 500) } : {}),
        submittedByUid: userUid,
        createdAt: serverTimestamp(),
      });
      setDocLabel('');
      setDocRef('');
      setDocUrl('');
      setBanner({ type: 'ok', text: 'Private verification document added (visible only to you and HireMe staff).' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save document.' });
    } finally {
      setAddingDoc(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    if (!isOwner) return;
    try {
      await deleteDoc(doc(db, 'companies', userUid, 'private_docs', docId));
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Could not remove document.' });
    }
  };

  const handleInviteMemberByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = inviteEmailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 140) {
      setBanner({ type: 'err', text: 'Enter a valid teammate email address.' });
      return;
    }
    if (email === userEmail.trim().toLowerCase()) {
      setBanner({ type: 'err', text: 'You are already the workspace Owner.' });
      return;
    }
    setInvitingMember(true);
    setBanner(null);
    try {
      const inviteId = await hashEmailKey(email);
      const inviteRef = doc(db, 'companies', userUid, 'invites', inviteId);
      const existing = await getDoc(inviteRef);
      const cleanName = inviteNameInput.trim().slice(0, 120);
      if (existing.exists()) {
        await updateDoc(inviteRef, {
          role: inviteRoleInput,
          ...(cleanName ? { displayName: cleanName } : {}),
          updatedAt: serverTimestamp(),
        });
        setBanner({ type: 'ok', text: `Updated invite for ${email} (${ROLE_LABELS[inviteRoleInput]}).` });
      } else {
        await setDoc(inviteRef, {
          companyId: userUid,
          email,
          ...(cleanName ? { displayName: cleanName } : {}),
          role: inviteRoleInput,
          invitedByUid: userUid,
          invitedByEmail: userEmail.trim().toLowerCase(),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setBanner({
          type: 'ok',
          text: `Invite saved for ${email} (${ROLE_LABELS[inviteRoleInput]}). Share your workspace ID so they can accept once signed in.`,
        });
      }
      setInviteEmailInput('');
      setInviteNameInput('');
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to send invite.' });
    } finally {
      setInvitingMember(false);
    }
  };

  const handleChangeInviteRole = async (invite: CompanyMemberInvite, nextRole: CompanyWorkspaceRole) => {
    setBanner(null);
    try {
      await updateDoc(doc(db, 'companies', userUid, 'invites', invite.id), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      setBanner({ type: 'ok', text: `Updated ${invite.email} invite role to ${ROLE_LABELS[nextRole]}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Could not update invite role.' });
    }
  };

  const handleChangeMemberRole = async (member: CompanyMemberRecord, nextRole: CompanyWorkspaceRole) => {
    if (member.uid === userUid && nextRole !== 'owner') {
      setBanner({ type: 'err', text: 'The primary workspace owner cannot be demoted.' });
      return;
    }
    setBanner(null);
    try {
      await updateDoc(doc(db, 'companies', userUid, 'members', member.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      setBanner({ type: 'ok', text: `Updated ${member.displayName || member.email} to ${ROLE_LABELS[nextRole]}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Could not update member role.' });
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = memberUidInput.trim();
    const email = memberEmailInput.trim().toLowerCase();
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(uid)) {
      setBanner({ type: 'err', text: 'Enter a valid Firebase User UID (letters, numbers, hyphen, or underscore).' });
      return;
    }
    if (!email.includes('@')) {
      setBanner({ type: 'err', text: 'Enter a valid team member email address.' });
      return;
    }
    if (uid === userUid && memberRoleInput !== 'owner') {
      setBanner({ type: 'err', text: 'The primary workspace owner role cannot be downgraded.' });
      return;
    }
    setAddingMember(true);
    setBanner(null);
    try {
      const memberRef = doc(db, 'companies', userUid, 'members', uid);
      const existing = await getDoc(memberRef);
      if (existing.exists()) {
        await updateDoc(memberRef, {
          email,
          displayName: memberNameInput.trim().slice(0, 120),
          role: memberRoleInput,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(memberRef, {
          uid,
          companyId: userUid,
          email,
          displayName: memberNameInput.trim().slice(0, 120),
          role: memberRoleInput,
          addedByUid: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setMemberUidInput('');
      setMemberEmailInput('');
      setMemberNameInput('');
      setBanner({ type: 'ok', text: `Saved team member role (${ROLE_LABELS[memberRoleInput]}).` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save team member.' });
    } finally {
      setAddingMember(false);
    }
  };

  const canRequestVerification =
    !dirty &&
    completion.eligibleForVerification &&
    completion.requiredComplete &&
    storedStatus !== 'pending_review' &&
    storedStatus !== 'verified' &&
    storedStatus !== 'suspended';

  const currentStepIdx = STEPS.findIndex((s) => s.key === activeStep);

  return (
    <div className="space-y-6">
      {/* Top Status & Weighted Completion Summary */}
      <div className="border border-zinc-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold tracking-tight text-zinc-950">
                {form.companyName || 'Company Profile'}
              </h2>
              {isVerified && <VerifiedCompanyBadge size="md" />}
              <span className={`inline-flex items-center border px-2 py-0.5 text-[11px] font-medium ${statusMeta.toneClass}`}>
                {statusMeta.label}
              </span>
            </div>
            <p className="text-sm text-zinc-600 leading-relaxed">{statusMeta.description}</p>
            {companyDoc?.verificationReason && (
              <div className="border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <span className="font-semibold">Admin feedback:</span> {companyDoc.verificationReason}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <a
              href={`/company/${encodeURIComponent(userUid)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Public Career Page
            </a>
            <button
              type="button"
              onClick={() => void persistProfile(false)}
              disabled={!canEditProfile || saving || requesting}
              title={!canEditProfile ? 'Only Owner or HR Manager can edit the company profile' : undefined}
              className="inline-flex items-center justify-center gap-1.5 border border-zinc-900 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Progress'}
            </button>
            <button
              type="button"
              onClick={() => void persistProfile(true)}
              disabled={!isOwner || !canRequestVerification || requesting || saving}
              title={
                !isOwner
                  ? 'Only the workspace Owner can submit for verification'
                  : dirty
                  ? 'Save your latest changes first'
                  : !completion.eligibleForVerification
                  ? 'Reach at least 95% completion with all required fields filled to unlock verification'
                  : storedStatus === 'verified'
                  ? 'Already verified'
                  : storedStatus === 'pending_review'
                  ? 'Review already pending'
                  : 'Submit profile to HireMe Super Admin for verification'
              }
              className="inline-flex items-center justify-center gap-1.5 border border-emerald-700 bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {requesting ? 'Submitting...' : storedStatus === 'pending_review' ? 'Submitted for Review' : 'Request Verification'}
            </button>
          </div>
        </div>

        {/* Dynamic Completion Bar */}
        <div className="mt-5 pt-5 border-t border-zinc-100 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums tracking-tight text-zinc-950">
                {completion.overallPercentage}%
              </span>
              <span className="text-xs text-zinc-500">
                Profile completion
                {!completion.requiredComplete && ' · capped at 89% until all required fields are complete'}
              </span>
            </div>
            <span className="text-xs text-zinc-500 tabular-nums">
              {completion.missingRequired.length} required missing · {completion.missingOptional.length} optional missing
            </span>
          </div>

          <div className="h-2 w-full bg-zinc-100 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                completion.eligibleForVerification ? 'bg-emerald-600' : 'bg-zinc-900'
              }`}
              style={{ width: `${completion.overallPercentage}%` }}
            />
          </div>

          {/* Per-Section Completion Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
            {completion.sections.map((sec) => {
              const stepInfo = STEPS.find((s) => s.key === sec.key)!;
              const active = subPanel === 'editor' && activeStep === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => {
                    setSubPanel('editor');
                    setActiveStep(sec.key);
                  }}
                  className={`text-left border px-2.5 py-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-900 hover:border-zinc-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span>{stepInfo.short}</span>
                    <span className={`tabular-nums ${active ? 'text-zinc-200' : 'text-zinc-500'}`}>
                      {sec.percentage}%
                    </span>
                  </div>
                  <div className={`mt-1.5 h-1 w-full ${active ? 'bg-zinc-700' : 'bg-zinc-100'}`}>
                    <div
                      className={`h-full ${
                        sec.percentage === 100
                          ? 'bg-emerald-500'
                          : active
                          ? 'bg-white'
                          : 'bg-zinc-800'
                      }`}
                      style={{ width: `${sec.percentage}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-start gap-2.5 border px-4 py-3 text-sm ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-red-200 bg-red-50 text-red-950'
          }`}
        >
          {banner.type === 'ok' ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap border-b border-zinc-200 gap-1">
        {[
          { id: 'editor', label: 'Profile Sections' },
          { id: 'docs', label: `Verification Docs (${docs.length})` },
          { id: 'team', label: `Team Roles (${members.length || 1})` },
          { id: 'history', label: `Audit History (${historyLogs.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubPanel(tab.id as typeof subPanel)}
            className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              subPanel === tab.id
                ? 'border-zinc-950 text-zinc-950'
                : 'border-transparent text-zinc-500 hover:text-zinc-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Editor View */}
      {subPanel === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
                  Step {currentStepIdx + 1} of {STEPS.length}
                </p>
                <h3 className="text-base font-semibold text-zinc-950 mt-0.5">
                  {STEPS[currentStepIdx].title}
                </h3>
              </div>
              <span className="text-xs font-medium tabular-nums text-zinc-500">
                Weight: {completion.sections[currentStepIdx]?.weight || 0}%
              </span>
            </div>

            {activeStep === 'basic' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Registered Company Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.companyName}
                    onChange={(e) => updateField('companyName', e.target.value)}
                    placeholder="e.g. Northstar Digital Ltd."
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Industry <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={form.industry}
                    onChange={(e) => updateField('industry', e.target.value)}
                    className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  >
                    <option value="">Select industry...</option>
                    {COMPANY_INDUSTRIES.map((ind) => (
                      <option key={ind} value={ind}>{ind}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Company Size <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={form.companySize}
                    onChange={(e) => updateField('companySize', e.target.value as CompanyProfileFields['companySize'])}
                    className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  >
                    <option value="">Select headcount...</option>
                    {COMPANY_SIZES.map((sz) => (
                      <option key={sz} value={sz}>{sz} employees</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {activeStep === 'description' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Short Tagline <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={form.tagline}
                    onChange={(e) => updateField('tagline', e.target.value)}
                    placeholder="One crisp line explaining what your organization builds or delivers"
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-zinc-700">
                      About the Company <span className="text-red-600">*</span>
                    </label>
                    <span className="text-[11px] text-zinc-500 tabular-nums">
                      {form.description.trim().length} / 60 min chars
                    </span>
                  </div>
                  <textarea
                    rows={5}
                    maxLength={2500}
                    value={form.description}
                    onChange={(e) => updateField('description', e.target.value)}
                    placeholder="Describe your products, customers, work culture, and what makes your team a strong place to grow. Automatically reused across Job Studio and public career pages."
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Mission Statement <span className="text-zinc-400">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={800}
                    value={form.missionStatement || ''}
                    onChange={(e) => updateField('missionStatement', e.target.value)}
                    placeholder="What long-term impact is your organization working toward?"
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {activeStep === 'business' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Company Type <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={form.companyType}
                    onChange={(e) => updateField('companyType', e.target.value)}
                    className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  >
                    <option value="">Select legal/org type...</option>
                    {COMPANY_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Founded Year <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1800}
                    max={new Date().getFullYear()}
                    value={form.foundedYear ?? ''}
                    onChange={(e) =>
                      updateField('foundedYear', e.target.value ? Number(e.target.value) : null)
                    }
                    placeholder="e.g. 2019"
                    className="w-full border border-zinc-200 px-3 py-2 text-sm tabular-nums focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Official Website <span className="text-zinc-400">(optional · +5%)</span>
                  </label>
                  <input
                    type="text"
                    value={form.website || ''}
                    onChange={(e) => updateField('website', e.target.value)}
                    placeholder="https://yourcompany.com"
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 mb-1">
                    <Lock className="w-3 h-3 text-zinc-500" />
                    Registration / Trade License ID <span className="text-zinc-400">(private · +5%)</span>
                  </label>
                  <input
                    type="text"
                    value={form.registrationNumber || ''}
                    onChange={(e) => updateField('registrationNumber', e.target.value)}
                    placeholder="Never shown publicly — Super Admin only"
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {activeStep === 'contact' && (
              <div className="space-y-4">
                <div className="flex items-start gap-2 border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-500" />
                  <span>Official contact email and phone remain private and are never published on public job or career pages.</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Official Company Email <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="email"
                      value={form.officialEmail}
                      onChange={(e) => updateField('officialEmail', e.target.value)}
                      placeholder="hr@yourcompany.com"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Official Phone <span className="text-zinc-400">(optional · +4%)</span>
                    </label>
                    <input
                      type="tel"
                      value={form.officialPhone || ''}
                      onChange={(e) => updateField('officialPhone', e.target.value)}
                      placeholder="+880 1XXX-XXXXXX"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Primary Contact Person <span className="text-zinc-400">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={form.contactPersonName || ''}
                      onChange={(e) => updateField('contactPersonName', e.target.value)}
                      placeholder="Full name"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Contact Role / Designation <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={form.contactPersonRole}
                      onChange={(e) => updateField('contactPersonRole', e.target.value)}
                      placeholder="e.g. Head of People / Founder"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {activeStep === 'location' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Country <span className="text-red-600">*</span>
                    </label>
                    <select
                      value={form.country}
                      onChange={(e) => updateField('country', e.target.value)}
                      className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    >
                      <option value="">Select country...</option>
                      {COMPANY_COUNTRIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      City <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={form.city}
                      onChange={(e) => updateField('city', e.target.value)}
                      placeholder="e.g. Dhaka"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Headquarters Address <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.headquarters}
                    onChange={(e) => updateField('headquarters', e.target.value)}
                    placeholder="Street address, area, postal code"
                    className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Additional Office Locations / Branches <span className="text-zinc-400">(optional · +2%)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={officeInput}
                      onChange={(e) => setOfficeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addOfficeLocation();
                        }
                      }}
                      placeholder="e.g. Chattogram Office, Singapore Hub"
                      className="flex-1 border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={addOfficeLocation}
                      className="inline-flex items-center gap-1 border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                  {(form.officeLocations || []).length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {(form.officeLocations || []).map((loc) => (
                        <span
                          key={loc}
                          className="inline-flex items-center gap-1.5 border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs text-zinc-800"
                        >
                          {loc}
                          <button
                            type="button"
                            onClick={() => removeOfficeLocation(loc)}
                            className="text-zinc-400 hover:text-red-600 cursor-pointer"
                            aria-label={`Remove ${loc}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeStep === 'branding' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Company Logo URL (https://) <span className="text-zinc-400">(optional · +4%)</span>
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        type="url"
                        value={form.logoUrl || ''}
                        onChange={(e) => updateField('logoUrl', e.target.value)}
                        placeholder="https://cdn.yourcompany.com/logo.png"
                        className="flex-1 border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                      />
                      {form.logoUrl && /^https:\/\//i.test(form.logoUrl) && (
                        <img
                          src={form.logoUrl}
                          alt="Logo preview"
                          className="w-9 h-9 object-contain border border-zinc-200 bg-white p-1"
                        />
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Brand Accent Color <span className="text-zinc-400">(optional · +2%)</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(form.brandColor || '') ? form.brandColor : '#09090b'}
                        onChange={(e) => updateField('brandColor', e.target.value)}
                        className="w-10 h-9 border border-zinc-200 cursor-pointer p-0.5 bg-white"
                      />
                      <input
                        type="text"
                        value={form.brandColor || ''}
                        onChange={(e) => updateField('brandColor', e.target.value)}
                        placeholder="#09090b"
                        className="flex-1 border border-zinc-200 px-3 py-2 text-sm font-mono focus:border-zinc-900 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      LinkedIn Company Page <span className="text-zinc-400">(optional · +4%)</span>
                    </label>
                    <input
                      type="text"
                      value={form.linkedInUrl || ''}
                      onChange={(e) => updateField('linkedInUrl', e.target.value)}
                      placeholder="https://linkedin.com/company/your-company"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Facebook Page <span className="text-zinc-400">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={form.facebookUrl || ''}
                      onChange={(e) => updateField('facebookUrl', e.target.value)}
                      placeholder="https://facebook.com/your-company"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      X / Twitter Profile <span className="text-zinc-400">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={form.twitterUrl || ''}
                      onChange={(e) => updateField('twitterUrl', e.target.value)}
                      placeholder="https://x.com/yourcompany"
                      className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Stepper Footer */}
            <div className="flex items-center justify-between border-t border-zinc-100 pt-4">
              <button
                type="button"
                disabled={currentStepIdx === 0}
                onClick={() => setActiveStep(STEPS[currentStepIdx - 1].key)}
                className="border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void persistProfile(false)}
                  disabled={saving}
                  className="border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Progress'}
                </button>
                {currentStepIdx < STEPS.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setActiveStep(STEPS[currentStepIdx + 1].key)}
                    className="inline-flex items-center gap-1 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                  >
                    Next Step <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Checklist Rail */}
          <div className="lg:col-span-4 space-y-4">
            <div className="border border-zinc-200 bg-white p-5 space-y-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-900">
                Missing Checklist
              </h4>
              {completion.missingRequired.length === 0 && completion.missingOptional.length === 0 ? (
                <div className="flex items-start gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 p-3">
                  <Check className="w-4 h-4 shrink-0 text-emerald-700 mt-0.5" />
                  <span>All required and optional fields are complete. Save changes and submit for verification review.</span>
                </div>
              ) : (
                <>
                  {completion.missingRequired.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-red-700">Required to unlock eligibility</p>
                      <ul className="space-y-1 text-xs text-zinc-700">
                        {completion.missingRequired.map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 bg-red-500 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {completion.missingOptional.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                      <p className="text-[11px] font-medium text-zinc-500">Optional (needed to hit 100%)</p>
                      <ul className="space-y-1 text-xs text-zinc-600">
                        {completion.missingOptional.map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <span className="w-1.5 h-1.5 bg-zinc-300 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
              <div className="border-t border-zinc-100 pt-3 text-[11px] text-zinc-500 leading-relaxed">
                Saved company details automatically populate Job Studio, AI job descriptions, and your public career page. Reaching 95%+ (or 100%) grants <span className="font-medium text-zinc-800">Eligible</span> status — the Trusted / Verified badge is turned on by a Super Admin.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Private Verification Documents */}
      {subPanel === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={(e) => void handleAddDoc(e)} className="lg:col-span-5 border border-zinc-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-zinc-600" />
              <h3 className="text-sm font-semibold text-zinc-950">Add Private Verification Document</h3>
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">
              Records submitted here are strictly private and visible only to your company owner account and HireMe Super Admins.
            </p>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Document Type</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as CompanyPrivateDoc['docType'])}
                className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
              >
                {DOC_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Label *</label>
              <input
                type="text"
                required
                value={docLabel}
                onChange={(e) => setDocLabel(e.target.value)}
                placeholder="e.g. Dhaka City Corp Trade License 2026"
                className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Reference / Verification Note</label>
              <textarea
                rows={3}
                value={docRef}
                onChange={(e) => setDocRef(e.target.value)}
                placeholder="License number, issuing authority, or reviewer note"
                className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">Secure Document Link (https://, optional)</label>
              <input
                type="url"
                value={docUrl}
                onChange={(e) => setDocUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!isOwner || addingDoc}
              title={!isOwner ? 'Only the workspace Owner can upload verification records' : undefined}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {addingDoc ? 'Adding...' : 'Save Private Record'}
            </button>
          </form>

          <div className="lg:col-span-7 border border-zinc-200 bg-white divide-y divide-zinc-100">
            <div className="px-5 py-3.5 bg-zinc-50 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900">Submitted Records</span>
              <span className="text-[11px] text-zinc-500">Owner, HR Manager & Staff</span>
            </div>
            {docs.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No private verification documents submitted yet.
              </div>
            ) : (
              docs.map((d) => (
                <div key={d.id} className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-zinc-950">{d.label}</span>
                      <span className="text-[11px] border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-zinc-600">
                        {DOC_TYPES.find((t) => t.value === d.docType)?.label || d.docType}
                      </span>
                    </div>
                    {d.referenceNote && <p className="text-xs text-zinc-600">{d.referenceNote}</p>}
                    <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                      <span>{formatTs(d.createdAt)}</span>
                      {d.documentUrl && (
                        <a
                          href={d.documentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-zinc-900 underline"
                        >
                          Open Document <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteDoc(d.id)}
                      className="p-1.5 text-zinc-400 hover:text-red-600 cursor-pointer"
                      aria-label="Remove document"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Multi-user Team Roles & Permissions Matrix */}
      {subPanel === 'team' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              {isOwner ? (
                <>
                  <form
                    onSubmit={(e) => void handleInviteMemberByEmail(e)}
                    className="border border-zinc-200 bg-white p-5 space-y-4"
                  >
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-zinc-600" />
                      <h3 className="text-sm font-semibold text-zinc-950">Invite Teammate by Email</h3>
                    </div>
                    <p className="text-xs text-zinc-500 leading-relaxed">
                      Invite colleagues by verified email address. No raw Firebase UID needed.
                    </p>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Work Email *</label>
                      <input
                        type="email"
                        required
                        value={inviteEmailInput}
                        onChange={(e) => setInviteEmailInput(e.target.value)}
                        placeholder="teammate@company.com"
                        className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Display Name</label>
                      <input
                        type="text"
                        value={inviteNameInput}
                        onChange={(e) => setInviteNameInput(e.target.value)}
                        placeholder="Optional name"
                        className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Workspace Role</label>
                      <select
                        value={inviteRoleInput}
                        onChange={(e) => setInviteRoleInput(e.target.value as CompanyWorkspaceRole)}
                        className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                      >
                        <option value="hr_manager">HR Manager</option>
                        <option value="hiring_manager">Hiring Manager</option>
                        <option value="owner">Co-Owner</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={invitingMember}
                      className="w-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                    >
                      {invitingMember ? 'Sending Invite...' : 'Send Role Invite'}
                    </button>
                  </form>

                  <div className="border border-zinc-200 bg-white">
                    <button
                      type="button"
                      onClick={() => setShowUidForm((prev) => !prev)}
                      className="w-full px-5 py-3 flex items-center justify-between text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    >
                      <span>Advanced: Add directly by Firebase UID</span>
                      <span className="text-zinc-400">{showUidForm ? 'Hide' : 'Show'}</span>
                    </button>
                    {showUidForm && (
                      <form
                        onSubmit={(e) => void handleAddMember(e)}
                        className="px-5 pb-5 pt-2 border-t border-zinc-100 space-y-3"
                      >
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">Member Firebase UID *</label>
                          <input
                            type="text"
                            required
                            value={memberUidInput}
                            onChange={(e) => setMemberUidInput(e.target.value)}
                            placeholder="User UID"
                            className="w-full border border-zinc-200 px-3 py-2 text-sm font-mono focus:border-zinc-900 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">Email *</label>
                          <input
                            type="email"
                            required
                            value={memberEmailInput}
                            onChange={(e) => setMemberEmailInput(e.target.value)}
                            placeholder="teammate@company.com"
                            className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">Display Name</label>
                          <input
                            type="text"
                            value={memberNameInput}
                            onChange={(e) => setMemberNameInput(e.target.value)}
                            placeholder="Optional name"
                            className="w-full border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700 mb-1">Role</label>
                          <select
                            value={memberRoleInput}
                            onChange={(e) => setMemberRoleInput(e.target.value as CompanyWorkspaceRole)}
                            className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none"
                          >
                            <option value="hr_manager">HR Manager</option>
                            <option value="hiring_manager">Hiring Manager</option>
                            <option value="owner">Owner</option>
                          </select>
                        </div>
                        <button
                          type="submit"
                          disabled={addingMember}
                          className="w-full border border-zinc-900 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                        >
                          {addingMember ? 'Saving...' : 'Save Team Member'}
                        </button>
                      </form>
                    )}
                  </div>
                </>
              ) : (
                <div className="border border-zinc-200 bg-zinc-50 p-5 space-y-2">
                  <div className="flex items-center gap-2 text-zinc-900">
                    <Lock className="w-4 h-4 text-zinc-500" />
                    <h3 className="text-sm font-semibold">Team Management Restricted</h3>
                  </div>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    You are signed in as <span className="font-semibold">{ROLE_LABELS[workspaceRole]}</span>. Only workspace Owners can invite teammates, change roles, or remove members.
                  </p>
                </div>
              )}
            </div>

            <div className="lg:col-span-7 space-y-6">
              {/* Active Members */}
              <div className="border border-zinc-200 bg-white divide-y divide-zinc-100">
                <div className="px-5 py-3.5 bg-zinc-50 flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">Active Members</span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">{Math.max(1, members.length)} total</span>
                </div>
                {members.length === 0 ? (
                  <div className="p-5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-zinc-950">{userProfile?.displayName || userEmail}</p>
                      <p className="text-zinc-500">{userEmail}</p>
                    </div>
                    <span className="border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-medium text-zinc-800">Owner</span>
                  </div>
                ) : (
                  members.map((m) => {
                    const isPrimaryOwner = m.uid === userUid;
                    return (
                      <div key={m.uid} className="p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-zinc-950 truncate">
                              {m.displayName || m.email}
                            </p>
                            {isPrimaryOwner && (
                              <span className="text-[10px] font-medium text-zinc-500 border border-zinc-200 px-1.5 py-0.5">
                                Primary
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 truncate">{m.email}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {isOwner && !isPrimaryOwner ? (
                            <select
                              value={m.role}
                              onChange={(e) => void handleChangeMemberRole(m, e.target.value as CompanyWorkspaceRole)}
                              aria-label={`Change role for ${m.email}`}
                              className="border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 focus:border-zinc-900 focus:outline-none cursor-pointer"
                            >
                              <option value="hr_manager">HR Manager</option>
                              <option value="hiring_manager">Hiring Manager</option>
                              <option value="owner">Co-Owner</option>
                            </select>
                          ) : (
                            <span className="border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-800">
                              {ROLE_LABELS[m.role]}
                            </span>
                          )}
                          {isOwner && !isPrimaryOwner && (
                            <button
                              type="button"
                              onClick={() => void deleteDoc(doc(db, 'companies', userUid, 'members', m.uid))}
                              className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                              aria-label="Remove member"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pending Email Invites */}
              <div className="border border-zinc-200 bg-white divide-y divide-zinc-100">
                <div className="px-5 py-3.5 bg-zinc-50 flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">Email Invites</span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">{invites.length} invited</span>
                </div>
                {invites.length === 0 ? (
                  <div className="p-6 text-center text-xs text-zinc-500">
                    No email invites created yet.
                  </div>
                ) : (
                  invites.map((inv) => (
                    <div key={inv.id} className="p-4 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-zinc-950 truncate">
                            {inv.displayName || inv.email}
                          </p>
                          <span
                            className={`text-[10px] font-medium border px-1.5 py-0.5 ${
                              inv.status === 'accepted'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-zinc-200 bg-zinc-50 text-zinc-600'
                            }`}
                          >
                            {inv.status === 'accepted' ? 'Accepted' : 'Pending'}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500 truncate">{inv.email}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {isOwner ? (
                          <select
                            value={inv.role}
                            onChange={(e) => void handleChangeInviteRole(inv, e.target.value as CompanyWorkspaceRole)}
                            aria-label={`Change invite role for ${inv.email}`}
                            className="border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 focus:border-zinc-900 focus:outline-none cursor-pointer"
                          >
                            <option value="hr_manager">HR Manager</option>
                            <option value="hiring_manager">Hiring Manager</option>
                            <option value="owner">Co-Owner</option>
                          </select>
                        ) : (
                          <span className="border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-800">
                            {ROLE_LABELS[inv.role]}
                          </span>
                        )}
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => void deleteDoc(doc(db, 'companies', userUid, 'invites', inv.id))}
                            className="p-1 text-zinc-400 hover:text-red-600 cursor-pointer"
                            aria-label="Revoke invite"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Company Workspace Permissions Matrix */}
          <div className="border border-zinc-200 bg-white overflow-x-auto">
            <div className="px-5 py-3.5 bg-zinc-50 border-b border-zinc-200">
              <h3 className="text-xs font-semibold text-zinc-900">Company Workspace Permissions Matrix</h3>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="px-5 py-2.5 font-medium">Capability</th>
                  <th className="px-4 py-2.5 font-medium text-center">Owner</th>
                  <th className="px-4 py-2.5 font-medium text-center">HR Manager</th>
                  <th className="px-4 py-2.5 font-medium text-center">Hiring Manager</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-zinc-800">
                {[
                  ['View company profile & team roster', true, true, true],
                  ['Edit draft company profile details', true, true, false],
                  ['View private docs & verification history', true, true, false],
                  ['Upload / remove verification documents', true, false, false],
                  ['Submit profile for verification review', true, false, false],
                  ['Invite, update roles & remove members', true, false, false],
                ].map(([label, ownerOk, hrOk, hmOk]) => (
                  <tr key={label as string}>
                    <td className="px-5 py-2.5 text-zinc-700">{label as string}</td>
                    <td className="px-4 py-2.5 text-center font-medium text-zinc-950">{ownerOk ? 'Yes' : '—'}</td>
                    <td className="px-4 py-2.5 text-center text-zinc-700">{hrOk ? 'Yes' : '—'}</td>
                    <td className="px-4 py-2.5 text-center text-zinc-500">{hmOk ? 'Yes' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Immutable Audit History */}
      {subPanel === 'history' && (
        <div className="border border-zinc-200 bg-white divide-y divide-zinc-100">
          <div className="px-5 py-3.5 bg-zinc-50 flex items-center gap-2">
            <History className="w-4 h-4 text-zinc-600" />
            <span className="text-xs font-semibold text-zinc-900">Verification History Log</span>
          </div>
          {historyLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No verification events recorded yet. Submit once your profile reaches at least 95% completion.
            </div>
          ) : (
            historyLogs.map((log) => (
              <div key={log.id} className="p-4 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold uppercase text-zinc-950">{log.action.replace('_', ' ')}</span>
                    <span className="text-zinc-400">·</span>
                    <span className="text-zinc-600">
                      {log.previousStatus.replace('_', ' ')} → {log.nextStatus.replace('_', ' ')}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-500 tabular-nums">{formatTs(log.createdAt)}</span>
                </div>
                <p className="text-xs text-zinc-700">{log.reason}</p>
                <p className="text-[11px] text-zinc-500">
                  By {log.actorEmail} ({log.actorRole.replace('_', ' ')})
                </p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
