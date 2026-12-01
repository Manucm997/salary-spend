import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { updateNativeWidget } from './services/widgetBridge';

const CATEGORIES = ['Food', 'Rent', 'Travel', 'Bills', 'Shopping', 'Other'] as const;
type Category = (typeof CATEGORIES)[number];

interface Expense {
  id: string;
  amount: number;
  spentFor: string;
  category: Category;
  createdAt: string;
}

const SALARY_STORAGE_KEY = 'salaryspend_monthly_salary';
const EXPENSES_STORAGE_KEY = 'salaryspend_expenses';
const DEFAULT_SALARY = 50000;

function formatINR(value: number): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}₹${Math.abs(value).toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  })}`;
}

function formatTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function loadSalary(): number {
  try {
    const raw = localStorage.getItem(SALARY_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_SALARY;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_SALARY;
  } catch {
    return DEFAULT_SALARY;
  }
}

function loadExpenses(): Expense[] {
  try {
    const raw = localStorage.getItem(EXPENSES_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is Expense =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Expense).id === 'string' &&
        typeof (item as Expense).amount === 'number' &&
        Number.isFinite((item as Expense).amount) &&
        typeof (item as Expense).spentFor === 'string' &&
        CATEGORIES.includes((item as Expense).category) &&
        typeof (item as Expense).createdAt === 'string',
    );
  } catch {
    return [];
  }
}

function syncWidget(salaryValue: number, expenseList: Expense[]): void {
  const totalSpent = expenseList.reduce((sum, item) => sum + item.amount, 0);
  const remaining = salaryValue - totalSpent;
  const latest = expenseList[0];

  void updateNativeWidget({
    remainingSalary: formatINR(remaining),
    lastAmount: latest ? formatINR(latest.amount) : '₹0',
    spentFor: latest ? latest.spentFor : 'No expenses yet',
    updatedAt: formatTime(new Date().toISOString()),
  });
}

export function App() {
  const [salary, setSalary] = useState<number>(loadSalary);
  const [expenses, setExpenses] = useState<Expense[]>(loadExpenses);

  const [isEditingSalary, setIsEditingSalary] = useState(false);
  const [salaryDraft, setSalaryDraft] = useState(() => String(loadSalary()));

  const [amountInput, setAmountInput] = useState('');
  const [spentForInput, setSpentForInput] = useState('');
  const [category, setCategory] = useState<Category>('Food');
  const [formError, setFormError] = useState('');

  const totalSpent = useMemo(
    () => expenses.reduce((sum, expense) => sum + expense.amount, 0),
    [expenses],
  );
  const remainingSalary = salary - totalSpent;
  const spentPercent = salary > 0 ? Math.min(100, Math.round((totalSpent / salary) * 100)) : 0;

  useEffect(() => {
    try {
      localStorage.setItem(SALARY_STORAGE_KEY, String(salary));
    } catch {
      // Ignore storage quota errors
    }
  }, [salary]);

  useEffect(() => {
    try {
      localStorage.setItem(EXPENSES_STORAGE_KEY, JSON.stringify(expenses));
    } catch {
      // Ignore storage quota errors
    }
  }, [expenses]);

  useEffect(() => {
    syncWidget(salary, expenses);
  }, [salary, expenses]);

  const handleSalarySave = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number(salaryDraft.replace(/,/g, '').trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    setSalary(parsed);
    setIsEditingSalary(false);
    syncWidget(parsed, expenses);
  };

  const handleAddExpense = (event: FormEvent) => {
    event.preventDefault();
    const parsedAmount = Number(amountInput.trim());
    const trimmedReason = spentForInput.trim();

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (!trimmedReason) {
      setFormError('Enter what you spent on.');
      return;
    }

    const newExpense: Expense = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      amount: Math.round(parsedAmount * 100) / 100,
      spentFor: trimmedReason,
      category,
      createdAt: new Date().toISOString(),
    };

    const nextExpenses = [newExpense, ...expenses];
    setExpenses(nextExpenses);
    setAmountInput('');
    setSpentForInput('');
    setFormError('');
    syncWidget(salary, nextExpenses);
  };

  const handleDeleteExpense = (id: string) => {
    const nextExpenses = expenses.filter((item) => item.id !== id);
    setExpenses(nextExpenses);
    syncWidget(salary, nextExpenses);
  };

  const balanceTone =
    remainingSalary < 0 ? 'balance-danger' : salary > 0 && remainingSalary < salary * 0.2 ? 'balance-warn' : 'balance-ok';

  return (
    <div className="app-shell">
      <header className="salary-card" aria-label="Salary Summary">
        <div className="salary-card-top">
          <div>
            <span className="eyebrow">MONTHLY SALARY LEFT</span>
            <h1 className={`remaining-value ${balanceTone}`}>{formatINR(remainingSalary)}</h1>
          </div>
          <span className="brand-pill">SalarySpend</span>
        </div>

        <div className="progress-track" role="progressbar" aria-valuenow={spentPercent} aria-valuemin={0} aria-valuemax={100}>
          <div className="progress-fill" style={{ width: `${spentPercent}%` }} />
        </div>

        <div className="salary-metrics">
          <div className="metric-block">
            <span className="metric-label">Monthly Salary</span>
            {isEditingSalary ? (
              <form className="salary-edit-form" onSubmit={handleSalarySave}>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={salaryDraft}
                  onChange={(e) => setSalaryDraft(e.target.value)}
                  className="salary-edit-input"
                  aria-label="Monthly salary amount"
                  autoFocus
                />
                <button type="submit" className="btn-save-inline">
                  Save
                </button>
              </form>
            ) : (
              <div className="metric-row">
                <strong className="metric-value">{formatINR(salary)}</strong>
                <button
                  type="button"
                  className="btn-edit-inline"
                  onClick={() => {
                    setSalaryDraft(String(salary));
                    setIsEditingSalary(true);
                  }}
                >
                  Edit
                </button>
              </div>
            )}
          </div>

          <div className="metric-block metric-right">
            <span className="metric-label">Total Spent ({spentPercent}%)</span>
            <strong className="metric-value spent-value">{formatINR(totalSpent)}</strong>
          </div>
        </div>
      </header>

      <main className="main-content">
        <section className="card" aria-labelledby="add-expense-title">
          <h2 id="add-expense-title" className="card-title">
            Add Expense
          </h2>
          <form className="expense-form" onSubmit={handleAddExpense} noValidate>
            <div className="form-row">
              <div className="field field-amount">
                <label htmlFor="expense-amount">Amount (₹)</label>
                <input
                  id="expense-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="any"
                  placeholder="450"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    if (formError) setFormError('');
                  }}
                />
              </div>

              <div className="field field-reason">
                <label htmlFor="expense-reason">Spent For What</label>
                <input
                  id="expense-reason"
                  type="text"
                  maxLength={60}
                  placeholder="Groceries, Rent, Coffee..."
                  value={spentForInput}
                  onChange={(e) => {
                    setSpentForInput(e.target.value);
                    if (formError) setFormError('');
                  }}
                />
              </div>
            </div>

            <div className="field">
              <span className="field-label">Category</span>
              <div className="category-grid" role="radiogroup" aria-label="Expense category">
                {CATEGORIES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={category === item}
                    className={`category-chip ${category === item ? 'is-selected' : ''}`}
                    onClick={() => setCategory(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            {formError ? (
              <p className="form-error" role="alert">
                {formError}
              </p>
            ) : null}

            <button type="submit" className="btn-primary">
              + Log Expense
            </button>
          </form>
        </section>

        <section className="card" aria-labelledby="expenses-title">
          <div className="list-header">
            <h2 id="expenses-title" className="card-title">
              Recent Spends
            </h2>
            <span className="count-badge">{expenses.length}</span>
          </div>

          {expenses.length === 0 ? (
            <p className="empty-state">No expenses recorded yet. Log your first spend above.</p>
          ) : (
            <ul className="expense-list">
              {expenses.map((expense) => (
                <li key={expense.id} className="expense-item">
                  <div className="expense-info">
                    <div className="expense-title-row">
                      <span className="expense-reason">{expense.spentFor}</span>
                      <span className={`category-badge cat-${expense.category.toLowerCase()}`}>
                        {expense.category}
                      </span>
                    </div>
                    <time className="expense-time" dateTime={expense.createdAt}>
                      {formatDateTime(expense.createdAt)}
                    </time>
                  </div>

                  <div className="expense-actions">
                    <span className="expense-amount">-{formatINR(expense.amount)}</span>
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
    </div>
  );
}

export default App;
