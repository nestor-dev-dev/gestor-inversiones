import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type PortfolioHolding,
} from '../models/asset';
import type {
  BandStatus,
  RebalanceAllocationItem,
  RebalancePlan,
} from '../models/metrics';
import type { RebalanceConfig, TargetAllocation } from '../models/portfolio';

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function evaluateBandStatus(
  currentPercent: number,
  target: TargetAllocation,
): BandStatus {
  if (
    target.minBandPercent !== undefined &&
    currentPercent < target.minBandPercent
  ) {
    return 'below';
  }
  if (
    target.maxBandPercent !== undefined &&
    currentPercent > target.maxBandPercent
  ) {
    return 'above';
  }
  return 'within';
}

interface RawBucket {
  target: TargetAllocation;
  label: string;
  subtitle?: string;
  color?: string;
  currentEur: number;
}

/**
 * Calcula cómo repartir una nueva aportación sin vender ningún activo (0 € en plusvalías).
 * Prioriza proporcionalmente los activos/categorías con déficit respecto a su peso objetivo.
 */
export function calculateRebalancePlan(
  holdings: readonly PortfolioHolding[],
  config: RebalanceConfig,
  contributionEur: number,
): RebalancePlan {
  const safeContribution = roundTo2(sanitizeNonNegative(contributionEur));

  const eligibleHoldings = config.excludeCashFromTargets
    ? holdings.filter((h) => CATEGORY_METADATA[h.category].group === 'investment')
    : holdings;

  const holdingsById = new Map<string, PortfolioHolding>();
  const totalsByCategory = new Map<AssetCategoryId, number>();

  for (const h of eligibleHoldings) {
    const amount = sanitizeNonNegative(h.amountEur);
    holdingsById.set(h.id, h);
    totalsByCategory.set(
      h.category,
      (totalsByCategory.get(h.category) ?? 0) + amount,
    );
  }

  const buckets: RawBucket[] = config.targets.map((target) => {
    if (config.mode === 'by_category') {
      const catId = target.targetId as AssetCategoryId;
      const meta = CATEGORY_METADATA[catId];
      return {
        target,
        label: meta ? meta.label : target.targetId,
        color: meta?.color,
        currentEur: totalsByCategory.get(catId) ?? 0,
      };
    }

    const holding = holdingsById.get(target.targetId);
    const meta = holding ? CATEGORY_METADATA[holding.category] : undefined;
    return {
      target,
      label: holding ? holding.name : 'Activo no encontrado',
      subtitle: holding?.platform,
      color: meta?.color,
      currentEur: holding ? sanitizeNonNegative(holding.amountEur) : 0,
    };
  });

  const currentBaseEur = buckets.reduce((sum, b) => sum + b.currentEur, 0);
  const projectedBaseEur = currentBaseEur + safeContribution;
  const totalTargetPercent = buckets.reduce(
    (sum, b) => sum + sanitizeNonNegative(b.target.targetPercent),
    0,
  );
  const isTargetSumValid =
    buckets.length > 0 && Math.abs(totalTargetPercent - 100) < 0.01;

  // 1. Calculamos el déficit positivo de cada bloque frente al capital proyectado
  const deficits = buckets.map((bucket) => {
    const idealEur =
      projectedBaseEur * (sanitizeNonNegative(bucket.target.targetPercent) / 100);
    return Math.max(0, idealEur - bucket.currentEur);
  });

  const totalDeficit = deficits.reduce((sum, d) => sum + d, 0);

  // 2. Repartimos la aportación de forma proporcional al déficit (nunca negativo = 0 ventas)
  const rawAllocations = deficits.map((deficit) => {
    if (safeContribution <= 0 || totalDeficit <= 0) return 0;
    return roundTo2(safeContribution * (deficit / totalDeficit));
  });

  // 3. Ajuste fino de céntimos para que la suma cuadre exactamente con safeContribution
  if (safeContribution > 0 && totalDeficit > 0 && rawAllocations.length > 0) {
    const allocatedSum = roundTo2(
      rawAllocations.reduce((sum, val) => sum + val, 0),
    );
    const centDiff = roundTo2(safeContribution - allocatedSum);

    if (centDiff !== 0) {
      let maxDeficitIdx = 0;
      for (let i = 1; i < deficits.length; i++) {
        if (deficits[i] > deficits[maxDeficitIdx]) {
          maxDeficitIdx = i;
        }
      }
      rawAllocations[maxDeficitIdx] = roundTo2(
        Math.max(0, rawAllocations[maxDeficitIdx] + centDiff),
      );
    }
  }

  const items: RebalanceAllocationItem[] = buckets.map((bucket, idx) => {
    const suggested = rawAllocations[idx] ?? 0;
    const currentPercent =
      currentBaseEur > 0 ? (bucket.currentEur / currentBaseEur) * 100 : 0;
    const projectedEur = roundTo2(bucket.currentEur + suggested);
    const projectedPercent =
      projectedBaseEur > 0 ? (projectedEur / projectedBaseEur) * 100 : 0;

    return {
      targetId: bucket.target.targetId,
      label: bucket.label,
      subtitle: bucket.subtitle,
      color: bucket.color,
      currentEur: roundTo2(bucket.currentEur),
      currentPercent,
      targetPercent: bucket.target.targetPercent,
      minBandPercent: bucket.target.minBandPercent,
      maxBandPercent: bucket.target.maxBandPercent,
      bandStatus: evaluateBandStatus(currentPercent, bucket.target),
      driftPercent: currentPercent - bucket.target.targetPercent,
      suggestedContributionEur: suggested,
      projectedEur,
      projectedPercent,
    };
  });

  return {
    contributionEur: safeContribution,
    currentBaseEur: roundTo2(currentBaseEur),
    projectedBaseEur: roundTo2(projectedBaseEur),
    totalTargetPercent: roundTo2(totalTargetPercent),
    isTargetSumValid,
    items,
  };
}