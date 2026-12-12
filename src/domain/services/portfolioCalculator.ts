import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  type AssetCategoryId,
  type PortfolioHolding,
} from '../models/asset';
import type {
  CategoryBreakdown,
  HoldingMetric,
  InvestmentVsCashSummary,
  PortfolioKpis,
  PortfolioSummary,
} from '../models/metrics';

function sanitizeAmount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

function safePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return (part / total) * 100;
}

function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Calcula todos los KPIs, desgloses por categoría y métricas de cada posición.
 * Es una función pura: misma entrada -> misma salida, fácil de testear y cachear.
 */
export function calculatePortfolioSummary(
  holdings: readonly PortfolioHolding[],
): PortfolioSummary {
  const grouped = new Map<AssetCategoryId, PortfolioHolding[]>();
  for (const catId of ASSET_CATEGORIES) {
    grouped.set(catId, []);
  }

  let totalWealthEur = 0;
  let totalInvestedEur = 0;
  let totalCashEur = 0;
  let totalAnnualFeeEur = 0;

  for (const holding of holdings) {
    const amount = sanitizeAmount(holding.amountEur);
    const meta = CATEGORY_METADATA[holding.category];

    grouped.get(holding.category)?.push(holding);
    totalWealthEur += amount;

    if (meta.group === 'cash') {
      totalCashEur += amount;
    } else {
      totalInvestedEur += amount;
      const ter = holding.ter && holding.ter > 0 ? holding.ter : 0;
      totalAnnualFeeEur += amount * (ter / 100);
    }
  }

  const categories: CategoryBreakdown[] = ASSET_CATEGORIES.map((catId) => {
    const meta = CATEGORY_METADATA[catId];
    const catHoldings = [...(grouped.get(catId) ?? [])].sort(
      (a, b) => sanitizeAmount(b.amountEur) - sanitizeAmount(a.amountEur),
    );

    const catTotal = catHoldings.reduce(
      (sum, h) => sum + sanitizeAmount(h.amountEur),
      0,
    );

    const holdingMetrics: HoldingMetric[] = catHoldings.map((holding) => {
      const amount = sanitizeAmount(holding.amountEur);
      const ter = holding.ter && holding.ter > 0 ? holding.ter : 0;
      const annualFee = meta.group === 'investment' ? amount * (ter / 100) : 0;

      return {
        holding,
        percentOfCategory: safePercent(amount, catTotal),
        percentOfTotal: safePercent(amount, totalWealthEur),
        percentOfInvested:
          meta.group === 'investment'
            ? safePercent(amount, totalInvestedEur)
            : 0,
        estimatedAnnualFeeEur: roundTo(annualFee, 2),
      };
    });

    return {
      category: catId,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      group: meta.group,
      totalEur: roundTo(catTotal, 2),
      percentOfTotal: safePercent(catTotal, totalWealthEur),
      holdings: holdingMetrics,
    };
  });

  const nonEmptyCategories = categories.filter((c) => c.totalEur > 0);
  const investedPercent = safePercent(totalInvestedEur, totalWealthEur);
  const cashPercent = safePercent(totalCashEur, totalWealthEur);
  const weightedTerOnInvested =
    totalInvestedEur > 0 ? (totalAnnualFeeEur / totalInvestedEur) * 100 : 0;

  const kpis: PortfolioKpis = {
    totalWealthEur: roundTo(totalWealthEur, 2),
    totalInvestedEur: roundTo(totalInvestedEur, 2),
    totalCashEur: roundTo(totalCashEur, 2),
    investedPercent,
    cashPercent,
    weightedTerOnInvested: roundTo(weightedTerOnInvested, 4),
    estimatedAnnualFeeEur: roundTo(totalAnnualFeeEur, 2),
    holdingsCount: holdings.length,
    activeCategoriesCount: nonEmptyCategories.length,
  };

  const investmentVsCash: InvestmentVsCashSummary = {
    investedEur: kpis.totalInvestedEur,
    investedPercent,
    cashEur: kpis.totalCashEur,
    cashPercent,
  };

  return {
    kpis,
    categories,
    nonEmptyCategories,
    investmentVsCash,
  };
}