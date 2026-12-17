import type { PortfolioHolding } from '../domain/models/asset';
import type { PortfolioCheckpoint } from '../domain/models/checkpoint';
import type {
  EmergencyFundConfig,
  PlatformLimitsConfig,
  PortfolioState,
  RebalanceConfig,
  UiPreferences,
} from '../domain/models/portfolio';
import type { SimulationPlan } from '../domain/models/simulation';
import {
  getLatestCheckpoint,
  getLocalTodayDateKey,
  upsertDailyCheckpoint,
} from '../domain/services/checkpointService';

export type NewHoldingInput = Omit<PortfolioHolding, 'id' | 'updatedAt'> & {
  readonly id?: string;
};

export type UpdateHoldingInput = Partial<
  Omit<PortfolioHolding, 'id' | 'updatedAt'>
>;

export type PortfolioAction =
  | { readonly type: 'ADD_HOLDING'; readonly payload: NewHoldingInput }
  | {
      readonly type: 'UPDATE_HOLDING';
      readonly payload: { readonly id: string; readonly patch: UpdateHoldingInput };
    }
  | {
      readonly type: 'UPDATE_HOLDING_AMOUNT';
      readonly payload: { readonly id: string; readonly amountEur: number };
    }
  | { readonly type: 'DELETE_HOLDING'; readonly payload: { readonly id: string } }
  | {
      readonly type: 'SET_CHECKPOINTS';
      readonly payload: readonly PortfolioCheckpoint[];
      readonly syncHoldingsWithLatest?: boolean;
    }
  | {
      readonly type: 'SET_SIMULATION_PLAN';
      readonly payload: SimulationPlan;
    }
  | { readonly type: 'SET_REBALANCE_CONFIG'; readonly payload: RebalanceConfig }
  | {
      readonly type: 'SET_EMERGENCY_FUND_CONFIG';
      readonly payload: EmergencyFundConfig;
    }
  | {
      readonly type: 'SET_PLATFORM_LIMITS_CONFIG';
      readonly payload: PlatformLimitsConfig;
    }
  | { readonly type: 'TOGGLE_PRIVACY_MODE' }
  | { readonly type: 'TOGGLE_HIDE_EMPTY_CATEGORIES' }
  | { readonly type: 'SET_THEME'; readonly payload: UiPreferences['theme'] }
  | { readonly type: 'TOGGLE_THEME' }
  | { readonly type: 'REPLACE_STATE'; readonly payload: PortfolioState };

