import type { PortfolioHolding } from '../domain/models/asset';
import type {
  EmergencyFundConfig,
  PlatformLimitsConfig,
  PortfolioState,
  RebalanceConfig,
  UiPreferences,
} from '../domain/models/portfolio';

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
        expectedAnnualReturnPct: sanitizeOptionalReturnPct(
          action.payload.expectedAnnualReturnPct,
        ),
        updatedAt: now,
      };
      return {
        ...state,
        holdings: [...state.holdings, newHolding],
        lastUpdatedAt: now,
      };
    }

    case 'UPDATE_HOLDING': {
      const { id, patch } = action.payload;
      return {
        ...state,
        holdings: state.holdings.map((h) => {
          if (h.id !== id) return h;
          return {
            ...h,
            ...patch,
            amountEur:
              patch.amountEur !== undefined
                ? sanitizeAmount(patch.amountEur)
                : h.amountEur,
            expectedAnnualReturnPct:
              'expectedAnnualReturnPct' in patch
                ? sanitizeOptionalReturnPct(patch.expectedAnnualReturnPct)
                : h.expectedAnnualReturnPct,
            updatedAt: now,
          };
        }),
        lastUpdatedAt: now,
      };
    }

    case 'UPDATE_HOLDING_AMOUNT': {
      const { id, amountEur } = action.payload;
      const safeAmount = sanitizeAmount(amountEur);
      return {
        ...state,
        holdings: state.holdings.map((h) =>
          h.id === id ? { ...h, amountEur: safeAmount, updatedAt: now } : h,
        ),
        lastUpdatedAt: now,
      };
    }

    case 'DELETE_HOLDING': {
      const { id } = action.payload;
      const cleanedTargets =
        state.rebalanceConfig.mode === 'by_holding'
          ? state.rebalanceConfig.targets.filter((t) => t.targetId !== id)
          : state.rebalanceConfig.targets;

      return {
        ...state,
        holdings: state.holdings.filter((h) => h.id !== id),
        rebalanceConfig: {
          ...state.rebalanceConfig,
          targets: cleanedTargets,
        },
        lastUpdatedAt: now,
      };
    }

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