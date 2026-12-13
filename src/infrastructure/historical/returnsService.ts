import { BASELINE_RETURNS_DATABASE } from '../../data/historical/baselineReturns';
import {
  ASSET_CATEGORIES,
  type AssetCategoryId,
} from '../../domain/models/asset';
import {
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  MONTHLY_REFRESH_WINDOW_DAYS,
  type HistoricalDataSource,
  type HistoricalReturnsDatabase,
  type HistoricalSeries,
} from '../../domain/models/historical';

const STORAGE_DB_KEY = 'patrimonio_pro_returns_db_v1';
const STORAGE_LAST_CHECK_KEY = 'patrimonio_pro_returns_last_check_v1';
const SERVER_DATABASE_URL = './data/returns-database.json';
const MONTHLY_WINDOW_MS = MONTHLY_REFRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000;

const VALID_CATEGORIES = new Set<string>(ASSET_CATEGORIES);
const VALID_SOURCES = new Set<HistoricalDataSource>([
  'baseline',
  'yahoo',
  'stooq',
  'ecb',
  'cryptocompare',
  'derived',
  'custom',
]);

export interface ReturnsSyncResult {
  readonly database: HistoricalReturnsDatabase;
  readonly updatedFromServer: boolean;
  readonly updatedFromLiveFallback: boolean;
  readonly checkedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseIsoMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function sanitizeSeries(raw: unknown): HistoricalSeries | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    typeof raw.label !== 'string' ||
    typeof raw.category !== 'string' ||
    !VALID_CATEGORIES.has(raw.category) ||
    !isRecord(raw.annualReturns)
  ) {
    return null;
  }

  const annualReturns: Record<string, number> = {};
  for (const [yearKey, val] of Object.entries(raw.annualReturns)) {
    const yearNum = Number(yearKey);
    if (
      Number.isInteger(yearNum) &&
      yearNum >= 1970 &&
      yearNum <= 2100 &&
      typeof val === 'number' &&
      Number.isFinite(val)
    ) {
      annualReturns[String(yearNum)] = Math.round((val + Number.EPSILON) * 100) / 100;
    }
  }

  const source: HistoricalDataSource =
    typeof raw.source === 'string' &&
    VALID_SOURCES.has(raw.source as HistoricalDataSource)
      ? (raw.source as HistoricalDataSource)
      : 'baseline';

  return {
    id: raw.id,
    label: raw.label,
    category: raw.category as AssetCategoryId,
    currency: 'EUR',
    source,
    ...(typeof raw.symbol === 'string' ? { symbol: raw.symbol } : {}),
    ...(typeof raw.fallbackSymbol === 'string'
      ? { fallbackSymbol: raw.fallbackSymbol }
      : {}),
    lastUpdatedAt:
      typeof raw.lastUpdatedAt === 'string'
        ? raw.lastUpdatedAt
        : BASELINE_RETURNS_DATABASE.lastUpdatedAt,
    annualReturns,
    ...(typeof raw.notes === 'string' ? { notes: raw.notes } : {}),
  };
}

export function sanitizeReturnsDatabase(
  raw: unknown,
): HistoricalReturnsDatabase | null {
  if (!isRecord(raw) || !isRecord(raw.series)) return null;

  const series: Record<string, HistoricalSeries> = {};
  for (const [key, item] of Object.entries(raw.series)) {
    const clean = sanitizeSeries(item);
    if (clean) {
      series[key] = clean;
    }
  }

  if (Object.keys(series).length === 0) return null;

  return {
    schemaVersion:
      typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
    baseCurrency: 'EUR',
    minYear:
      typeof raw.minYear === 'number' ? raw.minYear : HISTORICAL_MIN_YEAR,
    maxYear:
      typeof raw.maxYear === 'number' ? raw.maxYear : HISTORICAL_MAX_YEAR,
    lastUpdatedAt:
      typeof raw.lastUpdatedAt === 'string'
        ? raw.lastUpdatedAt
        : BASELINE_RETURNS_DATABASE.lastUpdatedAt,
    series,
  };
}

/**
 * Fusiona dos bases de datos conservando siempre:
 * - Todos los años históricos disponibles (sin perder años antiguos del baseline)
 * - La versión más reciente (por `lastUpdatedAt` y fuente no-baseline) de cada serie
 */
