#!/usr/bin/env node
/**
 * Motor multi-API de actualización mensual de rentabilidades anuales en EUR (1990–hoy).
 *
 * Cascada de fuentes con respaldo automático:
 *  1. Banco Central Europeo (BCE) -> Curva oficial Facilidad de Depósito con forward-fill
 *  2. Yahoo Finance (v8 chart, velas 1mo desde 1989 con ajuste de zona horaria gmtoffset)
 *  3. CryptoCompare (histoday EUR) -> Respaldo automático para criptomonedas
 *  4. Stooq (CSV mensual) -> Respaldo automático para acciones y ETFs
 *
 * Conversión a EUR:
 *  Combina cierres históricos oficiales ECU/EUR 1989–2003 + FX en vivo de Yahoo 2004–hoy.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const STOCKS_CATALOG_PATH = path.join(
  ROOT_DIR,
  'src',
  'data',
  'catalog',
  'stocksCatalog.ts',
);
const OUTPUT_PATH = path.join(
  ROOT_DIR,
  'public',
  'data',
  'returns-database.json',
);

const MIN_YEAR = 1990;
const CURRENT_YEAR = new Date().getUTCFullYear();
// 1989-01-01T00:00:00Z -> mantiene <40 años para que Yahoo NUNCA degrade 1mo a 3mo
const YAHOO_PERIOD1 = Math.floor(Date.UTC(MIN_YEAR - 1, 0, 1) / 1000);
const CONCURRENCY = 5;
const BATCH_DELAY_MS = 250;
const REQUEST_TIMEOUT_MS = 12000;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Cierres históricos de fin de año USD por 1 EUR (1989–1998 ECU sintético, 1999–2003 BCE)
 * para cubrir los años previos al inicio de `EURUSD=X` en Yahoo Finance (dic 2003).
 */
const HISTORICAL_EURUSD_PRE_2004 = {
  1989: 1.197,
  1990: 1.363,
  1991: 1.341,
  1992: 1.211,
  1993: 1.116,
  1994: 1.23,
  1995: 1.314,
  1996: 1.253,
  1997: 1.104,
  1998: 1.167,
  1999: 1.005,
  2000: 0.931,
  2001: 0.881,
  2002: 1.049,
  2003: 1.263,
};

/** Empresas privadas (Pre-IPO) sin cotización pública todavía */
const PRIVATE_PRE_IPO_SLUGS = new Set(['spcx', 'ant', 'stripe', 'openai']);

// =============================================================================
// 1. SERIES UNIFICADAS (BENCHMARKS, RENTA FIJA, ORO, CRIPTO)
// =============================================================================

