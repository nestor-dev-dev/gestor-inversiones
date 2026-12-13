import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type ReactNode,
} from 'react';
import {
  createDemoPortfolioState,
  createEmptyPortfolioState,
} from '../data/seedPortfolio';
import type { PortfolioHolding } from '../domain/models/asset';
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
  addManualCheckpoint as addManualCheckpointDomain,
  deleteCheckpoint as deleteCheckpointDomain,
  getLocalTodayDateKey,
  mergeConsecutiveCheckpoints,
  updateCheckpoint as updateCheckpointDomain,
  upsertDailyCheckpoint,
} from '../domain/services/checkpointService';
import {
  analyzePlatforms,
  calculateEmergencyFundStatus,
} from '../domain/services/platformAnalyzer';
import { calculatePortfolioSummary } from '../domain/services/portfolioCalculator';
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
  portfolioReducer,
  type NewHoldingInput,
  type UpdateHoldingInput,
} from './portfolioReducer';

export interface PortfolioContextValue {
  readonly state: PortfolioState;
  readonly checkpoints: readonly PortfolioCheckpoint[];
  readonly summary: PortfolioSummary;
  readonly platformExposures: readonly PlatformExposure[];
  readonly emergencyFundStatus: EmergencyFundStatus;
  readonly totalAlertsCount: number;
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
  readonly setRebalanceConfig: (config: RebalanceConfig) => void;
  readonly setEmergencyFundConfig: (config: EmergencyFundConfig) => void;
  readonly setPlatformLimitsConfig: (config: PlatformLimitsConfig) => void;
  readonly togglePrivacyMode: () => void;
  readonly toggleHideEmptyCategories: () => void;
  readonly toggleTheme: () => void;
  readonly setTheme: (theme: UiPreferences['theme']) => void;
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
}

function buildExportDateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function offsetDateKeyFromToday(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalTodayDateKey(d);
}

/**
 * Genera 11 checkpoints realistas a lo largo de 18 meses (con incorporación progresiva
 * de activos, una ligera corrección intermedia y 3 cambios seguidos al final para probar fusión).
 */
function buildDemoCheckpoints(
  holdings: readonly PortfolioHolding[],
): PortfolioCheckpoint[] {
  const stages: ReadonlyArray<{
    readonly daysAgo: number;
    readonly coverage: number;
    readonly factor: number;
    readonly note: string;
  }> = [
    { daysAgo: 540, coverage: 0.4, factor: 0.34, note: 'Inicio de cartera demo' },
    { daysAgo: 450, coverage: 0.55, factor: 0.45, note: 'Primera aportación trimestral' },
    { daysAgo: 365, coverage: 0.7, factor: 0.56, note: 'Incorporación de renta fija y oro' },
    { daysAgo: 275, coverage: 0.85, factor: 0.64, note: 'Aporte + diversificación' },
    { daysAgo: 210, coverage: 0.9, factor: 0.61, note: 'Corrección temporal de mercado' },
    { daysAgo: 150, coverage: 1, factor: 0.74, note: 'Cartera completa + compra en caída' },
    { daysAgo: 90, coverage: 1, factor: 0.83, note: 'Aportación trimestral' },
    { daysAgo: 45, coverage: 1, factor: 0.9, note: 'Aporte mensual' },
    { daysAgo: 5, coverage: 1, factor: 0.96, note: 'Ajuste de liquidez' },
    { daysAgo: 2, coverage: 1, factor: 0.985, note: 'Rebalanceo parcial' },
    { daysAgo: 0, coverage: 1, factor: 1, note: 'Estado actual' },
  ];

  let list: PortfolioCheckpoint[] = [];
  for (const stage of stages) {
    const activeCount = Math.max(1, Math.ceil(holdings.length * stage.coverage));
    const subset = holdings.slice(0, activeCount).map((h, idx) => {
      // Pequeña variación determinista por activo para que las curvas no sean copias paralelas
      const wave = stage.daysAgo === 0 ? 1 : 1 + (((idx % 3) - 1) * 0.04);
      const amount = Math.max(
        0,
        Math.round(h.amountEur * stage.factor * wave * 100) / 100,
      );
      return { ...h, amountEur: amount };
    });

    list = upsertDailyCheckpoint(list, subset, {
      dateKey: offsetDateKeyFromToday(stage.daysAgo),
      note: stage.note,
    });
  }
  return list;
}

