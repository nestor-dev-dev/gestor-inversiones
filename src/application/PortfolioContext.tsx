import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createDemoPortfolioState,
  createEmptyPortfolioState,
} from '../data/seedPortfolio';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type PortfolioHolding,
} from '../domain/models/asset';
import type {
  CheckpointHoldingSnapshot,
  CheckpointMutationResult,
  PortfolioCheckpoint,
} from '../domain/models/checkpoint';
import type {
  EmergencyFundStatus,
  PlatformExposure,
  PortfolioSummary,
} from '../domain/models/metrics';
import type {
  EmergencyFundConfig,
  PlatformLimitsConfig,
  PortfolioState,
  RebalanceConfig,
  UiPreferences,
} from '../domain/models/portfolio';
import {
  DEFAULT_SIMULATION_PLAN,
  MAX_HORIZON_YEARS,
  MIN_HORIZON_YEARS,
  SALARY_CASH_ID,
  SALARY_CASH_NAME,
  type CashAccountRef,
  type CashflowConfig,
  type FutureOperation,
  type OperationAssetLine,
  type SimulationPlan,
} from '../domain/models/simulation';
import { DEFAULT_TAX_CONFIG, type TaxConfig } from '../domain/models/tax';
import {
  addManualCheckpoint as addManualCheckpointDomain,
  deleteCheckpoint as deleteCheckpointDomain,
  evaluateCheckpointStaleness,
  getLatestCheckpoint,
  getLocalTodayDateKey,
  mergeConsecutiveCheckpoints,
  updateCheckpoint as updateCheckpointDomain,
  upsertDailyCheckpoint,
  type CheckpointStalenessStatus,
} from '../domain/services/checkpointService';
import {
  analyzePlatforms,
  calculateEmergencyFundStatus,
} from '../domain/services/platformAnalyzer';
import { calculatePortfolioSummary } from '../domain/services/portfolioCalculator';
import { computeMinRequiredHorizonYears } from '../domain/services/simulationEngine';
import { addYearsToDateKey } from '../domain/services/timelineProjection';
import {
  parsePortfolioFromJson,
  serializeHoldingsToCsv,
  serializePortfolioToJson,
  triggerFileDownload,
  type BackupParseResult,
} from '../infrastructure/storage/backupSerializer';
import {
  defaultPortfolioRepository,
  type PortfolioRepository,
} from '../infrastructure/storage/portfolioRepository';
import {
  buildDuplicateName,
  clonePortfolioState,
  defaultSavedPortfoliosRepository,
  generateSavedPortfolioId,
  type SavedLocalPortfolio,
  type SavedPortfoliosRepository,
  type SavedPortfoliosStore,
} from '../infrastructure/storage/savedPortfoliosRepository';
import {
  portfolioReducer,
  type NewHoldingInput,
  type UpdateHoldingInput,
} from './portfolioReducer';

export interface PortfolioContextValue {
  readonly state: PortfolioState;
  readonly checkpoints: readonly PortfolioCheckpoint[];
  readonly checkpointStaleness: CheckpointStalenessStatus;
  readonly simulationPlan: SimulationPlan;
  readonly summary: PortfolioSummary;
  readonly platformExposures: readonly PlatformExposure[];
  readonly emergencyFundStatus: EmergencyFundStatus;
  readonly totalAlertsCount: number;
  readonly savedPortfolios: readonly SavedLocalPortfolio[];
  readonly activeSavedPortfolioId: string | null;
  readonly activeSavedPortfolio: SavedLocalPortfolio | null;
  readonly addHolding: (input: NewHoldingInput) => void;
  readonly updateHolding: (id: string, patch: UpdateHoldingInput) => void;
  readonly updateHoldingAmount: (id: string, amountEur: number) => void;
  readonly deleteHolding: (id: string) => void;
  readonly addManualCheckpoint: (input: {
    readonly date: string;
    readonly holdings: readonly CheckpointHoldingSnapshot[];
    readonly note?: string;
    readonly overwriteExisting?: boolean;
  }) => CheckpointMutationResult;
  readonly updateCheckpoint: (
    checkpointId: string,
    patch: {
      readonly date?: string;
      readonly note?: string;
      readonly holdings?: readonly CheckpointHoldingSnapshot[];
    },
  ) => CheckpointMutationResult;
  readonly deleteCheckpoint: (checkpointId: string) => void;
  readonly mergeCheckpoints: (
    selectedIds: readonly string[],
    options?: {
      readonly keepDate?: 'latest' | 'earliest';
      readonly note?: string;
    },
  ) => CheckpointMutationResult;
  readonly setSimulationPlan: (plan: SimulationPlan) => void;
  readonly setCashflowConfig: (cashflow: CashflowConfig) => void;
  readonly setTaxConfig: (taxConfig: TaxConfig) => void;
  readonly setSimulationHorizonYears: (years: number) => void;
  readonly addFutureOperation: (operation: FutureOperation) => void;
  readonly updateFutureOperation: (
    operationId: string,
    operation: FutureOperation,
  ) => void;
  readonly deleteFutureOperation: (operationId: string) => void;
  readonly setRebalanceConfig: (config: RebalanceConfig) => void;
  readonly setEmergencyFundConfig: (config: EmergencyFundConfig) => void;
  readonly setPlatformLimitsConfig: (config: PlatformLimitsConfig) => void;
  readonly togglePrivacyMode: () => void;
  readonly toggleHideEmptyCategories: () => void;
  readonly toggleTheme: () => void;
  readonly setTheme: (theme: UiPreferences['theme']) => void;
  readonly saveCurrentPortfolioLocally: (input: {
    readonly name: string;
    readonly autoSave: boolean;
  }) => SavedLocalPortfolio;
  readonly loadSavedPortfolio: (profileId: string) => SavedLocalPortfolio | null;
  readonly updateSavedPortfolioMeta: (
    profileId: string,
    patch: { readonly name?: string; readonly autoSave?: boolean },
  ) => SavedLocalPortfolio | null;
  readonly overwriteSavedPortfolioWithCurrent: (
    profileId: string,
  ) => SavedLocalPortfolio | null;
  readonly duplicateSavedPortfolio: (
    profileId: string,
  ) => SavedLocalPortfolio | null;
  readonly deleteSavedPortfolio: (profileId: string) => void;
  readonly exportPortfolioJson: () => void;
  readonly exportHoldingsCsv: () => void;
  readonly importPortfolioJson: (jsonText: string) => BackupParseResult;
  readonly loadDemoPortfolio: () => void;
  readonly resetPortfolio: () => void;
}

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

