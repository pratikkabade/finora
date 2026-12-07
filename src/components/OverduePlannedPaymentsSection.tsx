import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, CalendarClock, CheckCircle2, ChevronDown, Pencil, Repeat2, SkipForward } from 'lucide-react';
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

const DAY_IN_MS = 24 * 60 * 60 * 1000;

const dueCardClassName = `${transactionCard} border-2! border-red-300/85! bg-red-50/78 dark:border-red-700/85! dark:bg-red-950/30`;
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
}) => {
    const [isAccordionOpen, setIsAccordionOpen] = useState(false);
    const [expandedItemIds, setExpandedItemIds] = useState<Set<string>>(() => new Set());
    const [animatingActions, setAnimatingActions] = useState<Record<string, 'pay' | 'skip' | 'edit'>>({});
    const actionTimeoutsRef = useRef<number[]>([]);

    useEffect(() => {
        return () => {
            actionTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId));
        };
    }, []);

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
        const seenRuleLatestDueDayMs = new Map<string, number>();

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
                const previousDueDay = seenRuleLatestDueDayMs.get(transaction.recurringRuleId) ?? -Infinity;
                seenRuleLatestDueDayMs.set(transaction.recurringRuleId, Math.max(previousDueDay, dueDayMs));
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
            if ((seenRuleLatestDueDayMs.get(rule.id) ?? -Infinity) >= dueDayMs) {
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

    return (
        <section className="app-section mb-6" aria-label="Overdue planned payments">
            <div className="flex flex-col gap-3 rounded-[1.75rem] border-2 border-red-300/85 bg-red-50/78 p-4 shadow-[0_22px_60px_-34px_rgba(225,29,72,0.28)] backdrop-blur-2xl dark:border-red-700/85 dark:bg-red-950/30 sm:p-5">
                <button
                    type="button"
                    onClick={() => setIsAccordionOpen((open) => !open)}
                    aria-expanded={isAccordionOpen}
                    aria-controls="overdue-planned-payments-panel"
                    className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 text-left"
                >
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-red-200/80 bg-red-100/90 text-base font-bold text-red-600 dark:border-red-800/70 dark:bg-red-950/55 dark:text-red-300">
                            {overdueItems.length}
                        </span>
                        <div className="min-w-0">
                            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-50 sm:text-xl">
                                Overdue Planned Payments
                            </h2>
                        </div>
                    </div>

                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-200/80 bg-white/75 text-slate-700 transition-colors dark:border-red-800/70 dark:bg-slate-900/60 dark:text-slate-200">
                        <ChevronDown
                            size={18}
                            className={`transition-transform duration-300 ${isAccordionOpen ? 'rotate-180' : ''}`}
                        />
                    </span>
                </button>
            </div>

            <div
                id="overdue-planned-payments-panel"
                aria-hidden={!isAccordionOpen}
                className={`grid transition-[grid-template-rows,opacity,margin] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isAccordionOpen
                        ? 'mt-4 grid-rows-[1fr] opacity-100'
                        : 'pointer-events-none mt-0 grid-rows-[0fr] opacity-0'
                }`}
            >
                <div className="overflow-hidden">
                    <div className={`${isAccordionOpen ? 'app-stagger-grid p-1' : ''} grid grid-cols-1 gap-4 xl:grid-cols-2`}>
                        {overdueItems.map((item) => {
                            const account = accountById.get(item.accountId);
                            const category = item.categoryId ? categoryById.get(item.categoryId) : undefined;
                            const isIncome = item.type === 'INCOME';
                            const displayTitle = item.title || category?.name || 'Untitled payment';
                            const isDetailsOpen = expandedItemIds.has(item.id);
                            const statusLabel = item.overdueDays > 0 ? `Overdue ${item.overdueDays}d` : 'Due today';
                            const activeAction = animatingActions[item.id];
                            const isExitAnimating = activeAction === 'pay' || activeAction === 'skip';

                            const scheduleTimeout = (callback: () => void, delayMs: number) => {
                                const timeoutId = window.setTimeout(() => {
                                    actionTimeoutsRef.current = actionTimeoutsRef.current.filter((id) => id !== timeoutId);
                                    callback();
                                }, delayMs);
                                actionTimeoutsRef.current.push(timeoutId);
                            };

                            const handleEdit = () => {
                                if (isExitAnimating) return;

                                setAnimatingActions((current) => ({ ...current, [item.id]: 'edit' }));
                                scheduleTimeout(() => {
                                    setAnimatingActions((current) => {
                                        const next = { ...current };
                                        delete next[item.id];
                                        return next;
                                    });
                                }, 280);

                                if (item.kind === 'transaction') {
                                    onEditTransaction(item.transaction);
                                    return;
                                }
                                onEditRule(item.rule);
                            };

                            const handlePay = () => {
                                if (isExitAnimating) return;

                                setAnimatingActions((current) => ({ ...current, [item.id]: 'pay' }));
                                scheduleTimeout(() => {
                                    setAnimatingActions((current) => {
                                        const next = { ...current };
                                        delete next[item.id];
                                        return next;
                                    });

                                    if (item.kind === 'transaction') {
                                        onPayTransaction(item.transaction);
                                        return;
                                    }
                                    onPayRule(item.rule);
                                }, 360);
                            };

                            const handleSkip = () => {
                                if (isExitAnimating) return;

                                setAnimatingActions((current) => ({ ...current, [item.id]: 'skip' }));
                                scheduleTimeout(() => {
                                    setAnimatingActions((current) => {
                                        const next = { ...current };
                                        delete next[item.id];
                                        return next;
                                    });

                                    if (item.kind === 'transaction') {
                                        onSkipTransaction(item.transaction);
                                        return;
                                    }
                                    onSkipRule(item.rule);
                                }, 320);
                            };

                            const actionCardClassName =
                                activeAction === 'pay'
                                    ? `${transactionCard} app-card-pay-exit bg-emerald-50/90 ring-2 ring-emerald-400/85 dark:border-emerald-700/85 dark:bg-emerald-950/45 dark:ring-emerald-700/80`
                                    : activeAction === 'skip'
                                        ? `${transactionCard} app-card-skip-exit bg-amber-50/85 ring-2 ring-amber-300/80 dark:border-amber-700/80 dark:bg-amber-950/35 dark:ring-amber-700/75`
                                        : activeAction === 'edit'
                                            ? `${dueCardClassName} app-card-tap-pulse ring-2 ring-sky-400/80 dark:ring-sky-500/75`
                                            : dueCardClassName;

                            return (
                                <article key={item.id} className={actionCardClassName}>
                                    <div
                                        onClick={() => {
                                            if (!isExitAnimating) {
                                                toggleItemDetails(item.id);
                                            }
                                        }}
                                        className="group cursor-pointer flex flex-row justify-between items-center gap-4 sm:gap-6"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h3 className="truncate text-xl font-bold text-slate-900 dark:text-slate-50">
                                                    {displayTitle}
                                                </h3>
                                                <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${dueStatusChipClassName}`}>
                                                    {item.overdueDays > 0 ? 'Overdue' : 'Due today'}
                                                </span>
                                                <ChevronDown
                                                    size={15}
                                                    className={`text-slate-400 transition-transform duration-300 dark:text-slate-500 ${
                                                        isDetailsOpen ? 'rotate-180 text-slate-700 dark:text-slate-200' : 'group-hover:translate-y-0.5'
                                                    }`}
                                                />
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

                                    <div
                                        aria-hidden={!isDetailsOpen}
                                        className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                                            isDetailsOpen
                                                ? 'mt-4 grid-rows-[1fr] opacity-100'
                                                : 'mt-0 grid-rows-[0fr] opacity-0'
                                        }`}
                                    >
                                        <div className="overflow-hidden">
                                            <div className="rounded-[1.3rem] border border-slate-200/80 bg-slate-50/85 p-3 dark:border-slate-800/80 dark:bg-slate-950/35">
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
                                        </div>
                                    </div>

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
                                            disabled={isExitAnimating}
                                            onClick={handlePay}
                                            className={`group ${
                                                activeAction === 'pay'
                                                    ? incomeActionButtonClassName
                                                    : isIncome
                                                        ? incomeActionButtonClassName
                                                        : FreeRedBtn
                                            } whitespace-nowrap`}
                                        >
                                            <CheckCircle2
                                                size={16}
                                                className={`transition-transform duration-200 ${
                                                    activeAction === 'pay' ? 'scale-125' : 'group-hover:scale-110'
                                                }`}
                                            />
                                            {activeAction === 'pay' ? (isIncome ? 'Received!' : 'Paid!') : isIncome ? 'Get' : 'Pay'}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isExitAnimating}
                                            onClick={handleSkip}
                                            className={`group ${FreeWhiteBtn} whitespace-nowrap`}
                                        >
                                            <SkipForward
                                                size={16}
                                                className={`transition-transform duration-200 ${
                                                    activeAction === 'skip' ? 'translate-x-1' : 'group-hover:translate-x-0.5'
                                                }`}
                                            />
                                            {activeAction === 'skip' ? 'Skipped' : 'Skip'}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isExitAnimating}
                                            onClick={handleEdit}
                                            className={`group ${FreeWhiteBtn} whitespace-nowrap`}
                                        >
                                            <Pencil size={16} className="transition-transform duration-200 group-hover:-rotate-12" />
                                            Edit
                                        </button>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                </div>
            </div>
        </section>
    );
};
