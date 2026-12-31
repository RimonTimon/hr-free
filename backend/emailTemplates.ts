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
  | 'verification_approved'
  | 'verification_changes_requested'
  | 'verification_rejected'
  | 'verification_suspended'
  | 'verification_revoked';

export interface CompanyDecisionEmailParams {
  decision: CompanyDecisionEmailType;
  companyName: string;
  contactName?: string;
  reason?: string;
  dashboardUrl?: string;
  trustGrantType?: 'profile_100' | 'profile_95' | 'admin_trust';
}

export function renderCompanyDecisionEmailTemplate(params: CompanyDecisionEmailParams): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const company = cleanSingleLine(params.companyName || 'Your Company', 120) || 'Your Company';
  const contact = cleanSingleLine(params.contactName || '', 100) || `${company} Team`;
  const reason = cleanMultiline(params.reason || '', 600);
  const rawUrl = cleanSingleLine(params.dashboardUrl || '', 300);
  const safeUrl = rawUrl && isSafeHttpUrl(rawUrl) ? rawUrl : '';

  let subject = '';
  let headerTitle = '';
  let intro = '';
  let bodyNote = '';
  let ctaLabel = '';
  let accentBoxTitle = '';
  let accentBorderColor = '#111827';
  let accentBgColor = '#f9fafb';

  switch (params.decision) {
    case 'account_approved':
      subject = `Your HireMe Workspace Is Approved — ${company}`;
      headerTitle = 'Workspace Approved';
      intro = `Great news! Your company account for ${company} has been reviewed and approved by the HireMe administration team.`;
      bodyNote = 'You can now sign in to create job posts, share public application links, run AI CV screening, manage mock assessments, and invite finalists.';
      ctaLabel = 'Open HireMe Workspace';
      break;
    case 'account_rejected':
      subject = `Update on Your HireMe Workspace Application — ${company}`;
      headerTitle = 'Workspace Application Not Approved';
      intro = `Thank you for registering ${company} on HireMe. After reviewing your workspace details, our administration team was unable to approve your account at this time.`;
      bodyNote = 'Your workspace remains restricted until the issue above is resolved. Please update your details or reply to this email if you would like to request another review.';
      accentBoxTitle = 'Reason from Administration';
      accentBorderColor = '#b91c1c';
      accentBgColor = '#fef2f2';
      ctaLabel = 'Review Company Profile';
      break;
    case 'account_suspended':
      subject = `Your HireMe Workspace Has Been Suspended — ${company}`;
      headerTitle = 'Workspace Suspended';
      intro = `Your HireMe hiring workspace for ${company} has been temporarily suspended by a platform administrator.`;
      bodyNote = 'Publishing new job posts and running candidate workflows are paused while your account is suspended. Please contact our support team if you believe this is a mistake.';
      accentBoxTitle = 'Administrator Note';
      accentBorderColor = '#92400e';
      accentBgColor = '#fffbeb';
      break;
    case 'verification_approved': {
      const sourceText =
        params.trustGrantType === 'admin_trust'
          ? 'This badge was activated directly under HireMe Admin Trust verification.'
          : params.trustGrantType === 'profile_95'
            ? 'Your company profile met our 95%+ completeness standard and passed administrator review.'
            : 'Your company profile achieved 100% completion and passed administrator review.';
      subject = `Trusted Company Badge Activated — ${company}`;
      headerTitle = 'Trusted Badge Activated';
      intro = `Congratulations! ${company} has been awarded the HireMe Trusted / Verified Company badge.`;
      bodyNote = `${sourceText} Your Verified badge is now displayed publicly on your company career page and across all published job postings.`;
      ctaLabel = 'View Public Company Profile';
      break;
    }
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
    case 'verification_rejected':
      subject = `Company Verification Update — ${company}`;
      headerTitle = 'Verification Request Declined';
      intro = `We reviewed the verification request for ${company}, and we are unable to grant the Trusted Company badge at this time.`;
      bodyNote = 'You may address the feedback above in your Company Profile section and reapply once updated.';
      accentBoxTitle = 'Reason for Decision';
      accentBorderColor = '#b91c1c';
      accentBgColor = '#fef2f2';
      ctaLabel = 'Open Company Profile';
      break;
    case 'verification_suspended':
      subject = `Company Verification Suspended — ${company}`;
      headerTitle = 'Verification Suspended';
      intro = `The public Trusted / Verified badge for ${company} has been suspended by a HireMe Super Admin.`;
      bodyNote = 'Your badge is currently hidden from public job postings and your career page until verification is restored.';
      accentBoxTitle = 'Administrator Reason';
      accentBorderColor = '#b91c1c';
      accentBgColor = '#fef2f2';
      ctaLabel = 'Review Company Profile';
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
    textLines.push('', `${accentBoxTitle || 'Note from Administration'}:`, reason);
  }
  textLines.push('', bodyNote);
  if (safeUrl) {
    textLines.push('', `${ctaLabel || 'Open HireMe'}: ${safeUrl}`);
  }
  textLines.push('', 'Best regards,', 'HireMe Administration Team');

  const reasonHtml = reason
    ? `<div style="margin:18px 0;padding:14px 16px;background-color:${accentBgColor};border-left:3px solid ${accentBorderColor};border-radius:4px;">` +
      `<div style="font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${accentBorderColor};margin-bottom:4px;">${escapeHtml(accentBoxTitle || 'Note from Administration')}</div>` +
      `<div style="white-space:pre-wrap;color:#171717;">${escapeHtml(reason)}</div></div>`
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

