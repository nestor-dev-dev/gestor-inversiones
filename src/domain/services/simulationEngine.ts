import { resolveSeriesIdForHolding } from '../../data/historical/catalogSeriesMap';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type PortfolioHolding,
  type TaxTreatment,
} from '../models/asset';
import type {
  PortfolioCheckpoint,
  TimelineAssetSeries,
} from '../models/checkpoint';
import {
  DEFAULT_INFLATION_RATE_PCT,
  type HistoricalReturnsDatabase,
  type HoldingHistoricalPerformance,
  type YearRange,
} from '../models/historical';
import {
  DEFAULT_CHAIN_OFFSET_YEARS,
  DEFAULT_CUSTOM_TAX_RATE_PCT,
  MAX_HORIZON_YEARS,
  MIN_HORIZON_YEARS,
  SALARY_CASH_ID,
  SALARY_CASH_NAME,
  type CashflowConfig,
  type DeficitEvent,
  type FutureOperation,
  type OperationDateSpec,
  type OperationTaxMode,
  type PeriodicBuyBudgetCheck,
  type ResolvedOperationWindow,
  type SaleAssetBreakdownMetric,
  type SaleOperationMetrics,
  type SimulatedTimelinePointMeta,
  type SimulatedTimelineProjection,
  type SimulationPlan,
  type TimelineGanttItem,
  type WithdrawalRateStyle,
} from '../models/simulation';
import { DEFAULT_TAX_CONFIG, type ResolvedTaxDefinition } from '../models/tax';
import {
  dateKeyToUtcNoonMs,
  getLocalTodayDateKey,
  isValidDateKey,
  sortCheckpointsChronologically,
} from './checkpointService';
import { calculateCagrFromAnnualReturns } from './historicalCalculator';
import {
  calculateGrossForNetReal,
  calculateMarginalTaxReal,
  detectOperationTaxability,
  getInterestAndDividendTaxRate,
  resolveTaxDefinition,
} from './taxEngine';
import { addYearsToDateKey } from './timelineProjection';

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

// =============================================================================
// 1. UTILIDADES DE FECHAS, CASHFLOW Y FISCALIDAD DE OPERACIONES
// =============================================================================

export function addMonthsToDateKey(dateKey: string, monthsToAdd: number): string {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const baseYear = Number(yStr);
  const baseMonthIdx = Number(mStr) - 1;
  const baseDay = Number(dStr);

  const totalMonths = baseYear * 12 + baseMonthIdx + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = ((totalMonths % 12) + 12) % 12;

  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthIdx + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(baseDay, daysInTargetMonth);

  return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function monthsBetweenDateKeys(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const rawMonths = (ty - fy) * 12 + (tm - fm) + (td - fd) / 30.4375;
  return Math.max(0, Math.round(rawMonths));
}

/**
 * Helper compatible con llamadas previas: calcula el impuesto marginal en EUR de hoy
 * usando el régimen fiscal de España por defecto o un tipo fijo personalizado.
 */
export function computeMarginalCapitalGainsTax(
  newGainEur: number,
  priorAnnualGainsEur: number,
  taxMode: OperationTaxMode = 'spain_brackets',
  customTaxRatePct?: number,
  taxDef?: ResolvedTaxDefinition,
): number {
  const safeGain = sanitizeNonNegative(newGainEur);
  if (safeGain <= 0) return 0;

  if (taxMode === 'custom_flat') {
    const pct =
      typeof customTaxRatePct === 'number' && Number.isFinite(customTaxRatePct)
        ? Math.max(0, Math.min(100, customTaxRatePct))
        : DEFAULT_CUSTOM_TAX_RATE_PCT;
    return safeGain * (pct / 100);
  }

  const activeDef = taxDef ?? resolveTaxDefinition(DEFAULT_TAX_CONFIG);
  return calculateMarginalTaxReal(activeDef, safeGain, priorAnnualGainsEur);
}

/**
 * Resuelve si una operación tributa (respetando `taxOverride: 'auto' | 'taxable' | 'exempt'`,
 * la autodetección por país y activos, y la retrocompatibilidad con `applyTaxes`).
 */
export function doesOperationPayTaxes(
  op: FutureOperation,
  taxDef: ResolvedTaxDefinition = resolveTaxDefinition(DEFAULT_TAX_CONFIG),
): boolean {
  if (op.kind === 'buy' || op.kind === 'expense') return false;
  if (op.taxOverride === 'exempt') return false;
  if (op.taxOverride === 'taxable') return true;

  if (op.taxOverride === 'auto' || op.applyTaxes === undefined) {
    return detectOperationTaxability({
      kind: op.kind,
      taxDef,
      sourceAsset: op.sourceAsset
        ? {
            category: op.sourceAsset.category,
            taxTreatment: op.sourceAsset.taxTreatment,
          }
        : undefined,
      targetAssets: op.lines.map((l) => ({
        category: l.category,
        taxTreatment: l.taxTreatment,
      })),
    }).taxable;
  }

  return op.applyTaxes;
}

export function computeCashflowTotals(cashflow: CashflowConfig): {
  readonly monthlySalaryEur: number;
  readonly annualSalaryEur: number;
  readonly monthlyExpensesEur: number;
  readonly annualExpensesEur: number;
  readonly monthlyInvertibleEur: number;
  readonly annualInvertibleEur: number;
  readonly routedSalaryPct: number;
  readonly monthlyRoutedEur: number;
  readonly monthlyFreeCashPoolEur: number;
} {
  const monthlySalaryEur = roundTo2(
    sanitizeNonNegative(cashflow.monthlySalaryEur),
  );
  const rawExpenses = cashflow.expenses.reduce(
    (sum, item) => sum + sanitizeNonNegative(item.monthlyAmountEur),
    0,
  );
  const monthlyExpensesEur = roundTo2(Math.min(monthlySalaryEur, rawExpenses));
  const monthlyInvertibleEur = roundTo2(
    Math.max(0, monthlySalaryEur - monthlyExpensesEur),
  );

  const routedSalaryPct = roundTo2(
    Math.min(
      100,
      cashflow.salaryRouting.reduce(
        (sum, rule) => sum + sanitizeNonNegative(rule.percentOfSalary),
        0,
      ),
    ),
  );
  const monthlyRoutedEur = roundTo2(
    Math.min(monthlyInvertibleEur, (monthlySalaryEur * routedSalaryPct) / 100),
  );
  const monthlyFreeCashPoolEur = roundTo2(
    Math.max(0, monthlyInvertibleEur - monthlyRoutedEur),
  );

  return {
    monthlySalaryEur,
    annualSalaryEur: roundTo2(monthlySalaryEur * 12),
    monthlyExpensesEur,
    annualExpensesEur: roundTo2(monthlyExpensesEur * 12),
    monthlyInvertibleEur,
    annualInvertibleEur: roundTo2(monthlyInvertibleEur * 12),
    routedSalaryPct,
    monthlyRoutedEur,
    monthlyFreeCashPoolEur,
  };
}

// =============================================================================
// 2. DEGRADADO RGB CONTINUO PARA PORCENTAJE ANUAL DE RETIRADA (VENTAS)
// =============================================================================

type RgbTuple = readonly [number, number, number];

const RGB_EXCELLENT: RgbTuple = [16, 185, 129]; // #10b981 (<= 2.5%)
const RGB_THREE_PCT: RgbTuple = [34, 197, 94]; // #22c55e (3.0%)
const RGB_FOUR_PCT: RgbTuple = [234, 179, 8]; // #eab308 (4.0%)
const RGB_FIVE_PCT: RgbTuple = [239, 68, 68]; // #ef4444 (>= 5.0%)

function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
  return `rgb(${r}, ${g}, ${bl})`;
}

