import { describe, expect, it } from 'vitest';
import type { PortfolioHolding } from '../../models/asset';
import {
  DEFAULT_EMERGENCY_FUND_CONFIG,
  DEFAULT_PLATFORM_LIMITS_CONFIG,
  type RebalanceConfig,
} from '../../models/portfolio';
import {
  analyzePlatforms,
  calculateEmergencyFundStatus,
} from '../platformAnalyzer';
import { calculatePortfolioSummary } from '../portfolioCalculator';
import { calculateRebalancePlan } from '../rebalanceCalculator';

const SAMPLE_HOLDINGS: PortfolioHolding[] = [
  {
    id: 'h-acwi',
    category: 'equity_funds',
    name: 'L&G MSCI ACWI IMI Equity Index Fund',
    provider: 'Legal & General',
    isCustom: false,
    amountEur: 800,
    isin: 'IE0003P15332',
    ter: 0.16,
    taxTreatment: 'traspasable',
    platform: 'MyInvestor',
    platformRegion: 'es',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
  {
    id: 'h-nasdaq',
    category: 'equity_funds',
    name: 'MyInvestor Nasdaq 100, FI',
    provider: 'MyInvestor',
    isCustom: false,
    amountEur: 300,
    isin: 'ES0165265002',
    ter: 0.4,
    taxTreatment: 'traspasable',
    platform: 'MyInvestor',
    platformRegion: 'es',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
  {
    id: 'h-btc',
    category: 'crypto',
    name: 'Bitcoin (BTC)',
    provider: 'Red Bitcoin',
    isCustom: false,
    amountEur: 100,
    ticker: 'BTC',
    ter: 0,
    taxTreatment: 'no_traspasable',
    platform: 'Bitvavo',
    platformRegion: 'eu_foreign',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
  {
    id: 'h-tr-cash',
    category: 'remunerated_account',
    name: 'Cuenta Remunerada Trade Republic',
    provider: 'Trade Republic',
    isCustom: false,
    amountEur: 300,
    taxTreatment: 'retencion_origen',
    platform: 'Trade Republic',
    platformRegion: 'es',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
];

describe('portfolioCalculator', () => {
  it('maneja una cartera vacía sin NaN ni divisiones por cero', () => {
    const summary = calculatePortfolioSummary([]);

    expect(summary.kpis.totalWealthEur).toBe(0);
    expect(summary.kpis.investedPercent).toBe(0);
    expect(summary.kpis.weightedTerOnInvested).toBe(0);
    expect(summary.nonEmptyCategories).toHaveLength(0);
    expect(summary.categories).toHaveLength(10);
  });

  it('calcula totales, inversión vs efectivo, pesos y TER medio ponderado', () => {
    const summary = calculatePortfolioSummary(SAMPLE_HOLDINGS);

    // Total = 800 + 300 + 100 + 300 = 1500 €
    // Invertido = 1200 € (80%), Efectivo = 300 € (20%)
    expect(summary.kpis.totalWealthEur).toBe(1500);
    expect(summary.kpis.totalInvestedEur).toBe(1200);
    expect(summary.kpis.totalCashEur).toBe(300);
    expect(summary.kpis.investedPercent).toBeCloseTo(80, 4);
    expect(summary.kpis.cashPercent).toBeCloseTo(20, 4);

    // Coste anual estimado = 800*0.16% (1.28) + 300*0.40% (1.20) + 100*0% = 2.48 €
    // TER medio sobre 1200 € = 2.48 / 1200 * 100 = 0.2067%
    expect(summary.kpis.estimatedAnnualFeeEur).toBeCloseTo(2.48, 2);
    expect(summary.kpis.weightedTerOnInvested).toBeCloseTo(0.2067, 3);

    const equityCat = summary.categories.find(
      (c) => c.category === 'equity_funds',
    );
    expect(equityCat?.totalEur).toBe(1100);
    expect(equityCat?.holdings[0].percentOfCategory).toBeCloseTo(
      (800 / 1100) * 100,
      2,
    );
  });
});

describe('rebalanceCalculator (rebalanceo sin ventas)', () => {
  it('dirige el 100% de la nueva aportación a los activos infraponderados sin vender los sobreponderados', () => {
    const config: RebalanceConfig = {
      mode: 'by_holding',
      excludeCashFromTargets: true,
      targets: [
        { targetId: 'h-acwi', targetPercent: 80 },
        {
          targetId: 'h-nasdaq',
          targetPercent: 18,
          minBandPercent: 15,
          maxBandPercent: 25,
        },
        { targetId: 'h-btc', targetPercent: 2 },
      ],
    };

    // Actual sobre invertido (1200 €): ACWI=66.67%, Nasdaq=25%, BTC=8.33%
    // Aportación nueva: 200 € -> Proyectado = 1400 €
    // Ideal: ACWI=1120 (déficit 320), Nasdaq=252 (sobreponderado -> 0), BTC=28 (sobreponderado -> 0)
    const plan = calculateRebalancePlan(SAMPLE_HOLDINGS, config, 200);

    expect(plan.isTargetSumValid).toBe(true);
    expect(plan.currentBaseEur).toBe(1200);
    expect(plan.projectedBaseEur).toBe(1400);

    const acwi = plan.items.find((i) => i.targetId === 'h-acwi');
    const nasdaq = plan.items.find((i) => i.targetId === 'h-nasdaq');
    const btc = plan.items.find((i) => i.targetId === 'h-btc');

    expect(acwi?.suggestedContributionEur).toBe(200);
    expect(nasdaq?.suggestedContributionEur).toBe(0);
    expect(btc?.suggestedContributionEur).toBe(0);
    expect(nasdaq?.bandStatus).toBe('within');
  });
});

describe('platformAnalyzer', () => {
  it('detecta alertas de FGD, concentración de bróker y Modelo 721 solo en exchanges extranjeros', () => {
    const highValueHoldings: PortfolioHolding[] = [
      {
        ...SAMPLE_HOLDINGS[0],
        amountEur: 120000, // Supera 100k en MyInvestor -> concentración
      },
      {
        ...SAMPLE_HOLDINGS[2],
        amountEur: 55000, // Supera 50k en Bitvavo (eu_foreign) -> Modelo 721
      },
      {
        ...SAMPLE_HOLDINGS[2],
        id: 'h-cold-wallet',
        platform: 'Ledger Cold Wallet',
        platformRegion: 'self_custody',
        amountEur: 80000, // Autocustodia -> NO dispara Modelo 721
      },
      {
        ...SAMPLE_HOLDINGS[3],
        amountEur: 105000, // Supera 100k en efectivo -> FGD_LIMIT
      },
    ];

    const exposures = analyzePlatforms(
      highValueHoldings,
      DEFAULT_PLATFORM_LIMITS_CONFIG,
    );

    const myInvestor = exposures.find((e) => e.platform === 'MyInvestor');
    const bitvavo = exposures.find((e) => e.platform === 'Bitvavo');
    const ledger = exposures.find((e) => e.platform === 'Ledger Cold Wallet');
    const tr = exposures.find((e) => e.platform === 'Trade Republic');

    expect(myInvestor?.alerts.some((a) => a.code === 'BROKER_CONCENTRATION')).toBe(
      true,
    );
    expect(bitvavo?.alerts.some((a) => a.code === 'MODELO_721_CRYPTO')).toBe(true);
    expect(ledger?.alerts).toHaveLength(0);
    expect(tr?.alerts.some((a) => a.code === 'FGD_LIMIT')).toBe(true);
  });

  it('evalúa correctamente el progreso y estado del colchón de emergencia', () => {
    const status = calculateEmergencyFundStatus(SAMPLE_HOLDINGS, {
      ...DEFAULT_EMERGENCY_FUND_CONFIG,
      monthlyEssentialExpensesEur: 1000,
      targetMonths: 6,
    });

    // Solo hay 300 € en cuenta remunerada frente a 6000 € objetivo (5%)
    expect(status.currentLiquidEur).toBe(300);
    expect(status.targetEur).toBe(6000);
    expect(status.coveredMonths).toBe(0.3);
    expect(status.missingEur).toBe(5700);
    expect(status.status).toBe('critical');
  });
});