interface PortfolioProviderProps {
  readonly children: ReactNode;
  readonly repository?: PortfolioRepository;
  readonly savedRepository?: SavedPortfoliosRepository;
}

function buildExportDateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function slugifyExportName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function offsetDateKeyFromToday(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalTodayDateKey(d);
}

/**
 * Genera 12 checkpoints realistas a lo largo de 24 meses previos a la fase fuerte de inversión.
 */
function buildDemoCheckpoints(
  holdings: readonly PortfolioHolding[],
): PortfolioCheckpoint[] {
  const cashOnly = holdings.filter(
    (h) => CATEGORY_METADATA[h.category].group === 'cash',
  );
  const investments = holdings.filter(
    (h) => CATEGORY_METADATA[h.category].group === 'investment',
  );

  const stages: ReadonlyArray<{
    readonly daysAgo: number;
    readonly invCoverage: number;
    readonly cashFactor: number;
    readonly invFactor: number;
    readonly note: string;
  }> = [
    {
      daysAgo: 720,
      invCoverage: 0,
      cashFactor: 0.45,
      invFactor: 0,
      note: 'Inicio colchón de emergencia',
    },
    {
      daysAgo: 630,
      invCoverage: 0.2,
      cashFactor: 0.72,
      invFactor: 0.14,
      note: 'Primeras pruebas manuales',
    },
    {
      daysAgo: 540,
      invCoverage: 0.4,
      cashFactor: 0.85,
      invFactor: 0.25,
      note: 'Alta en fondos indexados + oro testimonial',
    },
    {
      daysAgo: 450,
      invCoverage: 0.65,
      cashFactor: 0.9,
      invFactor: 0.38,
      note: 'Aportación manual trimestral',
    },
    {
      daysAgo: 365,
      invCoverage: 0.85,
      cashFactor: 0.95,
      invFactor: 0.5,
      note: 'Cartera base casi completa',
    },
    {
      daysAgo: 275,
      invCoverage: 1,
      cashFactor: 0.92,
      invFactor: 0.63,
      note: 'Refuerzo manual 80/18/2',
    },
    {
      daysAgo: 210,
      invCoverage: 1,
      cashFactor: 0.96,
      invFactor: 0.59,
      note: 'Corrección temporal de mercado',
    },
    {
      daysAgo: 150,
      invCoverage: 1,
      cashFactor: 0.88,
      invFactor: 0.74,
      note: 'Compra manual aprovechando caída',
    },
    {
      daysAgo: 90,
      invCoverage: 1,
      cashFactor: 0.95,
      invFactor: 0.84,
      note: 'Aporte puntual pre-nómina fija',
    },
    {
      daysAgo: 5,
      invCoverage: 1,
      cashFactor: 0.98,
      invFactor: 0.96,
      note: 'Ajuste de liquidez',
    },
    {
      daysAgo: 2,
      invCoverage: 1,
      cashFactor: 0.99,
      invFactor: 0.985,
      note: 'Rebalanceo sin ventas',
    },
    {
      daysAgo: 0,
      invCoverage: 1,
      cashFactor: 1,
      invFactor: 1,
      note: 'Inicio Etapa 1 (Actual)',
    },
  ];

  let list: PortfolioCheckpoint[] = [];
  for (const stage of stages) {
    const invCount =
      stage.invCoverage <= 0
        ? 0
        : Math.max(1, Math.ceil(investments.length * stage.invCoverage));

    const scaledCash = cashOnly.map((h) => ({
      ...h,
      amountEur: Math.max(
        0,
        Math.round(h.amountEur * stage.cashFactor * 100) / 100,
      ),
    }));

    const scaledInv = investments.slice(0, invCount).map((h, idx) => {
      const wave = stage.daysAgo === 0 ? 1 : 1 + ((idx % 3) - 1) * 0.04;
      return {
        ...h,
        amountEur: Math.max(
          0,
          Math.round(h.amountEur * stage.invFactor * wave * 100) / 100,
        ),
      };
    });

    list = upsertDailyCheckpoint(list, [...scaledCash, ...scaledInv], {
      dateKey: offsetDateKeyFromToday(stage.daysAgo),
      note: stage.note,
    });
  }
  return list;
}