export function interpolateWithdrawalColor(
  annualPortfolioPct: number,
): WithdrawalRateStyle {
  const pct = Math.max(
    0,
    Number.isFinite(annualPortfolioPct) ? annualPortfolioPct : 0,
  );

  let rgbColor: string;
  let severity: WithdrawalRateStyle['severity'];
  let label: string;

  if (pct <= 3) {
    const t = pct <= 2 ? 0 : (pct - 2) / 1;
    rgbColor = lerpRgb(RGB_EXCELLENT, RGB_THREE_PCT, t);
    severity = 'excellent';
    label = 'Muy recomendable';
  } else if (pct <= 4) {
    const t = (pct - 3) / 1;
    rgbColor = lerpRgb(RGB_THREE_PCT, RGB_FOUR_PCT, t);
    severity = 'moderate';
    label = 'Moderado';
  } else if (pct <= 5) {
    const t = (pct - 4) / 1;
    rgbColor = lerpRgb(RGB_FOUR_PCT, RGB_FIVE_PCT, t);
    severity = 'caution';
    label = 'Medio-alto';
  } else {
    rgbColor = `rgb(${RGB_FIVE_PCT[0]}, ${RGB_FIVE_PCT[1]}, ${RGB_FIVE_PCT[2]})`;
    severity = 'danger';
    label = 'Muy alto';
  }

  return {
    annualPortfolioPct: roundTo2(pct),
    rgbColor,
    severity,
    label,
  };
}

// =============================================================================
// 3. RESOLUCIÓN DE FECHAS ENCADENADAS (ÚLTIMA <-> PRÓXIMA + 10 AÑOS) Y HORIZONTE
// =============================================================================

function resolveSimpleDateSpec(
  spec: OperationDateSpec,
  todayDateKey: string,
  fallbackDateKey: string,
): string {
  if (spec.mode === 'exact' && spec.exactDate && isValidDateKey(spec.exactDate)) {
    return spec.exactDate < todayDateKey ? todayDateKey : spec.exactDate;
  }
  if (spec.mode === 'relative_years') {
    const yrs = Math.max(
      0,
      Math.min(MAX_HORIZON_YEARS, Number(spec.relativeYears ?? 0)),
    );
    const months = Math.round(yrs * 12);
    return addMonthsToDateKey(todayDateKey, months);
  }
  return fallbackDateKey;
}

export function getDefaultStartSpecForNewOperation(
  existingOps: readonly FutureOperation[],
  todayDateKey: string = getLocalTodayDateKey(),
  horizonYears = 50,
): OperationDateSpec {
  if (existingOps.length === 0) {
    return { mode: 'relative_years', relativeYears: 0 };
  }

  const resolved = resolveAllOperationWindows(
    existingOps,
    todayDateKey,
    horizonYears,
  );
  const lastOp = existingOps[existingOps.length - 1];
  const lastRes = resolved[lastOp.id];

  if (lastOp.frequency !== 'once' && lastOp.end?.mode === 'next_operation') {
    const baseStartDate = lastRes?.startDate ?? todayDateKey;
    const targetDate = addYearsToDateKey(
      baseStartDate,
      DEFAULT_CHAIN_OFFSET_YEARS,
    );
    const yearsFromToday = roundTo2(
      monthsBetweenDateKeys(todayDateKey, targetDate) / 12,
    );
    return {
      mode: 'relative_years',
      relativeYears: Math.min(MAX_HORIZON_YEARS, yearsFromToday),
    };
  }

  return { mode: 'last_operation' };
}

export function resolveAllOperationWindows(
  operations: readonly FutureOperation[],
  todayDateKey: string,
  requestedHorizonYears: number,
): Readonly<Record<string, ResolvedOperationWindow>> {
  const safeHorizon = Math.max(
    MIN_HORIZON_YEARS,
    Math.min(MAX_HORIZON_YEARS, Math.round(requestedHorizonYears)),
  );
  const horizonEndDate = addYearsToDateKey(todayDateKey, safeHorizon);

  interface DraftWindow {
    readonly op: FutureOperation;
    startDate: string;
    endDate: string;
    readonly endIsNextOp: boolean;
  }

  const drafts: DraftWindow[] = [];

  for (let i = 0; i < operations.length; i += 1) {
    const op = operations[i];
    const prevDraft = i > 0 ? drafts[i - 1] : undefined;

    let startDate: string;
    if (op.start.mode === 'last_operation') {
      if (!prevDraft) {
        startDate = todayDateKey;
      } else if (prevDraft.endIsNextOp) {
        startDate = addYearsToDateKey(
          prevDraft.startDate,
          DEFAULT_CHAIN_OFFSET_YEARS,
        );
      } else {
        startDate = prevDraft.endDate;
      }
    } else {
      startDate = resolveSimpleDateSpec(op.start, todayDateKey, todayDateKey);
    }

    const endIsNextOp =
      op.frequency !== 'once' && op.end?.mode === 'next_operation';

    let endDate: string;
    if (op.frequency === 'once') {
      endDate = startDate;
    } else if (endIsNextOp) {
      endDate = horizonEndDate;
    } else if (op.end) {
      endDate = resolveSimpleDateSpec(op.end, todayDateKey, horizonEndDate);
    } else {
      endDate = horizonEndDate;
    }

    if (endDate < startDate) {
      endDate = startDate;
    }

    drafts.push({ op, startDate, endDate, endIsNextOp });
  }

  for (let i = 0; i < drafts.length; i += 1) {
    const curr = drafts[i];
    if (!curr.endIsNextOp) continue;

    const nextCandidate = drafts
      .slice(i + 1)
      .filter((d) => d.startDate >= curr.startDate)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];

    if (nextCandidate) {
      curr.endDate = nextCandidate.startDate;
    }
  }

  const result: Record<string, ResolvedOperationWindow> = {};
  for (const d of drafts) {
    const startMonthOffset = monthsBetweenDateKeys(todayDateKey, d.startDate);
    const endMonthOffset = Math.max(
      startMonthOffset,
      monthsBetweenDateKeys(todayDateKey, d.endDate),
    );
    const durationYears = roundTo2((endMonthOffset - startMonthOffset) / 12);

    result[d.op.id] = {
      operationId: d.op.id,
      startDate: d.startDate,
      endDate: d.endDate,
      startMonthOffset,
      endMonthOffset,
      durationYears,
    };
  }

  return result;
}

export function computeMinRequiredHorizonYears(
  operations: readonly FutureOperation[],
  todayDateKey: string = getLocalTodayDateKey(),
): number {
  if (operations.length === 0) return MIN_HORIZON_YEARS;

  const resolved = resolveAllOperationWindows(
    operations,
    todayDateKey,
    MAX_HORIZON_YEARS,
  );

  let maxYears = MIN_HORIZON_YEARS;
  for (const op of operations) {
    const w = resolved[op.id];
    if (!w) continue;

    const startYears = Math.ceil(w.startMonthOffset / 12);
    maxYears = Math.max(maxYears, startYears);

    const hasOpenEnd =
      op.frequency !== 'once' &&
      op.end?.mode === 'next_operation' &&
      w.endMonthOffset >= MAX_HORIZON_YEARS * 12;

    if (!hasOpenEnd) {
      const endYears = Math.ceil(w.endMonthOffset / 12);
      maxYears = Math.max(maxYears, endYears);
    } else {
      maxYears = Math.max(maxYears, startYears + 1);
    }
  }

  return Math.max(MIN_HORIZON_YEARS, Math.min(MAX_HORIZON_YEARS, maxYears));
}

// =============================================================================
// 4. VALIDACIÓN DE TOPE INVERTIBLE PARA COMPRAS PERIÓDICAS SIMULTÁNEAS
// =============================================================================

export function getOperationTotalAmountEur(op: FutureOperation): number {
  if (op.kind === 'expense') {
    return roundTo2(sanitizeNonNegative(op.expenseAmountEur ?? 0));
  }
  if (
    op.kind === 'sell' &&
    op.sellAllocationMode === 'proportional' &&
    typeof op.totalAmountEur === 'number' &&
    Number.isFinite(op.totalAmountEur)
  ) {
    return roundTo2(sanitizeNonNegative(op.totalAmountEur));
  }
  return roundTo2(
    op.lines.reduce((sum, l) => sum + sanitizeNonNegative(l.amountEur), 0),
  );
}

