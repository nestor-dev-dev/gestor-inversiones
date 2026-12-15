import type { AssetCategoryId, TaxTreatment } from './asset';
import type {
  ContinuousTimelineProjection,
  TimelineAssetSeries,
  TimelinePointMeta,
} from './checkpoint';
import { DEFAULT_TAX_CONFIG, type TaxConfig } from './tax';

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
  /** Fecha exacta YYYY-MM-DD en la que se deja de cobrar sueldo (fija en el tiempo). null = todo el horizonte */
  readonly salaryEndDate?: string | null;
  /** Respaldo heredado si no hay salaryEndDate (años desde hoy). null/undefined = todo el horizonte */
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
export type OperationTaxOverride = 'auto' | 'taxable' | 'exempt';
export type SellAllocationMode = 'proportional' | 'custom';
export type SellAmountBasis = 'net' | 'gross';
export type TransferValueMode = 'percent' | 'eur';
export type OperationValueMode = TransferValueMode;
export type OperationLifecycleStatus = 'completed' | 'active' | 'upcoming';

export interface OperationDateSpec {
  readonly mode: DateAnchorMode;
  /** Fecha exacta YYYY-MM-DD (cuando mode === 'exact') */
  readonly exactDate?: string;
  /** Años desde hoy (solo usado como atajo o compatibilidad con planes previos) */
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
  readonly taxTreatment?: TaxTreatment;
  /** Importe en EUR por ejecución (mensual, anual o puntual; en modo % puede ser 0) */
  readonly amountEur: number;
  /**
   * Porcentaje (0–100) usado cuando la operación/bloque está en modo 'percent':
   * - Transferencia orígenes: % del saldo de ese activo origen que se retira.
   * - Transferencia destinos: % del bote transferido asignado a ese destino (deben sumar 100%).
   * - Compra periódica: % del máximo dinero invertible asignado a ese activo (suma <= 100%).
   * - Compra única: % del saldo de la cuenta de efectivo origen (suma <= 100%).
   * - Venta por activo: % del saldo de ese activo que se vende en cada ejecución.
   */
  readonly percent?: number;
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
  /** Si es true, el importe crece con la inflación anual configurada (en gastos periódicos, hasta la fecha de inicio) */
  readonly adjustForInflation: boolean;
  /**
   * Solo para gastos periódicos (monthly / annual):
   * - false (por defecto): la cuota queda fija en euros una vez iniciada la operación (tipo fijo).
   * - true: la cuota varía cada año según `expenseAnnualChangePct` (positivo o negativo).
   */
  readonly expenseAnnualChangeEnabled?: boolean;
  /** Variación anual % de la cuota en gastos periódicos (ej. 2.5 o -0.65). Por defecto usa el IPC. */
  readonly expenseAnnualChangePct?: number;
  /**
   * Control fiscal de la operación:
   * - 'auto' (por defecto): el motor detecta automáticamente si tributa según país y activos.
   * - 'taxable' / 'exempt': anulación manual del usuario.
   */
  readonly taxOverride?: OperationTaxOverride;
  /** Compatibilidad con estados previos */
  readonly applyTaxes?: boolean;
  readonly taxMode?: OperationTaxMode;
  /** Porcentaje fijo sobre plusvalías cuando taxMode === 'custom_flat' (ej. 19) */
  readonly customTaxRatePct?: number;
  /** En compras y ventas: 'eur' (por defecto) o 'percent' */
  readonly valueMode?: OperationValueMode;
  /** En ventas: 'proportional' reparte según el peso real de los activos; 'custom' usa los importes de `lines` */
  readonly sellAllocationMode?: SellAllocationMode;
  /** En ventas: 'net' = importe limpio que entra en efectivo tras impuestos; 'gross' = importe bruto vendido */
  readonly amountBasis?: SellAmountBasis;
  /** Importe total en EUR (usado en ventas en modo 'proportional' + 'eur') */
  readonly totalAmountEur?: number;
  /** Porcentaje total 0–100 (usado en ventas en modo 'proportional' + 'percent') */
  readonly totalPercent?: number;
  /** Compatibilidad con backups previos (cuando ambos bloques de transfer compartían un único modo) */
  readonly transferValueMode?: TransferValueMode;
  /** Modo independiente para los ORÍGENES de una transferencia ('percent' | 'eur') */
  readonly transferSourceMode?: TransferValueMode;
  /** Modo independiente para los DESTINOS de una transferencia ('percent' | 'eur') */
  readonly transferDestMode?: TransferValueMode;
  /** Líneas multi-activo (para buy, sell y destinos de transfer) */
  readonly lines: readonly OperationAssetLine[];
  /** Multi-origen en transferencias únicas (activos o cuentas) */
  readonly sourceAssets?: readonly OperationAssetLine[];
  /** Origen único heredado en transferencias (compatibilidad con backups previos) */
  readonly sourceAsset?: OperationAssetLine;
  /** Cuenta corriente/remunerada asociada (destino en sell, origen en buy único o expense) */
  readonly cashAccount?: CashAccountRef;
  /** Importe total en operaciones de tipo expense */
  readonly expenseAmountEur?: number;
  readonly notes?: string;
}

