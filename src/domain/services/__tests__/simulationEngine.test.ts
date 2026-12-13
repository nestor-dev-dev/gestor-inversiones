import { describe, expect, it } from 'vitest';
import { BASELINE_RETURNS_DATABASE } from '../../../data/historical/baselineReturns';
import type { PortfolioHolding } from '../../models/asset';
import type { PortfolioCheckpoint } from '../../models/checkpoint';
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
    expect(computeMarginalCapitalGainsTax(10000, 0, 'spain_brackets')).toBeCloseTo(
      1980,
      2,
    );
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
    expect(resolved['op-1'].isOpenEnded).toBe(false);
    expect(resolved['op-1'].status).toBe('active');
    expect(resolved['op-2'].startDate).toBe('2036-12-13');
    expect(resolved['op-2'].endDate).toBe('2056-12-13');
    expect(resolved['op-2'].status).toBe('upcoming');
    expect(computeMinRequiredHorizonYears(ops, '2026-12-13')).toBe(30);
  });

  it('marca como infinita (∞) una operación abierta con Próxima operación sin bloquear el horizonte mínimo (1 año)', () => {
    const openOps: FutureOperation[] = [
      {
        id: 'op-inf',
        name: 'Aporte continuo',
        frequency: 'monthly',
        kind: 'buy',
        start: { mode: 'exact', exactDate: '2026-12-14' },
        end: { mode: 'next_operation' },
        adjustForInflation: true,
        lines: [
          {
            id: 'l-inf',
            assetId: 'h-acwi',
            assetName: 'ACWI',
            category: 'equity_funds',
            amountEur: 500,
          },
        ],
      },
    ];

    const resolvedOpen = resolveAllOperationWindows(openOps, '2026-12-14', 5);
    expect(resolvedOpen['op-inf'].isOpenEnded).toBe(true);
    expect(resolvedOpen['op-inf'].status).toBe('active');
    expect(computeMinRequiredHorizonYears(openOps, '2026-12-14')).toBe(1);

    // Al añadir otra operación en 2036, la infinita se cierra automáticamente en esa fecha
    const closedOps: FutureOperation[] = [
      ...openOps,
      {
        id: 'op-next',
        name: 'Cambio fase',
        frequency: 'once',
        kind: 'expense',
        start: { mode: 'exact', exactDate: '2036-12-14' },
        adjustForInflation: false,
        lines: [],
        expenseAmountEur: 1000,
      },
    ];
    const resolvedClosed = resolveAllOperationWindows(closedOps, '2026-12-14', 50);
    expect(resolvedClosed['op-inf'].isOpenEnded).toBe(false);
    expect(resolvedClosed['op-inf'].endDate).toBe('2036-12-14');
  });

  it('mantiene fechas exactas fijas al avanzar el calendario (se acerca con el tiempo) y marca activas / finalizadas', () => {
    const ops: FutureOperation[] = [
      {
        id: 'op-past-done',
        name: 'Aporte antiguo',
        frequency: 'monthly',
        kind: 'buy',
        start: { mode: 'exact', exactDate: '2020-01-01' },
        end: { mode: 'exact', exactDate: '2025-12-14' },
        adjustForInflation: false,
        lines: [],
      },
      {
        id: 'op-active-now',
        name: 'Etapa en curso',
        frequency: 'monthly',
        kind: 'buy',
        start: { mode: 'exact', exactDate: '2026-12-14' },
        end: { mode: 'exact', exactDate: '2036-12-14' },
        adjustForInflation: false,
        lines: [],
      },
    ];

    // En 2026 faltan 10 años; 1 año después (2027) faltan exactamente 9 años y sigue Activa
    const in2026 = resolveAllOperationWindows(ops, '2026-12-14', 20);
    const in2027 = resolveAllOperationWindows(ops, '2027-12-14', 20);

    expect(in2026['op-past-done'].status).toBe('completed');
    expect(in2026['op-active-now'].status).toBe('active');
    expect(in2026['op-active-now'].remainingYears).toBe(10);

    expect(in2027['op-active-now'].status).toBe('active');
    expect(in2027['op-active-now'].startDate).toBe('2026-12-14');
    expect(in2027['op-active-now'].remainingYears).toBe(9);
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
        expectedAnnualReturnPct: 100,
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
      taxConfig: { country: 'ES', scale: 'ahorro', custom: null },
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
          taxOverride: 'auto',
          amountBasis: 'gross',
          lines: [
            {
              id: 'ls-1',
              assetId: 'h-acwi',
              assetName: 'ACWI',
              category: 'equity_funds',
              amountEur: 25000,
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
      inflationRatePct: 0,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    expect(result.hasAnyDeficit).toBe(false);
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
      inflationRatePct: 0,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    expect(result.hasAnyDeficit).toBe(true);
    expect(result.deficits[0]?.shortfallEur).toBe(3000);
  });

  it('detiene el sueldo al llegar a salaryEndDate exacta y refleja el último checkpoint en Hoy', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 500, // stale holding
        expectedAnnualReturnPct: 0,
      }),
    ];

    const checkpoints: PortfolioCheckpoint[] = [
      {
        id: 'cp-latest',
        date: '2026-10-01',
        updatedAt: '2026-10-01T12:00:00.000Z',
        source: 'manual',
        holdings: [
          {
            holdingId: 'h-acwi',
            category: 'equity_funds',
            name: 'ACWI',
            amountEur: 1200,
          },
        ],
        totalEur: 1200,
      },
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const plan: SimulationPlan = {
      horizonYears: 3,
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 2000,
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
        salaryTracksInflation: false,
        expensesTrackInflation: false,
        salaryEndDate: '2028-12-13', // 2 años exactos desde 2026-12-13
      },
      operations: [],
    };

    const result = buildSimulatedTimelineProjection({
      checkpoints,
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-acwi']),
      simulationPlan: plan,
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: false,
      inflationRatePct: 0,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    // Hoy toma el saldo del último checkpoint (1.200 €)
    expect(result.todayTotalEur).toBe(1200);
    expect(result.hasAnyDeficit).toBe(false);
    const cashSeries = result.assetSeries.find(
      (s) => s.holdingId === SALARY_CASH_ID,
    );
    expect(cashSeries?.finalValueEur).toBe(12000);
  });

  it('en jubilación con retirada proporcional NETA: efectivo nunca llega a 0 € y la curva se aplana estrictamente', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 50000,
        expectedAnnualReturnPct: 8,
      }),
      createHolding({
        id: 'h-tr',
        category: 'remunerated_account',
        name: 'Trade Republic',
        amountEur: 10000,
        expectedAnnualReturnPct: 2,
        taxTreatment: 'retencion_origen',
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: true, inflationRatePct: 2.5 },
    );

    const plan: SimulationPlan = {
      horizonYears: 40,
      taxConfig: { country: 'ES', scale: 'ahorro', custom: null },
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 2500,
        expenses: [{ id: 'e1', name: 'Vida', monthlyAmountEur: 1500 }],
        salaryTracksInflation: true,
        expensesTrackInflation: true,
        salaryEndYears: 20,
        salaryRouting: [
          {
            id: 'r1',
            targetAccountId: 'h-tr',
            targetAccountName: 'Trade Republic',
            targetCategory: 'remunerated_account',
            percentOfSalary: 4,
            customAnnualReturnPct: 2,
          },
        ],
      },
      operations: [
        {
          id: 'buy-phase',
          name: 'Aporte 20a',
          frequency: 'monthly',
          kind: 'buy',
          start: { mode: 'relative_years', relativeYears: 0 },
          end: { mode: 'relative_years', relativeYears: 20 },
          adjustForInflation: true,
          lines: [
            {
              id: 'l-buy',
              assetId: 'h-acwi',
              assetName: 'ACWI',
              category: 'equity_funds',
              amountEur: 900,
            },
          ],
        },
        {
          id: 'retire-net',
          name: 'Jubilación Neta Proporcional',
          frequency: 'monthly',
          kind: 'sell',
          start: { mode: 'relative_years', relativeYears: 20 },
          end: { mode: 'relative_years', relativeYears: 40 },
          adjustForInflation: true,
          taxOverride: 'auto',
          sellAllocationMode: 'proportional',
          amountBasis: 'net',
          totalAmountEur: 1500,
          lines: [],
          cashAccount: {
            accountId: 'h-tr',
            accountName: 'Trade Republic',
            category: 'remunerated_account',
          },
        },
      ],
    };

    const result = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-acwi', 'h-tr']),
      simulationPlan: plan,
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: true,
      inflationRatePct: 2.5,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    expect(result.hasAnyDeficit).toBe(false);
    expect(result.totalTaxesPaidEur).toBeGreaterThan(10000);
    const trSeries = result.assetSeries.find((s) => s.holdingId === 'h-tr');
    expect(trSeries?.finalValueEur).toBeGreaterThan(10000);

    const valAtYear = (yr: number) => {
      const targetDate = `${2026 + yr}-12-13`;
      const idx = result.timeline.findIndex((t) => t.date === targetDate);
      return result.totalPoints[idx]?.[1] ?? 0;
    };
    const v19 = valAtYear(19);
    const v20 = valAtYear(20);
    const v21 = valAtYear(21);
    const growthBeforeRetire = (v20 - v19) / v19;
    const growthAfterRetire = (v21 - v20) / v20;

    expect(v20).toBeGreaterThan(v19);
    expect(growthAfterRetire).toBeLessThan(growthBeforeRetire);

    const saleMetric = result.saleMetricsByOpId['retire-net'];
    expect(saleMetric.monthlyNetAmountEur).toBeCloseTo(1500, 0);
    expect(saleMetric.monthlyAmountEur).toBeGreaterThan(1500);
  });

  it('excluye de la simulación las inversiones desmarcadas (cero dinero fantasma)', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 10000,
        expectedAnnualReturnPct: 6,
      }),
      createHolding({
        id: 'h-btc',
        category: 'crypto',
        name: 'Bitcoin',
        amountEur: 50000,
        expectedAnnualReturnPct: 80,
        taxTreatment: 'no_traspasable',
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const plan: SimulationPlan = {
      horizonYears: 10,
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 1000,
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
      },
      operations: [
        {
          id: 'sell-btc-and-acwi',
          name: 'Venta anual',
          frequency: 'annual',
          kind: 'sell',
          start: { mode: 'relative_years', relativeYears: 2 },
          end: { mode: 'relative_years', relativeYears: 10 },
          adjustForInflation: false,
          taxOverride: 'exempt',
          sellAllocationMode: 'custom',
          amountBasis: 'gross',
          lines: [
            {
              id: 'l-btc',
              assetId: 'h-btc',
              assetName: 'Bitcoin',
              category: 'crypto',
              amountEur: 20000,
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
      inflationRatePct: 0,
      todayDateKey: '2026-12-13',
      includeSalaryCashBucket: true,
    });

    const cashSeries = result.assetSeries.find(
      (s) => s.holdingId === SALARY_CASH_ID,
    );
    expect(cashSeries?.finalValueEur).toBe(0);
  });

  it('autodetecta traspaso exento (0 €) entre fondos en España frente a tributación en Alemania', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-ndq',
        category: 'equity_funds',
        name: 'Nasdaq FI',
        amountEur: 10000,
        expectedAnnualReturnPct: 100,
        taxTreatment: 'traspasable',
      }),
      createHolding({
        id: 'h-acwi',
        category: 'equity_funds',
        name: 'ACWI FI',
        amountEur: 0,
        expectedAnnualReturnPct: 0,
        taxTreatment: 'traspasable',
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const makeTransferPlan = (country: string): SimulationPlan => ({
      horizonYears: 2,
      taxConfig: { country, scale: null, custom: null },
      cashflow: {
        ...DEFAULT_CASHFLOW_CONFIG,
        monthlySalaryEur: 1000,
        expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
      },
      operations: [
        {
          id: 'tr-1',
          name: 'Traspaso Nasdaq -> ACWI',
          frequency: 'once',
          kind: 'transfer',
          start: { mode: 'relative_years', relativeYears: 1 },
          adjustForInflation: false,
          taxOverride: 'auto',
          sourceAsset: {
            id: 'src',
            assetId: 'h-ndq',
            assetName: 'Nasdaq FI',
            category: 'equity_funds',
            taxTreatment: 'traspasable',
            amountEur: 20000,
          },
          lines: [
            {
              id: 'dst',
              assetId: 'h-acwi',
              assetName: 'ACWI FI',
              category: 'equity_funds',
              taxTreatment: 'traspasable',
              amountEur: 20000,
            },
          ],
        },
      ],
    });

    const esResult = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-ndq', 'h-acwi']),
      simulationPlan: makeTransferPlan('ES'),
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: false,
      inflationRatePct: 0,
      todayDateKey: '2026-12-13',
    });
    expect(esResult.totalTaxesPaidEur).toBe(0);

    const deResult = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-ndq', 'h-acwi']),
      simulationPlan: makeTransferPlan('DE'),
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: false,
      inflationRatePct: 0,
      todayDateKey: '2026-12-13',
    });
    expect(deResult.totalTaxesPaidEur).toBeCloseTo(2373.75, 0);
  });

  it('indexa los tramos fiscales a la inflación en la jubilación (0% progresividad en frío)', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'h-acwi',
        name: 'ACWI',
        amountEur: 100000,
        expectedAnnualReturnPct: 10,
      }),
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: true, inflationRatePct: 2.5 },
    );

    const result = buildSimulatedTimelineProjection({
      checkpoints: [],
      performances: perfSummary.items,
      enabledHoldingIds: new Set(['h-acwi']),
      simulationPlan: {
        horizonYears: 31,
        taxConfig: { country: 'ES', scale: 'ahorro', custom: null },
        cashflow: {
          ...DEFAULT_CASHFLOW_CONFIG,
          monthlySalaryEur: 1000,
          expenses: [{ id: 'e1', name: 'Básicos', monthlyAmountEur: 1000 }],
        },
        operations: [
          {
            id: 'sell-y30',
            name: 'Retirada año 30',
            frequency: 'once',
            kind: 'sell',
            start: { mode: 'relative_years', relativeYears: 30 },
            adjustForInflation: true,
            taxOverride: 'auto',
            sellAllocationMode: 'proportional',
            amountBasis: 'net',
            totalAmountEur: 5000,
            lines: [],
            cashAccount: {
              accountId: SALARY_CASH_ID,
              accountName: 'Efectivo',
              category: 'non_remunerated_account',
            },
          },
        ],
      },
      database: BASELINE_RETURNS_DATABASE,
      yearRange: { startYear: 2020, endYear: 2025 },
      applyFees: false,
      applyInflation: true,
      inflationRatePct: 2.5,
      todayDateKey: '2026-12-13',
    });

    const metric = result.saleMetricsByOpId['sell-y30'];
    const effectiveTaxOnGross =
      (metric.annualAmountEur - metric.annualNetAmountEur) /
      metric.annualAmountEur;
    expect(effectiveTaxOnGross).toBeLessThan(0.195);
    expect(metric.annualNetAmountEur).toBeCloseTo(5000, 0);
  });
});