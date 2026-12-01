import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  computeMonthSummary,
  createEmptyMonthData,
  DEFAULT_MONTHLY_SALARY,
  EXPENSE_CATEGORIES,
  formatINR,
  formatMonthLabel,
  getCurrentMonthKey,
  getDefaultDateForMonth,
  getNextMonthKey,
  getPreviousMonthKey,
  getTodayDateString,
  type BankTransfer,
  type DailyExpense,
  type ExpenseCategory,
  type FinanceStore,
  type FixedCommitment,
  type MonthFinanceData,
} from './types/finance';
import { updateNativeWidget } from './services/widgetBridge';

const STORE_STORAGE_KEY = 'salaryspend_finance_store_v1';
const LEGACY_SALARY_KEY = 'salaryspend_monthly_salary';
const LEGACY_EXPENSES_KEY = 'salaryspend_expenses';

const FIXED_PRESETS = [
  'Room Rent',
  'Bike EMI',
  'WiFi / Electricity',
  'Groceries Baseline',
] as const;

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatShortTime(date = new Date()): string {
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDisplayDate(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return dateStr;
  }
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
}

function loadFinanceStore(): FinanceStore {
  try {
    const raw = localStorage.getItem(STORE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FinanceStore>;
      if (parsed && typeof parsed.months === 'object' && parsed.months !== null) {
        return { months: parsed.months };
      }
    }

    // Migrate v1 storage if present
    const legacySalaryRaw = localStorage.getItem(LEGACY_SALARY_KEY);
    const legacyExpensesRaw = localStorage.getItem(LEGACY_EXPENSES_KEY);
    if (legacySalaryRaw !== null || legacyExpensesRaw !== null) {
      const currentKey = getCurrentMonthKey();
      const parsedSalary = Number(legacySalaryRaw);
      const salary =
        Number.isFinite(parsedSalary) && parsedSalary >= 0
          ? parsedSalary
          : DEFAULT_MONTHLY_SALARY;

      const migratedExpenses: DailyExpense[] = [];
      if (legacyExpensesRaw) {
        const legacyList = JSON.parse(legacyExpensesRaw) as Array<{
          id?: string;
          amount?: number;
          spentFor?: string;
          createdAt?: string;
        }>;
        if (Array.isArray(legacyList)) {
          for (const item of legacyList) {
            if (
              typeof item?.amount === 'number' &&
              Number.isFinite(item.amount) &&
              typeof item.spentFor === 'string'
            ) {
              const iso = typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString();
              migratedExpenses.push({
                id: typeof item.id === 'string' ? item.id : makeId(),
                amount: item.amount,
                spentFor: item.spentFor,
                category: 'Other',
                date: iso.slice(0, 10),
                createdAt: iso,
              });
            }
          }
        }
      }

      return {
        months: {
          [currentKey]: {
            ...createEmptyMonthData(salary),
            expenses: migratedExpenses,
          },
        },
      };
    }
  } catch {
    // Fallback to clean store
  }

  const currentKey = getCurrentMonthKey();
  return {
    months: {
      [currentKey]: createEmptyMonthData(DEFAULT_MONTHLY_SALARY),
    },
  };
}

function getMonthDataFromStore(store: FinanceStore, monthKey: string): MonthFinanceData {
  return store.months[monthKey] ?? createEmptyMonthData(DEFAULT_MONTHLY_SALARY);
}

function syncWidgetForMonth(data: MonthFinanceData, monthKey: string): void {
  const summary = computeMonthSummary(data, monthKey);
  const latestExpense = data.expenses[0];

  void updateNativeWidget({
    safeToSpend: formatINR(summary.safeToSpend),
    vaultReserve: formatINR(summary.dontTouchVaultTotal),
    transferredOut: formatINR(summary.transferredOutTotal),
    lastSpend: latestExpense
      ? `${formatINR(latestExpense.amount)} • ${latestExpense.spentFor}`
      : 'No spends yet',
    updatedAt: formatShortTime(),
  });
}

function shouldOpenAddExpenseFromUrl(urlString: string): boolean {
  const normalized = urlString.toLowerCase();
  return (
    normalized.includes('salaryspend://add-expense') ||
    normalized.includes('action=add-expense')
  );
}