const BENCHMARK_SPECS = [
  // Efectivo y liquidez
  {
    id: 'cash-eur-zero',
    label: 'Cuentas No Remuneradas / Efectivo (0,00%)',
    category: 'non_remunerated_account',
    kind: 'constant_zero',
  },
  {
    id: 'cash-eur-remunerated',
    label: 'Cuentas Remuneradas EUR (Curva BCE / €STR)',
    category: 'remunerated_account',
    kind: 'ecb',
    symbol: 'ECB:DFR',
    fallbackSymbol: 'ECB:ESTR',
  },

  // Índices RV (Fondos RV + ETFs unificados)
  { id: 'idx-msci-world', label: 'MSCI World (Desarrollados · EUR)', category: 'equity_funds', symbol: 'IWDA.AS', fallbackSymbol: 'iwda.uk' },
  { id: 'idx-msci-acwi-imi', label: 'MSCI ACWI IMI / FTSE All-World (Global Completo · EUR)', category: 'equity_funds', symbol: 'VWCE.DE', fallbackSymbol: 'spyi.de' },
  { id: 'idx-msci-world-hedged', label: 'MSCI World EUR Hedged (Divisa Cubierta)', category: 'equity_funds', symbol: 'IWDE.AS', fallbackSymbol: 'iwde.uk' },
  { id: 'idx-sp500', label: 'S&P 500 (EE.UU. · EUR)', category: 'equity_funds', symbol: 'SXR8.DE', fallbackSymbol: '^spx' },
  { id: 'idx-sp500-ew', label: 'S&P 500 Equiponderado (Equal Weight · EUR)', category: 'equity_funds', symbol: 'XDEW.DE', fallbackSymbol: 'rsp.us' },
  { id: 'idx-nasdaq-100', label: 'Nasdaq 100 (Tecnología EE.UU. · EUR)', category: 'equity_funds', symbol: 'SXRV.DE', fallbackSymbol: '^ndq' },
  { id: 'idx-msci-europe', label: 'MSCI Europe / Stoxx 600 (Europa Desarrollada · EUR)', category: 'equity_funds', symbol: 'IMAE.AS', fallbackSymbol: 'vgk.us' },
  { id: 'idx-euro-stoxx-50', label: 'Euro Stoxx 50 (Zona Euro · EUR)', category: 'equity_funds', symbol: 'SXRT.DE', fallbackSymbol: '^stoxx50e' },
  { id: 'idx-ibex-35', label: 'IBEX 35 (Bolsa Española · EUR)', category: 'equity_funds', symbol: '^IBEX', fallbackSymbol: '^ibex' },
  { id: 'idx-msci-em', label: 'MSCI Emerging Markets (Mercados Emergentes · EUR)', category: 'equity_funds', symbol: 'IS3N.DE', fallbackSymbol: 'eem.us' },
  { id: 'idx-msci-japan', label: 'MSCI Japan (Japón · EUR)', category: 'equity_funds', symbol: 'IJPA.AS', fallbackSymbol: 'ewj.us' },
  { id: 'idx-pacific-ex-japan', label: 'MSCI Pacific ex-Japan (Australia, HK, Singapur · EUR)', category: 'equity_funds', symbol: 'CPXJ.AS', fallbackSymbol: 'epp.us' },
  { id: 'idx-world-small-cap', label: 'MSCI World Small Cap (Pequeñas Compañías · EUR)', category: 'equity_funds', symbol: 'IUSN.DE', fallbackSymbol: 'iusn.de' },
  { id: 'idx-global-reits', label: 'Inmobiliario Cotizado Global (REITs · EUR)', category: 'equity_funds', symbol: 'EPRA.PA', fallbackSymbol: 'iwdp.uk' },
  { id: 'idx-world-value', label: 'MSCI World Value Factor (EUR)', category: 'equity_funds', symbol: 'XDEV.DE', fallbackSymbol: 'iwvl.uk' },
  { id: 'idx-world-quality', label: 'MSCI World Quality Factor (EUR)', category: 'equity_funds', symbol: 'XDEQ.DE', fallbackSymbol: 'iwqu.uk' },
  { id: 'idx-world-momentum', label: 'MSCI World Momentum Factor (EUR)', category: 'etfs', symbol: 'XDEM.DE', fallbackSymbol: 'iwmo.uk' },
  { id: 'idx-world-dividend', label: 'Dividendos Globales (High Dividend · EUR)', category: 'etfs', symbol: 'VGWE.DE', fallbackSymbol: 'vhyl.as' },
  { id: 'idx-tech-global', label: 'Tecnología y Semiconductores Global (EUR)', category: 'etfs', symbol: 'QDVE.DE', fallbackSymbol: 'qdve.de' },
  { id: 'idx-global-utilities', label: 'Servicios Públicos Globales (Utilities · EUR)', category: 'etfs', symbol: 'XDWU.DE', fallbackSymbol: 'jxi.us' },
  { id: 'idx-india', label: 'Renta Variable India (MSCI / FTSE India · EUR)', category: 'etfs', symbol: 'FLXI.DE', fallbackSymbol: 'qdv5.de' },
  { id: 'idx-china', label: 'MSCI China (EUR)', category: 'etfs', symbol: 'ICGA.DE', fallbackSymbol: 'mchi.us' },

  // Renta fija y monetarios
  { id: 'fi-money-market-eur', label: 'Fondo / ETF Monetario Euro (€STR)', category: 'fixed_income_funds', symbol: 'XEON.DE', fallbackSymbol: 'xeon.de' },
  {
    id: 'fi-global-st',
    label: 'Renta Fija Global Corto Plazo (EUR Hedged)',
    category: 'fixed_income_funds',
    symbol: '0P00012I69.F',
    altSymbols: ['VAGF.DE'],
  },
  { id: 'fi-global-agg', label: 'Renta Fija Global Aggregate (EUR Hedged)', category: 'fixed_income_funds', symbol: 'VAGF.DE', fallbackSymbol: 'euna.de' },
  { id: 'fi-euro-gov', label: 'Deuda Pública Zona Euro (Bonos Estatales)', category: 'fixed_income_funds', symbol: 'EUNH.DE', fallbackSymbol: 'eunh.de' },
  { id: 'fi-euro-gov-st', label: 'Deuda Pública Euro Corto Plazo (1–3 Años)', category: 'fixed_income_funds', symbol: 'CSBGE3.MI', fallbackSymbol: 'em13.pa' },
  { id: 'fi-euro-gov-long', label: 'Deuda Pública Euro Largo Plazo (20+ Años)', category: 'fixed_income_funds', symbol: 'IBGL.AS', fallbackSymbol: 'ibgl.uk' },
  { id: 'fi-euro-inflation', label: 'Bonos Ligados a la Inflación (Zona Euro)', category: 'fixed_income_funds', symbol: 'IBCI.DE', fallbackSymbol: 'ibci.de' },
  { id: 'fi-euro-corp', label: 'Bonos Corporativos Grado Inversión (EUR)', category: 'fixed_income_funds', symbol: 'EUN5.DE', fallbackSymbol: 'ieac.uk' },
  { id: 'fi-us-treasury-st', label: 'Bonos Tesoro EE.UU. 1–3 Años (EUR)', category: 'fixed_income_funds', symbol: 'IBTA.L', fallbackSymbol: 'shy.us' },
  { id: 'fi-us-treasury-eur', label: 'Bonos Tesoro EE.UU. Largo Plazo sin Cobertura (EUR)', category: 'fixed_income', symbol: 'IDTL.L', fallbackSymbol: 'tlt.us' },
  { id: 'fi-high-yield-eur', label: 'Renta Fija High Yield Europa (EUR)', category: 'fixed_income_funds', symbol: 'IHYG.L', fallbackSymbol: 'eunw.de' },
  { id: 'fi-em-debt', label: 'Deuda de Mercados Emergentes (EUR Hedged)', category: 'fixed_income_funds', symbol: 'EMBE.L', fallbackSymbol: 'emb.us' },

  // Oro y materias primas
  { id: 'cmd-gold', label: 'Oro Físico (ETC / Lingotes · EUR)', category: 'gold', symbol: 'SGLD.L', fallbackSymbol: 'gld.us' },
  { id: 'cmd-gold-miners', label: 'Mineras de Oro Globales (GDX · EUR)', category: 'gold', symbol: 'GDX', fallbackSymbol: 'gdx.us' },
  { id: 'cmd-silver', label: 'Plata Física (ETC / Bullion · EUR)', category: 'other', symbol: 'ISLN.L', fallbackSymbol: 'slv.us' },
  { id: 'cmd-broad', label: 'Materias Primas Diversificadas (Bloomberg Comm. · EUR)', category: 'other', symbol: 'SXRS.DE', fallbackSymbol: 'cmod.uk' },

  // Criptomonedas y RWA
  { id: 'crypto-btc', label: 'Bitcoin (BTC · EUR)', category: 'crypto', kind: 'crypto', symbol: 'BTC-EUR', cryptoSymbol: 'BTC' },
  { id: 'crypto-eth', label: 'Ethereum (ETH · EUR)', category: 'crypto', kind: 'crypto', symbol: 'ETH-EUR', cryptoSymbol: 'ETH' },
  { id: 'crypto-sol', label: 'Solana (SOL · EUR)', category: 'crypto', kind: 'crypto', symbol: 'SOL-EUR', cryptoSymbol: 'SOL' },
  { id: 'crypto-bnb', label: 'BNB (EUR)', category: 'crypto', kind: 'crypto', symbol: 'BNB-EUR', cryptoSymbol: 'BNB' },
  { id: 'crypto-xrp', label: 'XRP (EUR)', category: 'crypto', kind: 'crypto', symbol: 'XRP-EUR', cryptoSymbol: 'XRP' },
  { id: 'crypto-ada', label: 'Cardano (ADA · EUR)', category: 'crypto', kind: 'crypto', symbol: 'ADA-EUR', cryptoSymbol: 'ADA' },
  { id: 'crypto-link', label: 'Chainlink (LINK · EUR)', category: 'crypto', kind: 'crypto', symbol: 'LINK-EUR', cryptoSymbol: 'LINK' },
  { id: 'crypto-avax', label: 'Avalanche (AVAX · EUR)', category: 'crypto', kind: 'crypto', symbol: 'AVAX-EUR', cryptoSymbol: 'AVAX' },
  { id: 'crypto-sui', label: 'Sui (SUI · EUR)', category: 'crypto', kind: 'crypto', symbol: 'SUI20947-USD', altSymbols: ['SUI-USD'], cryptoSymbol: 'SUI' },
  { id: 'crypto-dot', label: 'Polkadot (DOT · EUR)', category: 'crypto', kind: 'crypto', symbol: 'DOT-EUR', cryptoSymbol: 'DOT' },
  {
    id: 'crypto-ton',
    label: 'Toncoin (TON · EUR)',
    category: 'crypto',
    kind: 'crypto',
    symbol: 'TON11419-USD',
    altSymbols: ['TON-USD', 'TON11419-EUR'],
    cryptoSymbol: 'TONCOIN',
    altCryptoSymbols: ['TON'],
  },
  { id: 'crypto-doge', label: 'Dogecoin (DOGE · EUR)', category: 'crypto', kind: 'crypto', symbol: 'DOGE-EUR', cryptoSymbol: 'DOGE' },
  { id: 'crypto-ltc', label: 'Litecoin (LTC · EUR)', category: 'crypto', kind: 'crypto', symbol: 'LTC-EUR', cryptoSymbol: 'LTC' },
  { id: 'crypto-aave', label: 'Aave (AAVE · EUR)', category: 'crypto', kind: 'crypto', symbol: 'AAVE-EUR', cryptoSymbol: 'AAVE' },
  { id: 'crypto-uni', label: 'Uniswap (UNI · EUR)', category: 'crypto', kind: 'crypto', symbol: 'UNI7083-EUR', cryptoSymbol: 'UNI' },
  { id: 'crypto-usd-stable', label: 'Stablecoins USD (USDC / USDT · Efecto EUR/USD)', category: 'crypto', kind: 'usd_fx' },
  { id: 'crypto-rwa-tbills', label: 'RWA Bonos Tesoro EE.UU. On-Chain (USDY / sUSDS / BUIDL · EUR)', category: 'crypto', symbol: 'SGOV', fallbackSymbol: 'bil.us' },
];

