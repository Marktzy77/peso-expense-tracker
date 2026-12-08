import {
  EMPTY_DATA, blobRead, blobWrite, dataPath, err, getSessionUserId, json,
  readBody, type UserData,
} from './_lib';

// GET  -> load the signed-in user's tracker data (cloud save)
// POST -> save the signed-in user's tracker data (full state)
export default async function handler(req: Request): Promise<Response> {
  const userId = getSessionUserId(req);
  if (!userId) return err('Please log in first.', 401);

  if (req.method === 'GET') {
    const data = (await blobRead<UserData>(dataPath(userId))) || EMPTY_DATA;
    return json({ ok: true, data });
  }

  if (req.method === 'POST') {
    const data = await readBody<UserData>(req);
    if (!data || !Array.isArray(data.transactions) || !Array.isArray(data.budgets) || !Array.isArray(data.goals)) {
      return err('Invalid tracker data.');
    }
    // Sanitize: keep only known fields, cap list sizes.
    const clean: UserData = {
      transactions: data.transactions.slice(0, 5000).map((t) => ({
        id: String(t.id || '').slice(0, 64),
        type: t.type === 'income' ? 'income' : 'expense',
        amount: Math.max(0, Number(t.amount) || 0),
        category: String(t.category || 'Other').slice(0, 40),
        wallet: ['cash', 'gcash', 'bank'].includes(t.wallet as string) ? (t.wallet as 'cash' | 'gcash' | 'bank') : 'cash',
        note: String(t.note || '').slice(0, 120),
        date: /^\d{4}-\d{2}-\d{2}$/.test(t.date || '') ? t.date : new Date().toISOString().slice(0, 10),
      })),
      budgets: data.budgets.slice(0, 50).map((b) => ({
        category: String(b.category || '').slice(0, 40),
        limit: Math.max(0, Number(b.limit) || 0),
      })),
      goals: data.goals.slice(0, 50).map((g) => ({
        id: String(g.id || '').slice(0, 64),
        name: String(g.name || '').slice(0, 80),
        target: Math.max(0, Number(g.target) || 0),
        saved: Math.max(0, Number(g.saved) || 0),
      })),
    };
    await blobWrite(dataPath(userId), clean);
    return json({ ok: true });
  }

  return err('Method not allowed', 405);
}
