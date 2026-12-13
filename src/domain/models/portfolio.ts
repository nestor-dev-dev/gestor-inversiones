import type { PortfolioHolding } from './asset';
import type { PortfolioCheckpoint } from './checkpoint';
import type { SimulationPlan } from './simulation';

export type RebalanceMode = 'by_holding' | 'by_category';

export interface TargetAllocation {
  /** ID de la posición (si mode='by_holding') o AssetCategoryId (si mode='by_category') */
  readonly targetId: string;
  readonly targetPercent: number;
  readonly minBandPercent?: number;
  readonly maxBandPercent?: number;
}

export interface RebalanceConfig {
  readonly mode: RebalanceMode;
  readonly excludeCashFromTargets: boolean;
  readonly targets: readonly TargetAllocation[];
}

export interface EmergencyFundConfig {
  readonly monthlyEssentialExpensesEur: number;
  readonly targetMonths: number;
  readonly includeNonRemuneratedCash: boolean;
}

export interface PlatformLimitsConfig {
  readonly fgdLimitEur: number;
  readonly brokerDiversificationWarningEur: number;
  readonly modelo721ThresholdEur: number;
}

export interface UiPreferences {
  readonly theme: 'dark' | 'light';
  readonly privacyMode: boolean;
  readonly hideEmptyCategories: boolean;
}

export interface PortfolioState {
  readonly schemaVersion: number;
  readonly holdings: readonly PortfolioHolding[];
  /** Instantáneas diarias históricas del patrimonio (pasado -> hoy) */
  readonly checkpoints?: readonly PortfolioCheckpoint[];
  /** Plan de simulación futura: horizonte, sueldo/gastos y operaciones */
  readonly simulationPlan?: SimulationPlan;
  readonly rebalanceConfig: RebalanceConfig;
  readonly emergencyFundConfig: EmergencyFundConfig;
  readonly platformLimitsConfig: PlatformLimitsConfig;
  readonly uiPreferences: UiPreferences;
  readonly lastUpdatedAt: string;
}

export const PORTFOLIO_SCHEMA_VERSION = 1;

export const DEFAULT_EMERGENCY_FUND_CONFIG: EmergencyFundConfig = {
  monthlyEssentialExpensesEur: 1200,
  targetMonths: 6,
  includeNonRemuneratedCash: true,
};

export const DEFAULT_PLATFORM_LIMITS_CONFIG: PlatformLimitsConfig = {
  fgdLimitEur: 100000,
  brokerDiversificationWarningEur: 100000,
  modelo721ThresholdEur: 50000,
};

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  theme: 'dark',
  privacyMode: false,
  hideEmptyCategories: false,
};