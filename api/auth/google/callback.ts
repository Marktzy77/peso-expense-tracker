import {
  CFG, blobRead, blobWrite, err, sessionCookie, userIdForEmail,
  userIdForGoogle, userPath, type UserRecord,
} from '../../_lib';

// Step 2 of Google OAuth: Google redirects back here with a code.
// We exchange it for an access token, fetch the user's Google profile,
// then create (or find) their account and sign them in.
export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const origin = url.origin;

  const fail = (msg: string) =>
    new Response(
      `<html><body style="font-family:sans-serif;padding:40px"><h2>Google login failed</h2><p>${msg}</p><p><a href="/">Back to Peso Expense Tracker</a></p></body></html>`,
      { status: 400, headers: { 'Content-Type': 'text/html' } },
    );

  if (error) return fail(`Google said: ${error}`);
  if (!code) return fail('No code returned from Google.');
  if (!CFG.googleConfigured) return fail('Google login is not set up yet (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).');

  // CSRF check: state must match the cookie set in step 1.
  const cookies = req.headers.get('cookie') || '';
  const m = cookies.match(/(?:^|;\s*)pet_oauth_state=([^;]+)/);
  if (!m || !state || m[1] !== state) return fail('Security check failed (state mismatch). Please try again.');

  const redirectUri = `${origin}/api/auth/google/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: CFG.googleClientId,
      client_secret: CFG.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    const body = await tokenRes.text().catch(() => '');
    return fail(`Could not exchange the Google code (${tokenRes.status}). ${body.slice(0, 120)}`);
  }
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) return fail('Google did not return an access token.');

  const meRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!meRes.ok) return fail('Could not read your Google profile.');
  const profile = (await meRes.json()) as { sub?: string; email?: string; name?: string };
  if (!profile.sub || !profile.email) return fail('Google did not return an email address.');

  const email = profile.email.trim().toLowerCase();
  const name = (profile.name || email.split('@')[0]).trim();
  const googleUserId = userIdForGoogle(profile.sub);

  // If this Google account already has a user record, use it.
  let user = await blobRead<UserRecord>(userPath(googleUserId));
  if (!user) {
    // Same email registered with password before? Link Google to that account.
    const emailUserId = userIdForEmail(email);
    const emailUser = await blobRead<UserRecord>(userPath(emailUserId));
    if (emailUser) {
      emailUser.provider = 'google';
      emailUser.googleSub = profile.sub;
      emailUser.verified = true;
      await blobWrite(userPath(emailUserId), emailUser);
      user = emailUser;
    } else {
      user = {
        userId: googleUserId,
        email,
        name,
        provider: 'google',
        googleSub: profile.sub,
        verified: true,
        createdAt: new Date().toISOString(),
      };
      await blobWrite(userPath(googleUserId), user);
    }
  }

  const headers: Record<string, string> = {
    Location: `${origin}/`,
    'Set-Cookie': sessionCookie(user.userId),
  };
  return new Response(null, { status: 302, headers });
}
