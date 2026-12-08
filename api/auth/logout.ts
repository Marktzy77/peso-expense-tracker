import { clearSessionCookie, json } from '../_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
}
