import type { AssetCategoryId } from '../../domain/models/asset';
import {
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  type HistoricalDataSource,
  type HistoricalReturnsDatabase,
  type HistoricalSeries,
} from '../../domain/models/historical';

/**
 * Fecha de referencia del paquete base embebido (se sustituye automáticamente
 * por fechas frescas en cuanto corre el actualizador mensual `npm run update-returns`).
 */
export const BASELINE_UPDATED_AT = '2026-12-01T00:00:00.000Z';

function buildYearMap(
  startYear: number,
  values: readonly number[],
): Readonly<Record<string, number>> {
  const map: Record<string, number> = {};
  for (let i = 0; i < values.length; i += 1) {
    map[String(startYear + i)] = values[i];
  }
  return map;
}

function buildConstantSeriesMap(
  startYear: number,
  endYear: number,
  value: number,
): Readonly<Record<string, number>> {
  const map: Record<string, number> = {};
  for (let year = startYear; year <= endYear; year += 1) {
    map[String(year)] = value;
  }
  return map;
}

interface SeriesDefinition {
  readonly id: string;
  readonly label: string;
  readonly category: AssetCategoryId;
  readonly source?: HistoricalDataSource;
  readonly symbol?: string;
  readonly fallbackSymbol?: string;
  readonly startYear: number;
  readonly values: readonly number[];
  readonly notes?: string;
}

function createSeries(def: SeriesDefinition): HistoricalSeries {
  return {
    id: def.id,
    label: def.label,
    category: def.category,
    currency: 'EUR',
    source: def.source ?? 'baseline',
    ...(def.symbol ? { symbol: def.symbol } : {}),
    ...(def.fallbackSymbol ? { fallbackSymbol: def.fallbackSymbol } : {}),
    lastUpdatedAt: BASELINE_UPDATED_AT,
    annualReturns: buildYearMap(def.startYear, def.values),
    ...(def.notes ? { notes: def.notes } : {}),
  };
}

// =============================================================================
// CURVAS BASE COMPARTIDAS (EUR · 1990–2026)
// =============================================================================

/** Curva histórica de tipos a corto plazo en Europa (DM/ECU 1990–98, EONIA/€STR 1999–2026) */
const EUR_SHORT_RATE_1990_2026: readonly number[] = [
  8.4, 9.2, 9.5, 7.2, 5.3, 4.5, 3.3, 3.3, 3.5, 2.7, // 1990-1999
  4.1, 4.4, 3.3, 2.3, 2.1, 2.1, 2.8, 3.9, 3.9, 0.7, // 2000-2009
  0.4, 0.9, 0.2, 0.1, 0.1, 0.0, 0.0, 0.0, 0.0, 0.0, // 2010-2019
  0.0, 0.0, 0.2, 3.2, 3.7, 2.4, 2.0, // 2020-2026
];

/** Variación anual aproximada del USD frente al EUR (positivo = dólar se aprecia frente al euro) */
const USD_VS_EUR_1990_2025: readonly number[] = [
  -11.2, 1.8, 9.6, 8.2, -9.1, -6.5, 4.8, 15.1, -6.8, 16.5, // 1990-1999
  7.2, 5.6, -15.4, -16.8, -7.4, 14.5, -10.3, -9.6, 5.1, -2.5, // 2000-2009
  7.0, 3.2, -1.8, -4.3, 13.6, 11.4, 3.3, -12.4, 4.7, 2.2, // 2010-2019
  -8.2, 7.4, 6.2, -3.0, 6.5, -11.5, // 2020-2025
];