/**
 * Overrides explícitos para tickers con mercados múltiples, ADRs líquidos o splits rotos en KRX.
 */
const STOCK_SYMBOL_OVERRIDES = {
  brkb: { symbol: 'BRK-B', fallbackSymbol: 'brk-b.us' },
  nvo: { symbol: 'NVO', fallbackSymbol: 'nvo.us' },
  nesn: { symbol: 'NESN.SW', fallbackSymbol: 'nesn.ch' },
  azn: { symbol: 'AZN', fallbackSymbol: 'azn.us' },
  shel: { symbol: 'SHEL', fallbackSymbol: 'shel.us' },
  race: { symbol: 'RACE.MI', fallbackSymbol: 'race.us' },
  fer: { symbol: 'FER.MC', fallbackSymbol: 'fer.es' },
  ntdoy: { symbol: '7974.T', fallbackSymbol: 'ntdoy.us' },
  tcehy: { symbol: '0700.HK', fallbackSymbol: 'tcehy.us' },
  byd: { symbol: '1211.HK', fallbackSymbol: '1211.hk' },
  samsung: { symbol: 'SMSN.IL', fallbackSymbol: 'smsn.uk' },
  shop: { symbol: 'SHOP', fallbackSymbol: 'shop.us' },
  tm: { symbol: 'TM', fallbackSymbol: 'tm.us' },
  sony: { symbol: 'SONY', fallbackSymbol: 'sony.us' },
  baba: { symbol: 'BABA', fallbackSymbol: 'baba.us' },
  hdb: { symbol: 'HDB', fallbackSymbol: 'hdb.us' },
};

