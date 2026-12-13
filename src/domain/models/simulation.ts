import type { AssetCategoryId } from './asset';
import type {
  ContinuousTimelineProjection,
  TimelineAssetSeries,
  TimelinePointMeta,
} from './checkpoint';

export type CashflowPeriodView = 'monthly' | 'annual';

/** Partida editable dentro del desglose de gastos */
export interface ExpenseCategoryItem {
  readonly id: string;
  readonly name: string;
  /** Importe mensual en EUR a precios de hoy */
  readonly monthlyAmountEur: number;
}

/** Regla opcional para desviar un % del sueldo directamente a una cuenta corriente o remunerada */
export interface SalaryRoutingRule {
  readonly id: string;
  /** holdingId de una cuenta existente o ID virtual de cuenta nueva */
  readonly targetAccountId: string;
  readonly targetAccountName: string;
  readonly targetCategory: 'remunerated_account' | 'non_remunerated_account';
  readonly percentOfSalary: number;
  readonly customAnnualReturnPct?: number;
}

/** Configuración de Sueldo, Gastos y enrutado de liquidez */
export interface CashflowConfig {
  /** Sueldo neto mensual en EUR a precios de hoy */
  readonly monthlySalaryEur: number;
  readonly periodView: CashflowPeriodView;
  readonly expenses: readonly ExpenseCategoryItem[];
  readonly salaryTracksInflation: boolean;
  readonly expensesTrackInflation: boolean;
  /** Años durante los que se cobra sueldo (ej. 30 hasta jubilación). null/undefined = todo el horizonte */
  readonly salaryEndYears?: number | null;
  readonly salaryRouting: readonly SalaryRoutingRule[];
}

export type OperationFrequency = 'once' | 'monthly' | 'annual';

/**
 * Tipos de operación soportados:
 * - once: 'transfer' | 'buy' | 'sell' | 'expense'
 * - monthly / annual: 'buy' | 'sell' | 'expense'
 */
export type OperationKind = 'transfer' | 'buy' | 'sell' | 'expense';

export type DateAnchorMode =
  | 'exact'
  | 'relative_years'
  | 'last_operation'
  | 'next_operation';

export type OperationTaxMode = 'spain_brackets' | 'custom_flat';

export interface OperationDateSpec {
  readonly mode: DateAnchorMode;
  /** Fecha exacta YYYY-MM-DD (cuando mode === 'exact') */
  readonly exactDate?: string;
  /** Años desde hoy (cuando mode === 'relative_years') */
  readonly relativeYears?: number;
}

/** Línea de activo dentro de una operación multi-activo */
export interface OperationAssetLine {
  readonly id: string;
  /** holdingId existente en cartera, '__salary_cash__' o ID de activo nuevo de catálogo */
  readonly assetId: string;
  readonly assetName: string;
  readonly category: AssetCategoryId;
  readonly catalogProductId?: string;
  /** Importe en EUR por ejecución (mensual, anual o puntual) */
  readonly amountEur: number;
  readonly customAnnualReturnPct?: number;
  readonly ter?: number;
}

/** Cuenta de efectivo origen/destino para compras, ventas o gastos */
export interface CashAccountRef {
  /** '__salary_cash__' (Efectivo del sueldo, 0%) o holdingId / nueva cuenta de catálogo */
  readonly accountId: string;
  readonly accountName: string;
  readonly category: 'remunerated_account' | 'non_remunerated_account';
  readonly catalogProductId?: string;
  readonly customAnnualReturnPct?: number;
}

export interface FutureOperation {
  readonly id: string;
  readonly name: string;
  readonly frequency: OperationFrequency;
  readonly kind: OperationKind;
  /** Fecha única (once) o fecha de inicio (monthly / annual) */
  readonly start: OperationDateSpec;
  /** Solo para monthly / annual */
  readonly end?: OperationDateSpec;
  /** Si es true, el importe crece con la inflación anual configurada */
  readonly adjustForInflation: boolean;
  /**
   * Fiscalidad sobre plusvalías en Ventas y Transferencias:
   * - En 'sell': true por defecto (siempre tributa salvo que se desmarque).
   * - En 'transfer': false por defecto (traspaso exento entre fondos en España), activable si hay peaje fiscal.
   */
  readonly applyTaxes?: boolean;
  readonly taxMode?: OperationTaxMode;
  /** Porcentaje fijo sobre plusvalías cuando taxMode === 'custom_flat' (ej. 19) */
  readonly customTaxRatePct?: number;
  /** Líneas multi-activo (para buy, sell y destinos de transfer) */
  readonly lines: readonly OperationAssetLine[];
  /** Origen en transferencias únicas (activo o cuenta) */
  readonly sourceAsset?: OperationAssetLine;
  /** Cuenta corriente/remunerada asociada (destino en sell, origen en buy único o expense) */
  readonly cashAccount?: CashAccountRef;
  /** Importe total en operaciones de tipo expense */
  readonly expenseAmountEur?: number;
  readonly notes?: string;
}

