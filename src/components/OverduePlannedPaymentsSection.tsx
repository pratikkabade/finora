import React, { useMemo, useState } from 'react';
import { ArrowRight, BellRing, CalendarClock, CheckCircle2, Pencil, Repeat2, SkipForward } from 'lucide-react';
import type { Account, Category, PlannedPaymentRule, Transaction, TransactionType } from '../types/finance.types';
import { FreeRedBtn, FreeWhiteBtn, transactionCard } from '../constants/TailwindClasses';
import { hexToRgba, intToHex } from '../utils/colorUtils';
import { formatNumberWithCommas } from '../utils/numberFormatterUtils';
import { formatPlannedPaymentFrequency, getPlannedPaymentStatus } from '../utils/plannedPaymentUtils';

interface OverduePlannedPaymentsSectionProps {
    transactions: Transaction[];
    plannedPaymentRules: PlannedPaymentRule[];
    accounts: Account[];
    categories: Category[];
    onPayRule: (plannedPaymentRule: PlannedPaymentRule) => void;
    onSkipRule: (plannedPaymentRule: PlannedPaymentRule) => void;
    onEditRule: (plannedPaymentRule: PlannedPaymentRule) => void;
    onPayTransaction: (transaction: Transaction) => void;
    onSkipTransaction: (transaction: Transaction) => void;
    onEditTransaction: (transaction: Transaction) => void;
    onViewAll: () => void;
}

type OverduePlannedItem =
    | {
        kind: 'transaction';
        id: string;
        title: string;
        amount: number;
        type: TransactionType;
        accountId: string;
        categoryId?: string;
        dueDate: number;
        overdueDays: number;
        matchedRule?: PlannedPaymentRule;
        transaction: Transaction;
    }
    | {
        kind: 'rule';
        id: string;
        title: string;
        amount: number;
        type: TransactionType;
        accountId: string;
        categoryId: string;
        dueDate: number;
        overdueDays: number;
        matchedRule: PlannedPaymentRule;
        rule: PlannedPaymentRule;
    };

const OVERDUE_INITIAL_COUNT = 8;
const OVERDUE_LOAD_STEP = 8;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const dueCardClassName = `${transactionCard} bg-red-50/78 ring-2 ring-red-300/70 dark:border-red-700/85 dark:bg-red-950/30 dark:ring-red-800/70`;
const dueStatusChipClassName = 'border border-red-200/80 bg-red-50/95 text-red-700 dark:border-red-800/80 dark:bg-red-950/45 dark:text-red-300';
const metaChipClassName = 'inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100';
const incomeActionButtonClassName = 'px-4 py-2 rounded-2xl text-sm font-medium backdrop-blur-lg sm:flex-none flex items-center justify-center gap-2 cursor-pointer select-none transition-[transform,box-shadow,border-color,background-color,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] bg-linear-to-r from-emerald-500 to-green-600 hover:from-emerald-600 hover:to-green-700 text-white shadow-[0_18px_46px_-26px_rgba(22,163,74,0.58)]';

const getMetaChipStyle = (color: number) => {
    const hexColor = intToHex(color);

    return {
        backgroundColor: hexToRgba(hexColor, 0.18),
        borderColor: hexToRgba(hexColor, 0.6),
    };
};

const formatDateTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
};

const toStartOfDayMs = (timestamp: number) => {
    const date = new Date(timestamp);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
};

