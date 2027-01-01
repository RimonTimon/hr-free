import type {
  CompanyCompletionResult,
  CompanyProfileFields,
  CompanySectionCompletion,
  CompanySectionKey,
  CompanyVerificationStatus,
} from '../types';

export const COMPANY_TYPES = [
  'Private Limited Company',
  'Public Limited Company',
  'Startup',
  'Agency / Consultancy',
  'Sole Proprietorship / SME',
  'Enterprise / Corporation',
  'NGO / Non-Profit',
  'Educational Institution',
  'Government / Semi-Gov',
  'Remote-First Distributed Team',
] as const;

export const COMPANY_COUNTRIES = [
  'Bangladesh',
  'United States',
  'United Kingdom',
  'Canada',
  'India',
  'Singapore',
  'United Arab Emirates',
  'Germany',
  'Australia',
  'Netherlands',
  'Japan',
  'Malaysia',
  'Indonesia',
  'Global / Remote-First',
] as const;

export const COMPANY_INDUSTRIES = [
  'Software & Technology',
  'Finance & Fintech',
  'E-commerce & Retail',
  'Healthcare & Biotech',
  'Education & EdTech',
  'Marketing & Agency',
  'Manufacturing & Logistics',
  'Consulting & Services',
  'Telecommunications',
  'Energy & Sustainability',
  'Media & Entertainment',
  'Other',
] as const;

export const COMPANY_SIZES: Array<'1-10' | '11-50' | '51-200' | '201-1000' | '1000+'> = [
  '1-10',
  '11-50',
  '51-200',
  '201-1000',
  '1000+',
];

export const VERIFICATION_ELIGIBLE_THRESHOLD = 95;

export const VERIFICATION_STATUS_META: Record<
  CompanyVerificationStatus,
  { label: string; toneClass: string; description: string }
> = {
  incomplete: {
    label: 'Incomplete',
    toneClass: 'text-zinc-600 bg-zinc-100 border-zinc-200',
    description: 'Complete all required fields and reach at least 95% profile completion to become eligible for a Trusted badge.',
  },
  eligible: {
    label: 'Eligible',
    toneClass: 'text-zinc-900 bg-zinc-100 border-zinc-300',
    description: 'Your profile reached 95%+ completion and is eligible for Trusted badge review. Submit when ready.',
  },
  pending_review: {
    label: 'Pending Review',
    toneClass: 'text-amber-900 bg-amber-50 border-amber-200',
    description: 'A HireMe Super Admin is reviewing your company profile and submitted details.',
  },
  verified: {
    label: 'Trusted / Verified',
    toneClass: 'text-emerald-900 bg-emerald-50 border-emerald-200',
    description: 'Your organization carries the Trusted / Verified badge across your public career page and all job posts.',
  },
  changes_requested: {
    label: 'Changes Requested',
    toneClass: 'text-amber-900 bg-amber-50 border-amber-300',
    description: 'Please review the admin feedback below, update your company profile, and resubmit.',
  },
  rejected: {
    label: 'Rejected',
    toneClass: 'text-red-900 bg-red-50 border-red-200',
    description: 'Verification was declined. Review the administrator reason and update your details before reapplying.',
  },
  suspended: {
    label: 'Suspended',
    toneClass: 'text-red-900 bg-red-50 border-red-300',
    description: 'Company verification is currently suspended. The public Verified badge is hidden.',
  },
};

