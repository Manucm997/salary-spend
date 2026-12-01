export const EXPENSE_CATEGORIES = [
  'Food & Tea',
  'Groceries',
  'Fuel & Travel',
  'Bills & Recharge',
  'Shopping',
  'Health',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type FixedItemStatus = 'paid' | 'pending';

export interface FixedCommitment {
  id: string;
  title: string;
  amount: number;
  status: FixedItemStatus;
}

export interface BankTransfer {
  id: string;
  amount: number;
  target: string;
  date: string;
  createdAt: string;
}

export interface DailyExpense {
  id: string;
  amount: number;
  spentFor: string;
  category: ExpenseCategory;
  date: string;
  createdAt: string;
}

export interface MonthFinanceData {
  salary: number;
  extraSavings: number;
  fixedItems: FixedCommitment[];
  transfers: BankTransfer[];
  expenses: DailyExpense[];
}

export interface FinanceStore {
  months: Record<string, MonthFinanceData>;
}

export interface CategoryBreakdownItem {
  category: ExpenseCategory;
  amount: number;
  percent: number;
}

export interface MonthSummary {
  fixedTotal: number;
  fixedPaidTotal: number;
  fixedPendingTotal: number;
  dontTouchVaultTotal: number;
  transferredOutTotal: number;
  dailyExpensesTotal: number;
  safeToSpend: number;
  dailySafeBudget: number;
  remainingDays: number;
  isCurrentMonth: boolean;
  categoryBreakdown: CategoryBreakdownItem[];
}

export const DEFAULT_MONTHLY_SALARY = 50000;

export function createEmptyMonthData(salary = DEFAULT_MONTHLY_SALARY): MonthFinanceData {
  return {
    salary,
    extraSavings: 0,
    fixedItems: [],
    transfers: [],
    expenses: [],
  };
}

export function getCurrentMonthKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getTodayDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultDateForMonth(monthKey: string, now = new Date()): string {
  if (monthKey === getCurrentMonthKey(now)) {
    return getTodayDateString(now);
  }
  return `${monthKey}-01`;
}

export function getPreviousMonthKey(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return getCurrentMonthKey();
  }
  const date = new Date(year, month - 2, 1);
  return getCurrentMonthKey(date);
}

export function getNextMonthKey(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return getCurrentMonthKey();
  }
  const date = new Date(year, month, 1);
  return getCurrentMonthKey(date);
}

export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return monthKey;
  }
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export function getDaysInMonth(monthKey: string): number {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return 30;
  }
  return new Date(year, month, 0).getDate();
}

export function formatINR(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const sign = rounded < 0 ? '-' : '';
  return `${sign}₹${Math.abs(rounded).toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  })}`;
}

export function computeMonthSummary(
  data: MonthFinanceData,
  monthKey: string,
  now = new Date(),
): MonthSummary {
  const fixedTotal = data.fixedItems.reduce((sum, item) => sum + item.amount, 0);
  const fixedPaidTotal = data.fixedItems
    .filter((item) => item.status === 'paid')
    .reduce((sum, item) => sum + item.amount, 0);
  const fixedPendingTotal = fixedTotal - fixedPaidTotal;

  const dontTouchVaultTotal = fixedTotal + data.extraSavings;
  const transferredOutTotal = data.transfers.reduce((sum, item) => sum + item.amount, 0);
  const dailyExpensesTotal = data.expenses.reduce((sum, item) => sum + item.amount, 0);

  const safeToSpend =
    data.salary - dontTouchVaultTotal - transferredOutTotal - dailyExpensesTotal;

  const totalDays = getDaysInMonth(monthKey);
  const currentKey = getCurrentMonthKey(now);
  const isCurrentMonth = monthKey === currentKey;
  const remainingDays = isCurrentMonth
    ? Math.max(1, totalDays - now.getDate() + 1)
    : totalDays;

  const dailySafeBudget = safeToSpend / remainingDays;

  const totalsByCategory = new Map<ExpenseCategory, number>();
  for (const expense of data.expenses) {
    totalsByCategory.set(
      expense.category,
      (totalsByCategory.get(expense.category) ?? 0) + expense.amount,
    );
  }

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(totalsByCategory.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percent: dailyExpensesTotal > 0 ? Math.round((amount / dailyExpensesTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    fixedTotal,
    fixedPaidTotal,
    fixedPendingTotal,
    dontTouchVaultTotal,
    transferredOutTotal,
    dailyExpensesTotal,
    safeToSpend,
    dailySafeBudget,
    remainingDays,
    isCurrentMonth,
    categoryBreakdown,
  };
}