export function PortfolioProvider({
  children,
  repository = defaultPortfolioRepository,
}: PortfolioProviderProps) {
  const [state, dispatch] = useReducer(
    portfolioReducer,
    undefined,
    () => repository.load() ?? createEmptyPortfolioState(),
  );

  // Persistencia automática en localStorage ante cualquier cambio
  useEffect(() => {
    repository.save(state);
  }, [repository, state]);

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
        dispatch({ type: 'SET_CHECKPOINTS', payload: result.checkpoints });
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
        dispatch({ type: 'SET_CHECKPOINTS', payload: result.checkpoints });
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

  const exportPortfolioJson = useCallback(() => {
    const content = serializePortfolioToJson(state);
    triggerFileDownload(
      content,
      `patrimonio-backup-${buildExportDateStamp()}.json`,
      'application/json;charset=utf-8',
    );
  }, [state]);

  const exportHoldingsCsv = useCallback(() => {
    const content = serializeHoldingsToCsv(state.holdings);
    triggerFileDownload(
      content,
      `patrimonio-cartera-${buildExportDateStamp()}.csv`,
      'text/csv;charset=utf-8',
    );
  }, [state.holdings]);

  const importPortfolioJson = useCallback(
    (jsonText: string): BackupParseResult => {
      const result = parsePortfolioFromJson(jsonText);
      if (result.ok) {
        dispatch({ type: 'REPLACE_STATE', payload: result.state });
      }
      return result;
    },
    [],
  );

  const loadDemoPortfolio = useCallback(() => {
    const demo = createDemoPortfolioState();
    dispatch({
      type: 'REPLACE_STATE',
      payload: {
        ...demo,
        checkpoints: buildDemoCheckpoints(demo.holdings),
        uiPreferences: state.uiPreferences,
      },
    });
  }, [state.uiPreferences]);

  const resetPortfolio = useCallback(() => {
    const empty = createEmptyPortfolioState();
    dispatch({
      type: 'REPLACE_STATE',
      payload: {
        ...empty,
        checkpoints: [],
        uiPreferences: state.uiPreferences,
      },
    });
  }, [state.uiPreferences]);

  const value = useMemo<PortfolioContextValue>(
    () => ({
      state,
      checkpoints,
      summary,
      platformExposures,
      emergencyFundStatus,
      totalAlertsCount,
      addHolding,
      updateHolding,
      updateHoldingAmount,
      deleteHolding,
      addManualCheckpoint,
      updateCheckpoint,
      deleteCheckpoint,
      mergeCheckpoints,
      setRebalanceConfig,
      setEmergencyFundConfig,
      setPlatformLimitsConfig,
      togglePrivacyMode,
      toggleHideEmptyCategories,
      toggleTheme,
      setTheme,
      exportPortfolioJson,
      exportHoldingsCsv,
      importPortfolioJson,
      loadDemoPortfolio,
      resetPortfolio,
    }),
    [
      state,
      checkpoints,
      summary,
      platformExposures,
      emergencyFundStatus,
      totalAlertsCount,
      addHolding,
      updateHolding,
      updateHoldingAmount,
      deleteHolding,
      addManualCheckpoint,
      updateCheckpoint,
      deleteCheckpoint,
      mergeCheckpoints,
      setRebalanceConfig,
      setEmergencyFundConfig,
      setPlatformLimitsConfig,
      togglePrivacyMode,
      toggleHideEmptyCategories,
      toggleTheme,
      setTheme,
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