export const EMAIL_RE = /^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$/;
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidSafeHttpsUrl(value?: string): boolean {
  const clean = (value || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function isValidSafeWebUrl(value?: string): boolean {
  const clean = (value || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

function isValidFoundedYear(year?: number | null): boolean {
  if (typeof year !== 'number' || !Number.isFinite(year)) return false;
  const maxYear = new Date().getFullYear();
  return year >= 1800 && year <= maxYear;
}

interface FieldRule {
  label: string;
  weight: number;
  required: boolean;
  filled: (p: Partial<CompanyProfileFields>) => boolean;
}

const SECTION_RULES: Array<{
  key: CompanySectionKey;
  label: string;
  weight: number;
  fields: FieldRule[];
}> = [
  {
    key: 'basic',
    label: 'Basic Company Information',
    weight: 20,
    fields: [
      { label: 'Company Name', weight: 8, required: true, filled: (p) => (p.companyName || '').trim().length >= 2 },
      { label: 'Industry', weight: 6, required: true, filled: (p) => (p.industry || '').trim().length >= 2 },
      {
        label: 'Company Size',
        weight: 6,
        required: true,
        filled: (p) => COMPANY_SIZES.includes((p.companySize || '') as typeof COMPANY_SIZES[number]),
      },
    ],
  },
  {
    key: 'description',
    label: 'Company Description',
    weight: 20,
    fields: [
      { label: 'Tagline', weight: 5, required: true, filled: (p) => (p.tagline || '').trim().length >= 5 },
      {
        label: 'About Company (min 60 chars)',
        weight: 15,
        required: true,
        filled: (p) => (p.description || '').trim().length >= 60,
      },
    ],
  },
  {
    key: 'business',
    label: 'Business Information',
    weight: 20,
    fields: [
      { label: 'Company Type', weight: 6, required: true, filled: (p) => (p.companyType || '').trim().length >= 2 },
      { label: 'Founded Year', weight: 4, required: true, filled: (p) => isValidFoundedYear(p.foundedYear) },
      { label: 'Company Website', weight: 5, required: false, filled: (p) => isValidSafeWebUrl(p.website) },
      {
        label: 'Registration / License ID (Private)',
        weight: 5,
        required: false,
        filled: (p) => (p.registrationNumber || '').trim().length >= 3,
      },
    ],
  },
  {
    key: 'contact',
    label: 'Official Contact Information',
    weight: 15,
    fields: [
      {
        label: 'Official Email',
        weight: 8,
        required: true,
        filled: (p) => EMAIL_RE.test((p.officialEmail || '').trim()),
      },
      {
        label: 'Contact Role / Designation',
        weight: 3,
        required: true,
        filled: (p) => (p.contactPersonRole || '').trim().length >= 2,
      },
      {
        label: 'Official Phone',
        weight: 4,
        required: false,
        filled: (p) => (p.officialPhone || '').replace(/\D/g, '').length >= 7,
      },
    ],
  },
  {
    key: 'location',
    label: 'Address & Locations',
    weight: 15,
    fields: [
      { label: 'Country', weight: 5, required: true, filled: (p) => (p.country || '').trim().length >= 2 },
      { label: 'City', weight: 4, required: true, filled: (p) => (p.city || '').trim().length >= 2 },
      {
        label: 'Headquarters Address',
        weight: 4,
        required: true,
        filled: (p) => (p.headquarters || '').trim().length >= 5,
      },
      {
        label: 'Office Locations / Branches',
        weight: 2,
        required: false,
        filled: (p) => Array.isArray(p.officeLocations) && p.officeLocations.some((l) => l.trim().length >= 2),
      },
    ],
  },
  {
    key: 'branding',
    label: 'Branding & Social Links',
    weight: 10,
    fields: [
      { label: 'Company Logo URL (https)', weight: 4, required: false, filled: (p) => isValidSafeHttpsUrl(p.logoUrl) },
      { label: 'Brand Color', weight: 2, required: false, filled: (p) => HEX_COLOR_RE.test((p.brandColor || '').trim()) },
      { label: 'LinkedIn Page URL', weight: 4, required: false, filled: (p) => isValidSafeWebUrl(p.linkedInUrl) },
    ],
  },
];

/** Exact deterministic weighted profile completion shared with backend/lib/companyProfile.ts. */
export function computeCompanyCompletion(profile: Partial<CompanyProfileFields>): CompanyCompletionResult {
  const sections: CompanySectionCompletion[] = [];
  const missingRequired: string[] = [];
  const missingOptional: string[] = [];
  let rawEarned = 0;

  for (const sec of SECTION_RULES) {
    let secEarned = 0;
    const secMissingReq: string[] = [];
    const secMissingOpt: string[] = [];
    for (const f of sec.fields) {
      if (f.filled(profile)) {
        secEarned += f.weight;
      } else if (f.required) {
        secMissingReq.push(f.label);
        missingRequired.push(f.label);
      } else {
        secMissingOpt.push(f.label);
        missingOptional.push(f.label);
      }
    }
    rawEarned += secEarned;
    sections.push({
      key: sec.key,
      label: sec.label,
      weight: sec.weight,
      earned: secEarned,
      percentage: Math.round((secEarned / sec.weight) * 100),
      requiredComplete: secMissingReq.length === 0,
      missingRequired: secMissingReq,
      missingOptional: secMissingOpt,
    });
  }

  const requiredComplete = missingRequired.length === 0;
  const rawPercentage = Math.max(0, Math.min(100, Math.round(rawEarned)));
  // Hard invariant: company can never reach 100% if any required field is missing
  const overallPercentage = requiredComplete ? rawPercentage : Math.min(89, rawPercentage);
  const eligibleForVerification = requiredComplete && overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD;

  return {
    overallPercentage,
    rawPercentage,
    requiredComplete,
    eligibleForVerification,
    sections,
    missingRequired,
    missingOptional,
    suggestedStatus: eligibleForVerification ? 'eligible' : 'incomplete',
  };
}

export function buildPublicCompanyProjectionFields(
  companyId: string,
  fields: Partial<CompanyProfileFields>,
  profileCompletion: number
) {
  const cleanWebsite = (fields.website || '').trim();
  const safeWebsite = cleanWebsite && isValidSafeWebUrl(cleanWebsite)
    ? (/^https?:\/\//i.test(cleanWebsite) ? cleanWebsite : `https://${cleanWebsite}`).slice(0, 240)
    : '';
  const safeLogo = isValidSafeHttpsUrl(fields.logoUrl) ? (fields.logoUrl || '').trim().slice(0, 500) : '';
  const safeLinkedIn = (fields.linkedInUrl || '').trim() && isValidSafeWebUrl(fields.linkedInUrl)
    ? (/^https?:\/\//i.test((fields.linkedInUrl || '').trim())
      ? (fields.linkedInUrl || '').trim()
      : `https://${(fields.linkedInUrl || '').trim()}`
    ).slice(0, 240)
    : '';
  const safeFacebook = (fields.facebookUrl || '').trim() && isValidSafeWebUrl(fields.facebookUrl)
    ? (/^https?:\/\//i.test((fields.facebookUrl || '').trim())
      ? (fields.facebookUrl || '').trim()
      : `https://${(fields.facebookUrl || '').trim()}`
    ).slice(0, 240)
    : '';
  const safeTwitter = (fields.twitterUrl || '').trim() && isValidSafeWebUrl(fields.twitterUrl)
    ? (/^https?:\/\//i.test((fields.twitterUrl || '').trim())
      ? (fields.twitterUrl || '').trim()
      : `https://${(fields.twitterUrl || '').trim()}`
    ).slice(0, 240)
    : '';

  return {
    companyId,
    companyName: (fields.companyName || '').trim().slice(0, 120),
    industry: (fields.industry || '').trim().slice(0, 80),
    companySize: (fields.companySize || '').trim().slice(0, 20),
    tagline: (fields.tagline || '').trim().slice(0, 160),
    description: (fields.description || '').trim().slice(0, 2500),
    missionStatement: (fields.missionStatement || '').trim().slice(0, 800),
    companyType: (fields.companyType || '').trim().slice(0, 80),
    foundedYear: isValidFoundedYear(fields.foundedYear) ? Number(fields.foundedYear) : null,
    website: safeWebsite,
    country: (fields.country || '').trim().slice(0, 80),
    city: (fields.city || '').trim().slice(0, 80),
    headquarters: (fields.headquarters || '').trim().slice(0, 240),
    officeLocations: Array.isArray(fields.officeLocations)
      ? fields.officeLocations.map((l) => l.trim().slice(0, 100)).filter(Boolean).slice(0, 10)
      : [],
    logoUrl: safeLogo,
    brandColor: HEX_COLOR_RE.test((fields.brandColor || '').trim())
      ? (fields.brandColor || '').trim()
      : '#09090b',
    linkedInUrl: safeLinkedIn,
    facebookUrl: safeFacebook,
    twitterUrl: safeTwitter,
    profileCompletion: Math.max(0, Math.min(100, Math.round(profileCompletion))),
  };
}

export interface RejectionReasonPreset {
  id: string;
  label: string;
  text: string;
}

export const COMPANY_REJECTION_REASONS: RejectionReasonPreset[] = [
  {
    id: 'incomplete_info',
    label: 'Incomplete company details',
    text: 'Your company registration details are incomplete or lack enough information to verify your organization.',
  },
  {
    id: 'invalid_website',
    label: 'Invalid or unreachable website',
    text: 'The company website provided could not be verified, appears broken, or does not match the registered company.',
  },
  {
    id: 'unverified_email',
    label: 'Unverified email or domain mismatch',
    text: 'The registered email address does not match your official company domain or could not be validated.',
  },
  {
    id: 'identity_unverified',
    label: 'Unable to verify business identity',
    text: 'Our team could not confirm your organization as an active, legitimate recruiting business.',
  },
  {
    id: 'duplicate_account',
    label: 'Duplicate or suspicious registration',
    text: 'This submission appears to duplicate an existing company workspace or triggered our review safeguards.',
  },
  {
    id: 'missing_contact',
    label: 'Missing recruiter / contact info',
    text: 'Valid representative name, role, or official contact details are missing from your application.',
  },
  {
    id: 'policy_violation',
    label: 'Outside HireMe platform policy',
    text: 'This registration does not align with HireMe employer eligibility or acceptable use guidelines.',
  },
];

export const VERIFICATION_REJECTION_REASONS: RejectionReasonPreset[] = [
  {
    id: 'incomplete_profile',
    label: 'Incomplete or inaccurate profile',
    text: 'Required business profile information is incomplete, inconsistent, or contains inaccurate details.',
  },
  {
    id: 'docs_invalid',
    label: 'Supporting documents not verified',
    text: 'The submitted registration ID or verification documents could not be validated.',
  },
  {
    id: 'domain_mismatch',
    label: 'Website & email domain mismatch',
    text: 'Your official company email address does not match your listed company website or domain.',
  },
  {
    id: 'missing_hq',
    label: 'Unverified address or contact info',
    text: 'Headquarters address, city, or official contact details could not be confirmed.',
  },
  {
    id: 'duplicate_submission',
    label: 'Duplicate or suspicious submission',
    text: 'This verification request appears to duplicate another account or requires additional compliance review.',
  },
  {
    id: 'policy_requirements',
    label: 'Does not meet trust requirements',
    text: 'The company profile does not currently meet HireMe Trusted Company verification criteria.',
  },
];

export const ACCOUNT_SUSPENSION_REASONS: RejectionReasonPreset[] = [
  {
    id: 'suspicious_activity',
    label: 'Suspicious account activity',
    text: 'Unusual or suspicious login, posting, or candidate-contact activity was detected on your workspace.',
  },
  {
    id: 'policy_violation',
    label: 'Terms or policy violation',
    text: 'One or more job posts or actions violated HireMe employer terms of service or acceptable use guidelines.',
  },
  {
    id: 'misleading_jobs',
    label: 'Misleading or fraudulent job post',
    text: 'Reported or detected job listings contained misleading, inaccurate, or unverified role information.',
  },
  {
    id: 'candidate_complaints',
    label: 'Candidate reports or complaints',
    text: 'Multiple candidate complaints were raised regarding communication, hiring process, or privacy concerns.',
  },
  {
    id: 'compliance_review',
    label: 'Pending compliance / identity check',
    text: 'Your workspace is temporarily paused while our team completes a routine business identity or compliance check.',
  },
  {
    id: 'unauthorized_spam',
    label: 'Spam or unsolicited messaging',
    text: 'The account sent excessive, unsolicited, or irrelevant automated communications through HireMe.',
  },
  {
    id: 'billing_or_admin',
    label: 'Administrative hold',
    text: 'Your hiring workspace has been placed on a temporary administrative hold pending review.',
  },
];

export const ACCOUNT_REACTIVATION_REASONS: RejectionReasonPreset[] = [
  {
    id: 'issue_resolved',
    label: 'Reported issue resolved',
    text: 'The issue that triggered your temporary suspension has been verified as resolved by our team.',
  },
  {
    id: 'verification_passed',
    label: 'Identity & compliance verified',
    text: 'Your company identity and supporting documentation passed our administrator compliance review.',
  },
  {
    id: 'appeal_approved',
    label: 'Appeal reviewed & approved',
    text: 'We reviewed your appeal and supporting details and approved restoring full workspace access.',
  },
  {
    id: 'hold_lifted',
    label: 'Temporary hold completed',
    text: 'The scheduled administrative review hold is complete and your account is now active again.',
  },
  {
    id: 'policy_acknowledged',
    label: 'Policy corrections completed',
    text: 'Required updates to your job listings or workspace settings were completed in line with HireMe policy.',
  },
];

export const VERIFICATION_SUSPENSION_REASONS: RejectionReasonPreset[] = [
  {
    id: 'badge_compliance',
    label: 'Pending compliance re-check',
    text: 'Your public Trusted badge is paused while our team re-verifies your company credentials.',
  },
  {
    id: 'outdated_details',
    label: 'Outdated or changed business info',
    text: 'Key company details (website, domain, or registration info) changed and require re-verification.',
  },
  {
    id: 'badge_misuse',
    label: 'Reported badge or listing concern',
    text: 'A report involving your job listings or company profile is under review before restoring the badge.',
  },
  {
    id: 'domain_unreachable',
    label: 'Website or domain unreachable',
    text: 'Your listed company website or official email domain could not be reached during audit.',
  },
];

export const ACCOUNT_UNDER_REVIEW_REASONS: RejectionReasonPreset[] = [
  {
    id: 'routine_reverification',
    label: 'Routine compliance re-verification',
    text: 'Your active company account is undergoing a routine periodic re-verification check. Workspace access remains active during review.',
  },
  {
    id: 'profile_details_changed',
    label: 'Company profile details changed',
    text: 'Recent changes to company name, website, or official contact details triggered a verification review.',
  },
  {
    id: 'domain_recheck',
    label: 'Website or email domain re-check',
    text: 'We are re-checking your registered domain and public website availability to confirm continued ownership.',
  },
  {
    id: 'listing_audit',
    label: 'Reported listing or content check',
    text: 'An internal quality review is in progress for one or more recent job posts. Please respond if our team requests clarification.',
  },
  {
    id: 'updated_documents',
    label: 'Additional documents requested',
    text: 'Updated business registration or proof of representation is being reviewed before clearing this account check.',
  },
];
