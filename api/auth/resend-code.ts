import {
  blobRead, blobWrite, codePath, err, json, newCode, readBody,
  sendVerificationEmail, sha256, userIdForEmail, userPath,
  type CodeRecord, type UserRecord,
} from '../_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405);
  const { email } = await readBody<{ email?: string }>(req);
  const cleanEmail = (email || '').trim().toLowerCase();
  const userId = userIdForEmail(cleanEmail);
  const user = await blobRead<UserRecord>(userPath(userId));
  if (!user) return err('No account found for this email.');
  if (user.verified) return json({ ok: true, alreadyVerified: true });

  const code = newCode();
  const record: CodeRecord = {
    codeHash: sha256(code),
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0,
  };
  await blobWrite(codePath(userId), record);

  try {
    const result = await sendVerificationEmail(cleanEmail, user.name, code);
    return json({ ok: true, sent: result.sent, ...(result.devCode ? { devCode: result.devCode } : {}) });
  } catch (e: any) {
    return json({ ok: true, sent: false, devCode: code, emailError: `Could not send the email (${e?.message || 'unknown error'}).` });
  }
}
