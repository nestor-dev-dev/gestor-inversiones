import { resolveSeriesIdForHolding } from '../../data/historical/catalogSeriesMap';
import {
  CATEGORY_METADATA,
  type PortfolioHolding,
} from '../models/asset';
import {
  DEFAULT_FUTURE_HORIZON_YEARS,
  DEFAULT_INFLATION_RATE_PCT,
  MONTHLY_REFRESH_WINDOW_DAYS,
  type CagrCalculationResult,
  type FreshnessStatus,
  type HistoricalReturnsDatabase,
  type HistoricalSeries,
  type HoldingHistoricalPerformance,
  type PortfolioHistoricalSummary,
  type ReturnAdjustmentOptions,
  type SeriesFreshnessItem,
  type SeriesFreshnessSummary,
  type StackedAssetCurve,
  type StackedProjectionResult,
  type YearRange,
  type YearlyGrowthPoint,
} from '../models/historical';

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeNonNegative(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

export function normalizeYearRange(range: YearRange): YearRange {
  const start = Math.round(Math.min(range.startYear, range.endYear));
  const end = Math.round(Math.max(range.startYear, range.endYear));
  return { startYear: start, endYear: end };
}

/**
 * Calcula la rentabilidad anualizada compuesta (CAGR) y la curva base 100
 * en el rango [startYear, endYear], aplicando opcionalmente:
 *  - Comisiones anuales (`terDragPct`)
 *  - Ajuste real por inflación (`inflationRatePct`, fórmula exacta de Fisher)
 */
export function calculateCagrFromAnnualReturns(
  annualReturns: Readonly<Record<string, number>>,
  range: YearRange,
  terDragPct = 0,
  inflationRatePct = 0,
): CagrCalculationResult {
  const { startYear, endYear } = normalizeYearRange(range);
  const safeTer = sanitizeNonNegative(terDragPct);
  const safeInflation =
    Number.isFinite(inflationRatePct) && inflationRatePct > -99
      ? inflationRatePct
      : 0;

  const terFactor = Math.max(0, 1 - safeTer / 100);
  const inflationFactor = 1 + safeInflation / 100;

  const yearlyPoints: YearlyGrowthPoint[] = [];
  let compoundFactor = 1;
  let effectiveStartYear: number | null = null;
  let effectiveEndYear: number | null = null;

  for (let year = startYear; year <= endYear; year += 1) {
    const raw = annualReturns[String(year)];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;

    const grossFactor = Math.max(0, 1 + raw / 100);
    const afterFeeFactor = grossFactor * terFactor;
    const netFactor =
      inflationFactor > 0 ? afterFeeFactor / inflationFactor : afterFeeFactor;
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
      exactCagrPct: null,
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
  const exactCagrPct =
    compoundFactor <= 0
      ? -100
      : (Math.pow(compoundFactor, 1 / yearsCount) - 1) * 100;

  return {
    cagrPct: roundTo2(exactCagrPct),
    exactCagrPct,
    totalReturnPct: roundTo2(totalReturnPct),
    effectiveStartYear,
    effectiveEndYear,
    yearsCount,
    isPartialRange: yearsCount < requestedYears,
    yearlyPoints,
  };
}

/**
 * Construye una serie constante para activos con rentabilidad anual personalizada
 * (activos manuales o cuentas remuneradas con TAE propia).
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
 * Resuelve la comisión anual configurada para un activo (override del panel Variable o TER de cartera).
 */
export function resolveConfiguredFeePct(
  holding: PortfolioHolding,
  feeOverrides?: Readonly<Record<string, number>>,
): number {
  const override = feeOverrides?.[holding.id];
  if (
    typeof override === 'number' &&
    Number.isFinite(override) &&
    override >= 0
  ) {
    return override;
  }
  return sanitizeNonNegative(holding.ter);
}

/**
 * Evalúa la rentabilidad anual media (CAGR) de todos los activos actuales de la cartera
 * (incluyendo cuentas remuneradas y no remuneradas) en el bracket [startYear, endYear].
 */
export function evaluatePortfolioHistoricalPerformance(
  holdings: readonly PortfolioHolding[],
  database: HistoricalReturnsDatabase,
  range: YearRange,
  options?: ReturnAdjustmentOptions,
): PortfolioHistoricalSummary {
  const normalizedRange = normalizeYearRange(range);
  const availableIds = new Set(Object.keys(database.series));

  const applyFees = options?.applyFees ?? true;
  const applyInflation = options?.applyInflation ?? false;
  const inflationRatePct =
    applyInflation && typeof options?.inflationRatePct === 'number'
      ? options.inflationRatePct
      : applyInflation
        ? DEFAULT_INFLATION_RATE_PCT
        : 0;

  const items: HoldingHistoricalPerformance[] = holdings.map((holding) => {
    const configuredFeePct = resolveConfiguredFeePct(
      holding,
      options?.feeOverrides,
    );
    const terAppliedPct = applyFees ? configuredFeePct : 0;

    // 1. Si el usuario personalizó la rentabilidad (activo personalizado o cuenta remunerada)
    const customReturn = holding.expectedAnnualReturnPct;
    if (typeof customReturn === 'number' && Number.isFinite(customReturn)) {
      const syntheticReturns = buildConstantAnnualReturns(
        customReturn,
        normalizedRange,
      );
      const result = calculateCagrFromAnnualReturns(
        syntheticReturns,
        normalizedRange,
        terAppliedPct,
        inflationRatePct,
      );

      return {
        holding,
        seriesId: null,
        seriesLabel:
          holding.category === 'remunerated_account'
            ? `TAE personalizada (${customReturn.toLocaleString('es-ES')}%)`
            : `Rentabilidad personalizada (${customReturn.toLocaleString('es-ES')}%)`,
        source: 'custom',
        lastUpdatedAt: holding.updatedAt,
        usesCustomReturn: true,
        configuredFeePct,
        terAppliedPct,
        inflationAppliedPct: inflationRatePct,
        result,
      };
    }

    // 2. Serie histórica unificada / individual en EUR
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
        configuredFeePct,
        terAppliedPct: 0,
        inflationAppliedPct: inflationRatePct,
        result: {
          cagrPct: null,
          exactCagrPct: null,
          totalReturnPct: null,
          effectiveStartYear: null,
          effectiveEndYear: null,
          yearsCount: 0,
          isPartialRange: false,
          yearlyPoints: [],
        },
      };
    }

    const result = calculateCagrFromAnnualReturns(
      series.annualReturns,
      normalizedRange,
      terAppliedPct,
      inflationRatePct,
    );

    return {
      holding,
      seriesId: series.id,
      seriesLabel: series.label,
      source: series.source,
      lastUpdatedAt: series.lastUpdatedAt,
      usesCustomReturn: false,
      configuredFeePct,
      terAppliedPct,
      inflationAppliedPct: inflationRatePct,
      result,
    };
  });

  // Ordena la lista visual por importe descendente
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

    const rate = item.result.exactCagrPct;
    if (rate !== null && amount > 0) {
      coveredAmountEur += amount;
      weightedAllNumerator += amount * rate;

      if (CATEGORY_METADATA[item.holding.category].group === 'investment') {
        coveredInvestedEur += amount;
        weightedInvestedNumerator += amount * rate;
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

function computeEffectivePortfolioCagr(
  initialEur: number,
  finalEur: number,
  periods: number,
): number | null {
  if (initialEur <= 0 || periods <= 0) return null;
  if (finalEur <= 0) return -100;
  return roundTo2((Math.pow(finalEur / initialEur, 1 / periods) - 1) * 100);
}

/**
 * Proyecta hacia el futuro (desde `startYear` durante `horizonYears`) el capital en EUR
 * de cada activo habilitado usando su CAGR exacto sin redondeo intermedio.
 *
 * Ordena las series de MENOR a MAYOR rentabilidad anual para que en el gráfico apilado
 * las de menor rentabilidad queden abajo y las de mayor rentabilidad arriba, cerrando con el Total.
 */
export function calculateFutureProjection(
  performances: readonly HoldingHistoricalPerformance[],
  enabledHoldingIds: ReadonlySet<string>,
  options?: {
    readonly startYear?: number;
    readonly horizonYears?: number;
  },
): StackedProjectionResult {
  const startYear = options?.startYear ?? new Date().getFullYear();
  const horizonYears = Math.max(
    1,
    Math.round(options?.horizonYears ?? DEFAULT_FUTURE_HORIZON_YEARS),
  );

  const years: number[] = [];
  for (let step = 0; step <= horizonYears; step += 1) {
    years.push(startYear + step);
  }

  const enabled = performances.filter((p) =>
    enabledHoldingIds.has(p.holding.id),
  );

  const assetSeries: StackedAssetCurve[] = enabled
    .map((item) => {
      const initialAmountEur = sanitizeNonNegative(item.holding.amountEur);
      const exactRatePct =
        item.result.exactCagrPct ?? item.result.cagrPct ?? 0;
      const annualFactor = Math.max(0, 1 + exactRatePct / 100);

      const valuesEur: number[] = [];
      for (let step = 0; step <= horizonYears; step += 1) {
        const val = initialAmountEur * Math.pow(annualFactor, step);
        valuesEur.push(Number.isFinite(val) ? roundTo2(val) : 0);
      }

      return {
        holdingId: item.holding.id,
        name: item.holding.name,
        category: item.holding.category,
        initialAmountEur: roundTo2(initialAmountEur),
        annualRatePct: roundTo2(exactRatePct),
        valuesEur,
        finalValueEur: valuesEur[valuesEur.length - 1] ?? 0,
      };
    })
    // Menor rentabilidad abajo -> Mayor rentabilidad arriba
    .sort((a, b) => {
      if (a.annualRatePct !== b.annualRatePct) {
        return a.annualRatePct - b.annualRatePct;
      }
      return b.initialAmountEur - a.initialAmountEur;
    });

  const totalValuesEur = years.map((_, stepIdx) =>
    roundTo2(
      assetSeries.reduce((sum, s) => sum + (s.valuesEur[stepIdx] ?? 0), 0),
    ),
  );

  const initialTotalEur = totalValuesEur[0] ?? 0;
  const finalTotalEur = totalValuesEur[totalValuesEur.length - 1] ?? 0;

  return {
    years,
    assetSeries,
    totalValuesEur,
    initialTotalEur,
    finalTotalEur,
    effectivePortfolioCagrPct: computeEffectivePortfolioCagr(
      initialTotalEur,
      finalTotalEur,
      horizonYears,
    ),
  };
}

/**
 * Construye la evolución acumulada en EUR para el gráfico histórico pasado cuando el usuario
 * activa el check `Acumular`, usando el factor compuesto exacto (`indexValue / 100`)
 * para evitar deriva por redondeos anuales.
 */
export function calculateHistoricalStackedProjection(
  performances: readonly HoldingHistoricalPerformance[],
  enabledHoldingIds: ReadonlySet<string>,
  range: YearRange,
): StackedProjectionResult {
  const { startYear, endYear } = normalizeYearRange(range);
  const years: number[] = [];
  for (let year = startYear; year <= endYear; year += 1) {
    years.push(year);
  }

  const enabled = performances.filter((p) =>
    enabledHoldingIds.has(p.holding.id),
  );

  const assetSeries: StackedAssetCurve[] = enabled
    .map((item) => {
      const initialAmountEur = sanitizeNonNegative(item.holding.amountEur);
      const indexByYear = new Map(
        item.result.yearlyPoints.map((pt) => [pt.year, pt.indexValue]),
      );

      let lastIndexValue = 100;
      const valuesEur: number[] = [];

      for (const year of years) {
        const idxVal = indexByYear.get(year);
        if (typeof idxVal === 'number' && Number.isFinite(idxVal)) {
          lastIndexValue = idxVal;
        }
        const capital = Math.max(0, initialAmountEur * (lastIndexValue / 100));
        valuesEur.push(roundTo2(capital));
      }

      return {
        holdingId: item.holding.id,
        name: item.holding.name,
        category: item.holding.category,
        initialAmountEur: roundTo2(initialAmountEur),
        annualRatePct: roundTo2(item.result.cagrPct ?? 0),
        valuesEur,
        finalValueEur: valuesEur[valuesEur.length - 1] ?? 0,
      };
    })
    .sort((a, b) => {
      if (a.annualRatePct !== b.annualRatePct) {
        return a.annualRatePct - b.annualRatePct;
      }
      return b.initialAmountEur - a.initialAmountEur;
    });

  const totalValuesEur = years.map((_, idx) =>
    roundTo2(assetSeries.reduce((sum, s) => sum + (s.valuesEur[idx] ?? 0), 0)),
  );

  const initialTotalEur = roundTo2(
    assetSeries.reduce((sum, s) => sum + s.initialAmountEur, 0),
  );
  const finalTotalEur = totalValuesEur[totalValuesEur.length - 1] ?? 0;

  return {
    years,
    assetSeries,
    totalValuesEur,
    initialTotalEur,
    finalTotalEur,
    effectivePortfolioCagrPct: computeEffectivePortfolioCagr(
      initialTotalEur,
      finalTotalEur,
      years.length,
    ),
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