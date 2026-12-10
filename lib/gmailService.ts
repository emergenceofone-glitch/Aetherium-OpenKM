/**
 * Gmail Service for sending partnership letters and saving drafts
 * Encodes RFC 2822 messages in URL-safe base64 for Gmail REST API v1.
 */

export interface SendEmailParams {
  to: string;
  subject: string;
  body: string;
  senderName?: string;
  senderEmail?: string;
  token: string;
}

export interface GmailSendResponse {
  id: string;
  threadId: string;
  labelIds?: string[];
}

export interface GmailDraftResponse {
  id: string;
  message: {
    id: string;
    threadId?: string;
  };
}

const SIMPLE_EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function sanitizeHeaderValue(value: string): string {
  // Strip CR, LF, and ASCII control characters to prevent RFC 2822 header injection
  return value.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').trim();
}

function encodeUtf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function encodeBase64Url(input: string): string {
  return encodeUtf8ToBase64(input)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Creates a raw RFC 2822 email format and encodes it in URL-safe base64
 */
export function buildRawEmail({
  to,
  subject,
  body,
  senderName,
  senderEmail,
}: Omit<SendEmailParams, 'token'>): string {
  const safeTo = sanitizeHeaderValue(to);
  if (!SIMPLE_EMAIL_REGEX.test(safeTo)) {
    throw new Error('Invalid recipient email address');
  }

  const safeSenderName = senderName ? sanitizeHeaderValue(senderName).replace(/[<>"]/g, '') : '';
  const safeSenderEmail = senderEmail ? sanitizeHeaderValue(senderEmail) : '';
  if (safeSenderEmail && !SIMPLE_EMAIL_REGEX.test(safeSenderEmail)) {
    throw new Error('Invalid sender email address');
  }

  const safeSubject = sanitizeHeaderValue(subject);

  const fromHeader = safeSenderName
    ? safeSenderEmail
      ? `${safeSenderName} <${safeSenderEmail}>`
      : safeSenderName
    : safeSenderEmail || '';

  const headers = [
    ...(fromHeader ? [`From: ${fromHeader}`] : []),
    `To: ${safeTo}`,
    `Subject: =?utf-8?B?${encodeUtf8ToBase64(safeSubject)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 7bit',
    '',
    body,
  ].join('\r\n');

  return encodeBase64Url(headers);
}

/**
 * Sends an email using the user's Gmail OAuth access token (requires gmail.send scope)
 */
export async function sendGmailMessage(params: SendEmailParams): Promise<GmailSendResponse> {
  if (!params.token) {
    throw new Error('Missing Gmail authorization token');
  }
  const rawEmail = buildRawEmail(params);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: rawEmail,
    }),
  });

  if (!response.ok) {
    let errorDetail = '';
    try {
      const errJson = await response.json();
      errorDetail = errJson.error?.message || JSON.stringify(errJson);
    } catch {
      errorDetail = await response.text();
    }
    throw new Error(`Gmail API error (${response.status}): ${errorDetail || response.statusText}`);
  }

  return response.json();
}

/**
 * Creates a draft in the user's Gmail account (requires gmail.compose scope)
 */
export async function createGmailDraft(params: SendEmailParams): Promise<GmailDraftResponse> {
  if (!params.token) {
    throw new Error('Missing Gmail authorization token');
  }
  const rawEmail = buildRawEmail(params);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        raw: rawEmail,
      },
    }),
  });

  if (!response.ok) {
    let errorDetail = '';
    try {
      const errJson = await response.json();
      errorDetail = errJson.error?.message || JSON.stringify(errJson);
    } catch {
      errorDetail = await response.text();
    }
    throw new Error(`Gmail Draft error (${response.status}): ${errorDetail || response.statusText}`);
  }

  return response.json();
}
