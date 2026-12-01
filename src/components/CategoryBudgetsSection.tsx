import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Pencil,
    SlidersHorizontal,
    X,
} from 'lucide-react';
import type { Category, FinanceData, Transaction } from '../types/finance.types';
import {
    FreeBlueBtn,
    FreeWhiteBtn,
    ModalHeader,
    ModalOut,
    ModalPopUp,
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
import { useAnimatedOpen } from '../hooks/useAnimatedOpen';

type BudgetPeriodMode = 'month' | 'week';

interface CategoryBudgetsSectionProps {
    financeData: FinanceData;
    visibleAccountIds: Set<string>;
    onUpdateCategoryBudgets: (budgets: Record<string, number>, mode?: BudgetPeriodMode) => void;
    onEditTransaction: (transaction: Transaction) => void;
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
}

interface PeriodOption {
    key: string;
    label: string;
    start: number;
    end: number;
}

const CATEGORY_BUDGET_INITIAL_HIGHLIGHT_CAP = 8;
const CATEGORY_BUDGET_LOAD_STEP = 4;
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
    const [extraLoadedCount, setExtraLoadedCount] = useState(0);
    const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
    const [editingBudgetCategoryId, setEditingBudgetCategoryId] = useState<string | null>(null);
    const [budgetDraft, setBudgetDraft] = useState('');
    const [isManageModalOpen, setIsManageModalOpen] = useState(false);
    const [manageDraftBudgets, setManageDraftBudgets] = useState<Record<string, string>>({});
    const [manageModalMode, setManageModalMode] = useState<BudgetPeriodMode>('month');

    const { shouldRender: shouldRenderManageModal, isVisible: isManageModalVisible } = useAnimatedOpen(isManageModalOpen);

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

    const orderedCategories = useMemo(
        () => sortCategoriesByOrder(financeData.categories),
        [financeData.categories],
    );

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

                return {
                    category,
                    budget,
                    spent,
                    exceededBy,
                    remaining,
                    isExceeding,
                    usagePercent,
                    transactions,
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
    }, [orderedCategories, periodExpensesByCategory, activeBudgets]);

    const exceedingRows = useMemo(() => sortedRows.filter((row) => row.isExceeding), [sortedRows]);
    const totalExceededAmount = useMemo(
        () => Math.round(exceedingRows.reduce((sum, row) => sum + row.exceededBy, 0) * 100) / 100,
        [exceedingRows],
    );

    const initialHighlightVisibleCount = Math.min(exceedingRows.length, CATEGORY_BUDGET_INITIAL_HIGHLIGHT_CAP);
    const targetVisibleCount = Math.min(sortedRows.length, initialHighlightVisibleCount + extraLoadedCount);
    const visibleRows = useMemo(
        () => sortedRows.slice(0, targetVisibleCount),
        [sortedRows, targetVisibleCount],
    );
    const canLoadMore = visibleRows.length < sortedRows.length;
    const isShowingBeyondHighlights = extraLoadedCount > 0;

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

    const populateManageDrafts = (mode: BudgetPeriodMode) => {
        const sourceBudgets = mode === 'month' ? monthlyBudgets : weeklyBudgets;
        const nextDrafts: Record<string, string> = {};
        orderedCategories.forEach((category) => {
            const amount = sourceBudgets[category.id] ?? 0;
            nextDrafts[category.id] = amount > 0 ? String(amount) : '';
        });
        setManageDraftBudgets(nextDrafts);
    };

    const openManageModal = () => {
        setManageModalMode(periodMode);
        populateManageDrafts(periodMode);
        setIsManageModalOpen(true);
    };

    const handleSwitchManageModalMode = (nextMode: BudgetPeriodMode) => {
        setManageModalMode(nextMode);
        populateManageDrafts(nextMode);
    };

    const handleSaveManageBudgets = (event: React.FormEvent) => {
        event.preventDefault();
        const nextBudgets: Record<string, number> = {};

        orderedCategories.forEach((category) => {
            const raw = manageDraftBudgets[category.id] ?? '';
            const parsed = Number.parseFloat(raw);
            nextBudgets[category.id] = Number.isFinite(parsed) && parsed > 0
                ? Math.round(parsed * 100) / 100
                : 0;
        });

        onUpdateCategoryBudgets(nextBudgets, manageModalMode);
        setIsManageModalOpen(false);
    };

    return (
        <section className="app-section mb-6" aria-label="Category budgets">
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                    <h2 className="text-lg font-bold text-gray-900 dark:text-gray-50 sm:text-xl md:text-2xl">
                        Category Budgets
                    </h2>
                    <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-400 sm:mt-1 sm:text-sm">
                        {activePeriod?.label ?? ''} ·{' '}
                        {exceedingRows.length > 0 ? (
                            <span className="font-semibold text-red-600 dark:text-red-400">
                                {exceedingRows.length} exceeding by ₹{formatNumberWithCommas(totalExceededAmount)}
                            </span>
                        ) : (
                            <span className="font-semibold text-green-600 dark:text-green-400">
                                All budgets on track · ₹0 exceeding
                            </span>
                        )}
                        {' '}· Showing {visibleRows.length} of {sortedRows.length}
                    </p>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
                    <div className={`${SegmentedToggleShell} w-full sm:w-44`}>
                        <div className={SegmentedToggleTrack}>
                            <div
                                className={`${SegmentedToggleThumb} ${periodMode === 'week' ? 'translate-x-full' : 'translate-x-0'}`}
                            />
                            <button
                                type="button"
                                onClick={() => setPeriodMode('month')}
                                className={periodMode === 'month' ? SegmentedToggleItemSelected : SegmentedToggleItemUnselected}
                                aria-pressed={periodMode === 'month'}
                            >
                                Month
                            </button>
                            <button
                                type="button"
                                onClick={() => setPeriodMode('week')}
                                className={periodMode === 'week' ? SegmentedToggleItemSelected : SegmentedToggleItemUnselected}
                                aria-pressed={periodMode === 'week'}
                            >
                                Week
                            </button>
                        </div>
                    </div>

                    <div className="app-border-soft flex w-full items-center justify-between gap-1 rounded-2xl bg-white/80 p-1 shadow-[0_14px_34px_-24px_rgba(15,23,42,0.34)] backdrop-blur-xl dark:bg-slate-900/60 sm:w-auto">
                        <button
                            type="button"
                            onClick={() => handleStepPeriod('prev')}
                            disabled={!hasPrevPeriod}
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50"
                            aria-label={`Previous ${periodMode}`}
                        >
                            <ChevronLeft size={16} />
                        </button>

                        <div className="relative min-w-0 flex-1 sm:min-w-[10.5rem]">
                            <div className="flex items-center justify-center gap-1.5 px-2 py-1 text-center text-sm font-semibold text-slate-900 dark:text-slate-50">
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
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50"
                            aria-label={`Next ${periodMode}`}
                        >
                            <ChevronRight size={16} />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={openManageModal}
                        className={`${FreeWhiteBtn} w-full justify-center! whitespace-nowrap sm:w-auto sm:justify-start!`}
                    >
                        <SlidersHorizontal size={16} />
                        <span>Manage Budget</span>
                    </button>
                </div>
            </div>

            {visibleRows.length === 0 ? (
                <div className={transactionCard}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h3 className="text-base font-semibold text-gray-900 dark:text-gray-50 sm:text-lg">
                                No categories exceeding budget
                            </h3>
                            <p className="text-xs text-gray-600 dark:text-gray-400 sm:text-sm">
                                Only exceeding highlights are shown by default. Load more to view or edit all {sortedRows.length} category budgets.
                            </p>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="app-stagger-grid grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                    {visibleRows.map((row) => {
                        const isExpanded = expandedCategoryId === row.category.id;
                        const categoryHex = intToHex(row.category.color);
                        const progressPercent = row.budget > 0 ? Math.min(100, Math.round((row.spent / row.budget) * 100)) : 0;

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
                                            className={`mt-0.5 text-lg font-bold transition-transform duration-300 xs:text-xl ${
                                                row.isExceeding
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
                                        <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                                            {row.isExceeding ? 'exceeding' : row.budget > 0 ? 'remaining' : 'spent'}
                                        </p>
                                    </div>
                                </div>

                                {row.budget > 0 && (
                                    <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                                        <div
                                            className={`h-full rounded-full transition-all duration-500 ${
                                                row.isExceeding ? 'bg-red-500' : 'bg-emerald-500'
                                            }`}
                                            style={{ width: `${progressPercent}%` }}
                                        />
                                    </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs max-sm:text-sm">
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => toggleExpandCategory(row)}
                                            className={`${FILTER_CHIP_BASE_CLASS} cursor-pointer hover:scale-[0.98]`}
                                            style={getFilterChipStyle(categoryHex, isExpanded)}
                                        >
                                            <span className="truncate">{row.category.name}</span>
                                            {isExpanded && <X size={12} />}
                                        </button>

                                        {row.isExceeding ? (
                                            <span className={`${FILTER_CHIP_BASE_CLASS} border-red-300 bg-red-100/80 text-red-700 dark:border-red-700/75 dark:bg-red-950/60 dark:text-red-300`}>
                                                Over {row.usagePercent}%
                                            </span>
                                        ) : row.budget > 0 ? (
                                            <span className={`${FILTER_CHIP_BASE_CLASS} border-emerald-300 bg-emerald-100/70 text-emerald-700 dark:border-emerald-700/75 dark:bg-emerald-950/50 dark:text-emerald-300`}>
                                                {row.usagePercent}% used
                                            </span>
                                        ) : null}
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

                            return (
                                <div key={transaction.id} className={transactionCard}>
                                    <div
                                        onClick={() => onEditTransaction(transaction)}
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

            {(canLoadMore || isShowingBeyondHighlights) && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {canLoadMore && (
                        <button
                            type="button"
                            onClick={() => {
                                setExtraLoadedCount((currentCount) => {
                                    const currentVisible = initialHighlightVisibleCount + currentCount;
                                    const nextVisible = Math.min(sortedRows.length, currentVisible + CATEGORY_BUDGET_LOAD_STEP);
                                    return Math.max(0, nextVisible - initialHighlightVisibleCount);
                                });
                            }}
                            className={FreeWhiteBtn}
                        >
                            Load More
                        </button>
                    )}

                    {isShowingBeyondHighlights && (
                        <button
                            type="button"
                            onClick={() => setExtraLoadedCount(0)}
                            className={FreeWhiteBtn}
                        >
                            Highlights Only
                        </button>
                    )}
                </div>
            )}

            {shouldRenderManageModal && typeof document !== 'undefined' && createPortal(
                <div
                    className={`${ModalOut} z-[70] ${isManageModalVisible ? 'app-modal-backdrop-enter' : 'app-modal-backdrop-exit'}`}
                    onClick={() => setIsManageModalOpen(false)}
                >
                    <div
                        className={`${ModalPopUp} max-w-lg sm:max-w-2xl ${isManageModalVisible ? 'app-modal-panel-enter' : 'app-modal-panel-exit'}`}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className={ModalHeader}>
                            <div>
                                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-50 sm:text-xl">
                                    Manage Budgets
                                </h3>
                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                    Set {manageModalMode === 'month' ? 'monthly' : 'weekly'} spending limits per category
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsManageModalOpen(false)}
                                className={FreeWhiteBtn}
                                aria-label="Close manage budgets"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveManageBudgets} className="space-y-4 p-5 sm:p-6">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className={`${SegmentedToggleShell} w-full sm:w-44`}>
                                    <div className={SegmentedToggleTrack}>
                                        <div
                                            className={`${SegmentedToggleThumb} ${manageModalMode === 'week' ? 'translate-x-full' : 'translate-x-0'}`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleSwitchManageModalMode('month')}
                                            className={manageModalMode === 'month' ? SegmentedToggleItemSelected : SegmentedToggleItemUnselected}
                                        >
                                            Month
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSwitchManageModalMode('week')}
                                            className={manageModalMode === 'week' ? SegmentedToggleItemSelected : SegmentedToggleItemUnselected}
                                        >
                                            Week
                                        </button>
                                    </div>
                                </div>

                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                    Leave blank or 0 for no limit
                                </span>
                            </div>

                            <div className="max-h-[52vh] space-y-2.5 overflow-y-auto pr-1">
                                {orderedCategories.map((category) => {
                                    const categoryHex = intToHex(category.color);
                                    const spentInActivePeriod = (periodExpensesByCategory.get(category.id) ?? []).reduce(
                                        (sum, tx) => sum + tx.amount,
                                        0,
                                    );

                                    return (
                                        <div
                                            key={category.id}
                                            className="app-border-surface flex flex-col gap-2.5 rounded-2xl bg-white/80 p-3 dark:bg-slate-900/58 sm:flex-row sm:items-center sm:justify-between"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2">
                                                    <span
                                                        className="h-3 w-3 shrink-0 rounded-full"
                                                        style={{ backgroundColor: categoryHex }}
                                                    />
                                                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50">
                                                        {category.name}
                                                    </span>
                                                </div>
                                                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                                    Spent in {activePeriod?.label}: ₹{formatNumberWithCommas(Math.round(spentInActivePeriod * 100) / 100)}
                                                </p>
                                            </div>

                                            <div className="flex items-center gap-2 sm:w-44">
                                                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">₹</span>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="1"
                                                    value={manageDraftBudgets[category.id] ?? ''}
                                                    onChange={(event) => {
                                                        const value = event.target.value;
                                                        setManageDraftBudgets((prev) => ({
                                                            ...prev,
                                                            [category.id]: value,
                                                        }));
                                                    }}
                                                    placeholder="No limit"
                                                    className="glass-input w-full px-3 py-2 text-sm text-slate-900 dark:text-slate-50"
                                                    aria-label={`${category.name} ${manageModalMode} budget`}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="flex flex-wrap justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsManageModalOpen(false)}
                                    className={FreeWhiteBtn}
                                >
                                    Cancel
                                </button>
                                <button type="submit" className={FreeBlueBtn}>
                                    Save Budgets
                                </button>
                            </div>
                        </form>
                    </div>
                </div>,
                document.body,
            )}
        </section>
    );
};