const SERIES_DEFINITIONS: readonly SeriesDefinition[] = [
  // ===========================================================================
  // 1. EFECTIVO Y LIQUIDEZ (UNIFICADOS)
  // ===========================================================================
  {
    id: 'cash-eur-remunerated',
    label: 'Cuentas Remuneradas EUR (Curva BCE / €STR)',
    category: 'remunerated_account',
    symbol: 'ECB:ESTR',
    fallbackSymbol: 'ECB:DFR',
    startYear: 1990,
    values: EUR_SHORT_RATE_1990_2026,
    notes: 'Referencia histórica de liquidez remunerada en euros (sin retención).',
  },

  // ===========================================================================
  // 2. ÍNDICES DE RENTA VARIABLE (FONDOS RV + ETFS UNIFICADOS EN EUR)
  // ===========================================================================
  {
    id: 'idx-msci-world',
    label: 'MSCI World (Desarrollados · EUR)',
    category: 'equity_funds',
    symbol: 'IWDA.AS',
    fallbackSymbol: 'iwda.uk',
    startYear: 1990,
    values: [
      -25.1, 19.6, 3.1, 32.8, -4.2, 14.3, 18.8, 32.1, 16.5, 45.2, // 1990-1999
      -6.9, -12.1, -32.0, 10.7, 6.5, 26.2, 7.4, -1.7, -37.6, 25.9, // 2000-2009
      19.5, -2.4, 14.1, 21.2, 19.5, 10.4, 10.7, 7.5, -4.1, 30.0, // 2010-2019
      6.3, 31.1, -12.8, 19.6, 26.6, 5.8, // 2020-2025
    ],
  },
  {
    id: 'idx-msci-acwi-imi',
    label: 'MSCI ACWI IMI / FTSE All-World (Global Completo · EUR)',
    category: 'equity_funds',
    symbol: 'VWCE.DE',
    fallbackSymbol: 'spyi.de',
    startYear: 1990,
    values: [
      -24.8, 21.2, 4.0, 36.1, -4.8, 12.1, 17.6, 28.4, 12.9, 47.4, // 1990-1999
      -8.2, -11.4, -31.1, 13.8, 7.9, 28.1, 9.1, 0.8, -39.2, 30.2, // 2000-2009
      20.6, -4.3, 14.4, 18.1, 18.7, 8.9, 11.2, 8.8, -4.9, 28.9, // 2010-2019
      6.6, 27.6, -13.1, 18.0, 24.8, 6.4, // 2020-2025
    ],
  },
  {
    id: 'idx-msci-world-hedged',
    label: 'MSCI World EUR Hedged (Divisa Cubierta)',
    category: 'equity_funds',
    symbol: 'IWDE.AS',
    fallbackSymbol: 'iwde.uk',
    startYear: 1999,
    values: [
      24.2, // 1999
      -13.5, -16.2, -21.8, 28.1, 12.2, 12.4, 16.5, 5.4, -40.2, 26.4, // 2000-2009
      9.8, -5.5, 14.3, 27.6, 9.6, 1.5, 7.6, 16.8, -9.4, 24.6, // 2010-2019
      11.9, 23.3, -17.9, 21.0, 19.6, 16.2, // 2020-2025
    ],
  },
  {
    id: 'idx-sp500',
    label: 'S&P 500 (EE.UU. · EUR)',
    category: 'equity_funds',
    symbol: 'SXR8.DE',
    fallbackSymbol: '^spx',
    startYear: 1990,
    values: [
      -14.2, 31.8, 17.5, 18.9, -7.8, 30.6, 28.4, 50.8, 20.6, 40.3, // 1990-1999
      -2.4, -7.0, -34.2, 7.1, 2.8, 20.6, 3.7, -5.1, -33.7, 22.8, // 2000-2009
      22.9, 5.4, 14.1, 26.4, 28.7, 12.6, 15.0, 6.8, 0.2, 33.4, // 2010-2019
      8.4, 38.2, -13.0, 21.7, 32.8, 4.1, // 2020-2025
    ],
  },
  {
    id: 'idx-sp500-ew',
    label: 'S&P 500 Equiponderado (Equal Weight · EUR)',
    category: 'equity_funds',
    symbol: 'XDEW.DE',
    fallbackSymbol: 'rsp.us',
    startYear: 1990,
    values: [
      -21.6, 36.4, 24.2, 23.1, -8.3, 24.4, 23.9, 46.2, 5.1, 29.8, // 1990-1999
      16.8, 4.8, -30.5, 17.2, 8.6, 23.4, 3.9, -8.3, -36.5, 42.1, // 2000-2009
      30.2, 2.8, 15.4, 29.9, 29.8, 8.5, 18.2, 4.3, -3.4, 31.2, // 2010-2019
      3.1, 38.9, -6.1, 9.8, 19.6, 2.2, // 2020-2025
    ],
  },
  {
    id: 'idx-nasdaq-100',
    label: 'Nasdaq 100 (Tecnología EE.UU. · EUR)',
    category: 'equity_funds',
    symbol: 'SXRV.DE',
    fallbackSymbol: '^ndq',
    startYear: 1990,
    values: [
      -20.5, 66.2, 18.8, 19.4, -7.5, 35.8, 48.2, 36.4, 73.6, 134.8, // 1990-1999
      -32.2, -28.9, -47.4, 24.4, 2.5, 17.0, -3.8, 7.5, -38.8, 49.8, // 2000-2009
      28.4, 7.1, 16.5, 30.8, 35.6, 22.1, 10.6, 16.5, 4.9, 41.8, // 2010-2019
      36.2, 37.3, -28.0, 49.4, 33.5, 6.8, // 2020-2025
    ],
  },
  {
    id: 'idx-msci-europe',
    label: 'MSCI Europe / Stoxx 600 (Europa Desarrollada · EUR)',
    category: 'equity_funds',
    symbol: 'MEUD.PA',
    fallbackSymbol: 'imae.as',
    startYear: 1990,
    values: [
      -15.4, 15.2, 6.4, 39.2, -6.8, 15.8, 24.1, 37.5, 19.4, 33.8, // 1990-1999
      -2.2, -15.6, -30.4, 15.1, 12.2, 26.1, 19.6, 2.7, -43.6, 31.6, // 2000-2009
      11.1, -8.1, 17.3, 19.8, 6.8, 8.2, 2.6, 10.2, -10.6, 26.0, // 2010-2019
      -3.3, 25.1, -9.5, 15.8, 8.6, 18.4, // 2020-2025
    ],
  },
  {
    id: 'idx-euro-stoxx-50',
    label: 'Euro Stoxx 50 (Zona Euro · EUR)',
    category: 'equity_funds',
    symbol: 'SXRT.DE',
    fallbackSymbol: '^stoxx50e',
    startYear: 1990,
    values: [
      -16.8, 12.6, 4.8, 38.4, -7.2, 14.5, 24.6, 39.8, 33.1, 49.2, // 1990-1999
      -1.1, -18.8, -36.1, 18.2, 9.8, 24.3, 18.1, 9.9, -42.4, 25.6, // 2000-2009
      -2.8, -14.1, 18.1, 21.5, 4.0, 6.4, 3.7, 9.2, -12.0, 28.2, // 2010-2019
      -3.2, 23.3, -9.5, 22.2, 11.0, 20.5, // 2020-2025
    ],
  },
  {
    id: 'idx-ibex-35',
    label: 'IBEX 35 (Bolsa Española con Dividendos · EUR)',
    category: 'equity_funds',
    symbol: '^IBEX',
    fallbackSymbol: '^ibex',
    startYear: 1990,
    values: [
      -21.5, 19.2, -6.1, 56.4, -10.2, 21.8, 46.5, 44.2, 38.6, 21.1, // 1990-1999
      -19.8, -5.9, -25.8, 31.4, 20.1, 21.6, 35.8, 10.6, -36.5, 34.8, // 2000-2009
      -13.2, -8.2, 2.8, 27.6, 8.6, -3.6, 2.6, 11.3, -11.5, 16.6, // 2010-2019
      -12.7, 10.7, -2.0, 28.1, 20.0, 44.8, // 2020-2025
    ],
  },
  {
    id: 'idx-msci-em',
    label: 'MSCI Emerging Markets (Mercados Emergentes · EUR)',
    category: 'equity_funds',
    symbol: 'IS3N.DE',
    fallbackSymbol: 'eem.us',
    startYear: 1990,
    values: [
      -20.1, 61.5, 21.4, 86.2, -15.4, -11.2, 11.0, 1.8, -29.8, 92.4, // 1990-1999
      -25.8, 2.5, -20.6, 29.8, 16.4, 53.2, 18.8, 25.9, -50.9, 73.4, // 2000-2009
      27.1, -15.7, 16.4, -6.8, 11.4, -5.2, 14.5, 20.6, -10.3, 20.6, // 2010-2019
      8.5, 4.9, -14.9, 6.1, 14.7, 16.4, // 2020-2025
    ],
  },
  {
    id: 'idx-msci-japan',
    label: 'MSCI Japan (Japón · EUR)',
    category: 'equity_funds',
    symbol: 'SJPA.DE',
    fallbackSymbol: 'ewj.us',
    startYear: 1990,
    values: [
      -42.6, 10.4, -14.1, 35.2, 10.6, -5.4, -11.6, -12.3, -1.8, 86.8, // 1990-1999
      -23.2, -25.4, -24.1, 13.4, 7.6, 44.3, -4.9, -13.6, -25.8, 3.1, // 2000-2009
      23.5, -11.5, 6.5, 21.6, 9.3, 22.1, 5.5, 8.9, -8.5, 21.8, // 2010-2019
      5.0, 9.4, -11.2, 16.2, 15.5, 11.2, // 2020-2025
    ],
  },
  {
    id: 'idx-pacific-ex-japan',
    label: 'MSCI Pacific ex-Japan (Australia, HK, Singapur · EUR)',
    category: 'equity_funds',
    symbol: 'CPXJ.AS',
    fallbackSymbol: 'epp.us',
    startYear: 1995,
    values: [
      11.2, 23.4, -16.8, -10.4, 62.5, // 1995-1999
      -7.8, -3.2, -18.5, 20.8, 19.6, 30.8, 18.2, 18.4, -48.2, 67.8, // 2000-2009
      24.6, -9.9, 22.6, 0.9, 13.3, 1.8, 11.1, 10.5, -5.9, 20.6, // 2010-2019
      -2.2, 12.6, 0.2, 2.8, 11.6, 12.5, // 2020-2025
    ],
  },
  {
    id: 'idx-world-small-cap',
    label: 'MSCI World Small Cap (Pequeñas Compañías · EUR)',
    category: 'equity_funds',
    symbol: 'IUSN.DE',
    fallbackSymbol: 'iusn.de',
    startYear: 1999,
    values: [
      39.8, // 1999
      -1.8, -3.6, -25.4, 29.8, 15.2, 34.1, 9.4, -8.6, -40.2, 40.5, // 2000-2009
      34.6, -6.2, 15.7, 26.8, 16.0, 11.0, 16.1, 7.7, -9.5, 28.5, // 2010-2019
      6.4, 24.5, -13.4, 11.8, 15.4, 5.2, // 2020-2025
    ],
  },
  {
    id: 'idx-global-reits',
    label: 'Inmobiliario Cotizado Global (REITs · EUR)',
    category: 'equity_funds',
    symbol: 'EPRA.PA',
    fallbackSymbol: 'iwdp.uk',
    startYear: 2000,
    values: [
      22.4, 4.1, -13.2, 14.8, 24.5, 31.6, 26.4, -16.8, -45.5, 33.2, // 2000-2009
      28.1, -3.4, 25.8, -0.8, 30.8, 11.1, 7.2, -3.1, -0.9, 24.2, // 2010-2019
      -16.4, 36.2, -20.3, 6.1, 7.6, 1.4, // 2020-2025
    ],
  },
  {
    id: 'idx-world-value',
    label: 'MSCI World Value Factor (EUR)',
    category: 'equity_funds',
    symbol: 'XDEV.DE',
    fallbackSymbol: 'iwvl.uk',
    startYear: 1995,
    values: [
      15.1, 18.2, 33.4, 9.2, 34.1, // 1995-1999
      5.8, -6.5, -31.1, 13.4, 9.8, 25.4, 11.8, -5.6, -37.2, 22.6, // 2000-2009
      16.2, -2.5, 13.7, 21.1, 18.0, 6.1, 15.8, 2.9, -6.3, 24.0, // 2010-2019
      -9.3, 31.2, -0.4, 7.7, 19.0, 11.8, // 2020-2025
    ],
  },
  {
    id: 'idx-world-quality',
    label: 'MSCI World Quality Factor (EUR)',
    category: 'equity_funds',
    symbol: 'XDEQ.DE',
    fallbackSymbol: 'iwqu.uk',
    startYear: 1995,
    values: [
      21.4, 23.1, 36.8, 22.4, 41.2, // 1995-1999
      -2.5, -10.8, -28.9, 8.2, 5.1, 24.8, 5.2, 1.1, -30.5, 28.4, // 2000-2009
      20.1, 6.2, 13.8, 23.4, 24.1, 16.0, 8.2, 10.6, -0.8, 38.6, // 2010-2019
      12.1, 35.1, -17.1, 27.6, 26.8, 5.4, // 2020-2025
    ],
  },
  {
    id: 'idx-world-momentum',
    label: 'MSCI World Momentum Factor (EUR)',
    category: 'etfs',
    symbol: 'XDEM.DE',
    fallbackSymbol: 'iwmo.uk',
    startYear: 1995,
    values: [
      18.6, 21.2, 34.9, 25.1, 56.4, // 1995-1999
      1.8, -11.4, -27.2, 11.6, 12.1, 35.2, 10.1, 6.2, -37.9, 15.2, // 2000-2009
      24.3, 6.9, 13.2, 24.8, 21.5, 15.9, 7.3, 16.0, 2.0, 30.1, // 2010-2019
      17.8, 23.3, -12.6, 8.2, 41.5, 9.6, // 2020-2025
    ],
  },
  {
    id: 'idx-world-dividend',
    label: 'Dividendos Globales (High Dividend · EUR)',
    category: 'etfs',
    symbol: 'VGWE.DE',
    fallbackSymbol: 'vhyl.as',
    startYear: 2000,
    values: [
      12.4, -2.5, -26.2, 12.8, 11.4, 22.8, 12.4, -3.5, -35.8, 24.5, // 2000-2009
      14.2, 6.5, 11.4, 17.0, 17.2, 7.8, 12.9, 4.1, -3.0, 25.4, // 2010-2019
      -8.5, 29.8, 3.2, 6.8, 19.8, 10.5, // 2020-2025
    ],
  },
  {
    id: 'idx-tech-global',
    label: 'Tecnología y Semiconductores Global (EUR)',
    category: 'etfs',
    symbol: 'QDVE.DE',
    fallbackSymbol: 'qdve.de',
    startYear: 2000,
    values: [
      -34.8, -27.4, -46.8, 23.2, -3.5, 18.4, -1.8, 5.2, -39.5, 56.8, // 2000-2009
      19.2, 5.1, 13.6, 23.8, 35.2, 17.6, 17.2, 21.8, 4.5, 52.8, // 2010-2019
      32.1, 45.2, -23.6, 52.8, 45.6, 9.4, // 2020-2025
    ],
  },
  {
    id: 'idx-global-utilities',
    label: 'Servicios Públicos Globales (Utilities · EUR)',
    category: 'etfs',
    symbol: 'UTIW.PA',
    fallbackSymbol: 'xdwu.de',
    startYear: 2000,
    values: [
      22.1, -13.4, -31.8, 6.4, 16.8, 24.5, 15.2, 7.4, -26.4, 6.2, // 2000-2009
      6.8, 2.2, 1.4, 8.9, 30.2, 4.5, 9.1, -0.5, 7.1, 24.9, // 2010-2019
      -4.1, 18.4, 1.6, -2.8, 21.2, 12.4, // 2020-2025
    ],
  },
  {
    id: 'idx-india',
    label: 'Renta Variable India (MSCI / FTSE India · EUR)',
    category: 'etfs',
    symbol: 'FLXI.DE',
    fallbackSymbol: 'qdv5.de',
    startYear: 2000,
    values: [
      -18.4, -15.2, -9.8, 48.2, 10.6, 56.8, 34.2, 54.6, -62.5, 95.8, // 2000-2009
      29.4, -35.2, 23.8, -8.1, 41.2, 4.5, 1.4, 21.8, -2.7, 9.6, // 2010-2019
      6.0, 35.8, -2.1, 16.8, 19.2, -8.5, // 2020-2025
    ],
  },
  {
    id: 'idx-china',
    label: 'MSCI China (EUR)',
    category: 'etfs',
    symbol: 'ICGA.DE',
    fallbackSymbol: 'mchi.us',
    startYear: 2000,
    values: [
      -26.4, -21.8, -28.4, 54.2, -5.2, 36.4, 64.2, 48.8, -48.5, 57.6, // 2000-2009
      12.4, -15.8, 20.6, -0.8, 22.8, 2.6, 3.8, 35.4, -14.8, 25.8, // 2010-2019
      18.6, -15.6, -16.8, -14.2, 27.1, 18.2, // 2020-2025
    ],
  },

  // ===========================================================================
  // 3. RENTA FIJA (FONDOS RF, ETFS DE BONOS Y RENTA FIJA DIRECTA EN EUR)
  // ===========================================================================
  {
    id: 'fi-money-market-eur',
    label: 'Fondo / ETF Monetario Euro (€STR)',
    category: 'fixed_income_funds',
    symbol: 'XEON.DE',
    fallbackSymbol: 'xeon.de',
    startYear: 1990,
    values: EUR_SHORT_RATE_1990_2026,
  },
  {
    id: 'fi-global-st',
    label: 'Renta Fija Global Corto Plazo (EUR Hedged)',
    category: 'fixed_income_funds',
    symbol: '0P00012I69.F',
    startYear: 1999,
    values: [
      1.8, // 1999
      5.4, 6.2, 5.1, 2.8, 2.6, 2.2, 2.1, 3.5, 4.9, 3.2, // 2000-2009
      1.9, 1.8, 2.6, 0.7, 1.6, 0.3, 0.6, -0.6, -0.9, 1.4, // 2010-2019
      1.7, -1.6, -6.2, 3.9, 3.6, 2.9, // 2020-2025
    ],
  },
  {
    id: 'fi-global-agg',
    label: 'Renta Fija Global Aggregate (EUR Hedged)',
    category: 'fixed_income_funds',
    symbol: 'VAGF.DE',
    fallbackSymbol: 'euna.de',
    startYear: 1999,
    values: [
      -1.2, // 1999
      8.1, 5.8, 8.2, 3.4, 5.2, 4.3, 1.8, 3.6, 4.8, 4.9, // 2000-2009
      3.8, 4.9, 5.4, -0.5, 7.4, 0.7, 2.4, 1.1, -1.1, 5.1, // 2010-2019
      4.2, -2.3, -13.3, 4.7, 1.6, 2.7, // 2020-2025
    ],
  },
  {
    id: 'fi-euro-gov',
    label: 'Deuda Pública Zona Euro (Bonos Estatales)',
    category: 'fixed_income_funds',
    symbol: 'EUNH.DE',
    fallbackSymbol: 'eunh.de',
    startYear: 1990,
    values: [
      3.2, 11.4, 10.6, 15.2, -2.4, 13.8, 10.1, 8.6, 11.2, -2.1, // 1990-1999
      7.1, 6.2, 9.5, 4.1, 7.6, 5.3, -0.2, 1.8, 9.1, 4.4, // 2000-2009
      1.1, 3.3, 11.1, 2.2, 13.2, 1.6, 3.2, 0.1, 0.9, 6.7, // 2010-2019
      5.0, -3.5, -18.5, 7.1, 1.9, 1.8, // 2020-2025
    ],
  },
  {
    id: 'fi-euro-gov-st',
    label: 'Deuda Pública Euro Corto Plazo (1–3 Años)',
    category: 'fixed_income_funds',
    symbol: 'CSBGE3.MI',
    fallbackSymbol: 'em13.pa',
    startYear: 1999,
    values: [
      2.1, // 1999
      4.4, 6.1, 5.6, 3.5, 3.1, 2.2, 1.6, 3.1, 6.8, 4.1, // 2000-2009
      1.4, 2.1, 3.8, 1.7, 1.9, 0.6, 0.3, -0.3, -0.3, 0.4, // 2010-2019
      0.1, -0.8, -4.9, 3.4, 3.1, 2.6, // 2020-2025
    ],
  },
  {
    id: 'fi-euro-gov-long',
    label: 'Deuda Pública Euro Largo Plazo (20+ Años)',
    category: 'fixed_income_funds',
    symbol: 'MTH.PA',
    startYear: 2000,
    values: [
      10.8, 5.2, 13.4, 3.9, 12.1, 10.4, -3.8, -1.6, 13.9, 3.2, // 2000-2009
      2.5, 8.2, 15.8, -1.4, 28.4, 2.4, 7.6, -1.5, 2.6, 15.6, // 2010-2019
      12.4, -8.1, -35.8, 8.9, -2.5, -2.8, // 2020-2025
    ],
  },
  {
    id: 'fi-euro-inflation',
    label: 'Bonos Ligados a la Inflación (Zona Euro)',
    category: 'fixed_income_funds',
    symbol: 'IBCI.DE',
    fallbackSymbol: 'ibci.de',
    startYear: 2000,
    values: [
      7.4, 5.8, 9.9, 5.4, 9.2, 6.8, -1.2, 2.6, 1.4, 9.8, // 2000-2009
      2.1, 0.6, 10.8, -3.2, 5.4, 1.1, 3.8, 1.4, -1.5, 6.5, // 2010-2019
      3.1, 6.3, -9.8, 5.7, 0.1, 1.9, // 2020-2025
    ],
  },
  {
    id: 'fi-euro-corp',
    label: 'Bonos Corporativos Grado Inversión (EUR)',
    category: 'fixed_income_funds',
    symbol: 'EUN5.DE',
    fallbackSymbol: 'ieac.uk',
    startYear: 1999,
    values: [
      0.8, // 1999
      6.1, 6.8, 8.1, 5.4, 7.4, 4.2, 0.8, 0.1, -3.4, 14.9, // 2000-2009
      4.6, 1.8, 13.5, 2.3, 8.3, -0.5, 4.7, 2.4, -1.3, 6.2, // 2010-2019
      2.7, -1.0, -13.9, 8.1, 4.7, 3.4, // 2020-2025
    ],
  },
  {
    id: 'fi-us-treasury-st',
    label: 'Bonos Tesoro EE.UU. 1–3 Años (EUR Hedged)',
    category: 'fixed_income_funds',
    symbol: 'IBTA.AS',
    startYear: 2000,
    values: [
      6.8, 7.6, 5.2, 1.9, 1.2, 1.5, 2.4, 5.9, 5.8, 0.9, // 2000-2009
      1.8, 1.4, 0.5, 0.3, 0.6, 0.2, -0.5, -1.4, -1.3, 0.7, // 2010-2019
      1.9, -1.4, -5.6, 2.2, 2.4, 2.7, // 2020-2025
    ],
  },
  {
    id: 'fi-us-treasury-eur',
    label: 'Bonos Tesoro EE.UU. sin Cobertura (EUR)',
    category: 'fixed_income',
    symbol: 'IDTL.AS',
    startYear: 2000,
    values: [
      15.2, 11.8, -6.5, -14.8, -4.6, 17.5, -7.2, -1.6, 18.8, -5.8, // 2000-2009
      13.4, 12.8, 0.2, -6.9, 19.2, 12.4, 4.4, -10.3, 5.6, 9.1, // 2010-2019
      -0.8, 4.9, -6.8, 1.0, 7.1, -6.2, // 2020-2025
    ],
  },
  {
    id: 'fi-high-yield-eur',
    label: 'Renta Fija High Yield Europa (EUR)',
    category: 'fixed_income_funds',
    symbol: 'IHYG.AS',
    startYear: 2000,
    values: [
      -5.4, 1.8, -3.6, 24.5, 13.8, 5.6, 9.8, -1.4, -31.8, 69.2, // 2000-2009
      14.3, -2.5, 26.8, 9.9, 5.4, 0.7, 9.1, 6.7, -3.6, 11.2, // 2010-2019
      2.6, 3.3, -11.4, 12.0, 8.2, 5.6, // 2020-2025
    ],
  },
  {
    id: 'fi-em-debt',
    label: 'Deuda de Mercados Emergentes (EUR Hedged)',
    category: 'fixed_income_funds',
    symbol: 'EMBE.DE',
    startYear: 2000,
    values: [
      11.6, 6.8, 12.4, 24.1, 10.6, 9.5, 7.8, 4.4, -11.8, 27.6, // 2000-2009
      11.4, 7.6, 17.2, -6.8, 5.8, 0.5, 8.4, 7.2, -7.1, 11.2, // 2010-2019
      3.5, -2.8, -20.1, 8.1, 4.8, 6.2, // 2020-2025
    ],
  },
  {
    id: 'fi-letras-es',
    label: 'Letras del Tesoro de España (12 Meses)',
    category: 'fixed_income',
    symbol: 'ECB:ES_TBILL',
    startYear: 1990,
    values: [
      14.2, 12.4, 12.1, 10.5, 7.8, 9.5, 7.2, 5.0, 3.8, 3.0, // 1990-1999
      4.5, 4.1, 3.3, 2.2, 2.1, 2.2, 3.2, 4.1, 3.9, 1.1, // 2000-2009
      1.9, 3.4, 3.0, 1.3, 0.4, 0.1, 0.0, 0.0, 0.0, 0.0, // 2010-2019
      0.0, 0.0, 1.2, 3.5, 3.3, 2.2, 2.1, // 2020-2026
    ],
  },
  {
    id: 'fi-depositos-es',
    label: 'Depósitos a Plazo Fijo EUR (Media España / UE)',
    category: 'fixed_income',
    symbol: 'ECB:DEPOSIT',
    startYear: 1990,
    values: [
      10.5, 10.2, 10.0, 9.2, 6.8, 7.6, 5.8, 4.1, 3.1, 2.6, // 1990-1999
      3.8, 3.7, 3.0, 2.1, 2.0, 2.1, 2.9, 4.0, 4.3, 2.4, // 2000-2009
      2.6, 3.2, 2.8, 1.6, 0.8, 0.4, 0.2, 0.1, 0.1, 0.1, // 2010-2019
      0.1, 0.1, 0.8, 2.9, 3.2, 2.3, 2.0, // 2020-2026
    ],
  },

  // ===========================================================================
  // 4. ORO, METALES, MATERIAS PRIMAS Y ACTIVOS REALES (EUR)
  // ===========================================================================
  {
    id: 'cmd-gold',
    label: 'Oro Físico (ETC / Lingotes · EUR)',
    category: 'gold',
    symbol: 'PPFB.DE',
    fallbackSymbol: 'sgld.uk',
    startYear: 1990,
    values: [
      -14.8, -6.5, 2.8, 26.4, -10.5, -4.2, -1.1, -10.8, -6.2, 17.6, // 1990-1999
      1.2, 8.1, 5.9, -0.2, -2.1, 35.1, 10.6, 18.4, 10.5, 21.1, // 2000-2009
      38.8, 13.7, 5.0, -31.2, 12.1, -0.3, 11.9, -0.9, 3.1, 20.8, // 2010-2019
      14.3, 3.6, 6.0, 9.3, 35.0, 44.5, // 2020-2025
    ],
  },
  {
    id: 'cmd-gold-miners',
    label: 'Mineras de Oro Globales (GDX · EUR)',
    category: 'gold',
    symbol: 'GDX',
    fallbackSymbol: 'gdx.us',
    startYear: 2007,
    values: [
      6.4, -22.8, 32.5, // 2007-2009
      43.2, -13.1, -10.8, -56.1, -1.8, -16.8, 58.2, -2.6, -4.2, 43.4, // 2010-2019
      13.6, -2.1, -2.6, 6.9, 17.2, 78.4, // 2020-2025
    ],
  },
  {
    id: 'cmd-silver',
    label: 'Plata Física (ETC / Bullion · EUR)',
    category: 'other',
    symbol: 'ISLN.L',
    fallbackSymbol: 'slv.us',
    startYear: 1995,
    values: [
      2.1, -2.8, 41.2, -22.6, 25.4, // 1995-1999
      -8.5, 4.9, -11.4, 3.6, 5.1, 49.4, 30.8, 4.2, -19.5, 44.2, // 2000-2009
      96.4, -6.8, 7.1, -38.4, -8.5, -1.8, 19.2, -6.9, -4.8, 17.8, // 2010-2019
      35.2, -5.2, 9.4, -3.5, 29.5, 52.8, // 2020-2025
    ],
  },
  {
    id: 'cmd-broad',
    label: 'Materias Primas Diversificadas (Bloomberg Comm. · EUR)',
    category: 'other',
    symbol: 'SXRS.DE',
    fallbackSymbol: 'cmod.uk',
    startYear: 2000,
    values: [
      41.2, -14.8, 6.2, 3.8, 1.4, 38.6, -8.4, 5.2, -32.4, 15.8, // 2000-2009
      24.9, -10.6, -2.9, -13.5, -5.8, -16.1, 15.4, -10.8, -7.1, 9.9, // 2010-2019
      -11.2, 36.4, 23.2, -10.8, 12.1, 3.8, // 2020-2025
    ],
  },
  {
    id: 'alt-real-estate-es',
    label: 'Inmobiliario Residencial España (Precio + Alquiler Neto Est.)',
    category: 'other',
    startYear: 1995,
    values: [
      6.8, 5.4, 6.2, 9.4, 13.8, // 1995-1999
      16.2, 17.4, 19.2, 20.1, 18.6, 15.8, 12.4, 8.2, -1.8, -3.2, // 2000-2009
      -0.8, -4.4, -9.8, -5.2, 3.8, 7.2, 8.4, 9.8, 10.4, 8.6, // 2010-2019
      4.5, 7.8, 10.6, 7.9, 12.1, 11.4, // 2020-2025
    ],
    notes: 'Estimación orientativa combinando índice IPV (INE) + renta neta media.',
  },
  {
    id: 'alt-crowdlending',
    label: 'Crowdfunding Inmobiliario / Crowdlending EUR (Referencia)',
    category: 'other',
    startYear: 2015,
    values: [
      8.5, 9.2, 9.6, 9.8, 9.5, // 2015-2019
      7.2, 8.8, 9.4, 10.2, 10.5, 9.8, // 2020-2025
    ],
    notes: 'Rentabilidad anual bruta media de referencia en plataformas europeas.',
  },

  // ===========================================================================
  // 5. CRIPTOMONEDAS Y RWA (EN EUR)
  // ===========================================================================
  {
    id: 'crypto-btc',
    label: 'Bitcoin (BTC · EUR)',
    category: 'crypto',
    symbol: 'BTC-EUR',
    fallbackSymbol: 'CRYPTO:BTC',
    startYear: 2011,
    values: [
      1520.0, 182.0, 5250.0, -52.0, 50.5, 132.0, 1165.0, -72.1, 98.4, // 2011-2019
      274.0, 71.8, -62.1, 147.2, 134.5, -15.8, // 2020-2025
    ],
  },
  {
    id: 'crypto-eth',
    label: 'Ethereum (ETH · EUR)',
    category: 'crypto',
    symbol: 'ETH-EUR',
    fallbackSymbol: 'CRYPTO:ETH',
    startYear: 2016,
    values: [
      785.0, 7950.0, -81.5, -0.4, // 2016-2019
      426.0, 434.0, -65.5, 84.5, 55.4, -22.4, // 2020-2025
    ],
  },
  {
    id: 'crypto-sol',
    label: 'Solana (SOL · EUR)',
    category: 'crypto',
    symbol: 'SOL-EUR',
    fallbackSymbol: 'CRYPTO:SOL',
    startYear: 2021,
    values: [11950.0, -93.8, 882.0, 98.5, -36.0], // 2021-2025
  },
  {
    id: 'crypto-bnb',
    label: 'BNB (EUR)',
    category: 'crypto',
    symbol: 'BNB-EUR',
    fallbackSymbol: 'CRYPTO:BNB',
    startYear: 2018,
    values: [-26.4, 128.5, 152.0, 1365.0, -49.2, 23.4, 139.2, 10.5], // 2018-2025
  },
  {
    id: 'crypto-xrp',
    label: 'XRP (EUR)',
    category: 'crypto',
    symbol: 'XRP-EUR',
    fallbackSymbol: 'CRYPTO:XRP',
    startYear: 2015,
    values: [-69.5, 10.2, 31200.0, -83.8, -44.2, 4.8, 304.0, -56.4, 75.8, 255.0, -18.5], // 2015-2025
  },
  {
    id: 'crypto-ada',
    label: 'Cardano (ADA · EUR)',
    category: 'crypto',
    symbol: 'ADA-EUR',
    fallbackSymbol: 'CRYPTO:ADA',
    startYear: 2018,
    values: [-93.9, -18.2, 405.0, 675.0, -80.1, 134.8, 51.2, -52.0], // 2018-2025
  },
  {
    id: 'crypto-link',
    label: 'Chainlink (LINK · EUR)',
    category: 'crypto',
    symbol: 'LINK-EUR',
    fallbackSymbol: 'CRYPTO:LINK',
    startYear: 2018,
    values: [-48.2, 520.0, 480.0, 86.2, -69.4, 158.0, 43.2, -38.4], // 2018-2025
  },
  {
    id: 'crypto-avax',
    label: 'Avalanche (AVAX · EUR)',
    category: 'crypto',
    symbol: 'AVAX-EUR',
    fallbackSymbol: 'CRYPTO:AVAX',
    startYear: 2021,
    values: [3580.0, -89.4, 241.0, -1.8, -58.0], // 2021-2025
  },
  {
    id: 'crypto-sui',
    label: 'Sui (SUI · EUR)',
    category: 'crypto',
    symbol: 'SUI20947-EUR',
    fallbackSymbol: 'CRYPTO:SUI',
    startYear: 2024,
    values: [462.0, -54.0], // 2024-2025
  },
  {
    id: 'crypto-dot',
    label: 'Polkadot (DOT · EUR)',
    category: 'crypto',
    symbol: 'DOT-EUR',
    fallbackSymbol: 'CRYPTO:DOT',
    startYear: 2021,
    values: [208.0, -82.8, 84.5, -14.6, -64.0], // 2021-2025
  },
  {
    id: 'crypto-ton',
    label: 'Toncoin (TON · EUR)',
    category: 'crypto',
    symbol: 'TON11419-EUR',
    fallbackSymbol: 'CRYPTO:TON',
    startYear: 2022,
    values: [-34.5, 2.4, 152.0, -68.0], // 2022-2025
  },
  {
    id: 'crypto-doge',
    label: 'Dogecoin (DOGE · EUR)',
    category: 'crypto',
    symbol: 'DOGE-EUR',
    fallbackSymbol: 'CRYPTO:DOGE',
    startYear: 2015,
    values: [-12.0, 52.0, 3450.0, -73.0, -12.8, 112.0, 3850.0, -56.4, 23.8, 272.0, -56.0], // 2015-2025
  },
  {
    id: 'crypto-ltc',
    label: 'Litecoin (LTC · EUR)',
    category: 'crypto',
    symbol: 'LTC-EUR',
    fallbackSymbol: 'CRYPTO:LTC',
    startYear: 2015,
    values: [42.0, 29.0, 4420.0, -86.2, 38.5, 178.0, 26.8, -49.1, 1.2, 50.8, -28.0], // 2015-2025
  },
  {
    id: 'crypto-aave',
    label: 'Aave (AAVE · EUR)',
    category: 'crypto',
    symbol: 'AAVE-EUR',
    fallbackSymbol: 'CRYPTO:AAVE',
    startYear: 2021,
    values: [208.0, -78.2, 102.0, 202.0, -45.0], // 2021-2025
  },
  {
    id: 'crypto-uni',
    label: 'Uniswap (UNI · EUR)',
    category: 'crypto',
    symbol: 'UNI7083-EUR',
    fallbackSymbol: 'CRYPTO:UNI',
    startYear: 2021,
    values: [256.0, -67.8, 35.2, 95.4, -52.0], // 2021-2025
  },
  {
    id: 'crypto-usd-stable',
    label: 'Stablecoins USD (USDC / USDT · Efecto EUR/USD)',
    category: 'crypto',
    symbol: 'EURUSD=X',
    startYear: 1990,
    values: USD_VS_EUR_1990_2025,
    notes: 'En euros, una stablecoin USD refleja la variación anual del tipo de cambio USD/EUR.',
  },
  {
    id: 'crypto-rwa-tbills',
    label: 'RWA Bonos Tesoro EE.UU. On-Chain (USDY / sUSDS / BUIDL · EUR)',
    category: 'crypto',
    symbol: 'SGOV',
    startYear: 2020,
    values: [-7.8, 7.5, 8.2, 1.9, 11.8, -7.6], // 2020-2025 (T-Bills USD + efecto EUR/USD)
  },

  // ===========================================================================
  // 6. ACCIONES PRINCIPALES EMBEBIDAS (EL SCRIPT AÑADE LAS 180 COMPLETAS EN EUR)
  // ===========================================================================
  {
    id: 'stock-nvda',
    label: 'NVIDIA Corp. (NVDA · EUR)',
    category: 'stocks',
    symbol: 'NVDA',
    fallbackSymbol: 'nvda.us',
    startYear: 2000,
    values: [
      49.5, 331.0, -85.4, 65.2, -6.2, 78.4, 83.2, 24.1, -75.8, 126.4, // 2000-2009
      -12.4, -7.2, -13.1, 25.8, 43.2, 85.4, 235.2, 59.8, -27.8, 80.2, // 2010-2019
      104.2, 142.4, -47.2, 229.8, 189.2, 22.8, // 2020-2025
    ],
  },
  {
    id: 'stock-aapl',
    label: 'Apple Inc. (AAPL · EUR)',
    category: 'stocks',
    symbol: 'AAPL',
    fallbackSymbol: 'aapl.us',
    startYear: 1990,
    values: [
      10.2, 34.8, 17.6, -46.8, 22.4, -22.8, -30.4, -26.5, 192.0, 192.5, // 1990-1999
      -68.8, 55.6, -44.2, 24.4, 178.5, 155.4, 6.2, 111.2, -54.8, 140.2, // 2000-2009
      63.8, 29.5, 29.8, 3.2, 59.8, 7.9, 16.2, 29.8, -1.2, 92.8, // 2010-2019
      67.6, 44.5, -22.2, 44.2, 38.6, -3.5, // 2020-2025
    ],
  },
  {
    id: 'stock-msft',
    label: 'Microsoft Corp. (MSFT · EUR)',
    category: 'stocks',
    symbol: 'MSFT',
    fallbackSymbol: 'msft.us',
    startYear: 1990,
    values: [
      54.2, 126.8, 27.4, 2.2, 38.6, 34.5, 97.4, 80.2, 100.4, 96.5, // 1990-1999
      -60.2, 61.2, -33.8, -11.4, 0.8, 13.4, 4.1, 9.2, -41.5, 56.2, // 2000-2009
      -0.2, -1.5, 3.8, 37.9, 44.8, 36.2, 18.8, 23.2, 26.2, 60.8, // 2010-2019
      30.8, 63.4, -23.5, 53.4, 20.6, 2.1, // 2020-2025
    ],
  },
  {
    id: 'stock-amzn',
    label: 'Amazon.com Inc. (AMZN · EUR)',
    category: 'stocks',
    symbol: 'AMZN',
    fallbackSymbol: 'amzn.us',
    startYear: 1998,
    values: [
      895.0, 65.2, // 1998-1999
      -78.2, -26.5, 48.2, 131.6, -21.8, 21.8, -24.5, 112.4, -41.8, 155.4, // 2000-2009
      43.2, -0.8, 42.1, 52.1, -11.6, 142.8, 14.5, 36.4, 34.4, 25.8, // 2010-2019
      62.4, 9.8, -46.5, 75.2, 53.8, -6.2, // 2020-2025
    ],
  },
  {
    id: 'stock-googl',
    label: 'Alphabet Inc. (GOOGL · EUR)',
    category: 'stocks',
    symbol: 'GOOGL',
    fallbackSymbol: 'googl.us',
    startYear: 2005,
    values: [
      146.2, -0.8, 36.2, -53.2, 96.8, // 2005-2009
      2.4, 12.2, 7.6, 51.8, 7.2, 63.5, 5.1, 16.5, 3.8, 31.1, // 2010-2019
      20.2, 77.6, -35.2, 53.6, 44.2, 46.8, // 2020-2025
    ],
  },
  {
    id: 'stock-meta',
    label: 'Meta Platforms (META · EUR)',
    category: 'stocks',
    symbol: 'META',
    fallbackSymbol: 'meta.us',
    startYear: 2013,
    values: [
      96.4, 62.1, 49.4, 13.5, 34.2, -22.2, 59.8, // 2013-2019
      22.1, 32.1, -62.0, 185.2, 76.5, 0.8, // 2020-2025
    ],
  },
  {
    id: 'stock-tsla',
    label: 'Tesla Inc. (TSLA · EUR)',
    category: 'stocks',
    symbol: 'TSLA',
    fallbackSymbol: 'tsla.us',
    startYear: 2011,
    values: [
      10.6, 16.4, 328.0, 67.5, 20.1, -8.1, 27.6, 11.8, 28.5, // 2011-2019
      674.0, 60.8, -62.8, 95.8, 73.1, -1.8, // 2020-2025
    ],
  },
  {
    id: 'stock-asml',
    label: 'ASML Holding (ASML · EUR)',
    category: 'stocks',
    symbol: 'ASML.AS',
    fallbackSymbol: 'asml.nl',
    startYear: 1996,
    values: [
      54.2, 92.4, 42.1, 312.0, // 1996-1999
      -34.2, -16.8, -56.4, 88.2, -23.5, 42.1, 11.4, 18.6, -39.4, 88.6, // 2000-2009
      23.2, 14.8, 52.4, 44.1, 33.8, -6.5, 30.8, 38.2, -4.2, 94.6, // 2010-2019
      52.1, 79.4, -27.8, 36.8, 0.9, 32.4, // 2020-2025
    ],
  },
  {
    id: 'stock-itx',
    label: 'Inditex (ITX · EUR)',
    category: 'stocks',
    symbol: 'ITX.MC',
    fallbackSymbol: 'itx.es',
    startYear: 2002,
    values: [
      6.4, -27.8, 38.2, 28.6, 48.2, 5.4, -21.8, 41.2, // 2002-2009
      33.8, 16.2, 71.4, 16.5, 1.2, 37.8, 4.9, -7.8, -20.2, 46.8, // 2010-2019
      -15.6, 13.4, -9.8, 64.2, 29.8, 12.4, // 2020-2025
    ],
  },
  {
    id: 'stock-ibe',
    label: 'Iberdrola (IBE · EUR)',
    category: 'stocks',
    symbol: 'IBE.MC',
    fallbackSymbol: 'ibe.es',
    startYear: 2000,
    values: [
      18.2, 14.6, -2.4, 21.8, 25.4, 28.1, 46.2, 27.4, -34.2, 10.6, // 2000-2009
      -7.8, -11.4, -4.2, 18.4, 27.6, 22.1, 0.8, 8.9, 13.4, 37.8, // 2010-2019
      32.4, -6.8, 9.6, 13.2, 17.8, 42.5, // 2020-2025
    ],
  },
  {
    id: 'stock-rddt',
    label: 'Reddit Inc. (RDDT · EUR)',
    category: 'stocks',
    symbol: 'RDDT',
    fallbackSymbol: 'rddt.us',
    startYear: 2025,
    values: [24.2], // 2025 (IPO marzo 2024; primer año natural completo 2025)
  },
];

function buildBaselineSeriesMap(): Readonly<Record<string, HistoricalSeries>> {
  const map: Record<string, HistoricalSeries> = {
    'cash-eur-zero': {
      id: 'cash-eur-zero',
      label: 'Cuentas No Remuneradas / Efectivo (0,00%)',
      category: 'non_remunerated_account',
      currency: 'EUR',
      source: 'baseline',
      lastUpdatedAt: BASELINE_UPDATED_AT,
      annualReturns: buildConstantSeriesMap(
        HISTORICAL_MIN_YEAR,
        HISTORICAL_MAX_YEAR,
        0,
      ),
      notes: 'Efectivo sin remuneración: rentabilidad nominal fija del 0,00% anual.',
    },
  };

  for (const def of SERIES_DEFINITIONS) {
    map[def.id] = createSeries(def);
  }

  return map;
}

export const BASELINE_RETURNS_DATABASE: HistoricalReturnsDatabase = {
  schemaVersion: 1,
  baseCurrency: 'EUR',
  minYear: HISTORICAL_MIN_YEAR,
  maxYear: HISTORICAL_MAX_YEAR,
  lastUpdatedAt: BASELINE_UPDATED_AT,
  series: buildBaselineSeriesMap(),
};