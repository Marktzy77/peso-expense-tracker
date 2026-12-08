export type WalletId = 'cash' | 'gcash' | 'bank';
export type TxnType = 'income' | 'expense';

export interface Txn {
  id: string;
  type: TxnType;
  amount: number;
  category: string;
  wallet: WalletId;
  note: string;
  date: string; // YYYY-MM-DD
}

export interface Budget {
  category: string;
  limit: number;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  saved: number;
}

export interface UserData {
  transactions: Txn[];
  budgets: Budget[];
  goals: Goal[];
}

export const EXPENSE_CATEGORIES = ['Food', 'Transport', 'Load', 'Bills', 'Shopping', 'Other'];
export const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Business', 'Gift', 'Other'];
export const WALLETS: { id: WalletId; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'gcash', label: 'GCash' },
  { id: 'bank', label: 'Bank' },
];

export const peso = (n: number) =>
  '₱' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function startOfWeek(d = new Date()): Date {
  const x = new Date(d);
  const day = x.getDay(); // 0 = Sunday
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function startOfMonth(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function sumInRange(txns: Txn[], type: TxnType, from: Date, to: Date): number {
  const f = from.toISOString().slice(0, 10);
  const t = to.toISOString().slice(0, 10);
  return txns
    .filter((x) => x.type === type && x.date >= f && x.date <= t)
    .reduce((s, x) => s + x.amount, 0);
}

export function walletBalance(txns: Txn[], wallet: WalletId): number {
  return txns
    .filter((x) => x.wallet === wallet)
    .reduce((s, x) => s + (x.type === 'income' ? x.amount : -x.amount), 0);
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