export function mergeReturnsDatabases(
  base: HistoricalReturnsDatabase,
  incoming: HistoricalReturnsDatabase,
): HistoricalReturnsDatabase {
  const mergedSeries: Record<string, HistoricalSeries> = { ...base.series };

  for (const [id, inc] of Object.entries(incoming.series)) {
    const existing = mergedSeries[id];
    if (!existing) {
      mergedSeries[id] = inc;
      continue;
    }

    const existingMs = parseIsoMs(existing.lastUpdatedAt);
    const incomingMs = parseIsoMs(inc.lastUpdatedAt);
    const preferIncoming =
      incomingMs > existingMs ||
      (incomingMs === existingMs &&
        existing.source === 'baseline' &&
        inc.source !== 'baseline');

    if (preferIncoming) {
      mergedSeries[id] = {
        ...existing,
        ...inc,
        annualReturns: {
          ...existing.annualReturns,
          ...inc.annualReturns,
        },
      };
    } else {
      mergedSeries[id] = {
        ...inc,
        ...existing,
        annualReturns: {
          ...inc.annualReturns,
          ...existing.annualReturns,
        },
      };
    }
  }

  const latestGlobalIso =
    parseIsoMs(incoming.lastUpdatedAt) >= parseIsoMs(base.lastUpdatedAt)
      ? incoming.lastUpdatedAt
      : base.lastUpdatedAt;

  return {
    schemaVersion: Math.max(base.schemaVersion, incoming.schemaVersion),
    baseCurrency: 'EUR',
    minYear: Math.min(base.minYear, incoming.minYear),
    maxYear: Math.max(base.maxYear, incoming.maxYear),
    lastUpdatedAt: latestGlobalIso,
    series: mergedSeries,
  };
}

function readCachedDatabase(): HistoricalReturnsDatabase | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_DB_KEY);
    if (!raw) return null;
    return sanitizeReturnsDatabase(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeCachedDatabase(db: HistoricalReturnsDatabase): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_DB_KEY, JSON.stringify(db));
  } catch {
    // Silencioso si localStorage está lleno o bloqueado
  }
}

function readLastCheckMs(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    return parseIsoMs(window.localStorage.getItem(STORAGE_LAST_CHECK_KEY));
  } catch {
    return 0;
  }
}

function writeLastCheckIso(iso: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_LAST_CHECK_KEY, iso);
  } catch {
    // Silencioso
  }
}

/**
 * Devuelve inmediatamente la mejor base local disponible (baseline + caché) en 0 ms.
 */
export function getInitialReturnsDatabase(): HistoricalReturnsDatabase {
  const cached = readCachedDatabase();
  if (!cached) return BASELINE_RETURNS_DATABASE;
  return mergeReturnsDatabases(BASELINE_RETURNS_DATABASE, cached);
}

/**
 * Determina si toca comprobar actualización mensual (>30 días desde la última actualización).
 */
