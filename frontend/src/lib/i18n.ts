import type { LanguageCode } from '../types';

export const copy = {
  en: {
    navWorkflow: 'Workflow',
    navAgents: 'AI Agents',
    navSecurity: 'Security',
    navPricing: 'Free Tier',
    signIn: 'Sign In',
    openDashboard: 'Open Dashboard',
    overview: 'Overview',
    jobStudio: 'AI Job Studio',
    applicants: 'CVs & AI Ranking',
    interviews: 'Mock Interviews',
    mailer: 'Top-N Mailer',
    retention: '24h Auto-Purge',
    superAdmin: 'Super Admin',
    signOut: 'Sign Out',
    createJob: 'Create AI Job Post',
    shareFacebook: 'Share on Facebook',
    copyApplyLink: 'Copy CV Drop Link',
    previewPortal: 'Open Candidate Page',
    rankWithAi: 'Rank & Shortlist with AI',
    completeHiring: 'Complete Hiring & Schedule 24h Purge',
    purgeNow: 'Purge CV Data Now',
  },
  bn: {
    navWorkflow: 'প্রক্রিয়া',
    navAgents: 'এআই এজেন্ট',
    navSecurity: 'নিরাপত্তা',
    navPricing: 'ফ্রি টিয়ার',
    signIn: 'সাইন ইন',
    openDashboard: 'ড্যাশবোর্ড খুলুন',
    overview: 'ওভারভিউ',
    jobStudio: 'এআই জব পোস্ট',
    applicants: 'সিভি ও র‍্যাংকিং',
    interviews: 'মক ইন্টারভিউ',
    mailer: 'টপ-এন মেইলার',
    retention: '২৪ ঘন্টা অটো-ক্লিনআপ',
    superAdmin: 'সুপার এডমিন',
    signOut: 'সাইন আউট',
    createJob: 'এআই জব পোস্ট বানান',
    shareFacebook: 'ফেসবুকে শেয়ার করুন',
    copyApplyLink: 'সিভি ড্রপ লিংক কপি',
    previewPortal: 'ক্যান্ডিডেট পেজ দেখুন',
    rankWithAi: 'এআই র‍্যাংক ও শর্টলিস্ট',
    completeHiring: 'হায়ারিং শেষ করুন (২৪ ঘন্টা রিমুভাল)',
    purgeNow: 'এখনই সিভি ডাটা রিমুভ করুন',
  },
} as const;

export function t(lang: LanguageCode, key: keyof typeof copy.en): string {
  return copy[lang][key] || copy.en[key];
}
