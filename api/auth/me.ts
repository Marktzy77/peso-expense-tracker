import { blobRead, getSessionUserId, json, userPath, type UserRecord } from '../_lib';

export default async function handler(req: Request): Promise<Response> {
  const userId = getSessionUserId(req);
  if (!userId) return json({ user: null }, 401);
  const user = await blobRead<UserRecord>(userPath(userId));
  if (!user) return json({ user: null }, 401);
  return json({ user: { email: user.email, name: user.name, provider: user.provider } });
}
