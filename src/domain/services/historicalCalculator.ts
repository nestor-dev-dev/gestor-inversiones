import { resolveSeriesIdForHolding } from '../../data/historical/catalogSeriesMap';
import {
  CATEGORY_METADATA,
  type PortfolioHolding,
} from '../models/asset';
import {
  MONTHLY_REFRESH_WINDOW_DAYS,
  type CagrCalculationResult,
  type FreshnessStatus,
  type HistoricalReturnsDatabase,
  type HistoricalSeries,
  type HoldingHistoricalPerformance,
  type PortfolioHistoricalSummary,
  type SeriesFreshnessItem,
  type SeriesFreshnessSummary,
  type YearRange,
  type YearlyGrowthPoint,
} from '../models/historical';

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeYearRange(range: YearRange): YearRange {
  const start = Math.round(Math.min(range.startYear, range.endYear));
  const end = Math.round(Math.max(range.startYear, range.endYear));
  return { startYear: start, endYear: end };
}

/**
 * Calcula la rentabilidad anualizada compuesta (CAGR) y la curva base 100
 * en el rango [startYear, endYear], aplicando opcionalmente el arrastre del TER.
 */
export function calculateCagrFromAnnualReturns(
  annualReturns: Readonly<Record<string, number>>,
  range: YearRange,
  terDragPct = 0,
): CagrCalculationResult {
  const { startYear, endYear } = normalizeYearRange(range);
  const safeTer =
    Number.isFinite(terDragPct) && terDragPct > 0 ? terDragPct : 0;
  const terFactor = Math.max(0, 1 - safeTer / 100);

  const yearlyPoints: YearlyGrowthPoint[] = [];
  let compoundFactor = 1;
  let effectiveStartYear: number | null = null;
  let effectiveEndYear: number | null = null;

  for (let year = startYear; year <= endYear; year += 1) {
    const raw = annualReturns[String(year)];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;

    const grossFactor = Math.max(0, 1 + raw / 100);
    const netFactor = grossFactor * terFactor;
    const netReturnPct = (netFactor - 1) * 100;

    compoundFactor *= netFactor;

    if (effectiveStartYear === null) {
      effectiveStartYear = year;
    }
    effectiveEndYear = year;

    yearlyPoints.push({
      year,
      returnPct: roundTo2(netReturnPct),
      indexValue: roundTo2(compoundFactor * 100),
    });
  }

  const yearsCount = yearlyPoints.length;
  if (yearsCount === 0) {
    return {
      cagrPct: null,
      totalReturnPct: null,
      effectiveStartYear: null,
      effectiveEndYear: null,
      yearsCount: 0,
      isPartialRange: false,
      yearlyPoints: [],
    };
  }

  const requestedYears = endYear - startYear + 1;
  const totalReturnPct = (compoundFactor - 1) * 100;
  const cagrPct =
    compoundFactor <= 0
      ? -100
      : (Math.pow(compoundFactor, 1 / yearsCount) - 1) * 100;

  return {
    cagrPct: roundTo2(cagrPct),
    totalReturnPct: roundTo2(totalReturnPct),
    effectiveStartYear,
    effectiveEndYear,
    yearsCount,
    isPartialRange: yearsCount < requestedYears,
    yearlyPoints,
  };
}

/**
 * Construye una serie constante para activos con rentabilidad anual personalizada.
 */
function buildConstantAnnualReturns(
  annualPct: number,
  range: YearRange,
): Readonly<Record<string, number>> {
  const { startYear, endYear } = normalizeYearRange(range);
  const record: Record<string, number> = {};
  for (let year = startYear; year <= endYear; year += 1) {
    record[String(year)] = annualPct;
  }
  return record;
}

/**
 * Evalúa la rentabilidad anual media (CAGR) de todos los activos actuales de la cartera
 * (incluyendo cuentas remuneradas y no remuneradas) en el bracket [startYear, endYear].
 */