// =============================================================================
// 2. UTILIDADES DE RED Y CÁLCULO
// =============================================================================

function roundTo2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/csv, text/plain, */*',
      },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url) {
  const text = await fetchText(url);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Convierte cierres de fin de año en una divisa dada a rentabilidades anuales en EUR.
 * `fxTable` almacena cuántas unidades de la divisa equivalen a 1 EUR (ej. EURUSD=X -> 1.08).
 */
function computeAnnualEurReturns(yearEndCloses, nativeCurrency, fxTables) {
  const currency = (nativeCurrency || 'USD').toUpperCase();
  const isPence = nativeCurrency === 'GBp' || nativeCurrency === 'GBX';
  const normalizedCurrency = isPence ? 'GBP' : currency;

  const fxMap = normalizedCurrency === 'EUR' ? null : fxTables[normalizedCurrency];

  const years = [...yearEndCloses.keys()]
    .filter((y) => y >= MIN_YEAR - 1 && y <= CURRENT_YEAR)
    .sort((a, b) => a - b);

  if (years.length < 2) return {};

  const annualReturns = {};

  for (let i = 1; i < years.length; i += 1) {
    const prevYear = years[i - 1];
    const currYear = years[i];
    if (currYear !== prevYear + 1 || currYear < MIN_YEAR) continue;

    const prevPrice = yearEndCloses.get(prevYear);
    const currPrice = yearEndCloses.get(currYear);
    if (!prevPrice || !currPrice || prevPrice <= 0 || currPrice <= 0) continue;

    let ratio = currPrice / prevPrice;

    if (fxMap) {
      const prevFx = fxMap.get(prevYear);
      const currFx = fxMap.get(currYear);
      if (prevFx && currFx && prevFx > 0 && currFx > 0) {
        ratio = (currPrice / currFx) / (prevPrice / prevFx);
      }
    }

    const pct = (ratio - 1) * 100;
    if (Number.isFinite(pct) && pct > -99.99 && pct < 100000) {
      annualReturns[String(currYear)] = roundTo2(pct);
    }
  }

  return annualReturns;
}

