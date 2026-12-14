import type { PortfolioCheckpoint } from '../domain/models/checkpoint';
import {
  DEFAULT_EMERGENCY_FUND_CONFIG,
  DEFAULT_PLATFORM_LIMITS_CONFIG,
  DEFAULT_UI_PREFERENCES,
  PORTFOLIO_SCHEMA_VERSION,
  type PortfolioState,
} from '../domain/models/portfolio';
import { buildDemoPortfolioDataset } from './demoHistoryGenerator';

export function createEmptyPortfolioState(): PortfolioState {
  return {
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
    holdings: [],
    rebalanceConfig: {
      mode: 'by_holding',
      excludeCashFromTargets: true,
      targets: [],
    },
    emergencyFundConfig: { ...DEFAULT_EMERGENCY_FUND_CONFIG },
    platformLimitsConfig: { ...DEFAULT_PLATFORM_LIMITS_CONFIG },
    uiPreferences: { ...DEFAULT_UI_PREFERENCES },
    lastUpdatedAt: new Date().toISOString(),
  };
}

/**
 * Crea la cartera demo junto con sus ~420 checkpoints históricos de 5 años
 * garantizando que los saldos de Hoy coinciden al céntimo con el último checkpoint.
 */
export function createDemoPortfolioWithCheckpoints(): {
  readonly state: PortfolioState;
  readonly checkpoints: readonly PortfolioCheckpoint[];
} {
  const now = new Date().toISOString();
  const dataset = buildDemoPortfolioDataset();

  const state: PortfolioState = {
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
    holdings: dataset.holdings,
    rebalanceConfig: {
      mode: 'by_holding',
      excludeCashFromTargets: true,
      targets: dataset.rebalanceTargets,
    },
    emergencyFundConfig: { ...DEFAULT_EMERGENCY_FUND_CONFIG },
    platformLimitsConfig: { ...DEFAULT_PLATFORM_LIMITS_CONFIG },
    uiPreferences: { ...DEFAULT_UI_PREFERENCES },
    lastUpdatedAt: now,
  };

  return {
    state,
    checkpoints: dataset.checkpoints,
  };
}

/**
 * Plantilla de ejemplo (estado base sin checkpoints embebidos, útil para tests y backups).
 */
export function createDemoPortfolioState(): PortfolioState {
  return createDemoPortfolioWithCheckpoints().state;
}