export function isMonthlyRefreshDue(
  database: HistoricalReturnsDatabase,
  nowMs = Date.now(),
): boolean {
  const dbAgeMs = nowMs - parseIsoMs(database.lastUpdatedAt);
  const lastCheckAgeMs = nowMs - readLastCheckMs();
  return dbAgeMs >= MONTHLY_WINDOW_MS && lastCheckAgeMs >= MONTHLY_WINDOW_MS;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 7000,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchServerDatabase(
  bypassCache: boolean,
): Promise<HistoricalReturnsDatabase | null> {
  try {
    const url = bypassCache
      ? `${SERVER_DATABASE_URL}?t=${Date.now()}`
      : SERVER_DATABASE_URL;
    const response = await fetchWithTimeout(url, 7000, {
      cache: bypassCache ? 'no-store' : 'default',
    });
    if (!response.ok) return null;
    const json: unknown = await response.json();
    return sanitizeReturnsDatabase(json);
  } catch {
    return null;
  }
}

/**
 * Respaldo ligero CORS-friendly (CryptoCompare) para refrescar BTC/ETH/SOL en EUR
 * solo si el archivo del servidor lleva más de 30 días sin actualizarse.
 */
async function fetchCryptoLiveFallback(
  currentDb: HistoricalReturnsDatabase,
  nowIso: string,
): Promise<HistoricalReturnsDatabase | null> {
  const targets: ReadonlyArray<{ readonly id: string; readonly fsym: string }> =
    [
      { id: 'crypto-btc', fsym: 'BTC' },
      { id: 'crypto-eth', fsym: 'ETH' },
      { id: 'crypto-sol', fsym: 'SOL' },
    ];

  const updatedSeries: Record<string, HistoricalSeries> = {};
  let anyUpdated = false;

  await Promise.all(
    targets.map(async ({ id, fsym }) => {
      const existing = currentDb.series[id];
      if (!existing) return;

      try {
        const res = await fetchWithTimeout(
          `https://min-api.cryptocompare.com/data/v2/histoday?fsym=${fsym}&tsym=EUR&limit=730`,
          6000,
        );
        if (!res.ok) return;
        const payload = (await res.json()) as {
          Data?: { Data?: ReadonlyArray<{ time: number; close: number }> };
        };
        const points = payload.Data?.Data;
        if (!Array.isArray(points) || points.length < 30) return;

        // Último cierre disponible de cada año calendario
        const yearLastClose = new Map<number, number>();
        for (const pt of points) {
          if (typeof pt.close !== 'number' || pt.close <= 0) continue;
          const year = new Date(pt.time * 1000).getUTCFullYear();
          yearLastClose.set(year, pt.close);
        }

        const years = [...yearLastClose.keys()].sort((a, b) => a - b);
        const computed: Record<string, number> = {};
        for (let i = 1; i < years.length; i += 1) {
          const prevClose = yearLastClose.get(years[i - 1]);
          const currClose = yearLastClose.get(years[i]);
          if (prevClose && currClose && prevClose > 0) {
            const pct = ((currClose - prevClose) / prevClose) * 100;
            computed[String(years[i])] =
              Math.round((pct + Number.EPSILON) * 100) / 100;
          }
        }

        if (Object.keys(computed).length > 0) {
          updatedSeries[id] = {
            ...existing,
            source: 'cryptocompare',
            lastUpdatedAt: nowIso,
            annualReturns: {
              ...existing.annualReturns,
              ...computed,
            },
          };
          anyUpdated = true;
        }
      } catch {
        // Silencioso: nunca interrumpe la UI si el endpoint falla
      }
    }),
  );

  if (!anyUpdated) return null;

  return {
    ...currentDb,
    lastUpdatedAt: nowIso,
    series: {
      ...currentDb.series,
      ...updatedSeries,
    },
  };
}

/**
 * Sincronización en segundo plano al conectarse el usuario:
 * 1. Carga el archivo JSON actualizado desde el servidor (`./data/returns-database.json`).
 * 2. Revisa su fecha de última actualización: solo si lleva >30 días (o si el usuario
 *    fuerza una comprobación) intenta además el respaldo en vivo, máximo 1 vez al mes.
 */
export async function syncReturnsDatabaseInBackground(options?: {
  readonly force?: boolean;
}): Promise<ReturnsSyncResult> {
  const force = Boolean(options?.force);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let currentDb = getInitialReturnsDatabase();
  let updatedFromServer = false;
  let updatedFromLiveFallback = false;

  const shouldCheck =
    force ||
    isMonthlyRefreshDue(currentDb, nowMs) ||
    readCachedDatabase() === null;

  if (!shouldCheck) {
    return {
      database: currentDb,
      updatedFromServer: false,
      updatedFromLiveFallback: false,
      checkedAt: nowIso,
    };
  }

  // 1. Comprueba el JSON publicado en servidor (generado mensualmente por GitHub Actions)
  const serverDb = await fetchServerDatabase(force);
  if (serverDb) {
    const merged = mergeReturnsDatabases(currentDb, serverDb);
    if (
      parseIsoMs(merged.lastUpdatedAt) > parseIsoMs(currentDb.lastUpdatedAt) ||
      Object.keys(merged.series).length > Object.keys(currentDb.series).length
    ) {
      updatedFromServer = true;
    }
    currentDb = merged;
  }

  // 2. Si aún sigue caducado (>30 días), aplica respaldo CORS en segundo plano
  if (nowMs - parseIsoMs(currentDb.lastUpdatedAt) >= MONTHLY_WINDOW_MS) {
    const fallbackDb = await fetchCryptoLiveFallback(currentDb, nowIso);
    if (fallbackDb) {
      currentDb = mergeReturnsDatabases(currentDb, fallbackDb);
      updatedFromLiveFallback = true;
    }
  }

  writeCachedDatabase(currentDb);
  writeLastCheckIso(nowIso);

  return {
    database: currentDb,
    updatedFromServer,
    updatedFromLiveFallback,
    checkedAt: nowIso,
  };
}