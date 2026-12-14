import type { PortfolioHolding } from '../domain/models/asset';
import type {
  CheckpointHoldingSnapshot,
  PortfolioCheckpoint,
} from '../domain/models/checkpoint';
import type { TargetAllocation } from '../domain/models/portfolio';
import { getLocalTodayDateKey } from '../domain/services/checkpointService';
import { BASELINE_RETURNS_DATABASE } from './historical/baselineReturns';

export interface DemoGeneratedDataset {
  readonly holdings: readonly PortfolioHolding[];
  readonly checkpoints: readonly PortfolioCheckpoint[];
  readonly rebalanceTargets: readonly TargetAllocation[];
}

interface MarketAssetConfig {
  readonly holding: Omit<PortfolioHolding, 'amountEur' | 'updatedAt'>;
  readonly seriesId: string;
  readonly annualVol: number;
  readonly marketBetaCorr: number;
  readonly fallback2026Pct: number;
  readonly initialEur: number;
  readonly monthlyDcaTodayEur: number;
  readonly dcaStartMonthsIn?: number;
  readonly seed: number;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** PRNG determinista (Mulberry32) para que la demo sea 100% reproducible */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussian(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function dateKeyFromUtcMs(utcMs: number): string {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateKeyUtcMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

/**
 * Genera una malla de ~420 fechas a lo largo de los últimos 5 años (~1,6–2 checkpoints/semana),
 * terminando siempre exactamente en `todayDateKey`.
 */
function buildBiweeklyDateGrid(todayDateKey: string, totalDays = 1825): string[] {
  const dayMs = 24 * 60 * 60 * 1000;
  const endMs = parseDateKeyUtcMs(todayDateKey);
  const startMs = endMs - totalDays * dayMs;

  const dates: string[] = [];
  const pattern = [4, 4, 5]; // Promedio 4,33 días (~1,6x/semana -> ~422 puntos en 5 años)
  let cursorMs = startMs;
  let stepIdx = 0;

  while (cursorMs < endMs - 2 * dayMs) {
    dates.push(dateKeyFromUtcMs(cursorMs));
    cursorMs += pattern[stepIdx % pattern.length] * dayMs;
    stepIdx += 1;
  }

  dates.push(todayDateKey);
  return dates;
}

function getTargetAnnualReturnPct(
  seriesId: string,
  year: number,
  fallback2026Pct: number,
): number {
  const series = BASELINE_RETURNS_DATABASE.series[seriesId];
  const raw = series?.annualReturns[String(year)];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  return fallback2026Pct;
}

/**
 * Construye una serie de precios normalizada (base 1.0) usando un puente browniano por año natural:
 * - Exhibe microestructura, volatilidad y pullbacks realistas de mercado (correlacionados al factor macro).
 * - Clava exactamente el rendimiento anual histórico en EUR de cada año (2022–2026).
 */
function buildCoherentPricePath(
  dates: readonly string[],
  macroShocks: readonly number[],
  cfg: MarketAssetConfig,
): number[] {
  const rng = createRng(cfg.seed);
  const n = dates.length;
  const prices = new Array<number>(n).fill(1);
  if (n <= 1) return prices;

  const msList = dates.map(parseDateKeyUtcMs);
  const dayMs = 24 * 60 * 60 * 1000;

  // Agrupar índices de pasos [i-1 -> i] por el año calendario del destino `dates[i]`
  const stepsByYear = new Map<number, number[]>();
  for (let i = 1; i < n; i += 1) {
    const year = Number(dates[i].slice(0, 4));
    const list = stepsByYear.get(year) ?? [];
    list.push(i);
    stepsByYear.set(year, list);
  }

  const logSteps = new Array<number>(n).fill(0);
  const rho = Math.max(-0.95, Math.min(0.95, cfg.marketBetaCorr));
  const idioWeight = Math.sqrt(Math.max(0, 1 - rho * rho));

  for (const [year, indices] of stepsByYear.entries()) {
    const annualPct = getTargetAnnualReturnPct(
      cfg.seriesId,
      year,
      cfg.fallback2026Pct,
    );
    const fullYearLogRet = Math.log(Math.max(0.08, 1 + annualPct / 100));

    let yearDays = 0;
    const dts: number[] = [];
    for (const idx of indices) {
      const dt = Math.max(1, (msList[idx] - msList[idx - 1]) / dayMs);
      dts.push(dt);
      yearDays += dt;
    }

    const targetSliceLogRet = fullYearLogRet * Math.min(1, yearDays / 365);

    const rawSteps: number[] = [];
    let rawSum = 0;
    for (let j = 0; j < indices.length; j += 1) {
      const idx = indices[j];
      const dtYears = dts[j] / 365;
      const z = rho * macroShocks[idx] + idioWeight * nextGaussian(rng);
      const step = cfg.annualVol * Math.sqrt(dtYears) * z;
      rawSteps.push(step);
      rawSum += step;
    }

    // Puente browniano: ajusta el drift linealmente para clavar la rentabilidad real del año
    const driftCorrection = targetSliceLogRet - rawSum;
    for (let j = 0; j < indices.length; j += 1) {
      const idx = indices[j];
      logSteps[idx] = rawSteps[j] + driftCorrection * (dts[j] / yearDays);
    }
  }

  let accLog = 0;
  for (let i = 1; i < n; i += 1) {
    accLog += logSteps[i];
    prices[i] = Math.exp(accLog);
  }

  return prices;
}

const DEMO_MARKET_ASSETS: readonly MarketAssetConfig[] = [
  {
    holding: {
      id: 'demo-lg-acwi-imi',
      category: 'equity_funds',
      name: 'L&G MSCI ACWI IMI Equity Index Fund Class I EUR UnHedged Acc',
      productName: 'MSCI ACWI IMI (Mundo Completo + Small Caps)',
      provider: 'Legal & General (L&G)',
      catalogProductId: 'eq-msci-acwi-imi',
      catalogVariantId: 'lg-acwi-imi',
      isCustom: false,
      isin: 'IE0003P15332',
      ter: 0.16,
      taxTreatment: 'traspasable',
      platform: 'MyInvestor',
      platformRegion: 'es',
      notes: 'Motor global de largo plazo.',
    },
    seriesId: 'idx-msci-acwi-imi',
    annualVol: 0.155,
    marketBetaCorr: 0.92,
    fallback2026Pct: 10.5,
    initialEur: 2800,
    monthlyDcaTodayEur: 310,
    seed: 10101,
  },
  {
    holding: {
      id: 'demo-myinvestor-nasdaq',
      category: 'equity_funds',
      name: 'MyInvestor Nasdaq 100, FI',
      productName: 'Nasdaq 100 (Tecnología EE.UU.)',
      provider: 'MyInvestor',
      catalogProductId: 'eq-nasdaq-100',
      catalogVariantId: 'myinvestor-nasdaq-100',
      isCustom: false,
      isin: 'ES0165265002',
      ter: 0.41,
      taxTreatment: 'traspasable',
      platform: 'MyInvestor',
      platformRegion: 'es',
      notes: 'Acelerador tecnológico (horquilla objetivo 15%-25%).',
    },
    seriesId: 'idx-nasdaq-100',
    annualVol: 0.24,
    marketBetaCorr: 0.86,
    fallback2026Pct: 12.2,
    initialEur: 1100,
    monthlyDcaTodayEur: 95,
    seed: 20202,
  },
  {
    holding: {
      id: 'demo-stock-googl',
      category: 'stocks',
      name: 'Alphabet Inc. (GOOGL)',
      productName: 'Alphabet Inc. (GOOGL)',
      provider: 'NASDAQ (EE.UU.)',
      catalogProductId: 'stock-googl',
      catalogVariantId: 'googl-stock',
      isCustom: false,
      isin: 'US02079K3059',
      ticker: 'GOOGL',
      ter: 0,
      taxTreatment: 'no_traspasable',
      platform: 'Trade Republic',
      platformRegion: 'es',
      notes: 'Posición satélite en tecnología, nube e IA.',
    },
    seriesId: 'stock-googl',
    annualVol: 0.31,
    marketBetaCorr: 0.72,
    fallback2026Pct: 14.0,
    initialEur: 1200,
    monthlyDcaTodayEur: 35,
    dcaStartMonthsIn: 4,
    seed: 30303,
  },
  {
    holding: {
      id: 'demo-vanguard-st-bond',
      category: 'fixed_income_funds',
      name: 'Vanguard Global Short-Term Bond Index Fund EUR Hedged Acc',
      productName: 'Renta Fija Global Corto Plazo (EUR Hedged)',
      provider: 'Vanguard',
      catalogProductId: 'rf-global-short-term',
      catalogVariantId: 'vanguard-global-st-bond',
      isCustom: false,
      isin: 'IE00BH65QP47',
      ter: 0.15,
      taxTreatment: 'traspasable',
      platform: 'MyInvestor',
      platformRegion: 'es',
      notes: 'Posición base del escudo de renta fija.',
    },
    seriesId: 'fi-global-st',
    annualVol: 0.032,
    marketBetaCorr: 0.25,
    fallback2026Pct: 2.7,
    initialEur: 900,
    monthlyDcaTodayEur: 55,
    seed: 40404,
  },
  {
    holding: {
      id: 'demo-ishares-gold',
      category: 'gold',
      name: 'iShares Physical Gold ETC',
      productName: 'Oro Físico (ETC Respaldado 100% en Lingotes)',
      provider: 'iShares (BlackRock)',
      catalogProductId: 'gold-physical-etc',
      catalogVariantId: 'ishares-gold-etc',
      isCustom: false,
      isin: 'IE00B4ND3602',
      ticker: 'PPFB',
      ter: 0.12,
      taxTreatment: 'no_traspasable',
      platform: 'Trade Republic',
      platformRegion: 'es',
      notes: 'Cobertura descorrelacionada frente a inflación y crisis.',
    },
    seriesId: 'cmd-gold',
    annualVol: 0.145,
    marketBetaCorr: 0.1,
    fallback2026Pct: 9.5,
    initialEur: 750,
    monthlyDcaTodayEur: 45,
    seed: 50505,
  },
  {
    holding: {
      id: 'demo-btc-revolutx',
      category: 'crypto',
      name: 'Bitcoin (BTC)',
      productName: 'Bitcoin (BTC)',
      provider: 'Revolut X (Maker / Manual)',
      catalogProductId: 'crypto-btc',
      catalogVariantId: 'btc-revolut-x',
      isCustom: false,
      ticker: 'BTC',
      ter: 0,
      taxTreatment: 'no_traspasable',
      platform: 'Revolut X',
      platformRegion: 'eu_foreign',
      notes: 'Posición asimétrica con alta volatilidad.',
    },
    seriesId: 'crypto-btc',
    annualVol: 0.62,
    marketBetaCorr: 0.45,
    fallback2026Pct: 21.0,
    initialEur: 650,
    monthlyDcaTodayEur: 28,
    seed: 60606,
  },
];

const DEMO_CASH_TEMPLATES = {
  remunerated: {
    id: 'demo-tr-remunerada',
    category: 'remunerated_account' as const,
    name: 'Cuenta Remunerada Trade Republic',
    productName: 'Cuenta Remunerada Trade Republic',
    provider: 'Trade Republic (IBAN ES)',
    catalogProductId: 'rem-trade-republic',
    catalogVariantId: 'tr-remunerada-es',
    isCustom: false,
    ter: 0,
    expectedAnnualReturnPct: 2.5,
    taxTreatment: 'retencion_origen' as const,
    platform: 'Trade Republic',
    platformRegion: 'es' as const,
    notes: 'Colchón remunerado con aportaciones periódicas e intereses compuestos.',
  },
  imagin: {
    id: 'demo-imagin',
    category: 'non_remunerated_account' as const,
    name: 'Cuenta Corriente Imagin',
    productName: 'Imagin (CaixaBank)',
    provider: 'Imagin',
    catalogProductId: 'cash-imagin',
    catalogVariantId: 'imagin-corriente',
    isCustom: false,
    ter: 0,
    taxTreatment: 'exento_o_na' as const,
    platform: 'Imagin',
    platformRegion: 'es' as const,
    notes: 'Cuenta nómina y recibos del día a día.',
  },
  revolut: {
    id: 'demo-revolut-cash',
    category: 'non_remunerated_account' as const,
    name: 'Cuenta Corriente Revolut',
    productName: 'Revolut (Cuenta Corriente)',
    provider: 'Revolut',
    catalogProductId: 'cash-revolut',
    catalogVariantId: 'revolut-corriente',
    isCustom: false,
    ter: 0,
    taxTreatment: 'exento_o_na' as const,
    platform: 'Revolut',
    platformRegion: 'es' as const,
    notes: 'Gastos diarios, tarjeta y viajes.',
  },
};

function getRemuneratedAnnualRate(year: number): number {
  const raw =
    BASELINE_RETURNS_DATABASE.series['cash-eur-remunerated']?.annualReturns[
      String(year)
    ];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0.5, raw);
  }
  return 2.5;
}

const MILESTONE_NOTES: Readonly<Record<number, string>> = {
  0: 'Inicio del registro histórico (5 años)',
  75: 'Corrección de mercado 2022 · Aporte DCA disciplinado',
  165: 'Recuperación tecnológica y refuerzo de colchón remunerado',
  260: 'Consolidación de cartera global + posición en Google',
  340: 'Rally del oro y ajuste de liquidez operativa',
};

/**
 * Construye de forma determinista el conjunto completo de la demo:
 * - ~420 checkpoints (1,6–2 por semana durante 5 años) coherentes con los mercados reales 2022–2026.
 * - Cuenta remunerada creciendo progresivamente con aportaciones + intereses compuestos.
 * - Cuentas corrientes (Imagin + Revolut) oscilando en torno a un colchón de ~2.000 € ajustado a inflación (2,5%).
 * - Los saldos finales de `holdings` coinciden al céntimo con el checkpoint de Hoy.
 */
export function buildDemoPortfolioDataset(
  todayDateKey: string = getLocalTodayDateKey(),
): DemoGeneratedDataset {
  const nowIso = new Date().toISOString();
  const dates = buildBiweeklyDateGrid(todayDateKey, 1825);
  const n = dates.length;
  const msList = dates.map(parseDateKeyUtcMs);
  const endMs = msList[n - 1];
  const dayMs = 24 * 60 * 60 * 1000;
  const annualInflation = 0.025;

  // Factor macro compartido para que los activos de riesgo se muevan de forma correlacionada
  const macroRng = createRng(991177);
  const macroShocks = dates.map(() => nextGaussian(macroRng));

  // 1. Trayectorias de precios coherentes para cada activo de mercado
  const pricePaths = DEMO_MARKET_ASSETS.map((cfg) =>
    buildCoherentPricePath(dates, macroShocks, cfg),
  );

  // 2. Simulación paso a paso de participaciones (unidades) + efectivo remunerado y operativo
  const units = DEMO_MARKET_ASSETS.map((cfg, idx) =>
    pricePaths[idx][0] > 0 ? cfg.initialEur / pricePaths[idx][0] : 0,
  );

  let remBalance = 1350;
  const cashRng = createRng(774422);
  let imaginDev = 0;
  let revolutDev = 0;

  let prevYearMonth = '';
  let monthsElapsed = 0;

  const checkpoints: PortfolioCheckpoint[] = [];
  let finalAmountsById: Record<string, number> = {};

  for (let i = 0; i < n; i += 1) {
    const dateKey = dates[i];
    const year = Number(dateKey.slice(0, 4));
    const dayOfMonth = Number(dateKey.slice(8, 10));
    const yearMonth = dateKey.slice(0, 7);
    const isNewMonth = i > 0 && yearMonth !== prevYearMonth;
    if (isNewMonth) monthsElapsed += 1;
    prevYearMonth = yearMonth;

    const yearsBeforeToday = Math.max(0, (endMs - msList[i]) / (365.25 * dayMs));
    const inflFactorFromToday = Math.pow(1 + annualInflation, -yearsBeforeToday);

    // 2a. Crecimiento compuesto de la cuenta remunerada + aportaciones mensuales
    if (i > 0) {
      const dtDays = Math.max(1, (msList[i] - msList[i - 1]) / dayMs);
      const taePct = getRemuneratedAnnualRate(year);
      const netAnnualFactor = 1 + (taePct / 100) * 0.81; // Neto de retención 19%
      remBalance *= Math.pow(netAnnualFactor, dtDays / 365);

      if (isNewMonth) {
        // Aportación mensual creciente en el tiempo (de ~95 € hace 5 años a ~145 €/mes hoy)
        const baseMonthlyInflow = (95 + monthsElapsed * 0.85) * inflFactorFromToday;
        const monthNum = Number(dateKey.slice(5, 7));
        const extraBonus = monthNum === 6 || monthNum === 12 ? 160 * inflFactorFromToday : 0;
        remBalance += baseMonthlyInflow + extraBonus;
      }
    }

    // 2b. Aportaciones DCA mensuales a activos de mercado (ajustadas a inflación)
    if (isNewMonth) {
      for (let a = 0; a < DEMO_MARKET_ASSETS.length; a += 1) {
        const cfg = DEMO_MARKET_ASSETS[a];
        if (cfg.dcaStartMonthsIn && monthsElapsed < cfg.dcaStartMonthsIn) {
          continue;
        }
        const price = pricePaths[a][i];
        if (price > 0 && cfg.monthlyDcaTodayEur > 0) {
          const dcaEur = cfg.monthlyDcaTodayEur * inflFactorFromToday;
          units[a] += dcaEur / price;
        }
      }
    }

    // 2c. Cuentas no remuneradas: colchón objetivo ~2.000 € ajustado a inflación (2,5%)
    //     con variación realista de nómina/gastos intra-mes + ruido de gastos variables
    const targetNonRemTotal = 2000 * inflFactorFromToday;
    // Diente de sierra mensual: más alto a principio de mes (+14%), baja hacia final de mes (-10%)
    const monthCycleWave = ((16 - dayOfMonth) / 15) * 210 * inflFactorFromToday;
    // Ruido AR(1) suave para que las cuentas corrientes varíen sin perder el ancla de ~2k €
    imaginDev = 0.78 * imaginDev + nextGaussian(cashRng) * 95 * inflFactorFromToday;
    revolutDev = 0.72 * revolutDev + nextGaussian(cashRng) * 65 * inflFactorFromToday;

    const imaginAmount = roundTo2(
      Math.max(
        350 * inflFactorFromToday,
        Math.min(
          2100 * inflFactorFromToday,
          targetNonRemTotal * 0.7 + monthCycleWave * 0.75 + imaginDev,
        ),
      ),
    );
    const revolutAmount = roundTo2(
      Math.max(
        180 * inflFactorFromToday,
        Math.min(
          1050 * inflFactorFromToday,
          targetNonRemTotal * 0.3 + monthCycleWave * 0.25 + revolutDev,
        ),
      ),
    );

    const remAmount = roundTo2(remBalance);

    const snapshots: CheckpointHoldingSnapshot[] = [];
    let totalEur = 0;

    for (let a = 0; a < DEMO_MARKET_ASSETS.length; a += 1) {
      const cfg = DEMO_MARKET_ASSETS[a];
      const amount = roundTo2(Math.max(0, units[a] * pricePaths[a][i]));
      totalEur += amount;
      snapshots.push({
        holdingId: cfg.holding.id,
        category: cfg.holding.category,
        name: cfg.holding.name,
        amountEur: amount,
        ...(cfg.holding.catalogProductId
          ? { catalogProductId: cfg.holding.catalogProductId }
          : {}),
        platform: cfg.holding.platform,
        ...(typeof cfg.holding.ter === 'number' ? { ter: cfg.holding.ter } : {}),
      });
    }

    const cashSnapshots: CheckpointHoldingSnapshot[] = [
      {
        holdingId: DEMO_CASH_TEMPLATES.remunerated.id,
        category: DEMO_CASH_TEMPLATES.remunerated.category,
        name: DEMO_CASH_TEMPLATES.remunerated.name,
        amountEur: remAmount,
        catalogProductId: DEMO_CASH_TEMPLATES.remunerated.catalogProductId,
        platform: DEMO_CASH_TEMPLATES.remunerated.platform,
        ter: 0,
        expectedAnnualReturnPct:
          DEMO_CASH_TEMPLATES.remunerated.expectedAnnualReturnPct,
      },
      {
        holdingId: DEMO_CASH_TEMPLATES.imagin.id,
        category: DEMO_CASH_TEMPLATES.imagin.category,
        name: DEMO_CASH_TEMPLATES.imagin.name,
        amountEur: imaginAmount,
        catalogProductId: DEMO_CASH_TEMPLATES.imagin.catalogProductId,
        platform: DEMO_CASH_TEMPLATES.imagin.platform,
        ter: 0,
      },
      {
        holdingId: DEMO_CASH_TEMPLATES.revolut.id,
        category: DEMO_CASH_TEMPLATES.revolut.category,
        name: DEMO_CASH_TEMPLATES.revolut.name,
        amountEur: revolutAmount,
        catalogProductId: DEMO_CASH_TEMPLATES.revolut.catalogProductId,
        platform: DEMO_CASH_TEMPLATES.revolut.platform,
        ter: 0,
      },
    ];

    for (const c of cashSnapshots) {
      totalEur += c.amountEur;
      snapshots.push(c);
    }

    const note =
      i === n - 1 ? 'Actual (Inicio Etapa 1)' : MILESTONE_NOTES[i];

    checkpoints.push({
      id: `cp-demo-${dateKey}`,
      date: dateKey,
      updatedAt: i === n - 1 ? nowIso : `${dateKey}T12:00:00.000Z`,
      source: i === n - 1 ? 'auto' : 'manual',
      ...(note ? { note } : {}),
      holdings: snapshots,
      totalEur: roundTo2(totalEur),
    });

    if (i === n - 1) {
      finalAmountsById = Object.fromEntries(
        snapshots.map((s) => [s.holdingId, s.amountEur]),
      );
    }
  }

  const holdings: PortfolioHolding[] = [
    ...DEMO_MARKET_ASSETS.map((cfg) => ({
      ...cfg.holding,
      amountEur: finalAmountsById[cfg.holding.id] ?? cfg.initialEur,
      updatedAt: nowIso,
    })),
    {
      ...DEMO_CASH_TEMPLATES.remunerated,
      amountEur: finalAmountsById[DEMO_CASH_TEMPLATES.remunerated.id] ?? 0,
      updatedAt: nowIso,
    },
    {
      ...DEMO_CASH_TEMPLATES.imagin,
      amountEur: finalAmountsById[DEMO_CASH_TEMPLATES.imagin.id] ?? 0,
      updatedAt: nowIso,
    },
    {
      ...DEMO_CASH_TEMPLATES.revolut,
      amountEur: finalAmountsById[DEMO_CASH_TEMPLATES.revolut.id] ?? 0,
      updatedAt: nowIso,
    },
  ];

  const rebalanceTargets: TargetAllocation[] = [
    { targetId: 'demo-lg-acwi-imi', targetPercent: 52 },
    {
      targetId: 'demo-myinvestor-nasdaq',
      targetPercent: 18,
      minBandPercent: 14,
      maxBandPercent: 24,
    },
    { targetId: 'demo-stock-googl', targetPercent: 10 },
    { targetId: 'demo-ishares-gold', targetPercent: 9 },
    { targetId: 'demo-vanguard-st-bond', targetPercent: 7 },
    { targetId: 'demo-btc-revolutx', targetPercent: 4 },
  ];

  return {
    holdings,
    checkpoints,
    rebalanceTargets,
  };
}