// =============================================================================
// 3. PROVEEDORES DE DATOS (YAHOO, CRYPTOCOMPARE, STOOQ, BCE)
// =============================================================================

async function fetchYahooMonthlyCloses(symbol) {
  const period2 = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol,
  )}?period1=${YAHOO_PERIOD1}&period2=${period2}&interval=1mo&includeAdjustedClose=true`;

  const payload = await fetchJson(url);
  const result = payload?.chart?.result?.[0];
  if (!result) return null;

  const timestamps = result.timestamp;
  const adjCloses = result.indicators?.adjclose?.[0]?.adjclose;
  const rawCloses = result.indicators?.quote?.[0]?.close;
  const closes = Array.isArray(adjCloses) ? adjCloses : rawCloses;
  const gmtOffsetSec =
    typeof result.meta?.gmtoffset === 'number' ? result.meta.gmtoffset : 0;

  if (!Array.isArray(timestamps) || !Array.isArray(closes)) return null;

  const yearEndCloses = new Map();
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = timestamps[i];
    const val = closes[i] ?? rawCloses?.[i];
    if (
      typeof ts !== 'number' ||
      typeof val !== 'number' ||
      !Number.isFinite(val) ||
      val <= 0
    ) {
      continue;
    }
    const exchangeLocalDate = new Date((ts + gmtOffsetSec) * 1000);
    const year = exchangeLocalDate.getUTCFullYear();
    yearEndCloses.set(year, val);
  }

  if (yearEndCloses.size < 2) return null;

  return {
    currency: result.meta?.currency || 'USD',
    yearEndCloses,
  };
}

async function fetchStooqMonthlyCloses(stooqSymbol) {
  const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(
    stooqSymbol.toLowerCase(),
  )}&i=m`;
  const csv = await fetchText(url);
  if (!csv || csv.includes('No data') || !csv.startsWith('Date,')) return null;

  const lines = csv.trim().split(/\r?\n/);
  const yearEndCloses = new Map();

  for (let i = 1; i < lines.length; i += 1) {
    const parts = lines[i].split(',');
    if (parts.length < 5) continue;
    const year = Number(parts[0].slice(0, 4));
    const close = Number(parts[4]);
    if (Number.isInteger(year) && Number.isFinite(close) && close > 0) {
      yearEndCloses.set(year, close);
    }
  }

  if (yearEndCloses.size < 2) return null;

  const lower = stooqSymbol.toLowerCase();
  const currency =
    lower.endsWith('.de') ||
    lower.endsWith('.fr') ||
    lower.endsWith('.es') ||
    lower.endsWith('.nl') ||
    lower.endsWith('.as') ||
    lower.endsWith('.pa') ||
    lower.endsWith('.mi') ||
    lower === '^ibex' ||
    lower === '^stoxx50e'
      ? 'EUR'
      : lower.endsWith('.uk')
        ? 'GBP'
        : lower.endsWith('.ch')
          ? 'CHF'
          : lower.endsWith('.hk')
            ? 'HKD'
            : 'USD';

  return { currency, yearEndCloses };
}

async function fetchCryptoCompareAnnualEur(cryptoSymbol) {
  const url = `https://min-api.cryptocompare.com/data/v2/histoday?fsym=${encodeURIComponent(
    cryptoSymbol,
  )}&tsym=EUR&allData=true`;
  const payload = await fetchJson(url);
  const points = payload?.Data?.Data;
  if (!Array.isArray(points) || points.length < 60) return null;

  const yearEndCloses = new Map();
  for (const pt of points) {
    if (
      typeof pt?.time !== 'number' ||
      typeof pt?.close !== 'number' ||
      pt.close <= 0
    ) {
      continue;
    }
    const year = new Date(pt.time * 1000).getUTCFullYear();
    yearEndCloses.set(year, pt.close);
  }

  return { currency: 'EUR', yearEndCloses };
}