interface AssetFallbackSpec {
  readonly id: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly catalogProductId?: string;
  readonly ter?: number;
  readonly customAnnualReturnPct?: number;
}

function buildLineFromHoldingOrFallback(
  lineId: string,
  holding: PortfolioHolding | undefined,
  fallback: AssetFallbackSpec,
  amountEur: number,
): OperationAssetLine {
  if (holding) {
    return {
      id: lineId,
      assetId: holding.id,
      assetName: holding.name,
      category: holding.category,
      taxTreatment: holding.taxTreatment,
      ...(holding.catalogProductId
        ? { catalogProductId: holding.catalogProductId }
        : {}),
      amountEur,
      ...(typeof holding.expectedAnnualReturnPct === 'number'
        ? { customAnnualReturnPct: holding.expectedAnnualReturnPct }
        : {}),
      ...(typeof holding.ter === 'number' ? { ter: holding.ter } : {}),
    };
  }

  return {
    id: lineId,
    assetId: fallback.id,
    assetName: fallback.name,
    category: fallback.category,
    taxTreatment: CATEGORY_METADATA[fallback.category].defaultTaxTreatment,
    ...(fallback.catalogProductId
      ? { catalogProductId: fallback.catalogProductId }
      : {}),
    amountEur,
    ...(fallback.ter !== undefined ? { ter: fallback.ter } : {}),
    ...(fallback.customAnnualReturnPct !== undefined
      ? { customAnnualReturnPct: fallback.customAnnualReturnPct }
      : {}),
  };
}

function matchHoldingByIsinOrKeywords(
  holdings: readonly PortfolioHolding[],
  isins: readonly string[],
  keywords: readonly string[],
  fallbackCategory?: AssetCategoryId,
  excludeIds: ReadonlySet<string> = new Set(),
): PortfolioHolding | undefined {
  const pool = holdings.filter((h) => !excludeIds.has(h.id));
  const upperIsins = isins.map((i) => i.toUpperCase());

  const byIsin = pool.find(
    (h) => h.isin && upperIsins.includes(h.isin.toUpperCase()),
  );
  if (byIsin) return byIsin;

  const byKeyword = pool.find((h) => {
    const lower = h.name.toLowerCase();
    return keywords.some((kw) => lower.includes(kw));
  });
  if (byKeyword) return byKeyword;

  if (fallbackCategory) {
    return pool.find((h) => h.category === fallbackCategory);
  }
  return undefined;
}

/**
 * Plan Maestro por defecto (3 Etapas · 50 años) con FECHAS EXACTAS congeladas:
 * - Con el paso de los años, al añadir checkpoints te acercas a cada fecha en lugar de alejarse.
 * - Etapa 3 usa fin "Próxima operación" (∞) para continuar indefinidamente sin bloquear el horizonte.
 */
