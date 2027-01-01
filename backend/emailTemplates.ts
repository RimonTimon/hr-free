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
  | 'account_under_review'
  | 'account_review_cleared'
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

function splitReasonLines(reason: string): string[] {
  return reason
    .split('\n')
    .map((l) => l.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

function formatReasonBulletsText(reason: string): string {
  const lines = splitReasonLines(reason);
  if (lines.length <= 1) return lines[0] || reason;
  return lines.map((l) => `• ${l}`).join('\n');
}

function formatReasonBulletsHtml(reason: string, textColor: string): string {
  const lines = splitReasonLines(reason);
  if (lines.length <= 1) {
    return `<p style="margin:0;color:${textColor};font-size:13.5px;line-height:1.55;white-space:pre-wrap;">${escapeHtml(lines[0] || reason)}</p>`;
  }
  const items = lines
    .map(
      (line) =>
        `<li style="margin:0 0 5px;color:${textColor};font-size:13.5px;line-height:1.5;">${escapeHtml(line)}</li>`
    )
    .join('');
  return `<ul style="margin:0;padding-left:18px;">${items}</ul>`;
}

function wrapBrandedDecisionEmail(opts: {
  eyebrow: string;
  headerTitle: string;
  headerBg: string;
  accentBar: string;
  innerHtml: string;
}): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head>',
    '<body style="margin:0;padding:24px 12px;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#18181b;line-height:1.55;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:10px;overflow:hidden;">',
    `<tr><td style="height:4px;background-color:${opts.accentBar};font-size:0;line-height:0;">&nbsp;</td></tr>`,
    `<tr><td style="padding:22px 28px;background-color:${opts.headerBg};color:#ffffff;">` +
      `<div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.8;">${escapeHtml(opts.eyebrow)}</div>` +
      `<div style="font-size:20px;font-weight:700;letter-spacing:-0.015em;margin-top:4px;line-height:1.25;">${escapeHtml(opts.headerTitle)}</div>` +
    '</td></tr>',
    `<tr><td style="padding:26px 28px;font-size:14px;color:#27272a;">${opts.innerHtml}</td></tr>`,
    '<tr><td style="padding:14px 28px;background-color:#fafafa;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;">Official notification from HireMe.</td></tr>',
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
        `<td style="padding:8px 14px;font-size:12px;font-weight:600;color:#71717a;width:36%;${idx < rows.length - 1 ? 'border-bottom:1px solid #e4e4e7;' : ''}">${escapeHtml(r.label)}</td>` +
        `<td style="padding:8px 14px;font-size:13px;font-weight:600;color:${r.valueColor || '#18181b'};${idx < rows.length - 1 ? 'border-bottom:1px solid #e4e4e7;' : ''}">${escapeHtml(r.value)}</td>` +
        `</tr>`
    )
    .join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;background-color:#fafafa;border:1px solid #e4e4e7;border-radius:8px;border-collapse:separate;overflow:hidden;">${trs}</table>`;
}

function renderReasonBoxHtml(opts: {
  title: string;
  reason: string;
  bg: string;
  border: string;
  accent: string;
  titleColor: string;
  textColor: string;
}): string {
  if (!opts.reason) return '';
  return (
    `<div style="margin:18px 0;padding:14px 16px;background-color:${opts.bg};border:1px solid ${opts.border};border-left:4px solid ${opts.accent};border-radius:6px;">` +
    `<div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${opts.titleColor};margin-bottom:6px;">${escapeHtml(opts.title)}</div>` +
    `${formatReasonBulletsHtml(opts.reason, opts.textColor)}` +
    `</div>`
  );
}

