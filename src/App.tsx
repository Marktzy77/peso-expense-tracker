import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, WALLETS, peso, startOfMonth, startOfWeek,
  sumInRange, todayStr, uid, walletBalance,
  type Budget, type Goal, type Txn, type TxnType, type UserData, type WalletId,
} from './lib';

interface User {
  email: string;
  name: string;
  provider: string;
}

interface Config {
  googleConfigured: boolean;
  emailConfigured: boolean;
  authSecretConfigured: boolean;
  blobConfigured: boolean;
}

async function api(path: string, body?: unknown): Promise<any> {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// ---------------------------------------------------------------------------
// Install prompt (PWA) — beforeinstallprompt, optional, never forced.
// ---------------------------------------------------------------------------
function useInstallPrompt() {
  const [deferred, setDeferred] = useState<any>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const dismissedUntil = Number(localStorage.getItem('pet_pwa_dismissed_until') || 0);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e);
      if (Date.now() > dismissedUntil) {
        setTimeout(() => setShow(true), 2500);
      }
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);
  const install = async () => {
    if (!deferred) return;
    setShow(false);
    await deferred.prompt();
    setDeferred(null);
  };
  const dismiss = () => {
    setShow(false);
    localStorage.setItem('pet_pwa_dismissed_until', String(Date.now() + 7 * 24 * 60 * 60 * 1000));
  };
  return { show, install, dismiss, available: !!deferred };
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
export default function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const c = await api('/api/config');
        setConfig(c);
      } catch {
        setConfig({ googleConfigured: false, emailConfigured: false, authSecretConfigured: false, blobConfigured: false });
      }
      try {
        const me = await api('/api/auth/me');
        if (me.user) setUser(me.user);
      } catch {
        /* not logged in */
      }
      setBooted(true);
    })();
  }, []);

  // Register the service worker (PWA offline support).
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  if (!booted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-emerald-950 text-emerald-50">
        <p className="text-lg">Loading Peso Expense Tracker…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      {user && config ? (
        <Dashboard user={user} config={config} onLogout={() => setUser(null)} />
      ) : (
        <AuthScreen config={config} onAuthed={(u) => setUser(u)} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Auth screen — Google, email/password, verification code.
// ---------------------------------------------------------------------------
function AuthScreen({ config, onAuthed }: { config: Config | null; onAuthed: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');

  const googleConfigured = config?.googleConfigured ?? false;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const r = await api('/api/auth/register', { name, email, password });
        setVerifyEmail(r.email);
        if (r.devCode) setDevCode(r.devCode);
        setInfo(
          r.sent
            ? `We sent a 6-digit code to ${r.email}. Enter it below to activate your account.`
            : `We could not send the email yet (email is not set up on this site). Your code is shown below — enter it to activate your account.`,
        );
      } else {
        const r = await api('/api/auth/login', { email, password });
        onAuthed(r.user);
      }
    } catch (e: any) {
      const msg = String(e.message || 'Something went wrong.');
      if (msg.includes('verify your email')) {
        setVerifyEmail(email);
        setInfo('Your email is not verified yet. Enter the code we sent you.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const r = await api('/api/auth/verify', { email: verifyEmail, code });
      onAuthed(r.user);
    } catch (e: any) {
      setError(String(e.message || 'Verification failed.'));
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    setError('');
    setInfo('');
    try {
      const r = await api('/api/auth/resend-code', { email: verifyEmail });
      if (r.devCode) setDevCode(r.devCode);
      setInfo(r.sent ? 'A new code was sent to your email.' : 'A new code was generated — see below.');
    } catch (e: any) {
      setError(String(e.message || 'Could not resend the code.'));
    }
  }

  if (verifyEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-lg">
          <h1 className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">Verify your email</h1>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">
            We sent a 6-digit code to <b>{verifyEmail}</b>. It expires in 10 minutes.
          </p>
          {info && <p className="mt-3 rounded-lg bg-emerald-50 dark:bg-emerald-950 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">{info}</p>}
          {devCode && (
            <p className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
              Email sending is not set up on this site yet (dev mode) — your code is <b className="text-lg tracking-widest">{devCode}</b>
            </p>
          )}
          {error && <p className="mt-3 rounded-lg bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
          <form onSubmit={submitCode} className="mt-4 space-y-3">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              placeholder="123456"
              className="w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-4 py-3 text-center text-2xl tracking-[0.5em]"
            />
            <button
              disabled={loading || code.length !== 6}
              className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white disabled:opacity-50"
            >
              {loading ? 'Verifying…' : 'Verify & log in'}
            </button>
          </form>
          <div className="mt-3 flex justify-between text-sm">
            <button onClick={resendCode} className="text-emerald-700 dark:text-emerald-400 font-semibold">Resend code</button>
            <button onClick={() => { setVerifyEmail(''); setCode(''); setDevCode(''); setError(''); setInfo(''); }} className="text-stone-500">Back</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-lg">
        <h1 className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-400">₱ Peso Expense Tracker</h1>
        <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
          Track income & spending in pesos. Your data saves in the cloud under your account.
        </p>

        {config && !config.blobConfigured && (
          <p className="mt-3 rounded-lg bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-700 dark:text-red-300">
            Cloud storage is not connected yet — registering will not work until the site owner connects the Blob store in Vercel.
          </p>
        )}
        {config && !config.emailConfigured && (
          <p className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
            Email sending is not set up yet — verification codes will be shown on screen (dev mode) until the owner adds a Resend API key.
          </p>
        )}

        <button
          onClick={() => {
            if (!googleConfigured) {
              setError('Google login is not set up yet. The site owner needs to add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel (see README).');
              return;
            }
            window.location.href = '/api/auth/google';
          }}
          className="mt-4 w-full rounded-xl border border-stone-300 dark:border-stone-700 px-4 py-3 font-semibold hover:bg-stone-50 dark:hover:bg-stone-800"
        >
          <span className="mr-2 inline-block h-4 w-4 rounded-full bg-gradient-to-r from-red-500 via-yellow-500 to-blue-500 align-middle" />
          Continue with Google
          {!googleConfigured && <span className="ml-2 text-xs font-normal text-stone-500">(not set up yet)</span>}
        </button>

        <div className="my-4 flex items-center gap-3 text-xs text-stone-400">
          <span className="h-px flex-1 bg-stone-300 dark:bg-stone-700" /> or with email <span className="h-px flex-1 bg-stone-300 dark:bg-stone-700" />
        </div>

        <div className="flex rounded-xl bg-stone-100 dark:bg-stone-800 p-1">
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              onClick={() => { setMode(m); setError(''); setInfo(''); }}
              className={`flex-1 rounded-lg py-2 font-semibold capitalize ${mode === m ? 'bg-white dark:bg-stone-900 shadow' : 'text-stone-500'}`}
            >
              {m === 'login' ? 'Log in' : 'Register'}
            </button>
          ))}
        </div>

        {error && <p className="mt-3 rounded-lg bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        {info && <p className="mt-3 rounded-lg bg-emerald-50 dark:bg-emerald-950 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">{info}</p>}

        <form onSubmit={submit} className="mt-4 space-y-3">
          {mode === 'register' && (
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-4 py-3" />
          )}
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required placeholder="Email address" className="w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-4 py-3" />
          <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required minLength={6} placeholder="Password (at least 6 characters)" className="w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-4 py-3" />
          <button disabled={loading} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white disabled:opacity-50">
            {loading ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Register — send me a code'}
          </button>
        </form>
        <p className="mt-4 text-center text-xs text-stone-500">
          Registering with email sends a 6-digit verification code to your inbox.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
function Dashboard({ user, config, onLogout }: { user: User; config: Config; onLogout: () => void }) {
  const [data, setData] = useState<UserData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error' | 'idle'>('idle');
  const loadedRef = useRef(false);
  const install = useInstallPrompt();

  // Load cloud data once.
  useEffect(() => {
    (async () => {
      try {
        const r = await api('/api/data');
        setData(r.data);
      } catch (e: any) {
        setLoadError(String(e.message || 'Could not load your data.'));
      } finally {
        loadedRef.current = true;
      }
    })();
  }, []);

  // Auto-save to the cloud whenever data changes (debounced).
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = useCallback((next: UserData) => {
    setSaveStatus('saving');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await api('/api/data', next);
        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    }, 600);
  }, []);

  const update = useCallback(
    (fn: (d: UserData) => UserData) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        save(next);
        return next;
      });
    },
    [save],
  );

  async function logout() {
    await api('/api/auth/logout', {}).catch(() => undefined);
    onLogout();
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-stone-900 p-6 shadow-lg text-center">
          <h1 className="text-xl font-bold">Could not load your data</h1>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">{loadError}</p>
          <button onClick={logout} className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white">Log out</button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p>Loading your tracker…</p>
      </div>
    );
  }

  const now = new Date();
  const today = todayStr();
  const weekStart = startOfWeek(now);
  const monthStart = startOfMonth(now);
  const tIn = sumInRange(data.transactions, 'income', new Date(today), new Date(today));
  const tOut = sumInRange(data.transactions, 'expense', new Date(today), new Date(today));
  const wIn = sumInRange(data.transactions, 'income', weekStart, now);
  const wOut = sumInRange(data.transactions, 'expense', weekStart, now);
  const mIn = sumInRange(data.transactions, 'income', monthStart, now);
  const mOut = sumInRange(data.transactions, 'expense', monthStart, now);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">₱ Peso Expense Tracker</h1>
          <p className="text-sm text-stone-500">Hi, {user.name} · {user.email}</p>
        </div>
        <button onClick={logout} className="rounded-xl border border-stone-300 dark:border-stone-700 px-3 py-2 text-sm font-semibold">Log out</button>
      </header>

      <p className="mt-2 text-xs text-stone-500">
        {saveStatus === 'saving' && 'Saving to cloud…'}
        {saveStatus === 'saved' && '✓ Saved to your cloud account'}
        {saveStatus === 'error' && '⚠ Could not save — check your connection'}
        {saveStatus === 'idle' && 'Your changes save automatically to the cloud.'}
      </p>

      {config && !config.authSecretConfigured && (
        <p className="mt-3 rounded-lg bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          Setup note: AUTH_SECRET is not set in Vercel yet — sessions use a dev fallback. The site owner should add a random AUTH_SECRET env var.
        </p>
      )}

      {/* Totals */}
      <section className="mt-4 grid grid-cols-3 gap-3">
        <TotalCard label="Today" income={tIn} expense={tOut} />
        <TotalCard label="This week" income={wIn} expense={wOut} />
        <TotalCard label="This month" income={mIn} expense={mOut} />
      </section>

      <AddTransaction onAdd={(t) => update((d) => ({ ...d, transactions: [t, ...d.transactions] }))} />

      {/* Wallets */}
      <section className="mt-6">
        <h2 className="text-lg font-bold">Wallets</h2>
        <div className="mt-2 grid grid-cols-3 gap-3">
          {WALLETS.map((w) => {
            const bal = walletBalance(data.transactions, w.id);
            return (
              <div key={w.id} className="rounded-2xl bg-white dark:bg-stone-900 p-4 shadow-sm">
                <p className="text-sm text-stone-500">{w.label}</p>
                <p className={`text-lg font-bold ${bal < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>{peso(bal)}</p>
              </div>
            );
          })}
        </div>
      </section>

      <DailySummary txns={data.transactions} />

      <Budgets data={data} onChange={update} />
      <Goals data={data} onChange={update} />

      {/* Transactions */}
      <section className="mt-6">
        <h2 className="text-lg font-bold">Transactions</h2>
        {data.transactions.length === 0 ? (
          <p className="mt-2 rounded-2xl bg-white dark:bg-stone-900 p-4 text-sm text-stone-500 shadow-sm">
            No transactions yet. Add your first income or expense above.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {groupByDay(data.transactions).map(([day, list]) => (
              <div key={day}>
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{day === today ? 'Today' : day}</p>
                {list.map((t) => (
                  <div key={t.id} className="mt-1 flex items-center justify-between rounded-2xl bg-white dark:bg-stone-900 px-4 py-3 shadow-sm">
                    <div>
                      <p className="font-semibold">{t.note || t.category}</p>
                      <p className="text-xs text-stone-500">{t.category} · {WALLETS.find((w) => w.id === t.wallet)?.label}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className={`font-bold ${t.type === 'income' ? 'text-emerald-600' : 'text-red-600'}`}>
                        {t.type === 'income' ? '+' : '−'}{peso(t.amount)}
                      </p>
                      <button
                        onClick={() => update((d) => ({ ...d, transactions: d.transactions.filter((x) => x.id !== t.id) }))}
                        className="text-stone-400 hover:text-red-600"
                        aria-label="Delete"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* PWA install banner — optional, never forced */}
      {install.show && (
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-2xl bg-emerald-700 p-4 text-white shadow-xl">
          <p className="font-bold">Add to Home Screen?</p>
          <p className="text-sm opacity-90">Install Peso Expense Tracker on your phone like an app — it also works offline.</p>
          <div className="mt-3 flex gap-2">
            <button onClick={install.install} className="flex-1 rounded-xl bg-white px-4 py-2 font-bold text-emerald-800">Add</button>
            <button onClick={install.dismiss} className="flex-1 rounded-xl border border-white/60 px-4 py-2 font-semibold">Not now</button>
          </div>
        </div>
      )}
    </div>
  );
}

function TotalCard({ label, income, expense }: { label: string; income: number; expense: number }) {
  return (
    <div className="rounded-2xl bg-white dark:bg-stone-900 p-4 shadow-sm">
      <p className="text-sm font-semibold text-stone-500">{label}</p>
      <p className="mt-1 text-sm text-emerald-600">+{peso(income)}</p>
      <p className="text-sm text-red-600">−{peso(expense)}</p>
      <p className="mt-1 font-bold">{peso(income - expense)}</p>
    </div>
  );
}

function groupByDay(txns: Txn[]): [string, Txn[]][] {
  const map = new Map<string, Txn[]>();
  const sorted = [...txns].sort((a, b) => (a.date < b.date ? 1 : -1));
  for (const t of sorted) {
    const arr = map.get(t.date) || [];
    arr.push(t);
    map.set(t.date, arr);
  }
  return [...map.entries()];
}

function AddTransaction({ onAdd }: { onAdd: (t: Txn) => void }) {
  const [type, setType] = useState<TxnType>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Food');
  const [wallet, setWallet] = useState<WalletId>('cash');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayStr());

  const cats = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (!n || n <= 0) return;
    onAdd({ id: uid(), type, amount: n, category, wallet, note: note.trim(), date });
    setAmount('');
    setNote('');
  }

  return (
    <form onSubmit={submit} className="mt-6 rounded-2xl bg-white dark:bg-stone-900 p-4 shadow-sm">
      <h2 className="text-lg font-bold">Add transaction</h2>
      <div className="mt-3 flex rounded-xl bg-stone-100 dark:bg-stone-800 p-1">
        {(['expense', 'income'] as const).map((t) => (
          <button
            type="button"
            key={t}
            onClick={() => { setType(t); setCategory(t === 'expense' ? 'Food' : 'Salary'); }}
            className={`flex-1 rounded-lg py-2 font-semibold capitalize ${type === t ? (t === 'expense' ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300' : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300') : 'text-stone-500'}`}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" required placeholder="Amount (₱)" className="rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2">
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={wallet} onChange={(e) => setWallet(e.target.value as WalletId)} className="rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2">
          {WALLETS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </select>
        <input value={date} onChange={(e) => setDate(e.target.value)} type="date" className="rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2" />
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional) — e.g. Jeepney to work" className="mt-3 w-full rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2" />
      <button className="mt-3 w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white">
        Add {type === 'expense' ? 'expense' : 'income'}
      </button>
    </form>
  );
}

function DailySummary({ txns }: { txns: Txn[] }) {
  const days: { date: string; income: number; expense: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const ds = d.toISOString().slice(0, 10);
    days.push({
      date: ds.slice(5),
      income: sumInRange(txns, 'income', d, d),
      expense: sumInRange(txns, 'expense', d, d),
    });
  }
  const max = Math.max(1, ...days.flatMap((d) => [d.income, d.expense]));
  return (
    <section className="mt-6">
      <h2 className="text-lg font-bold">Daily summary — last 7 days</h2>
      <div className="mt-2 rounded-2xl bg-white dark:bg-stone-900 p-4 shadow-sm space-y-2">
        {days.map((d) => (
          <div key={d.date} className="grid grid-cols-[3rem_1fr] items-center gap-2 text-sm">
            <span className="text-stone-500">{d.date}</span>
            <div>
              <div className="h-2 rounded bg-emerald-200 dark:bg-emerald-900" style={{ width: `${Math.max(2, (d.income / max) * 100)}%` }} />
              <div className="mt-1 h-2 rounded bg-red-200 dark:bg-red-900" style={{ width: `${Math.max(2, (d.expense / max) * 100)}%` }} />
              <p className="mt-0.5 text-xs text-stone-500">+{peso(d.income)} · −{peso(d.expense)}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Budgets({ data, onChange }: { data: UserData; onChange: (fn: (d: UserData) => UserData) => void }) {
  const [category, setCategory] = useState('Food');
  const [limit, setLimit] = useState('');
  const monthStart = startOfMonth(new Date());
  const now = new Date();

  return (
    <section className="mt-6">
      <h2 className="text-lg font-bold">Monthly budgets</h2>
      <div className="mt-2 space-y-2">
        {data.budgets.length === 0 && (
          <p className="rounded-2xl bg-white dark:bg-stone-900 p-4 text-sm text-stone-500 shadow-sm">No budgets yet. Set one below.</p>
        )}
        {data.budgets.map((b) => {
          const spent = data.transactions
            .filter((t) => t.type === 'expense' && t.category === b.category && t.date >= monthStart.toISOString().slice(0, 10))
            .reduce((s, t) => s + t.amount, 0);
          const pct = b.limit > 0 ? Math.min(100, Math.round((spent / b.limit) * 100)) : 0;
          return (
            <div key={b.category} className="rounded-2xl bg-white dark:bg-stone-900 p-4 shadow-sm">
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{b.category}</span>
                <span>{peso(spent)} / {peso(b.limit)}</span>
              </div>
              <div className="mt-2 h-2 rounded bg-stone-200 dark:bg-stone-700">
                <div className={`h-2 rounded ${pct >= 100 ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-xs text-stone-500">
                <span>{pct}% used</span>
                <button
                  className="text-red-600"
                  onClick={() => onChange((d) => ({ ...d, budgets: d.budgets.filter((x) => x.category !== b.category) }))}
                >
                  Remove
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(limit);
          if (!n || n <= 0) return;
          onChange((d) => ({
            ...d,
            budgets: [...d.budgets.filter((b) => b.category !== category), { category, limit: n }],
          }));
          setLimit('');
        }}
      >
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2">
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" placeholder="Monthly limit (₱)" className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2" />
        <button className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white">Set</button>
      </form>
    </section>
  );
}

function Goals({ data, onChange }: { data: UserData; onChange: (fn: (d: UserData) => UserData) => void }) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [addAmt, setAddAmt] = useState<Record<string, string>>({});

  return (
    <section className="mt-6">
      <h2 className="text-lg font-bold">Savings goals</h2>
      <div className="mt-2 space-y-2">
        {data.goals.length === 0 && (
          <p className="rounded-2xl bg-white dark:bg-stone-900 p-4 text-sm text-stone-500 shadow-sm">No goals yet. Add one below.</p>
        )}
        {data.goals.map((g) => {
          const pct = g.target > 0 ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0;
          return (
            <div key={g.id} className="rounded-2xl bg-white dark:bg-stone-900 p-4 shadow-sm">
              <div className="flex justify-between text-sm">
                <span className="font-semibold">{g.name}</span>
                <span>{peso(g.saved)} / {peso(g.target)} ({pct}%)</span>
              </div>
              <div className="mt-2 h-2 rounded bg-stone-200 dark:bg-stone-700">
                <div className="h-2 rounded bg-emerald-500" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  value={addAmt[g.id] || ''}
                  onChange={(e) => setAddAmt((p) => ({ ...p, [g.id]: e.target.value.replace(/[^0-9.]/g, '') }))}
                  inputMode="decimal"
                  placeholder="Add savings (₱)"
                  className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
                />
                <button
                  className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white"
                  onClick={() => {
                    const n = Number(addAmt[g.id]);
                    if (!n || n <= 0) return;
                    onChange((d) => ({ ...d, goals: d.goals.map((x) => (x.id === g.id ? { ...x, saved: x.saved + n } : x)) }));
                    setAddAmt((p) => ({ ...p, [g.id]: '' }));
                  }}
                >
                  Add
                </button>
                <button
                  className="rounded-xl border border-stone-300 dark:border-stone-700 px-3 py-2 text-sm text-red-600"
                  onClick={() => onChange((d) => ({ ...d, goals: d.goals.filter((x) => x.id !== g.id) }))}
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(target);
          if (!name.trim() || !n || n <= 0) return;
          onChange((d) => ({ ...d, goals: [...d.goals, { id: uid(), name: name.trim(), target: n, saved: 0 }] }));
          setName('');
          setTarget('');
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Goal name — e.g. New phone" className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2" />
        <input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" placeholder="Target (₱)" className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 bg-transparent px-3 py-2" />
        <button className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white">Add</button>
      </form>
    </section>
  );
}
