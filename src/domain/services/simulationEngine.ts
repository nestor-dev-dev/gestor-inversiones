import { resolveSeriesIdForHolding } from '../../data/historical/catalogSeriesMap';
import type {
  AssetCategoryId,
  PortfolioHolding,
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
  MAX_HORIZON_YEARS,
  MIN_HORIZON_YEARS,
  SALARY_CASH_ID,
  SALARY_CASH_NAME,
  type CashflowConfig,
  type DeficitEvent,
  type FutureOperation,
  type OperationDateSpec,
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
import {
  dateKeyToUtcNoonMs,
  getLocalTodayDateKey,
  isValidDateKey,
  sortCheckpointsChronologically,
} from './checkpointService';
import { calculateCagrFromAnnualReturns } from './historicalCalculator';
import { addYearsToDateKey } from './timelineProjection';

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

// =============================================================================
// 1. UTILIDADES DE FECHAS Y CASHFLOW (SUELDO / GASTOS / INVERTIBLE)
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
  // Regla: los gastos no pueden superar el sueldo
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

/**
 * Interpolación continua del convenio inversor de retirada anual (SWR):
 * - <= 3,0%: Verde (muy recomendable / sostenible)
 * - 3,0% – 4,0%: Degradado continuo de verde (3%) a amarillo-ámbar (4%)
 * - 4,0% – 5,0%: Degradado continuo de amarillo-ámbar (4%) a rojo (5%)
 * - > 5,0%: Rojo intenso (riesgo elevado de descapitalización)
 */
export function interpolateWithdrawalColor(
  annualPortfolioPct: number,
): WithdrawalRateStyle {
  const pct = Math.max(0, Number.isFinite(annualPortfolioPct) ? annualPortfolioPct : 0);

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

/**
 * Calcula la fecha por defecto para una nueva operación según las reglas de encadenado:
 * - Si no hay operaciones: hoy.
 * - Si la última operación es periódica con fin = 'next_operation': inicio_última + 10 años.
 * - En otro caso: fecha de fin de la última operación.
 */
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

/**
 * Resuelve en dos pasadas las ventanas exactas (startDate, endDate, meses) de todas las operaciones:
 * - Pasada 1: resuelve inicios (incluyendo 'last_operation' y regla +10 años si la anterior acaba en 'next_operation').
 * - Pasada 2: cierra cualquier 'next_operation' en la fecha de inicio de la operación inmediatamente posterior
 *   (o en el límite del horizonte si es la última).
 */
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
        // Si la anterior tiene fin = 'next_operation', arranca +10 años desde el inicio de la anterior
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

  // Pasada 2: cada operación con fin = 'next_operation' se cierra automáticamente al inicio de la siguiente
  for (let i = 0; i < drafts.length; i += 1) {
    const curr = drafts[i];
    if (!curr.endIsNextOp) continue;

    // Busca la siguiente operación cuyo inicio sea >= inicio actual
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

/**
 * Calcula el horizonte mínimo obligatorio (en años) para que quepa hasta la última operación
 * con fecha explícita (y nunca menos de MIN_HORIZON_YEARS).
 */
export function computeMinRequiredHorizonYears(
  operations: readonly FutureOperation[],
  todayDateKey: string = getLocalTodayDateKey(),
): number {
  if (operations.length === 0) return MIN_HORIZON_YEARS;

  // Resolvemos con MAX_HORIZON_YEARS para no truncar fechas explícitas largas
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

    // Si tiene fecha de fin explícita (o cerrada por otra operación), su fin marca el mínimo
    const hasOpenEnd =
      op.frequency !== 'once' &&
      op.end?.mode === 'next_operation' &&
      w.endMonthOffset >= MAX_HORIZON_YEARS * 12;

    if (!hasOpenEnd) {
      const endYears = Math.ceil(w.endMonthOffset / 12);
      maxYears = Math.max(maxYears, endYears);
    } else {
      // Operación abierta hasta el final: mínimo al menos 1 año tras su inicio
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
  return roundTo2(
    op.lines.reduce((sum, l) => sum + sanitizeNonNegative(l.amountEur), 0),
  );
}

/**
 * Comprueba que en ningún mes del horizonte las compras periódicas simultáneas
 * superen la capacidad invertible (salario - gastos).
 */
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
    Math.max(horizonYears, computeMinRequiredHorizonYears(operations, todayDateKey)),
  );

  // Recoge todos los meses frontera donde arranca o acaba alguna compra periódica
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
      // Intervalo semiabierto [start, end) si tiene duración, o puntual si start===end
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

  const excessEur = roundTo2(Math.max(0, peakMonthlyBuyEur - monthlyInvertibleEur));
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
// 5. LAYOUT DE CARRILES VERTICALES (GANTT SIMULTÁNEO)
// =============================================================================

/**
 * Organiza las operaciones en una línea temporal vertical donde:
 * - Operaciones únicas ocupan el espacio mínimo.
 * - Operaciones periódicas escalan su altura proporcionalmente a los años que duran.
 * - Operaciones que se solapan en el tiempo se reparten en carriles paralelos sin pisarse.
 */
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

  // Margen visual mínimo (en meses equivalentes) para colisiones de operaciones únicas
  const minVisualMonths = Math.max(6, Math.round(totalMonths * 0.045));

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

  // Algoritmo voraz de asignación de carriles (interval partitioning)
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

  // Para cada operación, calcula cuántos carriles hay activos en su bloque de solape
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
      topPct: Math.min(96, Math.max(0, topPct)),
      heightPct: Math.min(100 - Math.min(96, topPct), Math.max(0, rawHeightPct)),
    };
  });
}

