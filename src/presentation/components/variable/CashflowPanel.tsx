import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Landmark,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import type {
  CashflowConfig,
  CashflowPeriodView,
  ExpenseCategoryItem,
  SalaryRoutingRule,
} from '../../../domain/models/simulation';
import {
  getLocalTodayDateKey,
  isValidDateKey,
} from '../../../domain/services/checkpointService';
import {
  computeCashflowTotals,
  signedMonthsBetweenDateKeys,
} from '../../../domain/services/simulationEngine';
import { addYearsToDateKey } from '../../../domain/services/timelineProjection';
import { formatEur } from '../../utils/formatters';

interface CashflowPanelProps {
  readonly privacyMode: boolean;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function clampExpensesToSalary(
  expenses: readonly ExpenseCategoryItem[],
  maxMonthlySalary: number,
): ExpenseCategoryItem[] {
  const safeMax = Math.max(0, roundTo2(maxMonthlySalary));
  const currentSum = expenses.reduce((s, e) => s + Math.max(0, e.monthlyAmountEur), 0);

  if (currentSum <= safeMax + 0.001) {
    return expenses.map((e) => ({
      ...e,
      monthlyAmountEur: roundTo2(Math.max(0, e.monthlyAmountEur)),
    }));
  }

  if (safeMax <= 0 || currentSum <= 0) {
    return expenses.map((e) => ({ ...e, monthlyAmountEur: 0 }));
  }

  const ratio = safeMax / currentSum;
  let running = 0;
  return expenses.map((e, idx) => {
    if (idx === expenses.length - 1) {
      return {
        ...e,
        monthlyAmountEur: roundTo2(Math.max(0, safeMax - running)),
      };
    }
    const scaled = roundTo2(Math.max(0, e.monthlyAmountEur) * ratio);
    running += scaled;
    return { ...e, monthlyAmountEur: scaled };
  });
}

export function CashflowPanel({ privacyMode }: CashflowPanelProps) {
  const { state, simulationPlan, setCashflowConfig } = usePortfolio();
  const cashflow = simulationPlan.cashflow;

  const [expensesExpanded, setExpensesExpanded] = useState(false);
  const [routingExpanded, setRoutingExpanded] = useState(false);
  const [newExpenseName, setNewExpenseName] = useState('');

  const [routeTargetSelection, setRouteTargetSelection] = useState<string>('__new_rem__');
  const [newRouteAccountName, setNewRouteAccountName] = useState('');
  const [newRouteReturnPct, setNewRouteReturnPct] = useState('2.5');
  const [newRoutePct, setNewRoutePct] = useState('10');

  const todayKey = getLocalTodayDateKey();
  const isAnnual = cashflow.periodView === 'annual';
  const periodMult = isAnnual ? 12 : 1;
  const periodSuffix = isAnnual ? '€/año' : '€/mes';

  const totals = useMemo(() => computeCashflowTotals(cashflow), [cashflow]);

  const existingCashHoldings = useMemo(
    () =>
      state.holdings.filter(
        (h) =>
          h.category === 'remunerated_account' ||
          h.category === 'non_remunerated_account',
      ),
    [state.holdings],
  );

  const salarySliderMaxDisplay = useMemo(() => {
    const baseMonthly = Math.max(
      8000,
      Math.ceil((totals.monthlySalaryEur * 1.4) / 1000) * 1000,
    );
    return baseMonthly * periodMult;
  }, [periodMult, totals.monthlySalaryEur]);

  const effectiveSalaryEndDate = useMemo<string | null>(() => {
    if (cashflow.salaryEndDate && isValidDateKey(cashflow.salaryEndDate)) {
      return cashflow.salaryEndDate;
    }
    if (
      typeof cashflow.salaryEndYears === 'number' &&
      Number.isFinite(cashflow.salaryEndYears)
    ) {
      return addYearsToDateKey(todayKey, Math.round(cashflow.salaryEndYears));
    }
    return null;
  }, [cashflow.salaryEndDate, cashflow.salaryEndYears, todayKey]);

  const salaryRemainingLabel = useMemo(() => {
    if (!effectiveSalaryEndDate) return null;
    const monthsLeft = signedMonthsBetweenDateKeys(
      todayKey,
      effectiveSalaryEndDate,
    );
    if (monthsLeft <= 0) return 'Sin sueldo (finalizado)';
    const yearsLeft = roundTo2(monthsLeft / 12);
    return `en ${yearsLeft.toLocaleString('es-ES', { maximumFractionDigits: 1 })}a`;
  }, [effectiveSalaryEndDate, todayKey]);

  const updateCashflow = (patch: Partial<CashflowConfig>) => {
    setCashflowConfig({ ...cashflow, ...patch });
  };

  const handleChangePeriodView = (next: CashflowPeriodView) => {
    if (next === cashflow.periodView) return;
    updateCashflow({ periodView: next });
  };

  const handleSalaryDisplayChange = (rawDisplayValue: number) => {
    const cleanDisplay = Number.isFinite(rawDisplayValue)
      ? Math.max(0, rawDisplayValue)
      : 0;
    const nextMonthlySalary = roundTo2(cleanDisplay / periodMult);
    const clampedExpenses = clampExpensesToSalary(
      cashflow.expenses,
      nextMonthlySalary,
    );
    updateCashflow({
      monthlySalaryEur: nextMonthlySalary,
      expenses: clampedExpenses,
    });
  };

  const handleTotalExpensesDisplayChange = (rawDisplayValue: number) => {
    const cleanDisplay = Number.isFinite(rawDisplayValue)
      ? Math.max(0, rawDisplayValue)
      : 0;
    const targetMonthly = roundTo2(
      Math.min(totals.monthlySalaryEur, cleanDisplay / periodMult),
    );

    if (cashflow.expenses.length === 0) {
      updateCashflow({
        expenses: [
          {
            id: createId('exp'),
            name: 'Gastos básicos',
            monthlyAmountEur: targetMonthly,
          },
        ],
      });
      return;
    }

    const currentSum = cashflow.expenses.reduce(
      (s, e) => s + Math.max(0, e.monthlyAmountEur),
      0,
    );

    let nextExpenses: ExpenseCategoryItem[];
    if (currentSum <= 0) {
      nextExpenses = cashflow.expenses.map((e, idx) =>
        idx === 0 ? { ...e, monthlyAmountEur: targetMonthly } : e,
      );
    } else {
      const ratio = targetMonthly / currentSum;
      let acc = 0;
      nextExpenses = cashflow.expenses.map((e, idx) => {
        if (idx === cashflow.expenses.length - 1) {
          return {
            ...e,
            monthlyAmountEur: roundTo2(Math.max(0, targetMonthly - acc)),
          };
        }
        const scaled = roundTo2(Math.max(0, e.monthlyAmountEur) * ratio);
        acc += scaled;
        return { ...e, monthlyAmountEur: scaled };
      });
    }

    updateCashflow({ expenses: nextExpenses });
  };

  const handleExpenseItemAmountChange = (
    expenseId: string,
    rawDisplayValue: number,
  ) => {
    const cleanDisplay = Number.isFinite(rawDisplayValue)
      ? Math.max(0, rawDisplayValue)
      : 0;
    const desiredMonthly = roundTo2(cleanDisplay / periodMult);

    const othersSum = cashflow.expenses
      .filter((e) => e.id !== expenseId)
      .reduce((s, e) => s + Math.max(0, e.monthlyAmountEur), 0);

    const maxAllowedForItem = roundTo2(
      Math.max(0, totals.monthlySalaryEur - othersSum),
    );
    const clampedMonthly = Math.min(desiredMonthly, maxAllowedForItem);

    updateCashflow({
      expenses: cashflow.expenses.map((e) =>
        e.id === expenseId ? { ...e, monthlyAmountEur: clampedMonthly } : e,
      ),
    });
  };

  const handleExpenseItemNameChange = (expenseId: string, name: string) => {
    updateCashflow({
      expenses: cashflow.expenses.map((e) =>
        e.id === expenseId ? { ...e, name } : e,
      ),
    });
  };

  const handleAddExpenseItem = () => {
    const trimmed =
      newExpenseName.trim() || `Gasto ${cashflow.expenses.length + 1}`;
    updateCashflow({
      expenses: [
        ...cashflow.expenses,
        {
          id: createId('exp'),
          name: trimmed,
          monthlyAmountEur: 0,
        },
      ],
    });
    setNewExpenseName('');
  };

  const handleDeleteExpenseItem = (expenseId: string) => {
    updateCashflow({
      expenses: cashflow.expenses.filter((e) => e.id !== expenseId),
    });
  };

  const handleAddRoutingRule = () => {
    const parsedPct = Number(newRoutePct.replace(',', '.'));
    const remainingPct = Math.max(0, roundTo2(100 - totals.routedSalaryPct));
    if (!Number.isFinite(parsedPct) || parsedPct <= 0 || remainingPct <= 0) {
      return;
    }

    const safePct = roundTo2(Math.min(parsedPct, remainingPct));
    let rule: SalaryRoutingRule;

    if (
      routeTargetSelection === '__new_rem__' ||
      routeTargetSelection === '__new_non_rem__'
    ) {
      const isRem = routeTargetSelection === '__new_rem__';
      const accountName =
        newRouteAccountName.trim() ||
        (isRem ? 'Nueva Cuenta Remunerada' : 'Nueva Cuenta Corriente');
      const parsedTae = Number(newRouteReturnPct.replace(',', '.'));

      rule = {
        id: createId('route'),
        targetAccountId: createId('virtual-acc'),
        targetAccountName: accountName,
        targetCategory: isRem
          ? 'remunerated_account'
          : 'non_remunerated_account',
        percentOfSalary: safePct,
        ...(isRem && Number.isFinite(parsedTae) && parsedTae >= 0
          ? { customAnnualReturnPct: roundTo2(parsedTae) }
          : {}),
      };
    } else {
      const existing = existingCashHoldings.find(
        (h) => h.id === routeTargetSelection,
      );
      if (!existing) return;
      rule = {
        id: createId('route'),
        targetAccountId: existing.id,
        targetAccountName: existing.name,
        targetCategory:
          existing.category === 'remunerated_account'
            ? 'remunerated_account'
            : 'non_remunerated_account',
        percentOfSalary: safePct,
        ...(typeof existing.expectedAnnualReturnPct === 'number'
          ? { customAnnualReturnPct: existing.expectedAnnualReturnPct }
          : {}),
      };
    }

    updateCashflow({
      salaryRouting: [...cashflow.salaryRouting, rule],
    });
    setNewRouteAccountName('');
  };

  const handleUpdateRoutingPct = (ruleId: string, rawPct: number) => {
    const othersPct = cashflow.salaryRouting
      .filter((r) => r.id !== ruleId)
      .reduce((s, r) => s + r.percentOfSalary, 0);
    const maxAllowed = Math.max(0, roundTo2(100 - othersPct));
    const safePct = Number.isFinite(rawPct)
      ? roundTo2(Math.max(0, Math.min(rawPct, maxAllowed)))
      : 0;

    updateCashflow({
      salaryRouting: cashflow.salaryRouting.map((r) =>
        r.id === ruleId ? { ...r, percentOfSalary: safePct } : r,
      ),
    });
  };

  const handleDeleteRoutingRule = (ruleId: string) => {
    updateCashflow({
      salaryRouting: cashflow.salaryRouting.filter((r) => r.id !== ruleId),
    });
  };

  const displaySalary = roundTo2(totals.monthlySalaryEur * periodMult);
  const displayExpenses = roundTo2(totals.monthlyExpensesEur * periodMult);
  const expenseRatioPct =
    totals.monthlySalaryEur > 0
      ? roundTo2((totals.monthlyExpensesEur / totals.monthlySalaryEur) * 100)
      : 0;

  return (
    <section
      aria-label="Configuración de Sueldo y Gastos"
      className="space-y-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/75"
    >
      {/* Cabecera + Selector Mensual / Anual */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
            <Wallet className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Sueldo y Gastos
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Define tu capacidad real de ahorro
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Periodicidad de sueldo y gastos"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
        >
          <button
            type="button"
            onClick={() => handleChangePeriodView('monthly')}
            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-all ${
              !isAnnual
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Mensual
          </button>
          <button
            type="button"
            onClick={() => handleChangePeriodView('annual')}
            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-all ${
              isAnnual
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Anual
          </button>
        </div>
      </div>

      {/* Bloque SUELDO */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="cashflow-salary-input"
            className="text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Sueldo neto ({periodSuffix})
          </label>
          <div className="relative">
            <input
              id="cashflow-salary-input"
              type="number"
              min={0}
              step={isAnnual ? 500 : 50}
              value={displaySalary}
              onChange={(e) => handleSalaryDisplayChange(Number(e.target.value))}
              className="tabular-nums-pro w-28 rounded-lg border border-slate-300 bg-white py-1 pr-6 pl-2 text-right text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
              €
            </span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={salarySliderMaxDisplay}
          step={isAnnual ? 600 : 50}
          value={Math.min(displaySalary, salarySliderMaxDisplay)}
          aria-label="Deslizador de sueldo neto"
          onChange={(e) => handleSalaryDisplayChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-emerald-500 dark:bg-slate-800"
        />
      </div>

      {/* Bloque GASTOS (nunca supera el sueldo) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="cashflow-expenses-input"
              className="text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Gastos ({periodSuffix})
            </label>
            <span className="tabular-nums-pro rounded bg-slate-100 px-1.5 py-0 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              {expenseRatioPct}%
            </span>
          </div>

          <div className="relative">
            <input
              id="cashflow-expenses-input"
              type="number"
              min={0}
              max={displaySalary}
              step={isAnnual ? 200 : 25}
              value={displayExpenses}
              onChange={(e) =>
                handleTotalExpensesDisplayChange(Number(e.target.value))
              }
              className="tabular-nums-pro w-28 rounded-lg border border-slate-300 bg-white py-1 pr-6 pl-2 text-right text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
              €
            </span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(1, displaySalary)}
          step={isAnnual ? 120 : 10}
          disabled={displaySalary <= 0}
          value={Math.min(displayExpenses, displaySalary)}
          aria-label="Deslizador de gastos totales"
          onChange={(e) =>
            handleTotalExpensesDisplayChange(Number(e.target.value))
          }
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-amber-500 disabled:opacity-40 dark:bg-slate-800"
        />

        <button
          type="button"
          onClick={() => setExpensesExpanded((prev) => !prev)}
          aria-expanded={expensesExpanded}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-300 dark:hover:text-indigo-200"
        >
          {expensesExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          <span>
            Personalizar partidas de gasto ({cashflow.expenses.length})
          </span>
        </button>

        {expensesExpanded && (
          <div className="mt-1.5 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="space-y-2">
              {cashflow.expenses.map((item) => {
                const itemDisplay = roundTo2(item.monthlyAmountEur * periodMult);
                const othersMonthly = cashflow.expenses
                  .filter((e) => e.id !== item.id)
                  .reduce((s, e) => s + Math.max(0, e.monthlyAmountEur), 0);
                const itemMaxDisplay = roundTo2(
                  Math.max(0, totals.monthlySalaryEur - othersMonthly) *
                    periodMult,
                );

                return (
                  <div
                    key={item.id}
                    className="space-y-1 rounded-lg border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={item.name}
                        maxLength={40}
                        aria-label="Nombre de partida de gasto"
                        onChange={(e) =>
                          handleExpenseItemNameChange(item.id, e.target.value)
                        }
                        className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-medium text-slate-800 hover:border-slate-200 focus:border-indigo-500 focus:bg-white focus:outline-none dark:text-slate-100 dark:hover:border-slate-700 dark:focus:bg-slate-950"
                      />

                      <div className="relative shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={itemMaxDisplay}
                          step={isAnnual ? 100 : 10}
                          value={itemDisplay}
                          aria-label={`Importe para ${item.name}`}
                          onChange={(e) =>
                            handleExpenseItemAmountChange(
                              item.id,
                              Number(e.target.value),
                            )
                          }
                          className="tabular-nums-pro w-22 rounded-md border border-slate-300 bg-white py-0.5 pr-5 pl-1.5 text-right text-[11px] font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                          €
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteExpenseItem(item.id)}
                        disabled={cashflow.expenses.length <= 1}
                        title="Eliminar partida"
                        aria-label={`Eliminar ${item.name}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, itemMaxDisplay)}
                      step={isAnnual ? 60 : 5}
                      disabled={itemMaxDisplay <= 0}
                      value={Math.min(itemDisplay, itemMaxDisplay)}
                      aria-label={`Deslizador de ${item.name}`}
                      onChange={(e) =>
                        handleExpenseItemAmountChange(
                          item.id,
                          Number(e.target.value),
                        )
                      }
                      className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-amber-500 disabled:opacity-35 dark:bg-slate-800"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 pt-1">
              <input
                type="text"
                value={newExpenseName}
                maxLength={40}
                placeholder="Nueva partida (ej. Alquiler, Ocio...)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExpenseItem();
                  }
                }}
                onChange={(e) => setNewExpenseName(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAddExpenseItem}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
              >
                <Plus className="h-3 w-3" />
                <span>Añadir</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Fin de cobro de sueldo (guardado con fecha exacta fija en el calendario) */}
      <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700 select-none dark:text-slate-200">
            <input
              type="checkbox"
              checked={effectiveSalaryEndDate !== null}
              onChange={(e) =>
                updateCashflow({
                  salaryEndDate: e.target.checked
                    ? addYearsToDateKey(todayKey, 30)
                    : null,
                  salaryEndYears: null,
                })
              }
              className="h-3.5 w-3.5 rounded accent-indigo-600"
            />
            <Clock className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span>Dejar de cobrar sueldo el</span>
          </label>

          {effectiveSalaryEndDate ? (
            <span className="tabular-nums-pro rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
              {salaryRemainingLabel}
            </span>
          ) : (
            <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
              Todo el horizonte (∞)
            </span>
          )}
        </div>

        {effectiveSalaryEndDate && (
          <input
            type="date"
            value={effectiveSalaryEndDate}
            aria-label="Fecha exacta en la que se deja de cobrar sueldo"
            onChange={(e) => {
              const nextDate = e.target.value;
              if (isValidDateKey(nextDate)) {
                updateCashflow({
                  salaryEndDate: nextDate,
                  salaryEndYears: null,
                });
              }
            }}
            className="tabular-nums-pro w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        )}
      </div>

      {/* Toggles de inflación (ambos ON por defecto) */}
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        <label
          className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors select-none ${
            cashflow.salaryTracksInflation
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              : 'border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400'
          }`}
        >
          <input
            type="checkbox"
            checked={cashflow.salaryTracksInflation}
            onChange={(e) =>
              updateCashflow({ salaryTracksInflation: e.target.checked })
            }
            className="h-3.5 w-3.5 rounded accent-emerald-600"
          />
          <Flame className="h-3 w-3 shrink-0" />
          <span className="truncate">Sueldo + inflación</span>
        </label>

        <label
          className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors select-none ${
            cashflow.expensesTrackInflation
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              : 'border-slate-200 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400'
          }`}
        >
          <input
            type="checkbox"
            checked={cashflow.expensesTrackInflation}
            onChange={(e) =>
              updateCashflow({ expensesTrackInflation: e.target.checked })
            }
            className="h-3.5 w-3.5 rounded accent-amber-500"
          />
          <Flame className="h-3 w-3 shrink-0" />
          <span className="truncate">Gastos + inflación</span>
        </label>
      </div>

      {/* Resultado clave: INVERTIBLE */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            Invertible:
          </span>
          <div className="tabular-nums-pro text-right">
            <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
              {formatEur(totals.monthlyInvertibleEur, privacyMode)}/mes
            </span>
            <span className="mx-1.5 text-emerald-500/60">·</span>
            <span className="text-xs font-semibold text-emerald-700/90 dark:text-emerald-200/90">
              {formatEur(totals.annualInvertibleEur, privacyMode)}/año
            </span>
          </div>
        </div>
        <p className="mt-0.5 text-[10px] text-emerald-800/75 dark:text-emerald-200/75">
          El excedente no invertido se acumula en <strong>Efectivo (0%)</strong>
          {totals.routedSalaryPct > 0
            ? ` salvo el ${totals.routedSalaryPct}% desviado a tus cuentas.`
            : '.'}
        </p>
      </div>

      {/* Desvío opcional de % del sueldo a cuenta corriente o remunerada */}
      <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setRoutingExpanded((prev) => !prev)}
          aria-expanded={routingExpanded}
          className="flex w-full items-center justify-between text-left text-[11px] font-semibold text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300"
        >
          <span className="inline-flex items-center gap-1.5">
            <Landmark className="h-3.5 w-3.5 text-cyan-500" />
            <span>
              Desviar % del sueldo a cuentas ({cashflow.salaryRouting.length})
            </span>
          </span>
          {routingExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        {routingExpanded && (
          <div className="mt-2 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
              El porcentaje que no asignes se quedará en la bolsa{' '}
              <strong>Efectivo (Sueldo · 0%)</strong>.
            </p>

            {cashflow.salaryRouting.length > 0 && (
              <div className="space-y-1.5">
                {cashflow.salaryRouting.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                        {rule.targetAccountName}
                      </p>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500">
                        {rule.targetCategory === 'remunerated_account'
                          ? `Remunerada${
                              rule.customAnnualReturnPct !== undefined
                                ? ` · ${rule.customAnnualReturnPct}%`
                                : ' · BCE'
                            }`
                          : 'Cuenta corriente · 0%'}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <div className="relative">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          value={rule.percentOfSalary}
                          aria-label={`Porcentaje del sueldo a ${rule.targetAccountName}`}
                          onChange={(e) =>
                            handleUpdateRoutingPct(
                              rule.id,
                              Number(e.target.value),
                            )
                          }
                          className="tabular-nums-pro w-16 rounded-md border border-slate-300 bg-white py-0.5 pr-4 pl-1.5 text-right text-[11px] font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                          %
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteRoutingRule(rule.id)}
                        aria-label={`Quitar desvío a ${rule.targetAccountName}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5 border-t border-slate-200/80 pt-2 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <select
                  value={routeTargetSelection}
                  onChange={(e) => setRouteTargetSelection(e.target.value)}
                  aria-label="Seleccionar cuenta destino del sueldo"
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {existingCashHoldings.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} (en cartera)
                    </option>
                  ))}
                  <option value="__new_rem__">
                    + Nueva cuenta remunerada
                  </option>
                  <option value="__new_non_rem__">
                    + Nueva cuenta corriente (0%)
                  </option>
                </select>

                <div className="relative w-16 shrink-0">
                  <input
                    type="number"
                    min={1}
                    max={Math.max(0, 100 - totals.routedSalaryPct)}
                    value={newRoutePct}
                    onChange={(e) => setNewRoutePct(e.target.value)}
                    aria-label="Porcentaje del sueldo a desviar"
                    className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white py-1 pr-4 pl-1.5 text-right text-[11px] font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                    %
                  </span>
                </div>
              </div>

              {(routeTargetSelection === '__new_rem__' ||
                routeTargetSelection === '__new_non_rem__') && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newRouteAccountName}
                    maxLength={40}
                    placeholder={
                      routeTargetSelection === '__new_rem__'
                        ? 'Nombre (ej. Trade Republic)'
                        : 'Nombre (ej. Cuenta Nómina)'
                    }
                    onChange={(e) => setNewRouteAccountName(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />

                  {routeTargetSelection === '__new_rem__' && (
                    <div className="relative w-16 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={0.1}
                        value={newRouteReturnPct}
                        onChange={(e) => setNewRouteReturnPct(e.target.value)}
                        aria-label="TAE anual de la nueva cuenta remunerada"
                        className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white py-1 pr-4 pl-1.5 text-right text-[11px] font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                        %
                      </span>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={totals.routedSalaryPct >= 100}
                onClick={handleAddRoutingRule}
                className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 hover:bg-cyan-500/20 disabled:opacity-40 dark:text-cyan-300"
              >
                <Plus className="h-3 w-3" />
                <span>Añadir desvío de sueldo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}