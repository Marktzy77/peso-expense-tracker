import {
  blobConfigured, blobRead, blobWrite, codePath, err, hashPassword, isValidEmail, json,
  newCode, readBody, sendVerificationEmail, sha256, userIdForEmail, userPath,
  type CodeRecord, type UserRecord,
} from '../_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405);
  const { name, email, password } = await readBody<{ name?: string; email?: string; password?: string }>(req);
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanName = (name || '').trim() || cleanEmail.split('@')[0];

  if (!isValidEmail(cleanEmail)) return err('Please enter a valid email address.');
  if (!password || password.length < 6) return err('Password must be at least 6 characters.');
  if (!(await blobConfigured())) {
    return err('Cloud storage is not connected yet. The site owner needs to connect the Blob store to this project in Vercel.', 503);
  }

  const userId = userIdForEmail(cleanEmail);
  const existing = await blobRead<UserRecord>(userPath(userId));
  if (existing) {
    if (existing.verified) return err('An account with this email already exists. Please log in.');
    // Unverified account: re-send a fresh code instead of erroring.
  }

  const user: UserRecord = {
    userId,
    email: cleanEmail,
    name: cleanName,
    provider: 'email',
    passwordHash: hashPassword(password),
    verified: false,
    createdAt: new Date().toISOString(),
  };
  await blobWrite(userPath(userId), user);

  const code = newCode();
  const record: CodeRecord = {
    codeHash: sha256(code),
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0,
  };
  await blobWrite(codePath(userId), record);

  let sent = false;
  let devCode: string | undefined;
  try {
    const result = await sendVerificationEmail(cleanEmail, cleanName, code);
    sent = result.sent;
    devCode = result.devCode;
  } catch (e: any) {
    // Email failed to send — still return the code in dev mode so the user
    // is not locked out; the UI labels this clearly.
    devCode = code;
    return json({
      ok: true,
      email: cleanEmail,
      sent: false,
      devCode,
      emailError: `Could not send the email (${e?.message || 'unknown error'}). Your code is shown on screen instead — the site owner should check the email settings.`,
    });
  }

  return json({ ok: true, email: cleanEmail, sent, ...(devCode ? { devCode } : {}) });
}
