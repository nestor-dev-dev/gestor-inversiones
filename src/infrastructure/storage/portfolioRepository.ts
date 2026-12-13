import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  type AssetCategoryId,
  type PlatformRegion,
  type PortfolioHolding,
  type TaxTreatment,
} from '../../domain/models/asset';
import {
  DEFAULT_EMERGENCY_FUND_CONFIG,
  DEFAULT_PLATFORM_LIMITS_CONFIG,
  DEFAULT_UI_PREFERENCES,
  PORTFOLIO_SCHEMA_VERSION,
  type EmergencyFundConfig,
  type PlatformLimitsConfig,
  type PortfolioState,
  type RebalanceConfig,
  type TargetAllocation,
  type UiPreferences,
} from '../../domain/models/portfolio';
import { sanitizeCheckpoints } from '../../domain/services/checkpointService';

export const PORTFOLIO_STORAGE_KEY = 'patrimonio_pro_portfolio_v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PortfolioRepository {
  load(): PortfolioState | null;
  save(state: PortfolioState): boolean;
  clear(): void;
}

const VALID_CATEGORIES = new Set<string>(ASSET_CATEGORIES);
const VALID_TAX_TREATMENTS = new Set<TaxTreatment>([
  'traspasable',
  'no_traspasable',
  'retencion_origen',
  'exento_o_na',
]);
const VALID_REGIONS = new Set<PlatformRegion>([
  'es',
  'eu_foreign',
  'non_eu',
  'self_custody',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonNegativeNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return fallback;
}

function asOptionalString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

function sanitizeHolding(raw: unknown): PortfolioHolding | null {
  if (!isRecord(raw)) return null;

  const id = asOptionalString(raw.id);
  const name = asOptionalString(raw.name);
  const rawCategory = raw.category;

  if (
    !id ||
    !name ||
    typeof rawCategory !== 'string' ||
    !VALID_CATEGORIES.has(rawCategory)
  ) {
    return null;
  }

  const category = rawCategory as AssetCategoryId;
  const meta = CATEGORY_METADATA[category];

  const taxTreatment: TaxTreatment =
    typeof raw.taxTreatment === 'string' &&
    VALID_TAX_TREATMENTS.has(raw.taxTreatment as TaxTreatment)
      ? (raw.taxTreatment as TaxTreatment)
      : meta.defaultTaxTreatment;

  const platformRegion: PlatformRegion =
    typeof raw.platformRegion === 'string' &&
    VALID_REGIONS.has(raw.platformRegion as PlatformRegion)
      ? (raw.platformRegion as PlatformRegion)
      : 'es';

  const ter =
    typeof raw.ter === 'number' && Number.isFinite(raw.ter) && raw.ter >= 0
      ? raw.ter
      : undefined;

  const expectedAnnualReturnPct =
    typeof raw.expectedAnnualReturnPct === 'number' &&
    Number.isFinite(raw.expectedAnnualReturnPct) &&
    raw.expectedAnnualReturnPct >= -100 &&
    raw.expectedAnnualReturnPct <= 1000
      ? raw.expectedAnnualReturnPct
      : undefined;

  return {
    id,
    category,
    name,
    productName: asOptionalString(raw.productName),
    provider: asOptionalString(raw.provider),
    catalogProductId: asOptionalString(raw.catalogProductId),
    catalogVariantId: asOptionalString(raw.catalogVariantId),
    isCustom: Boolean(raw.isCustom),
    amountEur: asNonNegativeNumber(raw.amountEur, 0),
    isin: asOptionalString(raw.isin),
    ticker: asOptionalString(raw.ticker),
    ter,
    expectedAnnualReturnPct,
    taxTreatment,
    platform: asOptionalString(raw.platform) ?? 'Sin plataforma',
    platformRegion,
    notes: asOptionalString(raw.notes),
    updatedAt: asOptionalString(raw.updatedAt) ?? new Date().toISOString(),
  };
}

function sanitizeTarget(raw: unknown): TargetAllocation | null {
  if (!isRecord(raw)) return null;
  const targetId = asOptionalString(raw.targetId);
  if (!targetId) return null;

  const targetPercent = asNonNegativeNumber(raw.targetPercent, -1);
  if (targetPercent < 0) return null;

  const minBandPercent =
    typeof raw.minBandPercent === 'number' &&
    Number.isFinite(raw.minBandPercent) &&
    raw.minBandPercent >= 0
      ? raw.minBandPercent
      : undefined;

  const maxBandPercent =
    typeof raw.maxBandPercent === 'number' &&
    Number.isFinite(raw.maxBandPercent) &&
    raw.maxBandPercent >= 0
      ? raw.maxBandPercent
      : undefined;

  return {
    targetId,
    targetPercent,
    minBandPercent,
    maxBandPercent,
  };
}

export function parseAndSanitizePortfolioState(
  raw: unknown,
): PortfolioState | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.holdings)) return null;

  const holdings = raw.holdings
    .map(sanitizeHolding)
    .filter((h): h is PortfolioHolding => h !== null);

  const checkpoints = Array.isArray(raw.checkpoints)
    ? sanitizeCheckpoints(raw.checkpoints)
    : undefined;

  const rawRebalance = isRecord(raw.rebalanceConfig) ? raw.rebalanceConfig : {};
  const rebalanceConfig: RebalanceConfig = {
    mode: rawRebalance.mode === 'by_category' ? 'by_category' : 'by_holding',
    excludeCashFromTargets:
      typeof rawRebalance.excludeCashFromTargets === 'boolean'
        ? rawRebalance.excludeCashFromTargets
        : true,
    targets: Array.isArray(rawRebalance.targets)
      ? rawRebalance.targets
          .map(sanitizeTarget)
          .filter((t): t is TargetAllocation => t !== null)
      : [],
  };

  const rawEmergency = isRecord(raw.emergencyFundConfig)
    ? raw.emergencyFundConfig
    : {};
  const emergencyFundConfig: EmergencyFundConfig = {
    monthlyEssentialExpensesEur: asNonNegativeNumber(
      rawEmergency.monthlyEssentialExpensesEur,
      DEFAULT_EMERGENCY_FUND_CONFIG.monthlyEssentialExpensesEur,
    ),
    targetMonths: asNonNegativeNumber(
      rawEmergency.targetMonths,
      DEFAULT_EMERGENCY_FUND_CONFIG.targetMonths,
    ),
    includeNonRemuneratedCash:
      typeof rawEmergency.includeNonRemuneratedCash === 'boolean'
        ? rawEmergency.includeNonRemuneratedCash
        : DEFAULT_EMERGENCY_FUND_CONFIG.includeNonRemuneratedCash,
  };

  const rawLimits = isRecord(raw.platformLimitsConfig)
    ? raw.platformLimitsConfig
    : {};
  const platformLimitsConfig: PlatformLimitsConfig = {
    fgdLimitEur: asNonNegativeNumber(
      rawLimits.fgdLimitEur,
      DEFAULT_PLATFORM_LIMITS_CONFIG.fgdLimitEur,
    ),
    brokerDiversificationWarningEur: asNonNegativeNumber(
      rawLimits.brokerDiversificationWarningEur,
      DEFAULT_PLATFORM_LIMITS_CONFIG.brokerDiversificationWarningEur,
    ),
    modelo721ThresholdEur: asNonNegativeNumber(
      rawLimits.modelo721ThresholdEur,
      DEFAULT_PLATFORM_LIMITS_CONFIG.modelo721ThresholdEur,
    ),
  };

  const rawUi = isRecord(raw.uiPreferences) ? raw.uiPreferences : {};
  const uiPreferences: UiPreferences = {
    theme: rawUi.theme === 'light' ? 'light' : DEFAULT_UI_PREFERENCES.theme,
    privacyMode:
      typeof rawUi.privacyMode === 'boolean'
        ? rawUi.privacyMode
        : DEFAULT_UI_PREFERENCES.privacyMode,
    hideEmptyCategories:
      typeof rawUi.hideEmptyCategories === 'boolean'
        ? rawUi.hideEmptyCategories
        : DEFAULT_UI_PREFERENCES.hideEmptyCategories,
  };

  return {
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
    holdings,
    ...(checkpoints !== undefined ? { checkpoints } : {}),
    rebalanceConfig,
    emergencyFundConfig,
    platformLimitsConfig,
    uiPreferences,
    lastUpdatedAt:
      asOptionalString(raw.lastUpdatedAt) ?? new Date().toISOString(),
  };
}

function getBrowserLocalStorage(): KeyValueStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

export class LocalStoragePortfolioRepository implements PortfolioRepository {
  private readonly storage: KeyValueStorage | null;
  private readonly storageKey: string;

  constructor(
    storage?: KeyValueStorage | null,
    storageKey = PORTFOLIO_STORAGE_KEY,
  ) {
    this.storage = storage === undefined ? getBrowserLocalStorage() : storage;
    this.storageKey = storageKey;
  }

  load(): PortfolioState | null {
    if (!this.storage) return null;

    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return parseAndSanitizePortfolioState(parsed);
    } catch {
      return null;
    }
  }

  save(state: PortfolioState): boolean {
    if (!this.storage) return false;

    try {
      this.storage.setItem(this.storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Silencioso en entornos con almacenamiento restringido
    }
  }
}

export const defaultPortfolioRepository = new LocalStoragePortfolioRepository();