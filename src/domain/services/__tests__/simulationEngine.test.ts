import { describe, expect, it } from 'vitest';
import { BASELINE_RETURNS_DATABASE } from '../../../data/historical/baselineReturns';
import type { PortfolioHolding } from '../../models/asset';
import {
  DEFAULT_CASHFLOW_CONFIG,
  SALARY_CASH_ID,
  type CashflowConfig,
  type FutureOperation,
  type SimulationPlan,
} from '../../models/simulation';
import { evaluatePortfolioHistoricalPerformance } from '../historicalCalculator';
import {
  buildSimulatedTimelineProjection,
  buildTimelineLayoutLanes,
  computeCashflowTotals,
  computeMarginalCapitalGainsTax,
  computeMinRequiredHorizonYears,
  interpolateWithdrawalColor,
  resolveAllOperationWindows,
  validatePeriodicBuyBudget,
} from '../simulationEngine';

function createHolding(
  overrides: Partial<PortfolioHolding>,
): PortfolioHolding {
  return {
    id: 'h-acwi',
    category: 'equity_funds',
    name: 'Fondo Global ACWI',
    isCustom: false,
    amountEur: 10000,
    expectedAnnualReturnPct: 8,
    taxTreatment: 'traspasable',
    platform: 'MyInvestor',
    platformRegion: 'es',
    updatedAt: '2026-12-13T00:00:00.000Z',
    ...overrides,
  };
}

