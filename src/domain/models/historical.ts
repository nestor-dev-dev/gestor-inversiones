import type { AssetCategoryId, PortfolioHolding } from './asset';

export type HistoricalDataSource =
  | 'baseline'
  | 'yahoo'
  | 'stooq'
  | 'ecb'
  | 'cryptocompare'
  | 'derived'
  | 'custom';

export type VariableChartMode = 'future' | 'past';

export interface HistoricalSeries {
  readonly id: string;
  readonly label: string;
  readonly category: AssetCategoryId;
  readonly currency: 'EUR';
  readonly source: HistoricalDataSource;
  /** Símbolo principal para actualización automática (Yahoo Finance) */
  readonly symbol?: string;
  /** Símbolo de respaldo (Stooq / CryptoCompare) */
  readonly fallbackSymbol?: string;
  /** Fecha ISO de última actualización de esta serie */
  readonly lastUpdatedAt: string;
  /** Rentabilidad anual neta en EUR por año calendario (ej: { "2024": 26.4 }) */
  readonly annualReturns: Readonly<Record<string, number>>;
  readonly notes?: string;
}

export interface HistoricalReturnsDatabase {
  readonly schemaVersion: number;
  readonly baseCurrency: 'EUR';
  readonly minYear: number;
  readonly maxYear: number;
  readonly lastUpdatedAt: string;
  readonly series: Readonly<Record<string, HistoricalSeries>>;
}

export interface YearRange {
  readonly startYear: number;
  readonly endYear: number;
}

export interface ReturnAdjustmentOptions {
  /** Si es true, descuenta las comisiones anuales (TER o override por activo) */
  readonly applyFees?: boolean;
  /** Comisiones personalizadas por holdingId (% anual) que sobrescriben el TER */
  readonly feeOverrides?: Readonly<Record<string, number>>;
  /** Si es true, descuenta la inflación para mostrar poder adquisitivo real */
  readonly applyInflation?: boolean;
  /** Tasa anual de inflación asumida (%) — ej: 2.5 */
  readonly inflationRatePct?: number;
}

export interface YearlyGrowthPoint {
  readonly year: number;
  /** Rentabilidad anual efectiva en % (tras comisiones e inflación si aplican) */
  readonly returnPct: number;
  /** Índice acumulado partiendo de 100 antes del primer año efectivo */
  readonly indexValue: number;
}

export interface CagrCalculationResult {
  /** CAGR redondeado a 2 decimales para visualización */
  readonly cagrPct: number | null;
  /** CAGR exacto sin redondeo intermedio para proyecciones compuestas largas */
  readonly exactCagrPct: number | null;
  readonly totalReturnPct: number | null;
  readonly effectiveStartYear: number | null;
  readonly effectiveEndYear: number | null;
  readonly yearsCount: number;
  readonly isPartialRange: boolean;
  readonly yearlyPoints: readonly YearlyGrowthPoint[];
}

export interface HoldingHistoricalPerformance {
  readonly holding: PortfolioHolding;
  readonly seriesId: string | null;
  readonly seriesLabel: string;
  readonly source: HistoricalDataSource;
  readonly lastUpdatedAt: string | null;
  readonly usesCustomReturn: boolean;
  /** Comisión anual configurada para este activo (override o TER de cartera) */
  readonly configuredFeePct: number;
  /** Comisión realmente descontada en el cálculo actual (0 si el check está desactivado) */
  readonly terAppliedPct: number;
  /** Inflación realmente descontada en el cálculo actual (0 si el check está desactivado) */
  readonly inflationAppliedPct: number;
  readonly result: CagrCalculationResult;
}

export interface PortfolioHistoricalSummary {
  readonly range: YearRange;
  readonly items: readonly HoldingHistoricalPerformance[];
  /** Rentabilidad anual media ponderada de toda la cartera (incluyendo efectivo) */
  readonly weightedCagrAllPct: number | null;
  /** Rentabilidad anual media ponderada solo sobre el bloque invertido */
  readonly weightedCagrInvestedPct: number | null;
  readonly coveredAmountEur: number;
  readonly totalAmountEur: number;
}

export interface StackedAssetCurve {
  readonly holdingId: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly initialAmountEur: number;
  readonly annualRatePct: number;
  /** Valor individual del activo en EUR para cada año del eje X */
  readonly valuesEur: readonly number[];
  readonly finalValueEur: number;
}

export interface StackedProjectionResult {
  readonly years: readonly number[];
  /** Ordenadas de MENOR rentabilidad (abajo) a MAYOR rentabilidad (arriba) */
  readonly assetSeries: readonly StackedAssetCurve[];
  /** Suma acumulada de todos los activos habilitados en cada año */
  readonly totalValuesEur: readonly number[];
  readonly initialTotalEur: number;
  readonly finalTotalEur: number;
  /** CAGR compuesto real del conjunto de activos a lo largo del horizonte */
  readonly effectivePortfolioCagrPct: number | null;
}

export type FreshnessStatus = 'fresh' | 'stale' | 'baseline';

export interface SeriesFreshnessItem {
  readonly id: string;
  readonly label: string;
  readonly category: AssetCategoryId;
  readonly source: HistoricalDataSource;
  readonly lastUpdatedAt: string;
  readonly status: FreshnessStatus;
  readonly firstYear: number | null;
  readonly lastYear: number | null;
  readonly yearsAvailable: number;
}

export interface SeriesFreshnessSummary {
  readonly totalCount: number;
  readonly freshCount: number;
  readonly staleCount: number;
  readonly baselineCount: number;
  readonly lastGlobalUpdateAt: string;
  readonly items: readonly SeriesFreshnessItem[];
}

export const HISTORICAL_MIN_YEAR = 1990;
export const HISTORICAL_MAX_YEAR = 2026;
export const DEFAULT_FUTURE_HORIZON_YEARS = 50;
export const DEFAULT_INFLATION_RATE_PCT = 2.5;
export const MONTHLY_REFRESH_WINDOW_DAYS = 30;