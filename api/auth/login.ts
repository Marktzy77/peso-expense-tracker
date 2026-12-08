import {
  blobRead, err, isValidEmail, json, readBody, sessionCookie,
  userIdForEmail, userPath, verifyPassword, type UserRecord,
} from '../_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return err('Method not allowed', 405);
  const { email, password } = await readBody<{ email?: string; password?: string }>(req);
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) return err('Please enter a valid email address.');
  if (!password) return err('Please enter your password.');

  const userId = userIdForEmail(cleanEmail);
  const user = await blobRead<UserRecord>(userPath(userId));
  if (!user) return err('No account found for this email. Please register first.');
  if (user.provider === 'google') {
    return err('This account was created with Google. Please use "Continue with Google".');
  }
  if (!user.verified) {
    return json({ error: 'Please verify your email first. Enter the code we sent you.', needsVerification: true }, 403);
  }
  if (!user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    return err('Wrong password. Please try again.');
  }

  return json(
    { ok: true, user: { email: user.email, name: user.name } },
    200,
    { 'Set-Cookie': sessionCookie(userId) },
  );
}