export function App() {
  const [store, setStore] = useState<FinanceStore>(loadFinanceStore);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());

  // Salary & Extra Savings edit states
  const [isEditingSalary, setIsEditingSalary] = useState(false);
  const [salaryDraft, setSalaryDraft] = useState('');
  const [isEditingSavings, setIsEditingSavings] = useState(false);
  const [savingsDraft, setSavingsDraft] = useState('');

  // Fixed commitment form state (create or edit)
  const [editingFixedId, setEditingFixedId] = useState<string | null>(null);
  const [fixedTitle, setFixedTitle] = useState('');
  const [fixedAmount, setFixedAmount] = useState('');
  const [fixedNotice, setFixedNotice] = useState('');

  // Bank Transfer Out form state
  const [transferAmount, setTransferAmount] = useState('');
  const [transferTarget, setTransferTarget] = useState('');
  const [transferDate, setTransferDate] = useState(() => getTodayDateString());
  const [transferError, setTransferError] = useState('');

  // Quick-Add Expense Modal state
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseReason, setExpenseReason] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('Food & Tea');
  const [expenseDate, setExpenseDate] = useState(() => getTodayDateString());
  const [expenseError, setExpenseError] = useState('');

  const modalAmountInputRef = useRef<HTMLInputElement | null>(null);

  const monthData = useMemo(
    () => getMonthDataFromStore(store, selectedMonth),
    [store, selectedMonth],
  );

  const summary = useMemo(
    () => computeMonthSummary(monthData, selectedMonth),
    [monthData, selectedMonth],
  );

  const monthPills = useMemo(() => {
    const current = getCurrentMonthKey();
    const prev = getPreviousMonthKey(current);
    const keys = new Set<string>([prev, current, selectedMonth, ...Object.keys(store.months)]);
    return Array.from(keys).sort().reverse().slice(0, 6);
  }, [store.months, selectedMonth]);

  // Persist store to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors
    }
  }, [store]);

  // Live widget sync whenever active month data changes
  useEffect(() => {
    syncWidgetForMonth(monthData, selectedMonth);
  }, [monthData, selectedMonth]);

  const openQuickExpenseModal = useCallback(
    (targetMonth?: string) => {
      const monthToUse = targetMonth ?? selectedMonth;
      if (targetMonth && targetMonth !== selectedMonth) {
        setSelectedMonth(targetMonth);
      }
      setExpenseDate(getDefaultDateForMonth(monthToUse));
      setExpenseError('');
      setIsExpenseModalOpen(true);
    },
    [selectedMonth],
  );

  // Auto-focus Amount input whenever Quick-Add modal opens
  useEffect(() => {
    if (!isExpenseModalOpen) {
      return;
    }
    const timer = window.setTimeout(() => {
      modalAmountInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isExpenseModalOpen]);

  // Deep-link listener for ?action=add-expense and salaryspend://add-expense
  useEffect(() => {
    if (shouldOpenAddExpenseFromUrl(window.location.href)) {
      const currentMonth = getCurrentMonthKey();
      openQuickExpenseModal(currentMonth);
      const url = new URL(window.location.href);
      url.searchParams.delete('action');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }

    if (!Capacitor.isNativePlatform()) {
      return;
    }

    let listenerHandle: { remove: () => Promise<void> } | null = null;

    void CapacitorApp.getLaunchUrl().then((launch) => {
      if (launch?.url && shouldOpenAddExpenseFromUrl(launch.url)) {
        openQuickExpenseModal(getCurrentMonthKey());
      }
    });

    void CapacitorApp.addListener('appUrlOpen', (event) => {
      if (event?.url && shouldOpenAddExpenseFromUrl(event.url)) {
        openQuickExpenseModal(getCurrentMonthKey());
      }
    }).then((handle) => {
      listenerHandle = handle;
    });

    return () => {
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, [openQuickExpenseModal]);

  // Keep transfer date aligned when switching months
  useEffect(() => {
    setTransferDate(getDefaultDateForMonth(selectedMonth));
    setIsEditingSalary(false);
    setIsEditingSavings(false);
    setFixedNotice('');
  }, [selectedMonth]);

  const updateMonthData = useCallback(
    (monthKey: string, updater: (prev: MonthFinanceData) => MonthFinanceData) => {
      setStore((prevStore) => {
        const currentData = getMonthDataFromStore(prevStore, monthKey);
        const updated = updater(currentData);
        return {
          months: {
            ...prevStore.months,
            [monthKey]: updated,
          },
        };
      });
    },
    [],
  );

  const handleSaveSalary = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number(salaryDraft.replace(/,/g, '').trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      salary: Math.round(parsed * 100) / 100,
    }));
    setIsEditingSalary(false);
  };

  const handleSaveExtraSavings = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number(savingsDraft.replace(/,/g, '').trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      extraSavings: Math.round(parsed * 100) / 100,
    }));
    setIsEditingSavings(false);
  };

  const handleSaveFixedItem = (event: FormEvent) => {
    event.preventDefault();
    const title = fixedTitle.trim();
    const parsedAmount = Number(fixedAmount.trim());
    if (!title || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFixedNotice('Enter a commitment name and an amount greater than ₹0.');
      return;
    }

    const rounded = Math.round(parsedAmount * 100) / 100;

    updateMonthData(selectedMonth, (prev) => {
      if (editingFixedId) {
        return {
          ...prev,
          fixedItems: prev.fixedItems.map((item) =>
            item.id === editingFixedId ? { ...item, title, amount: rounded } : item,
          ),
        };
      }
      const newItem: FixedCommitment = {
        id: makeId(),
        title,
        amount: rounded,
        status: 'pending',
      };
      return {
        ...prev,
        fixedItems: [...prev.fixedItems, newItem],
      };
    });

    setEditingFixedId(null);
    setFixedTitle('');
    setFixedAmount('');
    setFixedNotice('');
  };

  const handleToggleFixedStatus = (id: string) => {
    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      fixedItems: prev.fixedItems.map((item) =>
        item.id === id
          ? { ...item, status: item.status === 'paid' ? 'pending' : 'paid' }
          : item,
      ),
    }));
  };

  const handleEditFixedItem = (item: FixedCommitment) => {
    setEditingFixedId(item.id);
    setFixedTitle(item.title);
    setFixedAmount(String(item.amount));
    setFixedNotice('');
  };

  const handleDeleteFixedItem = (id: string) => {
    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      fixedItems: prev.fixedItems.filter((item) => item.id !== id),
    }));
    if (editingFixedId === id) {
      setEditingFixedId(null);
      setFixedTitle('');
      setFixedAmount('');
    }
  };

  const handleCopyPreviousFixed = () => {
    const prevKey = getPreviousMonthKey(selectedMonth);
    const prevData = store.months[prevKey];
    if (!prevData || prevData.fixedItems.length === 0) {
      setFixedNotice(`No fixed items found in ${formatMonthLabel(prevKey)}.`);
      return;
    }

    const copiedItems: FixedCommitment[] = prevData.fixedItems.map((item) => ({
      id: makeId(),
      title: item.title,
      amount: item.amount,
      status: 'pending',
    }));

    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      fixedItems: [...prev.fixedItems, ...copiedItems],
      extraSavings: prev.extraSavings === 0 ? prevData.extraSavings : prev.extraSavings,
    }));
    setFixedNotice(
      `Copied ${copiedItems.length} fixed item${copiedItems.length > 1 ? 's' : ''} from ${formatMonthLabel(prevKey)}.`,
    );
  };

  const handleAddTransfer = (event: FormEvent) => {
    event.preventDefault();
    const parsedAmount = Number(transferAmount.trim());
    const target = transferTarget.trim();

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setTransferError('Enter a transfer amount greater than ₹0.');
      return;
    }
    if (!target) {
      setTransferError('Enter a target bank or recipient name.');
      return;
    }

    const newTransfer: BankTransfer = {
      id: makeId(),
      amount: Math.round(parsedAmount * 100) / 100,
      target,
      date: transferDate || getDefaultDateForMonth(selectedMonth),
      createdAt: new Date().toISOString(),
    };

    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      transfers: [newTransfer, ...prev.transfers],
    }));

    setTransferAmount('');
    setTransferTarget('');
    setTransferError('');
  };

  const handleDeleteTransfer = (id: string) => {
    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      transfers: prev.transfers.filter((item) => item.id !== id),
    }));
  };

  const handleAddExpense = (event: FormEvent) => {
    event.preventDefault();
    const parsedAmount = Number(expenseAmount.trim());
    const spentFor = expenseReason.trim();

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setExpenseError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (!spentFor) {
      setExpenseError('Enter what you spent on.');
      return;
    }

    const chosenDate = expenseDate || getDefaultDateForMonth(selectedMonth);
    const targetMonthKey = /^\d{4}-\d{2}/.test(chosenDate)
      ? chosenDate.slice(0, 7)
      : selectedMonth;

    const newExpense: DailyExpense = {
      id: makeId(),
      amount: Math.round(parsedAmount * 100) / 100,
      spentFor,
      category: expenseCategory,
      date: chosenDate,
      createdAt: new Date().toISOString(),
    };

    updateMonthData(targetMonthKey, (prev) => ({
      ...prev,
      expenses: [newExpense, ...prev.expenses],
    }));

    if (targetMonthKey !== selectedMonth) {
      setSelectedMonth(targetMonthKey);
    }

    setExpenseAmount('');
    setExpenseReason('');
    setExpenseError('');
    setIsExpenseModalOpen(false);
  };

  const handleDeleteExpense = (id: string) => {
    updateMonthData(selectedMonth, (prev) => ({
      ...prev,
      expenses: prev.expenses.filter((item) => item.id !== id),
    }));
  };

  const spendBalanceTone =
    summary.safeToSpend < 0
      ? 'tone-danger'
      : monthData.salary > 0 && summary.safeToSpend < monthData.salary * 0.15
        ? 'tone-warn'
        : 'tone-ok';

  return (
    <div className="app-shell">
      {/* Top Bar & Month Selector */}
      <div className="topbar">
        <div className="topbar-title-group">
          <span className="brand-dot" aria-hidden="true" />
          <div>
            <h1 className="app-name">SalarySpend</h1>
            <p className="app-subtitle">3-Bucket Salary &amp; Spend Tracker</p>
          </div>
        </div>

        <button
          type="button"
          className="btn-quick-add"
          onClick={() => openQuickExpenseModal()}
        >
          + Add Expense
        </button>
      </div>

      <section className="month-bar" aria-label="Month selector">
        <div className="month-controls">
          <button
            type="button"
            className="btn-month-nav"
            aria-label="Previous month"
            onClick={() => setSelectedMonth((m) => getPreviousMonthKey(m))}
          >
            ‹
          </button>
          <input
            type="month"
            className="month-picker"
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => {
              if (e.target.value) setSelectedMonth(e.target.value);
            }}
          />
          <button
            type="button"
            className="btn-month-nav"
            aria-label="Next month"
            onClick={() => setSelectedMonth((m) => getNextMonthKey(m))}
          >
            ›
          </button>
        </div>

        <div className="month-pills">
          {monthPills.map((monthKey) => (
            <button
              key={monthKey}
              type="button"
              className={`month-pill ${monthKey === selectedMonth ? 'is-active' : ''}`}
              onClick={() => setSelectedMonth(monthKey)}
            >
              {formatMonthLabel(monthKey)}
            </button>
          ))}
        </div>
      </section>

      {/* Account 3 Hero Card: Spend Account */}
      <header className="hero-card" aria-label="Spend Account Summary">
        <div className="hero-top">
          <div>
            <span className="eyebrow">ACCOUNT 3 · SPEND ACCOUNT (SAFE TO SPEND)</span>
            <div className={`hero-balance ${spendBalanceTone}`}>
              {formatINR(summary.safeToSpend)}
            </div>
            <p className="daily-budget-line">
              Daily safe budget:{' '}
              <strong>{formatINR(Math.max(0, summary.dailySafeBudget))} / day</strong> ·{' '}
              {summary.remainingDays} {summary.isCurrentMonth ? 'days left' : 'days'}
            </p>
          </div>

          <div className="salary-box">
            <span className="metric-label">Monthly Salary</span>
            {isEditingSalary ? (
              <form className="inline-edit-form" onSubmit={handleSaveSalary}>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={salaryDraft}
                  onChange={(e) => setSalaryDraft(e.target.value)}
                  className="inline-edit-input"
                  aria-label="Monthly salary amount"
                  autoFocus
                />
                <button type="submit" className="btn-inline-save">
                  Save
                </button>
              </form>
            ) : (
              <div className="inline-value-row">
                <strong className="salary-amount">{formatINR(monthData.salary)}</strong>
                <button
                  type="button"
                  className="btn-inline-edit"
                  onClick={() => {
                    setSalaryDraft(String(monthData.salary));
                    setIsEditingSalary(true);
                  }}
                >
                  Edit
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="bucket-strip">
          <div className="bucket-chip">
            <span className="bucket-chip-label">1. Don&apos;t Touch Vault</span>
            <strong className="bucket-chip-val">{formatINR(summary.dontTouchVaultTotal)}</strong>
          </div>
          <div className="bucket-chip">
            <span className="bucket-chip-label">2. Transferred Out</span>
            <strong className="bucket-chip-val">{formatINR(summary.transferredOutTotal)}</strong>
          </div>
          <div className="bucket-chip">
            <span className="bucket-chip-label">3. Daily Expenses</span>
            <strong className="bucket-chip-val">{formatINR(summary.dailyExpensesTotal)}</strong>
          </div>
        </div>
      </header>

      <main className="dashboard-grid">
        {/* Account 1: Don't Touch Vault & Fixed Monthly Needs */}
        <section className="card" aria-labelledby="vault-title">
          <div className="card-header-row">
            <div>
              <span className="section-kicker">ACCOUNT 1 · PROTECTED RESERVE</span>
              <h2 id="vault-title" className="card-title">
                &ldquo;Don&apos;t Touch&rdquo; Vault &amp; Fixed EMIs
              </h2>
            </div>
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={handleCopyPreviousFixed}
            >
              Copy Prev Month
            </button>
          </div>

          <div className="vault-banner">
            <div>
              <span className="vault-banner-label">Move to Don&apos;t Touch Bank on Salary Day</span>
              <strong className="vault-banner-amount">
                {formatINR(summary.dontTouchVaultTotal)}
              </strong>
              <span className="vault-banner-sub">
                Fixed Needs {formatINR(summary.fixedTotal)} + Extra Savings{' '}
                {formatINR(monthData.extraSavings)}
              </span>
            </div>
            <div className="vault-status-pills">
              <span className="status-pill is-paid">
                Paid {formatINR(summary.fixedPaidTotal)}
              </span>
              <span className="status-pill is-pending">
                Pending {formatINR(summary.fixedPendingTotal)}
              </span>
            </div>
          </div>

          <div className="extra-savings-row">
            <span className="field-label-inline">Extra &ldquo;Don&apos;t Touch&rdquo; Savings:</span>
            {isEditingSavings ? (
              <form className="inline-edit-form" onSubmit={handleSaveExtraSavings}>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={savingsDraft}
                  onChange={(e) => setSavingsDraft(e.target.value)}
                  className="inline-edit-input light-input"
                  aria-label="Extra Don't Touch savings amount"
                  autoFocus
                />
                <button type="submit" className="btn-inline-save">
                  Save
                </button>
              </form>
            ) : (
              <div className="inline-value-row">
                <strong>{formatINR(monthData.extraSavings)}</strong>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => {
                    setSavingsDraft(String(monthData.extraSavings));
                    setIsEditingSavings(true);
                  }}
                >
                  Edit
                </button>
              </div>
            )}
          </div>

          <div className="preset-row" aria-label="Quick fixed item presets">
            {FIXED_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="preset-chip"
                onClick={() => {
                  setEditingFixedId(null);
                  setFixedTitle(preset);
                }}
              >
                + {preset}
              </button>
            ))}
          </div>

          <form className="compact-form" onSubmit={handleSaveFixedItem} noValidate>
            <input
              type="text"
              placeholder="Rent, Bike EMI, WiFi..."
              maxLength={45}
              value={fixedTitle}
              onChange={(e) => {
                setFixedTitle(e.target.value);
                if (fixedNotice) setFixedNotice('');
              }}
              aria-label="Fixed commitment title"
            />
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              placeholder="Amount ₹"
              value={fixedAmount}
              onChange={(e) => {
                setFixedAmount(e.target.value);
                if (fixedNotice) setFixedNotice('');
              }}
              aria-label="Fixed commitment amount"
            />
            <button type="submit" className="btn-dark-sm">
              {editingFixedId ? 'Update' : 'Add'}
            </button>
            {editingFixedId ? (
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => {
                  setEditingFixedId(null);
                  setFixedTitle('');
                  setFixedAmount('');
                }}
              >
                Cancel
              </button>
            ) : null}
          </form>

          {fixedNotice ? <p className="notice-text">{fixedNotice}</p> : null}

          {monthData.fixedItems.length === 0 ? (
            <p className="empty-state">
              No fixed commitments for {formatMonthLabel(selectedMonth)}. Add Rent/EMI above or copy from previous month.
            </p>
          ) : (
            <ul className="item-list">
              {monthData.fixedItems.map((item) => (
                <li key={item.id} className="list-row">
                  <div className="list-main">
                    <span className="row-title">{item.title}</span>
                    <button
                      type="button"
                      className={`toggle-status ${item.status === 'paid' ? 'is-paid' : 'is-pending'}`}
                      onClick={() => handleToggleFixedStatus(item.id)}
                    >
                      {item.status === 'paid' ? 'Paid' : 'Pending'}
                    </button>
                  </div>
                  <div className="row-actions">
                    <strong className="row-amount">{formatINR(item.amount)}</strong>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => handleEditFixedItem(item)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-delete"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => handleDeleteFixedItem(item.id)}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Account 2: Bank Transfer Out */}
        <section className="card" aria-labelledby="transfers-title">
          <div className="card-header-row">
            <div>
              <span className="section-kicker">ACCOUNT 2 · EXTERNAL BANK TRANSFERS</span>
              <h2 id="transfers-title" className="card-title">
                Bank Transfer Out
              </h2>
            </div>
            <strong className="section-total">{formatINR(summary.transferredOutTotal)}</strong>
          </div>

          <form className="transfer-form" onSubmit={handleAddTransfer} noValidate>
            <div className="transfer-inputs">
              <input
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                placeholder="Amount ₹"
                value={transferAmount}
                onChange={(e) => {
                  setTransferAmount(e.target.value);
                  if (transferError) setTransferError('');
                }}
                aria-label="Transfer amount"
              />
              <input
                type="text"
                maxLength={50}
                placeholder="Target Bank / Person"
                value={transferTarget}
                onChange={(e) => {
                  setTransferTarget(e.target.value);
                  if (transferError) setTransferError('');
                }}
                aria-label="Target bank or recipient"
              />
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                aria-label="Transfer date"
              />
            </div>
            <button type="submit" className="btn-dark-sm">
              Record Transfer Out
            </button>
          </form>

          {transferError ? (
            <p className="form-error" role="alert">
              {transferError}
            </p>
          ) : null}

          {monthData.transfers.length === 0 ? (
            <p className="empty-state">No external bank transfers recorded for this month.</p>
          ) : (
            <ul className="item-list">
              {monthData.transfers.map((transfer) => (
                <li key={transfer.id} className="list-row">
                  <div className="list-main-col">
                    <span className="row-title">{transfer.target}</span>
                    <span className="row-meta">{formatDisplayDate(transfer.date)}</span>
                  </div>
                  <div className="row-actions">
                    <strong className="row-amount">-{formatINR(transfer.amount)}</strong>
                    <button
                      type="button"
                      className="btn-delete"
                      aria-label={`Delete transfer to ${transfer.target}`}
                      onClick={() => handleDeleteTransfer(transfer.id)}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Category Breakdown Bars */}
        <section className="card" aria-labelledby="breakdown-title">
          <div className="card-header-row">
            <div>
              <span className="section-kicker">SPEND ANALYTICS</span>
              <h2 id="breakdown-title" className="card-title">
                Category Breakdown ({formatMonthLabel(selectedMonth)})
              </h2>
            </div>
            <strong className="section-total">{formatINR(summary.dailyExpensesTotal)}</strong>
          </div>

          {summary.categoryBreakdown.length === 0 ? (
            <p className="empty-state">Log daily expenses to see category distribution.</p>
          ) : (
            <div className="breakdown-list">
              {summary.categoryBreakdown.map((entry) => (
                <div key={entry.category} className="breakdown-row">
                  <div className="breakdown-labels">
                    <span className="breakdown-cat">{entry.category}</span>
                    <span className="breakdown-amt">
                      {formatINR(entry.amount)} ({entry.percent}%)
                    </span>
                  </div>
                  <div className="breakdown-track">
                    <div
                      className="breakdown-bar"
                      style={{ width: `${Math.max(4, entry.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Daily Expenses History */}
        <section className="card" aria-labelledby="expenses-title">
          <div className="card-header-row">
            <div>
              <span className="section-kicker">SPEND ACCOUNT LEDGER</span>
              <h2 id="expenses-title" className="card-title">
                Daily Expenses ({monthData.expenses.length})
              </h2>
            </div>
            <button
              type="button"
              className="btn-dark-sm"
              onClick={() => openQuickExpenseModal()}
            >
              + Add
            </button>
          </div>

          {monthData.expenses.length === 0 ? (
            <p className="empty-state">
              No daily expenses logged for {formatMonthLabel(selectedMonth)}. Tap &ldquo;+ Add Expense&rdquo; to log one.
            </p>
          ) : (
            <ul className="item-list">
              {monthData.expenses.map((expense) => (
                <li key={expense.id} className="list-row">
                  <div className="list-main-col">
                    <div className="expense-title-line">
                      <span className="row-title">{expense.spentFor}</span>
                      <span className="category-badge">{expense.category}</span>
                    </div>
                    <span className="row-meta">{formatDisplayDate(expense.date)}</span>
                  </div>
                  <div className="row-actions">
                    <strong className="row-amount">-{formatINR(expense.amount)}</strong>
                    <button
                      type="button"
                      className="btn-delete"
                      aria-label={`Delete ${expense.spentFor}`}
                      onClick={() => handleDeleteExpense(expense.id)}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {/* Quick-Add Expense Modal */}
      {isExpenseModalOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-add-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsExpenseModalOpen(false);
            }
          }}
        >
          <div className="modal-sheet">
            <div className="modal-header">
              <h2 id="quick-add-modal-title" className="card-title">
                Quick-Add Expense
              </h2>
              <button
                type="button"
                className="btn-ghost-sm"
                aria-label="Close modal"
                onClick={() => setIsExpenseModalOpen(false)}
              >
                ✕
              </button>
            </div>

            <form className="expense-modal-form" onSubmit={handleAddExpense} noValidate>
              <div className="modal-row-two">
                <div className="field">
                  <label htmlFor="modal-expense-amount">Amount (₹)</label>
                  <input
                    ref={modalAmountInputRef}
                    id="modal-expense-amount"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    placeholder="180"
                    value={expenseAmount}
                    onChange={(e) => {
                      setExpenseAmount(e.target.value);
                      if (expenseError) setExpenseError('');
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="modal-expense-date">Date</label>
                  <input
                    id="modal-expense-date"
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="modal-expense-reason">Spent For What</label>
                <input
                  id="modal-expense-reason"
                  type="text"
                  maxLength={60}
                  placeholder="Lunch, Metro pass, Groceries..."
                  value={expenseReason}
                  onChange={(e) => {
                    setExpenseReason(e.target.value);
                    if (expenseError) setExpenseError('');
                  }}
                />
              </div>

              <div className="field">
                <span className="field-label">Category</span>
                <div className="category-grid" role="radiogroup" aria-label="Expense category">
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      role="radio"
                      aria-checked={expenseCategory === cat}
                      className={`category-chip ${expenseCategory === cat ? 'is-selected' : ''}`}
                      onClick={() => setExpenseCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {expenseError ? (
                <p className="form-error" role="alert">
                  {expenseError}
                </p>
              ) : null}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setIsExpenseModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