/**
 * Descarga la tasa oficial de facilidad de depósito del Banco Central Europeo (BCE)
 * y aplica forward-fill sobre todos los años (1999–hoy) para cubrir años sin cambios de tipos.
 */
async function fetchEcbAnnualDepositRates() {
  const url =
    'https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.DFR.LEV?format=csvdata&startPeriod=1999-01-01';
  const csv = await fetchText(url);
  if (!csv || !csv.includes('TIME_PERIOD')) return null;

  const lines = csv.trim().split(/\r?\n/);
  const headers = lines[0].split(',');
  const dateIdx = headers.indexOf('TIME_PERIOD');
  const valIdx = headers.indexOf('OBS_VALUE');
  if (dateIdx < 0 || valIdx < 0) return null;

  const observations = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',');
    const dateStr = cols[dateIdx];
    const rate = Number(cols[valIdx]);
    if (!dateStr || !Number.isFinite(rate)) continue;

    const year = Number(dateStr.slice(0, 4));
    if (!Number.isInteger(year) || year < 1999 || year > CURRENT_YEAR) continue;
    observations.push({ dateStr, year, rate: Math.max(0, rate) });
  }

  if (observations.length === 0) return null;
  observations.sort((a, b) => a.dateStr.localeCompare(b.dateStr));

  const byYear = new Map();
  for (const obs of observations) {
    const list = byYear.get(obs.year) ?? [];
    list.push(obs.rate);
    byYear.set(obs.year, list);
  }

  const annualReturns = {};
  let lastKnownRate = observations[0].rate;

  for (let year = 1999; year <= CURRENT_YEAR; year += 1) {
    const rates = byYear.get(year);
    if (rates && rates.length > 0) {
      const avg = rates.reduce((sum, r) => sum + r, 0) / rates.length;
      annualReturns[String(year)] = roundTo2(avg);
      lastKnownRate = rates[rates.length - 1];
    } else {
      annualReturns[String(year)] = roundTo2(lastKnownRate);
    }
  }

  return annualReturns;
}

// =============================================================================
// 4. PARSEO AUTOMÁTICO DE LAS 180 ACCIONES DESDE stocksCatalog.ts
// =============================================================================

function mapStockToSymbols(slug, ticker, exchange) {
  if (PRIVATE_PRE_IPO_SLUGS.has(slug)) {
    return null;
  }

  if (STOCK_SYMBOL_OVERRIDES[slug]) {
    return STOCK_SYMBOL_OVERRIDES[slug];
  }

  const ex = exchange.toLowerCase();
  if (ex.includes('privado') || ex.includes('pre-ipo')) {
    return null;
  }

  if (ex.includes('madrid') || ex.includes('bme')) {
    return {
      symbol: ticker.includes('.') ? ticker : `${ticker}.MC`,
      fallbackSymbol: `${ticker.toLowerCase()}.es`,
    };
  }
  if (ex.includes('paris')) {
    const base = ticker.replace(/\.PA$/i, '');
    return {
      symbol: `${base}.PA`,
      fallbackSymbol: `${base.toLowerCase()}.fr`,
    };
  }
  if (ex.includes('amsterdam')) {
    const base = ticker.replace(/\.AS$/i, '');
    return {
      symbol: `${base}.AS`,
      fallbackSymbol: `${base.toLowerCase()}.nl`,
    };
  }
  if (ex.includes('xetra') || ex.includes('alemania')) {
    const base = ticker.replace(/\.DE$/i, '');
    return {
      symbol: `${base}.DE`,
      fallbackSymbol: `${base.toLowerCase()}.de`,
    };
  }
  if (ex.includes('copenhagen')) {
    return { symbol: `${ticker}.CO` };
  }
  if (ex.includes('swiss')) {
    return {
      symbol: `${ticker}.SW`,
      fallbackSymbol: `${ticker.toLowerCase()}.ch`,
    };
  }
  if (ex.includes('london')) {
    return {
      symbol: `${ticker}.L`,
      fallbackSymbol: `${ticker.toLowerCase()}.uk`,
    };
  }

  const yahooTicker = ticker.replace(/\./g, '-');
  return {
    symbol: yahooTicker,
    fallbackSymbol: `${yahooTicker.toLowerCase()}.us`,
  };
}

