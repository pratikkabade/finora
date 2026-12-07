import React, { useMemo, useState } from 'react';
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Pencil,
    X,
} from 'lucide-react';
import type { Account, Category, FinanceData, Transaction } from '../types/finance.types';
import {
    FreeBlueBtn,
    FreeWhiteBtn,
    SegmentedToggleItemSelected,
    SegmentedToggleItemUnselected,
    SegmentedToggleShell,
    SegmentedToggleThumb,
    SegmentedToggleTrack,
    transactionCard,
} from '../constants/TailwindClasses';
import { FILTER_CHIP_BASE_CLASS, getFilterChipStyle } from './TransactionCard';
import { intToHex } from '../utils/colorUtils';
import { formatNumberWithCommas } from '../utils/numberFormatterUtils';
import { getCurrentOrPastTransactions } from '../utils/dateUtils';
import { sortCategoriesByOrder } from '../utils/categoryUtils';
import { getCategoryBudgets, getWeeklyCategoryBudgets } from '../services/storageService';

type BudgetPeriodMode = 'month' | 'week';

interface CategoryBudgetsSectionProps {
    financeData: FinanceData;
    visibleAccountIds: Set<string>;
    onUpdateCategoryBudgets: (budgets: Record<string, number>, mode?: BudgetPeriodMode) => void;
    onEditTransaction: (transaction: Transaction) => void;
    deletingTransactionIds?: string[];
}

interface CategoryBudgetRow {
    category: Category;
    budget: number;
    spent: number;
    exceededBy: number;
    remaining: number;
    isExceeding: boolean;
    usagePercent: number;
    transactions: Transaction[];
    accounts: Account[];
}

interface PeriodOption {
    key: string;
    label: string;
    start: number;
    end: number;
}

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
};

const getStartOfDay = (date: Date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
};

const getEndOfDay = (date: Date) => {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    return d;
};

const getWeekStartMonday = (date: Date) => {
    const d = getStartOfDay(date);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
};

const formatWeekRangeLabel = (startDate: Date, endDate: Date) => {
    const sameYear = startDate.getFullYear() === endDate.getFullYear();
    const sameMonth = sameYear && startDate.getMonth() === endDate.getMonth();

    if (sameMonth) {
        const month = startDate.toLocaleDateString('en-US', { month: 'short' });
        return `${month} ${startDate.getDate()} - ${endDate.getDate()}, ${endDate.getFullYear()}`;
    }

    if (sameYear) {
        const startLabel = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const endLabel = endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        return `${startLabel} - ${endLabel}, ${endDate.getFullYear()}`;
    }

    const startLabel = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const endLabel = endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return `${startLabel} - ${endLabel}`;
};