export const OverduePlannedPaymentsSection: React.FC<OverduePlannedPaymentsSectionProps> = ({
    transactions,
    plannedPaymentRules,
    accounts,
    categories,
    onPayRule,
    onSkipRule,
    onEditRule,
    onPayTransaction,
    onSkipTransaction,
    onEditTransaction,
    onViewAll,
}) => {
    const [visibleCount, setVisibleCount] = useState(OVERDUE_INITIAL_COUNT);
    const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(() => new Set());

    const accountById = useMemo(
        () => new Map(accounts.map((account) => [account.id, account])),
        [accounts],
    );

    const categoryById = useMemo(
        () => new Map(categories.map((category) => [category.id, category])),
        [categories],
    );

    const ruleById = useMemo(
        () => new Map(plannedPaymentRules.map((rule) => [rule.id, rule])),
        [plannedPaymentRules],
    );

    const toggleItemDetails = (itemId: string) => {
        setExpandedItemIds((currentIds) => {
            const nextIds = new Set(currentIds);
            if (nextIds.has(itemId)) {
                nextIds.delete(itemId);
            } else {
                nextIds.add(itemId);
            }
            return nextIds;
        });
    };

    const overdueItems = useMemo<OverduePlannedItem[]>(() => {
        const now = new Date();
        const todayStartMs = toStartOfDayMs(now.getTime());
        const todayEndDate = new Date(now);
        todayEndDate.setHours(23, 59, 59, 999);
        const todayEndMs = todayEndDate.getTime();

        const items: OverduePlannedItem[] = [];
        const seenRuleDayKeys = new Set<string>();

        transactions.forEach((transaction) => {
            if (transaction.dateTime || typeof transaction.dueDate !== 'number') {
                return;
            }

            if (transaction.dueDate > todayEndMs) {
                return;
            }

            const dueDayMs = toStartOfDayMs(transaction.dueDate);
            const overdueDays = Math.max(0, Math.round((todayStartMs - dueDayMs) / DAY_IN_MS));
            const matchedRule = transaction.recurringRuleId
                ? ruleById.get(transaction.recurringRuleId)
                : undefined;

            if (transaction.recurringRuleId) {
                seenRuleDayKeys.add(`${transaction.recurringRuleId}:${dueDayMs}`);
            }

            items.push({
                kind: 'transaction',
                id: `tx-${transaction.id}`,
                title: transaction.title || matchedRule?.title || '',
                amount: transaction.amount,
                type: transaction.type,
                accountId: transaction.accountId,
                categoryId: transaction.categoryId,
                dueDate: transaction.dueDate,
                overdueDays,
                matchedRule,
                transaction,
            });
        });

        plannedPaymentRules.forEach((rule) => {
            const status = getPlannedPaymentStatus(rule, now);
            if (status.daysUntil > 0) {
                return;
            }

            const dueDayMs = toStartOfDayMs(status.nextDueDate);
            if (seenRuleDayKeys.has(`${rule.id}:${dueDayMs}`)) {
                return;
            }

            items.push({
                kind: 'rule',
                id: `rule-${rule.id}`,
                title: rule.title || '',
                amount: rule.amount,
                type: rule.type,
                accountId: rule.accountId,
                categoryId: rule.categoryId,
                dueDate: status.nextDueDate,
                overdueDays: Math.abs(status.daysUntil),
                matchedRule: rule,
                rule,
            });
        });

        return items.sort((itemA, itemB) => itemB.dueDate - itemA.dueDate);
    }, [transactions, plannedPaymentRules, ruleById]);

    if (overdueItems.length === 0) {
        return null;
    }

    const visibleItems = overdueItems.slice(0, visibleCount);
    const canLoadMore = visibleItems.length < overdueItems.length;

    return (
        <section className="app-section mb-6" aria-label="Overdue planned payments">
            <div className="mb-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-lg font-bold text-gray-900 dark:text-gray-50 sm:text-xl md:text-2xl">
                        Overdue Planned Payments
                    </h2>
                    <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-400 sm:mt-1 sm:text-sm">
                        Showing {visibleItems.length} of {overdueItems.length} overdue item{overdueItems.length !== 1 ? 's' : ''}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={onViewAll}
                    className={`${FreeWhiteBtn} shrink-0 whitespace-nowrap`}
                >
                    <span>View Planned</span>
                    <ArrowRight size={16} />
                </button>
            </div>

            <div className="app-stagger-grid grid grid-cols-1 gap-4 xl:grid-cols-2">
                {visibleItems.map((item) => {
                    const account = accountById.get(item.accountId);
                    const category = item.categoryId ? categoryById.get(item.categoryId) : undefined;
                    const isIncome = item.type === 'INCOME';
                    const displayTitle = item.title || category?.name || 'Untitled payment';
                    const isDetailsOpen = expandedItemIds.has(item.id);
                    const statusLabel = item.overdueDays > 0 ? `Overdue ${item.overdueDays}d` : 'Due today';

                    const handleEdit = () => {
                        if (item.kind === 'transaction') {
                            onEditTransaction(item.transaction);
                            return;
                        }
                        onEditRule(item.rule);
                    };

                    const handlePay = () => {
                        if (item.kind === 'transaction') {
                            onPayTransaction(item.transaction);
                            return;
                        }
                        onPayRule(item.rule);
                    };

                    const handleSkip = () => {
                        if (item.kind === 'transaction') {
                            onSkipTransaction(item.transaction);
                            return;
                        }
                        onSkipRule(item.rule);
                    };

                    return (
                        <article key={item.id} className={dueCardClassName}>
                            <div
                                onClick={() => toggleItemDetails(item.id)}
                                className="cursor-pointer flex flex-row justify-between items-center gap-4 sm:gap-6"
                            >
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="truncate text-xl font-bold text-slate-900 dark:text-slate-50">
                                            {displayTitle}
                                        </h3>
                                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${dueStatusChipClassName}`}>
                                            {item.overdueDays > 0 ? 'Overdue' : 'Due today'}
                                        </span>
                                    </div>
                                    <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                                        <CalendarClock size={15} className="text-slate-500 dark:text-slate-400" />
                                        <span>Due date</span>
                                        <span className="font-semibold text-slate-900 dark:text-slate-50">
                                            {formatDateTime(item.dueDate)}
                                        </span>
                                    </p>
                                </div>
                                <div>
                                    <div className={`text-left sm:text-right ${isIncome ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                                            Amount
                                        </p>
                                        <p className="mt-1 text-2xl font-bold">
                                            {isIncome ? '+' : '-'}₹{formatNumberWithCommas(item.amount)}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {isDetailsOpen ? (
                                <div className="mt-4 rounded-[1.3rem] border border-slate-200/80 bg-slate-50/85 p-3 dark:border-slate-800/80 dark:bg-slate-950/35 fade-in2">
                                    <div className="flex flex-wrap gap-2.5">
                                        {item.matchedRule && (
                                            <>
                                                <div className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-slate-200/80 bg-white/85 px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900/70">
                                                    <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                                                        <CalendarClock size={14} />
                                                        Starts
                                                    </span>
                                                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                                                        {formatDateTime(item.matchedRule.startDate)}
                                                    </span>
                                                </div>

                                                <div className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-slate-200/80 bg-white/85 px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900/70">
                                                    <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                                                        <Repeat2 size={14} />
                                                        Frequency
                                                    </span>
                                                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                                                        {formatPlannedPaymentFrequency(item.matchedRule.intervalN, item.matchedRule.intervalType)}
                                                    </span>
                                                </div>
                                            </>
                                        )}

                                        <div className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-slate-200/80 bg-white/85 px-3 py-2 dark:border-slate-700/80 dark:bg-slate-900/70">
                                            <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                                                <BellRing size={14} />
                                                Status
                                            </span>
                                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                                                {statusLabel}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ) : null}

                            <div className="mt-4 flex flex-wrap gap-2 pl-1">
                                {account ? (
                                    <span className={metaChipClassName} style={getMetaChipStyle(account.color)}>
                                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: intToHex(account.color) }} />
                                        {account.name}
                                    </span>
                                ) : null}
                                {category ? (
                                    <span className={metaChipClassName} style={getMetaChipStyle(category.color)}>
                                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: intToHex(category.color) }} />
                                        {category.name}
                                    </span>
                                ) : null}
                            </div>

                            <div className="mt-4 flex flex-wrap gap-2 pl-1">
                                <button
                                    type="button"
                                    onClick={handlePay}
                                    className={`${isIncome ? incomeActionButtonClassName : FreeRedBtn} whitespace-nowrap`}
                                >
                                    <CheckCircle2 size={16} />
                                    {isIncome ? 'Get' : 'Pay'}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSkip}
                                    className={`${FreeWhiteBtn} whitespace-nowrap`}
                                >
                                    <SkipForward size={16} />
                                    Skip
                                </button>
                                <button
                                    type="button"
                                    onClick={handleEdit}
                                    className={`${FreeWhiteBtn} whitespace-nowrap`}
                                >
                                    <Pencil size={16} />
                                    Edit
                                </button>
                            </div>
                        </article>
                    );
                })}
            </div>

            {canLoadMore && (
                <div className="mt-4 flex justify-center">
                    <button
                        type="button"
                        onClick={() => setVisibleCount((currentCount) => Math.min(overdueItems.length, currentCount + OVERDUE_LOAD_STEP))}
                        className={FreeWhiteBtn}
                    >
                        Load More
                    </button>
                </div>
            )}
        </section>
    );
};