async function loadStockSpecsFromCatalog() {
  const source = await readFile(STOCKS_CATALOG_PATH, 'utf8');
  const startIdx = source.indexOf('const STOCK_SEEDS');
  const endIdx = source.indexOf('export const STOCKS_CATALOG');
  const block =
    startIdx >= 0 && endIdx > startIdx ? source.slice(startIdx, endIdx) : source;

  const lineRegex =
    /^\s*\['([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)'/gm;

  const specs = [];
  const privateSkipped = [];
  let match;
  while ((match = lineRegex.exec(block)) !== null) {
    const [, slug, name, , ticker, exchange] = match;
    const mapped = mapStockToSymbols(slug, ticker, exchange);
    if (!mapped) {
      privateSkipped.push(`stock-${slug}`);
      continue;
    }

    specs.push({
      id: `stock-${slug}`,
      label: `${name} · EUR`,
      category: 'stocks',
      symbol: mapped.symbol,
      ...(mapped.fallbackSymbol ? { fallbackSymbol: mapped.fallbackSymbol } : {}),
    });
  }

  return { specs, privateSkipped };
}

// =============================================================================
// 5. PROCESAMIENTO DE FX Y ACTUALIZACIÓN POR LOTES
// =============================================================================

async function loadFxTables() {
  const pairs = [
    ['USD', 'EURUSD=X'],
    ['GBP', 'EURGBP=X'],
    ['CHF', 'EURCHF=X'],
    ['DKK', 'EURDKK=X'],
    ['JPY', 'EURJPY=X'],
    ['HKD', 'EURHKD=X'],
    ['KRW', 'EURKRW=X'],
  ];

  const tables = {};
  await Promise.all(
    pairs.map(async ([code, symbol]) => {
      const res = await fetchYahooMonthlyCloses(symbol);
      if (res) {
        tables[code] = res.yearEndCloses;
      }
    }),
  );

  // Completa USD/EUR 1989–2003 antes de la serie de Yahoo para cubrir 1990–2003 en EUR
  const usdMap = new Map(
    Object.entries(HISTORICAL_EURUSD_PRE_2004).map(([y, v]) => [Number(y), v]),
  );
  if (tables.USD) {
    for (const [y, v] of tables.USD.entries()) {
      usdMap.set(y, v);
    }
  }
  tables.USD = usdMap;

  return tables;
}

async function resolveSeriesUpdate(spec, fxTables, nowIso) {
  if (spec.kind === 'constant_zero') {
    const annualReturns = {};
    for (let y = MIN_YEAR; y <= CURRENT_YEAR; y += 1) {
      annualReturns[String(y)] = 0;
    }
    return {
      id: spec.id,
      label: spec.label,
      category: spec.category,
      currency: 'EUR',
      source: 'derived',
      lastUpdatedAt: nowIso,
      annualReturns,
    };
  }

  if (spec.kind === 'ecb') {
    const ecbReturns = await fetchEcbAnnualDepositRates();
    if (!ecbReturns) return null;
    return {
      id: spec.id,
      label: spec.label,
      category: spec.category,
      currency: 'EUR',
      source: 'ecb',
      symbol: spec.symbol,
      fallbackSymbol: spec.fallbackSymbol,
      lastUpdatedAt: nowIso,
      annualReturns: ecbReturns,
    };
  }

  if (spec.kind === 'usd_fx') {
    const usdFx = fxTables.USD;
    if (!usdFx || usdFx.size < 2) return null;
    const years = [...usdFx.keys()]
      .filter((y) => y >= MIN_YEAR - 1 && y <= CURRENT_YEAR)
      .sort((a, b) => a - b);
    const annualReturns = {};
    for (let i = 1; i < years.length; i += 1) {
      const prev = usdFx.get(years[i - 1]);
      const curr = usdFx.get(years[i]);
      if (years[i] === years[i - 1] + 1 && prev && curr) {
        annualReturns[String(years[i])] = roundTo2((prev / curr - 1) * 100);
      }
    }
    return {
      id: spec.id,
      label: spec.label,
      category: spec.category,
      currency: 'EUR',
      source: 'yahoo',
      symbol: 'EURUSD=X',
      lastUpdatedAt: nowIso,
      annualReturns,
    };
  }

  // 1) Intento principal y alternativos: Yahoo Finance
  const yahooCandidates = [
    ...(spec.symbol ? [spec.symbol] : []),
    ...(spec.altSymbols || []),
  ];
  for (const candidateSymbol of yahooCandidates) {
    const yahoo = await fetchYahooMonthlyCloses(candidateSymbol);
    if (yahoo) {
      const annualReturns = computeAnnualEurReturns(
        yahoo.yearEndCloses,
        yahoo.currency,
        fxTables,
      );
      if (Object.keys(annualReturns).length > 0) {
        return {
          id: spec.id,
          label: spec.label,
          category: spec.category,
          currency: 'EUR',
          source: 'yahoo',
          symbol: candidateSymbol,
          ...(spec.fallbackSymbol ? { fallbackSymbol: spec.fallbackSymbol } : {}),
          lastUpdatedAt: nowIso,
          annualReturns,
        };
      }
    }
  }

  // 2) Respaldo cripto: CryptoCompare en EUR
  if (spec.kind === 'crypto') {
    const cryptoCandidates = [
      ...(spec.cryptoSymbol ? [spec.cryptoSymbol] : []),
      ...(spec.altCryptoSymbols || []),
    ];
    for (const cSym of cryptoCandidates) {
      const cc = await fetchCryptoCompareAnnualEur(cSym);
      if (cc) {
        const annualReturns = computeAnnualEurReturns(
          cc.yearEndCloses,
          'EUR',
          fxTables,
        );
        if (Object.keys(annualReturns).length > 0) {
          return {
            id: spec.id,
            label: spec.label,
            category: spec.category,
            currency: 'EUR',
            source: 'cryptocompare',
            symbol: spec.symbol,
            fallbackSymbol: `CRYPTO:${cSym}`,
            lastUpdatedAt: nowIso,
            annualReturns,
          };
        }
      }
    }
  }

  // 3) Respaldo bursátil: Stooq
  if (spec.fallbackSymbol) {
    const stooq = await fetchStooqMonthlyCloses(spec.fallbackSymbol);
    if (stooq) {
      const annualReturns = computeAnnualEurReturns(
        stooq.yearEndCloses,
        stooq.currency,
        fxTables,
      );
      if (Object.keys(annualReturns).length > 0) {
        return {
          id: spec.id,
          label: spec.label,
          category: spec.category,
          currency: 'EUR',
          source: 'stooq',
          ...(spec.symbol ? { symbol: spec.symbol } : {}),
          fallbackSymbol: spec.fallbackSymbol,
          lastUpdatedAt: nowIso,
          annualReturns,
        };
      }
    }
  }

  return null;
}

async function main() {
  const startedAt = Date.now();
  const nowIso = new Date().toISOString();

  console.log('🌍 Cargando tipos de cambio históricos EUR/FX (1989–hoy)...');
  const fxTables = await loadFxTables();
  console.log(
    `💱 Divisas listas: ${Object.keys(fxTables).join(', ') || 'solo EUR'}`,
  );

  const { specs: stockSpecs, privateSkipped } = await loadStockSpecsFromCatalog();
  const allSpecs = [...BENCHMARK_SPECS, ...stockSpecs];
  console.log(
    `📚 Series cotizadas a actualizar: ${allSpecs.length} (${BENCHMARK_SPECS.length} benchmarks/cripto + ${stockSpecs.length} acciones)`,
  );
  if (privateSkipped.length > 0) {
    console.log(
      `🔒 Empresas privadas Pre-IPO omitidas (${privateSkipped.length}): ${privateSkipped.join(', ')}`,
    );
  }

  const freshSeries = {};
  const skippedIds = [];
  let updatedCount = 0;

  for (let i = 0; i < allSpecs.length; i += CONCURRENCY) {
    const batch = allSpecs.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((spec) => resolveSeriesUpdate(spec, fxTables, nowIso)),
    );

    for (let j = 0; j < batch.length; j += 1) {
      const spec = batch[j];
      const fresh = results[j];

      if (fresh) {
        freshSeries[spec.id] = fresh;
        updatedCount += 1;
      } else {
        skippedIds.push(spec.id);
      }
    }

    const done = Math.min(i + CONCURRENCY, allSpecs.length);
    if (done % 25 === 0 || done === allSpecs.length) {
      console.log(
        `⏳ Progreso: ${done}/${allSpecs.length} (✅ ${updatedCount} ok · ⚠️ ${skippedIds.length} sin datos)`,
      );
    }

    if (i + CONCURRENCY < allSpecs.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  const output = {
    schemaVersion: 1,
    baseCurrency: 'EUR',
    minYear: MIN_YEAR,
    maxYear: CURRENT_YEAR,
    lastUpdatedAt: nowIso,
    series: freshSeries,
  };

  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `\n✅ Guardado ${OUTPUT_PATH} (${Object.keys(freshSeries).length}/${allSpecs.length} series en ${elapsedSec}s)`,
  );
  if (skippedIds.length > 0) {
    console.log(
      `⚠️ Sin respuesta de API (${skippedIds.length}): ${skippedIds.join(', ')}`,
    );
  }
}

main().catch((err) => {
  console.error('❌ Error actualizando rentabilidades históricas:', err);
  process.exitCode = 1;
});