export function validatePeriodicBuyBudget(
  operations: readonly FutureOperation[],
  cashflow: CashflowConfig,
  todayDateKey: string = getLocalTodayDateKey(),
  horizonYears = 50,
): PeriodicBuyBudgetCheck {
  const { monthlyInvertibleEur } = computeCashflowTotals(cashflow);
  const buyOps = operations.filter(
    (op) => op.kind === 'buy' && op.frequency !== 'once',
  );

  if (buyOps.length === 0) {
    return {
      ok: true,
      monthlyInvertibleEur,
      peakMonthlyBuyEur: 0,
      excessEur: 0,
    };
  }

  const resolved = resolveAllOperationWindows(
    operations,
    todayDateKey,
    Math.max(
      horizonYears,
      computeMinRequiredHorizonYears(operations, todayDateKey),
    ),
  );

  const checkMonths = new Set<number>();
  for (const op of buyOps) {
    const w = resolved[op.id];
    if (!w) continue;
    checkMonths.add(w.startMonthOffset);
    if (w.endMonthOffset > w.startMonthOffset) {
      checkMonths.add(w.endMonthOffset - 1);
    }
  }

  let peakMonthlyBuyEur = 0;
  let peakMonth: number | null = null;

  for (const m of checkMonths) {
    let sumMonthlyEq = 0;
    for (const op of buyOps) {
      const w = resolved[op.id];
      if (!w) continue;
      const active =
        w.endMonthOffset > w.startMonthOffset
          ? m >= w.startMonthOffset && m < w.endMonthOffset
          : m === w.startMonthOffset;
      if (!active) continue;

      const opAmount = getOperationTotalAmountEur(op);
      sumMonthlyEq += op.frequency === 'annual' ? opAmount / 12 : opAmount;
    }

    if (sumMonthlyEq > peakMonthlyBuyEur) {
      peakMonthlyBuyEur = roundTo2(sumMonthlyEq);
      peakMonth = m;
    }
  }

  const excessEur = roundTo2(
    Math.max(0, peakMonthlyBuyEur - monthlyInvertibleEur),
  );
  return {
    ok: excessEur <= 0.01,
    monthlyInvertibleEur,
    peakMonthlyBuyEur,
    ...(peakMonth !== null
      ? { peakDate: addMonthsToDateKey(todayDateKey, peakMonth) }
      : {}),
    excessEur,
  };
}

// =============================================================================
// 5. LAYOUT DE CARRILES VERTICALES (GANTT SIMULTÁNEO SIN SOLAPES)
// =============================================================================

export function buildTimelineLayoutLanes(
  operations: readonly FutureOperation[],
  resolvedMap: Readonly<Record<string, ResolvedOperationWindow>>,
  effectiveHorizonYears: number,
): TimelineGanttItem[] {
  const totalMonths = Math.max(12, effectiveHorizonYears * 12);

  interface WorkingItem {
    readonly op: FutureOperation;
    readonly resolved: ResolvedOperationWindow;
    readonly visualStart: number;
    readonly visualEnd: number;
    lane: number;
  }

  const minVisualMonths = Math.max(18, Math.round(totalMonths * 0.11));

  const sorted: WorkingItem[] = operations
    .map((op) => {
      const resolved = resolvedMap[op.id];
      if (!resolved) return null;
      const visualStart = Math.min(totalMonths, resolved.startMonthOffset);
      const rawEnd = Math.min(totalMonths, resolved.endMonthOffset);
      const visualEnd =
        op.frequency === 'once'
          ? Math.min(totalMonths, visualStart + minVisualMonths)
          : Math.max(visualStart + minVisualMonths, rawEnd);
      return { op, resolved, visualStart, visualEnd, lane: 0 };
    })
    .filter((x): x is WorkingItem => x !== null)
    .sort((a, b) => {
      if (a.visualStart !== b.visualStart) return a.visualStart - b.visualStart;
      return b.visualEnd - a.visualEnd;
    });

  const laneEndMonths: number[] = [];
  for (const item of sorted) {
    let assignedLane = -1;
    for (let l = 0; l < laneEndMonths.length; l += 1) {
      if (laneEndMonths[l] <= item.visualStart) {
        assignedLane = l;
        laneEndMonths[l] = item.visualEnd;
        break;
      }
    }
    if (assignedLane < 0) {
      assignedLane = laneEndMonths.length;
      laneEndMonths.push(item.visualEnd);
    }
    item.lane = assignedLane;
  }

  return sorted.map((item) => {
    let maxLaneInCluster = item.lane;
    for (const other of sorted) {
      const overlaps =
        other.visualStart < item.visualEnd &&
        other.visualEnd > item.visualStart;
      if (overlaps && other.lane > maxLaneInCluster) {
        maxLaneInCluster = other.lane;
      }
    }

    const topPct = roundTo2((item.resolved.startMonthOffset / totalMonths) * 100);
    const rawHeightPct =
      item.op.frequency === 'once'
        ? 0
        : roundTo2(
            ((Math.min(totalMonths, item.resolved.endMonthOffset) -
              Math.min(totalMonths, item.resolved.startMonthOffset)) /
              totalMonths) *
              100,
          );

    return {
      operation: item.op,
      resolved: item.resolved,
      lane: item.lane,
      totalLanesInCluster: maxLaneInCluster + 1,
      topPct: Math.min(94, Math.max(0, topPct)),
      heightPct: Math.min(
        100 - Math.min(94, topPct),
        Math.max(0, rawHeightPct),
      ),
    };
  });
}

// =============================================================================
// 6. MOTOR CONTINUO MENSUAL (CONSERVATIVO + MULTI-PAÍS INDEXADO A IPC + PROPORCIONAL)
// =============================================================================

interface SimAssetState {
  readonly id: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly taxTreatment: TaxTreatment;
  readonly nominalAnnualRatePct: number;
  readonly monthlyFactor: number;
  readonly isCashAsset: boolean;
  /** true si participa en la simulación (inversiones desmarcadas = false -> 0 dinero fantasma) */
  readonly isActiveInSimulation: boolean;
  readonly isHistoricalClosed?: boolean;
  balanceEur: number;
  /** Precio de adquisición acumulado (coste base nominal) para calcular plusvalías reales */
  costBasisEur: number;
  readonly todayValueEur: number;
}

function isCashCategory(category: AssetCategoryId): boolean {
  return (
    category === 'non_remunerated_account' || category === 'remunerated_account'
  );
}

function resolveNominalAnnualRateForAsset(
  asset: {
    readonly id: string;
    readonly category: AssetCategoryId;
    readonly catalogProductId?: string;
    readonly customAnnualReturnPct?: number;
    readonly ter?: number;
  },
  database: HistoricalReturnsDatabase,
  yearRange: YearRange,
  applyFees: boolean,
  feeOverrides?: Readonly<Record<string, number>>,
): number {
  if (
    asset.id === SALARY_CASH_ID ||
    asset.category === 'non_remunerated_account'
  ) {
    return 0;
  }

  const feePct = applyFees
    ? sanitizeNonNegative(feeOverrides?.[asset.id] ?? asset.ter ?? 0)
    : 0;

  if (
    typeof asset.customAnnualReturnPct === 'number' &&
    Number.isFinite(asset.customAnnualReturnPct)
  ) {
    const netFactor =
      Math.max(0, 1 + asset.customAnnualReturnPct / 100) *
      Math.max(0, 1 - feePct / 100);
    return (netFactor - 1) * 100;
  }

  const availableIds = new Set(Object.keys(database.series));
  const syntheticHolding = {
    id: asset.id,
    category: asset.category,
    catalogProductId: asset.catalogProductId,
  } as PortfolioHolding;
  const seriesId = resolveSeriesIdForHolding(syntheticHolding, availableIds);
  const series = database.series[seriesId];
  if (!series) return 0;

  const cagrRes = calculateCagrFromAnnualReturns(
    series.annualReturns,
    yearRange,
    feePct,
    0,
  );
  return cagrRes.exactCagrPct ?? cagrRes.cagrPct ?? 0;
}

const OP_EXECUTION_ORDER: Readonly<Record<FutureOperation['kind'], number>> = {
  transfer: 0,
  sell: 1,
  buy: 2,
  expense: 3,
};

