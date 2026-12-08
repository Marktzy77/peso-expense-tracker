import {
  blobDelete, blobRead, blobWrite, codePath, err, json, readBody, sessionCookie,
  sha256, userIdForEmail, userPath, type CodeRecord, type UserRecord,
} from '../_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405);
  const { email, code } = await readBody<{ email?: string; code?: string }>(req);
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanCode = (code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) return err('Enter the 6-digit code.');

  const userId = userIdForEmail(cleanEmail);
  const user = await blobRead<UserRecord>(userPath(userId));
  if (!user) return err('No account found for this email. Please register first.');
  if (user.verified) {
    return json(
      { ok: true, user: { email: user.email, name: user.name } },
      200,
      { 'Set-Cookie': sessionCookie(userId) },
    );
  }

  const record = await blobRead<CodeRecord>(codePath(userId));
  if (!record) return err('No verification code was requested. Please register again or request a new code.');
  if (Date.now() > record.expiresAt) return err('That code has expired. Please request a new code.');
  if (record.attempts >= 5) return err('Too many wrong attempts. Please request a new code.');

  if (sha256(cleanCode) !== record.codeHash) {
    record.attempts += 1;
    await blobWrite(codePath(userId), record);
    return err(`Wrong code. ${5 - record.attempts} attempt(s) left.`);
  }

  user.verified = true;
  await blobWrite(userPath(userId), user);
  await blobDelete(codePath(userId));
  return json(
    { ok: true, user: { email: user.email, name: user.name } },
    200,
    { 'Set-Cookie': sessionCookie(userId) },
  );
}