export const CategoryBudgetsSection: React.FC<CategoryBudgetsSectionProps> = ({
    financeData,
    visibleAccountIds,
    onUpdateCategoryBudgets,
    onEditTransaction,
    deletingTransactionIds = [],
}) => {
    const [periodMode, setPeriodMode] = useState<BudgetPeriodMode>('month');
    const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => {
        const now = new Date();
        return `${now.getFullYear()}-${now.getMonth()}`;
    });
    const [selectedWeekKey, setSelectedWeekKey] = useState<string>(() => {
        const weekStart = getWeekStartMonday(new Date());
        return `${weekStart.getFullYear()}-${String(weekStart.getMonth() + 1).padStart(2, '0')}-${String(weekStart.getDate()).padStart(2, '0')}`;
    });
    const [isAccordionOpen, setIsAccordionOpen] = useState(false);
    const [showAllCategories, setShowAllCategories] = useState(false);
    const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
    const [editingBudgetCategoryId, setEditingBudgetCategoryId] = useState<string | null>(null);
    const [budgetDraft, setBudgetDraft] = useState('');

    const currentDate = useMemo(() => new Date(), []);

    const validExpenseTransactions = useMemo(() => {
        return getCurrentOrPastTransactions(financeData.transactions).filter(
            (transaction) => transaction.type === 'EXPENSE' && visibleAccountIds.has(transaction.accountId),
        );
    }, [financeData.transactions, visibleAccountIds]);

    const monthOptions = useMemo<PeriodOption[]>(() => {
        const now = new Date();
        const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const monthKeys = new Set<string>([`${now.getFullYear()}-${now.getMonth()}`]);

        validExpenseTransactions.forEach((transaction) => {
            const timestamp = transaction.dateTime || transaction.dueDate || 0;
            if (!timestamp) return;
            const date = new Date(timestamp);
            monthKeys.add(`${date.getFullYear()}-${date.getMonth()}`);
        });

        return Array.from(monthKeys)
            .map((key) => {
                const [year, month] = key.split('-').map(Number);
                const startDate = new Date(year, month, 1, 0, 0, 0, 0);
                const endDate = new Date(year, month + 1, 0, 23, 59, 59, 999);
                return {
                    key,
                    label: startDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
                    start: startDate.getTime(),
                    end: endDate.getTime(),
                    sortValue: startDate.getTime(),
                };
            })
            .filter((option) => option.sortValue <= currentMonthStart.getTime())
            .sort((a, b) => b.sortValue - a.sortValue)
            .map(({ key, label, start, end }) => ({ key, label, start, end }));
    }, [validExpenseTransactions]);

    const weekOptions = useMemo<PeriodOption[]>(() => {
        const currentWeekStart = getWeekStartMonday(new Date());
        const weekMap = new Map<string, Date>();

        const registerWeek = (weekStart: Date) => {
            const key = `${weekStart.getFullYear()}-${String(weekStart.getMonth() + 1).padStart(2, '0')}-${String(weekStart.getDate()).padStart(2, '0')}`;
            if (!weekMap.has(key)) {
                weekMap.set(key, weekStart);
            }
        };

        registerWeek(currentWeekStart);

        let earliestTimestamp = currentWeekStart.getTime();
        validExpenseTransactions.forEach((transaction) => {
            const timestamp = transaction.dateTime || transaction.dueDate || 0;
            if (!timestamp) return;
            if (timestamp < earliestTimestamp) {
                earliestTimestamp = timestamp;
            }
            registerWeek(getWeekStartMonday(new Date(timestamp)));
        });

        // Also fill recent consecutive weeks up to 12 weeks back so prev/next navigation is always smooth.
        for (let i = 1; i <= 12; i += 1) {
            const pastWeekStart = new Date(currentWeekStart.getTime() - i * 7 * DAY_IN_MS);
            if (pastWeekStart.getTime() >= getWeekStartMonday(new Date(earliestTimestamp)).getTime() - 7 * DAY_IN_MS) {
                registerWeek(pastWeekStart);
            }
        }

        return Array.from(weekMap.entries())
            .map(([key, weekStart]) => {
                const weekEnd = getEndOfDay(new Date(weekStart.getTime() + 6 * DAY_IN_MS));
                return {
                    key,
                    label: formatWeekRangeLabel(weekStart, weekEnd),
                    start: weekStart.getTime(),
                    end: weekEnd.getTime(),
                };
            })
            .filter((option) => option.start <= currentWeekStart.getTime())
            .sort((a, b) => b.start - a.start);
    }, [validExpenseTransactions]);

    const activePeriodOptions = periodMode === 'month' ? monthOptions : weekOptions;
    const activePeriodKey = periodMode === 'month' ? selectedMonthKey : selectedWeekKey;
    const activePeriodIndex = Math.max(
        0,
        activePeriodOptions.findIndex((option) => option.key === activePeriodKey),
    );
    const activePeriod = activePeriodOptions[activePeriodIndex] ?? activePeriodOptions[0];

    const hasPrevPeriod = activePeriodIndex < activePeriodOptions.length - 1;
    const hasNextPeriod = activePeriodIndex > 0;

    const handleSelectPeriodKey = (nextKey: string) => {
        if (periodMode === 'month') {
            setSelectedMonthKey(nextKey);
        } else {
            setSelectedWeekKey(nextKey);
        }
        setExpandedCategoryId(null);
        setEditingBudgetCategoryId(null);
    };

    const handleStepPeriod = (direction: 'prev' | 'next') => {
        const nextIndex = direction === 'prev' ? activePeriodIndex + 1 : activePeriodIndex - 1;
        const target = activePeriodOptions[nextIndex];
        if (target) {
            handleSelectPeriodKey(target.key);
        }
    };

    const { budgets: monthlyBudgets } = useMemo(() => {
        return getCategoryBudgets(financeData, currentDate);
    }, [financeData, currentDate]);

    const weeklyBudgets = useMemo(() => {
        return getWeeklyCategoryBudgets(financeData, monthlyBudgets);
    }, [financeData, monthlyBudgets]);

    const activeBudgets = periodMode === 'month' ? monthlyBudgets : weeklyBudgets;

    const periodExpensesByCategory = useMemo(() => {
        const map = new Map<string, Transaction[]>();
        if (!activePeriod) return map;

        validExpenseTransactions.forEach((transaction) => {
            const timestamp = transaction.dateTime || transaction.dueDate || 0;
            if (!timestamp || timestamp < activePeriod.start || timestamp > activePeriod.end) {
                return;
            }

            const categoryId = transaction.categoryId || '__uncategorized__';
            const list = map.get(categoryId) ?? [];
            list.push(transaction);
            map.set(categoryId, list);
        });

        map.forEach((list, categoryId) => {
            map.set(
                categoryId,
                [...list].sort((a, b) => (b.dateTime || b.dueDate || 0) - (a.dateTime || a.dueDate || 0)),
            );
        });

        return map;
    }, [validExpenseTransactions, activePeriod]);

    const accountsById = useMemo(
        () => new Map(financeData.accounts.map((account) => [account.id, account])),
        [financeData.accounts],
    );

    const orderedCategories = useMemo(
        () => sortCategoriesByOrder(financeData.categories),
        [financeData.categories],
    );

    const allAccountsByCategory = useMemo(() => {
        const map = new Map<string, Account[]>();
        const seenByCategory = new Map<string, Set<string>>();

        const sortedAllTransactions = [...financeData.transactions].sort(
            (a, b) => (b.dateTime || b.dueDate || 0) - (a.dateTime || a.dueDate || 0),
        );

        const addAccountForCategory = (categoryId: string | undefined, accountId: string) => {
            if (!categoryId) return;
            if (visibleAccountIds.size > 0 && !visibleAccountIds.has(accountId)) return;

            const account = accountsById.get(accountId);
            if (!account) return;

            let seen = seenByCategory.get(categoryId);
            if (!seen) {
                seen = new Set<string>();
                seenByCategory.set(categoryId, seen);
            }
            if (seen.has(account.id)) return;
            seen.add(account.id);

            const list = map.get(categoryId) ?? [];
            list.push(account);
            map.set(categoryId, list);
        };

        sortedAllTransactions.forEach((transaction) => {
            addAccountForCategory(transaction.categoryId, transaction.accountId);
        });

        (financeData.plannedPaymentRules ?? []).forEach((rule) => {
            addAccountForCategory(rule.categoryId, rule.accountId);
        });

        return map;
    }, [financeData.transactions, financeData.plannedPaymentRules, visibleAccountIds, accountsById]);

    const sortedRows = useMemo<CategoryBudgetRow[]>(() => {
        return orderedCategories
            .map((category) => {
                const transactions = periodExpensesByCategory.get(category.id) ?? [];
                const spent = Math.round(transactions.reduce((sum, tx) => sum + tx.amount, 0) * 100) / 100;
                const budget = Math.round((activeBudgets[category.id] ?? 0) * 100) / 100;
                const isExceeding = budget > 0 && spent > budget;
                const exceededBy = isExceeding ? Math.round((spent - budget) * 100) / 100 : 0;
                const remaining = budget > 0 && !isExceeding ? Math.round((budget - spent) * 100) / 100 : 0;
                const usagePercent = budget > 0 ? Math.round((spent / budget) * 100) : 0;
                const seenAccountIds = new Set<string>();
                const periodAccounts: Account[] = [];

                transactions.forEach((transaction) => {
                    if (seenAccountIds.has(transaction.accountId)) {
                        return;
                    }
                    seenAccountIds.add(transaction.accountId);
                    const account = accountsById.get(transaction.accountId);
                    if (account) {
                        periodAccounts.push(account);
                    }
                });

                const accounts = periodAccounts.length > 0
                    ? periodAccounts
                    : (allAccountsByCategory.get(category.id) ?? []);

                return {
                    category,
                    budget,
                    spent,
                    exceededBy,
                    remaining,
                    isExceeding,
                    usagePercent,
                    transactions,
                    accounts,
                };
            })
            .sort((rowA, rowB) => {
                if (rowA.isExceeding !== rowB.isExceeding) {
                    return rowA.isExceeding ? -1 : 1;
                }
                if (rowA.isExceeding && rowB.isExceeding && rowB.exceededBy !== rowA.exceededBy) {
                    return rowB.exceededBy - rowA.exceededBy;
                }
                const hasBudgetA = rowA.budget > 0;
                const hasBudgetB = rowB.budget > 0;
                if (hasBudgetA !== hasBudgetB) {
                    return hasBudgetA ? -1 : 1;
                }
                if (hasBudgetA && hasBudgetB && rowB.usagePercent !== rowA.usagePercent) {
                    return rowB.usagePercent - rowA.usagePercent;
                }
                if (rowB.spent !== rowA.spent) {
                    return rowB.spent - rowA.spent;
                }
                return (Number(rowA.category.orderNum) || 0) - (Number(rowB.category.orderNum) || 0);
            });
    }, [orderedCategories, periodExpensesByCategory, activeBudgets, accountsById, allAccountsByCategory]);

    const exceedingRows = useMemo(() => sortedRows.filter((row) => row.isExceeding), [sortedRows]);
    const totalExceededAmount = useMemo(
        () => Math.round(exceedingRows.reduce((sum, row) => sum + row.exceededBy, 0) * 100) / 100,
        [exceedingRows],
    );

    const visibleRows = useMemo(
        () => (showAllCategories ? sortedRows : exceedingRows),
        [showAllCategories, sortedRows, exceedingRows],
    );
    const hasHiddenNonExceeding = sortedRows.length > exceedingRows.length;

    const expandedRow = useMemo(
        () => sortedRows.find((row) => row.category.id === expandedCategoryId) ?? null,
        [sortedRows, expandedCategoryId],
    );

    if (sortedRows.length === 0) {
        return null;
    }

    const startEditingBudget = (row: CategoryBudgetRow) => {
        setEditingBudgetCategoryId(row.category.id);
        setBudgetDraft(row.budget > 0 ? String(row.budget) : '');
    };

    const saveBudgetLimit = (categoryId: string) => {
        const parsed = Number.parseFloat(budgetDraft);
        const safeLimit = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;

        onUpdateCategoryBudgets(
            {
                ...activeBudgets,
                [categoryId]: safeLimit,
            },
            periodMode,
        );
        setEditingBudgetCategoryId(null);
        setBudgetDraft('');
    };

    const toggleExpandCategory = (row: CategoryBudgetRow) => {
        setExpandedCategoryId((currentId) => {
            const nextId = currentId === row.category.id ? null : row.category.id;
            if (nextId !== row.category.id) {
                setEditingBudgetCategoryId(null);
            }
            return nextId;
        });
    };

    const hasExceededBudgets = exceedingRows.length > 0;
    const accordionShellClassName = hasExceededBudgets
        ? 'flex flex-col gap-3 rounded-[1.75rem] border-2 border-red-300/85 bg-red-50/78 p-4 shadow-[0_22px_60px_-34px_rgba(225,29,72,0.28)] backdrop-blur-2xl dark:border-red-700/85 dark:bg-red-950/30 sm:p-5'
        : 'app-border-surface flex flex-col gap-3 rounded-[1.75rem] bg-white/78 p-4 shadow-[0_22px_60px_-34px_rgba(15,23,42,0.24)] ring-1 ring-slate-200/80 backdrop-blur-2xl dark:bg-slate-900/58 dark:ring-slate-800/70 sm:p-5';

    return (
        <section className="app-section mb-6" aria-label="Category budgets">
            <div className={accordionShellClassName}>
                <div className="flex flex-wrap items-center justify-between gap-2.5 lg:flex-nowrap">
                    <button
                        type="button"
                        onClick={() => setIsAccordionOpen((open) => !open)}
                        aria-expanded={isAccordionOpen}
                        aria-controls="category-budgets-panel"
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    >
                        <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border text-base font-bold ${hasExceededBudgets
                                    ? 'border-red-200/80 bg-red-100/90 text-red-600 dark:border-red-800/70 dark:bg-red-950/55 dark:text-red-300'
                                    : 'border-emerald-200/80 bg-emerald-50 text-emerald-600 dark:border-emerald-800/70 dark:bg-emerald-950/45 dark:text-emerald-300'
                                }`}
                        >
                            {exceedingRows.length}
                        </span>
                        <div className="min-w-0">
                            <h2 className="truncate text-lg font-bold text-gray-900 dark:text-gray-50 sm:text-xl">
                                Category Budgets
                            </h2>
                            <p className="mt-0.5 truncate text-xs text-gray-600 dark:text-gray-400 sm:text-sm">
                                {hasExceededBudgets ? (
                                    <span className="font-semibold text-red-600 dark:text-red-400">
                                        +₹{formatNumberWithCommas(totalExceededAmount)} exceeding
                                    </span>
                                ) : (
                                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                        ₹0 exceeding
                                    </span>
                                )}
                            </p>
                        </div>
                    </button>

                    <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto sm:flex-nowrap">
                        <div className={`${SegmentedToggleShell} w-32 shrink-0 sm:w-36`}>
                            <div className={SegmentedToggleTrack}>
                                <div
                                    className={`${SegmentedToggleThumb} ${periodMode === 'week' ? 'translate-x-full' : 'translate-x-0'}`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setPeriodMode('month')}
                                    className={`${periodMode === 'month' ? SegmentedToggleItemSelected : SegmentedToggleItemUnselected} px-2.5! py-1.5! text-xs! sm:text-sm!`}
                                    aria-pressed={periodMode === 'month'}
                                >
                                    Month
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPeriodMode('week')}
                                    className={`${periodMode === 'week' ? SegmentedToggleItemSelected : SegmentedToggleItemUnselected} px-2.5! py-1.5! text-xs! sm:text-sm!`}
                                    aria-pressed={periodMode === 'week'}
                                >
                                    Week
                                </button>
                            </div>
                        </div>

                        <div className="app-border-soft flex min-w-0 flex-1 items-center justify-between gap-1 rounded-2xl bg-white/80 p-1 shadow-[0_14px_34px_-24px_rgba(15,23,42,0.34)] backdrop-blur-xl dark:bg-slate-900/60 sm:flex-initial">
                            <button
                                type="button"
                                onClick={() => handleStepPeriod('prev')}
                                disabled={!hasPrevPeriod}
                                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50"
                                aria-label={`Previous ${periodMode}`}
                            >
                                <ChevronLeft size={16} />
                            </button>

                            <div className="relative min-w-0 flex-1 sm:min-w-[8.5rem]">
                                <div className="flex items-center justify-center gap-1 px-1.5 py-0.5 text-center text-xs font-semibold text-slate-900 dark:text-slate-50 sm:text-sm">
                                    <span className="truncate">{activePeriod?.label ?? 'Select period'}</span>
                                    <ChevronDown size={14} className="shrink-0 text-slate-500 dark:text-slate-400" />
                                </div>
                                <select
                                    value={activePeriod?.key ?? ''}
                                    onChange={(event) => handleSelectPeriodKey(event.target.value)}
                                    aria-label={`Select ${periodMode} for category budgets`}
                                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                >
                                    {activePeriodOptions.map((option) => (
                                        <option key={option.key} value={option.key}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <button
                                type="button"
                                onClick={() => handleStepPeriod('next')}
                                disabled={!hasNextPeriod}
                                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50"
                                aria-label={`Next ${periodMode}`}
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsAccordionOpen((open) => !open)}
                            aria-expanded={isAccordionOpen}
                            aria-controls="category-budgets-panel"
                            aria-label={isAccordionOpen ? 'Collapse category budgets' : 'Expand category budgets'}
                            className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border bg-white/75 text-slate-700 transition-colors dark:bg-slate-900/60 dark:text-slate-200 ${hasExceededBudgets
                                    ? 'border-red-200/80 dark:border-red-800/70'
                                    : 'border-slate-200/80 dark:border-slate-700/70'
                                }`}
                        >
                            <ChevronDown
                                size={18}
                                className={`transition-transform duration-300 ${isAccordionOpen ? 'rotate-180' : ''}`}
                            />
                        </button>
                    </div>
                </div>
            </div>

            {isAccordionOpen ? (
                <div id="category-budgets-panel" className="mt-4 fade-in2">
                    {visibleRows.length === 0 ? (
                        <div className={transactionCard}>
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <h3 className="text-base font-semibold text-gray-900 dark:text-gray-50 sm:text-lg">
                                        No categories exceeding budget
                                    </h3>
                                    <p className="text-xs text-gray-600 dark:text-gray-400 sm:text-sm">
                                        Only exceeding highlights are shown by default. View all {sortedRows.length} category budgets to inspect or edit limits.
                                    </p>
                                </div>
                                {hasHiddenNonExceeding && (
                                    <button
                                        type="button"
                                        onClick={() => setShowAllCategories(true)}
                                        className={`${FreeWhiteBtn} shrink-0 whitespace-nowrap`}
                                    >
                                        Show All Categories ({sortedRows.length})
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="app-stagger-grid grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                            {visibleRows.map((row) => {
                                const isExpanded = expandedCategoryId === row.category.id;
                                const categoryHex = intToHex(row.category.color);
                                const progressPercent = row.budget > 0 ? Math.min(100, Math.round((row.spent / row.budget) * 100)) : 0;
                                const budgetLimitPositionPercent =
                                    row.isExceeding && row.spent > 0
                                        ? Math.max(4, Math.min(96, (row.budget / row.spent) * 100))
                                        : 100;

                                return (
                                    <div
                                        key={row.category.id}
                                        className={`${transactionCard} ${isExpanded ? 'ring-2 ring-blue-500/60 dark:ring-blue-400/60' : ''}`}
                                    >
                                        <div
                                            onClick={() => toggleExpandCategory(row)}
                                            role="button"
                                            tabIndex={0}
                                            onKeyDown={(event) => {
                                                if (event.key === 'Enter' || event.key === ' ') {
                                                    event.preventDefault();
                                                    toggleExpandCategory(row);
                                                }
                                            }}
                                            aria-expanded={isExpanded}
                                            className="group mb-4 flex cursor-pointer flex-row items-start justify-between gap-3"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <h3 className="truncate text-base font-semibold text-gray-900 transition-colors duration-300 group-hover:text-slate-950 dark:text-gray-50 dark:group-hover:text-white sm:text-lg">
                                                    {row.category.name}
                                                </h3>
                                                <p className="text-xs text-gray-600 dark:text-gray-400 sm:text-sm">
                                                    {row.budget > 0
                                                        ? `₹${formatNumberWithCommas(row.spent)} / ₹${formatNumberWithCommas(row.budget)}`
                                                        : `₹${formatNumberWithCommas(row.spent)} spent · No limit`}
                                                </p>
                                            </div>

                                            <div className="shrink-0 text-right">
                                                <div
                                                    className={`mt-0.5 text-lg font-bold transition-transform duration-300 xs:text-xl ${row.isExceeding
                                                            ? 'text-red-600'
                                                            : row.budget > 0
                                                                ? 'text-green-600'
                                                                : 'text-slate-600 dark:text-slate-300'
                                                        }`}
                                                >
                                                    {row.isExceeding
                                                        ? `+₹${formatNumberWithCommas(row.exceededBy)}`
                                                        : row.budget > 0
                                                            ? `₹${formatNumberWithCommas(row.remaining)}`
                                                            : `₹${formatNumberWithCommas(row.spent)}`}
                                                </div>
                                                <p
                                                    className={`text-[11px] font-medium ${row.isExceeding
                                                            ? 'text-red-600/90 dark:text-red-400'
                                                            : 'text-gray-500 dark:text-gray-400'
                                                        }`}
                                                >
                                                    {row.isExceeding
                                                        ? `over ${row.usagePercent}%`
                                                        : row.budget > 0
                                                            ? `${row.usagePercent}% used`
                                                            : 'spent'}
                                                </p>
                                            </div>
                                        </div>

                                        {row.budget > 0 && (
                                            row.isExceeding ? (
                                                <div
                                                    className="relative mb-3 flex h-3 w-full items-center"
                                                    title={`Budget limit: ₹${formatNumberWithCommas(row.budget)} · Exceeded by: ₹${formatNumberWithCommas(row.exceededBy)}`}
                                                >
                                                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                                                        <div
                                                            className="h-full bg-emerald-500 transition-all duration-500"
                                                            style={{ width: `${budgetLimitPositionPercent}%` }}
                                                        />
                                                        <div
                                                            className="h-full flex-1 bg-red-500 transition-all duration-500"
                                                        />
                                                    </div>
                                                    <span
                                                        className="pointer-events-none absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-800 ring-1 ring-white dark:bg-white dark:ring-slate-900"
                                                        style={{ left: `${budgetLimitPositionPercent}%` }}
                                                        aria-hidden="true"
                                                    />
                                                </div>
                                            ) : (
                                                <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                                                    <div
                                                        className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                                                        style={{ width: `${progressPercent}%` }}
                                                    />
                                                </div>
                                            )
                                        )}

                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs max-sm:text-sm">
                                            <div className="flex flex-wrap gap-2">
                                                {row.accounts.map((account) => (
                                                    <span
                                                        key={account.id}
                                                        className={FILTER_CHIP_BASE_CLASS}
                                                        style={getFilterChipStyle(intToHex(account.color), false)}
                                                    >
                                                        <span className="truncate">{account.name}</span>
                                                    </span>
                                                ))}

                                                <button
                                                    type="button"
                                                    onClick={() => toggleExpandCategory(row)}
                                                    className={`${FILTER_CHIP_BASE_CLASS} cursor-pointer hover:scale-[0.98]`}
                                                    style={getFilterChipStyle(categoryHex, isExpanded)}
                                                >
                                                    <span className="truncate">{row.category.name}</span>
                                                    {isExpanded && <X size={12} />}
                                                </button>
                                            </div>

                                            <span className="text-xs text-gray-500 dark:text-gray-400">
                                                {row.transactions.length} item{row.transactions.length !== 1 ? 's' : ''}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

            {expandedRow && (
                <div className="mt-4 space-y-3">
                    <div className="flex flex-col gap-2 xs:flex-row xs:items-center xs:justify-between">
                        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 sm:text-base">
                            {expandedRow.category.name} Subitems ({expandedRow.transactions.length})
                        </h3>

                        <button
                            type="button"
                            onClick={() => setExpandedCategoryId(null)}
                            className={`${FreeWhiteBtn} self-start px-3! py-1.5! text-xs!`}
                        >
                            <X size={14} />
                            Close
                        </button>
                    </div>

                    <div className="app-stagger-grid grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                        <div className={transactionCard}>
                            <div className="mb-4 flex flex-row items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <h3 className="truncate text-base font-semibold text-gray-900 dark:text-gray-50 sm:text-lg">
                                        {periodMode === 'month' ? 'Monthly Budget' : 'Weekly Budget'}
                                    </h3>
                                    <p className="text-xs text-gray-600 dark:text-gray-400 sm:text-sm">
                                        {expandedRow.isExceeding
                                            ? `Exceeding by ₹${formatNumberWithCommas(expandedRow.exceededBy)}`
                                            : expandedRow.budget > 0
                                                ? `₹${formatNumberWithCommas(expandedRow.remaining)} remaining`
                                                : 'Set a limit for alerts'}
                                    </p>
                                </div>
                                <div className="shrink-0 text-right">
                                    <div className={`mt-0.5 text-lg font-bold xs:text-xl ${expandedRow.isExceeding ? 'text-red-600' : 'text-green-600'}`}>
                                        ₹{formatNumberWithCommas(expandedRow.budget)}
                                    </div>
                                </div>
                            </div>

                            {editingBudgetCategoryId === expandedRow.category.id ? (
                                <form
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        saveBudgetLimit(expandedRow.category.id);
                                    }}
                                    className="flex items-center gap-2"
                                >
                                    <input
                                        type="number"
                                        min="0"
                                        step="1"
                                        value={budgetDraft}
                                        onChange={(event) => setBudgetDraft(event.target.value)}
                                        placeholder="Amount"
                                        className="glass-input min-w-0 flex-1 px-2.5 py-1.5 text-xs text-gray-900 dark:text-gray-50"
                                        autoFocus
                                    />
                                    <button
                                        type="submit"
                                        className={`${FreeBlueBtn} px-2.5! py-1.5! text-xs!`}
                                        aria-label="Save budget"
                                    >
                                        <Check size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setEditingBudgetCategoryId(null)}
                                        className={`${FreeWhiteBtn} px-2.5! py-1.5! text-xs!`}
                                        aria-label="Cancel editing budget"
                                    >
                                        <X size={14} />
                                    </button>
                                </form>
                            ) : (
                                <div className="flex flex-wrap gap-2 text-xs max-sm:text-sm">
                                    <button
                                        type="button"
                                        onClick={() => startEditingBudget(expandedRow)}
                                        className={`${FILTER_CHIP_BASE_CLASS} cursor-pointer hover:scale-[0.98]`}
                                        style={getFilterChipStyle(intToHex(expandedRow.category.color), false)}
                                    >
                                        <Pencil size={12} />
                                        <span>{expandedRow.budget > 0 ? 'Edit Limit' : 'Set Limit'}</span>
                                    </button>
                                </div>
                            )}
                        </div>

                        {expandedRow.transactions.map((transaction) => {
                            const account = financeData.accounts.find((item) => item.id === transaction.accountId);
                            const isDeleting = deletingTransactionIds.includes(transaction.id);

                            return (
                                <div
                                    key={transaction.id}
                                    className={`${transactionCard} ${
                                        isDeleting
                                            ? 'app-card-delete-exit ring-2 ring-red-400/80 bg-red-50/90 dark:bg-red-950/45 dark:ring-red-700/80'
                                            : ''
                                    }`}
                                >
                                    <div
                                        onClick={() => {
                                            if (!isDeleting) {
                                                onEditTransaction(transaction);
                                            }
                                        }}
                                        className="group mb-4 flex cursor-pointer flex-col gap-3 xs:flex-row xs:items-start xs:justify-between"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <h3 className="truncate text-base font-semibold text-gray-900 transition-colors duration-300 group-hover:text-slate-950 dark:text-gray-50 dark:group-hover:text-white sm:text-lg">
                                                {transaction.title || 'No title'}
                                            </h3>
                                            <p className="text-xs text-gray-600 dark:text-gray-400 sm:text-sm">
                                                {formatDate(transaction.dateTime || transaction.dueDate || 0)}
                                            </p>
                                        </div>

                                        <div className="text-left xs:text-right">
                                            <div className="mt-1 text-lg font-bold text-red-600 transition-transform duration-300 xs:text-xl">
                                                -₹{transaction.amount.toFixed(2)}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap gap-2 text-xs max-sm:text-sm">
                                        {account && (
                                            <span
                                                className={FILTER_CHIP_BASE_CLASS}
                                                style={getFilterChipStyle(intToHex(account.color), false)}
                                            >
                                                <span className="truncate">{account.name}</span>
                                            </span>
                                        )}
                                        <span
                                            className={FILTER_CHIP_BASE_CLASS}
                                            style={getFilterChipStyle(intToHex(expandedRow.category.color), false)}
                                        >
                                            <span className="truncate">{expandedRow.category.name}</span>
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

                    {hasHiddenNonExceeding && visibleRows.length > 0 && (
                        <div className="mt-4 flex flex-wrap justify-center gap-2">
                            {!showAllCategories ? (
                                <button
                                    type="button"
                                    onClick={() => setShowAllCategories(true)}
                                    className={FreeWhiteBtn}
                                >
                                    Show All Categories ({sortedRows.length})
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setShowAllCategories(false)}
                                    className={FreeWhiteBtn}
                                >
                                    Highlights Only
                                </button>
                            )}
                        </div>
                    )}
                </div>
            ) : null}
        </section>
    );
};