export interface SimulationPlan {
  /** Horizonte en años (mínimo dinámico; máx. 80) */
  readonly horizonYears: number;
  /** Régimen fiscal del simulador (12 países o personalizado, indexado a inflación) */
  readonly taxConfig?: TaxConfig;
  readonly cashflow: CashflowConfig;
  readonly operations: readonly FutureOperation[];
}

export interface ResolvedOperationWindow {
  readonly operationId: string;
  readonly startDate: string;
  readonly endDate: string;
  /** Meses desde hoy acotados a >= 0 (posición visual en el futuro) */
  readonly startMonthOffset: number;
  readonly endMonthOffset: number;
  /** Meses reales con signo desde hoy (negativos si ya empezó o terminó en el pasado) */
  readonly rawStartMonthOffset: number;
  readonly rawEndMonthOffset: number;
  readonly durationYears: number;
  /** Años restantes desde hoy hasta el fin de la operación (0 si ya finalizó) */
  readonly remainingYears: number;
  /** true cuando la operación tiene fin "Próxima operación" y ninguna operación posterior la cierra (∞) */
  readonly isOpenEnded: boolean;
  /** Estado respecto a Hoy: finalizada en el pasado, activa actualmente o programada a futuro */
  readonly status: OperationLifecycleStatus;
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
  /** Importe bruto mensual al inicio de la venta (expresado en la unidad del gráfico: real o nominal) */
  readonly monthlyAmountEur: number;
  /** Importe bruto anual al inicio de la venta */
  readonly annualAmountEur: number;
  /** Importe neto mensual tras impuestos al inicio de la venta */
  readonly monthlyNetAmountEur: number;
  /** Importe neto anual tras impuestos al inicio de la venta */
  readonly annualNetAmountEur: number;
  /** Tasa anual bruta de retirada sobre el patrimonio (%) */
  readonly annualPortfolioPct: number;
  readonly rateStyle: WithdrawalRateStyle;
  readonly assetBreakdown: readonly SaleAssetBreakdownMetric[];
}

export interface TransferLegMetric {
  readonly assetId: string;
  readonly assetName: string;
  /** Importe ejecutado en EUR (en la unidad visual del gráfico: real o nominal) */
  readonly amountEur: number;
  /** En orígenes: % retirado del saldo del activo. En destinos: % del bote recibido */
  readonly percent: number;
  /** Saldo proyectado del activo justo antes de ejecutar el traspaso */
  readonly balanceBeforeEur?: number;
}

export interface TransferOperationMetrics {
  readonly operationId: string;
  readonly date: string;
  readonly valueMode: TransferValueMode;
  readonly sourceMode: TransferValueMode;
  readonly destMode: TransferValueMode;
  readonly totalGrossMovedEur: number;
  readonly totalTaxPaidEur: number;
  readonly totalNetReceivedEur: number;
  readonly sources: readonly TransferLegMetric[];
  readonly destinations: readonly TransferLegMetric[];
}

export interface ProjectedBalanceSnapshot {
  readonly date: string;
  readonly timestampMs: number;
  readonly balancesByAssetId: Readonly<Record<string, number>>;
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
  readonly transferMetricsByOpId: Readonly<
    Record<string, TransferOperationMetrics>
  >;
  /** Saldos exactos (en unidad del gráfico) justo ANTES de ejecutarse cada operación (transfer, buy, sell) */
  readonly preTransferBalancesByOpId: Readonly<
    Record<string, Readonly<Record<string, number>>>
  >;
  /** Saldos proyectados de todos los activos (incluido efectivo) para estimar operaciones en cualquier fecha */
  readonly projectedBalancesTimeline: readonly ProjectedBalanceSnapshot[];
  readonly deficits: readonly DeficitEvent[];
  readonly hasAnyDeficit: boolean;
  /** Suma total de impuestos pagados (ventas, transferencias tributables e intereses) */
  readonly totalTaxesPaidEur: number;
  readonly monthlyInvertibleTodayEur: number;
  readonly annualInvertibleTodayEur: number;
}

export const SALARY_CASH_ID = '__salary_cash__';
export const SALARY_CASH_NAME = 'Efectivo (Sueldo · 0%)';
export const MIN_HORIZON_YEARS = 1;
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
  salaryEndDate: null,
  salaryEndYears: null,
  salaryRouting: [],
};

export const DEFAULT_SIMULATION_PLAN: SimulationPlan = {
  horizonYears: 50,
  taxConfig: DEFAULT_TAX_CONFIG,
  cashflow: DEFAULT_CASHFLOW_CONFIG,
  operations: [],
};