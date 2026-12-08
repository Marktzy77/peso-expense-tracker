import { createHmac } from 'node:crypto';
import { CFG, err } from '../_lib';

// Step 1 of Google OAuth: redirect the user to Google's consent screen.
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET env vars (see README).
export default async function handler(req: Request): Promise<Response> {
  if (!CFG.googleConfigured) {
    return err(
      'Google login is not set up yet. The site owner needs to add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel (see README).',
      503,
    );
  }
  const origin = new URL(req.url).origin;
  const redirectUri = `${origin}/api/auth/google/callback`;
  const state = createHmac('sha256', CFG.authSecret)
    .update('google-oauth:' + Date.now())
    .digest('hex')
    .slice(0, 32);
  const params = new URLSearchParams({
    client_id: CFG.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });
  const headers: Record<string, string> = {
    Location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    'Set-Cookie': `pet_oauth_state=${state}; HttpOnly; Path=/; Max-Age=600; SameSite=Lax; Secure`,
  };
  return new Response(null, { status: 302, headers });
}