export function evaluatePortfolioHistoricalPerformance(
  holdings: readonly PortfolioHolding[],
  database: HistoricalReturnsDatabase,
  range: YearRange,
): PortfolioHistoricalSummary {
  const normalizedRange = normalizeYearRange(range);
  const availableIds = new Set(Object.keys(database.series));

  const items: HoldingHistoricalPerformance[] = holdings.map((holding) => {
    const customReturn = holding.expectedAnnualReturnPct;
    if (typeof customReturn === 'number' && Number.isFinite(customReturn)) {
      const syntheticReturns = buildConstantAnnualReturns(
        customReturn,
        normalizedRange,
      );
      const result = calculateCagrFromAnnualReturns(
        syntheticReturns,
        normalizedRange,
        0,
      );

      return {
        holding,
        seriesId: null,
        seriesLabel: 'Rentabilidad personalizada',
        source: 'custom',
        lastUpdatedAt: holding.updatedAt,
        usesCustomReturn: true,
        terAppliedPct: 0,
        result,
      };
    }

    const seriesId = resolveSeriesIdForHolding(holding, availableIds);
    const series: HistoricalSeries | undefined = database.series[seriesId];

    if (!series) {
      return {
        holding,
        seriesId: null,
        seriesLabel: 'Sin serie histórica',
        source: 'baseline',
        lastUpdatedAt: null,
        usesCustomReturn: false,
        terAppliedPct: 0,
        result: {
          cagrPct: null,
          totalReturnPct: null,
          effectiveStartYear: null,
          effectiveEndYear: null,
          yearsCount: 0,
          isPartialRange: false,
          yearlyPoints: [],
        },
      };
    }

    const meta = CATEGORY_METADATA[holding.category];
    // Descontamos TER en fondos/ETFs/activos invertidos que replican un índice bruto
    const terAppliedPct =
      meta.group === 'investment' &&
      typeof holding.ter === 'number' &&
      Number.isFinite(holding.ter) &&
      holding.ter > 0
        ? holding.ter
        : 0;

    const result = calculateCagrFromAnnualReturns(
      series.annualReturns,
      normalizedRange,
      terAppliedPct,
    );

    return {
      holding,
      seriesId: series.id,
      seriesLabel: series.label,
      source: series.source,
      lastUpdatedAt: series.lastUpdatedAt,
      usesCustomReturn: false,
      terAppliedPct,
      result,
    };
  });

  // Ordena por importe descendente para priorizar los activos con mayor peso
  const sortedItems = [...items].sort(
    (a, b) => b.holding.amountEur - a.holding.amountEur,
  );

  let totalAmountEur = 0;
  let coveredAmountEur = 0;
  let weightedAllNumerator = 0;
  let coveredInvestedEur = 0;
  let weightedInvestedNumerator = 0;

  for (const item of sortedItems) {
    const amount = Math.max(0, item.holding.amountEur);
    totalAmountEur += amount;

    if (item.result.cagrPct !== null && amount > 0) {
      coveredAmountEur += amount;
      weightedAllNumerator += amount * item.result.cagrPct;

      if (CATEGORY_METADATA[item.holding.category].group === 'investment') {
        coveredInvestedEur += amount;
        weightedInvestedNumerator += amount * item.result.cagrPct;
      }
    }
  }

  return {
    range: normalizedRange,
    items: sortedItems,
    weightedCagrAllPct:
      coveredAmountEur > 0
        ? roundTo2(weightedAllNumerator / coveredAmountEur)
        : null,
    weightedCagrInvestedPct:
      coveredInvestedEur > 0
        ? roundTo2(weightedInvestedNumerator / coveredInvestedEur)
        : null,
    coveredAmountEur: roundTo2(coveredAmountEur),
    totalAmountEur: roundTo2(totalAmountEur),
  };
}

export function getSeriesYearBounds(
  annualReturns: Readonly<Record<string, number>>,
): {
  readonly firstYear: number | null;
  readonly lastYear: number | null;
  readonly yearsAvailable: number;
} {
  const years = Object.keys(annualReturns)
    .map((k) => Number(k))
    .filter((y) => Number.isInteger(y))
    .sort((a, b) => a - b);

  if (years.length === 0) {
    return { firstYear: null, lastYear: null, yearsAvailable: 0 };
  }

  return {
    firstYear: years[0],
    lastYear: years[years.length - 1],
    yearsAvailable: years.length,
  };
}

/**
 * Evalúa el estado de actualización de todas las series históricas (para el puntito superior derecho)
 * ordenadas por fecha de última actualización (más recientes primero).
 */
export function buildSeriesFreshnessSummary(
  database: HistoricalReturnsDatabase,
  nowMs = Date.now(),
): SeriesFreshnessSummary {
  const windowMs = MONTHLY_REFRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000;

  let freshCount = 0;
  let staleCount = 0;
  let baselineCount = 0;

  const items: SeriesFreshnessItem[] = Object.values(database.series).map(
    (series) => {
      const parsedTime = Date.parse(series.lastUpdatedAt);
      const isRecent =
        Number.isFinite(parsedTime) && nowMs - parsedTime <= windowMs;

      let status: FreshnessStatus;
      if (series.source === 'baseline') {
        status = isRecent ? 'fresh' : 'baseline';
        if (status === 'fresh') {
          freshCount += 1;
        } else {
          baselineCount += 1;
        }
      } else if (isRecent) {
        status = 'fresh';
        freshCount += 1;
      } else {
        status = 'stale';
        staleCount += 1;
      }

      const bounds = getSeriesYearBounds(series.annualReturns);

      return {
        id: series.id,
        label: series.label,
        category: series.category,
        source: series.source,
        lastUpdatedAt: series.lastUpdatedAt,
        status,
        firstYear: bounds.firstYear,
        lastYear: bounds.lastYear,
        yearsAvailable: bounds.yearsAvailable,
      };
    },
  );

  // Ordenadas por fecha de última actualización (más reciente primero) y luego alfabéticamente
  items.sort((a, b) => {
    const timeDiff = Date.parse(b.lastUpdatedAt) - Date.parse(a.lastUpdatedAt);
    if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
    return a.label.localeCompare(b.label, 'es');
  });

  return {
    totalCount: items.length,
    freshCount,
    staleCount,
    baselineCount,
    lastGlobalUpdateAt: database.lastUpdatedAt,
    items,
  };
}