function renderCtaButtonHtml(url: string, label: string, bg: string): string {
  if (!url) return '';
  return `<div style="margin:22px 0 8px;"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 20px;background-color:${bg};color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;border-radius:6px;">${escapeHtml(label)}</a></div>`;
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
  const decisionDate = formatDecisionDate();

  let eyebrow = 'HireMe · Account Update';
  let subject = '';
  let headerTitle = '';
  let headerBg = '#18181b';
  let accentBar = '#18181b';
  let statusLabel = '';
  let statusColor = '#18181b';
  let dateLabel = 'Date';
  let leadText = '';
  let reasonTitle = '';
  let reasonValue = reason;
  let reasonPalette = {
    bg: '#f4f4f5',
    border: '#e4e4e7',
    accent: '#3f3f46',
    titleColor: '#27272a',
    textColor: '#18181b',
  };
  let detailLine = '';
  let nextStepText = '';
  let ctaLabel = '';
  let ctaBg = '#18181b';

  switch (params.decision) {
    case 'account_approved':
      eyebrow = 'HireMe · Account Approved';
      subject = `Company Account Approved — ${company}`;
      headerTitle = 'Company Account Approved';
      headerBg = '#064e3b';
      accentBar = '#10b981';
      statusLabel = 'Approved & Active';
      statusColor = '#047857';
      dateLabel = 'Approved On';
      leadText = `Your company account for ${company} has been approved. Your hiring workspace is now active.`;
      reasonTitle = 'Administrator Note';
      reasonPalette = { bg: '#ecfdf5', border: '#a7f3d0', accent: '#059669', titleColor: '#065f46', textColor: '#064e3b' };
      detailLine = 'You can now publish job posts, screen candidates, run mock interviews, and send interview invitations.';
      ctaLabel = 'Open Workspace';
      ctaBg = '#065f46';
      break;

    case 'verification_approved':
      eyebrow = 'HireMe · Company Verified';
      subject = `Trusted Company Badge Activated — ${company}`;
      headerTitle = 'Company Verified';
      headerBg = '#064e3b';
      accentBar = '#10b981';
      statusLabel = 'Verified';
      statusColor = '#047857';
      dateLabel = 'Verified On';
      leadText = `${company} has been verified and awarded the Trusted Company badge. It is now visible on your company profile and job postings.`;
      reasonTitle = 'Note';
      reasonPalette = { bg: '#ecfdf5', border: '#a7f3d0', accent: '#059669', titleColor: '#065f46', textColor: '#064e3b' };
      ctaLabel = 'View Company Page';
      ctaBg = '#065f46';
      break;

    case 'account_rejected':
      eyebrow = 'HireMe · Registration Decision';
      subject = `Company Registration Rejected — ${company}`;
      headerTitle = 'Company Account Rejected';
      headerBg = '#18181b';
      accentBar = '#b91c1c';
      statusLabel = 'Rejected';
      statusColor = '#b91c1c';
      dateLabel = 'Reviewed On';
      leadText = `Your company registration for ${company} was not approved.`;
      reasonTitle = 'Reason for Rejection';
      reasonValue = reason || 'Submitted company details did not meet our verification requirements.';
      reasonPalette = { bg: '#fef2f2', border: '#fecaca', accent: '#b91c1c', titleColor: '#991b1b', textColor: '#7f1d1d' };
      nextStepText = 'Please review the reason above and reply to this email if you believe this decision was incorrect or wish to provide updated information.';
      ctaLabel = 'View Account Status';
      break;

    case 'verification_rejected':
      eyebrow = 'HireMe · Verification Decision';
      subject = `Company Verification Rejected — ${company}`;
      headerTitle = 'Verification Not Approved';
      headerBg = '#18181b';
      accentBar = '#b91c1c';
      statusLabel = 'Verification Rejected';
      statusColor = '#b91c1c';
      dateLabel = 'Reviewed On';
      leadText = `We were unable to approve the Trusted Company verification request for ${company}.`;
      reasonTitle = 'Reason for Rejection';
      reasonValue = reason || 'Company profile or supporting details could not be verified.';
      reasonPalette = { bg: '#fef2f2', border: '#fecaca', accent: '#b91c1c', titleColor: '#991b1b', textColor: '#7f1d1d' };
      nextStepText = 'Update your Company Profile details and resubmit for review, or reply to this email with clarification.';
      ctaLabel = 'Update Company Profile';
      break;

    case 'account_suspended':
      eyebrow = 'HireMe · Account Notice';
      subject = `Company Account Suspended — ${company}`;
      headerTitle = 'Company Account Suspended';
      headerBg = '#7c2d12';
      accentBar = '#ea580c';
      statusLabel = 'Suspended';
      statusColor = '#c2410c';
      dateLabel = 'Effective Date';
      leadText = `Your company account for ${company} has been temporarily suspended.`;
      reasonTitle = 'Reason for Suspension';
      reasonValue = reason || 'Account suspended pending an administrative review.';
      reasonPalette = { bg: '#fff7ed', border: '#fed7aa', accent: '#ea580c', titleColor: '#9a3412', textColor: '#7c2d12' };
      detailLine = 'Restricted features: publishing job posts, AI CV screening, mock interviews, and candidate email invitations. Existing records remain stored.';
      nextStepText = 'Reply to this email to appeal or provide clarification to restore access.';
      ctaLabel = 'View Account Status';
      break;

    case 'verification_suspended':
      eyebrow = 'HireMe · Verification Notice';
      subject = `Company Verification Suspended — ${company}`;
      headerTitle = 'Verification Badge Suspended';
      headerBg = '#78350f';
      accentBar = '#d97706';
      statusLabel = 'Verification Suspended';
      statusColor = '#b45309';
      dateLabel = 'Effective Date';
      leadText = `The Trusted Company badge for ${company} has been temporarily suspended and hidden from public pages.`;
      reasonTitle = 'Reason for Suspension';
      reasonValue = reason || 'Badge paused pending re-verification.';
      reasonPalette = { bg: '#fffbeb', border: '#fde68a', accent: '#d97706', titleColor: '#92400e', textColor: '#78350f' };
      nextStepText = 'Update your Company Profile or reply to this email once the items above are resolved.';
      ctaLabel = 'Update Company Profile';
      break;

    case 'account_reactivated':
      eyebrow = 'HireMe · Account Restored';
      subject = `Company Account Reactivated — ${company}`;
      headerTitle = 'Company Account Reactivated';
      headerBg = '#064e3b';
      accentBar = '#10b981';
      statusLabel = 'Active';
      statusColor = '#047857';
      dateLabel = 'Reactivated On';
      leadText = `Your company account for ${company} has been reactivated. Full access to HireMe is restored.`;
      reasonTitle = 'Reason for Reactivation';
      reasonValue = reason || 'Account review completed and access restored.';
      reasonPalette = { bg: '#ecfdf5', border: '#a7f3d0', accent: '#059669', titleColor: '#065f46', textColor: '#064e3b' };
      ctaLabel = 'Open Workspace';
      ctaBg = '#065f46';
      break;

    case 'account_under_review':
      eyebrow = 'HireMe · Verification Review';
      subject = `Company Account Under Review — ${company}`;
      headerTitle = 'Company Account Under Review';
      headerBg = '#0c4a6e';
      accentBar = '#0284c7';
      statusLabel = 'Under Review';
      statusColor = '#0369a1';
      dateLabel = 'Started On';
      leadText = `Your company account for ${company} is currently undergoing a routine verification review.`;
      reasonTitle = 'Review Reason';
      reasonPalette = { bg: '#f0f9ff', border: '#bae6fd', accent: '#0284c7', titleColor: '#075985', textColor: '#0c4a6e' };
      detailLine = 'You can continue using HireMe normally during this review unless notified otherwise.';
      ctaLabel = 'Open Workspace';
      ctaBg = '#0369a1';
      break;

    case 'account_review_cleared':
      eyebrow = 'HireMe · Review Complete';
      subject = `Verification Review Completed — ${company}`;
      headerTitle = 'Verification Review Completed';
      headerBg = '#064e3b';
      accentBar = '#10b981';
      statusLabel = 'Active';
      statusColor = '#047857';
      dateLabel = 'Completed On';
      leadText = `The verification review for ${company} is complete. Your account remains active with full access.`;
      ctaLabel = 'Open Workspace';
      ctaBg = '#065f46';
      break;

    case 'verification_changes_requested':
      eyebrow = 'HireMe · Action Requested';
      subject = `Changes Requested for Verification — ${company}`;
      headerTitle = 'Verification Changes Requested';
      headerBg = '#78350f';
      accentBar = '#d97706';
      statusLabel = 'Changes Requested';
      statusColor = '#b45309';
      dateLabel = 'Reviewed On';
      leadText = `Before approving the Trusted Company badge for ${company}, please complete the requested updates below.`;
      reasonTitle = 'Requested Updates';
      reasonPalette = { bg: '#fffbeb', border: '#fde68a', accent: '#d97706', titleColor: '#92400e', textColor: '#78350f' };
      nextStepText = 'Sign in to Company Profile, update the requested details, and resubmit for review.';
      ctaLabel = 'Update Company Profile';
      break;

    case 'verification_revoked':
      eyebrow = 'HireMe · Verification Update';
      subject = `Trusted Badge Removed — ${company}`;
      headerTitle = 'Trusted Badge Removed';
      headerBg = '#78350f';
      accentBar = '#d97706';
      statusLabel = 'Badge Removed';
      statusColor = '#b45309';
      dateLabel = 'Updated On';
      leadText = `The public Trusted Company badge has been removed from ${company}.`;
      reasonTitle = 'Reason';
      reasonPalette = { bg: '#fffbeb', border: '#fde68a', accent: '#d97706', titleColor: '#92400e', textColor: '#78350f' };
      nextStepText = 'You may update your company profile details if you wish to request verification again.';
      ctaLabel = 'Open Company Profile';
      break;
  }

  const summaryRows: Array<{ label: string; value: string; valueColor?: string }> = [
    { label: 'Company', value: company },
    ...(recipientEmail ? [{ label: 'Email', value: recipientEmail }] : []),
    { label: 'Status', value: statusLabel, valueColor: statusColor },
    { label: dateLabel, value: decisionDate },
  ];

  const textLines: string[] = [
    `Hello ${contact},`,
    '',
    leadText,
    '',
    `Company: ${company}`,
    ...(recipientEmail ? [`Email: ${recipientEmail}`] : []),
    `Status: ${statusLabel}`,
    `${dateLabel}: ${decisionDate}`,
  ];
  if (reasonValue) {
    textLines.push('', `${reasonTitle || 'Note'}:`, formatReasonBulletsText(reasonValue));
  }
  if (detailLine) {
    textLines.push('', detailLine);
  }
  if (nextStepText) {
    textLines.push('', nextStepText);
  }
  if (safeUrl) {
    textLines.push('', `${ctaLabel}: ${safeUrl}`);
  }
  textLines.push('', 'Best regards,', 'HireMe Team');

  const htmlInner = `
    <p style="margin:0 0 12px;font-size:14.5px;">Hello <strong>${escapeHtml(contact)}</strong>,</p>
    <p style="margin:0 0 14px;font-size:14px;color:#27272a;line-height:1.6;">${escapeHtml(leadText)}</p>
    ${renderSummaryTableHtml(summaryRows)}
    ${renderReasonBoxHtml({
      title: reasonTitle || 'Note',
      reason: reasonValue,
      ...reasonPalette,
    })}
    ${detailLine ? `<p style="margin:0 0 12px;font-size:13px;color:#3f3f46;line-height:1.55;">${escapeHtml(detailLine)}</p>` : ''}
    ${nextStepText ? `<p style="margin:0 0 12px;font-size:13px;color:#3f3f46;line-height:1.55;">${escapeHtml(nextStepText)}</p>` : ''}
    ${renderCtaButtonHtml(safeUrl, ctaLabel, ctaBg)}
    <p style="margin:20px 0 0;font-size:13.5px;color:#18181b;">Best regards,<br/><strong>HireMe Team</strong></p>
  `;

  return {
    subject: cleanSingleLine(subject, 200),
    textBody: textLines.join('\n'),
    htmlBody: wrapBrandedDecisionEmail({
      eyebrow,
      headerTitle,
      headerBg,
      accentBar,
      innerHtml: htmlInner,
    }),
  };
}
