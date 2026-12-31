/**
 * Authoritative backend company profile validation & weighted completion engine.
 * Weights MUST match frontend/src/lib/companyProfile.ts identically.
 * Zero AI discovery or external website scraping — strictly manual business data.
 */

export type CompanySectionKey =
  | 'basic'
  | 'description'
  | 'business'
  | 'contact'
  | 'location'
  | 'branding';

export interface CompanyProfileInput {
  companyName?: string;
  industry?: string;
  companySize?: string;
  tagline?: string;
  description?: string;
  missionStatement?: string;
  companyType?: string;
  foundedYear?: number | string | null;
  website?: string;
  registrationNumber?: string;
  officialEmail?: string;
  officialPhone?: string;
  contactPersonName?: string;
  contactPersonRole?: string;
  country?: string;
  city?: string;
  headquarters?: string;
  officeLocations?: string[];
  logoUrl?: string;
  brandColor?: string;
  linkedInUrl?: string;
  facebookUrl?: string;
  twitterUrl?: string;
}

export interface NormalizedCompanyProfile {
  companyName: string;
  industry: string;
  companySize: '1-10' | '11-50' | '51-200' | '201-1000' | '1000+' | '';
  tagline: string;
  description: string;
  missionStatement: string;
  companyType: string;
  foundedYear: number | null;
  website: string;
  registrationNumber: string;
  officialEmail: string;
  officialPhone: string;
  contactPersonName: string;
  contactPersonRole: string;
  country: string;
  city: string;
  headquarters: string;
  officeLocations: string[];
  logoUrl: string;
  brandColor: string;
  linkedInUrl: string;
  facebookUrl: string;
  twitterUrl: string;
}

export interface CompanySectionScore {
  key: CompanySectionKey;
  label: string;
  weight: number;
  earned: number;
  percentage: number;
  requiredComplete: boolean;
  missingRequired: string[];
  missingOptional: string[];
}

export interface CompanyCompletionSummary {
  overallPercentage: number;
  rawPercentage: number;
  requiredComplete: boolean;
  eligibleForVerification: boolean;
  sectionCompletion: Record<CompanySectionKey, number>;
  sections: CompanySectionScore[];
  missingRequired: string[];
  missingOptional: string[];
  suggestedStatus: 'incomplete' | 'eligible';
}

const COMPANY_SIZES = new Set(['1-10', '11-50', '51-200', '201-1000', '1000+']);
const EMAIL_RE = /^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeMultiline(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[<>`]/g, '').replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function normalizeUrl(raw: unknown, httpsOnly: boolean, maxLen: number): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean) return '';
  const candidate = /^https?:\/\//i.test(clean) ? clean : httpsOnly ? '' : `https://${clean}`;
  if (!candidate) return '';
  try {
    const parsed = new URL(candidate);
    if (httpsOnly && parsed.protocol !== 'https:') return '';
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || !host.includes('.')) return '';
    return parsed.toString().slice(0, maxLen);
  } catch {
    return '';
  }
}

function parseFoundedYear(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  const maxYear = new Date().getFullYear();
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1800 || num > maxYear) {
    return null;
  }
  return num;
}

