import type {
  AssetCategoryId,
  LiquidityGroup,
  PlatformRegion,
  PortfolioHolding,
} from './asset';

export interface HoldingMetric {
  readonly holding: PortfolioHolding;
  readonly percentOfCategory: number;
  readonly percentOfTotal: number;
  readonly percentOfInvested: number;
  readonly estimatedAnnualFeeEur: number;
}

export interface CategoryBreakdown {
  readonly category: AssetCategoryId;
  readonly label: string;
  readonly shortLabel: string;
  readonly color: string;
  readonly group: LiquidityGroup;
  readonly totalEur: number;
  readonly percentOfTotal: number;
  readonly holdings: readonly HoldingMetric[];
}

export interface InvestmentVsCashSummary {
  readonly investedEur: number;
  readonly investedPercent: number;
  readonly cashEur: number;
  readonly cashPercent: number;
}

export interface PortfolioKpis {
  readonly totalWealthEur: number;
  readonly totalInvestedEur: number;
  readonly totalCashEur: number;
  readonly investedPercent: number;
  readonly cashPercent: number;
  readonly weightedTerOnInvested: number;
  readonly estimatedAnnualFeeEur: number;
  readonly holdingsCount: number;
  readonly activeCategoriesCount: number;
}

export interface PortfolioSummary {
  readonly kpis: PortfolioKpis;
  readonly categories: readonly CategoryBreakdown[];
  readonly nonEmptyCategories: readonly CategoryBreakdown[];
  readonly investmentVsCash: InvestmentVsCashSummary;
}

export type BandStatus = 'within' | 'below' | 'above';

export interface RebalanceAllocationItem {
  readonly targetId: string;
  readonly label: string;
  readonly subtitle?: string;
  readonly color?: string;
  readonly currentEur: number;
  readonly currentPercent: number;
  readonly targetPercent: number;
  readonly minBandPercent?: number;
  readonly maxBandPercent?: number;
  readonly bandStatus: BandStatus;
  readonly driftPercent: number;
  readonly suggestedContributionEur: number;
  readonly projectedEur: number;
  readonly projectedPercent: number;
}

export interface RebalancePlan {
  readonly contributionEur: number;
  readonly currentBaseEur: number;
  readonly projectedBaseEur: number;
  readonly totalTargetPercent: number;
  readonly isTargetSumValid: boolean;
  readonly items: readonly RebalanceAllocationItem[];
}

export type PlatformAlertSeverity = 'info' | 'warning' | 'danger';

export type PlatformAlertCode =
  | 'FGD_LIMIT'
  | 'BROKER_CONCENTRATION'
  | 'MODELO_721_CRYPTO';

export interface PlatformAlert {
  readonly id: string;
  readonly platform: string;
  readonly severity: PlatformAlertSeverity;
  readonly code: PlatformAlertCode;
  readonly title: string;
  readonly message: string;
  readonly currentEur: number;
  readonly thresholdEur: number;
}

export interface PlatformExposure {
  readonly platform: string;
  readonly totalEur: number;
  readonly percentOfTotal: number;
  readonly investedEur: number;
  readonly cashEur: number;
  readonly cryptoEur: number;
  readonly holdingsCount: number;
  readonly region: PlatformRegion;
  readonly alerts: readonly PlatformAlert[];
}

export type EmergencyFundLevel = 'critical' | 'building' | 'covered';

export interface EmergencyFundStatus {
  readonly currentLiquidEur: number;
  readonly targetEur: number;
  readonly monthlyExpensesEur: number;
  readonly targetMonths: number;
  readonly coveredMonths: number;
  readonly progressPercent: number; // Acotado 0..100 para barras de progreso
  readonly rawCoveragePercent: number;
  readonly missingEur: number;
  readonly surplusEur: number;
  readonly status: EmergencyFundLevel;
}