export function generateHoldingId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `h-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeAmount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeOptionalReturnPct(value?: number): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const clamped = Math.max(-100, Math.min(1000, value));
  return Math.round((clamped + Number.EPSILON) * 100) / 100;
}

function sanitizeOptionalSpreadPct(value?: number): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const clamped = Math.max(0, Math.min(25, value));
  return Math.round((clamped + Number.EPSILON) * 100) / 100;
}

/**
 * Mantiene los checkpoints sincronizados tras cualquier cambio en las posiciones:
 * - Si la cartera venía de un día anterior sin checkpoints, conserva primero ese estado previo.
 * - Agrupa todas las modificaciones del día actual en un único checkpoint de hoy.
 */
function syncCheckpointsWithHoldings(
  state: PortfolioState,
  nextHoldings: readonly PortfolioHolding[],
  nowIso: string,
): PortfolioCheckpoint[] {
  const todayKey = getLocalTodayDateKey();
  let baseCheckpoints: readonly PortfolioCheckpoint[] = state.checkpoints ?? [];

  if (baseCheckpoints.length === 0 && state.holdings.length > 0) {
    const parsedPrevMs = Date.parse(state.lastUpdatedAt);
    if (Number.isFinite(parsedPrevMs)) {
      const prevDateKey = getLocalTodayDateKey(new Date(parsedPrevMs));
      if (prevDateKey < todayKey) {
        baseCheckpoints = upsertDailyCheckpoint([], state.holdings, {
          dateKey: prevDateKey,
          nowIso: state.lastUpdatedAt,
        });
      }
    }
  }

  return upsertDailyCheckpoint(baseCheckpoints, nextHoldings, {
    dateKey: todayKey,
    nowIso,
  });
}

/**
 * Cuando el usuario introduce o edita el checkpoint más reciente, actualiza también los saldos
 * de la cartera viva para mantener coherencia 100% entre Cartera y Hoy.
 */
function syncHoldingsFromLatestCheckpoint(
  holdings: readonly PortfolioHolding[],
  checkpoints: readonly PortfolioCheckpoint[],
  nowIso: string,
): readonly PortfolioHolding[] {
  const latest = getLatestCheckpoint(checkpoints);
  if (!latest) return holdings;

  return holdings.map((h) => {
    const snap =
      latest.holdings.find((s) => s.holdingId === h.id) ??
      latest.holdings.find(
        (s) => s.category === h.category && s.name === h.name,
      );
    if (!snap) return h;

    const nextAmount = sanitizeAmount(snap.amountEur);
    if (nextAmount === h.amountEur) return h;
    return {
      ...h,
      amountEur: nextAmount,
      updatedAt: nowIso,
    };
  });
}

/**
 * Reducer puro e inmutable para todas las mutaciones de la cartera.
 */
export function portfolioReducer(
  state: PortfolioState,
  action: PortfolioAction,
): PortfolioState {
  const now = new Date().toISOString();

  switch (action.type) {
    case 'ADD_HOLDING': {
      const newHolding: PortfolioHolding = {
        ...action.payload,
        id: action.payload.id ?? generateHoldingId(),
        amountEur: sanitizeAmount(action.payload.amountEur),
        spreadPct: sanitizeOptionalSpreadPct(action.payload.spreadPct),
        expectedAnnualReturnPct: sanitizeOptionalReturnPct(
          action.payload.expectedAnnualReturnPct,
        ),
        updatedAt: now,
      };
      const nextHoldings = [...state.holdings, newHolding];
      return {
        ...state,
        holdings: nextHoldings,
        checkpoints: syncCheckpointsWithHoldings(state, nextHoldings, now),
        lastUpdatedAt: now,
      };
    }

    case 'UPDATE_HOLDING': {
      const { id, patch } = action.payload;
      const nextHoldings = state.holdings.map((h) => {
        if (h.id !== id) return h;
        return {
          ...h,
          ...patch,
          amountEur:
            patch.amountEur !== undefined
              ? sanitizeAmount(patch.amountEur)
              : h.amountEur,
          spreadPct:
            'spreadPct' in patch
              ? sanitizeOptionalSpreadPct(patch.spreadPct)
              : h.spreadPct,
          expectedAnnualReturnPct:
            'expectedAnnualReturnPct' in patch
              ? sanitizeOptionalReturnPct(patch.expectedAnnualReturnPct)
              : h.expectedAnnualReturnPct,
          updatedAt: now,
        };
      });
      return {
        ...state,
        holdings: nextHoldings,
        checkpoints: syncCheckpointsWithHoldings(state, nextHoldings, now),
        lastUpdatedAt: now,
      };
    }

    case 'UPDATE_HOLDING_AMOUNT': {
      const { id, amountEur } = action.payload;
      const safeAmount = sanitizeAmount(amountEur);
      const nextHoldings = state.holdings.map((h) =>
        h.id === id ? { ...h, amountEur: safeAmount, updatedAt: now } : h,
      );
      return {
        ...state,
        holdings: nextHoldings,
        checkpoints: syncCheckpointsWithHoldings(state, nextHoldings, now),
        lastUpdatedAt: now,
      };
    }

    case 'DELETE_HOLDING': {
      const { id } = action.payload;
      const nextHoldings = state.holdings.filter((h) => h.id !== id);
      const cleanedTargets =
        state.rebalanceConfig.mode === 'by_holding'
          ? state.rebalanceConfig.targets.filter((t) => t.targetId !== id)
          : state.rebalanceConfig.targets;

      return {
        ...state,
        holdings: nextHoldings,
        checkpoints: syncCheckpointsWithHoldings(state, nextHoldings, now),
        rebalanceConfig: {
          ...state.rebalanceConfig,
          targets: cleanedTargets,
        },
        lastUpdatedAt: now,
      };
    }

    case 'SET_CHECKPOINTS': {
      const nextHoldings = action.syncHoldingsWithLatest
        ? syncHoldingsFromLatestCheckpoint(state.holdings, action.payload, now)
        : state.holdings;
      return {
        ...state,
        holdings: nextHoldings,
        checkpoints: action.payload,
        lastUpdatedAt: now,
      };
    }

    case 'SET_SIMULATION_PLAN':
      return {
        ...state,
        simulationPlan: action.payload,
        lastUpdatedAt: now,
      };

    case 'SET_REBALANCE_CONFIG':
      return {
        ...state,
        rebalanceConfig: action.payload,
        lastUpdatedAt: now,
      };

    case 'SET_EMERGENCY_FUND_CONFIG':
      return {
        ...state,
        emergencyFundConfig: action.payload,
        lastUpdatedAt: now,
      };

    case 'SET_PLATFORM_LIMITS_CONFIG':
      return {
        ...state,
        platformLimitsConfig: action.payload,
        lastUpdatedAt: now,
      };

    case 'TOGGLE_PRIVACY_MODE':
      return {
        ...state,
        uiPreferences: {
          ...state.uiPreferences,
          privacyMode: !state.uiPreferences.privacyMode,
        },
      };

    case 'TOGGLE_HIDE_EMPTY_CATEGORIES':
      return {
        ...state,
        uiPreferences: {
          ...state.uiPreferences,
          hideEmptyCategories: !state.uiPreferences.hideEmptyCategories,
        },
      };

    case 'SET_THEME':
      return {
        ...state,
        uiPreferences: {
          ...state.uiPreferences,
          theme: action.payload,
        },
      };

    case 'TOGGLE_THEME':
      return {
        ...state,
        uiPreferences: {
          ...state.uiPreferences,
          theme: state.uiPreferences.theme === 'dark' ? 'light' : 'dark',
        },
      };

    case 'REPLACE_STATE':
      return {
        ...action.payload,
        lastUpdatedAt: now,
      };

    default:
      return state;
  }
}