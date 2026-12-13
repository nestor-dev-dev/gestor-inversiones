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
import {
  CATEGORY_METADATA,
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
  type CashflowConfig,
  type FutureOperation,
  type OperationAssetLine,
  type SimulationPlan,
} from '../domain/models/simulation';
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
import { computeMinRequiredHorizonYears } from '../domain/services/simulationEngine';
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
  readonly simulationPlan: SimulationPlan;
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
  readonly setSimulationPlan: (plan: SimulationPlan) => void;
  readonly setCashflowConfig: (cashflow: CashflowConfig) => void;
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
      const wave = stage.daysAgo === 0 ? 1 : 1 + ((idx % 3) - 1) * 0.04;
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

function toOpLine(
  id: string,
  h: PortfolioHolding,
  amountEur: number,
): OperationAssetLine {
  return {
    id,
    assetId: h.id,
    assetName: h.name,
    category: h.category,
    ...(h.catalogProductId ? { catalogProductId: h.catalogProductId } : {}),
    amountEur,
    ...(typeof h.expectedAnnualReturnPct === 'number'
      ? { customAnnualReturnPct: h.expectedAnnualReturnPct }
      : {}),
    ...(typeof h.ter === 'number' ? { ter: h.ter } : {}),
  };
}

/**
 * Genera un plan de simulación completo para la demo:
 * - Sueldo 2.400 €/mes, Gastos básicos 950 € + Otros gastos 350 € (Invertible: 1.100 €/mes)
 * - 4 operaciones que muestran multi-activo, solape simultáneo en Gantt, encadenado +10a y degradado en ventas.
 */
function buildDemoSimulationPlan(
  holdings: readonly PortfolioHolding[],
): SimulationPlan {
  const investments = holdings.filter(
    (h) => CATEGORY_METADATA[h.category].group === 'investment',
  );
  const remCash = holdings.find((h) => h.category === 'remunerated_account');

  const top1 = investments[0];
  const top2 = investments[1] ?? top1;
  const top3 = investments[2] ?? top2;

  const operations: FutureOperation[] = [];

  if (top1) {
    // 1. Aportación mensual multi-activo (años 0 -> 10): 600 €/mes (deja 500 €/mes en Efectivo)
    const phase1Lines: OperationAssetLine[] = [
      toOpLine('demo-l-1a', top1, 350),
      ...(top2 && top2.id !== top1.id ? [toOpLine('demo-l-1b', top2, 150)] : []),
      ...(top3 && top3.id !== top1.id && top3.id !== top2?.id
        ? [toOpLine('demo-l-1c', top3, 100)]
        : []),
    ];

    operations.push({
      id: 'demo-op-buy-1',
      name: 'Aportación mensual · Fase 1',
      frequency: 'monthly',
      kind: 'buy',
      start: { mode: 'relative_years', relativeYears: 0 },
      end: { mode: 'relative_years', relativeYears: 10 },
      adjustForInflation: true,
      lines: phase1Lines,
      notes: 'Compra periódica multi-activo reservando colchón en efectivo',
    });

    // 2. Gasto puntual simultáneo (año 5) -> demuestra carriles paralelos en el Gantt
    operations.push({
      id: 'demo-op-car',
      name: 'Compra coche (Gasto único)',
      frequency: 'once',
      kind: 'expense',
      start: { mode: 'relative_years', relativeYears: 5 },
      adjustForInflation: true,
      lines: [],
      expenseAmountEur: 12000,
      cashAccount: {
        accountId: SALARY_CASH_ID,
        accountName: SALARY_CASH_NAME,
        category: 'non_remunerated_account',
      },
      notes: 'Financiado con el efectivo acumulado del sueldo',
    });

    // 3. Fase intensiva (años 10 -> Próxima operación, que se cierra automáticamente en el año 20)
    const phase2Lines: OperationAssetLine[] = [
      toOpLine('demo-l-3a', top1, 550),
      ...(top2 && top2.id !== top1.id ? [toOpLine('demo-l-3b', top2, 250)] : []),
      ...(top3 && top3.id !== top1.id && top3.id !== top2?.id
        ? [toOpLine('demo-l-3c', top3, 150)]
        : []),
    ];

    operations.push({
      id: 'demo-op-buy-2',
      name: 'Aportación intensiva · Fase 2',
      frequency: 'monthly',
      kind: 'buy',
      start: { mode: 'relative_years', relativeYears: 10 },
      end: { mode: 'next_operation' },
      adjustForInflation: true,
      lines: phase2Lines,
      notes: 'Escala la aportación hasta empezar a retirar en jubilación',
    });

    // 4. Retirada mensual (encadenada a la anterior -> arranca en +10a = año 20, hasta año 50)
    const sellLines: OperationAssetLine[] = [
      toOpLine('demo-l-4a', top1, 900),
      ...(top2 && top2.id !== top1.id ? [toOpLine('demo-l-4b', top2, 500)] : []),
    ];

    operations.push({
      id: 'demo-op-retire',
      name: 'Vivir de rentas (Retirada)',
      frequency: 'monthly',
      kind: 'sell',
      start: { mode: 'last_operation' },
      end: { mode: 'relative_years', relativeYears: 50 },
      adjustForInflation: true,
      lines: sellLines,
      cashAccount: remCash
        ? {
            accountId: remCash.id,
            accountName: remCash.name,
            category: 'remunerated_account',
            ...(typeof remCash.expectedAnnualReturnPct === 'number'
              ? { customAnnualReturnPct: remCash.expectedAnnualReturnPct }
              : {}),
          }
        : {
            accountId: SALARY_CASH_ID,
            accountName: SALARY_CASH_NAME,
            category: 'non_remunerated_account',
          },
      notes: 'Traspaso mensual desde inversiones hacia liquidez',
    });
  }

  return {
    horizonYears: 50,
    cashflow: {
      monthlySalaryEur: 2400,
      periodView: 'monthly',
      expenses: [
        { id: 'exp-basic', name: 'Gastos básicos', monthlyAmountEur: 950 },
        { id: 'exp-other', name: 'Otros gastos', monthlyAmountEur: 350 },
      ],
      salaryTracksInflation: true,
      expensesTrackInflation: true,
      salaryRouting: remCash
        ? [
            {
              id: 'demo-route-rem',
              targetAccountId: remCash.id,
              targetAccountName: remCash.name,
              targetCategory: 'remunerated_account',
              percentOfSalary: 5,
              ...(typeof remCash.expectedAnnualReturnPct === 'number'
                ? { customAnnualReturnPct: remCash.expectedAnnualReturnPct }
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

  const simulationPlan = useMemo<SimulationPlan>(
    () => state.simulationPlan ?? DEFAULT_SIMULATION_PLAN,
    [state.simulationPlan],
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
        simulationPlan: buildDemoSimulationPlan(demo.holdings),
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
        simulationPlan: DEFAULT_SIMULATION_PLAN,
        uiPreferences: state.uiPreferences,
      },
    });
  }, [state.uiPreferences]);

  const value = useMemo<PortfolioContextValue>(
    () => ({
      state,
      checkpoints,
      simulationPlan,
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
      setSimulationPlan,
      setCashflowConfig,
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
      exportPortfolioJson,
      exportHoldingsCsv,
      importPortfolioJson,
      loadDemoPortfolio,
      resetPortfolio,
    }),
    [
      state,
      checkpoints,
      simulationPlan,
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
      setSimulationPlan,
      setCashflowConfig,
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