export interface SimulationPlan {
  /** Horizonte en años (mínimo dinámico = fin de la última operación; máx. 80) */
  readonly horizonYears: number;
  readonly cashflow: CashflowConfig;
  readonly operations: readonly FutureOperation[];
}

export interface ResolvedOperationWindow {
  readonly operationId: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly startMonthOffset: number;
  readonly endMonthOffset: number;
  readonly durationYears: number;
}

export interface WithdrawalRateStyle {
  readonly annualPortfolioPct: number;
  /** Color RGB continuo interpolado (verde <=3%, amarillo 4%, rojo >=5%) */
  readonly rgbColor: string;
  readonly severity: 'excellent' | 'moderate' | 'caution' | 'danger';
  readonly label: string;
}

export interface SaleAssetBreakdownMetric {
  readonly assetId: string;
  readonly assetName: string;
  readonly amountPerPeriodEur: number;
  readonly monthlyEquivalentEur: number;
  readonly annualEquivalentEur: number;
  readonly assetBalanceAtStartEur: number;
  /** % anual sobre el saldo proyectado de ese activo al comenzar la venta */
  readonly annualAssetPct: number | null;
  /** % puntual sobre el saldo del activo (en ventas únicas) */
  readonly singleShotAssetPct: number | null;
}

export interface SaleOperationMetrics {
  readonly operationId: string;
  readonly startDate: string;
  readonly portfolioValueAtStartEur: number;
  readonly monthlyAmountEur: number;
  readonly annualAmountEur: number;
  readonly annualPortfolioPct: number;
  readonly rateStyle: WithdrawalRateStyle;
  readonly assetBreakdown: readonly SaleAssetBreakdownMetric[];
}

export interface DeficitEvent {
  readonly date: string;
  readonly monthOffset: number;
  readonly assetId: string;
  readonly assetName: string;
  readonly shortfallEur: number;
  readonly operationName?: string;
}

export interface TimelineGanttItem {
  readonly operation: FutureOperation;
  readonly resolved: ResolvedOperationWindow;
  /** Carril horizontal (0, 1, 2...) asignado para operaciones simultáneas */
  readonly lane: number;
  readonly totalLanesInCluster: number;
  /** Posición porcentual vertical (0–100%) dentro del horizonte total */
  readonly topPct: number;
  readonly heightPct: number;
}

export interface PeriodicBuyBudgetCheck {
  readonly ok: boolean;
  readonly monthlyInvertibleEur: number;
  readonly peakMonthlyBuyEur: number;
  readonly peakDate?: string;
  readonly excessEur: number;
}

export interface SimulatedTimelinePointMeta extends TimelinePointMeta {
  readonly hasDeficit?: boolean;
  readonly deficitEur?: number;
  readonly deficitLabels?: readonly string[];
  readonly cumulativeTaxesEur?: number;
}

export interface SimulatedTimelineProjection
  extends Omit<ContinuousTimelineProjection, 'timeline' | 'assetSeries'> {
  readonly timeline: readonly SimulatedTimelinePointMeta[];
  readonly assetSeries: readonly TimelineAssetSeries[];
  readonly effectiveHorizonYears: number;
  readonly minRequiredHorizonYears: number;
  readonly resolvedOperations: Readonly<Record<string, ResolvedOperationWindow>>;
  readonly saleMetricsByOpId: Readonly<Record<string, SaleOperationMetrics>>;
  readonly deficits: readonly DeficitEvent[];
  readonly hasAnyDeficit: boolean;
  /** Suma total de impuestos pagados en ventas y transferencias tributables a lo largo del horizonte */
  readonly totalTaxesPaidEur: number;
  readonly monthlyInvertibleTodayEur: number;
  readonly annualInvertibleTodayEur: number;
}

export const SALARY_CASH_ID = '__salary_cash__';
export const SALARY_CASH_NAME = 'Efectivo (Sueldo · 0%)';
export const MIN_HORIZON_YEARS = 5;
export const MAX_HORIZON_YEARS = 80;
export const DEFAULT_CHAIN_OFFSET_YEARS = 10;
export const DEFAULT_CUSTOM_TAX_RATE_PCT = 19;

export const DEFAULT_EXPENSE_ITEMS: readonly ExpenseCategoryItem[] = [
  { id: 'exp-basic', name: 'Gastos básicos', monthlyAmountEur: 900 },
  { id: 'exp-other', name: 'Otros gastos', monthlyAmountEur: 300 },
];

export const DEFAULT_CASHFLOW_CONFIG: CashflowConfig = {
  monthlySalaryEur: 2000,
  periodView: 'monthly',
  expenses: DEFAULT_EXPENSE_ITEMS,
  salaryTracksInflation: true,
  expensesTrackInflation: true,
  salaryEndYears: null,
  salaryRouting: [],
};

export const DEFAULT_SIMULATION_PLAN: SimulationPlan = {
  horizonYears: 50,
  cashflow: DEFAULT_CASHFLOW_CONFIG,
  operations: [],
};