export function normalizeAndValidateCompanyProfile(raw: CompanyProfileInput): {
  ok: true;
  normalized: NormalizedCompanyProfile;
  completion: CompanyCompletionSummary;
  publicProjection: Record<string, unknown>;
} | { ok: false; error: string } {
  const companyName = sanitizeText(raw.companyName, 120);
  if (companyName.length < 2) {
    return { ok: false, error: 'Company name must be at least 2 characters.' };
  }

  const rawWebsite = typeof raw.website === 'string' ? raw.website.trim() : '';
  const website = rawWebsite ? normalizeUrl(rawWebsite, false, 240) : '';
  if (rawWebsite && !website) {
    return { ok: false, error: 'Company website must be a valid public domain URL (e.g. https://yourcompany.com).' };
  }

  const rawLogo = typeof raw.logoUrl === 'string' ? raw.logoUrl.trim() : '';
  const logoUrl = rawLogo ? normalizeUrl(rawLogo, true, 500) : '';
  if (rawLogo && !logoUrl) {
    return { ok: false, error: 'Company logo URL must start with https:// and point to a valid host.' };
  }

  const rawLinkedIn = typeof raw.linkedInUrl === 'string' ? raw.linkedInUrl.trim() : '';
  const linkedInUrl = rawLinkedIn ? normalizeUrl(rawLinkedIn, false, 240) : '';
  if (rawLinkedIn && !linkedInUrl) {
    return { ok: false, error: 'LinkedIn URL must be a valid public URL.' };
  }

  const rawEmail = sanitizeText(raw.officialEmail, 140).toLowerCase();
  if (rawEmail && !EMAIL_RE.test(rawEmail)) {
    return { ok: false, error: 'Official company email must be a valid email address.' };
  }

  const rawSize = sanitizeText(raw.companySize, 20);
  const companySize = COMPANY_SIZES.has(rawSize)
    ? (rawSize as NormalizedCompanyProfile['companySize'])
    : '';

  const rawColor = sanitizeText(raw.brandColor, 20);
  const brandColor = HEX_COLOR_RE.test(rawColor) ? rawColor : '';

  const officeLocations = Array.isArray(raw.officeLocations)
    ? raw.officeLocations
        .map((item) => sanitizeText(item, 100))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const normalized: NormalizedCompanyProfile = {
    companyName,
    industry: sanitizeText(raw.industry, 80),
    companySize,
    tagline: sanitizeText(raw.tagline, 160),
    description: sanitizeMultiline(raw.description, 2500),
    missionStatement: sanitizeMultiline(raw.missionStatement, 800),
    companyType: sanitizeText(raw.companyType, 80),
    foundedYear: parseFoundedYear(raw.foundedYear),
    website,
    registrationNumber: sanitizeText(raw.registrationNumber, 120),
    officialEmail: rawEmail,
    officialPhone: sanitizeText(raw.officialPhone, 40),
    contactPersonName: sanitizeText(raw.contactPersonName, 120),
    contactPersonRole: sanitizeText(raw.contactPersonRole, 80),
    country: sanitizeText(raw.country, 80),
    city: sanitizeText(raw.city, 80),
    headquarters: sanitizeText(raw.headquarters, 240),
    officeLocations,
    logoUrl,
    brandColor,
    linkedInUrl,
    facebookUrl: normalizeUrl(raw.facebookUrl, false, 240),
    twitterUrl: normalizeUrl(raw.twitterUrl, false, 240),
  };

  const completion = computeBackendCompanyCompletion(normalized);
  const publicProjection = {
    companyName: normalized.companyName,
    industry: normalized.industry,
    companySize: normalized.companySize,
    tagline: normalized.tagline,
    description: normalized.description,
    missionStatement: normalized.missionStatement,
    companyType: normalized.companyType,
    foundedYear: normalized.foundedYear,
    website: normalized.website,
    country: normalized.country,
    city: normalized.city,
    headquarters: normalized.headquarters,
    officeLocations: normalized.officeLocations,
    logoUrl: normalized.logoUrl,
    brandColor: normalized.brandColor || '#09090b',
    linkedInUrl: normalized.linkedInUrl,
    facebookUrl: normalized.facebookUrl,
    twitterUrl: normalized.twitterUrl,
    profileCompletion: completion.overallPercentage,
  };

  return { ok: true, normalized, completion, publicProjection };
}

