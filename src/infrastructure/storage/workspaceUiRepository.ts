import {
  ASSET_CATEGORIES,
  type AssetCategoryId,
} from '../../domain/models/asset';
import {
  DEFAULT_INFLATION_RATE_PCT,
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  type VariableChartMode,
  type YearRange,
} from '../../domain/models/historical';
import type { KeyValueStorage } from './portfolioRepository';

export const WORKSPACE_UI_STORAGE_KEY = 'patrimonio_pro_workspace_ui_v1';
export const LEGACY_FUTURE_ZOOM_PRESET_KEY =
  'patrimonio_pro_future_zoom_preset_v1';

export type PersistedHudSection =
  | 'overview'
  | 'variable'
  | 'portfolio'
  | 'rebalance'
  | 'platforms';

export type FutureZoomPresetId = 'past-today' | '5y' | '15y' | 'all';
export type AnalyticsHudTab = 'overview' | 'comparison';
export type InspectorMobileTab = 'assets' | 'donuts';

export interface VariableWorkspaceUiState {
  readonly chartMode: VariableChartMode;
  readonly accumulateFuture: boolean;
  readonly accumulatePast: boolean;
  readonly applyFees: boolean;
  readonly feeOverrides: Readonly<Record<string, number>>;
  readonly spreadOverrides: Readonly<Record<string, number>>;
  readonly applyInflation: boolean;
  readonly inflationRatePct: number;
  readonly enabledOverrides: Readonly<Record<string, boolean>>;
  readonly yearRange: YearRange;
  readonly isPanLocked: boolean;
  readonly futureZoomPresetId: FutureZoomPresetId;
  readonly inspectorTab: InspectorMobileTab;
}

export interface WorkspaceUiState {
  readonly activeSection: PersistedHudSection;
  readonly selectedCategory: AssetCategoryId | null;
  readonly analyticsHudTab: AnalyticsHudTab;
  readonly analyticsHiddenCategories: readonly AssetCategoryId[];
  readonly rebalanceContributionText: string;
  readonly variable: VariableWorkspaceUiState;
}

const VALID_SECTIONS = new Set<PersistedHudSection>([
  'overview',
  'variable',
  'portfolio',
  'rebalance',
  'platforms',
]);
const VALID_CATEGORIES = new Set<string>(ASSET_CATEGORIES);
const VALID_FUTURE_PRESETS = new Set<FutureZoomPresetId>([
  'past-today',
  '5y',
  '15y',
  'all',
]);

export const DEFAULT_VARIABLE_WORKSPACE_UI_STATE: VariableWorkspaceUiState = {
  chartMode: 'future',
  accumulateFuture: true,
  accumulatePast: false,
  applyFees: false,
  feeOverrides: {},
  spreadOverrides: {},
  applyInflation: false,
  inflationRatePct: DEFAULT_INFLATION_RATE_PCT,
  enabledOverrides: {},
  yearRange: {
    startYear: Math.max(HISTORICAL_MIN_YEAR, HISTORICAL_MAX_YEAR - 10),
    endYear: HISTORICAL_MAX_YEAR,
  },
  isPanLocked: false,
  futureZoomPresetId: '5y',
  inspectorTab: 'assets',
};

export const DEFAULT_WORKSPACE_UI_STATE: WorkspaceUiState = {
  activeSection: 'overview',
  selectedCategory: null,
  analyticsHudTab: 'overview',
  analyticsHiddenCategories: [],
  rebalanceContributionText: '500',
  variable: DEFAULT_VARIABLE_WORKSPACE_UI_STATE,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function sanitizeFeeOverrides(raw: unknown): Readonly<Record<string, number>> {
  if (!isRecord(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      result[key] = Math.min(25, val);
    }
  }
  return result;
}

function sanitizeEnabledOverrides(
  raw: unknown,
): Readonly<Record<string, boolean>> {
  if (!isRecord(raw)) return {};
  const result: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'boolean') {
      result[key] = val;
    }
  }
  return result;
}

function sanitizeYearRange(raw: unknown): YearRange {
  if (!isRecord(raw)) return DEFAULT_VARIABLE_WORKSPACE_UI_STATE.yearRange;
  const rawStart =
    typeof raw.startYear === 'number' && Number.isFinite(raw.startYear)
      ? Math.round(raw.startYear)
      : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.yearRange.startYear;
  const rawEnd =
    typeof raw.endYear === 'number' && Number.isFinite(raw.endYear)
      ? Math.round(raw.endYear)
      : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.yearRange.endYear;

  const clampedStart = Math.max(
    HISTORICAL_MIN_YEAR,
    Math.min(HISTORICAL_MAX_YEAR, rawStart),
  );
  const clampedEnd = Math.max(
    HISTORICAL_MIN_YEAR,
    Math.min(HISTORICAL_MAX_YEAR, rawEnd),
  );

  return {
    startYear: Math.min(clampedStart, clampedEnd),
    endYear: Math.max(clampedStart, clampedEnd),
  };
}