function buildMasterStrategyPlan(
  holdings: readonly PortfolioHolding[],
): SimulationPlan {
  const todayKey = getLocalTodayDateKey();
  const dateY20 = addYearsToDateKey(todayKey, 20);
  const dateY22 = addYearsToDateKey(todayKey, 22);
  const dateY25 = addYearsToDateKey(todayKey, 25);
  const dateY30 = addYearsToDateKey(todayKey, 30);

  const usedIds = new Set<string>();

  const acwiHolding = matchHoldingByIsinOrKeywords(
    holdings,
    ['IE0003P15332'],
    ['acwi', 'all-world', 'msci world'],
    'equity_funds',
    usedIds,
  );
  if (acwiHolding) usedIds.add(acwiHolding.id);

  const nasdaqHolding = matchHoldingByIsinOrKeywords(
    holdings,
    ['ES0165265002'],
    ['nasdaq'],
    'equity_funds',
    usedIds,
  );
  if (nasdaqHolding) usedIds.add(nasdaqHolding.id);

  const rfHolding = matchHoldingByIsinOrKeywords(
    holdings,
    ['IE00BH65QP47', 'IE00B18GC888', 'IE0007472990'],
    ['short-term', 'bond', 'renta fija'],
    'fixed_income_funds',
    usedIds,
  );
  if (rfHolding) usedIds.add(rfHolding.id);

  const goldHolding = matchHoldingByIsinOrKeywords(
    holdings,
    ['IE00B4ND3602', 'IE00B579F325', 'FR0013416716'],
    ['gold', 'oro'],
    'gold',
    usedIds,
  );
  if (goldHolding) usedIds.add(goldHolding.id);

  const btcHolding = matchHoldingByIsinOrKeywords(
    holdings,
    [],
    ['bitcoin', 'btc'],
    'crypto',
    usedIds,
  );
  if (btcHolding) usedIds.add(btcHolding.id);

  const remCashHolding = matchHoldingByIsinOrKeywords(
    holdings,
    [],
    ['trade republic', 'remunerada'],
    'remunerated_account',
  );

  const ACWI_FALLBACK: AssetFallbackSpec = {
    id: 'plan-acwi-imi',
    name: 'L&G MSCI ACWI IMI Equity Index Fund',
    category: 'equity_funds',
    catalogProductId: 'eq-msci-acwi-imi',
    ter: 0.16,
  };
  const NASDAQ_FALLBACK: AssetFallbackSpec = {
    id: 'plan-nasdaq-100',
    name: 'MyInvestor Nasdaq 100, FI',
    category: 'equity_funds',
    catalogProductId: 'eq-nasdaq-100',
    ter: 0.4,
  };
  const RF_FALLBACK: AssetFallbackSpec = {
    id: 'plan-vanguard-rf-st',
    name: 'Vanguard Global Short-Term Bond EUR Hedged',
    category: 'fixed_income_funds',
    catalogProductId: 'rf-global-short-term',
    ter: 0.15,
  };
  const GOLD_FALLBACK: AssetFallbackSpec = {
    id: 'plan-ishares-gold',
    name: 'iShares Physical Gold ETC',
    category: 'gold',
    catalogProductId: 'gold-physical-etc',
    ter: 0.12,
  };
  const BTC_FALLBACK: AssetFallbackSpec = {
    id: 'plan-bitcoin',
    name: 'Bitcoin (BTC)',
    category: 'crypto',
    catalogProductId: 'crypto-btc',
  };

  const remAccountRef: CashAccountRef = remCashHolding
    ? {
        accountId: remCashHolding.id,
        accountName: remCashHolding.name,
        category: 'remunerated_account',
        ...(typeof remCashHolding.expectedAnnualReturnPct === 'number'
          ? { customAnnualReturnPct: remCashHolding.expectedAnnualReturnPct }
          : {}),
      }
    : {
        accountId: SALARY_CASH_ID,
        accountName: SALARY_CASH_NAME,
        category: 'non_remunerated_account',
      };

  const operations: FutureOperation[] = [
    {
      id: 'master-op-stage1',
      name: 'Etapa 1 · Acumulación (80/18/2)',
      frequency: 'monthly',
      kind: 'buy',
      start: { mode: 'exact', exactDate: todayKey },
      end: { mode: 'exact', exactDate: dateY20 },
      adjustForInflation: true,
      lines: [
        buildLineFromHoldingOrFallback('m-l1-acwi', acwiHolding, ACWI_FALLBACK, 720),
        buildLineFromHoldingOrFallback('m-l1-ndq', nasdaqHolding, NASDAQ_FALLBACK, 162),
        buildLineFromHoldingOrFallback('m-l1-btc', btcHolding, BTC_FALLBACK, 18),
      ],
      notes: '80% MSCI ACWI IMI · 18% Nasdaq 100 · 2% Bitcoin (Oro 0% en Etapa 1)',
    },
    {
      id: 'master-op-stage2',
      name: 'Etapa 2 · Transición (50/40/10)',
      frequency: 'monthly',
      kind: 'buy',
      start: { mode: 'exact', exactDate: dateY20 },
      end: { mode: 'exact', exactDate: dateY30 },
      adjustForInflation: true,
      lines: [
        buildLineFromHoldingOrFallback('m-l2-rf', rfHolding, RF_FALLBACK, 450),
        buildLineFromHoldingOrFallback('m-l2-gold', goldHolding, GOLD_FALLBACK, 360),
        buildLineFromHoldingOrFallback('m-l2-acwi', acwiHolding, ACWI_FALLBACK, 90),
      ],
      notes: '50% Renta Fija Corto Plazo · 40% Oro Físico · 10% RV Global (sin BTC)',
    },
    {
      id: 'master-op-traspaso-ndq',
      name: 'Traspaso Nasdaq → ACWI',
      frequency: 'once',
      kind: 'transfer',
      start: { mode: 'exact', exactDate: dateY22 },
      adjustForInflation: false,
      taxOverride: 'auto',
      sourceAsset: buildLineFromHoldingOrFallback(
        'm-tr1-src',
        nasdaqHolding,
        NASDAQ_FALLBACK,
        25000,
      ),
      lines: [
        buildLineFromHoldingOrFallback(
          'm-tr1-dst',
          acwiHolding,
          ACWI_FALLBACK,
          25000,
        ),
      ],
      notes: 'Reducción programada de volatilidad tecnológica (traspaso exento entre fondos en España)',
    },
    {
      id: 'master-op-traspaso-rf',
      name: 'Escudo RF (ACWI → Bonos)',
      frequency: 'once',
      kind: 'transfer',
      start: { mode: 'exact', exactDate: dateY25 },
      adjustForInflation: false,
      taxOverride: 'auto',
      sourceAsset: buildLineFromHoldingOrFallback(
        'm-tr2-src',
        acwiHolding,
        ACWI_FALLBACK,
        60000,
      ),
      lines: [
        buildLineFromHoldingOrFallback(
          'm-tr2-dst',
          rfHolding,
          RF_FALLBACK,
          60000,
        ),
      ],
      notes: 'Construcción del cubo de 3–5 años de gastos en Renta Fija Corto Plazo',
    },
    {
      id: 'master-op-stage3',
      name: 'Etapa 3 · Jubilación (Retirada)',
      frequency: 'monthly',
      kind: 'sell',
      start: { mode: 'exact', exactDate: dateY30 },
      end: { mode: 'next_operation' },
      adjustForInflation: true,
      taxOverride: 'auto',
      sellAllocationMode: 'proportional',
      amountBasis: 'net',
      totalAmountEur: 1500,
      lines: [],
      cashAccount: remAccountRef,
      notes: 'Retirada mensual proporcional de 1.500 €/mes netos (+IPC) indefinida (∞)',
    },
  ];

  return {
    horizonYears: 50,
    taxConfig: { ...DEFAULT_TAX_CONFIG },
    cashflow: {
      monthlySalaryEur: 2500,
      periodView: 'monthly',
      expenses: [
        { id: 'exp-basic', name: 'Gastos básicos', monthlyAmountEur: 1000 },
        { id: 'exp-other', name: 'Otros gastos', monthlyAmountEur: 500 },
      ],
      salaryTracksInflation: true,
      expensesTrackInflation: true,
      salaryEndDate: dateY30,
      salaryEndYears: null,
      salaryRouting: remCashHolding
        ? [
            {
              id: 'master-route-rem',
              targetAccountId: remCashHolding.id,
              targetAccountName: remCashHolding.name,
              targetCategory: 'remunerated_account',
              percentOfSalary: 4,
              ...(typeof remCashHolding.expectedAnnualReturnPct === 'number'
                ? { customAnnualReturnPct: remCashHolding.expectedAnnualReturnPct }
                : {}),
            },
          ]
        : [],
    },
    operations,
  };
}