export function computeBackendCompanyCompletion(p: NormalizedCompanyProfile): CompanyCompletionSummary {
  const specs: Array<{
    key: CompanySectionKey;
    label: string;
    weight: number;
    fields: Array<{ label: string; weight: number; required: boolean; filled: boolean }>;
  }> = [
    {
      key: 'basic',
      label: 'Basic Company Information',
      weight: 20,
      fields: [
        { label: 'Company Name', weight: 8, required: true, filled: p.companyName.length >= 2 },
        { label: 'Industry', weight: 6, required: true, filled: p.industry.length >= 2 },
        { label: 'Company Size', weight: 6, required: true, filled: COMPANY_SIZES.has(p.companySize) },
      ],
    },
    {
      key: 'description',
      label: 'Company Description',
      weight: 20,
      fields: [
        { label: 'Tagline', weight: 5, required: true, filled: p.tagline.length >= 5 },
        { label: 'About Company (min 60 chars)', weight: 15, required: true, filled: p.description.length >= 60 },
      ],
    },
    {
      key: 'business',
      label: 'Business Information',
      weight: 20,
      fields: [
        { label: 'Company Type', weight: 6, required: true, filled: p.companyType.length >= 2 },
        { label: 'Founded Year', weight: 4, required: true, filled: p.foundedYear !== null },
        { label: 'Company Website', weight: 5, required: false, filled: p.website.length > 0 },
        { label: 'Registration / License ID (Private)', weight: 5, required: false, filled: p.registrationNumber.length >= 3 },
      ],
    },
    {
      key: 'contact',
      label: 'Official Contact Information',
      weight: 15,
      fields: [
        { label: 'Official Email', weight: 8, required: true, filled: EMAIL_RE.test(p.officialEmail) },
        { label: 'Contact Role / Designation', weight: 3, required: true, filled: p.contactPersonRole.length >= 2 },
        { label: 'Official Phone', weight: 4, required: false, filled: p.officialPhone.replace(/\D/g, '').length >= 7 },
      ],
    },
    {
      key: 'location',
      label: 'Address & Locations',
      weight: 15,
      fields: [
        { label: 'Country', weight: 5, required: true, filled: p.country.length >= 2 },
        { label: 'City', weight: 4, required: true, filled: p.city.length >= 2 },
        { label: 'Headquarters Address', weight: 4, required: true, filled: p.headquarters.length >= 5 },
        { label: 'Office Locations / Branches', weight: 2, required: false, filled: p.officeLocations.length > 0 },
      ],
    },
    {
      key: 'branding',
      label: 'Branding & Social Links',
      weight: 10,
      fields: [
        { label: 'Company Logo URL (https)', weight: 4, required: false, filled: p.logoUrl.length > 0 },
        { label: 'Brand Color', weight: 2, required: false, filled: HEX_COLOR_RE.test(p.brandColor) },
        { label: 'LinkedIn Page URL', weight: 4, required: false, filled: p.linkedInUrl.length > 0 },
      ],
    },
  ];

  const sections: CompanySectionScore[] = [];
  const sectionCompletion = {} as Record<CompanySectionKey, number>;
  const missingRequired: string[] = [];
  const missingOptional: string[] = [];
  let rawEarned = 0;

  for (const sec of specs) {
    let secEarned = 0;
    const secMissingReq: string[] = [];
    const secMissingOpt: string[] = [];
    for (const f of sec.fields) {
      if (f.filled) secEarned += f.weight;
      else if (f.required) {
        secMissingReq.push(f.label);
        missingRequired.push(f.label);
      } else {
        secMissingOpt.push(f.label);
        missingOptional.push(f.label);
      }
    }
    rawEarned += secEarned;
    const pct = Math.round((secEarned / sec.weight) * 100);
    sectionCompletion[sec.key] = pct;
    sections.push({
      key: sec.key,
      label: sec.label,
      weight: sec.weight,
      earned: secEarned,
      percentage: pct,
      requiredComplete: secMissingReq.length === 0,
      missingRequired: secMissingReq,
      missingOptional: secMissingOpt,
    });
  }

  const requiredComplete = missingRequired.length === 0;
  const rawPercentage = Math.max(0, Math.min(100, Math.round(rawEarned)));
  const overallPercentage = requiredComplete ? rawPercentage : Math.min(89, rawPercentage);
  const eligibleForVerification = requiredComplete && overallPercentage === 100;

  return {
    overallPercentage,
    rawPercentage,
    requiredComplete,
    eligibleForVerification,
    sectionCompletion,
    sections,
    missingRequired,
    missingOptional,
    suggestedStatus: eligibleForVerification ? 'eligible' : 'incomplete',
  };
}
