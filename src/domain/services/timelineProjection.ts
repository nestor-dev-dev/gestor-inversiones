import type {
  CheckpointHoldingSnapshot,
  ContinuousTimelineProjection,
  PortfolioCheckpoint,
  TimelineAssetSeries,
  TimelinePointMeta,
} from '../models/checkpoint';
import {
  DEFAULT_FUTURE_HORIZON_YEARS,
  type HoldingHistoricalPerformance,
} from '../models/historical';
import {
  dateKeyToUtcNoonMs,
  getLocalTodayDateKey,
  sortCheckpointsChronologically,
} from './checkpointService';

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Suma años exactos a una clave YYYY-MM-DD controlando años bisiestos (29 feb -> 28 feb).
 */
export function addYearsToDateKey(dateKey: string, yearsToAdd: number): string {
  const [yearStr, monthStr, dayStr] = dateKey.split('-');
  const targetYear = Number(yearStr) + yearsToAdd;
  const month = Number(monthStr);
  let day = Number(dayStr);

  if (month === 2 && day === 29 && !isLeapYear(targetYear)) {
    day = 28;
  }

  return `${targetYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function findSnapshotAmountForHolding(
  checkpoint: PortfolioCheckpoint,
  holdingId: string,
  name: string,
  category: string,
): number {
  const byId = checkpoint.holdings.find((h) => h.holdingId === holdingId);
  if (byId) return sanitizeNonNegative(byId.amountEur);

  // Respaldo si el usuario recreó el mismo activo con otro ID
  const byNameAndCat = checkpoint.holdings.find(
    (h) => h.category === category && h.name === name,
  );
  return byNameAndCat ? sanitizeNonNegative(byNameAndCat.amountEur) : 0;
}

function isSnapshotMatchedByAnyHolding(
  snapshot: CheckpointHoldingSnapshot,
  performances: readonly HoldingHistoricalPerformance[],
): boolean {
  return performances.some(
    (p) =>
      p.holding.id === snapshot.holdingId ||
      (p.holding.category === snapshot.category &&
        p.holding.name === snapshot.name),
  );
}

/**
 * Construye la línea temporal continua para el gráfico principal:
 *   [Checkpoints del pasado (< hoy)] -> [Hoy (cartera actual)] -> [+horizonYears al futuro]
 *
 * Garantías matemáticas:
 * - Cada serie contiene un valor numérico para TODOS los timestamps (indispensable para el apilado ECharts).
 * - Las series activas se ordenan de MENOR rentabilidad abajo a MAYOR rentabilidad arriba.
 * - Si en el pasado existieron posiciones ya vendidas/cerradas, se suman en una capa histórica
 *   que cae a 0 € en el presente para no falsear el patrimonio real pasado.
 */
export function buildContinuousTimelineProjection(
  checkpoints: readonly PortfolioCheckpoint[],
  performances: readonly HoldingHistoricalPerformance[],
  enabledHoldingIds: ReadonlySet<string>,
  options?: {
    readonly todayDateKey?: string;
    readonly horizonYears?: number;
    readonly includeClosedPastPositions?: boolean;
  },
): ContinuousTimelineProjection {
  const todayDate = options?.todayDateKey ?? getLocalTodayDateKey();
  const todayTimestampMs = dateKeyToUtcNoonMs(todayDate);
  const horizonYears = Math.max(
    1,
    Math.round(options?.horizonYears ?? DEFAULT_FUTURE_HORIZON_YEARS),
  );
  const includeClosedPast = options?.includeClosedPastPositions ?? true;

  // Checkpoints estrictamente anteriores a hoy (el de hoy coincide con la cartera viva)
  const pastCheckpoints = sortCheckpointsChronologically(checkpoints).filter(
    (cp) => cp.date < todayDate,
  );
  const todayCheckpoint = checkpoints.find((cp) => cp.date === todayDate);

  // 1. Eje temporal unificado: Pasado (checkpoints reales) + Hoy + Futuro (50 años)
  const timeline: TimelinePointMeta[] = [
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
  ];

  for (let step = 1; step <= horizonYears; step += 1) {
    const futureDate = addYearsToDateKey(todayDate, step);
    timeline.push({
      date: futureDate,
      timestampMs: dateKeyToUtcNoonMs(futureDate),
      isToday: false,
      isFuture: true,
      isCheckpoint: false,
    });
  }

  const enabledPerformances = performances.filter((p) =>
    enabledHoldingIds.has(p.holding.id),
  );

  if (enabledPerformances.length === 0) {
    return {
      timeline,
      todayDate,
      todayTimestampMs,
      assetSeries: [],
      totalPoints: timeline.map((pt) => [pt.timestampMs, 0] as const),
      todayTotalEur: 0,
      finalTotalEur: 0,
      pastCheckpointsCount: pastCheckpoints.length,
      effectiveFutureCagrPct: null,
    };
  }

  // 2. Curvas de cada activo habilitado (pasado real -> hoy -> proyección compuesta)
  const activeSeries: TimelineAssetSeries[] = enabledPerformances
    .map((perf) => {
      const todayValueEur = roundTo2(sanitizeNonNegative(perf.holding.amountEur));
      const exactRatePct = perf.result.exactCagrPct ?? perf.result.cagrPct ?? 0;
      const annualFactor = Math.max(0, 1 + exactRatePct / 100);

      const points: Array<readonly [number, number]> = [];

      // Tramo pasado: valores exactos en cada checkpoint
      for (const cp of pastCheckpoints) {
        const val = roundTo2(
          findSnapshotAmountForHolding(
            cp,
            perf.holding.id,
            perf.holding.name,
            perf.holding.category,
          ),
        );
        points.push([dateKeyToUtcNoonMs(cp.date), val] as const);
      }

      // Presente (Hoy)
      points.push([todayTimestampMs, todayValueEur] as const);

      // Tramo futuro: interés compuesto anual desde hoy
      for (let step = 1; step <= horizonYears; step += 1) {
        const futureDate = addYearsToDateKey(todayDate, step);
        const projected = todayValueEur * Math.pow(annualFactor, step);
        points.push([
          dateKeyToUtcNoonMs(futureDate),
          Number.isFinite(projected) ? roundTo2(projected) : 0,
        ] as const);
      }

      return {
        holdingId: perf.holding.id,
        name: perf.holding.name,
        category: perf.holding.category,
        annualRatePct: roundTo2(exactRatePct),
        points,
        todayValueEur,
        finalValueEur: points[points.length - 1]?.[1] ?? 0,
      };
    })
    // Menor rentabilidad abajo -> Mayor rentabilidad arriba
    .sort((a, b) => {
      if (a.annualRatePct !== b.annualRatePct) {
        return a.annualRatePct - b.annualRatePct;
      }
      return b.todayValueEur - a.todayValueEur;
    });

  // 3. Opcional: capa histórica para activos que existían en checkpoints pasados y ya fueron vendidos
  const assetSeries: TimelineAssetSeries[] = [...activeSeries];

  if (includeClosedPast && pastCheckpoints.length > 0) {
    const pastClosedValues = pastCheckpoints.map((cp) =>
      roundTo2(
        cp.holdings.reduce((sum, snap) => {
          if (isSnapshotMatchedByAnyHolding(snap, performances)) return sum;
          return sum + sanitizeNonNegative(snap.amountEur);
        }, 0),
      ),
    );

    const hasAnyClosed = pastClosedValues.some((v) => v > 0);
    if (hasAnyClosed) {
      const closedPoints: Array<readonly [number, number]> = timeline.map(
        (pt, idx) => [
          pt.timestampMs,
          idx < pastCheckpoints.length ? pastClosedValues[idx] : 0,
        ] as const,
      );

      assetSeries.unshift({
        holdingId: '__historical_closed__',
        name: 'Posiciones cerradas (pasado)',
        category: 'other',
        annualRatePct: 0,
        isHistoricalClosed: true,
        points: closedPoints,
        todayValueEur: 0,
        finalValueEur: 0,
      });
    }
  }

  // 4. Total acumulado en cada punto del eje temporal
  const totalPoints: Array<readonly [number, number]> = timeline.map(
    (pt, idx) => {
      const total = roundTo2(
        assetSeries.reduce((sum, s) => sum + (s.points[idx]?.[1] ?? 0), 0),
      );
      return [pt.timestampMs, total] as const;
    },
  );

  const todayIndex = pastCheckpoints.length;
  const todayTotalEur = totalPoints[todayIndex]?.[1] ?? 0;
  const finalTotalEur = totalPoints[totalPoints.length - 1]?.[1] ?? 0;

  const effectiveFutureCagrPct =
    todayTotalEur > 0 && horizonYears > 0
      ? finalTotalEur <= 0
        ? -100
        : roundTo2(
            (Math.pow(finalTotalEur / todayTotalEur, 1 / horizonYears) - 1) *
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
  };
}