/**
 * Motor contable mensual continuo de máxima fiabilidad:
 * 1. Exclusión estricta de inversiones desmarcadas (cero inyecciones fantasma al simular sin BTC u otro activo).
 * 2. Flujo de caja continuo: el sueldo entra mientras `m <= salaryEndMonth`; los gastos de vida
 *    (`cashflow.expenses`) se cobran TODOS los meses (antes y después de la jubilación).
 * 3. Impuestos multi-país (12 países o personalizados) con tramos indexados automáticamente a la inflación
 *    de cada año futuro + retención automática sobre intereses de cuentas remuneradas.
 * 4. Retiradas en modo Proporcional o Por Activo, con importe en Neto (gross-up exacto por tramos) o Bruto.
 * 5. Alerta roja únicamente cuando la SUMA DE TODO EL EFECTIVO llega a 0 € y queda un pago/gasto sin cubrir.
 */
export function buildSimulatedTimelineProjection(params: {
  readonly checkpoints: readonly PortfolioCheckpoint[];
  readonly performances: readonly HoldingHistoricalPerformance[];
  readonly enabledHoldingIds: ReadonlySet<string>;
  readonly simulationPlan: SimulationPlan;
  readonly database: HistoricalReturnsDatabase;
  readonly yearRange: YearRange;
  readonly applyFees: boolean;
  readonly feeOverrides?: Readonly<Record<string, number>>;
  readonly applyInflation: boolean;
  readonly inflationRatePct?: number;
  readonly todayDateKey?: string;
  readonly includeSalaryCashBucket?: boolean;
}): SimulatedTimelineProjection {
  const {
    checkpoints,
    performances,
    enabledHoldingIds,
    simulationPlan,
    database,
    yearRange,
    applyFees,
    feeOverrides,
    applyInflation,
  } = params;

  const todayDate = params.todayDateKey ?? getLocalTodayDateKey();
  const todayTimestampMs = dateKeyToUtcNoonMs(todayDate);
  const inflationPct =
    typeof params.inflationRatePct === 'number' &&
    Number.isFinite(params.inflationRatePct) &&
    params.inflationRatePct >= 0
      ? params.inflationRatePct
      : DEFAULT_INFLATION_RATE_PCT;

  const taxDef = resolveTaxDefinition(
    simulationPlan.taxConfig ?? DEFAULT_TAX_CONFIG,
  );
  const interestTaxRate = getInterestAndDividendTaxRate(taxDef);

  const minRequiredHorizonYears = computeMinRequiredHorizonYears(
    simulationPlan.operations,
    todayDate,
  );
  const effectiveHorizonYears = Math.max(
    minRequiredHorizonYears,
    Math.min(MAX_HORIZON_YEARS, Math.round(simulationPlan.horizonYears)),
  );
  const totalMonths = effectiveHorizonYears * 12;

  const resolvedOperations = resolveAllOperationWindows(
    simulationPlan.operations,
    todayDate,
    effectiveHorizonYears,
  );

  // Orden determinista dentro del mismo mes: traspasos -> ventas -> compras -> gastos
  const orderedOperations = [...simulationPlan.operations].sort(
    (a, b) => OP_EXECUTION_ORDER[a.kind] - OP_EXECUTION_ORDER[b.kind],
  );

  const cashflowTotals = computeCashflowTotals(simulationPlan.cashflow);
  const salaryEndMonth: number | null =
    typeof simulationPlan.cashflow.salaryEndYears === 'number' &&
    Number.isFinite(simulationPlan.cashflow.salaryEndYears) &&
    simulationPlan.cashflow.salaryEndYears >= 0
      ? Math.round(simulationPlan.cashflow.salaryEndYears * 12)
      : null;

  // 1. Inicializar mapa de activos simulados
  const assetsMap = new Map<string, SimAssetState>();
  const perfById = new Map(performances.map((p) => [p.holding.id, p]));

  const ensureAsset = (spec: {
    readonly id: string;
    readonly name: string;
    readonly category: AssetCategoryId;
    readonly taxTreatment?: TaxTreatment;
    readonly catalogProductId?: string;
    readonly customAnnualReturnPct?: number;
    readonly ter?: number;
    readonly initialBalanceEur?: number;
    readonly isActiveInSimulation?: boolean;
  }): SimAssetState => {
    const existing = assetsMap.get(spec.id);
    if (existing) return existing;

    const cash = spec.id === SALARY_CASH_ID || isCashCategory(spec.category);
    const nominalRatePct = resolveNominalAnnualRateForAsset(
      spec,
      database,
      yearRange,
      applyFees,
      feeOverrides,
    );
    const annualFactor = Math.max(0, 1 + nominalRatePct / 100);
    const monthlyFactor = Math.pow(annualFactor, 1 / 12);
    const active = spec.isActiveInSimulation ?? true;
    const initBal = active
      ? roundTo2(sanitizeNonNegative(spec.initialBalanceEur ?? 0))
      : 0;

    const created: SimAssetState = {
      id: spec.id,
      name: spec.name,
      category: spec.category,
      taxTreatment:
        spec.taxTreatment ?? CATEGORY_METADATA[spec.category].defaultTaxTreatment,
      nominalAnnualRatePct: nominalRatePct,
      monthlyFactor,
      isCashAsset: cash,
      isActiveInSimulation: active,
      balanceEur: initBal,
      costBasisEur: initBal,
      todayValueEur: initBal,
    };
    assetsMap.set(spec.id, created);
    return created;
  };

  // Posiciones actuales de cartera:
  // - Cuentas de efectivo siempre participan en la liquidez interna.
  // - Inversiones solo participan si están marcadas en `enabledHoldingIds` (0 dinero fantasma).
  for (const perf of performances) {
    const isCash = isCashCategory(perf.holding.category);
    const isActive = isCash || enabledHoldingIds.has(perf.holding.id);
    ensureAsset({
      id: perf.holding.id,
      name: perf.holding.name,
      category: perf.holding.category,
      taxTreatment: perf.holding.taxTreatment,
      catalogProductId: perf.holding.catalogProductId,
      customAnnualReturnPct: perf.holding.expectedAnnualReturnPct,
      ter: perf.holding.ter,
      initialBalanceEur: perf.holding.amountEur,
      isActiveInSimulation: isActive,
    });
  }

  const salaryCashAsset = ensureAsset({
    id: SALARY_CASH_ID,
    name: SALARY_CASH_NAME,
    category: 'non_remunerated_account',
    taxTreatment: 'exento_o_na',
    initialBalanceEur: 0,
    isActiveInSimulation: true,
  });

  for (const route of simulationPlan.cashflow.salaryRouting) {
    ensureAsset({
      id: route.targetAccountId,
      name: route.targetAccountName,
      category: route.targetCategory,
      customAnnualReturnPct: route.customAnnualReturnPct,
      initialBalanceEur: 0,
      isActiveInSimulation: true,
    });
  }

  for (const op of simulationPlan.operations) {
    if (op.sourceAsset) {
      ensureAsset({
        id: op.sourceAsset.assetId,
        name: op.sourceAsset.assetName,
        category: op.sourceAsset.category,
        taxTreatment: op.sourceAsset.taxTreatment,
        catalogProductId: op.sourceAsset.catalogProductId,
        customAnnualReturnPct: op.sourceAsset.customAnnualReturnPct,
        ter: op.sourceAsset.ter,
        initialBalanceEur: 0,
      });
    }
    if (op.cashAccount && op.cashAccount.accountId !== SALARY_CASH_ID) {
      ensureAsset({
        id: op.cashAccount.accountId,
        name: op.cashAccount.accountName,
        category: op.cashAccount.category,
        catalogProductId: op.cashAccount.catalogProductId,
        customAnnualReturnPct: op.cashAccount.customAnnualReturnPct,
        initialBalanceEur: 0,
        isActiveInSimulation: true,
      });
    }
    for (const line of op.lines) {
      ensureAsset({
        id: line.assetId,
        name: line.assetName,
        category: line.category,
        taxTreatment: line.taxTreatment,
        catalogProductId: line.catalogProductId,
        customAnnualReturnPct: line.customAnnualReturnPct,
        ter: line.ter,
        initialBalanceEur: 0,
      });
    }
  }

  // Qué series se pintan en la gráfica
  const visibleAssetIds = new Set<string>(enabledHoldingIds);
  for (const [assetId, asset] of assetsMap.entries()) {
    if (!asset.isActiveInSimulation) continue;
    if (assetId === SALARY_CASH_ID) {
      if (params.includeSalaryCashBucket ?? false) {
        visibleAssetIds.add(SALARY_CASH_ID);
      }
      continue;
    }
    if (!perfById.has(assetId)) {
      visibleAssetIds.add(assetId);
    }
  }

  // Extrae efectivo empezando por la cuenta preferida y recurriendo al resto de liquidez si hace falta
  const withdrawFromCashPool = (
    preferredAccount: SimAssetState,
    requestedEur: number,
  ): { readonly actualWithdrawnEur: number; readonly unmetShortfallEur: number } => {
    let remaining = sanitizeNonNegative(requestedEur);
    if (remaining <= 0) {
      return { actualWithdrawnEur: 0, unmetShortfallEur: 0 };
    }

    const orderedCash: SimAssetState[] = [preferredAccount];
    if (preferredAccount.id !== SALARY_CASH_ID) {
      orderedCash.push(salaryCashAsset);
    }
    for (const asset of assetsMap.values()) {
      if (
        asset.isCashAsset &&
        asset.id !== preferredAccount.id &&
        asset.id !== SALARY_CASH_ID &&
        asset.category === 'non_remunerated_account'
      ) {
        orderedCash.push(asset);
      }
    }
    for (const asset of assetsMap.values()) {
      if (
        asset.isCashAsset &&
        asset.id !== preferredAccount.id &&
        asset.id !== SALARY_CASH_ID &&
        asset.category === 'remunerated_account'
      ) {
        orderedCash.push(asset);
      }
    }

    let withdrawn = 0;
    for (const acc of orderedCash) {
      if (remaining <= 1e-6) break;
      const avail = Math.max(0, acc.balanceEur);
      if (avail <= 0) continue;
      const take = Math.min(remaining, avail);
      const basisRatio = avail > 0 ? Math.min(1, acc.costBasisEur / avail) : 1;
      acc.balanceEur = Math.max(0, avail - take);
      acc.costBasisEur = Math.max(0, acc.costBasisEur - take * basisRatio);
      withdrawn += take;
      remaining -= take;
    }

    return {
      actualWithdrawnEur: withdrawn,
      unmetShortfallEur: remaining > 0.005 ? remaining : 0,
    };
  };

  const getTotalCashEur = (): number => {
    let total = 0;
    for (const asset of assetsMap.values()) {
      if (asset.isCashAsset) {
        total += Math.max(0, asset.balanceEur);
      }
    }
    return total;
  };

  const getActiveInvestmentAssets = (): SimAssetState[] => {
    const list: SimAssetState[] = [];
    for (const asset of assetsMap.values()) {
      if (!asset.isCashAsset && asset.isActiveInSimulation) {
        list.push(asset);
      }
    }
    return list;
  };

  // 2. Puntos de muestreo temporal (suaves sin codos artificiales)
  const sampleStepMonths = effectiveHorizonYears <= 30 ? 1 : 2;
  const sampleMonthSet = new Set<number>([0, totalMonths]);
  for (let m = sampleStepMonths; m <= totalMonths; m += sampleStepMonths) {
    sampleMonthSet.add(m);
  }
  for (let m = 12; m <= totalMonths; m += 12) {
    sampleMonthSet.add(m);
  }
  for (const op of simulationPlan.operations) {
    const w = resolvedOperations[op.id];
    if (!w) continue;
    if (w.startMonthOffset >= 0 && w.startMonthOffset <= totalMonths) {
      sampleMonthSet.add(w.startMonthOffset);
    }
    if (w.endMonthOffset >= 0 && w.endMonthOffset <= totalMonths) {
      sampleMonthSet.add(w.endMonthOffset);
    }
  }
  if (
    salaryEndMonth !== null &&
    salaryEndMonth > 0 &&
    salaryEndMonth <= totalMonths
  ) {
    sampleMonthSet.add(salaryEndMonth);
  }

  const monthlySnapshots = new Map<
    number,
    {
      readonly date: string;
      readonly timestampMs: number;
      readonly balancesByAssetId: ReadonlyMap<string, number>;
      readonly deficitEur: number;
      readonly deficitLabels: readonly string[];
      readonly cumulativeTaxesEur: number;
    }
  >();

  let cumulativeTaxesPaidNominal = 0;

  const captureSnapshot = (
    monthIdx: number,
    monthDeficitEur: number,
    monthDeficitLabels: readonly string[],
  ) => {
    const dateKey =
      monthIdx === 0 ? todayDate : addMonthsToDateKey(todayDate, monthIdx);
    const deflator =
      applyInflation && inflationPct > 0
        ? Math.pow(1 + inflationPct / 100, monthIdx / 12)
        : 1;

    const map = new Map<string, number>();
    for (const [id, asset] of assetsMap.entries()) {
      const clampedNominal = asset.isActiveInSimulation
        ? Math.max(0, asset.balanceEur)
        : 0;
      map.set(id, roundTo2(clampedNominal / deflator));
    }

    monthlySnapshots.set(monthIdx, {
      date: dateKey,
      timestampMs: dateKeyToUtcNoonMs(dateKey),
      balancesByAssetId: map,
      deficitEur: roundTo2(monthDeficitEur / deflator),
      deficitLabels: monthDeficitLabels,
      cumulativeTaxesEur: roundTo2(cumulativeTaxesPaidNominal / deflator),
    });
  };

  captureSnapshot(0, 0, []);

  // 3. Simulación mensual paso a paso (mes 1 .. totalMonths)
  const deficits: DeficitEvent[] = [];
  const saleMetricsByOpId: Record<string, SaleOperationMetrics> = {};
  const recordedSaleOps = new Set<string>();
  // Base imponible anual acumulada en EUR DE HOY (indexa automáticamente los tramos a la inflación)
  const yearlyTaxBaseReal = new Map<number, number>();

  const monthlyInflationFactor = Math.pow(1 + inflationPct / 100, 1 / 12);

  for (let m = 1; m <= totalMonths; m += 1) {
    const currentDate = addMonthsToDateKey(todayDate, m);
    const currentYear = Number(currentDate.slice(0, 4));
    const cumulativeInflation = Math.pow(monthlyInflationFactor, m);
    const displayDeflator =
      applyInflation && inflationPct > 0 ? cumulativeInflation : 1;

    let monthDeficitEur = 0;
    const monthDeficitLabels: string[] = [];

    const recordZeroCashDeficit = (rawShortfall: number, sourceLabel: string) => {
      const shortfall = roundTo2(rawShortfall);
      // Regla estricta: solo alerta en rojo si la suma de TODO el efectivo es 0 €
      if (shortfall <= 0 || getTotalCashEur() > 0.005) return;
      monthDeficitEur += shortfall;
      monthDeficitLabels.push(
        `Efectivo agotado (0 €) · ${sourceLabel} (-${shortfall.toLocaleString('es-ES')} €)`,
      );
      deficits.push({
        date: currentDate,
        monthOffset: m,
        assetId: SALARY_CASH_ID,
        assetName: 'Efectivo total',
        shortfallEur: shortfall,
        operationName: sourceLabel,
      });
    };

    // 3.1 Crecimiento compuesto mensual de activos activos + tributación de intereses remunerados
    for (const asset of assetsMap.values()) {
      if (!asset.isActiveInSimulation || asset.balanceEur <= 0) continue;
      if (asset.monthlyFactor === 1) continue;

      if (asset.category === 'remunerated_account') {
        const grossInterest = asset.balanceEur * (asset.monthlyFactor - 1);
        if (grossInterest > 0) {
          const taxOnInterest = grossInterest * interestTaxRate;
          const netInterest = grossInterest - taxOnInterest;
          asset.balanceEur += netInterest;
          asset.costBasisEur += netInterest;
          cumulativeTaxesPaidNominal += taxOnInterest;
        } else {
          asset.balanceEur = Math.max(0, asset.balanceEur + grossInterest);
        }
      } else {
        asset.balanceEur *= asset.monthlyFactor;
      }
    }

    // 3.2 Cálculo de Sueldo y Gastos de vida del mes
    const isEarningSalary = salaryEndMonth === null || m <= salaryEndMonth;
    const salaryMult = simulationPlan.cashflow.salaryTracksInflation
      ? cumulativeInflation
      : 1;
    const expenseMult = simulationPlan.cashflow.expensesTrackInflation
      ? cumulativeInflation
      : 1;

    const nominalSalary = isEarningSalary
      ? cashflowTotals.monthlySalaryEur * salaryMult
      : 0;
    const nominalLivingExpenses =
      cashflowTotals.monthlyExpensesEur * expenseMult;

    // Si hay superávit laboral (Sueldo > Gastos), entra en efectivo ANTES de las compras mensuales
    if (nominalSalary > nominalLivingExpenses) {
      let remainingSurplus = nominalSalary - nominalLivingExpenses;

      for (const route of simulationPlan.cashflow.salaryRouting) {
        const target = assetsMap.get(route.targetAccountId);
        if (!target || route.percentOfSalary <= 0) continue;
        const routedAmount = Math.min(
          remainingSurplus,
          (nominalSalary * route.percentOfSalary) / 100,
        );
        target.balanceEur += routedAmount;
        target.costBasisEur += routedAmount;
        remainingSurplus -= routedAmount;
      }

      salaryCashAsset.balanceEur += remainingSurplus;
      salaryCashAsset.costBasisEur += remainingSurplus;
    }

    // Recuerda la última cuenta de efectivo que recibió ventas este mes (para pagar ahí los gastos de jubilación)
    let preferredExpenseCashAccount: SimAssetState = salaryCashAsset;

    // 3.3 Ejecutar operaciones activas del mes `m` (traspasos -> ventas -> compras -> gastos extra)
    for (const op of orderedOperations) {
      const w = resolvedOperations[op.id];
      if (!w) continue;

      let shouldRun = false;
      if (op.frequency === 'once') {
        const execMonth = Math.max(1, w.startMonthOffset);
        shouldRun = m === execMonth;
      } else {
        const effStart = Math.max(1, w.startMonthOffset);
        const effEnd = Math.max(effStart, w.endMonthOffset);
        const inRange =
          effEnd > effStart ? m >= effStart && m < effEnd : m === effStart;
        if (inRange) {
          shouldRun =
            op.frequency === 'monthly' || (m - effStart) % 12 === 0;
        }
      }

      if (!shouldRun) continue;

      const opInflationMult = op.adjustForInflation ? cumulativeInflation : 1;
      const opPaysTaxes = doesOperationPayTaxes(op, taxDef);
      const isFlatTaxOverride = op.taxMode === 'custom_flat';

      // Helper para calcular impuesto nominal indexado a la inflación
      const computeTaxNominalAndAccumulate = (
        taxableBaseNominal: number,
      ): number => {
        if (!opPaysTaxes || taxableBaseNominal <= 1e-9) return 0;
        if (isFlatTaxOverride) {
          const pct =
            typeof op.customTaxRatePct === 'number' &&
            Number.isFinite(op.customTaxRatePct)
              ? Math.max(0, Math.min(100, op.customTaxRatePct))
              : DEFAULT_CUSTOM_TAX_RATE_PCT;
          const tax = taxableBaseNominal * (pct / 100);
          cumulativeTaxesPaidNominal += tax;
          return tax;
        }

        const baseReal = taxableBaseNominal / cumulativeInflation;
        const priorBaseReal = yearlyTaxBaseReal.get(currentYear) ?? 0;
        const taxReal = calculateMarginalTaxReal(taxDef, baseReal, priorBaseReal);
        yearlyTaxBaseReal.set(currentYear, priorBaseReal + baseReal);
        const taxNominal = taxReal * cumulativeInflation;
        cumulativeTaxesPaidNominal += taxNominal;
        return taxNominal;
      };

      // Helper para calcular bruto nominal necesario para un neto nominal deseado (indexado a IPC)
      const computeGrossNominalForDesiredNet = (
        desiredNetNominal: number,
        gainFraction: number,
      ): number => {
        if (!opPaysTaxes || desiredNetNominal <= 1e-9) return desiredNetNominal;
        const mFrac =
          taxDef.on === 'all'
            ? 1
            : Math.max(0, Math.min(1, gainFraction));
        if (mFrac <= 1e-9) return desiredNetNominal;

        if (isFlatTaxOverride) {
          const pct =
            typeof op.customTaxRatePct === 'number' &&
            Number.isFinite(op.customTaxRatePct)
              ? Math.max(0, Math.min(99, op.customTaxRatePct))
              : DEFAULT_CUSTOM_TAX_RATE_PCT;
          const rate = (pct / 100) * mFrac;
          return rate < 1 ? desiredNetNominal / (1 - rate) : desiredNetNominal;
        }

        const desiredNetReal = desiredNetNominal / cumulativeInflation;
        const priorBaseReal = yearlyTaxBaseReal.get(currentYear) ?? 0;
        const grossReal = calculateGrossForNetReal(
          taxDef,
          desiredNetReal,
          gainFraction,
          priorBaseReal,
        );
        return grossReal * cumulativeInflation;
      };

      // ----- COMPRA -----
      if (op.kind === 'buy') {
        const fundingAccountId =
          op.frequency === 'once'
            ? (op.cashAccount?.accountId ?? SALARY_CASH_ID)
            : SALARY_CASH_ID;
        const fundingAsset = assetsMap.get(fundingAccountId) ?? salaryCashAsset;

        // Solo líneas cuyos activos destino están activos en la simulación
        const activeLines = op.lines.filter((l) => {
          const dest = assetsMap.get(l.assetId);
          return dest !== undefined && dest.isActiveInSimulation && l.amountEur > 0;
        });

        const totalRequested = activeLines.reduce(
          (sum, l) => sum + sanitizeNonNegative(l.amountEur) * opInflationMult,
          0,
        );

        if (totalRequested > 0) {
          const { actualWithdrawnEur, unmetShortfallEur } = withdrawFromCashPool(
            fundingAsset,
            totalRequested,
          );
          const fillRatio = actualWithdrawnEur / totalRequested;

          if (unmetShortfallEur > 0) {
            recordZeroCashDeficit(unmetShortfallEur, op.name);
          }

          for (const line of activeLines) {
            const amt =
              sanitizeNonNegative(line.amountEur) * opInflationMult * fillRatio;
            if (amt <= 0) continue;
            const dest = assetsMap.get(line.assetId);
            if (dest) {
              dest.balanceEur += amt;
              dest.costBasisEur += amt;
            }
          }
        }
      }

      // ----- VENTA / RETIRADA (Proporcional o Por Activo · Neto o Bruto · Impuestos indexados) -----
      else if (op.kind === 'sell') {
        const destAccountId = op.cashAccount?.accountId ?? SALARY_CASH_ID;
        const destCash = assetsMap.get(destAccountId) ?? salaryCashAsset;
        preferredExpenseCashAccount = destCash;

        const isProportional = op.sellAllocationMode === 'proportional';
        const isNetBasis = op.amountBasis === 'net';

        // Capturar patrimonio activo total antes de la venta (para métricas SWR)
        let portfolioValAtStartNominal = 0;
        for (const asset of assetsMap.values()) {
          if (asset.isActiveInSimulation) {
            portfolioValAtStartNominal += Math.max(0, asset.balanceEur);
          }
        }

        // Construir cesta de activos origen a vender este mes
        interface SaleLeg {
          readonly asset: SimAssetState;
          readonly balanceBefore: number;
          readonly grossSoldNominal: number;
        }

        const executedLegs: SaleLeg[] = [];
        let totalGrossSoldNominal = 0;
        let totalTaxableBaseNominal = 0;

        if (isProportional) {
          const requestedAmount =
            sanitizeNonNegative(
              op.totalAmountEur ??
                op.lines.reduce((s, l) => s + sanitizeNonNegative(l.amountEur), 0),
            ) * opInflationMult;

          // Si se especifican activos en `op.lines`, reparte proporcionalmente entre ellos;
          // si `op.lines` está vacío, reparte entre TODAS las inversiones activas.
          const candidateAssets =
            op.lines.length > 0
              ? op.lines
                  .map((l) => assetsMap.get(l.assetId))
                  .filter(
                    (a): a is SimAssetState =>
                      a !== undefined &&
                      a.isActiveInSimulation &&
                      a.balanceEur > 1e-6,
                  )
              : getActiveInvestmentAssets().filter((a) => a.balanceEur > 1e-6);

          const totalPoolVal = candidateAssets.reduce(
            (sum, a) => sum + a.balanceEur,
            0,
          );

          if (requestedAmount > 0 && totalPoolVal > 1e-6) {
            // Fracción media ponderada de plusvalía de la cesta
            let weightedGainFrac = 0;
            for (const a of candidateAssets) {
              const q = Math.max(0, Math.min(1, 1 - a.costBasisEur / a.balanceEur));
              weightedGainFrac += (a.balanceEur / totalPoolVal) * q;
            }

            const targetGrossNominal = isNetBasis
              ? computeGrossNominalForDesiredNet(requestedAmount, weightedGainFrac)
              : requestedAmount;

            const actualGrossTotal = Math.min(targetGrossNominal, totalPoolVal);
            const sellFractionOfPool = actualGrossTotal / totalPoolVal;

            for (const src of candidateAssets) {
              const balBefore = src.balanceEur;
              const grossOut = balBefore * sellFractionOfPool;
              if (grossOut <= 1e-9) continue;

              const basisConsumed = src.costBasisEur * sellFractionOfPool;
              const realizedGain = Math.max(0, grossOut - basisConsumed);

              src.balanceEur = Math.max(0, balBefore - grossOut);
              src.costBasisEur = Math.max(0, src.costBasisEur - basisConsumed);

              totalGrossSoldNominal += grossOut;
              totalTaxableBaseNominal +=
                taxDef.on === 'all' ? grossOut : realizedGain;
              executedLegs.push({
                asset: src,
                balanceBefore: balBefore,
                grossSoldNominal: grossOut,
              });
            }
          }
        } else {
          // Modo por activo (`custom`): cada línea indica su importe en €
          const activeLines = op.lines
            .map((line) => ({
              line,
              src: assetsMap.get(line.assetId),
            }))
            .filter(
              (
                item,
              ): item is {
                line: (typeof op.lines)[number];
                src: SimAssetState;
              } =>
                item.src !== undefined &&
                item.src.isActiveInSimulation &&
                item.src.balanceEur > 1e-6 &&
                item.line.amountEur > 0,
            );

          const totalRequested = activeLines.reduce(
            (sum, x) => sum + sanitizeNonNegative(x.line.amountEur) * opInflationMult,
            0,
          );

          // Si el usuario pidió modo Neto en líneas personalizadas, escalamos proporcionalmente por el factor bruto/neto
          let grossMultiplier = 1;
          if (isNetBasis && totalRequested > 0) {
            let weightedGainFrac = 0;
            for (const { line, src } of activeLines) {
              const wLine =
                (sanitizeNonNegative(line.amountEur) * opInflationMult) /
                totalRequested;
              const q = Math.max(
                0,
                Math.min(1, 1 - src.costBasisEur / src.balanceEur),
              );
              weightedGainFrac += wLine * q;
            }
            const neededGross = computeGrossNominalForDesiredNet(
              totalRequested,
              weightedGainFrac,
            );
            grossMultiplier = neededGross / totalRequested;
          }

          for (const { line, src } of activeLines) {
            const balBefore = src.balanceEur;
            const reqGross =
              sanitizeNonNegative(line.amountEur) *
              opInflationMult *
              grossMultiplier;
            const grossOut = Math.min(reqGross, balBefore);
            if (grossOut <= 1e-9) continue;

            const outFraction = grossOut / balBefore;
            const basisConsumed = src.costBasisEur * outFraction;
            const realizedGain = Math.max(0, grossOut - basisConsumed);

            src.balanceEur = Math.max(0, balBefore - grossOut);
            src.costBasisEur = Math.max(0, src.costBasisEur - basisConsumed);

            totalGrossSoldNominal += grossOut;
            totalTaxableBaseNominal +=
              taxDef.on === 'all' ? grossOut : realizedGain;
            executedLegs.push({
              asset: src,
              balanceBefore: balBefore,
              grossSoldNominal: grossOut,
            });
          }
        }

        const taxPaidNominal = computeTaxNominalAndAccumulate(
          totalTaxableBaseNominal,
        );
        const netIntoCashNominal = Math.max(
          0,
          totalGrossSoldNominal - taxPaidNominal,
        );

        destCash.balanceEur += netIntoCashNominal;
        destCash.costBasisEur += netIntoCashNominal;

        // Registrar métricas de retirada en la primera ejecución de esta operación
        if (!recordedSaleOps.has(op.id)) {
          recordedSaleOps.add(op.id);

          const annualGrossNominal =
            op.frequency === 'monthly'
              ? totalGrossSoldNominal * 12
              : totalGrossSoldNominal;
          const monthlyGrossNominal =
            op.frequency === 'monthly'
              ? totalGrossSoldNominal
              : totalGrossSoldNominal / 12;

          const annualNetNominal =
            op.frequency === 'monthly'
              ? netIntoCashNominal * 12
              : netIntoCashNominal;
          const monthlyNetNominal =
            op.frequency === 'monthly'
              ? netIntoCashNominal
              : netIntoCashNominal / 12;

          // Tasa anual bruta sobre el patrimonio (invariante a inflación: nominal/nominal == real/real)
          const annualPortfolioPct =
            portfolioValAtStartNominal > 0
              ? (annualGrossNominal / portfolioValAtStartNominal) * 100
              : annualGrossNominal > 0
                ? 100
                : 0;

          const assetBreakdown: SaleAssetBreakdownMetric[] = executedLegs.map(
            (leg) => {
              const perPeriodDisplay = leg.grossSoldNominal / displayDeflator;
              const annualLegNominal =
                op.frequency === 'monthly'
                  ? leg.grossSoldNominal * 12
                  : leg.grossSoldNominal;
              const monthlyLegNominal =
                op.frequency === 'monthly'
                  ? leg.grossSoldNominal
                  : leg.grossSoldNominal / 12;

              return {
                assetId: leg.asset.id,
                assetName: leg.asset.name,
                amountPerPeriodEur: roundTo2(perPeriodDisplay),
                monthlyEquivalentEur: roundTo2(
                  monthlyLegNominal / displayDeflator,
                ),
                annualEquivalentEur: roundTo2(
                  annualLegNominal / displayDeflator,
                ),
                assetBalanceAtStartEur: roundTo2(
                  leg.balanceBefore / displayDeflator,
                ),
                annualAssetPct:
                  leg.balanceBefore > 0
                    ? roundTo2((annualLegNominal / leg.balanceBefore) * 100)
                    : null,
                singleShotAssetPct:
                  op.frequency === 'once' && leg.balanceBefore > 0
                    ? roundTo2((leg.grossSoldNominal / leg.balanceBefore) * 100)
                    : null,
              };
            },
          );

          saleMetricsByOpId[op.id] = {
            operationId: op.id,
            startDate: currentDate,
            portfolioValueAtStartEur: roundTo2(
              portfolioValAtStartNominal / displayDeflator,
            ),
            monthlyAmountEur: roundTo2(monthlyGrossNominal / displayDeflator),
            annualAmountEur: roundTo2(annualGrossNominal / displayDeflator),
            monthlyNetAmountEur: roundTo2(monthlyNetNominal / displayDeflator),
            annualNetAmountEur: roundTo2(annualNetNominal / displayDeflator),
            annualPortfolioPct: roundTo2(annualPortfolioPct),
            rateStyle: interpolateWithdrawalColor(annualPortfolioPct),
            assetBreakdown,
          };
        }
      }

      // ----- TRANSFERENCIA / TRASPASO -----
      else if (op.kind === 'transfer' && op.sourceAsset) {
        const src = assetsMap.get(op.sourceAsset.assetId);
        const activeDestLines = op.lines.filter((l) => {
          const dest = assetsMap.get(l.assetId);
          return dest !== undefined && dest.isActiveInSimulation && l.amountEur > 0;
        });

        const totalRequested = activeDestLines.reduce(
          (sum, l) => sum + sanitizeNonNegative(l.amountEur) * opInflationMult,
          0,
        );

        if (src && src.isActiveInSimulation && totalRequested > 0) {
          const available = Math.max(0, src.balanceEur);
          const actualMoved = Math.min(totalRequested, available);

          if (actualMoved > 1e-9) {
            const outFraction = actualMoved / available;
            const basisMoved = src.costBasisEur * outFraction;
            const realizedGain = Math.max(0, actualMoved - basisMoved);

            src.balanceEur = Math.max(0, available - actualMoved);
            src.costBasisEur = Math.max(0, src.costBasisEur - basisMoved);

            const taxableBase =
              taxDef.on === 'all' ? actualMoved : realizedGain;
            const taxPaid = computeTaxNominalAndAccumulate(taxableBase);
            const netToDistribute = Math.max(0, actualMoved - taxPaid);

            for (const line of activeDestLines) {
              const lineRequested =
                sanitizeNonNegative(line.amountEur) * opInflationMult;
              const weight = lineRequested / totalRequested;
              const dest = assetsMap.get(line.assetId);
              if (!dest) continue;

              const destIn = netToDistribute * weight;
              dest.balanceEur += destIn;
              // Si es traspaso exento (0 €), difiere el coste base original; si tributó, actualiza coste base
              dest.costBasisEur += opPaysTaxes ? destIn : basisMoved * weight;
            }
          }
        }
      }

      // ----- GASTO EXTRA (puntual o periódico, ej. coche o hipoteca) -----
      else if (op.kind === 'expense') {
        const fundingId = op.cashAccount?.accountId ?? SALARY_CASH_ID;
        const fundingAsset = assetsMap.get(fundingId) ?? salaryCashAsset;
        const expenseAmt =
          sanitizeNonNegative(op.expenseAmountEur ?? 0) * opInflationMult;

        const { unmetShortfallEur } = withdrawFromCashPool(
          fundingAsset,
          expenseAmt,
        );
        if (unmetShortfallEur > 0) {
          recordZeroCashDeficit(unmetShortfallEur, op.name);
        }
      }
    }

    // 3.4 Gastos de vida mensuales cuando Sueldo < Gastos (jubilación o déficit mensual):
    //     se pagan DESPUÉS de recibir las ventas/retiradas del mes.
    if (nominalLivingExpenses > nominalSalary) {
      const livingShortfall = nominalLivingExpenses - nominalSalary;
      const { unmetShortfallEur } = withdrawFromCashPool(
        preferredExpenseCashAccount,
        livingShortfall,
      );
      if (unmetShortfallEur > 0) {
        recordZeroCashDeficit(unmetShortfallEur, 'Gastos mensuales');
      }
    }

    if (sampleMonthSet.has(m) || monthDeficitEur > 0) {
      sampleMonthSet.add(m);
      captureSnapshot(m, monthDeficitEur, monthDeficitLabels);
    }
  }

  // 4. Línea temporal unificada
  const pastCheckpoints = sortCheckpointsChronologically(checkpoints).filter(
    (cp) => cp.date < todayDate,
  );
  const todayCheckpoint = checkpoints.find((cp) => cp.date === todayDate);

  const sortedSampleMonths = [...sampleMonthSet].sort((a, b) => a - b);

  const timeline: SimulatedTimelinePointMeta[] = [
    ...pastCheckpoints.map((cp) => ({
      date: cp.date,
      timestampMs: dateKeyToUtcNoonMs(cp.date),
      isToday: false,
      isFuture: false,
      isCheckpoint: true,
      checkpointId: cp.id,
      ...(cp.note ? { note: cp.note } : {}),
    })),
    {
      date: todayDate,
      timestampMs: todayTimestampMs,
      isToday: true,
      isFuture: false,
      isCheckpoint: true,
      ...(todayCheckpoint?.id ? { checkpointId: todayCheckpoint.id } : {}),
      ...(todayCheckpoint?.note ? { note: todayCheckpoint.note } : {}),
    },
    ...sortedSampleMonths
      .filter((m) => m > 0)
      .map((m) => {
        const snap = monthlySnapshots.get(m)!;
        return {
          date: snap.date,
          timestampMs: snap.timestampMs,
          isToday: false,
          isFuture: true,
          isCheckpoint: false,
          cumulativeTaxesEur: snap.cumulativeTaxesEur,
          ...(snap.deficitEur > 0
            ? {
                hasDeficit: true,
                deficitEur: snap.deficitEur,
                deficitLabels: snap.deficitLabels,
              }
            : {}),
        };
      }),
  ];

  // 5. Curvas por activo visible ordenadas de menor a mayor rentabilidad
  const visibleAssets = [...assetsMap.values()]
    .filter((a) => visibleAssetIds.has(a.id) && a.isActiveInSimulation)
    .sort((a, b) => {
      if (a.nominalAnnualRatePct !== b.nominalAnnualRatePct) {
        return a.nominalAnnualRatePct - b.nominalAnnualRatePct;
      }
      return b.todayValueEur - a.todayValueEur;
    });

  const assetSeries: TimelineAssetSeries[] = visibleAssets.map((asset) => {
    const points: Array<readonly [number, number]> = [];

    for (const cp of pastCheckpoints) {
      const snap =
        cp.holdings.find((h) => h.holdingId === asset.id) ??
        cp.holdings.find(
          (h) => h.category === asset.category && h.name === asset.name,
        );
      points.push([
        dateKeyToUtcNoonMs(cp.date),
        snap ? roundTo2(sanitizeNonNegative(snap.amountEur)) : 0,
      ] as const);
    }

    for (const m of sortedSampleMonths) {
      const snap = monthlySnapshots.get(m);
      const val = snap?.balancesByAssetId.get(asset.id) ?? 0;
      const ts = snap?.timestampMs ?? todayTimestampMs;
      points.push([ts, val] as const);
    }

    const effectiveDisplayRate = applyInflation
      ? roundTo2(
          ((1 + asset.nominalAnnualRatePct / 100) / (1 + inflationPct / 100) -
            1) *
            100,
        )
      : roundTo2(asset.nominalAnnualRatePct);

    return {
      holdingId: asset.id,
      name: asset.name,
      category: asset.category,
      annualRatePct: effectiveDisplayRate,
      points,
      todayValueEur: asset.todayValueEur,
      finalValueEur: points[points.length - 1]?.[1] ?? 0,
    };
  });

  const totalPoints: Array<readonly [number, number]> = timeline.map(
    (pt, idx) => {
      const sum = roundTo2(
        assetSeries.reduce((acc, s) => acc + (s.points[idx]?.[1] ?? 0), 0),
      );
      return [pt.timestampMs, sum] as const;
    },
  );

  const todayIdx = pastCheckpoints.length;
  const todayTotalEur = totalPoints[todayIdx]?.[1] ?? 0;
  const finalTotalEur = totalPoints[totalPoints.length - 1]?.[1] ?? 0;

  const effectiveFutureCagrPct =
    todayTotalEur > 0 && effectiveHorizonYears > 0
      ? finalTotalEur <= 0
        ? -100
        : roundTo2(
            (Math.pow(
              finalTotalEur / todayTotalEur,
              1 / effectiveHorizonYears,
            ) -
              1) *
              100,
          )
      : null;

  const finalSnapshot = monthlySnapshots.get(totalMonths);

  return {
    timeline,
    todayDate,
    todayTimestampMs,
    assetSeries,
    totalPoints,
    todayTotalEur,
    finalTotalEur,
    pastCheckpointsCount: pastCheckpoints.length,
    effectiveFutureCagrPct,
    effectiveHorizonYears,
    minRequiredHorizonYears,
    resolvedOperations,
    saleMetricsByOpId,
    deficits,
    hasAnyDeficit: deficits.length > 0,
    totalTaxesPaidEur: finalSnapshot?.cumulativeTaxesEur ?? 0,
    monthlyInvertibleTodayEur: cashflowTotals.monthlyInvertibleEur,
    annualInvertibleTodayEur: cashflowTotals.annualInvertibleEur,
  };
}