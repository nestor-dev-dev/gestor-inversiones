import type { AssetCategoryId } from './asset';

export type CheckpointSource = 'auto' | 'manual' | 'merged';

/**
 * Instantánea ligera de una posición dentro de un checkpoint histórico.
 */
export interface CheckpointHoldingSnapshot {
  readonly holdingId: string;
  readonly category: AssetCategoryId;
  readonly name: string;
  readonly amountEur: number;
  readonly catalogProductId?: string;
  readonly platform?: string;
  readonly ter?: number;
  readonly expectedAnnualReturnPct?: number;
}

/**
 * Checkpoint diario del patrimonio (clave única por día YYYY-MM-DD, máximo hoy).
 */
export interface PortfolioCheckpoint {
  readonly id: string;
  /** Fecha calendario local en formato YYYY-MM-DD */
  readonly date: string;
  /** Momento exacto ISO de la última modificación registrada ese día */
  readonly updatedAt: string;
  readonly source: CheckpointSource;
  readonly note?: string;
  readonly holdings: readonly CheckpointHoldingSnapshot[];
  readonly totalEur: number;
}

export interface CheckpointMutationSuccess {
  readonly ok: true;
  readonly checkpoints: readonly PortfolioCheckpoint[];
  readonly checkpoint: PortfolioCheckpoint;
}

export interface CheckpointMutationError {
  readonly ok: false;
  readonly error: string;
}

export type CheckpointMutationResult =
  | CheckpointMutationSuccess
  | CheckpointMutationError;

export interface NearbyCheckpointGroup {
  readonly checkpointIds: readonly string[];
  readonly startDate: string;
  readonly endDate: string;
  readonly spanDays: number;
}

export interface TimelinePointMeta {
  readonly date: string;
  readonly timestampMs: number;
  readonly isToday: boolean;
  readonly isFuture: boolean;
  readonly isCheckpoint: boolean;
  readonly checkpointId?: string;
  readonly note?: string;
}

export interface TimelineAssetSeries {
  readonly holdingId: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly annualRatePct: number;
  readonly isHistoricalClosed?: boolean;
  /** Puntos [timestampMs, valueEur] alineados a todos los instantes del eje temporal */
  readonly points: readonly (readonly [number, number])[];
  readonly todayValueEur: number;
  readonly finalValueEur: number;
}

export interface ContinuousTimelineProjection {
  readonly timeline: readonly TimelinePointMeta[];
  readonly todayDate: string;
  readonly todayTimestampMs: number;
  /** Ordenadas de MENOR rentabilidad (abajo) a MAYOR rentabilidad (arriba) */
  readonly assetSeries: readonly TimelineAssetSeries[];
  /** Curva del total acumulado [timestampMs, totalEur] */
  readonly totalPoints: readonly (readonly [number, number])[];
  readonly todayTotalEur: number;
  readonly finalTotalEur: number;
  readonly pastCheckpointsCount: number;
  readonly effectiveFutureCagrPct: number | null;
}