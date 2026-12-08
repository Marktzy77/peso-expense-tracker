import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// NOTE: @vercel/blob is loaded lazily (see blobSdk()) instead of at module
// top level. A static import here made every API route crash with
// FUNCTION_INVOCATION_FAILED on Vercel when the Blob SDK could not load
// in the serverless runtime — even routes like /api/auth/me that never
// touch Blob. Lazy loading keeps config/me/register working (returning
// blobConfigured:false / 503) when Blob is unavailable.

// ---------------------------------------------------------------------------
// Config — all secrets come from environment variables. Nothing is hard-coded
// except a clearly-labelled DEV fallback for AUTH_SECRET (see README).
// ---------------------------------------------------------------------------
export const CFG = {
  authSecret: process.env.AUTH_SECRET || 'dev-only-change-me',
  authSecretConfigured: Boolean(process.env.AUTH_SECRET),
  blobToken: process.env.BLOB_READ_WRITE_TOKEN || '',
  resendKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || 'Peso Expense Tracker <onboarding@resend.dev>',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  emailConfigured: Boolean(process.env.RESEND_API_KEY),
};

export function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

export function userIdForEmail(email: string): string {
  return 'e-' + sha256('email:' + email.trim().toLowerCase());
}

export function userIdForGoogle(sub: string): string {
  return 'g-' + sha256('google:' + sub);
}

// ---------------------------------------------------------------------------
// Passwords — scrypt with a random salt. Never stored or logged in plain text.
// ---------------------------------------------------------------------------
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [, salt, hash] = stored.split(':');
    const test = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return test.length === expected.length && timingSafeEqual(test, expected);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Sessions — HMAC-signed cookie: userId.exp.signature (30 days).
// ---------------------------------------------------------------------------
export function signSession(userId: string): string {
  const exp = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
  const payload = `${userId}.${exp}`;
  const sig = createHmac('sha256', CFG.authSecret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifySession(token: string | undefined | null): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !exp || exp < Math.floor(Date.now() / 1000)) return null;
  const expected = createHmac('sha256', CFG.authSecret).update(`${userId}.${exp}`).digest('hex');
  try {
    if (sig.length !== expected.length) return null;
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }
  return userId;
}

export function sessionCookie(userId: string): string {
  const token = signSession(userId);
  return `pet_session=${token}; HttpOnly; Path=/; Max-Age=${30 * 24 * 60 * 60}; SameSite=Lax; Secure`;
}

export function clearSessionCookie(): string {
  return 'pet_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax; Secure';
}

export function getSessionUserId(req: Request): string | null {
  const cookie = req.headers.get('cookie') || '';
  const m = cookie.match(/(?:^|;\s*)pet_session=([^;]+)/);
  return verifySession(m ? decodeURIComponent(m[1]) : null);
}

// ---------------------------------------------------------------------------
// Blob storage — one JSON blob per user / record.
// @vercel/blob v1 only supports public blobs, so pathnames are SHA-256 hashes
// (of the email / user id) and cannot be guessed. No index or listing is ever
// exposed to clients. Requires a Blob store connected to the Vercel project
// (OIDC auth) or BLOB_READ_WRITE_TOKEN.
// ---------------------------------------------------------------------------
export const BLOB_OPTS = CFG.blobToken ? { token: CFG.blobToken } : {};

async function blobSdk(): Promise<typeof import('@vercel/blob') | null> {
  try {
    return await import('@vercel/blob');
  } catch {
    return null;
  }
}

export async function blobRead<T>(pathname: string): Promise<T | null> {
  const sdk = await blobSdk();
  if (!sdk) return null;
  try {
    const meta = await sdk.head(pathname, BLOB_OPTS as never);
    const res = await fetch(meta.url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (e: any) {
    if (e?.name === 'BlobNotFoundError' || /not found/i.test(String(e?.message || ''))) return null;
    throw e;
  }
}

export async function blobWrite(pathname: string, data: unknown): Promise<void> {
  const sdk = await blobSdk();
  if (!sdk) throw new Error('Cloud storage is not connected yet.');
  await sdk.put(pathname, JSON.stringify(data), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    ...BLOB_OPTS,
  } as never);
}

export async function blobDelete(pathname: string): Promise<void> {
  const sdk = await blobSdk();
  if (!sdk) return;
  try {
    await sdk.del(pathname, BLOB_OPTS as never);
  } catch {
    /* already gone */
  }
}

export async function blobConfigured(): Promise<boolean> {
  // No Blob token and no SDK available means Blob is not connected.
  // (When a store is connected in Vercel, BLOB_READ_WRITE_TOKEN is set.)
  if (!CFG.blobToken) {
    const sdk = await blobSdk();
    if (!sdk) return false;
    // SDK present but no token: only count as configured if a head call
    // actually works (Vercel OIDC auth). Any failure means not configured.
  }
  try {
    await blobRead('__ping__.json');
    // blobRead returns null both when the file is missing (configured,
    // store reachable) and when the SDK is missing (not configured) —
    // distinguish by checking the token/SDK again.
    if (!CFG.blobToken) {
      const sdk = await blobSdk();
      if (!sdk) return false;
    }
    return true;
  } catch (e: any) {
    // Auth / token errors mean Blob is not connected; a "not found" is handled
    // inside blobRead and returns true, so any throw here is a real problem.
    return false;
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface UserRecord {
  userId: string;
  email: string;
  name: string;
  provider: 'email' | 'google';
  googleSub?: string;
  passwordHash?: string;
  verified: boolean;
  createdAt: string;
}

export interface CodeRecord {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export type WalletId = 'cash' | 'gcash' | 'bank';
export interface Txn {
  id: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  wallet: WalletId;
  note: string;
  date: string; // YYYY-MM-DD
}
export interface Budget {
  category: string;
  limit: number;
}
export interface Goal {
  id: string;
  name: string;
  target: number;
  saved: number;
}
export interface UserData {
  transactions: Txn[];
  budgets: Budget[];
  goals: Goal[];
}

export const EMPTY_DATA: UserData = { transactions: [], budgets: [], goals: [] };

export function userPath(userId: string): string {
  return `users/${userId}.json`;
}
export function dataPath(userId: string): string {
  return `data/${userId}.json`;
}
export function codePath(userId: string): string {
  return `codes/${userId}.json`;
}

// ---------------------------------------------------------------------------
// Email verification codes — 6 digits, 10 minutes, max 5 attempts.
// Sent with Resend (free tier). If RESEND_API_KEY is not set, the code is
// returned in the API response as devCode so the flow can still be tested —
// the UI labels this clearly as dev mode, it is NOT a real email.
// ---------------------------------------------------------------------------
export function newCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function sendVerificationEmail(
  email: string,
  name: string,
  code: string,
): Promise<{ sent: boolean; devCode?: string }> {
  if (!CFG.resendKey) {
    return { sent: false, devCode: code };
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${CFG.resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: CFG.emailFrom,
      to: [email],
      subject: `Your Peso Expense Tracker verification code: ${code}`,
      html: `<p>Hi ${name || 'there'},</p><p>Your verification code for <b>Peso Expense Tracker</b> is:</p><p style="font-size:28px;letter-spacing:6px;font-weight:bold;">${code}</p><p>This code expires in 10 minutes. If you did not request this, ignore this email.</p>`,
      text: `Hi ${name || 'there'},\n\nYour verification code for Peso Expense Tracker is: ${code}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Email send failed (${res.status}): ${body.slice(0, 200)}`);
  }
  return { sent: true };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
export function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

export function err(message: string, status = 400): Response {
  return json({ error: message }, status);
}

export async function readBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
