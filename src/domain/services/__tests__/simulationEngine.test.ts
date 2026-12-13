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
        { id: 'e2', name: 'Ocio', monthlyAmountEur: 1500 }, // supera el sueldo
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
    // 3.8% = 20% de (34,197,94) + 80% de (234,179,8) = (194, 183, 25)
    expect(at38.rgbColor).toBe('rgb(194, 183, 25)');
    expect(at38.severity).toBe('moderate');
    expect(at45.severity).toBe('caution');
    expect(at55.severity).toBe('danger');
    expect(at55.rgbColor).toBe('rgb(239, 68, 68)');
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

    // op-1 empieza hoy y se cierra automáticamente en +10 años (inicio de op-2)
    expect(resolved['op-1'].startDate).toBe('2026-12-13');
    expect(resolved['op-1'].endDate).toBe('2036-12-13');
    expect(resolved['op-2'].startDate).toBe('2036-12-13');
    expect(resolved['op-2'].endDate).toBe('2056-12-13');

    // El horizonte mínimo obligatorio debe ser 30 años (fin de op-2)
    expect(computeMinRequiredHorizonYears(ops, '2026-12-13')).toBe(30);
  });

  it('valida que las compras periódicas simultáneas no superen lo invertible', () => {
    const cf: CashflowConfig = {
      ...DEFAULT_CASHFLOW_CONFIG,
      monthlySalaryEur: 2000,
      expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1200 }], // invertible = 800 €/mes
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
            amountEur: 3600, // 300 €/mes -> 600 + 300 = 900 > 800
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

  it('detecta déficits en rojo y los acota a 0 en el gráfico, calculando métricas de venta', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 10000,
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
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }], // invertible = 0
      },
      operations: [
        {
          id: 'sell-heavy',
          name: 'Retirada agresiva',
          frequency: 'annual',
          kind: 'sell',
          start: { mode: 'relative_years', relativeYears: 1 },
          end: { mode: 'relative_years', relativeYears: 5 },
          adjustForInflation: false,
          lines: [
            {
              id: 'ls-1',
              assetId: 'h-acwi',
              assetName: 'ACWI',
              category: 'equity_funds',
              amountEur: 6000, // 60% del patrimonio -> se agota el 2º año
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
    });

    expect(result.hasAnyDeficit).toBe(true);
    expect(result.deficits.length).toBeGreaterThan(0);
    // El valor graficado del activo nunca baja de 0
    const acwiSeries = result.assetSeries.find((s) => s.holdingId === 'h-acwi');
    expect(acwiSeries?.points.every(([, val]) => val >= 0)).toBe(true);
    // Métricas de venta calculadas con severidad 'danger' (>5%)
    const saleMetric = result.saleMetricsByOpId['sell-heavy'];
    expect(saleMetric).toBeDefined();
    expect(saleMetric.annualPortfolioPct).toBe(60);
    expect(saleMetric.rateStyle.severity).toBe('danger');
  });
});