export function parseAndSanitizeWorkspaceUiState(
  raw: unknown,
  legacyZoomPreset?: string | null,
): WorkspaceUiState {
  const rec = isRecord(raw) ? raw : {};
  const rawVar = isRecord(rec.variable) ? rec.variable : {};

  const activeSection: PersistedHudSection =
    typeof rec.activeSection === 'string' &&
    VALID_SECTIONS.has(rec.activeSection as PersistedHudSection)
      ? (rec.activeSection as PersistedHudSection)
      : DEFAULT_WORKSPACE_UI_STATE.activeSection;

  const selectedCategory: AssetCategoryId | null =
    typeof rec.selectedCategory === 'string' &&
    VALID_CATEGORIES.has(rec.selectedCategory)
      ? (rec.selectedCategory as AssetCategoryId)
      : null;

  const analyticsHudTab: AnalyticsHudTab =
    rec.analyticsHudTab === 'comparison' ? 'comparison' : 'overview';

  const analyticsHiddenCategories: AssetCategoryId[] = Array.isArray(
    rec.analyticsHiddenCategories,
  )
    ? [
        ...new Set(
          rec.analyticsHiddenCategories.filter(
            (cat): cat is AssetCategoryId =>
              typeof cat === 'string' && VALID_CATEGORIES.has(cat),
          ),
        ),
      ]
    : [];

  const rebalanceContributionText =
    typeof rec.rebalanceContributionText === 'string'
      ? rec.rebalanceContributionText.slice(0, 20)
      : DEFAULT_WORKSPACE_UI_STATE.rebalanceContributionText;

  const rawPreset =
    typeof rawVar.futureZoomPresetId === 'string'
      ? rawVar.futureZoomPresetId
      : legacyZoomPreset;
  const futureZoomPresetId: FutureZoomPresetId =
    rawPreset && VALID_FUTURE_PRESETS.has(rawPreset as FutureZoomPresetId)
      ? (rawPreset as FutureZoomPresetId)
      : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.futureZoomPresetId;

  const inflationRatePct =
    typeof rawVar.inflationRatePct === 'number' &&
    Number.isFinite(rawVar.inflationRatePct) &&
    rawVar.inflationRatePct >= 0
      ? Math.min(20, rawVar.inflationRatePct)
      : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.inflationRatePct;

  const inspectorTab: InspectorMobileTab =
    rawVar.inspectorTab === 'donuts' ? 'donuts' : 'assets';

  return {
    activeSection,
    selectedCategory,
    analyticsHudTab,
    analyticsHiddenCategories,
    rebalanceContributionText,
    variable: {
      chartMode: rawVar.chartMode === 'past' ? 'past' : 'future',
      accumulateFuture:
        typeof rawVar.accumulateFuture === 'boolean'
          ? rawVar.accumulateFuture
          : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.accumulateFuture,
      accumulatePast:
        typeof rawVar.accumulatePast === 'boolean'
          ? rawVar.accumulatePast
          : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.accumulatePast,
      applyFees:
        typeof rawVar.applyFees === 'boolean'
          ? rawVar.applyFees
          : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.applyFees,
      feeOverrides: sanitizeFeeOverrides(rawVar.feeOverrides),
      spreadOverrides: sanitizeFeeOverrides(rawVar.spreadOverrides),
      applyInflation:
        typeof rawVar.applyInflation === 'boolean'
          ? rawVar.applyInflation
          : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.applyInflation,
      inflationRatePct,
      enabledOverrides: sanitizeEnabledOverrides(rawVar.enabledOverrides),
      yearRange: sanitizeYearRange(rawVar.yearRange),
      isPanLocked:
        typeof rawVar.isPanLocked === 'boolean'
          ? rawVar.isPanLocked
          : DEFAULT_VARIABLE_WORKSPACE_UI_STATE.isPanLocked,
      futureZoomPresetId,
      inspectorTab,
    },
  };
}

export function loadWorkspaceUiState(
  storage?: KeyValueStorage | null,
): WorkspaceUiState {
  const store = storage === undefined ? getBrowserLocalStorage() : storage;
  if (!store) return DEFAULT_WORKSPACE_UI_STATE;

  try {
    const legacyPreset = store.getItem(LEGACY_FUTURE_ZOOM_PRESET_KEY);
    const raw = store.getItem(WORKSPACE_UI_STORAGE_KEY);
    if (!raw) {
      return parseAndSanitizeWorkspaceUiState({}, legacyPreset);
    }
    return parseAndSanitizeWorkspaceUiState(JSON.parse(raw), legacyPreset);
  } catch {
    return DEFAULT_WORKSPACE_UI_STATE;
  }
}

export function saveWorkspaceUiState(
  state: WorkspaceUiState,
  storage?: KeyValueStorage | null,
): boolean {
  const store = storage === undefined ? getBrowserLocalStorage() : storage;
  if (!store) return false;

  try {
    store.setItem(WORKSPACE_UI_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function patchWorkspaceUiState(
  patch: Partial<Omit<WorkspaceUiState, 'variable'>>,
  storage?: KeyValueStorage | null,
): WorkspaceUiState {
  const current = loadWorkspaceUiState(storage);
  const next: WorkspaceUiState = {
    ...current,
    ...patch,
  };
  saveWorkspaceUiState(next, storage);
  return next;
}

export function patchVariableWorkspaceUiState(
  patch: Partial<VariableWorkspaceUiState>,
  storage?: KeyValueStorage | null,
): WorkspaceUiState {
  const current = loadWorkspaceUiState(storage);
  const next: WorkspaceUiState = {
    ...current,
    variable: {
      ...current.variable,
      ...patch,
    },
  };
  saveWorkspaceUiState(next, storage);
  return next;
}