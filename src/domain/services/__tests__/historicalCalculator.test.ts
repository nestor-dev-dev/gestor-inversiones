import { describe, expect, it } from 'vitest';
import { BASELINE_RETURNS_DATABASE } from '../../../data/historical/baselineReturns';
import type { PortfolioHolding } from '../../models/asset';
import type { HistoricalReturnsDatabase } from '../../models/historical';
import {
  buildSeriesFreshnessSummary,
  calculateCagrFromAnnualReturns,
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
    // +100% y luego -50% deja el capital exactamente igual (0% compuesto, no +25%)
    const res = calculateCagrFromAnnualReturns(
      { '2020': 100, '2021': -50 },
      { startYear: 2020, endYear: 2021 },
    );

    expect(res.cagrPct).toBe(0);
    expect(res.totalReturnPct).toBe(0);
    expect(res.yearsCount).toBe(2);
    expect(res.isPartialRange).toBe(false);
    expect(res.yearlyPoints).toEqual([
      { year: 2020, returnPct: 100, indexValue: 200 },
      { year: 2021, returnPct: -50, indexValue: 100 },
    ]);
  });

  it('aplica el arrastre anual del TER correctamente', () => {
    const res = calculateCagrFromAnnualReturns(
      { '2023': 10, '2024': 10 },
      { startYear: 2023, endYear: 2024 },
      0.5,
    );

    // (1.10 * 0.995) - 1 = 0.0945 -> 9.45%
    expect(res.cagrPct).toBe(9.45);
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

  it('unifica fondos/ETFs del S&P 500, cuentas al 0% y respeta rentabilidades manuales', () => {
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
        id: 'sp-etf',
        category: 'etfs',
        catalogProductId: 'etf-sp500',
        name: 'iShares Core S&P 500 ETF',
        amountEur: 5000,
        ter: 0.07,
        taxTreatment: 'no_traspasable',
      }),
      createHolding({
        id: 'cash-0',
        category: 'non_remunerated_account',
        name: 'Cuenta Corriente',
        amountEur: 2000,
        taxTreatment: 'exento_o_na',
      }),
      createHolding({
        id: 'custom-1',
        category: 'other',
        name: 'Proyecto Privado',
        isCustom: true,
        amountEur: 1000,
        expectedAnnualReturnPct: 8,
        taxTreatment: 'no_traspasable',
      }),
    ];

    const summary = evaluatePortfolioHistoricalPerformance(
      holdings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
    );

    const fund = summary.items.find((i) => i.holding.id === 'sp-fund');
    const etf = summary.items.find((i) => i.holding.id === 'sp-etf');
    const cash = summary.items.find((i) => i.holding.id === 'cash-0');
    const custom = summary.items.find((i) => i.holding.id === 'custom-1');

    expect(fund?.seriesId).toBe('idx-sp500');
    expect(etf?.seriesId).toBe('idx-sp500');
    expect(cash?.result.cagrPct).toBe(0);
    expect(custom?.usesCustomReturn).toBe(true);
    expect(custom?.result.cagrPct).toBe(8);
    expect(summary.weightedCagrAllPct).not.toBeNull();
    expect(summary.weightedCagrInvestedPct).not.toBeNull();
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