export function PortfolioProvider({
  children,
  repository = defaultPortfolioRepository,
  savedRepository = defaultSavedPortfoliosRepository,
}: PortfolioProviderProps) {
  const [state, dispatch] = useReducer(
    portfolioReducer,
    undefined,
    () => repository.load() ?? createEmptyPortfolioState(),
  );

  const [savedStore, setSavedStore] = useState<SavedPortfoliosStore>(() =>
    savedRepository.load(),
  );

  // Refs para evitar sobrescrituras al montar, cambiar de perfil, importar o cargar demo
  const lastSyncedStateRef = useRef<PortfolioState>(state);
  const skipNextAutoSaveRef = useRef(false);

  // Persistencia automática de la cartera activa en localStorage
  useEffect(() => {
    repository.save(state);
  }, [repository, state]);

  // Persistencia automática de la librería de carteras guardadas en localStorage
  useEffect(() => {
    savedRepository.save(savedStore);
  }, [savedRepository, savedStore]);

  // Autoguardado seguro sobre el perfil guardado activo (solo si tiene autoSave === true)
  useEffect(() => {
    if (lastSyncedStateRef.current === state) return;
    lastSyncedStateRef.current = state;

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    setSavedStore((prev) => {
      if (!prev.activeProfileId) return prev;
      const idx = prev.profiles.findIndex((p) => p.id === prev.activeProfileId);
      if (idx < 0) return prev;
      const current = prev.profiles[idx];
      if (!current.autoSave) return prev;

      const updated: SavedLocalPortfolio = {
        ...current,
        updatedAt: new Date().toISOString(),
        state: clonePortfolioState(state),
      };
      const nextProfiles = [...prev.profiles];
      nextProfiles[idx] = updated;
      return { ...prev, profiles: nextProfiles };
    });
  }, [state]);

  // Sincronización automática del modo oscuro/claro en <html>
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isDark = state.uiPreferences.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
  }, [state.uiPreferences.theme]);

  const checkpoints = useMemo<readonly PortfolioCheckpoint[]>(
    () => state.checkpoints ?? [],
    [state.checkpoints],
  );

  const checkpointStaleness = useMemo<CheckpointStalenessStatus>(
    () => evaluateCheckpointStaleness(checkpoints),
    [checkpoints],
  );

  const simulationPlan = useMemo<SimulationPlan>(() => {
    if (state.simulationPlan) return state.simulationPlan;
    if (state.holdings.length > 0) {
      return buildMasterStrategyPlan(state.holdings);
    }
    return DEFAULT_SIMULATION_PLAN;
  }, [state.holdings, state.simulationPlan]);

  const activeSavedPortfolio = useMemo<SavedLocalPortfolio | null>(() => {
    if (!savedStore.activeProfileId) return null;
    return (
      savedStore.profiles.find((p) => p.id === savedStore.activeProfileId) ??
      null
    );
  }, [savedStore]);

  const summary = useMemo(
    () => calculatePortfolioSummary(state.holdings),
    [state.holdings],
  );

  const platformExposures = useMemo(
    () => analyzePlatforms(state.holdings, state.platformLimitsConfig),
    [state.holdings, state.platformLimitsConfig],
  );

  const emergencyFundStatus = useMemo(
    () => calculateEmergencyFundStatus(state.holdings, state.emergencyFundConfig),
    [state.holdings, state.emergencyFundConfig],
  );

  const totalAlertsCount = useMemo(
    () => platformExposures.reduce((sum, p) => sum + p.alerts.length, 0),
    [platformExposures],
  );

  const addHolding = useCallback((input: NewHoldingInput) => {
    dispatch({ type: 'ADD_HOLDING', payload: input });
  }, []);

  const updateHolding = useCallback((id: string, patch: UpdateHoldingInput) => {
    dispatch({ type: 'UPDATE_HOLDING', payload: { id, patch } });
  }, []);

  const updateHoldingAmount = useCallback((id: string, amountEur: number) => {
    dispatch({ type: 'UPDATE_HOLDING_AMOUNT', payload: { id, amountEur } });
  }, []);

  const deleteHolding = useCallback((id: string) => {
    dispatch({ type: 'DELETE_HOLDING', payload: { id } });
  }, []);

  const addManualCheckpoint = useCallback(
    (input: {
      readonly date: string;
      readonly holdings: readonly CheckpointHoldingSnapshot[];
      readonly note?: string;
      readonly overwriteExisting?: boolean;
    }): CheckpointMutationResult => {
      const result = addManualCheckpointDomain(checkpoints, input);
      if (result.ok) {
        const latest = getLatestCheckpoint(result.checkpoints);
        dispatch({
          type: 'SET_CHECKPOINTS',
          payload: result.checkpoints,
          syncHoldingsWithLatest: latest?.id === result.checkpoint.id,
        });
      }
      return result;
    },
    [checkpoints],
  );

  const updateCheckpoint = useCallback(
    (
      checkpointId: string,
      patch: {
        readonly date?: string;
        readonly note?: string;
        readonly holdings?: readonly CheckpointHoldingSnapshot[];
      },
    ): CheckpointMutationResult => {
      const result = updateCheckpointDomain(checkpoints, checkpointId, patch);
      if (result.ok) {
        const latest = getLatestCheckpoint(result.checkpoints);
        dispatch({
          type: 'SET_CHECKPOINTS',
          payload: result.checkpoints,
          syncHoldingsWithLatest:
            Boolean(patch.holdings) && latest?.id === result.checkpoint.id,
        });
      }
      return result;
    },
    [checkpoints],
  );

  const deleteCheckpoint = useCallback(
    (checkpointId: string) => {
      const next = deleteCheckpointDomain(checkpoints, checkpointId);
      dispatch({ type: 'SET_CHECKPOINTS', payload: next });
    },
    [checkpoints],
  );

  const mergeCheckpoints = useCallback(
    (
      selectedIds: readonly string[],
      options?: {
        readonly keepDate?: 'latest' | 'earliest';
        readonly note?: string;
      },
    ): CheckpointMutationResult => {
      const result = mergeConsecutiveCheckpoints(
        checkpoints,
        selectedIds,
        options,
      );
      if (result.ok) {
        dispatch({ type: 'SET_CHECKPOINTS', payload: result.checkpoints });
      }
      return result;
    },
    [checkpoints],
  );

  const setSimulationPlan = useCallback((plan: SimulationPlan) => {
    const minReq = computeMinRequiredHorizonYears(plan.operations);
    const clampedHorizon = Math.max(
      minReq,
      Math.min(MAX_HORIZON_YEARS, Math.round(plan.horizonYears)),
    );
    dispatch({
      type: 'SET_SIMULATION_PLAN',
      payload: { ...plan, horizonYears: clampedHorizon },
    });
  }, []);

  const setCashflowConfig = useCallback(
    (cashflow: CashflowConfig) => {
      dispatch({
        type: 'SET_SIMULATION_PLAN',
        payload: { ...simulationPlan, cashflow },
      });
    },
    [simulationPlan],
  );

  const setTaxConfig = useCallback(
    (taxConfig: TaxConfig) => {
      dispatch({
        type: 'SET_SIMULATION_PLAN',
        payload: { ...simulationPlan, taxConfig },
      });
    },
    [simulationPlan],
  );

  const setSimulationHorizonYears = useCallback(
    (years: number) => {
      const minReq = computeMinRequiredHorizonYears(simulationPlan.operations);
      const clamped = Math.max(
        MIN_HORIZON_YEARS,
        minReq,
        Math.min(MAX_HORIZON_YEARS, Math.round(years)),
      );
      dispatch({
        type: 'SET_SIMULATION_PLAN',
        payload: { ...simulationPlan, horizonYears: clamped },
      });
    },
    [simulationPlan],
  );

  const addFutureOperation = useCallback(
    (operation: FutureOperation) => {
      const nextOps = [...simulationPlan.operations, operation];
      const minReq = computeMinRequiredHorizonYears(nextOps);
      dispatch({
        type: 'SET_SIMULATION_PLAN',
        payload: {
          ...simulationPlan,
          operations: nextOps,
          horizonYears: Math.max(simulationPlan.horizonYears, minReq),
        },
      });
    },
    [simulationPlan],
  );

  const updateFutureOperation = useCallback(
    (operationId: string, operation: FutureOperation) => {
      const nextOps = simulationPlan.operations.map((op) =>
        op.id === operationId ? operation : op,
      );
      const minReq = computeMinRequiredHorizonYears(nextOps);
      dispatch({
        type: 'SET_SIMULATION_PLAN',
        payload: {
          ...simulationPlan,
          operations: nextOps,
          horizonYears: Math.max(simulationPlan.horizonYears, minReq),
        },
      });
    },
    [simulationPlan],
  );

  const deleteFutureOperation = useCallback(
    (operationId: string) => {
      const nextOps = simulationPlan.operations.filter(
        (op) => op.id !== operationId,
      );
      dispatch({
        type: 'SET_SIMULATION_PLAN',
        payload: {
          ...simulationPlan,
          operations: nextOps,
        },
      });
    },
    [simulationPlan],
  );

  const setRebalanceConfig = useCallback((config: RebalanceConfig) => {
    dispatch({ type: 'SET_REBALANCE_CONFIG', payload: config });
  }, []);

  const setEmergencyFundConfig = useCallback((config: EmergencyFundConfig) => {
    dispatch({ type: 'SET_EMERGENCY_FUND_CONFIG', payload: config });
  }, []);

  const setPlatformLimitsConfig = useCallback(
    (config: PlatformLimitsConfig) => {
      dispatch({ type: 'SET_PLATFORM_LIMITS_CONFIG', payload: config });
    },
    [],
  );

  const togglePrivacyMode = useCallback(() => {
    dispatch({ type: 'TOGGLE_PRIVACY_MODE' });
  }, []);

  const toggleHideEmptyCategories = useCallback(() => {
    dispatch({ type: 'TOGGLE_HIDE_EMPTY_CATEGORIES' });
  }, []);

  const toggleTheme = useCallback(() => {
    dispatch({ type: 'TOGGLE_THEME' });
  }, []);

  const setTheme = useCallback((theme: UiPreferences['theme']) => {
    dispatch({ type: 'SET_THEME', payload: theme });
  }, []);

  // =========================================================================
  // GESTIÓN DE CARTERAS GUARDADAS EN LOCAL (con autoguardado y duplicado)
  // =========================================================================

  const saveCurrentPortfolioLocally = useCallback(
    (input: {
      readonly name: string;
      readonly autoSave: boolean;
    }): SavedLocalPortfolio => {
      const nowIso = new Date().toISOString();
      const snapshotState = clonePortfolioState({
        ...state,
        simulationPlan,
      });
      const created: SavedLocalPortfolio = {
        id: generateSavedPortfolioId(),
        name: input.name.trim().slice(0, 60) || 'Mi cartera',
        autoSave: Boolean(input.autoSave),
        createdAt: nowIso,
        updatedAt: nowIso,
        state: snapshotState,
      };

      setSavedStore((prev) => ({
        activeProfileId: created.id,
        profiles: [created, ...prev.profiles],
      }));
      return created;
    },
    [simulationPlan, state],
  );

  const loadSavedPortfolio = useCallback(
    (profileId: string): SavedLocalPortfolio | null => {
      const found = savedStore.profiles.find((p) => p.id === profileId);
      if (!found) return null;

      skipNextAutoSaveRef.current = true;
      setSavedStore((prev) => ({
        ...prev,
        activeProfileId: found.id,
      }));
      dispatch({
        type: 'REPLACE_STATE',
        payload: {
          ...clonePortfolioState(found.state),
          uiPreferences: state.uiPreferences,
        },
      });
      return found;
    },
    [savedStore.profiles, state.uiPreferences],
  );

  const updateSavedPortfolioMeta = useCallback(
    (
      profileId: string,
      patch: { readonly name?: string; readonly autoSave?: boolean },
    ): SavedLocalPortfolio | null => {
      const existing = savedStore.profiles.find((p) => p.id === profileId);
      if (!existing) return null;

      const nextName =
        patch.name !== undefined && patch.name.trim()
          ? patch.name.trim().slice(0, 60)
          : existing.name;
      const nextAutoSave =
        patch.autoSave !== undefined ? Boolean(patch.autoSave) : existing.autoSave;

      const isActiveEnablingAutoSave =
        savedStore.activeProfileId === profileId &&
        nextAutoSave &&
        !existing.autoSave;

      const updated: SavedLocalPortfolio = {
        ...existing,
        name: nextName,
        autoSave: nextAutoSave,
        ...(isActiveEnablingAutoSave
          ? {
              updatedAt: new Date().toISOString(),
              state: clonePortfolioState({ ...state, simulationPlan }),
            }
          : {}),
      };

      setSavedStore((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === profileId ? updated : p)),
      }));
      return updated;
    },
    [savedStore.activeProfileId, savedStore.profiles, simulationPlan, state],
  );

  const overwriteSavedPortfolioWithCurrent = useCallback(
    (profileId: string): SavedLocalPortfolio | null => {
      const existing = savedStore.profiles.find((p) => p.id === profileId);
      if (!existing) return null;

      const updated: SavedLocalPortfolio = {
        ...existing,
        updatedAt: new Date().toISOString(),
        state: clonePortfolioState({ ...state, simulationPlan }),
      };

      setSavedStore((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === profileId ? updated : p)),
      }));
      return updated;
    },
    [savedStore.profiles, simulationPlan, state],
  );

  const duplicateSavedPortfolio = useCallback(
    (profileId: string): SavedLocalPortfolio | null => {
      const source = savedStore.profiles.find((p) => p.id === profileId);
      if (!source) return null;

      const nowIso = new Date().toISOString();
      const copyName = buildDuplicateName(
        source.name,
        savedStore.profiles.map((p) => p.name),
      );
      // Los duplicados nacen con autoguardado desactivado para experimentar con seguridad
      const copy: SavedLocalPortfolio = {
        id: generateSavedPortfolioId(),
        name: copyName,
        autoSave: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        state: clonePortfolioState(source.state),
      };

      setSavedStore((prev) => {
        const idx = prev.profiles.findIndex((p) => p.id === profileId);
        if (idx < 0) return prev;
        const nextProfiles = [...prev.profiles];
        nextProfiles.splice(idx + 1, 0, copy);
        return { ...prev, profiles: nextProfiles };
      });
      return copy;
    },
    [savedStore.profiles],
  );

  const deleteSavedPortfolio = useCallback((profileId: string) => {
    setSavedStore((prev) => ({
      activeProfileId:
        prev.activeProfileId === profileId ? null : prev.activeProfileId,
      profiles: prev.profiles.filter((p) => p.id !== profileId),
    }));
  }, []);

  // =========================================================================
  // EXPORTACIÓN / IMPORTACIÓN / DEMO / RESET
  // =========================================================================

  const exportPortfolioJson = useCallback(() => {
    const content = serializePortfolioToJson({ ...state, simulationPlan });
    const slug = activeSavedPortfolio
      ? `-${slugifyExportName(activeSavedPortfolio.name)}`
      : '';
    triggerFileDownload(
      content,
      `patrimonio-backup${slug}-${buildExportDateStamp()}.json`,
      'application/json;charset=utf-8',
    );
  }, [activeSavedPortfolio, simulationPlan, state]);

  const exportHoldingsCsv = useCallback(() => {
    const content = serializeHoldingsToCsv(state.holdings);
    const slug = activeSavedPortfolio
      ? `-${slugifyExportName(activeSavedPortfolio.name)}`
      : '';
    triggerFileDownload(
      content,
      `patrimonio-cartera${slug}-${buildExportDateStamp()}.csv`,
      'text/csv;charset=utf-8',
    );
  }, [activeSavedPortfolio, state.holdings]);

  const importPortfolioJson = useCallback(
    (jsonText: string): BackupParseResult => {
      const result = parsePortfolioFromJson(jsonText);
      if (result.ok) {
        // Desvincula cualquier perfil guardado activo para no sobrescribirlo al importar otro JSON
        skipNextAutoSaveRef.current = true;
        setSavedStore((prev) => ({ ...prev, activeProfileId: null }));
        dispatch({ type: 'REPLACE_STATE', payload: result.state });
      }
      return result;
    },
    [],
  );

  const loadDemoPortfolio = useCallback(() => {
    const demo = createDemoPortfolioState();
    skipNextAutoSaveRef.current = true;
    setSavedStore((prev) => ({ ...prev, activeProfileId: null }));
    dispatch({
      type: 'REPLACE_STATE',
      payload: {
        ...demo,
        checkpoints: buildDemoCheckpoints(demo.holdings),
        simulationPlan: buildMasterStrategyPlan(demo.holdings),
        uiPreferences: state.uiPreferences,
      },
    });
  }, [state.uiPreferences]);

  const resetPortfolio = useCallback(() => {
    const empty = createEmptyPortfolioState();
    skipNextAutoSaveRef.current = true;
    setSavedStore((prev) => ({ ...prev, activeProfileId: null }));
    dispatch({
      type: 'REPLACE_STATE',
      payload: {
        ...empty,
        checkpoints: [],
        simulationPlan: DEFAULT_SIMULATION_PLAN,
        uiPreferences: state.uiPreferences,
      },
    });
  }, [state.uiPreferences]);

  const value = useMemo<PortfolioContextValue>(
    () => ({
      state,
      checkpoints,
      checkpointStaleness,
      simulationPlan,
      summary,
      platformExposures,
      emergencyFundStatus,
      totalAlertsCount,
      savedPortfolios: savedStore.profiles,
      activeSavedPortfolioId: savedStore.activeProfileId,
      activeSavedPortfolio,
      addHolding,
      updateHolding,
      updateHoldingAmount,
      deleteHolding,
      addManualCheckpoint,
      updateCheckpoint,
      deleteCheckpoint,
      mergeCheckpoints,
      setSimulationPlan,
      setCashflowConfig,
      setTaxConfig,
      setSimulationHorizonYears,
      addFutureOperation,
      updateFutureOperation,
      deleteFutureOperation,
      setRebalanceConfig,
      setEmergencyFundConfig,
      setPlatformLimitsConfig,
      togglePrivacyMode,
      toggleHideEmptyCategories,
      toggleTheme,
      setTheme,
      saveCurrentPortfolioLocally,
      loadSavedPortfolio,
      updateSavedPortfolioMeta,
      overwriteSavedPortfolioWithCurrent,
      duplicateSavedPortfolio,
      deleteSavedPortfolio,
      exportPortfolioJson,
      exportHoldingsCsv,
      importPortfolioJson,
      loadDemoPortfolio,
      resetPortfolio,
    }),
    [
      state,
      checkpoints,
      checkpointStaleness,
      simulationPlan,
      summary,
      platformExposures,
      emergencyFundStatus,
      totalAlertsCount,
      savedStore.profiles,
      savedStore.activeProfileId,
      activeSavedPortfolio,
      addHolding,
      updateHolding,
      updateHoldingAmount,
      deleteHolding,
      addManualCheckpoint,
      updateCheckpoint,
      deleteCheckpoint,
      mergeCheckpoints,
      setSimulationPlan,
      setCashflowConfig,
      setTaxConfig,
      setSimulationHorizonYears,
      addFutureOperation,
      updateFutureOperation,
      deleteFutureOperation,
      setRebalanceConfig,
      setEmergencyFundConfig,
      setPlatformLimitsConfig,
      togglePrivacyMode,
      toggleHideEmptyCategories,
      toggleTheme,
      setTheme,
      saveCurrentPortfolioLocally,
      loadSavedPortfolio,
      updateSavedPortfolioMeta,
      overwriteSavedPortfolioWithCurrent,
      duplicateSavedPortfolio,
      deleteSavedPortfolio,
      exportPortfolioJson,
      exportHoldingsCsv,
      importPortfolioJson,
      loadDemoPortfolio,
      resetPortfolio,
    ],
  );

  return (
    <PortfolioContext.Provider value={value}>
      {children}
    </PortfolioContext.Provider>
  );
}

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) {
    throw new Error('usePortfolio debe utilizarse dentro de un PortfolioProvider.');
  }
  return ctx;
}