// =============================================================================
// 6. MOTOR CONTINUO MENSUAL (CHECKPOINTS -> HOY -> SIMULACIÓN FUTURA COMPLETA)
// =============================================================================

interface SimAssetState {
  readonly id: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly nominalAnnualRatePct: number;
  readonly monthlyFactor: number;
  readonly isVirtualCash: boolean;
  readonly isHistoricalClosed?: boolean;
  balanceEur: number;
  readonly todayValueEur: number;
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
  if (asset.id === SALARY_CASH_ID || asset.category === 'non_remunerated_account') {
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
    0, // Inflación se aplica de forma unificada en el motor mensual
  );
  return cagrRes.exactCagrPct ?? cagrRes.cagrPct ?? 0;
}

/**
 * Motor unificado de proyección temporal continua:
 *  - Pasado real: checkpoints históricos anteriores a hoy.
 *  - Presente: cartera actual (Hoy).
 *  - Futuro (paso mensual exacto):
 *      1. Rendimiento compuesto mensual de cada activo (sobre saldo positivo).
 *      2. Ingreso mensual neto (`Sueldo - Gastos`, con o sin inflación) -> desvío opcional a cuentas + bolsa `Efectivo (Sueldo · 0%)`.
 *      3. Ejecución de operaciones (únicas, mensuales y anuales: compras, ventas, transferencias y gastos).
 *      4. Control de déficits (números negativos se registran en rojo y se acotan a 0 en el gráfico).
 *      5. Métricas de venta (% sobre patrimonio + degradado RGB + % de cada activo).
 *      6. Deflación real opcional (`applyInflation`) en euros de poder adquisitivo de hoy.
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

  const cashflowTotals = computeCashflowTotals(simulationPlan.cashflow);
  const hasOperations = simulationPlan.operations.length > 0;
  const hasCashflowActivity =
    cashflowTotals.monthlyInvertibleEur > 0 ||
    simulationPlan.cashflow.salaryRouting.length > 0 ||
    hasOperations;

  // 1. Inicializar mapa de activos simulados
  const assetsMap = new Map<string, SimAssetState>();
  const perfById = new Map(performances.map((p) => [p.holding.id, p]));

  const ensureAsset = (spec: {
    readonly id: string;
    readonly name: string;
    readonly category: AssetCategoryId;
    readonly catalogProductId?: string;
    readonly customAnnualReturnPct?: number;
    readonly ter?: number;
    readonly initialBalanceEur?: number;
    readonly isVirtualCash?: boolean;
  }): SimAssetState => {
    const existing = assetsMap.get(spec.id);
    if (existing) return existing;

    const nominalRatePct = resolveNominalAnnualRateForAsset(
      spec,
      database,
      yearRange,
      applyFees,
      feeOverrides,
    );
    const annualFactor = Math.max(0, 1 + nominalRatePct / 100);
    const monthlyFactor = Math.pow(annualFactor, 1 / 12);
    const initBal = roundTo2(sanitizeNonNegative(spec.initialBalanceEur ?? 0));

    const created: SimAssetState = {
      id: spec.id,
      name: spec.name,
      category: spec.category,
      nominalAnnualRatePct: nominalRatePct,
      monthlyFactor,
      isVirtualCash: Boolean(spec.isVirtualCash),
      balanceEur: initBal,
      todayValueEur: initBal,
    };
    assetsMap.set(spec.id, created);
    return created;
  };

  // Añadir todas las posiciones actuales de la cartera (las desactivadas se filtran al final)
  for (const perf of performances) {
    ensureAsset({
      id: perf.holding.id,
      name: perf.holding.name,
      category: perf.holding.category,
      catalogProductId: perf.holding.catalogProductId,
      customAnnualReturnPct: perf.holding.expectedAnnualReturnPct,
      ter: perf.holding.ter,
      initialBalanceEur: perf.holding.amountEur,
    });
  }

  // Bolsa de Efectivo del sueldo (0%)
  const salaryCashAsset = ensureAsset({
    id: SALARY_CASH_ID,
    name: SALARY_CASH_NAME,
    category: 'non_remunerated_account',
    initialBalanceEur: 0,
    isVirtualCash: true,
  });

  // Asegurar que existan cuentas destino del desvío de sueldo y activos nuevos de las operaciones
  for (const route of simulationPlan.cashflow.salaryRouting) {
    ensureAsset({
      id: route.targetAccountId,
      name: route.targetAccountName,
      category: route.targetCategory,
      customAnnualReturnPct: route.customAnnualReturnPct,
      initialBalanceEur: 0,
    });
  }

  for (const op of simulationPlan.operations) {
    if (op.sourceAsset) {
      ensureAsset({
        id: op.sourceAsset.assetId,
        name: op.sourceAsset.assetName,
        category: op.sourceAsset.category,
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
      });
    }
    for (const line of op.lines) {
      ensureAsset({
        id: line.assetId,
        name: line.assetName,
        category: line.category,
        catalogProductId: line.catalogProductId,
        customAnnualReturnPct: line.customAnnualReturnPct,
        ter: line.ter,
        initialBalanceEur: 0,
      });
    }
  }

  // Determinar qué activos son visibles en el gráfico
  const visibleAssetIds = new Set<string>(enabledHoldingIds);
  // Activos nuevos introducidos mediante operaciones (que no existían hoy en cartera) se muestran automáticamente
  for (const assetId of assetsMap.keys()) {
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

  // 2. Preparar puntos de muestreo temporal para mantener el gráfico ligero y exacto
  const sampleMonthSet = new Set<number>([0, totalMonths]);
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

  // Almacenamiento por mes muestreado (en EUR ya deflactados si applyInflation = true)
  const monthlySnapshots = new Map<
    number,
    {
      readonly date: string;
      readonly timestampMs: number;
      readonly balancesByAssetId: ReadonlyMap<string, number>;
      readonly deficitEur: number;
      readonly deficitLabels: readonly string[];
    }
  >();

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
      // En el gráfico, saldos negativos se muestran a 0 (y se señalizan en rojo mediante déficit)
      const clampedNominal = Math.max(0, asset.balanceEur);
      map.set(id, roundTo2(clampedNominal / deflator));
    }

    monthlySnapshots.set(monthIdx, {
      date: dateKey,
      timestampMs: dateKeyToUtcNoonMs(dateKey),
      balancesByAssetId: map,
      deficitEur: roundTo2(monthDeficitEur / deflator),
      deficitLabels: monthDeficitLabels,
    });
  };

  // Mes 0 = Hoy
  captureSnapshot(0, 0, []);

  // 3. Simulación mensual paso a paso (mes 1 .. totalMonths)
  const deficits: DeficitEvent[] = [];
  const saleMetricsByOpId: Record<string, SaleOperationMetrics> = {};
  const recordedSaleOps = new Set<string>();

  const monthlyInflationFactor = Math.pow(1 + inflationPct / 100, 1 / 12);

  for (let m = 1; m <= totalMonths; m += 1) {
    const currentDate = addMonthsToDateKey(todayDate, m);
    const cumulativeInflation = Math.pow(monthlyInflationFactor, m);
    let monthDeficitEur = 0;
    const monthDeficitLabels: string[] = [];

    // 3.1 Crecimiento compuesto mensual (solo sobre saldos positivos)
    for (const asset of assetsMap.values()) {
      if (asset.balanceEur > 0 && asset.monthlyFactor !== 1) {
        asset.balanceEur *= asset.monthlyFactor;
      }
    }

    // 3.2 Ingreso mensual neto del sueldo -> desvío opcional + Efectivo (Sueldo · 0%)
    if (hasCashflowActivity) {
      const salaryMult = simulationPlan.cashflow.salaryTracksInflation
        ? cumulativeInflation
        : 1;
      const expenseMult = simulationPlan.cashflow.expensesTrackInflation
        ? cumulativeInflation
        : 1;

      const nominalSalary = cashflowTotals.monthlySalaryEur * salaryMult;
      const nominalExpenses = Math.min(
        nominalSalary,
        cashflowTotals.monthlyExpensesEur * expenseMult,
      );
      const nominalInvertible = Math.max(0, nominalSalary - nominalExpenses);

      let remainingForCashPool = nominalInvertible;

      for (const route of simulationPlan.cashflow.salaryRouting) {
        const target = assetsMap.get(route.targetAccountId);
        if (!target || route.percentOfSalary <= 0) continue;
        const routedAmount = Math.min(
          remainingForCashPool,
          (nominalSalary * route.percentOfSalary) / 100,
        );
        target.balanceEur += routedAmount;
        remainingForCashPool -= routedAmount;
      }

      salaryCashAsset.balanceEur += remainingForCashPool;
    }

    // 3.3 Ejecutar operaciones activas en el mes `m`
    for (const op of simulationPlan.operations) {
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

      // Capturar métricas de retirada al iniciarse una operación de VENTA
      if (op.kind === 'sell' && !recordedSaleOps.has(op.id)) {
        recordedSaleOps.add(op.id);

        let portfolioValAtStart = 0;
        for (const [id, asset] of assetsMap.entries()) {
          if (visibleAssetIds.has(id) || id === SALARY_CASH_ID) {
            portfolioValAtStart += Math.max(0, asset.balanceEur);
          }
        }

        const totalOpNominal = op.lines.reduce(
          (sum, l) => sum + sanitizeNonNegative(l.amountEur) * opInflationMult,
          0,
        );
        const monthlyEq =
          op.frequency === 'monthly'
            ? totalOpNominal
            : op.frequency === 'annual'
              ? totalOpNominal / 12
              : totalOpNominal / 12;
        const annualEq =
          op.frequency === 'monthly'
            ? totalOpNominal * 12
            : totalOpNominal;

        const annualPortfolioPct =
          portfolioValAtStart > 0
            ? (annualEq / portfolioValAtStart) * 100
            : annualEq > 0
              ? 100
              : 0;

        const assetBreakdown: SaleAssetBreakdownMetric[] = op.lines.map(
          (line) => {
            const targetAsset = assetsMap.get(line.assetId);
            const bal = Math.max(0, targetAsset?.balanceEur ?? 0);
            const perPeriod =
              sanitizeNonNegative(line.amountEur) * opInflationMult;
            const lineAnnual =
              op.frequency === 'monthly' ? perPeriod * 12 : perPeriod;
            const lineMonthly =
              op.frequency === 'monthly' ? perPeriod : perPeriod / 12;

            return {
              assetId: line.assetId,
              assetName: line.assetName,
              amountPerPeriodEur: roundTo2(perPeriod),
              monthlyEquivalentEur: roundTo2(lineMonthly),
              annualEquivalentEur: roundTo2(lineAnnual),
              assetBalanceAtStartEur: roundTo2(bal),
              annualAssetPct:
                bal > 0 ? roundTo2((lineAnnual / bal) * 100) : null,
              singleShotAssetPct:
                op.frequency === 'once' && bal > 0
                  ? roundTo2((perPeriod / bal) * 100)
                  : null,
            };
          },
        );

        saleMetricsByOpId[op.id] = {
          operationId: op.id,
          startDate: currentDate,
          portfolioValueAtStartEur: roundTo2(portfolioValAtStart),
          monthlyAmountEur: roundTo2(monthlyEq),
          annualAmountEur: roundTo2(annualEq),
          annualPortfolioPct: roundTo2(annualPortfolioPct),
          rateStyle: interpolateWithdrawalColor(annualPortfolioPct),
          assetBreakdown,
        };
      }

      // Ejecutar flujo contable según tipo de operación
      const registerIfNegative = (asset: SimAssetState) => {
        if (asset.balanceEur < -0.005) {
          const shortfall = roundTo2(Math.abs(asset.balanceEur));
          monthDeficitEur += shortfall;
          monthDeficitLabels.push(
            `${asset.name} (-${shortfall.toLocaleString('es-ES')} €)`,
          );
          deficits.push({
            date: currentDate,
            monthOffset: m,
            assetId: asset.id,
            assetName: asset.name,
            shortfallEur: shortfall,
            operationName: op.name,
          });
        }
      };

      if (op.kind === 'buy') {
        const fundingAccountId =
          op.frequency === 'once'
            ? (op.cashAccount?.accountId ?? SALARY_CASH_ID)
            : SALARY_CASH_ID;
        const fundingAsset = assetsMap.get(fundingAccountId) ?? salaryCashAsset;

        let totalBuy = 0;
        for (const line of op.lines) {
          const amt = sanitizeNonNegative(line.amountEur) * opInflationMult;
          if (amt <= 0) continue;
          const dest = assetsMap.get(line.assetId);
          if (dest) {
            dest.balanceEur += amt;
          }
          totalBuy += amt;
        }
        fundingAsset.balanceEur -= totalBuy;
        registerIfNegative(fundingAsset);
      } else if (op.kind === 'sell') {
        const destAccountId = op.cashAccount?.accountId ?? SALARY_CASH_ID;
        const destCash = assetsMap.get(destAccountId) ?? salaryCashAsset;

        let totalSold = 0;
        for (const line of op.lines) {
          const amt = sanitizeNonNegative(line.amountEur) * opInflationMult;
          if (amt <= 0) continue;
          const src = assetsMap.get(line.assetId);
          if (src) {
            src.balanceEur -= amt;
            registerIfNegative(src);
          }
          totalSold += amt;
        }
        destCash.balanceEur += totalSold;
      } else if (op.kind === 'transfer' && op.sourceAsset) {
        const src = assetsMap.get(op.sourceAsset.assetId);
        let totalMoved = 0;
        for (const line of op.lines) {
          const amt = sanitizeNonNegative(line.amountEur) * opInflationMult;
          if (amt <= 0) continue;
          const dest = assetsMap.get(line.assetId);
          if (dest) {
            dest.balanceEur += amt;
          }
          totalMoved += amt;
        }
        if (src) {
          src.balanceEur -= totalMoved;
          registerIfNegative(src);
        }
      } else if (op.kind === 'expense') {
        const fundingId = op.cashAccount?.accountId ?? SALARY_CASH_ID;
        const fundingAsset = assetsMap.get(fundingId) ?? salaryCashAsset;
        const expenseAmt =
          sanitizeNonNegative(op.expenseAmountEur ?? 0) * opInflationMult;
        fundingAsset.balanceEur -= expenseAmt;
        registerIfNegative(fundingAsset);
      }
    }

    if (sampleMonthSet.has(m) || monthDeficitEur > 0) {
      sampleMonthSet.add(m);
      captureSnapshot(m, monthDeficitEur, monthDeficitLabels);
    }
  }

  // 4. Construir la línea temporal unificada (Checkpoints pasados + Hoy + Muestras futuras)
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

  // 5. Construir curvas por activo visible ordenadas de menor a mayor rentabilidad
  const visibleAssets = [...assetsMap.values()]
    .filter((a) => visibleAssetIds.has(a.id))
    .sort((a, b) => {
      if (a.nominalAnnualRatePct !== b.nominalAnnualRatePct) {
        return a.nominalAnnualRatePct - b.nominalAnnualRatePct;
      }
      return b.todayValueEur - a.todayValueEur;
    });

  const assetSeries: TimelineAssetSeries[] = visibleAssets.map((asset) => {
    const points: Array<readonly [number, number]> = [];

    // Tramo pasado (checkpoints)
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

    // Hoy + Futuro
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

  // Total acumulado por punto temporal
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
    monthlyInvertibleTodayEur: cashflowTotals.monthlyInvertibleEur,
    annualInvertibleTodayEur: cashflowTotals.annualInvertibleEur,
  };
}