import { describe, expect, it } from 'vitest';
import { BASELINE_RETURNS_DATABASE } from '../../../data/historical/baselineReturns';
import type { PortfolioHolding } from '../../models/asset';
import type { HistoricalReturnsDatabase } from '../../models/historical';
import {
  buildSeriesFreshnessSummary,
  calculateCagrFromAnnualReturns,
  calculateFutureProjection,
  calculateHistoricalStackedProjection,
  evaluatePortfolioHistoricalPerformance,
} from '../historicalCalculator';

function createHolding(
  overrides: Partial<PortfolioHolding>,
): PortfolioHolding {
  return {
    id: 'h-1',
    category: 'equity_funds',
    name: 'Fondo Test',
    isCustom: false,
    amountEur: 1000,
    taxTreatment: 'traspasable',
    platform: 'MyInvestor',
    platformRegion: 'es',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('historicalCalculator', () => {
  it('calcula CAGR compuesto real (no media aritmética) en un rango de años', () => {
    const res = calculateCagrFromAnnualReturns(
      { '2020': 100, '2021': -50 },
      { startYear: 2020, endYear: 2021 },
    );

    expect(res.cagrPct).toBe(0);
    expect(res.exactCagrPct).toBe(0);
    expect(res.totalReturnPct).toBe(0);
    expect(res.yearsCount).toBe(2);
    expect(res.isPartialRange).toBe(false);
    expect(res.yearlyPoints).toEqual([
      { year: 2020, returnPct: 100, indexValue: 200 },
      { year: 2021, returnPct: -50, indexValue: 100 },
    ]);
  });

  it('aplica comisiones (TER) y ajuste real por inflación (fórmula de Fisher)', () => {
    const netFeesOnly = calculateCagrFromAnnualReturns(
      { '2023': 10, '2024': 10 },
      { startYear: 2023, endYear: 2024 },
      0.5,
      0,
    );
    expect(netFeesOnly.cagrPct).toBe(9.45);

    // 0% nominal con 2,5% de inflación -> (1 / 1.025) - 1 = -2,44% real
    const cashReal = calculateCagrFromAnnualReturns(
      { '2023': 0, '2024': 0 },
      { startYear: 2023, endYear: 2024 },
      0,
      2.5,
    );
    expect(cashReal.cagrPct).toBe(-2.44);
  });

  it('marca rango parcial cuando el activo nace después del año de inicio', () => {
    const res = calculateCagrFromAnnualReturns(
      { '2024': 20, '2025': 20 },
      { startYear: 2020, endYear: 2025 },
    );

    expect(res.isPartialRange).toBe(true);
    expect(res.effectiveStartYear).toBe(2024);
    expect(res.effectiveEndYear).toBe(2025);
    expect(res.yearsCount).toBe(2);
    expect(res.cagrPct).toBe(20);
  });

  it('respeta overrides de comisión, inflación y rentabilidad personalizada en cuentas remuneradas', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'sp-fund',
        category: 'equity_funds',
        catalogProductId: 'eq-sp500',
        name: 'Fidelity S&P 500',
        amountEur: 5000,
        ter: 0.06,
      }),
      createHolding({
        id: 'rem-custom',
        category: 'remunerated_account',
        name: 'Cuenta Remunerada 3%',
        amountEur: 2000,
        expectedAnnualReturnPct: 3,
        taxTreatment: 'retencion_origen',
      }),
    ];

    const noFees = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const withOverrideAndInflation = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      {
        applyFees: true,
        feeOverrides: { 'sp-fund': 1.0 },
        applyInflation: true,
        inflationRatePct: 3,
      },
    );

    const remNoInf = noFees.items.find((i) => i.holding.id === 'rem-custom');
    const remWithInf = withOverrideAndInflation.items.find(
      (i) => i.holding.id === 'rem-custom',
    );
    const spNoFees = noFees.items.find((i) => i.holding.id === 'sp-fund');
    const spWithFees = withOverrideAndInflation.items.find(
      (i) => i.holding.id === 'sp-fund',
    );

    expect(remNoInf?.usesCustomReturn).toBe(true);
    expect(remNoInf?.result.cagrPct).toBe(3);
    // 3% nominal con 3% de inflación -> 0% real exacto
    expect(remWithInf?.result.cagrPct).toBe(0);
    expect(spWithFees?.terAppliedPct).toBe(1);
    expect(spWithFees?.result.cagrPct ?? 0).toBeLessThan(
      spNoFees?.result.cagrPct ?? 0,
    );
  });

  it('proyecta a 50 años ordenando de menor a mayor rentabilidad y calculando el CAGR efectivo compuesto', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'high',
        name: 'Alto Retorno',
        amountEur: 1000,
        expectedAnnualReturnPct: 10,
      }),
      createHolding({
        id: 'low',
        name: 'Bajo Retorno',
        amountEur: 1000,
        expectedAnnualReturnPct: 2,
      }),
      createHolding({
        id: 'cash-off',
        category: 'non_remunerated_account',
        name: 'Efectivo Apagado',
        amountEur: 5000,
      }),
    ];

    const evalSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const proj = calculateFutureProjection(
      evalSummary.items,
      new Set(['high', 'low']),
      { startYear: 2026, horizonYears: 50 },
    );

    expect(proj.years).toHaveLength(51);
    expect(proj.years[0]).toBe(2026);
    expect(proj.years[50]).toBe(2076);
    // Menor rentabilidad abajo (índice 0), mayor arriba (índice 1)
    expect(proj.assetSeries[0].holdingId).toBe('low');
    expect(proj.assetSeries[1].holdingId).toBe('high');
    expect(proj.initialTotalEur).toBe(2000);
    expect(proj.finalTotalEur).toBeCloseTo(
      proj.assetSeries[0].finalValueEur + proj.assetSeries[1].finalValueEur,
      1,
    );
    // 1000*1.10^50 + 1000*1.02^50 = 120082.44 -> CAGR efectivo compuesto 50a = 8.53%
    expect(proj.effectivePortfolioCagrPct).toBe(8.53);
  });

  it('genera series apiladas históricas en EUR sin deriva de redondeo', () => {
    const holdings: PortfolioHolding[] = [
      createHolding({
        id: 'a',
        name: 'Activo 10%',
        amountEur: 1000,
        expectedAnnualReturnPct: 10,
      }),
      createHolding({
        id: 'b',
        name: 'Activo 0%',
        category: 'non_remunerated_account',
        amountEur: 1000,
      }),
    ];

    const evalSummary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2024, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const histStack = calculateHistoricalStackedProjection(
      evalSummary.items,
      new Set(['a', 'b']),
      { startYear: 2024, endYear: 2025 },
    );

    expect(histStack.assetSeries[0].holdingId).toBe('b');
    expect(histStack.assetSeries[1].holdingId).toBe('a');
    // 2024: 1000 + 1100 = 2100 | 2025: 1000 + 1210 = 2210
    expect(histStack.totalValuesEur).toEqual([2100, 2210]);
    expect(histStack.effectivePortfolioCagrPct).toBe(5.12);
  });

  it('ordena las series por fecha de última actualización en el resumen de frescura', () => {
    const db: HistoricalReturnsDatabase = {
      schemaVersion: 1,
      baseCurrency: 'EUR',
      minYear: 1990,
      maxYear: 2026,
      lastUpdatedAt: '2026-12-10T00:00:00.000Z',
      series: {
        older: {
          id: 'older',
          label: 'Antigua',
          category: 'stocks',
          currency: 'EUR',
          source: 'yahoo',
          lastUpdatedAt: '2026-09-01T00:00:00.000Z',
          annualReturns: { '2024': 10, '2025': 12 },
        },
        newer: {
          id: 'newer',
          label: 'Reciente',
          category: 'equity_funds',
          currency: 'EUR',
          source: 'yahoo',
          lastUpdatedAt: '2026-12-10T00:00:00.000Z',
          annualReturns: { '2020': 5, '2025': 8 },
        },
      },
    };

    const nowMs = Date.parse('2026-12-13T00:00:00.000Z');
    const freshness = buildSeriesFreshnessSummary(db, nowMs);

    expect(freshness.totalCount).toBe(2);
    expect(freshness.freshCount).toBe(1);
    expect(freshness.staleCount).toBe(1);
    expect(freshness.items[0].id).toBe('newer');
    expect(freshness.items[1].id).toBe('older');
  });
});