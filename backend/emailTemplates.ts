/**
 * Standardized Reusable Email Templates for HireMe Recruitment Workflows.
 *
 * All candidate communication across the platform consistently reuses these
 * three fixed, professional templates:
 *   1. final_interview_invite  — Final Interview Invitation
 *   2. mock_interview_invite   — Mock Interview Invitation (Link + Do-Not Rules)
 *   3. mock_not_selected       — Short, Polite Not-Selected Notice (Post-Mock)
 */

export type EmailTemplateId =
  | 'final_interview_invite'
  | 'mock_interview_invite'
  | 'mock_not_selected';

export interface RenderedEmailTemplate {
  templateId: EmailTemplateId;
  subject: string;
  textBody: string;
  htmlBody: string;
}

export interface EmailTemplateMeta {
  id: EmailTemplateId;
  title: string;
  audience: string;
  summary: string;
  subject: string;
  bodyPreview: string;
}

function cleanSingleLine(value: unknown, maxLen = 180): string {
  return String(value ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(value: unknown, maxLen = 1500): string {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\0/g, '')
    .trim()
    .slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function wrapHtmlEmail(companyName: string, headerTitle: string, innerHtml: string): string {
  const safeCompany = escapeHtml(companyName);
  const safeHeader = escapeHtml(headerTitle);
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<body style="margin:0;padding:24px 12px;background-color:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#171717;line-height:1.6;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e5e5e5;border-radius:10px;overflow:hidden;">',
    `<tr><td style="padding:20px 28px;background-color:#111827;color:#ffffff;"><div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#d1d5db;">${safeCompany}</div><div style="font-size:18px;font-weight:700;margin-top:4px;">${safeHeader}</div></td></tr>`,
    `<tr><td style="padding:28px;font-size:14px;color:#262626;">${innerHtml}</td></tr>`,
    `<tr><td style="padding:16px 28px;background-color:#fafafa;border-top:1px solid #ececec;font-size:12px;color:#737373;">Sent by the Hiring Team at ${safeCompany}</td></tr>`,
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

// ---------------------------------------------------------------------------
// Template 1: Final Interview Invitation (Professional & Well-Structured)
// ---------------------------------------------------------------------------
export interface FinalInterviewTemplateParams {
  fullName: string;
  companyName: string;
  jobTitle: string;
  interviewDate: string;
  interviewTime: string;
  meetingLink?: string;
  interviewMode?: 'online' | 'on_location';
  officeAddress?: string;
  mapsLink?: string;
  arrivalInstructions?: string;
  customMessage?: string;
  hadMockInterview?: boolean;
  emailSignature?: string;
}

export function renderFinalInterviewTemplate(
  params: FinalInterviewTemplateParams
): RenderedEmailTemplate {
  const fullName = cleanSingleLine(params.fullName || 'Candidate', 100) || 'Candidate';
  const company = cleanSingleLine(params.companyName || 'Our Company', 100) || 'Our Company';
  const role = cleanSingleLine(params.jobTitle || 'Open Position', 120) || 'Open Position';
  const date = cleanSingleLine(params.interviewDate || 'To be confirmed', 60) || 'To be confirmed';
  const time = cleanSingleLine(params.interviewTime || 'To be confirmed', 60) || 'To be confirmed';
  const isOnLocation = params.interviewMode === 'on_location';
  const linkOrVenue = cleanSingleLine(params.meetingLink || '', 300);
  const officeAddress = cleanSingleLine(params.officeAddress || '', 300);
  const mapsLink = cleanSingleLine(params.mapsLink || '', 300);
  const arrivalInstructions = cleanMultiline(params.arrivalInstructions || '', 500);
  const note = cleanMultiline(params.customMessage || '', 1200);
  const signature = cleanMultiline(params.emailSignature || '', 300);
  const hadMockInterview = params.hadMockInterview !== false;

  const subject = cleanSingleLine(`Final Interview Invitation — ${role} | ${company}`, 200);
  const introText = hadMockInterview
    ? `Thank you for your time and strong performance during the mock interview stage for the ${role} position at ${company}.`
    : `Thank you for your application and strong qualifications for the ${role} position at ${company}.`;

  const displayVenueText = isOnLocation
    ? officeAddress || linkOrVenue || 'Will be shared shortly'
    : linkOrVenue || 'Will be shared shortly';

  const textLines: string[] = [
    `Dear ${fullName},`,
    '',
    introText,
    '',
    `We are pleased to inform you that you have been selected for the ${isOnLocation ? 'Final On-Location Interview' : 'Final Interview'}.`,
    '',
    'FINAL INTERVIEW DETAILS',
    '--------------------------------------------------',
    `• Position: ${role}`,
    `• Company: ${company}`,
    `• Format: ${isOnLocation ? 'In-Person (On-Location)' : 'Online / Scheduled'}`,
    `• Date: ${date}`,
    `• Time: ${time}`,
    `• ${isOnLocation ? 'Office Address' : 'Location / Meeting Link'}: ${displayVenueText}`,
    ...(isOnLocation && mapsLink ? [`• Directions / Map: ${mapsLink}`] : []),
    '--------------------------------------------------',
    '',
    'BEFORE YOUR INTERVIEW',
    '• Please reply to this email to confirm your attendance.',
    '• Join or arrive at least 10 minutes before the scheduled time.',
    isOnLocation
      ? '• Please bring a valid photo ID and a printed or digital copy of your CV.'
      : '• For online interviews, please ensure a stable internet connection and a quiet setting.',
    '• Kindly let us know in advance if you need to request a reschedule.',
  ];

  if (isOnLocation && arrivalInstructions) {
    textLines.push('', 'ARRIVAL & RECEPTION INSTRUCTIONS', arrivalInstructions);
  }

  if (note) {
    textLines.push('', 'ADDITIONAL NOTE FROM THE HIRING TEAM', note);
  }

  textLines.push('', 'We look forward to speaking with you soon.', '', 'Best regards,', 'Hiring Team', company);
  if (signature) {
    textLines.push('', signature);
  }

  const linkHtml = displayVenueText
    ? !isOnLocation && isSafeHttpUrl(displayVenueText)
      ? `<a href="${escapeHtml(displayVenueText)}" style="color:#111827;font-weight:600;text-decoration:underline;">${escapeHtml(displayVenueText)}</a>`
      : escapeHtml(displayVenueText)
    : 'Will be shared shortly';

  const mapRowHtml =
    isOnLocation && mapsLink
      ? isSafeHttpUrl(mapsLink)
        ? `<tr><td style="color:#525252;"><strong>Map Link</strong></td><td><a href="${escapeHtml(mapsLink)}" style="color:#111827;font-weight:600;text-decoration:underline;">Open Google Maps</a></td></tr>`
        : `<tr><td style="color:#525252;"><strong>Map / Landmark</strong></td><td>${escapeHtml(mapsLink)}</td></tr>`
      : '';

  const arrivalHtml =
    isOnLocation && arrivalInstructions
      ? `<div style="margin:18px 0;padding:12px 14px;background-color:#fafafa;border:1px solid #e5e5e5;border-radius:6px;"><div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#404040;margin-bottom:4px;">Arrival &amp; Reception Instructions</div><div style="white-space:pre-wrap;">${escapeHtml(arrivalInstructions)}</div></div>`
      : '';

  const noteHtml = note
    ? `<div style="margin:18px 0;padding:12px 14px;background-color:#f9fafb;border-left:3px solid #111827;border-radius:4px;"><div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#404040;margin-bottom:4px;">Additional Note</div><div style="white-space:pre-wrap;">${escapeHtml(note)}</div></div>`
    : '';

  const introHtml = hadMockInterview
    ? `Thank you for your time and strong performance during the mock interview stage for the <strong>${escapeHtml(role)}</strong> position at <strong>${escapeHtml(company)}</strong>.`
    : `Thank you for your application and strong qualifications for the <strong>${escapeHtml(role)}</strong> position at <strong>${escapeHtml(company)}</strong>.`;

  const signatureHtml = signature
    ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid #ececec;font-size:12px;color:#525252;white-space:pre-wrap;">${escapeHtml(signature)}</div>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;">Dear <strong>${escapeHtml(fullName)}</strong>,</p>
    <p style="margin:0 0 14px;">${introHtml}</p>
    <p style="margin:0 0 18px;">We are pleased to inform you that you have been selected for the <strong>${isOnLocation ? 'Final On-Location Interview' : 'Final Interview'}</strong>.</p>
    <div style="margin:18px 0;padding:16px 18px;background-color:#fafafa;border:1px solid #e5e5e5;border-radius:8px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#525252;margin-bottom:10px;">Final Interview Details</div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="4" style="font-size:14px;">
        <tr><td style="color:#525252;width:155px;"><strong>Position</strong></td><td>${escapeHtml(role)}</td></tr>
        <tr><td style="color:#525252;"><strong>Company</strong></td><td>${escapeHtml(company)}</td></tr>
        <tr><td style="color:#525252;"><strong>Format</strong></td><td>${isOnLocation ? 'In-Person (On-Location)' : 'Online / Scheduled'}</td></tr>
        <tr><td style="color:#525252;"><strong>Date</strong></td><td>${escapeHtml(date)}</td></tr>
        <tr><td style="color:#525252;"><strong>Time</strong></td><td>${escapeHtml(time)}</td></tr>
        <tr><td style="color:#525252;"><strong>${isOnLocation ? 'Office Address' : 'Location / Link'}</strong></td><td>${linkHtml}</td></tr>
        ${mapRowHtml}
      </table>
    </div>
    ${arrivalHtml}
    <div style="margin:18px 0;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#525252;margin-bottom:8px;">Before Your Interview</div>
      <ul style="margin:0;padding-left:18px;color:#374151;">
        <li style="margin-bottom:6px;">Please reply to this email to confirm your attendance.</li>
        <li style="margin-bottom:6px;">Join or arrive at least 10 minutes before the scheduled time.</li>
        <li style="margin-bottom:6px;">${
          isOnLocation
            ? 'Please bring a valid photo ID and a copy of your CV.'
            : 'For online interviews, please ensure a stable internet connection and a quiet setting.'
        }</li>
        <li>Kindly let us know in advance if you need to request a reschedule.</li>
      </ul>
    </div>
    ${noteHtml}
    <p style="margin:18px 0 6px;">We look forward to speaking with you soon.</p>
    <p style="margin:14px 0 0;">Best regards,<br/><strong>Hiring Team</strong><br/>${escapeHtml(company)}</p>
    ${signatureHtml}
  `;

  return {
    templateId: 'final_interview_invite',
    subject,
    textBody: textLines.join('\n'),
    htmlBody: wrapHtmlEmail(company, 'Final Interview Invitation', htmlInner),
  };
}

// ---------------------------------------------------------------------------
// Template 2: Mock Interview Invitation (Link + Strict Proctoring Do-Not Rules)
// ---------------------------------------------------------------------------
export interface MockInterviewInviteTemplateParams {
  fullName: string;
  companyName: string;
  jobTitle: string;
  interviewUrl: string;
  scheduledAtText?: string;
  customMessage?: string;
  emailSignature?: string;
}

export function renderMockInterviewInviteTemplate(
  params: MockInterviewInviteTemplateParams
): RenderedEmailTemplate {
  const fullName = cleanSingleLine(params.fullName || 'Candidate', 100) || 'Candidate';
  const company = cleanSingleLine(params.companyName || 'Our Company', 100) || 'Our Company';
  const role = cleanSingleLine(params.jobTitle || 'Open Position', 120) || 'Open Position';
  const interviewUrl = cleanSingleLine(params.interviewUrl || '', 300);
  const schedule = cleanSingleLine(params.scheduledAtText || '', 120);
  const note = cleanMultiline(params.customMessage || '', 1200);
  const signature = cleanMultiline(params.emailSignature || '', 300);

  const subject = cleanSingleLine(`Mock Interview Invitation — ${role} | ${company}`, 200);
  const scheduleDisplay = schedule
    ? `Scheduled start: ${schedule}`
    : 'Available now (please complete in one sitting)';
  const safeInterviewLinkText = interviewUrl || 'Interview link will be shared separately.';

  const textLines: string[] = [
    `Dear ${fullName},`,
    '',
    `Congratulations! After reviewing your application for the ${role} position at ${company}, we are pleased to invite you to the Online Mock Interview round.`,
    '',
    'MOCK INTERVIEW ACCESS',
    '--------------------------------------------------',
    `• Position: ${role}`,
    `• Interview Link: ${safeInterviewLinkText}`,
    `• Schedule: ${scheduleDisplay}`,
    '--------------------------------------------------',
    '',
    'IMPORTANT RULES — WHAT YOU MUST NOT DO',
    'This session is automatically proctored for fairness. Strictly avoid the following:',
    '1. Do NOT switch browser tabs or open other windows/apps during the exam.',
    '2. Do NOT copy or paste text (clipboard paste is blocked and recorded).',
    '3. Do NOT exit fullscreen mode once the interview starts.',
    '4. Do NOT refresh, reload, or close the browser page mid-interview.',
    '5. Do NOT use AI tools, search engines, or external assistance.',
    '6. Do NOT share this private interview link with anyone else.',
    '',
    'PREPARATION TIP',
    '• Use a desktop/laptop with a stable internet connection and complete the session in one sitting.',
  ];

  if (note) {
    textLines.push('', 'ADDITIONAL NOTE FROM THE HIRING TEAM', note);
  }

  textLines.push('', 'We wish you the very best of luck!', '', 'Best regards,', 'Hiring Team', company);
  if (signature) {
    textLines.push('', signature);
  }

  const safeButtonHtml = isSafeHttpUrl(interviewUrl)
    ? `<div style="margin:14px 0 8px;"><a href="${escapeHtml(interviewUrl)}" style="display:inline-block;padding:10px 18px;background-color:#111827;color:#ffffff;text-decoration:none;font-weight:600;border-radius:6px;font-size:13px;">Start Mock Interview</a></div><div style="font-size:12px;color:#525252;word-break:break-all;">Direct link: <a href="${escapeHtml(interviewUrl)}" style="color:#111827;">${escapeHtml(interviewUrl)}</a></div>`
    : `<div style="font-size:13px;word-break:break-all;">${escapeHtml(safeInterviewLinkText)}</div>`;

  const noteHtml = note
    ? `<div style="margin:18px 0;padding:12px 14px;background-color:#f9fafb;border-left:3px solid #111827;border-radius:4px;"><div style="font-size:12px;font-weight:700;text-transform:uppercase;color:#404040;margin-bottom:4px;">Additional Note</div><div style="white-space:pre-wrap;">${escapeHtml(note)}</div></div>`
    : '';

  const signatureHtml = signature
    ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid #ececec;font-size:12px;color:#525252;white-space:pre-wrap;">${escapeHtml(signature)}</div>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;">Dear <strong>${escapeHtml(fullName)}</strong>,</p>
    <p style="margin:0 0 16px;">Congratulations! After reviewing your application for the <strong>${escapeHtml(role)}</strong> position at <strong>${escapeHtml(company)}</strong>, we are pleased to invite you to the <strong>Online Mock Interview</strong> round.</p>
    <div style="margin:18px 0;padding:16px 18px;background-color:#fafafa;border:1px solid #e5e5e5;border-radius:8px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#525252;margin-bottom:8px;">Mock Interview Access</div>
      <div style="font-size:13px;color:#404040;margin-bottom:4px;"><strong>Position:</strong> ${escapeHtml(role)}</div>
      <div style="font-size:13px;color:#404040;margin-bottom:8px;"><strong>Schedule:</strong> ${escapeHtml(scheduleDisplay)}</div>
      ${safeButtonHtml}
    </div>
    <div style="margin:18px 0;padding:16px 18px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#92400e;margin-bottom:8px;">Important Rules — What You Must NOT Do</div>
      <p style="margin:0 0 10px;font-size:13px;color:#78350f;">This session is automatically proctored to ensure a fair assessment. Please strictly avoid the following:</p>
      <ol style="margin:0;padding-left:18px;font-size:13px;color:#78350f;">
        <li style="margin-bottom:5px;"><strong>Do NOT</strong> switch browser tabs or open other windows/applications during the interview.</li>
        <li style="margin-bottom:5px;"><strong>Do NOT</strong> copy or paste text (clipboard paste is blocked and recorded).</li>
        <li style="margin-bottom:5px;"><strong>Do NOT</strong> exit fullscreen mode once the interview starts.</li>
        <li style="margin-bottom:5px;"><strong>Do NOT</strong> refresh, reload, or close the browser page mid-interview.</li>
        <li style="margin-bottom:5px;"><strong>Do NOT</strong> use AI tools, search engines, or external assistance.</li>
        <li><strong>Do NOT</strong> share this private interview link with anyone else.</li>
      </ol>
    </div>
    <p style="margin:14px 0;font-size:13px;color:#404040;"><strong>Preparation Tip:</strong> Use a desktop or laptop with a stable internet connection and complete the interview in one uninterrupted sitting.</p>
    ${noteHtml}
    <p style="margin:16px 0 6px;">We wish you the very best of luck!</p>
    <p style="margin:14px 0 0;">Best regards,<br/><strong>Hiring Team</strong><br/>${escapeHtml(company)}</p>
    ${signatureHtml}
  `;

  return {
    templateId: 'mock_interview_invite',
    subject,
    textBody: textLines.join('\n'),
    htmlBody: wrapHtmlEmail(company, 'Mock Interview Invitation', htmlInner),
  };
}

// ---------------------------------------------------------------------------
// Template 3: Mock Interview Completed — Not Selected (Short, Polite, Professional)
// ---------------------------------------------------------------------------
export interface MockNotSelectedTemplateParams {
  fullName: string;
  companyName: string;
  jobTitle: string;
  customMessage?: string;
  hadMockInterview?: boolean;
  emailSignature?: string;
}

export function renderMockNotSelectedTemplate(
  params: MockNotSelectedTemplateParams
): RenderedEmailTemplate {
  const fullName = cleanSingleLine(params.fullName || 'Candidate', 100) || 'Candidate';
  const company = cleanSingleLine(params.companyName || 'Our Company', 100) || 'Our Company';
  const role = cleanSingleLine(params.jobTitle || 'Open Position', 120) || 'Open Position';
  const note = cleanMultiline(params.customMessage || '', 1200);
  const signature = cleanMultiline(params.emailSignature || '', 300);
  const hadMockInterview = params.hadMockInterview !== false;

  const subject = cleanSingleLine(`Update on Your Application — ${role} | ${company}`, 200);
  const openingText = hadMockInterview
    ? `Thank you for taking the time to complete the mock interview for the ${role} position at ${company}. We truly appreciate your effort and interest in joining our team.`
    : `Thank you for applying for the ${role} position at ${company}. We truly appreciate your time and interest in joining our team.`;
  const decisionText = hadMockInterview
    ? 'After careful review, we regret to inform you that we will not be moving forward with your application to the final interview stage for this role. This was a difficult decision given the strong group of candidates we evaluated.'
    : 'After careful review of your application, we regret to inform you that we will not be moving forward with your candidacy for this role at this time. This was a difficult decision given the strong group of applicants we reviewed.';

  const textLines: string[] = [
    `Dear ${fullName},`,
    '',
    openingText,
    '',
    decisionText,
    '',
    'We would be happy to keep your profile in mind for future opportunities that match your background.',
  ];

  if (note) {
    textLines.push('', note);
  }

  textLines.push(
    '',
    'Thank you once again for your time, and we wish you every success in your career ahead.',
    '',
    'Warm regards,',
    'Hiring Team',
    company
  );
  if (signature) {
    textLines.push('', signature);
  }

  const noteHtml = note
    ? `<p style="margin:0 0 14px;white-space:pre-wrap;color:#374151;">${escapeHtml(note)}</p>`
    : '';

  const openingHtml = hadMockInterview
    ? `Thank you for taking the time to complete the mock interview for the <strong>${escapeHtml(role)}</strong> position at <strong>${escapeHtml(company)}</strong>. We truly appreciate your effort and interest in joining our team.`
    : `Thank you for applying for the <strong>${escapeHtml(role)}</strong> position at <strong>${escapeHtml(company)}</strong>. We truly appreciate your time and interest in joining our team.`;

  const signatureHtml = signature
    ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid #ececec;font-size:12px;color:#525252;white-space:pre-wrap;">${escapeHtml(signature)}</div>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;">Dear <strong>${escapeHtml(fullName)}</strong>,</p>
    <p style="margin:0 0 14px;">${openingHtml}</p>
    <p style="margin:0 0 14px;">${escapeHtml(decisionText)}</p>
    <p style="margin:0 0 14px;">We would be happy to keep your profile in mind for future opportunities that match your background.</p>
    ${noteHtml}
    <p style="margin:0 0 14px;">Thank you once again for your time, and we wish you every success in your career ahead.</p>
    <p style="margin:14px 0 0;">Warm regards,<br/><strong>Hiring Team</strong><br/>${escapeHtml(company)}</p>
    ${signatureHtml}
  `;

  return {
    templateId: 'mock_not_selected',
    subject,
    textBody: textLines.join('\n'),
    htmlBody: wrapHtmlEmail(company, 'Application Update', htmlInner),
  };
}

// ---------------------------------------------------------------------------
// Catalog Preview Helper (for Dashboard "Reusable Templates" Inspector)
// ---------------------------------------------------------------------------
export function getEmailTemplateCatalog(sample?: {
  companyName?: string;
  jobTitle?: string;
  origin?: string;
}): EmailTemplateMeta[] {
  const companyName = cleanSingleLine(sample?.companyName || 'Your Company', 100) || 'Your Company';
  const jobTitle = cleanSingleLine(sample?.jobTitle || 'Software Engineer', 120) || 'Software Engineer';
  const origin = cleanSingleLine(sample?.origin || 'https://your-hireme-domain.com', 160).replace(/\/+$/, '');

  const finalSample = renderFinalInterviewTemplate({
    fullName: '{{Candidate Name}}',
    companyName,
    jobTitle,
    interviewDate: '{{Interview Date}}',
    interviewTime: '{{Interview Time}}',
    meetingLink: '{{Meeting Link / Office Address}}',
  });

  const mockSample = renderMockInterviewInviteTemplate({
    fullName: '{{Candidate Name}}',
    companyName,
    jobTitle,
    interviewUrl: `${origin}/interview/{{unique-session-id}}`,
  });

  const notSelectedSample = renderMockNotSelectedTemplate({
    fullName: '{{Candidate Name}}',
    companyName,
    jobTitle,
  });

  return [
    {
      id: 'final_interview_invite',
      title: '1. Final Interview Invitation',
      audience: 'Top candidates selected for the Final Interview',
      summary: 'Professional, structured invitation with interview schedule, meeting link/venue, and preparation checklist.',
      subject: finalSample.subject,
      bodyPreview: finalSample.textBody,
    },
    {
      id: 'mock_interview_invite',
      title: '2. Mock Interview Invitation & Rules',
      audience: 'Shortlisted candidates invited to the Mock Interview',
      summary: 'Structured invite containing the candidate’s unique Mock Interview link and clear Do-Not proctoring rules.',
      subject: mockSample.subject,
      bodyPreview: mockSample.textBody,
    },
    {
      id: 'mock_not_selected',
      title: '3. Rejection / Not Selected Notice',
      audience: 'Candidates not selected for the next stage (after mock interview or screening)',
      summary: 'Short, warm, professional, and polite update customized for whether the candidate completed a mock interview.',
      subject: notSelectedSample.subject,
      bodyPreview: notSelectedSample.textBody,
    },
  ];
}

// ---------------------------------------------------------------------------
// Platform Admin → Company Account & Verification Decision Emails
// ---------------------------------------------------------------------------
export type CompanyDecisionEmailType =
  | 'account_approved'
  | 'account_rejected'
  | 'account_suspended'
  | 'account_reactivated'
  | 'verification_approved'
  | 'verification_changes_requested'
  | 'verification_rejected'
  | 'verification_suspended'
  | 'verification_revoked';

export interface CompanyDecisionEmailParams {
  decision: CompanyDecisionEmailType;
  companyName: string;
  contactName?: string;
  recipientEmail?: string;
  reason?: string;
  dashboardUrl?: string;
  trustGrantType?: 'profile_100' | 'profile_95' | 'admin_trust';
}

function formatDecisionDate(): string {
  try {
    return new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatReasonBulletsText(reason: string): string {
  const lines = reason
    .split('\n')
    .map((l) => l.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (lines.length <= 1) return lines[0] || reason;
  return lines.map((l) => `• ${l}`).join('\n');
}

function formatReasonBulletsHtml(reason: string, textColor: string): string {
  const lines = reason
    .split('\n')
    .map((l) => l.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (lines.length <= 1) {
    return `<p style="margin:0;color:${textColor};font-size:14px;line-height:1.55;white-space:pre-wrap;">${escapeHtml(lines[0] || reason)}</p>`;
  }
  const items = lines
    .map(
      (line) =>
        `<li style="margin:0 0 6px;color:${textColor};font-size:14px;line-height:1.5;">${escapeHtml(line)}</li>`
    )
    .join('');
  return `<ul style="margin:0;padding-left:18px;">${items}</ul>`;
}

function wrapBrandedDecisionEmail(opts: {
  eyebrow: string;
  headerTitle: string;
  headerSubtitle: string;
  headerBg: string;
  accentBar: string;
  innerHtml: string;
  footerNote: string;
}): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head>',
    '<body style="margin:0;padding:28px 12px;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#18181b;line-height:1.6;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:12px;overflow:hidden;">',
    `<tr><td style="height:5px;background-color:${opts.accentBar};font-size:0;line-height:0;">&nbsp;</td></tr>`,
    `<tr><td style="padding:26px 32px;background-color:${opts.headerBg};color:#ffffff;">` +
      `<div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;opacity:0.82;">${escapeHtml(opts.eyebrow)}</div>` +
      `<div style="font-size:22px;font-weight:700;letter-spacing:-0.02em;margin-top:6px;line-height:1.25;">${escapeHtml(opts.headerTitle)}</div>` +
      `<div style="font-size:13px;opacity:0.88;margin-top:6px;line-height:1.45;">${escapeHtml(opts.headerSubtitle)}</div>` +
    '</td></tr>',
    `<tr><td style="padding:30px 32px;font-size:14px;color:#27272a;">${opts.innerHtml}</td></tr>`,
    '<tr><td style="padding:18px 32px;background-color:#fafafa;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;line-height:1.5;">' +
      `<div style="font-weight:600;color:#3f3f46;margin-bottom:2px;">HireMe Recruitment Platform</div>` +
      `<div>${escapeHtml(opts.footerNote)}</div>` +
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');
}

function renderSummaryTableHtml(rows: Array<{ label: string; value: string; valueColor?: string }>): string {
  const trs = rows
    .map(
      (r, idx) =>
        `<tr>` +
        `<td style="padding:9px 14px;font-size:12px;font-weight:600;color:#71717a;width:36%;${idx < rows.length - 1 ? 'border-bottom:1px solid #e4e4e7;' : ''}">${escapeHtml(r.label)}</td>` +
        `<td style="padding:9px 14px;font-size:13px;font-weight:600;color:${r.valueColor || '#18181b'};${idx < rows.length - 1 ? 'border-bottom:1px solid #e4e4e7;' : ''}">${escapeHtml(r.value)}</td>` +
        `</tr>`
    )
    .join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;background-color:#fafafa;border:1px solid #e4e4e7;border-radius:8px;border-collapse:separate;overflow:hidden;">${trs}</table>`;
}

/**
 * Dedicated Template 1: Company / Verification Approved Email
 */
function renderCompanyApprovedEmail(opts: {
  isBadgeApproval: boolean;
  company: string;
  contact: string;
  recipientEmail: string;
  safeUrl: string;
  reason: string;
  trustGrantType?: 'profile_100' | 'profile_95' | 'admin_trust';
}): { subject: string; textBody: string; htmlBody: string } {
  const decisionDate = formatDecisionDate();
  const statusLabel = opts.isBadgeApproval ? 'Trusted & Verified' : 'Approved & Active';
  const subject = opts.isBadgeApproval
    ? `Congratulations! Trusted Company Badge Activated — ${opts.company}`
    : `Welcome to HireMe — Your Workspace Is Approved (${opts.company})`;

  const sourceLine =
    opts.trustGrantType === 'admin_trust'
      ? 'Activated directly by a HireMe Super Admin under Admin Trust review.'
      : opts.trustGrantType === 'profile_95'
        ? 'Your profile met the 95%+ completeness threshold and passed administrator verification.'
        : 'Your profile achieved 100% completion and passed administrator verification.';

  const leadParagraph = opts.isBadgeApproval
    ? `We are pleased to let you know that ${opts.company} has been officially verified and awarded the HireMe Trusted Company badge. ${sourceLine}`
    : `We are pleased to welcome ${opts.company} to HireMe. Our administration team has reviewed and approved your company account, and your hiring workspace is now fully active and ready to use.`;

  const checklistTitle = opts.isBadgeApproval
    ? 'What Your Trusted Badge Unlocks'
    : 'Get Started With Your Hiring Workspace';

  const checklistItems = opts.isBadgeApproval
    ? [
        'Verified badge live on your public company career page',
        'Trusted mark automatically displayed across all published job posts',
        'Higher candidate confidence and improved application conversion',
        'Priority credibility indicator during automated recruitment workflows',
      ]
    : [
        'Publish structured job posts with custom requirements and deadlines',
        'Share branded public career pages and CV auto-fill application links',
        'Run automated AI CV screening, scoring, and candidate shortlisting',
        'Invite mock interview candidates and send final interview invitations',
      ];

  const tipNote = opts.isBadgeApproval
    ? 'Keep your company profile up to date to maintain uninterrupted verification status. If your business details change significantly, update them inside Company Profile.'
    : 'Tip: Complete at least 95% of your Company Profile (including required business details) to become eligible for the public Trusted / Verified Company badge.';

  const ctaLabel = opts.isBadgeApproval ? 'View Public Company Page' : 'Open HireMe Workspace';

  const summaryRows: Array<{ label: string; value: string; valueColor?: string }> = [
    { label: 'Company', value: opts.company },
    ...(opts.recipientEmail ? [{ label: 'Registered Email', value: opts.recipientEmail }] : []),
    { label: 'Account Status', value: statusLabel, valueColor: '#047857' },
    { label: 'Approved On', value: decisionDate },
  ];

  const textLines: string[] = [
    `Hello ${opts.contact},`,
    '',
    opts.isBadgeApproval
      ? `TRUSTED COMPANY BADGE ACTIVATED — ${opts.company}`
      : `WORKSPACE APPROVED — ${opts.company}`,
    '',
    leadParagraph,
    '',
    'Account Summary',
    `• Company: ${opts.company}`,
    ...(opts.recipientEmail ? [`• Registered Email: ${opts.recipientEmail}`] : []),
    `• Status: ${statusLabel}`,
    `• Approved On: ${decisionDate}`,
  ];

  if (opts.reason) {
    textLines.push('', 'Note from Administration:', opts.reason);
  }

  textLines.push('', `${checklistTitle}:`);
  checklistItems.forEach((item, idx) => textLines.push(`${idx + 1}. ${item}`));
  textLines.push('', tipNote);
  if (opts.safeUrl) {
    textLines.push('', `${ctaLabel}: ${opts.safeUrl}`);
  }
  textLines.push(
    '',
    'If you have any questions or need assistance setting up your first job post, simply reply to this email and our team will be happy to help.',
    '',
    'Warm regards,',
    'HireMe Administration Team',
    'HireMe Recruitment Platform'
  );

  const checklistHtml = checklistItems
    .map(
      (item, idx) =>
        `<tr>` +
        `<td style="padding:7px 10px 7px 0;vertical-align:top;width:28px;">` +
        `<div style="width:22px;height:22px;border-radius:999px;background-color:#d1fae5;color:#065f46;font-size:12px;font-weight:700;text-align:center;line-height:22px;">${idx + 1}</div>` +
        `</td>` +
        `<td style="padding:7px 0;font-size:13.5px;color:#27272a;line-height:1.45;">${escapeHtml(item)}</td>` +
        `</tr>`
    )
    .join('');

  const noteHtml = opts.reason
    ? `<div style="margin:18px 0;padding:14px 16px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-left:4px solid #059669;border-radius:6px;">` +
      `<div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#065f46;margin-bottom:4px;">Note from Administration</div>` +
      `<div style="font-size:13.5px;color:#064e3b;white-space:pre-wrap;line-height:1.5;">${escapeHtml(opts.reason)}</div></div>`
    : '';

  const ctaHtml = opts.safeUrl
    ? `<div style="margin:26px 0 10px;">` +
      `<a href="${escapeHtml(opts.safeUrl)}" style="display:inline-block;padding:12px 24px;background-color:#065f46;color:#ffffff;text-decoration:none;font-size:13.5px;font-weight:600;border-radius:8px;">${escapeHtml(ctaLabel)}</a>` +
      `</div>` +
      `<p style="margin:0 0 18px;font-size:11.5px;color:#71717a;word-break:break-all;">Or copy this link into your browser: <a href="${escapeHtml(opts.safeUrl)}" style="color:#065f46;text-decoration:underline;">${escapeHtml(opts.safeUrl)}</a></p>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;font-size:15px;">Hello <strong>${escapeHtml(opts.contact)}</strong>,</p>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#27272a;">${escapeHtml(leadParagraph)}</p>
    ${renderSummaryTableHtml(summaryRows)}
    ${noteHtml}
    <div style="margin:22px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.02em;color:#18181b;">${escapeHtml(checklistTitle)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:6px 0 18px;">${checklistHtml}</table>
    <div style="margin:18px 0;padding:13px 16px;background-color:#f4f4f5;border-radius:8px;font-size:12.5px;color:#3f3f46;line-height:1.55;">
      ${escapeHtml(tipNote)}
    </div>
    ${ctaHtml}
    <p style="margin:18px 0 14px;font-size:13.5px;color:#3f3f46;line-height:1.6;">
      If you have any questions or need assistance getting started, simply reply to this email and our team will be glad to help.
    </p>
    <p style="margin:22px 0 0;font-size:14px;color:#18181b;">
      Warm regards,<br/>
      <strong>HireMe Administration Team</strong><br/>
      <span style="font-size:12px;color:#71717a;">Employer Onboarding &amp; Trust</span>
    </p>
  `;

  return {
    subject: cleanSingleLine(subject, 200),
    textBody: textLines.join('\n'),
    htmlBody: wrapBrandedDecisionEmail({
      eyebrow: 'HireMe · Account Approval',
      headerTitle: opts.isBadgeApproval ? 'Trusted Badge Activated' : 'Your Workspace Is Approved',
      headerSubtitle: opts.isBadgeApproval
        ? `${opts.company} is now officially verified on HireMe.`
        : `${opts.company} is ready to post jobs and hire candidates.`,
      headerBg: '#064e3b',
      accentBar: '#10b981',
      innerHtml: htmlInner,
      footerNote: 'This confirmation was sent automatically when an administrator approved your company.',
    }),
  };
}

/**
 * Dedicated Template 2: Company / Verification Rejected Email
 */
function renderCompanyRejectedEmail(opts: {
  isBadgeRejection: boolean;
  company: string;
  contact: string;
  recipientEmail: string;
  safeUrl: string;
  reason: string;
}): { subject: string; textBody: string; htmlBody: string } {
  const decisionDate = formatDecisionDate();
  const statusLabel = opts.isBadgeRejection ? 'Verification Declined' : 'Not Approved';
  const subject = opts.isBadgeRejection
    ? `Company Verification Decision — ${opts.company}`
    : `Important Update Regarding Your HireMe Application — ${opts.company}`;

  const leadParagraph = opts.isBadgeRejection
    ? `Thank you for submitting ${opts.company} for the HireMe Trusted Company badge. After reviewing your company profile and submitted information, our administration team is unable to approve verification at this time.`
    : `Thank you for registering ${opts.company} on HireMe. After carefully reviewing your workspace registration, our administration team is unable to approve your company account at this time.`;

  const fallbackReason =
    'Your submitted company information did not meet our current verification requirements. Please review your profile details and contact our team for clarification.';
  const finalReason = opts.reason || fallbackReason;

  const restrictionLine = opts.isBadgeRejection
    ? 'Your public Trusted / Verified badge remains inactive until the items above are addressed and re-verified.'
    : 'While your application remains in this status, recruiting features such as job publishing and automated candidate screening are restricted.';

  const nextSteps = opts.isBadgeRejection
    ? [
        'Carefully review the verification feedback listed above.',
        'Update your Company Profile details, website, or supporting documentation.',
        'Resubmit your profile for verification review or reply to this email with clarification.',
      ]
    : [
        'Review the specific reason(s) provided by our administration team above.',
        'Prepare accurate company details, business contact info, or verification proof.',
        'Reply directly to this email with the updated information to request another review.',
      ];

  const ctaLabel = opts.isBadgeRejection ? 'Update Company Profile' : 'Review Your Workspace';

  const summaryRows: Array<{ label: string; value: string; valueColor?: string }> = [
    { label: 'Company', value: opts.company },
    ...(opts.recipientEmail ? [{ label: 'Registered Email', value: opts.recipientEmail }] : []),
    { label: 'Decision Status', value: statusLabel, valueColor: '#b91c1c' },
    { label: 'Reviewed On', value: decisionDate },
  ];

  const textLines: string[] = [
    `Hello ${opts.contact},`,
    '',
    opts.isBadgeRejection
      ? `COMPANY VERIFICATION UPDATE — ${opts.company}`
      : `APPLICATION NOT APPROVED — ${opts.company}`,
    '',
    leadParagraph,
    '',
    'Decision Summary',
    `• Company: ${opts.company}`,
    ...(opts.recipientEmail ? [`• Registered Email: ${opts.recipientEmail}`] : []),
    `• Status: ${statusLabel}`,
    `• Reviewed On: ${decisionDate}`,
    '',
    'Reason(s) for Rejection:',
    formatReasonBulletsText(finalReason),
    '',
    restrictionLine,
    '',
    'How to Resolve & Request Re-Review:',
  ];
  nextSteps.forEach((step, idx) => textLines.push(`${idx + 1}. ${step}`));
  if (opts.safeUrl) {
    textLines.push('', `${ctaLabel}: ${opts.safeUrl}`);
  }
  textLines.push(
    '',
    'If you believe this decision was made in error or would like to share additional details about your organization, please reply directly to this email.',
    '',
    'Sincerely,',
    'HireMe Administration Team',
    'Trust & Compliance Review'
  );

  const stepsHtml = nextSteps
    .map(
      (step, idx) =>
        `<tr>` +
        `<td style="padding:7px 10px 7px 0;vertical-align:top;width:28px;">` +
        `<div style="width:22px;height:22px;border-radius:999px;background-color:#f4f4f5;color:#18181b;font-size:12px;font-weight:700;text-align:center;line-height:22px;">${idx + 1}</div>` +
        `</td>` +
        `<td style="padding:7px 0;font-size:13.5px;color:#27272a;line-height:1.45;">${escapeHtml(step)}</td>` +
        `</tr>`
    )
    .join('');

  const ctaHtml = opts.safeUrl
    ? `<div style="margin:24px 0 10px;">` +
      `<a href="${escapeHtml(opts.safeUrl)}" style="display:inline-block;padding:12px 24px;background-color:#18181b;color:#ffffff;text-decoration:none;font-size:13.5px;font-weight:600;border-radius:8px;">${escapeHtml(ctaLabel)}</a>` +
      `</div>` +
      `<p style="margin:0 0 18px;font-size:11.5px;color:#71717a;word-break:break-all;">Or copy this link into your browser: <a href="${escapeHtml(opts.safeUrl)}" style="color:#18181b;text-decoration:underline;">${escapeHtml(opts.safeUrl)}</a></p>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;font-size:15px;">Hello <strong>${escapeHtml(opts.contact)}</strong>,</p>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#27272a;">${escapeHtml(leadParagraph)}</p>
    ${renderSummaryTableHtml(summaryRows)}
    <div style="margin:22px 0;padding:16px 18px;background-color:#fef2f2;border:1px solid #fecaca;border-left:4px solid #b91c1c;border-radius:8px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#991b1b;margin-bottom:8px;">Reason(s) for Rejection</div>
      ${formatReasonBulletsHtml(finalReason, '#7f1d1d')}
    </div>
    <p style="margin:0 0 18px;font-size:13.5px;color:#3f3f46;line-height:1.6;">${escapeHtml(restrictionLine)}</p>
    <div style="margin:22px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.02em;color:#18181b;">How to Resolve &amp; Request Re-Review</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:6px 0 18px;">${stepsHtml}</table>
    ${ctaHtml}
    <p style="margin:18px 0 14px;font-size:13.5px;color:#3f3f46;line-height:1.6;">
      If you believe this decision was made in error or would like to provide additional documentation, simply reply to this email and our review team will follow up.
    </p>
    <p style="margin:22px 0 0;font-size:14px;color:#18181b;">
      Sincerely,<br/>
      <strong>HireMe Administration Team</strong><br/>
      <span style="font-size:12px;color:#71717a;">Trust &amp; Compliance Review</span>
    </p>
  `;

  return {
    subject: cleanSingleLine(subject, 200),
    textBody: textLines.join('\n'),
    htmlBody: wrapBrandedDecisionEmail({
      eyebrow: 'HireMe · Review Decision',
      headerTitle: opts.isBadgeRejection ? 'Verification Not Approved' : 'Application Not Approved',
      headerSubtitle: `Decision update for ${opts.company}`,
      headerBg: '#18181b',
      accentBar: '#b91c1c',
      innerHtml: htmlInner,
      footerNote: 'This notification includes the official review decision recorded by the HireMe administration team.',
    }),
  };
}

/**
 * Dedicated Template 3: Account / Verification Suspended Email
 */
function renderCompanySuspendedEmail(opts: {
  isBadgeSuspension: boolean;
  company: string;
  contact: string;
  recipientEmail: string;
  safeUrl: string;
  reason: string;
}): { subject: string; textBody: string; htmlBody: string } {
  const decisionDate = formatDecisionDate();
  const statusLabel = opts.isBadgeSuspension ? 'Verification Suspended' : 'Account Suspended';
  const subject = opts.isBadgeSuspension
    ? `Company Verification Suspended — ${opts.company}`
    : `Important Notice: Your HireMe Account Has Been Suspended — ${opts.company}`;

  const leadParagraph = opts.isBadgeSuspension
    ? `The public Trusted / Verified Company badge for ${opts.company} has been temporarily suspended by the HireMe administration team.`
    : `Your HireMe hiring workspace for ${opts.company} has been temporarily suspended by the HireMe administration team.`;

  const fallbackReason =
    'Your account was suspended pending an administrative or compliance review. Please reply to this email for further clarification.';
  const finalReason = opts.reason || fallbackReason;

  const impactItems = opts.isBadgeSuspension
    ? [
        'Your Trusted / Verified badge is temporarily hidden from public job postings',
        'Your public company career page no longer displays the verified seal',
        'You can continue updating your profile details to address the review items',
      ]
    : [
        'Publishing or editing job posts is temporarily paused',
        'Automated AI CV screening and candidate invitation tools are disabled',
        'Existing records remain safely stored while your account is under review',
      ];

  const restoreSteps = opts.isBadgeSuspension
    ? [
        'Review the suspension reason(s) listed above carefully.',
        'Update your Company Profile details or supporting documentation as needed.',
        'Reply to this email once updated so our team can re-evaluate your badge.',
      ]
    : [
        'Review the suspension reason(s) provided by our administration team above.',
        'Address the issue or gather any supporting clarification or documentation.',
        'Reply directly to this email to appeal or request account reactivation.',
      ];

  const ctaLabel = opts.isBadgeSuspension ? 'Review Company Profile' : 'View Workspace Status';

  const summaryRows: Array<{ label: string; value: string; valueColor?: string }> = [
    { label: 'Company', value: opts.company },
    ...(opts.recipientEmail ? [{ label: 'Registered Email', value: opts.recipientEmail }] : []),
    { label: 'Status', value: statusLabel, valueColor: '#b45309' },
    { label: 'Effective Date', value: decisionDate },
  ];

  const textLines: string[] = [
    `Hello ${opts.contact},`,
    '',
    opts.isBadgeSuspension
      ? `VERIFICATION SUSPENDED — ${opts.company}`
      : `ACCOUNT SUSPENDED — ${opts.company}`,
    '',
    leadParagraph,
    '',
    'Account Summary',
    `• Company: ${opts.company}`,
    ...(opts.recipientEmail ? [`• Registered Email: ${opts.recipientEmail}`] : []),
    `• Status: ${statusLabel}`,
    `• Effective Date: ${decisionDate}`,
    '',
    'Reason(s) for Suspension:',
    formatReasonBulletsText(finalReason),
    '',
    'What Happens Now:',
  ];
  impactItems.forEach((item) => textLines.push(`• ${item}`));
  textLines.push('', 'How to Restore Access:');
  restoreSteps.forEach((step, idx) => textLines.push(`${idx + 1}. ${step}`));
  if (opts.safeUrl) {
    textLines.push('', `${ctaLabel}: ${opts.safeUrl}`);
  }
  textLines.push(
    '',
    'If you have questions or would like to resolve this suspension, please reply directly to this email.',
    '',
    'Sincerely,',
    'HireMe Administration Team',
    'Trust & Compliance Review'
  );

  const impactHtml = impactItems
    .map((item) => `<li style="margin:0 0 6px;font-size:13.5px;color:#3f3f46;line-height:1.5;">${escapeHtml(item)}</li>`)
    .join('');

  const stepsHtml = restoreSteps
    .map(
      (step, idx) =>
        `<tr>` +
        `<td style="padding:7px 10px 7px 0;vertical-align:top;width:28px;">` +
        `<div style="width:22px;height:22px;border-radius:999px;background-color:#fef3c7;color:#92400e;font-size:12px;font-weight:700;text-align:center;line-height:22px;">${idx + 1}</div>` +
        `</td>` +
        `<td style="padding:7px 0;font-size:13.5px;color:#27272a;line-height:1.45;">${escapeHtml(step)}</td>` +
        `</tr>`
    )
    .join('');

  const ctaHtml = opts.safeUrl
    ? `<div style="margin:24px 0 10px;">` +
      `<a href="${escapeHtml(opts.safeUrl)}" style="display:inline-block;padding:12px 24px;background-color:#18181b;color:#ffffff;text-decoration:none;font-size:13.5px;font-weight:600;border-radius:8px;">${escapeHtml(ctaLabel)}</a>` +
      `</div>` +
      `<p style="margin:0 0 18px;font-size:11.5px;color:#71717a;word-break:break-all;">Or copy this link into your browser: <a href="${escapeHtml(opts.safeUrl)}" style="color:#18181b;text-decoration:underline;">${escapeHtml(opts.safeUrl)}</a></p>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;font-size:15px;">Hello <strong>${escapeHtml(opts.contact)}</strong>,</p>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#27272a;">${escapeHtml(leadParagraph)}</p>
    ${renderSummaryTableHtml(summaryRows)}
    <div style="margin:22px 0;padding:16px 18px;background-color:#fffbeb;border:1px solid #fde68a;border-left:4px solid #b45309;border-radius:8px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#92400e;margin-bottom:8px;">Reason(s) for Suspension</div>
      ${formatReasonBulletsHtml(finalReason, '#78350f')}
    </div>
    <div style="margin:20px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.02em;color:#18181b;">What Happens Now</div>
    <ul style="margin:0 0 18px;padding-left:18px;">${impactHtml}</ul>
    <div style="margin:22px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.02em;color:#18181b;">How to Restore Access</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:6px 0 18px;">${stepsHtml}</table>
    ${ctaHtml}
    <p style="margin:18px 0 14px;font-size:13.5px;color:#3f3f46;line-height:1.6;">
      If you have questions or would like to resolve this suspension, please reply directly to this email and our team will assist you.
    </p>
    <p style="margin:22px 0 0;font-size:14px;color:#18181b;">
      Sincerely,<br/>
      <strong>HireMe Administration Team</strong><br/>
      <span style="font-size:12px;color:#71717a;">Trust &amp; Compliance Review</span>
    </p>
  `;

  return {
    subject: cleanSingleLine(subject, 200),
    textBody: textLines.join('\n'),
    htmlBody: wrapBrandedDecisionEmail({
      eyebrow: 'HireMe · Account Notice',
      headerTitle: opts.isBadgeSuspension ? 'Verification Suspended' : 'Workspace Suspended',
      headerSubtitle: `Temporary restriction applied to ${opts.company}`,
      headerBg: '#78350f',
      accentBar: '#f59e0b',
      innerHtml: htmlInner,
      footerNote: 'This official status notice includes the reason recorded by the HireMe administration team.',
    }),
  };
}

/**
 * Dedicated Template 4: Account Reactivated / Unsuspended Email
 */
function renderCompanyReactivatedEmail(opts: {
  company: string;
  contact: string;
  recipientEmail: string;
  safeUrl: string;
  reason: string;
}): { subject: string; textBody: string; htmlBody: string } {
  const decisionDate = formatDecisionDate();
  const subject = `Your HireMe Account Has Been Restored — ${opts.company}`;
  const leadParagraph = `Good news! The suspension on your HireMe hiring workspace for ${opts.company} has been lifted by our administration team. Your account is active again and ready for use.`;
  const finalReason =
    opts.reason || 'Your account review has been completed and access has been restored by an administrator.';

  const restoredItems = [
    'Full access to create, edit, and publish job posts',
    'Public career page and candidate application links active',
    'Automated AI CV screening, ranking, and interview workflows restored',
  ];

  const summaryRows: Array<{ label: string; value: string; valueColor?: string }> = [
    { label: 'Company', value: opts.company },
    ...(opts.recipientEmail ? [{ label: 'Registered Email', value: opts.recipientEmail }] : []),
    { label: 'Account Status', value: 'Active (Restored)', valueColor: '#047857' },
    { label: 'Restored On', value: decisionDate },
  ];

  const textLines: string[] = [
    `Hello ${opts.contact},`,
    '',
    `ACCOUNT RESTORED — ${opts.company}`,
    '',
    leadParagraph,
    '',
    'Account Summary',
    `• Company: ${opts.company}`,
    ...(opts.recipientEmail ? [`• Registered Email: ${opts.recipientEmail}`] : []),
    '• Status: Active (Restored)',
    `• Restored On: ${decisionDate}`,
    '',
    'Reason for Reactivation:',
    formatReasonBulletsText(finalReason),
    '',
    'What Is Now Restored:',
  ];
  restoredItems.forEach((item) => textLines.push(`• ${item}`));
  if (opts.safeUrl) {
    textLines.push('', `Open HireMe Workspace: ${opts.safeUrl}`);
  }
  textLines.push(
    '',
    'Thank you for your patience and cooperation. If you have any questions, simply reply to this email.',
    '',
    'Warm regards,',
    'HireMe Administration Team',
    'Employer Support & Trust'
  );

  const restoredHtml = restoredItems
    .map((item) => `<li style="margin:0 0 6px;font-size:13.5px;color:#27272a;line-height:1.5;">${escapeHtml(item)}</li>`)
    .join('');

  const ctaHtml = opts.safeUrl
    ? `<div style="margin:24px 0 10px;">` +
      `<a href="${escapeHtml(opts.safeUrl)}" style="display:inline-block;padding:12px 24px;background-color:#065f46;color:#ffffff;text-decoration:none;font-size:13.5px;font-weight:600;border-radius:8px;">Open HireMe Workspace</a>` +
      `</div>` +
      `<p style="margin:0 0 18px;font-size:11.5px;color:#71717a;word-break:break-all;">Or copy this link into your browser: <a href="${escapeHtml(opts.safeUrl)}" style="color:#065f46;text-decoration:underline;">${escapeHtml(opts.safeUrl)}</a></p>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;font-size:15px;">Hello <strong>${escapeHtml(opts.contact)}</strong>,</p>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#27272a;">${escapeHtml(leadParagraph)}</p>
    ${renderSummaryTableHtml(summaryRows)}
    <div style="margin:22px 0;padding:16px 18px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-left:4px solid #059669;border-radius:8px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#065f46;margin-bottom:8px;">Reason for Reactivation</div>
      ${formatReasonBulletsHtml(finalReason, '#064e3b')}
    </div>
    <div style="margin:20px 0 8px;font-size:13px;font-weight:700;letter-spacing:0.02em;color:#18181b;">What Is Now Restored</div>
    <ul style="margin:0 0 18px;padding-left:18px;">${restoredHtml}</ul>
    ${ctaHtml}
    <p style="margin:18px 0 14px;font-size:13.5px;color:#3f3f46;line-height:1.6;">
      Thank you for your patience and cooperation. If you need any help resuming your hiring process, simply reply to this email.
    </p>
    <p style="margin:22px 0 0;font-size:14px;color:#18181b;">
      Warm regards,<br/>
      <strong>HireMe Administration Team</strong><br/>
      <span style="font-size:12px;color:#71717a;">Employer Support &amp; Trust</span>
    </p>
  `;

  return {
    subject: cleanSingleLine(subject, 200),
    textBody: textLines.join('\n'),
    htmlBody: wrapBrandedDecisionEmail({
      eyebrow: 'HireMe · Account Restored',
      headerTitle: 'Your Workspace Is Active Again',
      headerSubtitle: `Suspension lifted for ${opts.company}`,
      headerBg: '#064e3b',
      accentBar: '#10b981',
      innerHtml: htmlInner,
      footerNote: 'This confirmation includes the reactivation reason recorded by the HireMe administration team.',
    }),
  };
}

export function renderCompanyDecisionEmailTemplate(params: CompanyDecisionEmailParams): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const company = cleanSingleLine(params.companyName || 'Your Company', 120) || 'Your Company';
  const contact = cleanSingleLine(params.contactName || '', 100) || `${company} Team`;
  const recipientEmail = cleanSingleLine(params.recipientEmail || '', 180);
  const reason = cleanMultiline(params.reason || '', 600);
  const rawUrl = cleanSingleLine(params.dashboardUrl || '', 300);
  const safeUrl = rawUrl && isSafeHttpUrl(rawUrl) ? rawUrl : '';

  if (params.decision === 'account_approved' || params.decision === 'verification_approved') {
    return renderCompanyApprovedEmail({
      isBadgeApproval: params.decision === 'verification_approved',
      company,
      contact,
      recipientEmail,
      safeUrl,
      reason,
      trustGrantType: params.trustGrantType,
    });
  }

  if (params.decision === 'account_rejected' || params.decision === 'verification_rejected') {
    return renderCompanyRejectedEmail({
      isBadgeRejection: params.decision === 'verification_rejected',
      company,
      contact,
      recipientEmail,
      safeUrl,
      reason,
    });
  }

  if (params.decision === 'account_suspended' || params.decision === 'verification_suspended') {
    return renderCompanySuspendedEmail({
      isBadgeSuspension: params.decision === 'verification_suspended',
      company,
      contact,
      recipientEmail,
      safeUrl,
      reason,
    });
  }

  if (params.decision === 'account_reactivated') {
    return renderCompanyReactivatedEmail({
      company,
      contact,
      recipientEmail,
      safeUrl,
      reason,
    });
  }

  let subject = '';
  let headerTitle = '';
  let intro = '';
  let bodyNote = '';
  let ctaLabel = '';
  let accentBoxTitle = '';
  let accentBorderColor = '#111827';
  let accentBgColor = '#f9fafb';

  switch (params.decision) {
    case 'verification_changes_requested':
      subject = `Action Requested for Company Verification — ${company}`;
      headerTitle = 'Verification Changes Requested';
      intro = `Our review team reviewed the verification profile for ${company} and requested a few updates before granting the Trusted Company badge.`;
      bodyNote = 'Please sign in to your Company Profile tab, complete the requested updates, and resubmit for review.';
      accentBoxTitle = 'Requested Updates';
      accentBorderColor = '#b45309';
      accentBgColor = '#fffbeb';
      ctaLabel = 'Update Company Profile';
      break;
    case 'verification_revoked':
      subject = `Trusted Badge Removed — ${company}`;
      headerTitle = 'Trusted Badge Removed';
      intro = `A HireMe Super Admin has removed the public Trusted / Verified badge from ${company}.`;
      bodyNote = 'Your badge is no longer shown publicly. Please update your company profile details if you would like to request verification again.';
      accentBoxTitle = 'Administrator Reason';
      accentBorderColor = '#b45309';
      accentBgColor = '#fffbeb';
      ctaLabel = 'Open Company Profile';
      break;
  }

  const textLines: string[] = [
    `Hello ${contact},`,
    '',
    intro,
  ];
  if (reason) {
    textLines.push('', `${accentBoxTitle || 'Note from Administration'}:`, formatReasonBulletsText(reason));
  }
  textLines.push('', bodyNote);
  if (safeUrl) {
    textLines.push('', `${ctaLabel || 'Open HireMe'}: ${safeUrl}`);
  }
  textLines.push('', 'Best regards,', 'HireMe Administration Team');

  const reasonHtml = reason
    ? `<div style="margin:18px 0;padding:14px 16px;background-color:${accentBgColor};border-left:3px solid ${accentBorderColor};border-radius:4px;">` +
      `<div style="font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${accentBorderColor};margin-bottom:4px;">${escapeHtml(accentBoxTitle || 'Note from Administration')}</div>` +
      `${formatReasonBulletsHtml(reason, '#171717')}</div>`
    : '';

  const ctaHtml = safeUrl
    ? `<div style="margin:24px 0 8px;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;padding:11px 20px;background-color:#111827;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;border-radius:6px;">${escapeHtml(ctaLabel || 'Open HireMe')}</a></div>`
    : '';

  const htmlInner = `
    <p style="margin:0 0 14px;">Hello <strong>${escapeHtml(contact)}</strong>,</p>
    <p style="margin:0 0 14px;">${escapeHtml(intro)}</p>
    ${reasonHtml}
    <p style="margin:0 0 14px;color:#374151;">${escapeHtml(bodyNote)}</p>
    ${ctaHtml}
    <p style="margin:20px 0 0;">Best regards,<br/><strong>HireMe Administration Team</strong></p>
  `;

  return {
    subject: cleanSingleLine(subject, 200),
    textBody: textLines.join('\n'),
    htmlBody: wrapHtmlEmail('HireMe Platform', headerTitle, htmlInner),
  };
}


