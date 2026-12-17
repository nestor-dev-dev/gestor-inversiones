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
import {
  DEFAULT_CASHFLOW_CONFIG,
  DEFAULT_EXPENSE_ITEMS,
  DEFAULT_SIMULATION_PLAN,
  MAX_HORIZON_YEARS,
  MIN_HORIZON_YEARS,
  type CashAccountRef,
  type CashflowConfig,
  type DateAnchorMode,
  type ExpenseCategoryItem,
  type FutureOperation,
  type OperationAssetLine,
  type OperationDateSpec,
  type OperationFrequency,
  type OperationKind,
  type OperationTaxMode,
  type OperationTaxOverride,
  type SalaryRoutingRule,
  type SellAllocationMode,
  type SellAmountBasis,
  type SimulationPlan,
  type TransferValueMode,
} from '../../domain/models/simulation';
import {
  isValidDateKey,
  sanitizeCheckpoints,
} from '../../domain/services/checkpointService';
import { sanitizeTaxConfig } from '../../domain/services/taxEngine';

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
const VALID_FREQUENCIES = new Set<OperationFrequency>([
  'once',
  'monthly',
  'annual',
]);
const VALID_OP_KINDS = new Set<OperationKind>([
  'transfer',
  'buy',
  'sell',
  'expense',
]);
const VALID_DATE_MODES = new Set<DateAnchorMode>([
  'exact',
  'relative_years',
  'last_operation',
  'next_operation',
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

  const spreadPct =
    typeof raw.spreadPct === 'number' &&
    Number.isFinite(raw.spreadPct) &&
    raw.spreadPct >= 0 &&
    raw.spreadPct <= 25
      ? Math.round((raw.spreadPct + Number.EPSILON) * 100) / 100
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
    spreadPct,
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

function sanitizeDateSpec(
  raw: unknown,
  fallback: OperationDateSpec,
): OperationDateSpec {
  if (!isRecord(raw)) return fallback;
  const mode =
    typeof raw.mode === 'string' && VALID_DATE_MODES.has(raw.mode as DateAnchorMode)
      ? (raw.mode as DateAnchorMode)
      : fallback.mode;

  const exactDate =
    typeof raw.exactDate === 'string' && isValidDateKey(raw.exactDate)
      ? raw.exactDate
      : undefined;

  const relativeYears =
    typeof raw.relativeYears === 'number' &&
    Number.isFinite(raw.relativeYears) &&
    raw.relativeYears >= 0
      ? Math.min(MAX_HORIZON_YEARS, raw.relativeYears)
      : undefined;

  return {
    mode,
    ...(exactDate ? { exactDate } : {}),
    ...(relativeYears !== undefined ? { relativeYears } : {}),
  };
}

function sanitizeOperationAssetLine(raw: unknown): OperationAssetLine | null {
  if (!isRecord(raw)) return null;
  const id = asOptionalString(raw.id);
  const assetId = asOptionalString(raw.assetId);
  const assetName = asOptionalString(raw.assetName);
  const rawCategory = raw.category;

  if (
    !id ||
    !assetId ||
    !assetName ||
    typeof rawCategory !== 'string' ||
    !VALID_CATEGORIES.has(rawCategory)
  ) {
    return null;
  }

  const taxTreatment =
    typeof raw.taxTreatment === 'string' &&
    VALID_TAX_TREATMENTS.has(raw.taxTreatment as TaxTreatment)
      ? (raw.taxTreatment as TaxTreatment)
      : undefined;

  const percent =
    typeof raw.percent === 'number' &&
    Number.isFinite(raw.percent) &&
    raw.percent >= 0
      ? Math.min(100, raw.percent)
      : undefined;

  const customAnnualReturnPct =
    typeof raw.customAnnualReturnPct === 'number' &&
    Number.isFinite(raw.customAnnualReturnPct) &&
    raw.customAnnualReturnPct >= -100 &&
    raw.customAnnualReturnPct <= 1000
      ? raw.customAnnualReturnPct
      : undefined;

  const ter =
    typeof raw.ter === 'number' && Number.isFinite(raw.ter) && raw.ter >= 0
      ? raw.ter
      : undefined;

  return {
    id,
    assetId,
    assetName,
    category: rawCategory as AssetCategoryId,
    ...(asOptionalString(raw.catalogProductId)
      ? { catalogProductId: asOptionalString(raw.catalogProductId) }
      : {}),
    ...(taxTreatment ? { taxTreatment } : {}),
    amountEur: asNonNegativeNumber(raw.amountEur, 0),
    ...(percent !== undefined ? { percent } : {}),
    ...(customAnnualReturnPct !== undefined ? { customAnnualReturnPct } : {}),
    ...(ter !== undefined ? { ter } : {}),
  };
}

function sanitizeCashAccountRef(raw: unknown): CashAccountRef | undefined {
  if (!isRecord(raw)) return undefined;
  const accountId = asOptionalString(raw.accountId);
  const accountName = asOptionalString(raw.accountName);
  if (!accountId || !accountName) return undefined;

  const category =
    raw.category === 'remunerated_account'
      ? 'remunerated_account'
      : 'non_remunerated_account';

  const customAnnualReturnPct =
    typeof raw.customAnnualReturnPct === 'number' &&
    Number.isFinite(raw.customAnnualReturnPct) &&
    raw.customAnnualReturnPct >= -100 &&
    raw.customAnnualReturnPct <= 1000
      ? raw.customAnnualReturnPct
      : undefined;

  return {
    accountId,
    accountName,
    category,
    ...(asOptionalString(raw.catalogProductId)
      ? { catalogProductId: asOptionalString(raw.catalogProductId) }
      : {}),
    ...(customAnnualReturnPct !== undefined ? { customAnnualReturnPct } : {}),
  };
}

function sanitizeValueMode(raw: unknown): TransferValueMode | undefined {
  if (raw === 'percent' || raw === 'eur') return raw;
  return undefined;
}

function sanitizeFutureOperation(raw: unknown): FutureOperation | null {
  if (!isRecord(raw)) return null;
  const id = asOptionalString(raw.id);
  const name = asOptionalString(raw.name);
  const frequency = raw.frequency;
  const kind = raw.kind;

  if (
    !id ||
    !name ||
    typeof frequency !== 'string' ||
    !VALID_FREQUENCIES.has(frequency as OperationFrequency) ||
    typeof kind !== 'string' ||
    !VALID_OP_KINDS.has(kind as OperationKind)
  ) {
    return null;
  }

  const safeKind: OperationKind =
    frequency !== 'once' && kind === 'transfer' ? 'buy' : (kind as OperationKind);

  const lines = Array.isArray(raw.lines)
    ? raw.lines
        .map(sanitizeOperationAssetLine)
        .filter((l): l is OperationAssetLine => l !== null)
    : [];

  const sourceAssets = Array.isArray(raw.sourceAssets)
    ? raw.sourceAssets
        .map(sanitizeOperationAssetLine)
        .filter((l): l is OperationAssetLine => l !== null)
    : undefined;

  const sourceAsset = raw.sourceAsset
    ? sanitizeOperationAssetLine(raw.sourceAsset) ?? undefined
    : undefined;
  const cashAccount = sanitizeCashAccountRef(raw.cashAccount);

  const expenseAmountEur =
    typeof raw.expenseAmountEur === 'number' &&
    Number.isFinite(raw.expenseAmountEur) &&
    raw.expenseAmountEur >= 0
      ? raw.expenseAmountEur
      : undefined;

  const expenseAnnualChangeEnabled =
    typeof raw.expenseAnnualChangeEnabled === 'boolean'
      ? raw.expenseAnnualChangeEnabled
      : undefined;

  const expenseAnnualChangePct =
    typeof raw.expenseAnnualChangePct === 'number' &&
    Number.isFinite(raw.expenseAnnualChangePct) &&
    raw.expenseAnnualChangePct >= -50 &&
    raw.expenseAnnualChangePct <= 100
      ? raw.expenseAnnualChangePct
      : undefined;

  const totalAmountEur =
    typeof raw.totalAmountEur === 'number' &&
    Number.isFinite(raw.totalAmountEur) &&
    raw.totalAmountEur >= 0
      ? raw.totalAmountEur
      : undefined;

  const totalPercent =
    typeof raw.totalPercent === 'number' &&
    Number.isFinite(raw.totalPercent) &&
    raw.totalPercent >= 0
      ? Math.min(100, raw.totalPercent)
      : undefined;

  const sellAllocationMode: SellAllocationMode | undefined =
    raw.sellAllocationMode === 'proportional'
      ? 'proportional'
      : raw.sellAllocationMode === 'custom'
        ? 'custom'
        : undefined;

  const amountBasis: SellAmountBasis | undefined =
    raw.amountBasis === 'net'
      ? 'net'
      : raw.amountBasis === 'gross'
        ? 'gross'
        : undefined;

  const valueMode = sanitizeValueMode(raw.valueMode);
  const transferValueMode = sanitizeValueMode(raw.transferValueMode);
  const transferSourceMode = sanitizeValueMode(raw.transferSourceMode);
  const transferDestMode = sanitizeValueMode(raw.transferDestMode);

  const taxOverride: OperationTaxOverride | undefined =
    raw.taxOverride === 'auto' ||
    raw.taxOverride === 'taxable' ||
    raw.taxOverride === 'exempt'
      ? raw.taxOverride
      : undefined;

  const applyTaxes =
    typeof raw.applyTaxes === 'boolean' ? raw.applyTaxes : undefined;

  const taxMode: OperationTaxMode | undefined =
    raw.taxMode === 'custom_flat'
      ? 'custom_flat'
      : raw.taxMode === 'spain_brackets'
        ? 'spain_brackets'
        : undefined;

  const customTaxRatePct =
    typeof raw.customTaxRatePct === 'number' &&
    Number.isFinite(raw.customTaxRatePct) &&
    raw.customTaxRatePct >= 0 &&
    raw.customTaxRatePct <= 100
      ? raw.customTaxRatePct
      : undefined;

  return {
    id,
    name,
    frequency: frequency as OperationFrequency,
    kind: safeKind,
    start: sanitizeDateSpec(raw.start, { mode: 'relative_years', relativeYears: 0 }),
    ...(frequency !== 'once'
      ? { end: sanitizeDateSpec(raw.end, { mode: 'next_operation' }) }
      : {}),
    adjustForInflation:
      typeof raw.adjustForInflation === 'boolean'
        ? raw.adjustForInflation
        : true,
    ...(expenseAnnualChangeEnabled !== undefined
      ? { expenseAnnualChangeEnabled }
      : {}),
    ...(expenseAnnualChangePct !== undefined ? { expenseAnnualChangePct } : {}),
    ...(taxOverride !== undefined ? { taxOverride } : {}),
    ...(applyTaxes !== undefined ? { applyTaxes } : {}),
    ...(taxMode !== undefined ? { taxMode } : {}),
    ...(customTaxRatePct !== undefined ? { customTaxRatePct } : {}),
    ...(valueMode !== undefined ? { valueMode } : {}),
    ...(sellAllocationMode !== undefined ? { sellAllocationMode } : {}),
    ...(amountBasis !== undefined ? { amountBasis } : {}),
    ...(totalAmountEur !== undefined ? { totalAmountEur } : {}),
    ...(totalPercent !== undefined ? { totalPercent } : {}),
    ...(transferValueMode !== undefined ? { transferValueMode } : {}),
    ...(transferSourceMode !== undefined ? { transferSourceMode } : {}),
    ...(transferDestMode !== undefined ? { transferDestMode } : {}),
    lines,
    ...(sourceAssets && sourceAssets.length > 0 ? { sourceAssets } : {}),
    ...(sourceAsset ? { sourceAsset } : {}),
    ...(cashAccount ? { cashAccount } : {}),
    ...(expenseAmountEur !== undefined ? { expenseAmountEur } : {}),
    ...(asOptionalString(raw.notes) ? { notes: asOptionalString(raw.notes) } : {}),
  };
}

function sanitizeSimulationPlan(raw: unknown): SimulationPlan | undefined {
  if (!isRecord(raw)) return undefined;

  const rawHorizon = asNonNegativeNumber(
    raw.horizonYears,
    DEFAULT_SIMULATION_PLAN.horizonYears,
  );
  const horizonYears = Math.max(
    MIN_HORIZON_YEARS,
    Math.min(MAX_HORIZON_YEARS, Math.round(rawHorizon)),
  );

  const taxConfig = sanitizeTaxConfig(raw.taxConfig);

  const rawCf = isRecord(raw.cashflow) ? raw.cashflow : {};
  const monthlySalaryEur = asNonNegativeNumber(
    rawCf.monthlySalaryEur,
    DEFAULT_CASHFLOW_CONFIG.monthlySalaryEur,
  );

  const expenses: ExpenseCategoryItem[] = Array.isArray(rawCf.expenses)
    ? rawCf.expenses
        .map((item): ExpenseCategoryItem | null => {
          if (!isRecord(item)) return null;
          const id = asOptionalString(item.id);
          const name = asOptionalString(item.name);
          if (!id || !name) return null;
          return {
            id,
            name,
            monthlyAmountEur: asNonNegativeNumber(item.monthlyAmountEur, 0),
          };
        })
        .filter((e): e is ExpenseCategoryItem => e !== null)
    : [...DEFAULT_EXPENSE_ITEMS];

  const salaryRouting: SalaryRoutingRule[] = Array.isArray(rawCf.salaryRouting)
    ? rawCf.salaryRouting
        .map((item): SalaryRoutingRule | null => {
          if (!isRecord(item)) return null;
          const id = asOptionalString(item.id);
          const targetAccountId = asOptionalString(item.targetAccountId);
          const targetAccountName = asOptionalString(item.targetAccountName);
          if (!id || !targetAccountId || !targetAccountName) return null;
          const targetCategory =
            item.targetCategory === 'remunerated_account'
              ? 'remunerated_account'
              : 'non_remunerated_account';
          const customAnnualReturnPct =
            typeof item.customAnnualReturnPct === 'number' &&
            Number.isFinite(item.customAnnualReturnPct)
              ? item.customAnnualReturnPct
              : undefined;
          return {
            id,
            targetAccountId,
            targetAccountName,
            targetCategory,
            percentOfSalary: Math.min(
              100,
              asNonNegativeNumber(item.percentOfSalary, 0),
            ),
            ...(customAnnualReturnPct !== undefined
              ? { customAnnualReturnPct }
              : {}),
          };
        })
        .filter((r): r is SalaryRoutingRule => r !== null)
    : [];

  const salaryEndDate =
    typeof rawCf.salaryEndDate === 'string' && isValidDateKey(rawCf.salaryEndDate)
      ? rawCf.salaryEndDate
      : null;

  const salaryEndYears =
    typeof rawCf.salaryEndYears === 'number' &&
    Number.isFinite(rawCf.salaryEndYears) &&
    rawCf.salaryEndYears >= 0
      ? Math.min(MAX_HORIZON_YEARS, Math.round(rawCf.salaryEndYears))
      : null;

  const cashflow: CashflowConfig = {
    monthlySalaryEur,
    periodView: rawCf.periodView === 'annual' ? 'annual' : 'monthly',
    expenses,
    salaryTracksInflation:
      typeof rawCf.salaryTracksInflation === 'boolean'
        ? rawCf.salaryTracksInflation
        : true,
    expensesTrackInflation:
      typeof rawCf.expensesTrackInflation === 'boolean'
        ? rawCf.expensesTrackInflation
        : true,
    salaryEndDate,
    salaryEndYears,
    salaryRouting,
  };

  const operations = Array.isArray(raw.operations)
    ? raw.operations
        .map(sanitizeFutureOperation)
        .filter((op): op is FutureOperation => op !== null)
    : [];

  return {
    horizonYears,
    taxConfig,
    cashflow,
    operations,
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

  const simulationPlan =
    raw.simulationPlan !== undefined
      ? sanitizeSimulationPlan(raw.simulationPlan)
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
    ...(simulationPlan !== undefined ? { simulationPlan } : {}),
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