describe('simulationEngine', () => {
  it('calcula sueldo, gastos acotados al sueldo e invertible mensual/anual', () => {
    const cf: CashflowConfig = {
      ...DEFAULT_CASHFLOW_CONFIG,
      monthlySalaryEur: 2000,
      expenses: [
        { id: 'e1', name: 'Básicos', monthlyAmountEur: 1200 },
        { id: 'e2', name: 'Ocio', monthlyAmountEur: 1500 },
      ],
    };

    const totals = computeCashflowTotals(cf);
    expect(totals.monthlyExpensesEur).toBe(2000);
    expect(totals.monthlyInvertibleEur).toBe(0);
    expect(totals.annualInvertibleEur).toBe(0);
  });

  it('interpola de forma continua el degradado RGB de retirada anual (3% -> 4% -> 5%)', () => {
    const at25 = interpolateWithdrawalColor(2.5);
    const at30 = interpolateWithdrawalColor(3.0);
    const at38 = interpolateWithdrawalColor(3.8);
    const at45 = interpolateWithdrawalColor(4.5);
    const at55 = interpolateWithdrawalColor(5.5);

    expect(at25.severity).toBe('excellent');
    expect(at30.rgbColor).toBe('rgb(34, 197, 94)');
    expect(at38.rgbColor).toBe('rgb(194, 183, 25)');
    expect(at38.severity).toBe('moderate');
    expect(at45.severity).toBe('caution');
    expect(at55.severity).toBe('danger');
    expect(at55.rgbColor).toBe('rgb(239, 68, 68)');
  });

  it('calcula tramos progresivos IRPF del ahorro España (19%–30%) y tipo fijo personalizado', () => {
    // 10.000 € de plusvalía: 6.000 * 19% (1.140 €) + 4.000 * 21% (840 €) = 1.980 €
    expect(computeMarginalCapitalGainsTax(10000, 0, 'spain_brackets')).toBeCloseTo(
      1980,
      2,
    );
    // Tipo fijo 25% sobre 10.000 € = 2.500 €
    expect(computeMarginalCapitalGainsTax(10000, 0, 'custom_flat', 25)).toBe(2500);
  });

  it('encadena operaciones con fin = Próxima operación sumando 10 años por defecto y cerrando la anterior', () => {
    const ops: FutureOperation[] = [
      {
        id: 'op-1',
        name: 'Aporte mensual fase 1',
        frequency: 'monthly',
        kind: 'buy',
        start: { mode: 'relative_years', relativeYears: 0 },
        end: { mode: 'next_operation' },
        adjustForInflation: true,
        lines: [
          {
            id: 'l-1',
            assetId: 'h-acwi',
            assetName: 'ACWI',
            category: 'equity_funds',
            amountEur: 500,
          },
        ],
      },
      {
        id: 'op-2',
        name: 'Jubilación fase 2',
        frequency: 'monthly',
        kind: 'sell',
        start: { mode: 'last_operation' },
        end: { mode: 'relative_years', relativeYears: 30 },
        adjustForInflation: true,
        lines: [
          {
            id: 'l-2',
            assetId: 'h-acwi',
            assetName: 'ACWI',
            category: 'equity_funds',
            amountEur: 1200,
          },
        ],
      },
    ];

    const resolved = resolveAllOperationWindows(ops, '2026-12-13', 50);

    expect(resolved['op-1'].startDate).toBe('2026-12-13');
    expect(resolved['op-1'].endDate).toBe('2036-12-13');
    expect(resolved['op-2'].startDate).toBe('2036-12-13');
    expect(resolved['op-2'].endDate).toBe('2056-12-13');
    expect(computeMinRequiredHorizonYears(ops, '2026-12-13')).toBe(30);
  });

  it('valida que las compras periódicas simultáneas no superen lo invertible', () => {
    const cf: CashflowConfig = {
      ...DEFAULT_CASHFLOW_CONFIG,
      monthlySalaryEur: 2000,
      expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1200 }],
    };

    const ops: FutureOperation[] = [
      {
        id: 'buy-1',
        name: 'Compra 1',
        frequency: 'monthly',
        kind: 'buy',
        start: { mode: 'relative_years', relativeYears: 0 },
        end: { mode: 'relative_years', relativeYears: 10 },
        adjustForInflation: false,
        lines: [
          {
            id: 'l1',
            assetId: 'h-acwi',
            assetName: 'ACWI',
            category: 'equity_funds',
            amountEur: 600,
          },
        ],
      },
      {
        id: 'buy-2',
        name: 'Compra 2 simultánea',
        frequency: 'annual',
        kind: 'buy',
        start: { mode: 'relative_years', relativeYears: 2 },
        end: { mode: 'relative_years', relativeYears: 5 },
        adjustForInflation: false,
        lines: [
          {
            id: 'l2',
            assetId: 'h-acwi',
            assetName: 'ACWI',
            category: 'equity_funds',
            amountEur: 3600,
          },
        ],
      },
    ];

    const check = validatePeriodicBuyBudget(ops, cf, '2026-12-13', 20);
    expect(check.ok).toBe(false);
    expect(check.peakMonthlyBuyEur).toBe(900);
    expect(check.excessEur).toBe(100);
  });

  it('asigna carriles paralelos en el Gantt vertical cuando dos operaciones se solapan', () => {
    const ops: FutureOperation[] = [
      {
        id: 'a',
        name: 'Compra 20a',
        frequency: 'monthly',
        kind: 'buy',
        start: { mode: 'relative_years', relativeYears: 0 },
        end: { mode: 'relative_years', relativeYears: 20 },
        adjustForInflation: false,
        lines: [],
      },
      {
        id: 'b',
        name: 'Hipoteca 15a',
        frequency: 'monthly',
        kind: 'expense',
        start: { mode: 'relative_years', relativeYears: 5 },
        end: { mode: 'relative_years', relativeYears: 20 },
        adjustForInflation: false,
        lines: [],
        expenseAmountEur: 500,
      },
    ];

    const resolved = resolveAllOperationWindows(ops, '2026-12-13', 30);
    const layout = buildTimelineLayoutLanes(ops, resolved, 30);

    expect(layout).toHaveLength(2);
    expect(layout[0].lane).toBe(0);
    expect(layout[1].lane).toBe(1);
    expect(layout[0].totalLanesInCluster).toBe(2);
    expect(layout[0].heightPct).toBeGreaterThan(layout[1].heightPct);
  });

  it('aplica impuestos solo sobre plusvalías en ventas y solo marca en rojo si el efectivo total llega a 0 €', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 10000,
        expectedAnnualReturnPct: 100, // En 1 año pasa de 10.000 € a 20.000 € (+10.000 € plusvalía)
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const plan: SimulationPlan = {
      horizonYears: 5,
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 1000,
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
      },
      operations: [
        {
          id: 'sell-all',
          name: 'Venta total año 1',
          frequency: 'once',
          kind: 'sell',
          start: { mode: 'relative_years', relativeYears: 1 },
          adjustForInflation: false,
          applyTaxes: true,
          taxMode: 'spain_brackets',
          lines: [
            {
              id: 'ls-1',
              assetId: 'h-acwi',
              assetName: 'ACWI',
              category: 'equity_funds',
              amountEur: 25000, // Pide más que los 20k disponibles -> vende solo 20k, NO salta rojo porque hay efectivo
            },
          ],
          cashAccount: {
            accountId: SALARY_CASH_ID,
            accountName: 'Efectivo',
            category: 'non_remunerated_account',
          },
        },
      ],
    };

    const result = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-acwi']),
      simulationPlan: plan,
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: false,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    // No salta rojo porque el efectivo recibido es 18.020 € (> 0 €)
    expect(result.hasAnyDeficit).toBe(false);
    // Impuestos IRPF sobre 10.000 € de plusvalía = 1.980 € -> quedan 18.020 € netos
    expect(result.totalTaxesPaidEur).toBeCloseTo(1980, 0);
    const cashSeries = result.assetSeries.find(
      (s) => s.holdingId === SALARY_CASH_ID,
    );
    expect(cashSeries?.finalValueEur).toBeCloseTo(18020, 0);
  });

  it('marca en rojo cuando un gasto agota por completo la suma de todo el efectivo (total = 0 €)', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-cash',
        category: 'non_remunerated_account',
        name: 'Cuenta Corriente',
        amountEur: 2000,
        expectedAnnualReturnPct: 0,
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const plan: SimulationPlan = {
      horizonYears: 5,
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 1000,
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
      },
      operations: [
        {
          id: 'exp-big',
          name: 'Gasto excesivo',
          frequency: 'once',
          kind: 'expense',
          start: { mode: 'relative_years', relativeYears: 1 },
          adjustForInflation: false,
          lines: [],
          expenseAmountEur: 5000,
          cashAccount: {
            accountId: 'h-cash',
            accountName: 'Cuenta Corriente',
            category: 'non_remunerated_account',
          },
        },
      ],
    };

    const result = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-cash']),
      simulationPlan: plan,
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: false,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    expect(result.hasAnyDeficit).toBe(true);
    expect(result.deficits[0]?.shortfallEur).toBe(3000);
  });

  it('detiene el ingreso del sueldo exactamente al alcanzar salaryEndYears (jubilación)', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 0,
        expectedAnnualReturnPct: 0,
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const plan: SimulationPlan = {
      horizonYears: 5,
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 2000,
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
        salaryTracksInflation: false,
        expensesTrackInflation: false,
        salaryEndYears: 2,
      },
      operations: [],
    };

    const result = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-acwi']),
      simulationPlan: plan,
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: false,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    const cashSeries = result.assetSeries.find(
      (s) => s.holdingId === SALARY_CASH_ID,
    );
    expect(cashSeries?.finalValueEur).toBe(24000);
  });
});