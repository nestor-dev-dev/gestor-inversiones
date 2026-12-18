import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  BookmarkCheck,
  CalendarClock,
  ChevronDown,
  Flame,
  Globe,
  History,
  Info,
  Layers,
  ListChecks,
  Lock,
  Maximize2,
  Minimize2,
  Percent,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  resolveConfiguredSpreadPct,
  type AssetCategoryId,
  type PortfolioHolding,
} from '../../../domain/models/asset';
import {
  HISTORICAL_MAX_YEAR,
  HISTORICAL_MIN_YEAR,
  type HistoricalReturnsDatabase,
  type VariableChartMode,
  type YearRange,
} from '../../../domain/models/historical';
import {
  SALARY_CASH_ID,
  SALARY_CASH_NAME,
  type OperationKind,
} from '../../../domain/models/simulation';
import { DEFAULT_TAX_CONFIG, type TaxConfig } from '../../../domain/models/tax';
import {
  dateKeyToUtcNoonMs,
  getLocalTodayDateKey,
} from '../../../domain/services/checkpointService';
import {
  buildSeriesFreshnessSummary,
  calculateHistoricalStackedProjection,
  evaluatePortfolioHistoricalPerformance,
} from '../../../domain/services/historicalCalculator';
import { buildSimulatedTimelineProjection } from '../../../domain/services/simulationEngine';
import { resolveTaxDefinition } from '../../../domain/services/taxEngine';
import { addYearsToDateKey } from '../../../domain/services/timelineProjection';
import {
  getInitialReturnsDatabase,
  syncReturnsDatabaseInBackground,
} from '../../../infrastructure/historical/returnsService';
import {
  loadWorkspaceUiState,
  patchVariableWorkspaceUiState,
  type FutureZoomPresetId,
  type InspectorMobileTab,
} from '../../../infrastructure/storage/workspaceUiRepository';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
  formatTer,
} from '../../utils/formatters';
import {
  EChartCanvas,
  type ChartZoomWindow,
} from '../charts/EChartCanvas';
import { CashflowPanel } from './CashflowPanel';
import { CheckpointsManagerPanel } from './CheckpointsManagerPanel';
import { DataFreshnessPopover } from './DataFreshnessPopover';
import { DualYearRangeSlider } from './DualYearRangeSlider';
import { OperationsTimelinePanel } from './OperationsTimelinePanel';
import { TaxSettingsModal } from './TaxSettingsModal';
import {
  TimelinePointInspector,
  type InspectedPointData,
  type InspectorAssetSlice,
} from './TimelinePointInspector';
import {
  TimelineZoomSlider,
  type ZoomPresetOption,
} from './TimelineZoomSlider';
import { VariableControlsBar } from './VariableControlsBar';

interface VariableWorkspaceViewProps {
  readonly onOpenAddAsset?: () => void;
  readonly onNotify?: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

type FullscreenDrawerTab = 'closed' | 'controls' | 'assets';

interface ComparedRangeAssetDelta {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly deltaPct: number | null;
  readonly cagrPct?: number | null;
  readonly partialRangeLabel?: string;
}

interface ComparedRangeData {
  readonly startAxisValue: number | string;
  readonly endAxisValue: number | string;
  readonly startDateLabel: string;
  readonly endDateLabel: string;
  readonly startTag?: string;
  readonly endTag?: string;
  readonly startValueEur: number;
  readonly endValueEur: number;
  readonly deltaEur: number;
  readonly deltaPct: number | null;
  readonly cagrPct?: number | null;
  readonly effectiveRangeNote?: string;
  readonly isPositive: boolean;
  readonly showAssetBreakdown: boolean;
  readonly assetDeltas: readonly ComparedRangeAssetDelta[];
}

interface SinglePointTrendData {
  readonly dateLabel: string;
  readonly tag?: string;
  readonly valueText: string;
  readonly compactValueText: string;
  readonly deltaText: string | null;
  readonly compactDeltaText: string | null;
  readonly deltaPct: number | null;
  readonly isPositive: boolean;
  readonly hasPrevious: boolean;
}

const SECONDARY_SERIES_PALETTE = [
  '#6366f1',
  '#0ea5e9',
  '#14b8a6',
  '#f59e0b',
  '#ec4899',
  '#a855f7',
  '#22c55e',
  '#fb7185',
  '#38bdf8',
  '#eab308',
  '#c084fc',
  '#34d399',
] as const;

const OPERATION_LINE_COLORS: Record<OperationKind, string> = {
  buy: '#10b981',
  sell: '#f59e0b',
  transfer: '#06b6d4',
  expense: '#f43f5e',
};

const FULL_ZOOM: ChartZoomWindow = { start: 0, end: 100 };

// Incluyen la franja superior reservada estilo TradingView para que el comparador nunca encoja el gráfico
const MOBILE_FIXED_CHART_HEIGHT_PX = 200;
const DESKTOP_FIXED_CHART_HEIGHT_PX = 270;

const VALID_FUTURE_ZOOM_PRESETS = new Set<FutureZoomPresetId>([
  'past-today',
  '5y',
  '15y',
  'all',
]);

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatSignedPct(value: number | null, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return 'Sin datos';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

function formatSignedEur(value: number, privacyMode: boolean): string {
  if (privacyMode) return '••• €';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${formatEur(Math.abs(value), false)}`;
}

function formatSignedCompactEur(value: number, privacyMode: boolean): string {
  if (privacyMode) return '••• €';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${formatCompactEur(Math.abs(value), false)}`;
}

function formatInspectorSharePct(valueEur: number, totalEur: number): string {
  if (totalEur <= 0 || valueEur <= 0) return '0,0%';
  const pct = (valueEur / totalEur) * 100;
  if (pct < 0.1) return '<0,1%';
  if (pct > 99.9 && valueEur < totalEur) return '>99,9%';
  return formatPercent(pct, 1);
}

function truncateName(name: string, maxLen = 24): string {
  return name.length > maxLen ? `${name.slice(0, maxLen - 2)}…` : name;
}

function formatTimestampShortEs(ms: number, includeDay: boolean): string {
  const d = new Date(ms);
  return d.toLocaleDateString('es-ES', {
    ...(includeDay ? { day: '2-digit' } : {}),
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatDateKeyShortEs(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function niceAxisMax(rawMax: number): number | undefined {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return undefined;
  const padded = rawMax * 1.12;
  const magnitude = Math.pow(10, Math.floor(Math.log10(padded)));
  const normalized = padded / magnitude;
  const step =
    normalized <= 1.2
      ? 1.2
      : normalized <= 1.5
        ? 1.5
        : normalized <= 2
          ? 2
          : normalized <= 2.5
            ? 2.5
            : normalized <= 3
              ? 3
              : normalized <= 4
                ? 4
                : normalized <= 5
                  ? 5
                  : normalized <= 6
                    ? 6
                    : normalized <= 8
                      ? 8
                      : 10;
  return roundTo2(step * magnitude);
}

/** Búsqueda binaria O(log n) con interpolación lineal para ~420+ checkpoints sin lag */
function sampleTimeSeriesAt(
  points: readonly (readonly [number, number])[],
  targetTs: number,
): number {
  const n = points.length;
  if (n === 0) return 0;
  if (targetTs <= points[0][0]) return points[0][1];
  if (targetTs >= points[n - 1][0]) return points[n - 1][1];

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid][0] <= targetTs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const [t0, v0] = points[lo];
  const [t1, v1] = points[hi];
  const ratio = t1 > t0 ? (targetTs - t0) / (t1 - t0) : 0;
  return roundTo2(v0 + (v1 - v0) * ratio);
}

/** Encuentra el índice del timestamp más cercano en O(log n) */
function findNearestTimestampIndex(
  timestamps: readonly number[],
  targetTs: number,
): number {
  const n = timestamps.length;
  if (n <= 1) return 0;
  if (targetTs <= timestamps[0]) return 0;
  if (targetTs >= timestamps[n - 1]) return n - 1;

  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (timestamps[mid] <= targetTs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return targetTs - timestamps[lo] <= timestamps[hi] - targetTs ? lo : hi;
}

function buildSlicedTimestamps(
  allTimestamps: readonly number[],
  winStartTs: number,
  winEndTs: number,
): number[] {
  if (allTimestamps.length === 0) return [];
  const startTs = Math.round(winStartTs);
  const endTs = Math.round(winEndTs);
  const result: number[] = [startTs];

  for (const ts of allTimestamps) {
    if (ts > startTs + 1000 && ts < endTs - 1000) {
      result.push(ts);
    }
  }

  if (endTs > startTs + 1000) {
    result.push(endTs);
  }
  return result;
}

function buildAssetColorMap(
  holdings: readonly PortfolioHolding[],
  extraIds: readonly {
    readonly id: string;
    readonly category: AssetCategoryId;
  }[],
): ReadonlyMap<string, string> {
  const usedColors = new Set<string>();
  const map = new Map<string, string>();
  let fallbackCursor = 0;

  const assign = (id: string, category: AssetCategoryId) => {
    if (map.has(id)) return;
    if (id === SALARY_CASH_ID) {
      map.set(id, '#64748b');
      usedColors.add('#64748b');
      return;
    }

    const baseColor = CATEGORY_METADATA[category].color;
    if (!usedColors.has(baseColor)) {
      usedColors.add(baseColor);
      map.set(id, baseColor);
      return;
    }

    let picked: string | undefined;
    for (let i = 0; i < SECONDARY_SERIES_PALETTE.length; i += 1) {
      const candidate =
        SECONDARY_SERIES_PALETTE[
          (fallbackCursor + i) % SECONDARY_SERIES_PALETTE.length
        ];
      if (!usedColors.has(candidate)) {
        picked = candidate;
        fallbackCursor =
          (fallbackCursor + i + 1) % SECONDARY_SERIES_PALETTE.length;
        break;
      }
    }

    const finalColor =
      picked ??
      SECONDARY_SERIES_PALETTE[
        fallbackCursor % SECONDARY_SERIES_PALETTE.length
      ];
    fallbackCursor += 1;
    usedColors.add(finalColor);
    map.set(id, finalColor);
  };

  for (const h of holdings) assign(h.id, h.category);
  for (const extra of extraIds) assign(extra.id, extra.category);

  return map;
}

/**
 * Calcula variación total acumulada y CAGR usando los años disponibles dentro de [startIdx..endIdx].
 * Si el activo nació después de `startIdx` (`firstIdx > startIdx`) y se indica `originBaseValue`
 * (ej. Base 100), calcula la subida completa desde su origen real hasta `lastIdx`.
 */
function computeAvailableYearRangeReturn(
  values: readonly (number | null)[],
  years: readonly number[],
  startIdx: number,
  endIdx: number,
  originBaseValue?: number,
): {
  readonly deltaPct: number | null;
  readonly cagrPct: number | null;
  readonly firstIdx: number;
  readonly lastIdx: number;
  readonly isPartial: boolean;
} {
  let firstIdx = -1;
  let lastIdx = -1;

  for (let i = startIdx; i <= endIdx; i += 1) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
    }
  }

  if (firstIdx === -1 || lastIdx === -1) {
    return {
      deltaPct: null,
      cagrPct: null,
      firstIdx: -1,
      lastIdx: -1,
      isPartial: false,
    };
  }

  const isPartial = firstIdx > startIdx || lastIdx < endIdx;
  const startsFromOrigin =
    firstIdx > startIdx &&
    typeof originBaseValue === 'number' &&
    Number.isFinite(originBaseValue) &&
    originBaseValue > 0;

  const vA = startsFromOrigin ? originBaseValue : values[firstIdx]!;
  const vB = values[lastIdx]!;

  if (!startsFromOrigin && firstIdx === lastIdx) {
    return {
      deltaPct: 0,
      cagrPct: 0,
      firstIdx,
      lastIdx,
      isPartial,
    };
  }

  const deltaPct = ((vB - vA) / vA) * 100;
  const spanYears = Math.max(
    1,
    years[lastIdx] - years[firstIdx] + (startsFromOrigin ? 1 : 0),
  );
  const cagrPct = (Math.pow(vB / vA, 1 / spanYears) - 1) * 100;

  return {
    deltaPct,
    cagrPct,
    firstIdx,
    lastIdx,
    isPartial,
  };
}

export function VariableWorkspaceView({
  onOpenAddAsset,
  onNotify,
}: VariableWorkspaceViewProps) {
  const {
    state,
    checkpoints,
    checkpointStaleness,
    simulationPlan,
    setTaxConfig,
  } = usePortfolio();

  const [initialVarUi] = useState(() => loadWorkspaceUiState().variable);

  const [database, setDatabase] = useState<HistoricalReturnsDatabase>(() =>
    getInitialReturnsDatabase(),
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTaxModalOpen, setIsTaxModalOpen] = useState(false);

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true,
  );

  // Modo pantalla completa del gráfico con cajón inferior de altura fija (0% del gráfico tapado)
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenDrawerTab, setFullscreenDrawerTab] =
    useState<FullscreenDrawerTab>('closed');
  // Pestaña persistente Activos | Donuts (sobrevive al cierre del inspector y a recargas F5)
  const [inspectorTab, setInspectorTab] = useState<InspectorMobileTab>(
    initialVarUi.inspectorTab,
  );

  // Ancho real de la barra superior del gráfico para adaptar etiquetas y evitar cualquier corte
  const [chartTopBarWidth, setChartTopBarWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(280, window.innerWidth - 48) : 900,
  );

  // Cabecera inteligente: evita saltos de línea convirtiendo los 3 botones en desplegable solo cuando no caben
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 900 : false,
  );
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);

  // Opciones y ventana unificadas dentro de la tarjeta: plegadas por defecto en móvil (0 saltos de scroll), abiertas en PC
  const [controlsOpen, setControlsOpen] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true,
  );

  const [chartMode, setChartMode] = useState<VariableChartMode>(
    initialVarUi.chartMode,
  );
  const [accumulateFuture, setAccumulateFuture] = useState(
    initialVarUi.accumulateFuture,
  );
  const [accumulatePast, setAccumulatePast] = useState(
    initialVarUi.accumulatePast,
  );

  // Preset guardado en localStorage (por defecto +5a). El zoom manual nunca sobrescribe este valor.
  const [savedFuturePresetId, setSavedFuturePresetId] =
    useState<FutureZoomPresetId>(initialVarUi.futureZoomPresetId);
  const [manualFutureZoom, setManualFutureZoom] =
    useState<ChartZoomWindow | null>(null);
  const [pastZoom, setPastZoom] = useState<ChartZoomWindow>(FULL_ZOOM);

  const [isPanLocked, setIsPanLocked] = useState(initialVarUi.isPanLocked);

  const [hoveredAxisValue, setHoveredAxisValue] = useState<
    number | string | null
  >(null);
  const [pinnedAxisValue, setPinnedAxisValue] = useState<
    number | string | null
  >(null);
  const [compareRange, setCompareRange] = useState<
    readonly [number, number] | null
  >(null);
  const [clearPointerToken, setClearPointerToken] = useState(0);

  const [applyFees, setApplyFees] = useState(initialVarUi.applyFees);
  const [feeOverrides, setFeeOverrides] = useState<
    Readonly<Record<string, number>>
  >(initialVarUi.feeOverrides);
  const [spreadOverrides, setSpreadOverrides] = useState<
    Readonly<Record<string, number>>
  >(initialVarUi.spreadOverrides);
  const [applyInflation, setApplyInflation] = useState(
    initialVarUi.applyInflation,
  );
  const [inflationRatePct, setInflationRatePct] = useState(
    initialVarUi.inflationRatePct,
  );

  const [enabledOverrides, setEnabledOverrides] = useState<
    Readonly<Record<string, boolean>>
  >(initialVarUi.enabledOverrides);

  const sectionRef = useRef<HTMLElement | null>(null);
  const headerRowRef = useRef<HTMLDivElement | null>(null);
  const titleMeasureRef = useRef<HTMLHeadingElement | null>(null);
  const actionsMeasureRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const leftColumnRef = useRef<HTMLDivElement | null>(null);
  const rightColumnRef = useRef<HTMLDivElement | null>(null);
  const chartStickyWrapperRef = useRef<HTMLDivElement | null>(null);
  const chartCardRef = useRef<HTMLDivElement | null>(null);
  const chartTopBarRef = useRef<HTMLDivElement | null>(null);
  const inspectorScrollOriginRef = useRef<number>(0);
  const stickyChartHeightRef = useRef<number>(0);
  const isFullscreenRef = useRef<boolean>(false);
  isFullscreenRef.current = isFullscreen;

  const minYear = Math.min(HISTORICAL_MIN_YEAR, database.minYear);
  const maxYear = Math.max(HISTORICAL_MAX_YEAR, database.maxYear);
  const todayDateKey = getLocalTodayDateKey();
  const futureStartYear = Number(todayDateKey.slice(0, 4));

  const [yearRange, setYearRange] = useState<YearRange>(initialVarUi.yearRange);

  // Persistencia diferida (180ms) de los controles de Gráfico Variable para no bloquear frames al arrastrar sliders
  useEffect(() => {
    const timer = window.setTimeout(() => {
      patchVariableWorkspaceUiState({
        chartMode,
        accumulateFuture,
        accumulatePast,
        applyFees,
        feeOverrides,
        spreadOverrides,
        applyInflation,
        inflationRatePct,
        enabledOverrides,
        yearRange,
        isPanLocked,
        futureZoomPresetId: savedFuturePresetId,
        inspectorTab,
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    accumulateFuture,
    accumulatePast,
    applyFees,
    applyInflation,
    chartMode,
    enabledOverrides,
    feeOverrides,
    inflationRatePct,
    inspectorTab,
    isPanLocked,
    savedFuturePresetId,
    spreadOverrides,
    yearRange,
  ]);

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;
  const isAccumulated =
    chartMode === 'future' ? accumulateFuture : accumulatePast;
  const activeAxisValue =
    compareRange !== null ? null : (pinnedAxisValue ?? hoveredAxisValue);

  const activeTaxConfig = simulationPlan.taxConfig ?? DEFAULT_TAX_CONFIG;
  const activeTaxDef = useMemo(
    () => resolveTaxDefinition(activeTaxConfig),
    [activeTaxConfig],
  );

  // Altura fija óptima fuera de pantalla completa (0 redimensionados durante scroll = 120–155 FPS nativos)
  const chartHeight = isDesktop
    ? DESKTOP_FIXED_CHART_HEIGHT_PX
    : MOBILE_FIXED_CHART_HEIGHT_PX;

  // Zona superior reservada dentro del gráfico (estilo TradingView): el comparador de 2 dedos vive aquí sin encoger la gráfica
  const chartReservedTopPx = isFullscreen || isDesktop ? 64 : 58;

  // Adaptación escalonada por ancho real de la barra superior (garantiza 0 recortes del botón ⤢ en cualquier pantalla)
  const hideHorizonYearsInTab =
    chartTopBarWidth < (isFullscreen ? 335 : 395);
  const useCompactChartTabs =
    chartTopBarWidth < (isFullscreen ? 520 : 580);
  const showLockLabelInBar =
    chartTopBarWidth >= (isFullscreen ? 460 : 640);
  const compactFreshnessInBar = chartTopBarWidth < 740;
  const showTotalBadgeInBar =
    chartTopBarWidth >= (isFullscreen ? 640 : 840);

  // Bloquea el scroll de fondo mientras está en pantalla completa y permite salir con Escape
  useEffect(() => {
    if (!isFullscreen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        activeAxisValue === null &&
        compareRange === null &&
        !isTaxModalOpen
      ) {
        setIsFullscreen(false);
        setFullscreenDrawerTab('closed');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeAxisValue, compareRange, isFullscreen, isTaxModalOpen]);

  // Encadenado suave del scroll en PC (rAF independiente de Hz): sigue la velocidad de la rueda/trackpad sin "tp"
  useEffect(() => {
    if (!isDesktop || isFullscreen) return;
    const panes = [leftColumnRef.current, rightColumnRef.current].filter(
      (el): el is HTMLDivElement => el !== null,
    );
    if (panes.length === 0) return;

    type ScrollableTarget = Window | HTMLElement;
    interface SmoothScrollAnim {
      targetY: number;
      virtualY: number;
      lastWrittenY: number;
      rafId: number;
      lastTs: number;
    }

    const activeAnims = new Map<ScrollableTarget, SmoothScrollAnim>();

    const normalizeDeltaY = (event: WheelEvent): number => {
      if (event.deltaMode === 1) return event.deltaY * 16;
      if (event.deltaMode === 2) return event.deltaY * window.innerHeight;
      return event.deltaY;
    };

    const isVerticallyScrollable = (el: HTMLElement): boolean => {
      if (el.scrollHeight <= el.clientHeight + 1) return false;
      const oy = window.getComputedStyle(el).overflowY;
      return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
    };

    const canScrollInDir = (el: HTMLElement, dy: number): boolean => {
      if (dy < 0) return el.scrollTop > 1;
      if (dy > 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      return false;
    };

    const getTargetScrollTop = (target: ScrollableTarget): number =>
      target === window ? window.scrollY : (target as HTMLElement).scrollTop;

    const getTargetMaxScrollTop = (target: ScrollableTarget): number => {
      if (target === window) {
        return Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
      }
      const el = target as HTMLElement;
      return Math.max(0, el.scrollHeight - el.clientHeight);
    };

    const setTargetScrollTop = (target: ScrollableTarget, y: number): void => {
      if (target === window) {
        window.scrollTo({ top: y, behavior: 'auto' });
      } else {
        (target as HTMLElement).scrollTop = y;
      }
    };

    const cancelAllAnims = () => {
      for (const anim of activeAnims.values()) {
        if (anim.rafId !== 0) {
          window.cancelAnimationFrame(anim.rafId);
        }
      }
      activeAnims.clear();
    };

    const applySmoothDelta = (
      target: ScrollableTarget,
      dy: number,
      isFineTrackpad: boolean,
    ): number => {
      const currentY = getTargetScrollTop(target);
      const maxY = getTargetMaxScrollTop(target);
      const existing = activeAnims.get(target);

      // Trackpad de alta resolución (deltas pequeños): sigue 1:1 la velocidad del dedo
      if (isFineTrackpad && !existing) {
        const unclamped = currentY + dy;
        const clamped = Math.max(0, Math.min(maxY, unclamped));
        setTargetScrollTop(target, clamped);
        return unclamped - clamped;
      }

      const isReversing =
        existing !== undefined &&
        Math.sign(dy) !== 0 &&
        Math.sign(existing.targetY - currentY) !== 0 &&
        Math.sign(dy) !== Math.sign(existing.targetY - currentY);

      const baseTarget =
        existing &&
        !isReversing &&
        Math.abs(currentY - existing.lastWrittenY) <= 6
          ? existing.targetY
          : currentY;

      const unclampedTarget = baseTarget + dy;
      const clampedTarget = Math.max(0, Math.min(maxY, unclampedTarget));
      const overflowDy = unclampedTarget - clampedTarget;

      if (Math.abs(clampedTarget - currentY) < 0.5) {
        if (existing) {
          window.cancelAnimationFrame(existing.rafId);
          activeAnims.delete(target);
        }
        return overflowDy;
      }

      if (existing) {
        if (isReversing) {
          existing.virtualY = currentY;
          existing.lastWrittenY = currentY;
        }
        existing.targetY = clampedTarget;
        return overflowDy;
      }

      const anim: SmoothScrollAnim = {
        targetY: clampedTarget,
        virtualY: currentY,
        lastWrittenY: currentY,
        rafId: 0,
        lastTs: performance.now(),
      };

      const step = (now: number) => {
        const actualY = getTargetScrollTop(target);
        // Si el usuario toma el control manual (scrollbar / teclas), soltamos la animación al instante
        if (Math.abs(actualY - anim.lastWrittenY) > 6) {
          activeAnims.delete(target);
          return;
        }

        const dtSec = Math.min(
          0.05,
          Math.max(0.001, (now - anim.lastTs) / 1000),
        );
        anim.lastTs = now;

        const latestMax = getTargetMaxScrollTop(target);
        anim.targetY = Math.max(0, Math.min(latestMax, anim.targetY));

        const diff = anim.targetY - anim.virtualY;
        if (Math.abs(diff) <= 0.6) {
          setTargetScrollTop(target, anim.targetY);
          activeAnims.delete(target);
          return;
        }

        // Amortiguación exponencial independiente de Hz (60/120/155 FPS): acelera según la velocidad de la rueda
        const factor = 1 - Math.exp(-dtSec * 15);
        anim.virtualY += diff * factor;
        setTargetScrollTop(target, anim.virtualY);
        anim.lastWrittenY = getTargetScrollTop(target);
        anim.rafId = window.requestAnimationFrame(step);
      };

      activeAnims.set(target, anim);
      anim.rafId = window.requestAnimationFrame(step);
      return overflowDy;
    };

    const handlePaneWheel = (pane: HTMLDivElement, event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const dy = normalizeDeltaY(event);
      if (dy === 0 || Math.abs(dy) < Math.abs(event.deltaX)) return;

      // Respeta el scroll aislado del inspector flotante para no cerrarlo al tocar su borde
      if (
        event.target instanceof Element &&
        event.target.closest('[data-chart-inspector="true"]')
      ) {
        return;
      }

      const chain: HTMLElement[] = [];
      let node = event.target instanceof HTMLElement ? event.target : null;
      while (node && node !== pane) {
        if (isVerticallyScrollable(node)) {
          chain.push(node);
        }
        node = node.parentElement;
      }
      if (isVerticallyScrollable(pane)) {
        chain.push(pane);
      }

      const innermost = chain[0];
      if (
        innermost &&
        canScrollInDir(innermost, dy) &&
        !activeAnims.has(innermost)
      ) {
        return;
      }

      const isFineTrackpad = event.deltaMode === 0 && Math.abs(dy) < 24;
      let remainingDy = dy;

      const startIndex = innermost && activeAnims.has(innermost) ? 0 : 1;
      for (let i = startIndex; i < chain.length; i += 1) {
        const ancestor = chain[i];
        if (
          !canScrollInDir(ancestor, remainingDy) &&
          !activeAnims.has(ancestor)
        ) {
          continue;
        }
        event.preventDefault();
        remainingDy = applySmoothDelta(ancestor, remainingDy, isFineTrackpad);
        if (Math.abs(remainingDy) < 0.5) return;
      }

      const docEl = document.documentElement;
      const canWindowScroll =
        remainingDy < 0
          ? window.scrollY > 0.5 || activeAnims.has(window)
          : window.scrollY + window.innerHeight < docEl.scrollHeight - 1 ||
            activeAnims.has(window);

      if (canWindowScroll) {
        event.preventDefault();
        applySmoothDelta(window, remainingDy, isFineTrackpad);
      }
    };

    window.addEventListener('pointerdown', cancelAllAnims, { passive: true });
    const cleanups = panes.map((pane) => {
      const listener = (event: WheelEvent) => handlePaneWheel(pane, event);
      pane.addEventListener('wheel', listener, { passive: false });
      return () => pane.removeEventListener('wheel', listener);
    });

    return () => {
      cancelAllAnims();
      window.removeEventListener('pointerdown', cancelAllAnims);
      for (const cleanup of cleanups) cleanup();
    };
  }, [isDesktop, isFullscreen]);

  const handleToggleFullscreen = useCallback(() => {
    setIsHeaderMenuOpen(false);
    setIsFullscreen((prev) => {
      const next = !prev;
      setFullscreenDrawerTab(next && isDesktop ? 'controls' : 'closed');
      return next;
    });
  }, [isDesktop]);

  const handleToggleFullscreenDrawerTab = useCallback(
    (tab: 'controls' | 'assets') => {
      const hadPinnedInspector = pinnedAxisValue !== null;
      if (hadPinnedInspector || hoveredAxisValue !== null) {
        setPinnedAxisValue(null);
        setHoveredAxisValue(null);
        setClearPointerToken((t) => t + 1);
      }
      setFullscreenDrawerTab((prev) => {
        if (hadPinnedInspector) return tab;
        return prev === tab ? 'closed' : tab;
      });
    },
    [hoveredAxisValue, pinnedAxisValue],
  );

  const getActiveScrollTop = useCallback((): number => {
    if (isDesktop && rightColumnRef.current) {
      return rightColumnRef.current.scrollTop;
    }
    return typeof window !== 'undefined' ? window.scrollY : 0;
  }, [isDesktop]);

  // Mide el ancho real de la barra superior del gráfico para adaptar etiquetas sin recortes
  useEffect(() => {
    const barEl = chartTopBarRef.current;
    if (!barEl || typeof window === 'undefined') return;

    const updateWidth = (rawW: number) => {
      const nextW = Math.round(rawW);
      if (nextW <= 0) return;
      setChartTopBarWidth((prev) => (Math.abs(prev - nextW) >= 2 ? nextW : prev));
    };

    updateWidth(barEl.clientWidth);

    if (typeof ResizeObserver !== 'undefined') {
      let rafId = 0;
      let latestW = barEl.clientWidth;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        latestW = entry.contentRect.width;
        if (rafId !== 0) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          updateWidth(latestW);
        });
      });
      observer.observe(barEl);
      return () => {
        observer.disconnect();
        if (rafId !== 0) window.cancelAnimationFrame(rafId);
      };
    }

    const onResize = () => updateWidth(barEl.clientWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isFullscreen]);

  // Medición exacta de la cabecera: cambia al desplegable JUSTO antes de que salte de línea
  useEffect(() => {
    const rowEl = headerRowRef.current;
    if (!rowEl || typeof window === 'undefined') return;

    let rafId = 0;
    const checkHeaderFit = () => {
      rafId = 0;
      const available = rowEl.clientWidth;
      const titleW = titleMeasureRef.current?.scrollWidth ?? 330;
      const actionsW = actionsMeasureRef.current?.scrollWidth ?? 450;
      const needed = titleW + actionsW + 20;

      setIsHeaderCollapsed((prev) => {
        if (!prev && available < needed) {
          return true;
        }
        if (prev && available >= needed + 12) {
          setIsHeaderMenuOpen(false);
          return false;
        }
        return prev;
      });
    };

    const scheduleCheck = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(checkHeaderFit);
    };

    checkHeaderFit();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(scheduleCheck);
      observer.observe(rowEl);
      return () => {
        observer.disconnect();
        if (rafId !== 0) window.cancelAnimationFrame(rafId);
      };
    }

    window.addEventListener('resize', scheduleCheck);
    return () => {
      window.removeEventListener('resize', scheduleCheck);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [
    activeTaxDef.label,
    checkpoints.length,
    simulationPlan.operations.length,
  ]);

  // Sincroniza --sticky-chart-height directamente en el DOM (0 re-renders; congelado en pantalla completa)
  useEffect(() => {
    const stickyEl = chartStickyWrapperRef.current;
    const secEl = sectionRef.current;
    if (!stickyEl || !secEl) return;

    const applyHeightVar = (rawHeight: number) => {
      if (isFullscreenRef.current) return;
      const nextH = Math.max(0, Math.round(rawHeight));
      if (Math.abs(stickyChartHeightRef.current - nextH) < 1) return;
      stickyChartHeightRef.current = nextH;
      secEl.style.setProperty('--sticky-chart-height', `${nextH}px`);
    };

    applyHeightVar(stickyEl.getBoundingClientRect().height);

    if (typeof ResizeObserver !== 'undefined') {
      let rafId = 0;
      let latestH = stickyChartHeightRef.current;
      const observer = new ResizeObserver((entries) => {
        if (isFullscreenRef.current) return;
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const borderBox = entry.borderBoxSize?.[0]?.blockSize;
        latestH =
          typeof borderBox === 'number' && borderBox > 0
            ? borderBox
            : entry.contentRect.height;
        if (rafId !== 0) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          applyHeightVar(latestH);
        });
      });
      observer.observe(stickyEl);
      return () => {
        observer.disconnect();
        if (rafId !== 0) window.cancelAnimationFrame(rafId);
      };
    }

    const onResize = () =>
      applyHeightVar(stickyEl.getBoundingClientRect().height);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const dismissInspector = useCallback(() => {
    setPinnedAxisValue(null);
    setHoveredAxisValue(null);
    setCompareRange(null);
    setClearPointerToken((t) => t + 1);
  }, []);

  const handleAxisHover = useCallback((val: number | string | null) => {
    setHoveredAxisValue(val);
  }, []);

  const handleAxisPin = useCallback(
    (val: number | string) => {
      inspectorScrollOriginRef.current = getActiveScrollTop();
      setCompareRange(null);
      setPinnedAxisValue(val);
      setHoveredAxisValue(val);
    },
    [getActiveScrollTop],
  );

  const handleAxisRangeChange = useCallback(
    (range: readonly [number, number] | null) => {
      if (range !== null) {
        inspectorScrollOriginRef.current = getActiveScrollTop();
      }
      setCompareRange(range);
      if (range !== null) {
        setPinnedAxisValue(null);
        setHoveredAxisValue(null);
      }
    },
    [getActiveScrollTop],
  );

  const handleSaveTaxConfig = useCallback(
    (next: TaxConfig) => {
      setTaxConfig(next);
      setIsTaxModalOpen(false);
      onNotify?.(
        `Régimen fiscal actualizado: ${resolveTaxDefinition(next).label}.`,
        'success',
      );
    },
    [onNotify, setTaxConfig],
  );

  // Cierra el desplegable de cabecera al tocar fuera o pulsar Escape
  useEffect(() => {
    if (!isHeaderMenuOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && headerMenuRef.current?.contains(target)) return;
      setIsHeaderMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsHeaderMenuOpen(false);
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener(
        'pointerdown',
        handleOutsidePointerDown,
        true,
      );
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isHeaderMenuOpen]);

  // Cierra el inspector o comparador SOLO con un toque limpio fuera, scroll real (>28px) o Escape
  useEffect(() => {
    if (activeAxisValue === null && compareRange === null) return;

    inspectorScrollOriginRef.current = getActiveScrollTop();

    let outsideTap: {
      readonly pointerId: number;
      readonly startX: number;
      readonly startY: number;
    } | null = null;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        (chartCardRef.current?.contains(target) ||
          (target instanceof Element &&
            Boolean(target.closest('[data-chart-inspector="true"]'))))
      ) {
        outsideTap = null;
        return;
      }
      outsideTap = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
      };
    };

    const handleOutsidePointerMove = (event: PointerEvent) => {
      if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
      if (
        Math.hypot(
          event.clientX - outsideTap.startX,
          event.clientY - outsideTap.startY,
        ) > 10
      ) {
        outsideTap = null;
      }
    };

    const handleOutsidePointerUp = (event: PointerEvent) => {
      if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
      const dist = Math.hypot(
        event.clientX - outsideTap.startX,
        event.clientY - outsideTap.startY,
      );
      outsideTap = null;
      if (dist <= 10) {
        dismissInspector();
      }
    };

    const handleOutsidePointerCancel = () => {
      outsideTap = null;
    };

    const handleOutsideScroll = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('[data-chart-inspector="true"]')
      ) {
        return;
      }
      if (Math.abs(getActiveScrollTop() - inspectorScrollOriginRef.current) < 28) {
        return;
      }
      dismissInspector();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismissInspector();
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    document.addEventListener('pointermove', handleOutsidePointerMove, true);
    document.addEventListener('pointerup', handleOutsidePointerUp, true);
    document.addEventListener(
      'pointercancel',
      handleOutsidePointerCancel,
      true,
    );
    window.addEventListener('scroll', handleOutsideScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener(
        'pointerdown',
        handleOutsidePointerDown,
        true,
      );
      document.removeEventListener(
        'pointermove',
        handleOutsidePointerMove,
        true,
      );
      document.removeEventListener('pointerup', handleOutsidePointerUp, true);
      document.removeEventListener(
        'pointercancel',
        handleOutsidePointerCancel,
        true,
      );
      window.removeEventListener('scroll', handleOutsideScroll, {
        capture: true,
      });
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeAxisValue, compareRange, dismissInspector, getActiveScrollTop]);

  const handleSelectChartMode = useCallback(
    (mode: VariableChartMode) => {
      setChartMode(mode);
      dismissInspector();
    },
    [dismissInspector],
  );

  const handleYearRangeChange = useCallback(
    (next: YearRange) => {
      setYearRange(next);
      setPastZoom(FULL_ZOOM);
      dismissInspector();
    },
    [dismissInspector],
  );

  const handleActiveZoomChange = useCallback(
    (next: ChartZoomWindow) => {
      if (chartMode === 'future') {
        setManualFutureZoom(next);
      } else {
        setPastZoom(next);
      }
      setPinnedAxisValue(null);
      setHoveredAxisValue(null);
      setCompareRange(null);
    },
    [chartMode],
  );

  const handleSelectFuturePreset = useCallback((preset: ZoomPresetOption) => {
    if (preset.disabled) return;
    if (VALID_FUTURE_ZOOM_PRESETS.has(preset.id as FutureZoomPresetId)) {
      const nextId = preset.id as FutureZoomPresetId;
      setSavedFuturePresetId(nextId);
    }
    setManualFutureZoom(null);
    setPinnedAxisValue(null);
    setHoveredAxisValue(null);
    setCompareRange(null);
  }, []);

  // Solo escucha cambios de breakpoint lg (sin reaccionar a la barra URL móvil)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches);
      setControlsOpen(e.matches);
    };

    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleMediaChange);
    return () => {
      mq.removeEventListener('change', handleMediaChange);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setIsSyncing(true);
    syncReturnsDatabaseInBackground()
      .then((res) => {
        if (!active) return;
        setDatabase(res.database);
      })
      .finally(() => {
        if (active) setIsSyncing(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleForceRefresh = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res = await syncReturnsDatabaseInBackground({ force: true });
      setDatabase(res.database);
      if (res.updatedFromServer || res.updatedFromLiveFallback) {
        onNotify?.('Base histórica en EUR actualizada correctamente.', 'success');
      } else {
        onNotify?.(
          'Tus datos históricos en EUR ya están en la última versión disponible.',
          'info',
        );
      }
    } finally {
      setIsSyncing(false);
    }
  }, [onNotify]);

  const isHoldingEnabled = useCallback(
    (holding: PortfolioHolding): boolean => {
      if (holding.id in enabledOverrides) {
        return enabledOverrides[holding.id];
      }
      return CATEGORY_METADATA[holding.category].group !== 'cash';
    },
    [enabledOverrides],
  );

  const isSalaryCashEnabled = enabledOverrides[SALARY_CASH_ID] ?? false;

  const enabledHoldingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const h of state.holdings) {
      if (isHoldingEnabled(h)) {
        ids.add(h.id);
      }
    }
    return ids;
  }, [isHoldingEnabled, state.holdings]);

  const handleToggleHolding = useCallback(
    (holding: PortfolioHolding) => {
      const currentlyEnabled = isHoldingEnabled(holding);
      setEnabledOverrides((prev) => ({
        ...prev,
        [holding.id]: !currentlyEnabled,
      }));
      dismissInspector();
    },
    [dismissInspector, isHoldingEnabled],
  );

  const handleToggleSalaryCash = useCallback(() => {
    setEnabledOverrides((prev) => ({
      ...prev,
      [SALARY_CASH_ID]: !(prev[SALARY_CASH_ID] ?? false),
    }));
    dismissInspector();
  }, [dismissInspector]);

  // Activa o desactiva un activo directamente desde la pestaña del inspector sin cerrarla ni cambiar el orden
  const handleToggleAssetFromInspector = useCallback(
    (assetId: string) => {
      if (pinnedAxisValue === null && hoveredAxisValue !== null) {
        setPinnedAxisValue(hoveredAxisValue);
      }
      if (assetId === SALARY_CASH_ID) {
        setEnabledOverrides((prev) => ({
          ...prev,
          [SALARY_CASH_ID]: !(prev[SALARY_CASH_ID] ?? false),
        }));
        return;
      }
      const holding = state.holdings.find((h) => h.id === assetId);
      if (!holding) return;
      const currentlyEnabled = isHoldingEnabled(holding);
      setEnabledOverrides((prev) => ({
        ...prev,
        [holding.id]: !currentlyEnabled,
      }));
    },
    [hoveredAxisValue, isHoldingEnabled, pinnedAxisValue, state.holdings],
  );

  const handleSelectInvestmentsOnly = useCallback(() => {
    const next: Record<string, boolean> = { [SALARY_CASH_ID]: false };
    for (const h of state.holdings) {
      next[h.id] = CATEGORY_METADATA[h.category].group !== 'cash';
    }
    setEnabledOverrides(next);
    dismissInspector();
  }, [dismissInspector, state.holdings]);

  const handleSelectCashOnly = useCallback(() => {
    const next: Record<string, boolean> = { [SALARY_CASH_ID]: false };
    for (const h of state.holdings) {
      next[h.id] =
        h.category === 'remunerated_account' ||
        h.category === 'non_remunerated_account';
    }
    setEnabledOverrides(next);
    dismissInspector();
  }, [dismissInspector, state.holdings]);

  const handleSelectAllHoldings = useCallback(() => {
    const next: Record<string, boolean> = { [SALARY_CASH_ID]: true };
    for (const h of state.holdings) {
      next[h.id] = true;
    }
    setEnabledOverrides(next);
    dismissInspector();
  }, [dismissInspector, state.holdings]);

  const handleClearAllHoldings = useCallback(() => {
    const next: Record<string, boolean> = { [SALARY_CASH_ID]: false };
    for (const h of state.holdings) {
      next[h.id] = false;
    }
    setEnabledOverrides(next);
    dismissInspector();
  }, [dismissInspector, state.holdings]);

  const handleToggleAccumulated = useCallback(() => {
    if (chartMode === 'future') {
      setAccumulateFuture((prev) => !prev);
    } else {
      setAccumulatePast((prev) => !prev);
    }
    dismissInspector();
  }, [chartMode, dismissInspector]);

  const handleChangeFeeOverride = useCallback(
    (holdingId: string, nextPct: number) => {
      setFeeOverrides((prev) => ({ ...prev, [holdingId]: nextPct }));
    },
    [],
  );

  const handleResetFeeOverrides = useCallback(() => {
    setFeeOverrides({});
  }, []);

  const handleChangeSpreadOverride = useCallback(
    (holdingId: string, nextPct: number) => {
      setSpreadOverrides((prev) => ({ ...prev, [holdingId]: nextPct }));
    },
    [],
  );

  const handleResetSpreadOverrides = useCallback(() => {
    setSpreadOverrides({});
  }, []);

  const handleOpenTaxModal = useCallback(() => {
    setIsTaxModalOpen(true);
  }, []);

  // Scroll compensado exacto hacia el único panel montado en el DOM
  const scrollToElement = useCallback(
    (id: string) => {
      setIsFullscreen(false);
      setFullscreenDrawerTab('closed');
      window.requestAnimationFrame(() => {
        const el = document.getElementById(id);
        if (!el) return;
        if (isDesktop) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }

        const styles = getComputedStyle(el);
        const headerHeight =
          parseFloat(styles.getPropertyValue('--sticky-header-height')) || 56;
        const chartCardHeight =
          stickyChartHeightRef.current ||
          parseFloat(styles.getPropertyValue('--sticky-chart-height')) ||
          260;

        const desiredTop =
          el.getBoundingClientRect().top +
          window.scrollY -
          headerHeight -
          chartCardHeight -
          12;

        window.scrollTo({
          top: Math.max(0, desiredTop),
          behavior: 'smooth',
        });
      });
    },
    [isDesktop],
  );

  const freshnessSummary = useMemo(
    () => buildSeriesFreshnessSummary(database),
    [database],
  );

  const performanceSummary = useMemo(
    () =>
      evaluatePortfolioHistoricalPerformance(
        state.holdings,
        database,
        yearRange,
        {
          applyFees,
          feeOverrides,
          applyInflation,
          inflationRatePct,
        },
      ),
    [
      applyFees,
      applyInflation,
      database,
      feeOverrides,
      inflationRatePct,
      state.holdings,
      yearRange,
    ],
  );

  const simulatedProjection = useMemo(
    () =>
      buildSimulatedTimelineProjection({
        checkpoints,
        performances: performanceSummary.items,
        enabledHoldingIds,
        simulationPlan,
        database,
        yearRange,
        applyFees,
        feeOverrides,
        spreadOverrides,
        applyInflation,
        inflationRatePct,
        todayDateKey,
        includeSalaryCashBucket: isSalaryCashEnabled,
      }),
    [
      applyFees,
      applyInflation,
      checkpoints,
      database,
      enabledHoldingIds,
      feeOverrides,
      inflationRatePct,
      isSalaryCashEnabled,
      performanceSummary.items,
      simulationPlan,
      spreadOverrides,
      todayDateKey,
      yearRange,
    ],
  );

  const effectiveHorizonYears = simulatedProjection.effectiveHorizonYears;

  const holdingColors = useMemo(
    () =>
      buildAssetColorMap(
        performanceSummary.items.map((item) => item.holding),
        simulatedProjection.assetSeries.map((s) => ({
          id: s.holdingId,
          category: s.category,
        })),
      ),
    [performanceSummary.items, simulatedProjection.assetSeries],
  );

  const pastStackedProjection = useMemo(
    () =>
      calculateHistoricalStackedProjection(
        performanceSummary.items,
        enabledHoldingIds,
        yearRange,
      ),
    [enabledHoldingIds, performanceSummary.items, yearRange],
  );

  const futureTimeBounds = useMemo(() => {
    const firstTs =
      simulatedProjection.timeline[0]?.timestampMs ??
      simulatedProjection.todayTimestampMs;
    const lastTs =
      simulatedProjection.timeline[simulatedProjection.timeline.length - 1]
        ?.timestampMs ?? simulatedProjection.todayTimestampMs;
    const spanMs = Math.max(1, lastTs - firstTs);
    return { firstTs, lastTs, spanMs };
  }, [simulatedProjection]);

  const futureZoomPresets = useMemo<readonly ZoomPresetOption[]>(() => {
    const { firstTs, spanMs } = futureTimeBounds;
    const toPct = (ts: number) =>
      Math.max(0, Math.min(100, ((ts - firstTs) / spanMs) * 100));

    const yearMs = 365.25 * 24 * 60 * 60 * 1000;
    const todayTs = simulatedProjection.todayTimestampMs;
    const hasPast =
      simulatedProjection.pastCheckpointsCount > 0 && todayTs > firstTs;
    const list: ZoomPresetOption[] = [];

    list.push({
      id: 'past-today',
      label: 'Pasado',
      mobileLabel: 'Pasado',
      disabled: !hasPast,
      title: hasPast
        ? 'Ver evolución real desde tu primer checkpoint exactamente hasta Hoy'
        : 'Se activará al añadir al menos un checkpoint anterior a Hoy',
      window: { start: 0, end: hasPast ? toPct(todayTs) : 0.05 },
    });

    const startBase = hasPast ? 0 : toPct(todayTs);

    if (effectiveHorizonYears > 5) {
      list.push({
        id: '5y',
        label: '+5a',
        title: 'Ver próximos 5 años',
        window: { start: startBase, end: toPct(todayTs + 5 * yearMs) },
      });
    }
    if (effectiveHorizonYears > 15) {
      list.push({
        id: '15y',
        label: '+15a',
        title: 'Ver próximos 15 años',
        window: { start: startBase, end: toPct(todayTs + 15 * yearMs) },
      });
    }

    list.push({
      id: 'all',
      label: `Todo (${effectiveHorizonYears}a)`,
      mobileLabel: `${effectiveHorizonYears}a`,
      title: `Ver horizonte completo (${effectiveHorizonYears} años)`,
      window: FULL_ZOOM,
    });

    return list;
  }, [
    effectiveHorizonYears,
    futureTimeBounds,
    simulatedProjection.pastCheckpointsCount,
    simulatedProjection.todayTimestampMs,
  ]);

  const resolvedSavedFuturePreset = useMemo(() => {
    const matched = futureZoomPresets.find(
      (p) => p.id === savedFuturePresetId && !p.disabled,
    );
    if (matched) return matched;
    return (
      futureZoomPresets.find((p) => p.id === '5y' && !p.disabled) ??
      futureZoomPresets.find((p) => p.id === 'all') ??
      null
    );
  }, [futureZoomPresets, savedFuturePresetId]);

  const futureZoom = useMemo<ChartZoomWindow>(() => {
    if (manualFutureZoom !== null) return manualFutureZoom;
    return resolvedSavedFuturePreset?.window ?? FULL_ZOOM;
  }, [manualFutureZoom, resolvedSavedFuturePreset]);

  const activeFuturePresetId =
    manualFutureZoom === null ? (resolvedSavedFuturePreset?.id ?? null) : null;

  const activeZoom = chartMode === 'future' ? futureZoom : pastZoom;

  const timelineMetaByTs = useMemo(() => {
    const map = new Map<
      number,
      (typeof simulatedProjection.timeline)[number]
    >();
    for (const pt of simulatedProjection.timeline) {
      map.set(pt.timestampMs, pt);
    }
    return map;
  }, [simulatedProjection.timeline]);

  const visibleFutureWindow = useMemo(() => {
    const { firstTs, spanMs } = futureTimeBounds;
    const isStrictPastView =
      activeFuturePresetId === 'past-today' &&
      simulatedProjection.pastCheckpointsCount > 0;

    const winStartTs = isStrictPastView
      ? firstTs
      : firstTs + (futureZoom.start / 100) * spanMs;
    const winEndTs = isStrictPastView
      ? simulatedProjection.todayTimestampMs
      : firstTs + (futureZoom.end / 100) * spanMs;

    const allTimestamps = simulatedProjection.timeline.map(
      (pt) => pt.timestampMs,
    );
    const timestamps = buildSlicedTimestamps(
      allTimestamps,
      winStartTs,
      winEndTs,
    );

    const series = simulatedProjection.assetSeries.map((curve) => {
      const color = curve.isHistoricalClosed
        ? '#64748b'
        : (holdingColors.get(curve.holdingId) ??
          CATEGORY_METADATA[curve.category].color);

      const values = timestamps.map((ts) =>
        sampleTimeSeriesAt(curve.points, ts),
      );
      return {
        holdingId: curve.holdingId,
        name: curve.name,
        category: curve.category,
        color,
        isHistoricalClosed: Boolean(curve.isHistoricalClosed),
        values,
        points: timestamps.map(
          (ts, idx) => [ts, values[idx]] as [number, number],
        ),
      };
    });

    const totalValues = timestamps.map((_, idx) =>
      roundTo2(series.reduce((sum, s) => sum + (s.values[idx] ?? 0), 0)),
    );

    const totalPoints = timestamps.map(
      (ts, idx) => [ts, totalValues[idx]] as [number, number],
    );

    const deficitRanges: Array<[{ xAxis: number }, { xAxis: number }]> = [];
    const monthPadMs = 16 * 24 * 60 * 60 * 1000;
    let openStart: number | null = null;
    let lastDefTs: number | null = null;

    for (const pt of simulatedProjection.timeline) {
      if (pt.timestampMs < winStartTs || pt.timestampMs > winEndTs) continue;
      if (pt.hasDeficit) {
        if (openStart === null) {
          openStart = Math.max(winStartTs, pt.timestampMs - monthPadMs);
        }
        lastDefTs = Math.min(winEndTs, pt.timestampMs + monthPadMs);
      } else if (openStart !== null && lastDefTs !== null) {
        deficitRanges.push([{ xAxis: openStart }, { xAxis: lastDefTs }]);
        openStart = null;
        lastDefTs = null;
      }
    }
    if (openStart !== null && lastDefTs !== null) {
      deficitRanges.push([{ xAxis: openStart }, { xAxis: lastDefTs }]);
    }

    return {
      winStartTs: timestamps[0] ?? winStartTs,
      winEndTs: timestamps[timestamps.length - 1] ?? winEndTs,
      timestamps,
      series,
      totalValues,
      totalPoints,
      deficitRanges,
    };
  }, [
    activeFuturePresetId,
    futureTimeBounds,
    futureZoom,
    holdingColors,
    simulatedProjection,
  ]);

  const visiblePastWindow = useMemo(() => {
    const allYears: number[] = [];
    for (let y = yearRange.startYear; y <= yearRange.endYear; y += 1) {
      allYears.push(y);
    }

    const maxIdx = Math.max(0, allYears.length - 1);
    let startIdx = Math.floor((pastZoom.start / 100) * maxIdx);
    let endIdx = Math.ceil((pastZoom.end / 100) * maxIdx);

    if (allYears.length >= 2 && endIdx <= startIdx) {
      if (endIdx < maxIdx) endIdx = startIdx + 1;
      else startIdx = Math.max(0, endIdx - 1);
    }

    const years = allYears.slice(startIdx, endIdx + 1);

    const stackedSeries = pastStackedProjection.assetSeries.map((curve) => ({
      holdingId: curve.holdingId,
      name: curve.name,
      category: curve.category,
      color:
        holdingColors.get(curve.holdingId) ??
        CATEGORY_METADATA[curve.category].color,
      values: curve.valuesEur.slice(startIdx, endIdx + 1),
    }));

    const totalValues = pastStackedProjection.totalValuesEur.slice(
      startIdx,
      endIdx + 1,
    );

    const base100Series = performanceSummary.items
      .filter(
        (item) =>
          enabledHoldingIds.has(item.holding.id) &&
          item.result.yearlyPoints.length > 0,
      )
      .map((item) => {
        const pointByYear = new Map(
          item.result.yearlyPoints.map((pt) => [pt.year, pt.indexValue]),
        );
        return {
          holdingId: item.holding.id,
          name: item.holding.name,
          category: item.holding.category,
          color:
            holdingColors.get(item.holding.id) ??
            CATEGORY_METADATA[item.holding.category].color,
          values: years.map((y) => pointByYear.get(y) ?? null),
        };
      });

    return {
      years,
      stackedSeries,
      totalValues,
      base100Series,
    };
  }, [
    enabledHoldingIds,
    holdingColors,
    pastStackedProjection,
    pastZoom,
    performanceSummary.items,
    yearRange.endYear,
    yearRange.startYear,
  ]);

  const { zoomStartLabel, zoomEndLabel } = useMemo(() => {
    if (chartMode === 'future') {
      const visibleDays =
        (visibleFutureWindow.winEndTs - visibleFutureWindow.winStartTs) /
        (24 * 60 * 60 * 1000);
      const showDay = visibleDays < 2000;
      return {
        zoomStartLabel: formatTimestampShortEs(
          visibleFutureWindow.winStartTs,
          showDay,
        ),
        zoomEndLabel: formatTimestampShortEs(
          visibleFutureWindow.winEndTs,
          showDay,
        ),
      };
    }

    return {
      zoomStartLabel: String(
        visiblePastWindow.years[0] ?? yearRange.startYear,
      ),
      zoomEndLabel: String(
        visiblePastWindow.years[visiblePastWindow.years.length - 1] ??
          yearRange.endYear,
      ),
    };
  }, [
    chartMode,
    visibleFutureWindow.winEndTs,
    visibleFutureWindow.winStartTs,
    visiblePastWindow.years,
    yearRange.endYear,
    yearRange.startYear,
  ]);

  // Datos calculados del comparador entre 2 puntos (Pasado, Futuro e Histórico Mercado)
  const comparedRangeData = useMemo<ComparedRangeData | null>(() => {
    if (!compareRange) return null;

    if (chartMode === 'future') {
      const { timestamps, totalValues, series } = visibleFutureWindow;
      if (timestamps.length < 2) return null;

      const idxA = findNearestTimestampIndex(timestamps, compareRange[0]);
      const idxB = findNearestTimestampIndex(timestamps, compareRange[1]);
      const startIdx = Math.min(idxA, idxB);
      const endIdx = Math.max(idxA, idxB);

      const tsStart = timestamps[startIdx];
      const tsEnd = timestamps[endIdx];
      const metaStart = timelineMetaByTs.get(tsStart);
      const metaEnd = timelineMetaByTs.get(tsEnd);

      const startVal = totalValues[startIdx] ?? 0;
      const endVal = totalValues[endIdx] ?? 0;
      const deltaEur = roundTo2(endVal - startVal);
      const deltaPct =
        startVal > 0
          ? ((endVal - startVal) / startVal) * 100
          : endVal === 0
            ? 0
            : null;

      const assetDeltas: ComparedRangeAssetDelta[] = series
        .map((s) => {
          let firstIdx = -1;
          let lastIdx = -1;
          for (let i = startIdx; i <= endIdx; i += 1) {
            if ((s.values[i] ?? 0) > 0) {
              if (firstIdx === -1) firstIdx = i;
              lastIdx = i;
            }
          }
          if (firstIdx === -1 || lastIdx === -1) return null;
          const vA = s.values[firstIdx] ?? 0;
          const vB = s.values[lastIdx] ?? 0;
          return {
            id: s.holdingId,
            name: s.name,
            color: s.color,
            deltaPct: vA > 0 ? ((vB - vA) / vA) * 100 : null,
          };
        })
        .filter((x): x is ComparedRangeAssetDelta => x !== null);

      return {
        startAxisValue: tsStart,
        endAxisValue: tsEnd,
        startDateLabel: formatTimestampShortEs(tsStart, true),
        endDateLabel: formatTimestampShortEs(tsEnd, true),
        startTag: metaStart?.isToday
          ? 'Hoy'
          : metaStart?.isCheckpoint
            ? 'Cp.'
            : undefined,
        endTag: metaEnd?.isToday
          ? 'Hoy'
          : metaEnd?.isCheckpoint
            ? 'Cp.'
            : undefined,
        startValueEur: startVal,
        endValueEur: endVal,
        deltaEur,
        deltaPct,
        isPositive: deltaEur >= 0,
        showAssetBreakdown: !isAccumulated && assetDeltas.length > 1,
        assetDeltas,
      };
    }

    // MODO SECUNDARIO: HISTÓRICO MERCADO — subida acumulada total desde el origen real de cada activo
    const { years, totalValues, base100Series, stackedSeries } =
      visiblePastWindow;
    if (years.length < 2) return null;

    const maxIdx = years.length - 1;
    const idxA = Math.max(0, Math.min(maxIdx, Math.round(compareRange[0])));
    const idxB = Math.max(0, Math.min(maxIdx, Math.round(compareRange[1])));
    const startIdx = Math.min(idxA, idxB);
    const endIdx = Math.max(idxA, idxB);

    const startYear = years[startIdx];
    const endYear = years[endIdx];

    const totalRangeCalc = computeAvailableYearRangeReturn(
      totalValues,
      years,
      startIdx,
      endIdx,
    );
    const effStartIdx =
      totalRangeCalc.firstIdx !== -1 ? totalRangeCalc.firstIdx : startIdx;
    const effEndIdx =
      totalRangeCalc.lastIdx !== -1 ? totalRangeCalc.lastIdx : endIdx;

    const startVal = totalValues[effStartIdx] ?? 0;
    const endVal = totalValues[effEndIdx] ?? 0;
    const deltaEur = roundTo2(endVal - startVal);
    let deltaPct = totalRangeCalc.deltaPct;
    let cagrPct = totalRangeCalc.cagrPct;
    let effectiveRangeNote = totalRangeCalc.isPartial
      ? `Datos ${years[effStartIdx]}–${years[effEndIdx]}`
      : undefined;

    const assetDeltas: ComparedRangeAssetDelta[] = !isAccumulated
      ? base100Series.map((s) => {
          const res = computeAvailableYearRangeReturn(
            s.values,
            years,
            startIdx,
            endIdx,
            100,
          );
          return {
            id: s.holdingId,
            name: s.name,
            color: s.color,
            deltaPct: res.deltaPct,
            cagrPct: res.cagrPct,
            ...(res.isPartial && res.firstIdx !== -1 && res.lastIdx !== -1
              ? {
                  partialRangeLabel: `${years[res.firstIdx]}–${String(years[res.lastIdx]).slice(-2)}`,
                }
              : {}),
          };
        })
      : stackedSeries.map((s) => {
          const res = computeAvailableYearRangeReturn(
            s.values,
            years,
            startIdx,
            endIdx,
          );
          return {
            id: s.holdingId,
            name: s.name,
            color: s.color,
            deltaPct: res.deltaPct,
            cagrPct: res.cagrPct,
            ...(res.isPartial && res.firstIdx !== -1 && res.lastIdx !== -1
              ? {
                  partialRangeLabel: `${years[res.firstIdx]}–${String(years[res.lastIdx]).slice(-2)}`,
                }
              : {}),
          };
        });

    if (!isAccumulated && assetDeltas.length === 1) {
      const solo = assetDeltas[0];
      deltaPct = solo.deltaPct;
      cagrPct = solo.cagrPct ?? null;
      if (solo.partialRangeLabel) {
        effectiveRangeNote = `Datos ${solo.partialRangeLabel}`;
      }
    }

    return {
      startAxisValue: String(startYear),
      endAxisValue: String(endYear),
      startDateLabel: `Año ${startYear}`,
      endDateLabel: `Año ${endYear}`,
      startValueEur: startVal,
      endValueEur: endVal,
      deltaEur,
      deltaPct,
      cagrPct,
      effectiveRangeNote,
      isPositive: deltaPct !== null ? deltaPct >= 0 : deltaEur >= 0,
      showAssetBreakdown: !isAccumulated && assetDeltas.length > 0,
      assetDeltas,
    };
  }, [
    chartMode,
    compareRange,
    isAccumulated,
    timelineMetaByTs,
    visibleFutureWindow,
    visiblePastWindow,
  ]);

  // Variación estilo TradingView para selección simple (1 solo punto vs. punto inmediatamente anterior)
  const computeSinglePointTrend = useCallback(
    (axisVal: number | string | null): SinglePointTrendData | null => {
      if (axisVal === null) return null;

      if (chartMode === 'future') {
        const targetTs = Number(axisVal);
        if (
          !Number.isFinite(targetTs) ||
          visibleFutureWindow.timestamps.length === 0
        ) {
          return null;
        }

        const bestIdx = findNearestTimestampIndex(
          visibleFutureWindow.timestamps,
          targetTs,
        );
        const ts = visibleFutureWindow.timestamps[bestIdx];
        const meta = timelineMetaByTs.get(ts);
        const visibleDays =
          (visibleFutureWindow.winEndTs - visibleFutureWindow.winStartTs) /
          (24 * 60 * 60 * 1000);
        const showDay = Boolean(meta && !meta.isFuture) || visibleDays < 2000;
        const currVal = visibleFutureWindow.totalValues[bestIdx] ?? 0;

        let prevVal: number | null = null;
        if (bestIdx > 0) {
          prevVal = visibleFutureWindow.totalValues[bestIdx - 1] ?? null;
        } else {
          const fullPts = simulatedProjection.totalPoints;
          if (fullPts.length > 1) {
            for (let i = fullPts.length - 1; i >= 0; i -= 1) {
              if (fullPts[i][0] < ts - 1000) {
                prevVal = fullPts[i][1];
                break;
              }
            }
          }
        }

        const hasPrevious = prevVal !== null;
        const deltaEur = hasPrevious ? roundTo2(currVal - prevVal!) : 0;
        const deltaPct =
          hasPrevious && prevVal! > 0
            ? ((currVal - prevVal!) / prevVal!) * 100
            : hasPrevious && currVal === 0
              ? 0
              : null;

        return {
          dateLabel: formatTimestampShortEs(ts, showDay),
          tag: meta?.isToday
            ? 'Hoy'
            : meta?.isCheckpoint
              ? 'Cp.'
              : undefined,
          valueText: formatEur(currVal, privacyMode),
          compactValueText: formatCompactEur(currVal, privacyMode),
          deltaText: hasPrevious ? formatSignedEur(deltaEur, privacyMode) : null,
          compactDeltaText: hasPrevious
            ? formatSignedCompactEur(deltaEur, privacyMode)
            : null,
          deltaPct,
          isPositive: deltaEur >= 0,
          hasPrevious,
        };
      }

      let idx = -1;
      if (typeof axisVal === 'number') {
        idx = Math.round(axisVal);
      } else {
        idx = visiblePastWindow.years.findIndex((y) => String(y) === axisVal);
      }

      if (idx < 0 || idx >= visiblePastWindow.years.length) return null;
      const year = visiblePastWindow.years[idx];

      if (!isAccumulated && visiblePastWindow.base100Series.length === 1) {
        const solo = visiblePastWindow.base100Series[0];
        const currIdxVal = solo.values[idx];
        const prevIdxVal = idx > 0 ? solo.values[idx - 1] : null;
        if (typeof currIdxVal !== 'number') {
          return {
            dateLabel: `Año ${year}`,
            valueText: 'Sin datos',
            compactValueText: 'Sin datos',
            deltaText: null,
            compactDeltaText: null,
            deltaPct: null,
            isPositive: true,
            hasPrevious: false,
          };
        }

        const hasPrevious = typeof prevIdxVal === 'number' && prevIdxVal > 0;
        const deltaIdx = hasPrevious ? roundTo2(currIdxVal - prevIdxVal!) : 0;
        const deltaPct = hasPrevious
          ? ((currIdxVal - prevIdxVal!) / prevIdxVal!) * 100
          : null;
        const fmtIdx = (v: number) =>
          v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
        const signedDeltaIdx = `${deltaIdx > 0 ? '+' : ''}${fmtIdx(deltaIdx)}`;

        return {
          dateLabel: `Año ${year}`,
          valueText: `${fmtIdx(currIdxVal)} (Base 100)`,
          compactValueText: fmtIdx(currIdxVal),
          deltaText: hasPrevious ? signedDeltaIdx : null,
          compactDeltaText: hasPrevious ? signedDeltaIdx : null,
          deltaPct,
          isPositive: deltaIdx >= 0,
          hasPrevious,
        };
      }

      const currVal = visiblePastWindow.totalValues[idx] ?? 0;
      let prevVal: number | null = null;
      if (idx > 0) {
        prevVal = visiblePastWindow.totalValues[idx - 1] ?? null;
      } else {
        const fullIdx = year - yearRange.startYear;
        if (fullIdx > 0) {
          prevVal = pastStackedProjection.totalValuesEur[fullIdx - 1] ?? null;
        }
      }

      const hasPrevious = prevVal !== null;
      const deltaEur = hasPrevious ? roundTo2(currVal - prevVal!) : 0;
      const deltaPct =
        hasPrevious && prevVal! > 0
          ? ((currVal - prevVal!) / prevVal!) * 100
          : hasPrevious && currVal === 0
            ? 0
            : null;

      return {
        dateLabel: `Año ${year}`,
        valueText: formatEur(currVal, privacyMode),
        compactValueText: formatCompactEur(currVal, privacyMode),
        deltaText: hasPrevious ? formatSignedEur(deltaEur, privacyMode) : null,
        compactDeltaText: hasPrevious
          ? formatSignedCompactEur(deltaEur, privacyMode)
          : null,
        deltaPct,
        isPositive: deltaEur >= 0,
        hasPrevious,
      };
    },
    [
      chartMode,
      isAccumulated,
      pastStackedProjection.totalValuesEur,
      privacyMode,
      simulatedProjection.totalPoints,
      timelineMetaByTs,
      visibleFutureWindow,
      visiblePastWindow,
      yearRange.startYear,
    ],
  );

  const singlePointTrend = useMemo<SinglePointTrendData | null>(
    () =>
      compareRange !== null ? null : computeSinglePointTrend(activeAxisValue),
    [activeAxisValue, compareRange, computeSinglePointTrend],
  );

  const pinnedPointTrend = useMemo<SinglePointTrendData | null>(
    () =>
      compareRange !== null ? null : computeSinglePointTrend(pinnedAxisValue),
    [compareRange, computeSinglePointTrend, pinnedAxisValue],
  );

  const holdingIdSet = useMemo(
    () => new Set(state.holdings.map((h) => h.id)),
    [state.holdings],
  );

  // Sincronización directa en tiempo real (sin useDeferredValue): los donuts SVG corren en <0,1ms a 120–155 FPS
  const inspectedPoint = useMemo<InspectedPointData | null>(() => {
    if (activeAxisValue === null || compareRange !== null) {
      return null;
    }

    if (chartMode === 'future') {
      const targetTs = Number(activeAxisValue);
      if (
        !Number.isFinite(targetTs) ||
        visibleFutureWindow.timestamps.length === 0
      ) {
        return null;
      }

      const bestIdx = findNearestTimestampIndex(
        visibleFutureWindow.timestamps,
        targetTs,
      );

      const ts = visibleFutureWindow.timestamps[bestIdx];
      const meta = timelineMetaByTs.get(ts);
      const visibleDays =
        (visibleFutureWindow.winEndTs - visibleFutureWindow.winStartTs) /
        (24 * 60 * 60 * 1000);
      const showDay = Boolean(meta && !meta.isFuture) || visibleDays < 2000;
      const totalVal = visibleFutureWindow.totalValues[bestIdx] ?? 0;

      const activeSeriesById = new Map(
        visibleFutureWindow.series.map((s) => [s.holdingId, s]),
      );

      const orderedRows: InspectorAssetSlice[] = [];
      const seenIds = new Set<string>();

      for (const item of performanceSummary.items) {
        const h = item.holding;
        seenIds.add(h.id);
        const activeSeries = activeSeriesById.get(h.id);
        const isEnabled = enabledHoldingIds.has(h.id);
        const val =
          isEnabled && activeSeries ? (activeSeries.values[bestIdx] ?? 0) : 0;

        orderedRows.push({
          id: h.id,
          name: h.name,
          category: h.category,
          color:
            activeSeries?.color ??
            holdingColors.get(h.id) ??
            CATEGORY_METADATA[h.category].color,
          valueEur: val,
          valueText: isEnabled ? formatEur(val, privacyMode) : '—',
          ...(isEnabled
            ? { shareText: formatInspectorSharePct(val, totalVal) }
            : {}),
          enabled: isEnabled,
          toggleable: true,
        });
      }

      for (const s of visibleFutureWindow.series) {
        if (seenIds.has(s.holdingId) || s.holdingId === SALARY_CASH_ID) {
          continue;
        }
        seenIds.add(s.holdingId);
        const val = s.values[bestIdx] ?? 0;
        orderedRows.push({
          id: s.holdingId,
          name: s.name,
          category: s.category,
          color: s.color,
          valueEur: val,
          valueText: formatEur(val, privacyMode),
          shareText: formatInspectorSharePct(val, totalVal),
          enabled: true,
          toggleable: false,
        });
      }

      const showSalaryBucket =
        isSalaryCashEnabled ||
        simulatedProjection.monthlyInvertibleTodayEur > 0 ||
        simulationPlan.operations.length > 0;
      if (showSalaryBucket) {
        const salarySeries = activeSeriesById.get(SALARY_CASH_ID);
        const val =
          isSalaryCashEnabled && salarySeries
            ? (salarySeries.values[bestIdx] ?? 0)
            : 0;
        orderedRows.push({
          id: SALARY_CASH_ID,
          name: SALARY_CASH_NAME,
          category: 'non_remunerated_account',
          color: '#64748b',
          valueEur: val,
          valueText: isSalaryCashEnabled ? formatEur(val, privacyMode) : '—',
          ...(isSalaryCashEnabled
            ? { shareText: formatInspectorSharePct(val, totalVal) }
            : {}),
          enabled: isSalaryCashEnabled,
          toggleable: true,
        });
      }

      const deficitWarning =
        meta?.hasDeficit && meta.deficitLabels && meta.deficitLabels.length > 0
          ? meta.deficitLabels.join(' · ')
          : undefined;

      const taxesNote =
        meta?.cumulativeTaxesEur && meta.cumulativeTaxesEur > 0
          ? `Impuestos acum.: ${formatCompactEur(meta.cumulativeTaxesEur, privacyMode)}`
          : undefined;

      const combinedNote = [meta?.note, taxesNote].filter(Boolean).join(' · ');

      return {
        title: formatTimestampShortEs(ts, showDay),
        badge: meta?.hasDeficit
          ? { label: 'Sin efectivo', tone: 'deficit' }
          : meta?.isToday
            ? { label: 'Hoy', tone: 'today' }
            : meta?.isCheckpoint
              ? { label: 'Checkpoint', tone: 'checkpoint' }
              : undefined,
        ...(combinedNote ? { note: combinedNote } : {}),
        deficitWarning,
        totalEur: totalVal,
        totalText: formatEur(totalVal, privacyMode),
        rows: orderedRows,
      };
    }

    let idx = -1;
    if (typeof activeAxisValue === 'number') {
      idx = Math.round(activeAxisValue);
    } else {
      idx = visiblePastWindow.years.findIndex(
        (y) => String(y) === activeAxisValue,
      );
    }

    if (idx < 0 || idx >= visiblePastWindow.years.length) return null;
    const year = visiblePastWindow.years[idx];
    const pastTotalEur = visiblePastWindow.totalValues[idx] ?? 0;

    const stackedById = new Map(
      visiblePastWindow.stackedSeries.map((s) => [s.holdingId, s]),
    );
    const base100ById = new Map(
      visiblePastWindow.base100Series.map((s) => [s.holdingId, s]),
    );

    const orderedPastRows: InspectorAssetSlice[] = performanceSummary.items.map(
      (item) => {
        const h = item.holding;
        const isEnabled = enabledHoldingIds.has(h.id);
        const stacked = stackedById.get(h.id);
        const b100 = base100ById.get(h.id);
        const eurVal = isEnabled && stacked ? (stacked.values[idx] ?? 0) : 0;
        const b100Val = isEnabled && b100 ? b100.values[idx] : null;
        const color =
          stacked?.color ??
          b100?.color ??
          holdingColors.get(h.id) ??
          CATEGORY_METADATA[h.category].color;

        if (!isEnabled) {
          return {
            id: h.id,
            name: h.name,
            category: h.category,
            color,
            valueEur: 0,
            valueText: '—',
            enabled: false,
            toggleable: holdingIdSet.has(h.id),
          };
        }

        return {
          id: h.id,
          name: h.name,
          category: h.category,
          color,
          valueEur: eurVal,
          valueText: isAccumulated
            ? formatEur(eurVal, privacyMode)
            : typeof b100Val === 'number'
              ? `${b100Val.toLocaleString('es-ES', { maximumFractionDigits: 1 })} (Base 100)`
              : '—',
          shareText: formatInspectorSharePct(eurVal, pastTotalEur),
          enabled: true,
          toggleable: holdingIdSet.has(h.id),
        };
      },
    );

    return {
      title: isAccumulated ? `Año ${year}` : `Año ${year} · Base 100`,
      totalEur: pastTotalEur,
      ...(isAccumulated
        ? { totalText: formatEur(pastTotalEur, privacyMode) }
        : {}),
      rows: orderedPastRows,
    };
  }, [
    activeAxisValue,
    chartMode,
    compareRange,
    enabledHoldingIds,
    holdingColors,
    holdingIdSet,
    isAccumulated,
    isSalaryCashEnabled,
    performanceSummary.items,
    privacyMode,
    simulatedProjection.monthlyInvertibleTodayEur,
    simulationPlan.operations.length,
    timelineMetaByTs,
    visibleFutureWindow,
    visiblePastWindow,
  ]);

  const chartOption = useMemo<EChartsOption>((): EChartsOption => {
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const gridLine = isDark
      ? 'rgba(148, 163, 184, 0.12)'
      : 'rgba(15, 23, 42, 0.08)';
    const totalLineColor = isDark ? '#ffffff' : '#0f172a';
    const todayAccentColor = isDark ? '#38bdf8' : '#4f46e5';

    const pinnedLineColor = pinnedPointTrend?.hasPrevious
      ? pinnedPointTrend.isPositive
        ? '#10b981'
        : '#f43f5e'
      : isDark
        ? '#818cf8'
        : '#4f46e5';

    const headlessAxisTooltip = {
      trigger: 'axis' as const,
      alwaysShowContent: false,
      backgroundColor: 'transparent',
      borderWidth: 0,
      padding: 0,
      extraCssText:
        'display:none !important;box-shadow:none !important;pointer-events:none !important;',
      axisPointer: {
        type: 'line' as const,
        lineStyle: {
          color: isDark
            ? 'rgba(148, 163, 184, 0.55)'
            : 'rgba(71, 85, 105, 0.45)',
          width: 1,
          type: 'dashed' as const,
        },
      },
      formatter: () => '',
    };

    if (chartMode === 'future') {
      const {
        winStartTs,
        winEndTs,
        series,
        totalValues,
        totalPoints,
        deficitRanges,
      } = visibleFutureWindow;

      let visibleMaxEur = 0;
      if (isAccumulated) {
        for (const v of totalValues) {
          if (v > visibleMaxEur) visibleMaxEur = v;
        }
      } else {
        for (const s of series) {
          for (const v of s.values) {
            if (v > visibleMaxEur) visibleMaxEur = v;
          }
        }
      }
      const dynamicYMax = niceAxisMax(visibleMaxEur);

      const windowSpanMs = Math.max(1, winEndTs - winStartTs);
      const markLineEntries: Array<{
        xAxis: number;
        lineStyle: {
          type: 'dashed' | 'solid';
          color: string;
          width: number;
          opacity?: number;
        };
        label: {
          show: boolean;
          formatter: string;
          position: 'insideEndTop';
          rotate: number;
          distance: number;
          offset?: [number, number];
          align: 'left' | 'right' | 'center';
          color: string;
          fontSize: number;
          fontWeight: number;
        };
      }> = [];

      // 1. Raya vertical en HOY
      const todayVisible =
        simulatedProjection.todayTimestampMs >= winStartTs - 1000 &&
        simulatedProjection.todayTimestampMs <= winEndTs + 1000;
      if (todayVisible) {
        const todayRatio =
          (simulatedProjection.todayTimestampMs - winStartTs) / windowSpanMs;
        markLineEntries.push({
          xAxis: simulatedProjection.todayTimestampMs,
          lineStyle: {
            type: 'dashed',
            color: todayAccentColor,
            width: 1.6,
          },
          label: {
            show: true,
            formatter: 'Hoy',
            position: 'insideEndTop',
            rotate: 0,
            distance: 4,
            align:
              todayRatio < 0.15
                ? 'left'
                : todayRatio > 0.85
                  ? 'right'
                  : 'center',
            color: todayAccentColor,
            fontSize: 10,
            fontWeight: 700,
          },
        });
      }

      // 2. Raya vertical en el inicio de CADA operación futura (no completada)
      const futureOpMarkers = simulationPlan.operations
        .map((op) => {
          const resolved = simulatedProjection.resolvedOperations[op.id];
          if (!resolved || resolved.status === 'completed') return null;
          const ts = dateKeyToUtcNoonMs(resolved.startDate);
          if (ts <= simulatedProjection.todayTimestampMs + 1000) return null;
          if (ts < winStartTs - 1000 || ts > winEndTs + 1000) return null;

          const color =
            op.kind === 'sell'
              ? (simulatedProjection.saleMetricsByOpId[op.id]?.rateStyle
                  .rgbColor ?? OPERATION_LINE_COLORS.sell)
              : OPERATION_LINE_COLORS[op.kind];

          return { op, ts, color };
        })
        .filter(
          (
            item,
          ): item is {
            op: (typeof simulationPlan.operations)[number];
            ts: number;
            color: string;
          } => item !== null,
        )
        .sort((a, b) => a.ts - b.ts);

      let prevMarkerRatio = -1;
      let labelTier = 0;

      for (const marker of futureOpMarkers) {
        const ratio = (marker.ts - winStartTs) / windowSpanMs;
        if (prevMarkerRatio >= 0 && ratio - prevMarkerRatio < 0.13) {
          labelTier = (labelTier + 1) % 3;
        } else {
          labelTier = 0;
        }
        prevMarkerRatio = ratio;

        markLineEntries.push({
          xAxis: marker.ts,
          lineStyle: {
            type: 'dashed',
            color: marker.color,
            width: 1.25,
            opacity: 0.78,
          },
          label: {
            show: isDesktop || isFullscreen || futureOpMarkers.length <= 4,
            formatter: truncateName(
              marker.op.name,
              isDesktop || isFullscreen ? 15 : 10,
            ),
            position: 'insideEndTop',
            rotate: 0,
            distance: 4,
            offset: [0, labelTier * 14],
            align: ratio < 0.14 ? 'left' : ratio > 0.86 ? 'right' : 'center',
            color: marker.color,
            fontSize: 9,
            fontWeight: 700,
          },
        });
      }

      // 3. Línea de referencia fija cuando el usuario ha clicado 1 punto (verde si sube, rojo si baja)
      let pinnedSnappedTs: number | null = null;
      if (pinnedAxisValue !== null && comparedRangeData === null) {
        const rawPinnedTs = Number(pinnedAxisValue);
        if (
          Number.isFinite(rawPinnedTs) &&
          visibleFutureWindow.timestamps.length > 0 &&
          rawPinnedTs >= winStartTs - 1000 &&
          rawPinnedTs <= winEndTs + 1000
        ) {
          const snappedIdx = findNearestTimestampIndex(
            visibleFutureWindow.timestamps,
            rawPinnedTs,
          );
          pinnedSnappedTs = visibleFutureWindow.timestamps[snappedIdx] ?? null;
          if (pinnedSnappedTs !== null) {
            markLineEntries.push({
              xAxis: pinnedSnappedTs,
              lineStyle: {
                type: 'solid',
                color: pinnedLineColor,
                width: 1.6,
                opacity: 0.85,
              },
              label: {
                show: false,
                formatter: '',
                position: 'insideEndTop',
                rotate: 0,
                distance: 0,
                align: 'center',
                color: pinnedLineColor,
                fontSize: 9,
                fontWeight: 600,
              },
            });
          }
        }
      }

      // 4. Dos líneas verticales + sombreado del comparador táctil (2 dedos / Shift+arrastrar)
      const markAreaData: Array<
        [
          { xAxis: number; itemStyle?: { color: string } },
          { xAxis: number },
        ]
      > = deficitRanges.map(([start, end]) => [
        { ...start, itemStyle: { color: 'rgba(239, 68, 68, 0.16)' } },
        end,
      ]);

      if (
        comparedRangeData &&
        typeof comparedRangeData.startAxisValue === 'number' &&
        typeof comparedRangeData.endAxisValue === 'number'
      ) {
        const rangeColor = comparedRangeData.isPositive ? '#10b981' : '#f43f5e';
        const rangeAreaColor = comparedRangeData.isPositive
          ? isDark
            ? 'rgba(16, 185, 129, 0.18)'
            : 'rgba(16, 185, 129, 0.14)'
          : isDark
            ? 'rgba(244, 63, 94, 0.18)'
            : 'rgba(244, 63, 94, 0.14)';

        const rangeLinePoints =
          comparedRangeData.startAxisValue === comparedRangeData.endAxisValue
            ? [comparedRangeData.startAxisValue]
            : [
                comparedRangeData.startAxisValue,
                comparedRangeData.endAxisValue,
              ];

        for (const xVal of rangeLinePoints) {
          markLineEntries.push({
            xAxis: xVal,
            lineStyle: {
              type: 'solid',
              color: rangeColor,
              width: 1.6,
              opacity: 0.9,
            },
            label: {
              show: false,
              formatter: '',
              position: 'insideEndTop',
              rotate: 0,
              distance: 0,
              align: 'center',
              color: rangeColor,
              fontSize: 9,
              fontWeight: 700,
            },
          });
        }

        if (comparedRangeData.endAxisValue > comparedRangeData.startAxisValue) {
          markAreaData.push([
            {
              xAxis: comparedRangeData.startAxisValue,
              itemStyle: { color: rangeAreaColor },
            },
            { xAxis: comparedRangeData.endAxisValue },
          ]);
        }
      }

      const combinedMarkLine = {
        silent: true,
        symbol: ['none', 'none'] as [string, string],
        data: markLineEntries,
      };

      const combinedMarkArea = {
        silent: true,
        data: markAreaData,
      };

      let visibleCheckpointsCount = 0;
      for (const [ts] of totalPoints) {
        if (timelineMetaByTs.get(ts)?.isCheckpoint) {
          visibleCheckpointsCount += 1;
        }
      }
      const showCheckpointDots = visibleCheckpointsCount <= 28;
      const isDenseCurve = totalPoints.length > 100;

      if (isAccumulated) {
        const stackedSeries = series.map((s) => ({
          name: truncateName(s.name, isDesktop ? 24 : 18),
          type: 'line' as const,
          stack: 'wealth-stack',
          stackStrategy: 'all' as const,
          smooth: false,
          showSymbol: false,
          clip: true,
          lineStyle: { width: isDenseCurve ? 1.2 : 1.5, color: s.color },
          itemStyle: { color: s.color },
          areaStyle: {
            color: s.color,
            opacity: s.isHistoricalClosed ? 0.25 : isDark ? 0.42 : 0.34,
          },
          emphasis: { disabled: true },
          data: s.points,
        }));

        const compareStartTs =
          comparedRangeData &&
          typeof comparedRangeData.startAxisValue === 'number'
            ? comparedRangeData.startAxisValue
            : null;
        const compareEndTs =
          comparedRangeData &&
          typeof comparedRangeData.endAxisValue === 'number'
            ? comparedRangeData.endAxisValue
            : null;
        const compareDotColor = comparedRangeData?.isPositive
          ? '#10b981'
          : '#f43f5e';

        // Curva ligera: solo crea objetos de estilo para los pocos puntos con marcador visible
        const totalData = totalPoints.map((pt) => {
          const ts = pt[0];
          const meta = timelineMetaByTs.get(ts);
          const isCompareEndpoint =
            ts === compareStartTs || ts === compareEndTs;
          const isPinnedSingle = ts === pinnedSnappedTs;
          const isDeficit = Boolean(meta?.hasDeficit);
          const isCp = Boolean(meta?.isCheckpoint);
          const isToday = Boolean(meta?.isToday);
          const showDot =
            isCompareEndpoint ||
            isPinnedSingle ||
            isDeficit ||
            isToday ||
            (showCheckpointDots && isCp);

          if (!showDot) return pt;

          return {
            value: pt,
            symbol: 'circle',
            symbolSize:
              isCompareEndpoint || isPinnedSingle
                ? 8
                : isDeficit
                  ? 8
                  : isToday
                    ? 7
                    : 5,
            itemStyle: isCompareEndpoint
              ? {
                  color: compareDotColor,
                  borderColor: '#ffffff',
                  borderWidth: 2,
                }
              : isPinnedSingle
                ? {
                    color: pinnedLineColor,
                    borderColor: '#ffffff',
                    borderWidth: 2,
                  }
                : isDeficit
                  ? {
                      color: '#ef4444',
                      borderColor: '#ffffff',
                      borderWidth: 1.5,
                    }
                  : isToday
                    ? {
                        color: todayAccentColor,
                        borderColor: totalLineColor,
                        borderWidth: 2,
                      }
                    : { color: totalLineColor },
          };
        });

        const totalSeries = {
          name: 'Total Acumulado',
          type: 'line' as const,
          smooth: false,
          symbol: 'none',
          showSymbol: true,
          clip: true,
          z: 20,
          lineStyle: {
            width: isDenseCurve ? 2 : 2.6,
            color: totalLineColor,
          },
          itemStyle: { color: totalLineColor },
          emphasis: { disabled: true },
          markLine: combinedMarkLine,
          markArea: combinedMarkArea,
          data: totalData,
        };

        const option: EChartsOption = {
          backgroundColor: 'transparent',
          animation: false,
          tooltip: headlessAxisTooltip,
          legend: { show: false },
          grid: {
            left: 6,
            right: 12,
            top: chartReservedTopPx,
            bottom: 2,
            containLabel: true,
          },
          xAxis: {
            type: 'time',
            min: winStartTs,
            max: winEndTs,
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: textSecondary, fontSize: 10 },
          },
          yAxis: {
            type: 'value',
            min: 0,
            ...(dynamicYMax !== undefined ? { max: dynamicYMax } : {}),
            splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
            axisLabel: {
              color: textSecondary,
              fontSize: 10,
              formatter: (val: number) => formatCompactEur(val, privacyMode),
            },
          },
          series: [...stackedSeries, totalSeries],
        };

        return option;
      }

      const lineSeries = series.map((s, idx) => ({
        name: truncateName(s.name, isDesktop ? 24 : 18),
        type: 'line' as const,
        smooth: false,
        showSymbol: false,
        clip: true,
        lineStyle: { width: isDenseCurve ? 1.8 : 2.2, color: s.color },
        itemStyle: { color: s.color },
        emphasis: { disabled: true },
        ...(idx === 0
          ? { markLine: combinedMarkLine, markArea: combinedMarkArea }
          : {}),
        data: s.points,
      }));

      const option: EChartsOption = {
        backgroundColor: 'transparent',
        animation: false,
        tooltip: headlessAxisTooltip,
        legend: { show: false },
        grid: {
          left: 6,
          right: 12,
          top: chartReservedTopPx,
          bottom: 2,
          containLabel: true,
        },
        xAxis: {
          type: 'time',
          min: winStartTs,
          max: winEndTs,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: textSecondary, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          min: 0,
          ...(dynamicYMax !== undefined ? { max: dynamicYMax } : {}),
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
          axisLabel: {
            color: textSecondary,
            fontSize: 10,
            formatter: (val: number) => formatCompactEur(val, privacyMode),
          },
        },
        series: lineSeries,
      };

      return option;
    }

    // MODO SECUNDARIO: HISTÓRICO MERCADO (Años 1990–2026)
    const { years, stackedSeries, totalValues, base100Series } =
      visiblePastWindow;

    const pinnedPastYearLabel =
      pinnedAxisValue !== null && comparedRangeData === null
        ? typeof pinnedAxisValue === 'number'
          ? years[Math.round(pinnedAxisValue)] !== undefined
            ? String(years[Math.round(pinnedAxisValue)])
            : null
          : years.includes(Number(pinnedAxisValue))
            ? String(pinnedAxisValue)
            : null
        : null;

    const pastMarkLineData: Array<{
      xAxis: string;
      lineStyle: { type: 'solid'; color: string; width: number };
    }> = [];

    if (pinnedPastYearLabel) {
      pastMarkLineData.push({
        xAxis: pinnedPastYearLabel,
        lineStyle: {
          type: 'solid',
          color: pinnedLineColor,
          width: 1.6,
        },
      });
    }

    const pastMarkAreaData: Array<
      [{ xAxis: string; itemStyle?: { color: string } }, { xAxis: string }]
    > = [];

    if (
      comparedRangeData &&
      typeof comparedRangeData.startAxisValue === 'string' &&
      typeof comparedRangeData.endAxisValue === 'string'
    ) {
      const rangeColor = comparedRangeData.isPositive ? '#10b981' : '#f43f5e';
      const rangeAreaColor = comparedRangeData.isPositive
        ? isDark
          ? 'rgba(16, 185, 129, 0.18)'
          : 'rgba(16, 185, 129, 0.14)'
        : isDark
          ? 'rgba(244, 63, 94, 0.18)'
          : 'rgba(244, 63, 94, 0.14)';

      pastMarkLineData.push({
        xAxis: comparedRangeData.startAxisValue,
        lineStyle: { type: 'solid', color: rangeColor, width: 1.6 },
      });
      if (comparedRangeData.endAxisValue !== comparedRangeData.startAxisValue) {
        pastMarkLineData.push({
          xAxis: comparedRangeData.endAxisValue,
          lineStyle: { type: 'solid', color: rangeColor, width: 1.6 },
        });
        pastMarkAreaData.push([
          {
            xAxis: comparedRangeData.startAxisValue,
            itemStyle: { color: rangeAreaColor },
          },
          { xAxis: comparedRangeData.endAxisValue },
        ]);
      }
    }

    const pastMarkLine = {
      silent: true,
      symbol: ['none', 'none'] as [string, string],
      label: { show: false },
      data: pastMarkLineData,
    };

    const pastCompareMarkArea = {
      silent: true,
      data: pastMarkAreaData,
    };

    if (isAccumulated) {
      const areaSeries = stackedSeries.map((s) => ({
        name: truncateName(s.name, isDesktop ? 24 : 18),
        type: 'line' as const,
        stack: 'wealth-stack',
        stackStrategy: 'all' as const,
        smooth: 0.2,
        showSymbol: false,
        lineStyle: { width: 1.5, color: s.color },
        itemStyle: { color: s.color },
        areaStyle: {
          color: s.color,
          opacity: isDark ? 0.42 : 0.34,
        },
        emphasis: { disabled: true },
        data: [...s.values],
      }));

      const totalSeries = {
        name: 'Total Acumulado',
        type: 'line' as const,
        smooth: 0.2,
        showSymbol: false,
        z: 20,
        lineStyle: {
          width: 2.6,
          color: totalLineColor,
        },
        itemStyle: { color: totalLineColor },
        emphasis: { disabled: true },
        markLine: pastMarkLine,
        markArea: pastCompareMarkArea,
        data: [...totalValues],
      };

      const option: EChartsOption = {
        backgroundColor: 'transparent',
        animation: false,
        tooltip: headlessAxisTooltip,
        legend: { show: false },
        grid: {
          left: 6,
          right: 12,
          top: chartReservedTopPx,
          bottom: 2,
          containLabel: true,
        },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: years.map(String),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: textSecondary, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          min: 0,
          splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
          axisLabel: {
            color: textSecondary,
            fontSize: 10,
            formatter: (val: number) => formatCompactEur(val, privacyMode),
          },
        },
        series: [...areaSeries, totalSeries],
      };

      return option;
    }

    const lineSeries = base100Series.map((s, idx) => ({
      name: truncateName(s.name, isDesktop ? 24 : 18),
      type: 'line' as const,
      smooth: 0.2,
      showSymbol: years.length <= 12,
      symbolSize: 5,
      connectNulls: false,
      lineStyle: { width: 2.2, color: s.color },
      itemStyle: { color: s.color },
      emphasis: { disabled: true },
      ...(idx === 0
        ? { markLine: pastMarkLine, markArea: pastCompareMarkArea }
        : {}),
      data: [...s.values],
    }));

    const option: EChartsOption = {
      backgroundColor: 'transparent',
      animation: false,
      tooltip: headlessAxisTooltip,
      legend: { show: false },
      grid: {
        left: 6,
        right: 12,
        top: chartReservedTopPx,
        bottom: 2,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: years.map(String),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: textSecondary, fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        axisLabel: {
          color: textSecondary,
          fontSize: 10,
          formatter: (val: number) => `${Math.round(val)}`,
        },
      },
      series: lineSeries,
    };

    return option;
  }, [
    chartMode,
    chartReservedTopPx,
    comparedRangeData,
    isAccumulated,
    isDark,
    isDesktop,
    isFullscreen,
    pinnedAxisValue,
    pinnedPointTrend,
    privacyMode,
    simulatedProjection.resolvedOperations,
    simulatedProjection.saleMetricsByOpId,
    simulatedProjection.todayTimestampMs,
    simulationPlan.operations,
    timelineMetaByTs,
    visibleFutureWindow,
    visiblePastWindow,
  ]);

  const hasEnabledAssets =
    enabledHoldingIds.size > 0 ||
    isSalaryCashEnabled ||
    simulatedProjection.assetSeries.length > 0;
  const activeFinalTotalEur =
    chartMode === 'future'
      ? simulatedProjection.finalTotalEur
      : pastStackedProjection.finalTotalEur;

  const {
    activeSelectionWeightedCagr,
    selectedAmountEur,
    selectedShareOfTotalPct,
  } = useMemo(() => {
    let weightedSum = 0;
    let coveredAmount = 0;
    let totalSelected = 0;

    for (const item of performanceSummary.items) {
      if (!enabledHoldingIds.has(item.holding.id)) continue;
      const amount = Math.max(0, item.holding.amountEur);
      totalSelected += amount;

      const exactRate = item.result.exactCagrPct;
      if (exactRate !== null && amount > 0) {
        coveredAmount += amount;
        weightedSum += amount * exactRate;
      }
    }

    return {
      activeSelectionWeightedCagr:
        coveredAmount > 0 ? weightedSum / coveredAmount : null,
      selectedAmountEur: totalSelected,
      selectedShareOfTotalPct:
        performanceSummary.totalAmountEur > 0
          ? (totalSelected / performanceSummary.totalAmountEur) * 100
          : 0,
    };
  }, [
    enabledHoldingIds,
    performanceSummary.items,
    performanceSummary.totalAmountEur,
  ]);

  const selectionCagrBadgeTone =
    activeSelectionWeightedCagr === null
      ? 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
      : activeSelectionWeightedCagr > 0.05
        ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
        : activeSelectionWeightedCagr < -0.05
          ? 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300'
          : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';

  const hasSalaryBucketOption =
    simulatedProjection.monthlyInvertibleTodayEur > 0 ||
    simulationPlan.operations.length > 0;
  const totalToggleableAssetsCount =
    performanceSummary.items.length + (hasSalaryBucketOption ? 1 : 0);
  const enabledAssetsCount =
    enabledHoldingIds.size +
    (hasSalaryBucketOption && isSalaryCashEnabled ? 1 : 0);

  // En pantalla completa: el inspector se acopla en el mismo cajón fijo (sin tapar el gráfico ni cambiar altura en hover)
  const showFullscreenInspector =
    isFullscreen &&
    Boolean(inspectedPoint) &&
    (pinnedAxisValue !== null || fullscreenDrawerTab !== 'closed');
  const isFullscreenSlotVisible =
    isFullscreen && (showFullscreenInspector || fullscreenDrawerTab !== 'closed');

  const firstDeficit = simulatedProjection.deficits[0];

  const isCashEnabledInChart = useMemo(() => {
    if (chartMode === 'future') {
      return visibleFutureWindow.series.some(
        (s) => CATEGORY_METADATA[s.category].group === 'cash',
      );
    }
    return state.holdings.some(
      (h) =>
        CATEGORY_METADATA[h.category].group === 'cash' &&
        enabledHoldingIds.has(h.id),
    );
  }, [chartMode, enabledHoldingIds, state.holdings, visibleFutureWindow.series]);

  const isInvestmentEnabledInChart = useMemo(() => {
    if (chartMode === 'future') {
      return visibleFutureWindow.series.some(
        (s) => CATEGORY_METADATA[s.category].group === 'investment',
      );
    }
    return state.holdings.some(
      (h) =>
        CATEGORY_METADATA[h.category].group === 'investment' &&
        enabledHoldingIds.has(h.id),
    );
  }, [chartMode, enabledHoldingIds, state.holdings, visibleFutureWindow.series]);

  // Memorizado y montado UNA SOLA VEZ en el DOM (nunca duplicado entre móvil y PC)
  const leftStackPanels = useMemo(
    () => (
      <div className="space-y-4">
        <CheckpointsManagerPanel
          privacyMode={privacyMode}
          onNotify={onNotify}
        />
        <CashflowPanel privacyMode={privacyMode} />
        <OperationsTimelinePanel
          privacyMode={privacyMode}
          isDesktop={isDesktop}
          effectiveHorizonYears={effectiveHorizonYears}
          minRequiredHorizonYears={simulatedProjection.minRequiredHorizonYears}
          resolvedOperations={simulatedProjection.resolvedOperations}
          saleMetricsByOpId={simulatedProjection.saleMetricsByOpId}
          transferMetricsByOpId={simulatedProjection.transferMetricsByOpId}
          preTransferBalancesByOpId={
            simulatedProjection.preTransferBalancesByOpId
          }
          projectedBalancesTimeline={
            simulatedProjection.projectedBalancesTimeline
          }
          inflationRatePct={inflationRatePct}
          onOpenTaxSettings={handleOpenTaxModal}
          onNotify={onNotify}
        />
      </div>
    ),
    [
      effectiveHorizonYears,
      handleOpenTaxModal,
      inflationRatePct,
      isDesktop,
      onNotify,
      privacyMode,
      simulatedProjection.minRequiredHorizonYears,
      simulatedProjection.preTransferBalancesByOpId,
      simulatedProjection.projectedBalancesTimeline,
      simulatedProjection.resolvedOperations,
      simulatedProjection.saleMetricsByOpId,
      simulatedProjection.transferMetricsByOpId,
    ],
  );

  const chartStickyTop = isDesktop
    ? '0px'
    : 'var(--sticky-header-height, 0px)';
  const assetBannerStickyTop = isDesktop
    ? 'calc(var(--sticky-chart-height, 0px) - 1px)'
    : 'calc(var(--sticky-header-height, 0px) + var(--sticky-chart-height, 0px) - 1px)';

  // Lista de activos memorizada para evitar reconciliaciones durante gestos de la gráfica
  const assetListSection = useMemo(
    () => (
      <div>
        <div
          style={{ top: assetBannerStickyTop }}
          className="sticky z-10 bg-slate-50 dark:bg-slate-950"
        >
          <div className="flex flex-col gap-1.5 rounded-t-2xl border border-slate-200/90 bg-white px-3 py-2 shadow-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2 sm:px-4 sm:py-3 dark:border-slate-800/90 dark:bg-slate-900">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
                  <span className="sm:hidden">
                    Activos ({yearRange.startYear}–{yearRange.endYear})
                  </span>
                  <span className="hidden sm:inline">
                    Activos en los Gráficos y Rentabilidad Media (
                    {yearRange.startYear}–{yearRange.endYear})
                  </span>
                </h3>

                {performanceSummary.items.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                    <span
                      title="Media anual ponderada (CAGR) de los activos marcados"
                      className={`tabular-nums-pro inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0 text-[10px] font-bold sm:gap-1 sm:px-2 sm:py-0.5 sm:text-[11px] ${selectionCagrBadgeTone}`}
                    >
                      {activeSelectionWeightedCagr !== null &&
                        activeSelectionWeightedCagr > 0.05 && (
                          <TrendingUp className="h-2.5 w-2.5 shrink-0 sm:h-3 sm:w-3" />
                        )}
                      {activeSelectionWeightedCagr !== null &&
                        activeSelectionWeightedCagr < -0.05 && (
                          <TrendingDown className="h-2.5 w-2.5 shrink-0 sm:h-3 sm:w-3" />
                        )}
                      <span>
                        <span className="hidden sm:inline">Media: </span>
                        {activeSelectionWeightedCagr !== null
                          ? `${formatSignedPct(activeSelectionWeightedCagr)}/a`
                          : '—'}
                      </span>
                    </span>

                    <span
                      title={`${formatEur(selectedAmountEur, privacyMode)} de ${formatEur(performanceSummary.totalAmountEur, privacyMode)}`}
                      className={`tabular-nums-pro inline-flex items-center rounded-full border px-1.5 py-0 text-[10px] font-semibold sm:px-2 sm:py-0.5 sm:text-[11px] ${
                        selectedShareOfTotalPct > 0
                          ? 'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {formatPercent(selectedShareOfTotalPct, 1)}
                      <span className="hidden sm:inline">
                        &nbsp;del total
                      </span>
                    </span>
                  </div>
                )}
              </div>

              <p className="mt-0.5 hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
                Marca o desmarca cada activo para incluirlo en ambos gráficos
                (efectivo desactivado por defecto)
              </p>
            </div>

            {performanceSummary.items.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={handleSelectInvestmentsOnly}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 sm:py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  Solo inversiones
                </button>
                <button
                  type="button"
                  onClick={handleSelectCashOnly}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 sm:py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  Solo efectivo
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllHoldings}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 sm:py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={handleClearAllHoldings}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 sm:py-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  Ninguno
                </button>
              </div>
            )}
          </div>
        </div>

        {performanceSummary.items.length === 0 ? (
          <div className="rounded-b-2xl border-x border-b border-slate-200/90 bg-white p-6 text-center text-xs text-slate-500 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/75 dark:text-slate-400">
            Aún no tienes posiciones en tu cartera.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-b-2xl border-x border-b border-slate-200/90 bg-white shadow-sm dark:divide-slate-800/70 dark:border-slate-800/90 dark:bg-slate-900/75">
            {performanceSummary.items.map((item) => {
              const catMeta = CATEGORY_METADATA[item.holding.category];
              const lineColor =
                holdingColors.get(item.holding.id) ?? catMeta.color;
              const checked = enabledHoldingIds.has(item.holding.id);
              const cagr = item.result.cagrPct;
              const spreadAppliedPct = applyFees
                ? resolveConfiguredSpreadPct(item.holding, spreadOverrides)
                : 0;
              const weightPct =
                performanceSummary.totalAmountEur > 0
                  ? (item.holding.amountEur /
                      performanceSummary.totalAmountEur) *
                    100
                  : 0;

              const cagrToneClass =
                cagr === null
                  ? 'text-slate-400 dark:text-slate-500'
                  : cagr > 0.05
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : cagr < -0.05
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-300';

              return (
                <label
                  key={item.holding.id}
                  className={`flex cursor-pointer items-center justify-between gap-2.5 px-3 py-2.5 transition-colors select-none sm:gap-3 sm:px-4 sm:py-3 ${
                    checked
                      ? 'bg-white hover:bg-slate-50/90 dark:bg-transparent dark:hover:bg-slate-800/40'
                      : 'bg-slate-50/50 opacity-55 hover:opacity-80 dark:bg-slate-950/35'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2 sm:gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleHolding(item.holding)}
                      aria-label={`Mostrar ${item.holding.name} en los gráficos`}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-indigo-600"
                    />

                    <span
                      className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: lineColor }}
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
                          {item.holding.name}
                        </p>
                        {item.usesCustomReturn && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                            Manual
                          </span>
                        )}
                      </div>

                      <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {catMeta.shortLabel} · {item.holding.platform} ·{' '}
                        {formatEur(item.holding.amountEur, privacyMode)} (
                        {formatPercent(weightPct, 1)})
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                        <span className="truncate">{item.seriesLabel}</span>
                        {applyFees && item.terAppliedPct > 0 && (
                          <span
                            title="TER anual descontado cada año sobre el saldo"
                            className="tabular-nums-pro rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300"
                          >
                            TER -{formatTer(item.terAppliedPct)}/a
                          </span>
                        )}
                        {applyFees && spreadAppliedPct > 0 && (
                          <span
                            title="Spread / comisión puntual descontada al comprar, vender o traspasar"
                            className="tabular-nums-pro rounded bg-orange-500/15 px-1.5 py-0.5 font-medium text-orange-700 dark:text-orange-300"
                          >
                            Spread -{formatTer(spreadAppliedPct)}/op.
                          </span>
                        )}
                        {applyInflation && item.inflationAppliedPct > 0 && (
                          <span className="tabular-nums-pro rounded bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-700 dark:text-rose-300">
                            Infl. -{item.inflationAppliedPct}%
                          </span>
                        )}
                        {item.result.isPartialRange &&
                          item.result.effectiveStartYear !== null && (
                            <span
                              title="Este activo nació después del año de inicio seleccionado"
                              className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-300"
                            >
                              <Info className="h-2.5 w-2.5" />
                              Desde {item.result.effectiveStartYear} (
                              {item.result.yearsCount}a)
                            </span>
                          )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div
                      className={`tabular-nums-pro flex items-center justify-end gap-1 text-sm font-bold sm:text-base ${cagrToneClass}`}
                    >
                      {cagr !== null && cagr > 0.05 && (
                        <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {cagr !== null && cagr < -0.05 && (
                        <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{formatSignedPct(cagr)}</span>
                    </div>
                    <p className="tabular-nums-pro text-[10px] text-slate-500 dark:text-slate-400">
                      {cagr !== null ? 'media / año' : 'sin histórico'}
                    </p>
                    {item.result.totalReturnPct !== null && (
                      <p className="tabular-nums-pro text-[10px] text-slate-400 dark:text-slate-500">
                        Acum.{' '}
                        {formatSignedPct(item.result.totalReturnPct, 1)}
                      </p>
                    )}
                  </div>
                </label>
              );
            })}

            {hasSalaryBucketOption && (
              <label
                className={`flex cursor-pointer items-center justify-between gap-2.5 px-3 py-2.5 transition-colors select-none sm:gap-3 sm:px-4 sm:py-3 ${
                  isSalaryCashEnabled
                    ? 'bg-white hover:bg-slate-50/90 dark:bg-transparent dark:hover:bg-slate-800/40'
                    : 'bg-slate-50/50 opacity-55 hover:opacity-80 dark:bg-slate-950/35'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2 sm:gap-2.5">
                  <input
                    type="checkbox"
                    checked={isSalaryCashEnabled}
                    onChange={handleToggleSalaryCash}
                    aria-label={`Mostrar ${SALARY_CASH_NAME} en los gráficos`}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-indigo-600"
                  />
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-slate-500" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
                        {SALARY_CASH_NAME}
                      </p>
                      <span className="inline-flex items-center gap-0.5 rounded bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <Wallet className="h-2.5 w-2.5" />
                        Sueldo
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      Bolsa de efectivo del sueldo no desviado ni invertido (
                      {formatEur(
                        simulatedProjection.monthlyInvertibleTodayEur,
                        privacyMode,
                      )}
                      /mes invertible)
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div className="tabular-nums-pro text-sm font-bold text-slate-600 sm:text-base dark:text-slate-300">
                    {applyInflation
                      ? formatSignedPct(
                          (1 / (1 + inflationRatePct / 100) - 1) * 100,
                        )
                      : '0,00%'}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    sin remuneración
                  </p>
                </div>
              </label>
            )}
          </div>
        )}
      </div>
    ),
    [
      activeSelectionWeightedCagr,
      applyFees,
      applyInflation,
      assetBannerStickyTop,
      enabledHoldingIds,
      handleClearAllHoldings,
      handleSelectAllHoldings,
      handleSelectCashOnly,
      handleSelectInvestmentsOnly,
      handleToggleHolding,
      handleToggleSalaryCash,
      hasSalaryBucketOption,
      holdingColors,
      inflationRatePct,
      isSalaryCashEnabled,
      performanceSummary.items,
      performanceSummary.totalAmountEur,
      privacyMode,
      selectedAmountEur,
      selectedShareOfTotalPct,
      selectionCagrBadgeTone,
      simulatedProjection.monthlyInvertibleTodayEur,
      spreadOverrides,
      yearRange.endYear,
      yearRange.startYear,
    ],
  );

  const futureTabLabel = useCompactChartTabs
    ? hideHorizonYearsInTab
      ? 'Futuro'
      : `Futuro (${effectiveHorizonYears}a)`
    : simulatedProjection.pastCheckpointsCount > 0
      ? `Evolución + ${effectiveHorizonYears}a`
      : `Futuro (${effectiveHorizonYears}a)`;

  const pastTabLabel = useCompactChartTabs ? 'Mercado' : 'Histórico Mercado';

  const totalBadgeText = `Total ${
    chartMode === 'future'
      ? addYearsToDateKey(todayDateKey, effectiveHorizonYears).slice(0, 4)
      : yearRange.endYear
  }: ${formatCompactEur(activeFinalTotalEur, privacyMode)}`;

  return (
    <section
      ref={sectionRef}
      style={{ overflowAnchor: 'none' }}
      aria-label="Espacio de trabajo del Gráfico Variable"
      className="space-y-2.5 overflow-x-clip sm:space-y-3.5"
    >
      {/* Cabecera inteligente: muestra los 3 botones en línea mientras quepan; se encoge en desplegable justo antes del salto */}
      <div
        ref={headerRowRef}
        className="relative flex min-w-0 items-center justify-between gap-2"
      >
        {/* Medidor invisible contenido en inset-0 overflow-hidden: jamás genera scroll horizontal ni marco derecho */}
        <div
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-0 overflow-hidden"
        >
          <div
            ref={actionsMeasureRef}
            className="inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold">
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>Impuestos: {activeTaxDef.label}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-semibold">
              <BookmarkCheck className="h-3 w-3 shrink-0" />
              <span>Checkpoints ({checkpoints.length})</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-semibold">
              <CalendarClock className="h-3 w-3 shrink-0" />
              <span>Operaciones ({simulationPlan.operations.length})</span>
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2
              ref={titleMeasureRef}
              className="truncate text-sm font-semibold tracking-tight whitespace-nowrap text-slate-900 sm:text-base dark:text-white"
            >
              Gráfico Variable · Simulador Completo (EUR)
            </h2>

            {/* Desplegable compacto solo cuando no caben los 3 botones sin salto de línea */}
            {isHeaderCollapsed && (
              <div ref={headerMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={isHeaderMenuOpen}
                  aria-label="Abrir accesos rápidos de impuestos, checkpoints y operaciones"
                  onClick={() => setIsHeaderMenuOpen((prev) => !prev)}
                  className={`inline-flex h-6 items-center gap-0.5 rounded-lg border px-1.5 text-[10px] font-semibold transition-colors ${
                    isHeaderMenuOpen
                      ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${
                      isHeaderMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isHeaderMenuOpen && (
                  <div className="absolute top-full right-0 z-40 mt-1.5 w-60 space-y-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        setIsTaxModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-left text-[11px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
                    >
                      <Globe className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        Impuestos: {activeTaxDef.label}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        scrollToElement('variable-checkpoints-panel');
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-2 text-left text-[11px] font-semibold text-cyan-700 transition-colors hover:bg-cyan-500/20 dark:text-cyan-300"
                    >
                      <span className="inline-flex items-center gap-2">
                        <BookmarkCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Checkpoints</span>
                      </span>
                      <span className="tabular-nums-pro rounded-full bg-cyan-500/20 px-1.5 py-0 text-[10px]">
                        {checkpoints.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        scrollToElement('variable-operations-panel');
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-2 text-left text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
                    >
                      <span className="inline-flex items-center gap-2">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span>Operaciones</span>
                      </span>
                      <span className="tabular-nums-pro rounded-full bg-indigo-500/20 px-1.5 py-0 text-[10px]">
                        {simulationPlan.operations.length}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">
            Evolución real con checkpoints hasta Hoy, sueldo y gastos,
            operaciones futuras con fechas fijas e impuestos indexados a
            inflación a {effectiveHorizonYears} años
          </p>
        </div>

        {/* Los 3 botones visibles en línea siempre que quepan sin saltar de línea */}
        {!isHeaderCollapsed && (
          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <button
              type="button"
              onClick={() => setIsTaxModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>Impuestos: {activeTaxDef.label}</span>
            </button>

            <button
              type="button"
              onClick={() => scrollToElement('variable-checkpoints-panel')}
              className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 transition-colors hover:bg-cyan-500/20 dark:text-cyan-300"
            >
              <BookmarkCheck className="h-3 w-3 shrink-0" />
              <span>Checkpoints ({checkpoints.length})</span>
            </button>

            <button
              type="button"
              onClick={() => scrollToElement('variable-operations-panel')}
              className="inline-flex items-center gap-1 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
            >
              <CalendarClock className="h-3 w-3 shrink-0" />
              <span>Operaciones ({simulationPlan.operations.length})</span>
            </button>
          </div>
        )}
      </div>

      {/* Layout 2 columnas en PC con encadenado fluido del scroll hacia la página principal */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        {isDesktop && (
          <div
            ref={leftColumnRef}
            style={{
              height:
                'calc(100dvh - var(--sticky-header-height, 120px) - 5.25rem)',
              overflowAnchor: 'none',
            }}
            className="lg:col-span-4 lg:overflow-y-auto lg:overscroll-auto lg:pr-1.5 lg:pb-6"
          >
            {leftStackPanels}
          </div>
        )}

        <div
          ref={rightColumnRef}
          style={
            isDesktop
              ? {
                  height:
                    'calc(100dvh - var(--sticky-header-height, 120px) - 5.25rem)',
                  overflowAnchor: 'none',
                }
              : { overflowAnchor: 'none' }
          }
          className="min-w-0 space-y-3 sm:space-y-4 lg:col-span-8 lg:overflow-y-auto lg:overscroll-auto lg:pr-1.5 lg:pb-6"
        >
          {/* TARJETA UNIFICADA STICKY / PANTALLA COMPLETA */}
          <div
            ref={chartStickyWrapperRef}
            style={isFullscreen ? undefined : { top: chartStickyTop }}
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col bg-slate-50 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3 dark:bg-slate-950'
                : 'sticky z-20 bg-slate-50 pb-1.5 sm:pb-2 dark:bg-slate-950'
            }
          >
            <div
              ref={chartCardRef}
              className={`relative rounded-2xl border border-slate-200/90 bg-white p-2.5 shadow-sm sm:p-4 dark:border-slate-800/90 dark:bg-slate-900 ${
                isFullscreen ? 'flex min-h-0 flex-1 flex-col' : ''
              }`}
            >
              {/* HUD alternador Futuro / Pasado + Total + Candado + Frescura + Pantalla Completa (adaptado por ancho real) */}
              <div
                ref={chartTopBarRef}
                className="mb-1.5 flex min-w-0 shrink-0 items-center justify-between gap-1.5 sm:mb-2 sm:gap-2"
              >
                <div
                  role="tablist"
                  aria-label="Selector de modo de gráfico"
                  className="inline-flex min-w-0 shrink-0 items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 sm:gap-1 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={chartMode === 'future'}
                    onClick={() => handleSelectChartMode('future')}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg py-1 text-[11px] font-semibold whitespace-nowrap transition-colors sm:text-xs ${
                      hideHorizonYearsInTab
                        ? 'px-1.5'
                        : useCompactChartTabs
                          ? 'px-2'
                          : 'gap-1.5 px-2.5'
                    } ${
                      chartMode === 'future'
                        ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    <TrendingUp className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
                    <span>{futureTabLabel}</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={chartMode === 'past'}
                    onClick={() => handleSelectChartMode('past')}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg py-1 text-[11px] font-semibold whitespace-nowrap transition-colors sm:text-xs ${
                      hideHorizonYearsInTab
                        ? 'px-1.5'
                        : useCompactChartTabs
                          ? 'px-2'
                          : 'gap-1.5 px-2.5'
                    } ${
                      chartMode === 'past'
                        ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    <History className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
                    <span>{pastTabLabel}</span>
                  </button>
                </div>

                <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                  {hasEnabledAssets && isAccumulated && showTotalBadgeInBar && (
                    <span
                      title={totalBadgeText}
                      className="tabular-nums-pro inline-flex h-7 max-w-[175px] items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {totalBadgeText}
                    </span>
                  )}

                  {/* Botón Candado */}
                  <button
                    type="button"
                    onClick={() => setIsPanLocked((prev) => !prev)}
                    aria-pressed={isPanLocked}
                    title={
                      isPanLocked
                        ? 'Posición bloqueada: 1 dedo recorre puntos y 2 dedos miden variación % (pulsa para volver a zoom y mover)'
                        : 'Desplazamiento libre: 2 dedos hacen zoom (pulsa el candado para recorrer puntos y medir % con 2 dedos)'
                    }
                    className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition-colors ${
                      isPanLocked
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-600 shadow-xs dark:border-indigo-400/60 dark:text-indigo-300'
                        : 'border-slate-200 bg-slate-50/90 text-slate-500 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700/80 dark:hover:text-white'
                    }`}
                  >
                    {isPanLocked ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {showLockLabelInBar && (
                      <span className="text-[10px]">
                        {isPanLocked ? 'Puntos' : 'Mover'}
                      </span>
                    )}
                  </button>

                  {!isFullscreen && (
                    <DataFreshnessPopover
                      summary={freshnessSummary}
                      isSyncing={isSyncing}
                      onForceRefresh={handleForceRefresh}
                      compact={compactFreshnessInBar}
                    />
                  )}

                  {/* Botón Pantalla Completa */}
                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    aria-pressed={isFullscreen}
                    aria-label={
                      isFullscreen
                        ? 'Salir de pantalla completa'
                        : 'Ver gráfico a pantalla completa'
                    }
                    title={
                      isFullscreen
                        ? 'Salir de pantalla completa (Esc)'
                        : 'Ver gráfico a pantalla completa'
                    }
                    className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition-colors ${
                      isFullscreen
                        ? 'border-indigo-500/60 bg-indigo-600 text-white shadow-xs hover:bg-indigo-500'
                        : 'border-slate-200 bg-slate-50/90 text-slate-500 hover:border-indigo-400/60 hover:bg-slate-100 hover:text-indigo-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-indigo-500/60 dark:hover:bg-slate-700/80 dark:hover:text-indigo-300'
                    }`}
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="text-[10px]">Salir</span>
                      </>
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </button>
                </div>
              </div>

              {/* Franja superior de altura ESTRICTAMENTE FIJA (h-5): 0 px de salto al abrir/cerrar detalles en móvil y PC */}
              <div
                data-chart-inspector={singlePointTrend ? 'true' : undefined}
                className="mb-1 flex h-5 shrink-0 items-center justify-between gap-2 overflow-hidden text-[11px]"
              >
                {singlePointTrend ? (
                  <>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          singlePointTrend.hasPrevious
                            ? singlePointTrend.isPositive
                              ? 'bg-emerald-500'
                              : 'bg-rose-500'
                            : 'bg-indigo-500'
                        }`}
                      />
                      <span className="tabular-nums-pro truncate font-bold text-slate-900 dark:text-white">
                        <span className="sm:hidden">
                          {singlePointTrend.compactValueText}
                        </span>
                        <span className="hidden sm:inline">
                          {singlePointTrend.valueText}
                        </span>
                      </span>

                      {singlePointTrend.hasPrevious ? (
                        <span
                          className={`tabular-nums-pro inline-flex shrink-0 items-center gap-1 font-bold ${
                            singlePointTrend.isPositive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {singlePointTrend.compactDeltaText && (
                            <span className="sm:hidden">
                              {singlePointTrend.compactDeltaText}
                            </span>
                          )}
                          {singlePointTrend.deltaText && (
                            <span className="hidden sm:inline">
                              {singlePointTrend.deltaText}
                            </span>
                          )}
                          {singlePointTrend.deltaPct !== null && (
                            <span>
                              {formatSignedPct(singlePointTrend.deltaPct)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] font-medium text-slate-400 dark:text-slate-500">
                          Inicio
                        </span>
                      )}
                    </div>

                    <span className="tabular-nums-pro shrink-0 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {singlePointTrend.dateLabel}
                      {singlePointTrend.tag
                        ? ` · ${singlePointTrend.tag}`
                        : ''}
                      {singlePointTrend.hasPrevious && (
                        <span className="hidden sm:inline">
                          {' '}
                          · vs. anterior
                        </span>
                      )}
                    </span>
                  </>
                ) : (
                  <p className="min-w-0 truncate text-[10px] text-slate-500 sm:text-[11px] dark:text-slate-400">
                    <span className="sm:hidden">
                      {chartMode === 'future'
                        ? `Hoy → ${futureStartYear + effectiveHorizonYears} · ${simulationPlan.operations.length} op.${applyFees ? ' · Com.' : ''}${applyInflation ? ` · IPC ${inflationRatePct}%` : ''}`
                        : `${isAccumulated ? 'Acumulado EUR' : 'Base 100'} · ${yearRange.startYear}–${yearRange.endYear}`}
                      {' · Toca para inspeccionar'}
                    </span>
                    <span className="hidden sm:inline">
                      {chartMode === 'future'
                        ? isAccumulated
                          ? `${simulatedProjection.pastCheckpointsCount > 0 ? `${simulatedProjection.pastCheckpointsCount} checkpoints → ` : ''}Hoy → ${futureStartYear + effectiveHorizonYears} · ${simulationPlan.operations.length} operaciones`
                          : `Evolución individual en EUR (${simulatedProjection.pastCheckpointsCount > 0 ? 'checkpoints → ' : ''}Hoy → ${futureStartYear + effectiveHorizonYears})`
                        : isAccumulated
                          ? `Simulación acumulada en EUR sobre tu capital actual (${yearRange.startYear}–${yearRange.endYear})`
                          : `Comparativa histórica Base 100 (${yearRange.startYear}–${yearRange.endYear})`}
                      {chartMode === 'future' &&
                      simulatedProjection.totalTaxesPaidEur > 0
                        ? ` · Impuestos (${activeTaxDef.name}): ${formatCompactEur(simulatedProjection.totalTaxesPaidEur, privacyMode)}`
                        : ''}
                      {applyFees ? ' · Netas de TER y spread' : ''}
                      {applyInflation
                        ? ` · Inflación (${inflationRatePct}%)`
                        : ''}
                      {' · Shift + arrastrar para medir %'}
                    </span>
                  </p>
                )}
              </div>

              {/* Aviso automático si el último checkpoint tiene más de 3 meses de antigüedad */}
              {!isFullscreen &&
                chartMode === 'future' &&
                checkpointStaleness.isStale &&
                checkpointStaleness.latestDate && (
                  <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-amber-500/45 bg-amber-500/12 px-2.5 py-1 text-[10px] font-semibold text-amber-800 sm:text-[11px] dark:text-amber-200">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span className="truncate">
                        Último checkpoint del{' '}
                        <strong>
                          {formatDateKeyShortEs(checkpointStaleness.latestDate)}
                        </strong>{' '}
                        (hace {checkpointStaleness.monthsOld}m). Actualiza tus
                        datos.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        scrollToElement('variable-checkpoints-panel')
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 transition-colors hover:bg-amber-400"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                      <span>Actualizar</span>
                    </button>
                  </div>
                )}

              {/* Aviso rojo estricto: SOLO aparece si la suma total del efectivo llega a 0 € */}
              {chartMode === 'future' &&
                simulatedProjection.hasAnyDeficit &&
                firstDeficit && (
                  <div className="mb-1.5 flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-500/12 px-2.5 py-1 text-[10px] font-semibold text-rose-700 sm:text-[11px] dark:text-rose-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                    <span className="truncate">
                      Efectivo total agotado (0 €) en{' '}
                      <strong>{firstDeficit.date.slice(0, 7)}</strong> (
                      {firstDeficit.operationName ?? 'operación'}, faltan{' '}
                      {formatEur(firstDeficit.shortfallEur, privacyMode)}) —
                      marcado en rojo.
                    </span>
                  </div>
                )}

              {state.holdings.length === 0 &&
              simulationPlan.operations.length === 0 ? (
                <div
                  style={isFullscreen ? undefined : { height: chartHeight }}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center dark:border-slate-800 dark:bg-slate-950/40 ${
                    isFullscreen ? 'min-h-[160px] flex-1' : ''
                  }`}
                >
                  <Sparkles className="h-5 w-5 text-indigo-400 sm:h-6 sm:w-6" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Añade activos o planifica operaciones futuras para ver tu
                    evolución en EUR
                  </p>
                  {onOpenAddAsset && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsFullscreen(false);
                        onOpenAddAsset();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Añadir activo</span>
                    </button>
                  )}
                </div>
              ) : !hasEnabledAssets ? (
                <div
                  style={isFullscreen ? undefined : { height: chartHeight }}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center dark:border-slate-800 dark:bg-slate-950/40 ${
                    isFullscreen ? 'min-h-[160px] flex-1' : ''
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Activa al menos un activo para verlo en el gráfico
                  </p>
                  <button
                    type="button"
                    onClick={handleSelectInvestmentsOnly}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <span>Activar inversiones</span>
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className={
                      isFullscreen
                        ? 'relative min-h-[160px] w-full flex-1'
                        : 'relative w-full'
                    }
                  >
                    <EChartCanvas
                      option={chartOption}
                      height={isFullscreen ? '100%' : chartHeight}
                      enableZoomControls
                      isPanLocked={isPanLocked}
                      zoomWindow={activeZoom}
                      minZoomSpan={chartMode === 'future' ? 0.05 : 8}
                      onZoomChange={handleActiveZoomChange}
                      onAxisPointChange={handleAxisHover}
                      onAxisPointPin={handleAxisPin}
                      onAxisRangeChange={handleAxisRangeChange}
                      clearPointerToken={clearPointerToken}
                    />

                    {/* HUD del Comparador entre 2 puntos acoplado en la zona superior reservada estilo TradingView (0 px de cambio de tamaño) */}
                    {comparedRangeData && (
                      <div
                        data-chart-inspector="true"
                        className="pointer-events-none absolute top-0 right-0 left-0 z-20 space-y-1 px-0.5"
                      >
                        <div className="relative grid grid-cols-3 gap-1.5 pr-6 sm:gap-2 sm:pr-7">
                          {/* Tarjeta 1: Inicio */}
                          <div className="rounded-xl border border-slate-200/90 bg-slate-50/95 px-2 py-1 text-center shadow-xs dark:border-slate-700/80 dark:bg-slate-900/95">
                            <p className="tabular-nums-pro truncate text-[11px] leading-tight font-bold text-slate-900 sm:text-xs dark:text-white">
                              <span className="sm:hidden">
                                {formatCompactEur(
                                  comparedRangeData.startValueEur,
                                  privacyMode,
                                )}
                              </span>
                              <span className="hidden sm:inline">
                                {formatEur(
                                  comparedRangeData.startValueEur,
                                  privacyMode,
                                )}
                              </span>
                            </p>
                            <p className="tabular-nums-pro mt-0.5 truncate text-[9px] leading-tight font-medium text-slate-500 sm:text-[10px] dark:text-slate-400">
                              {comparedRangeData.startDateLabel}
                              {comparedRangeData.startTag
                                ? ` · ${comparedRangeData.startTag}`
                                : ''}
                            </p>
                          </div>

                          {/* Tarjeta 2: Variación total (€ y %) */}
                          <div
                            className={`rounded-xl border px-2 py-1 text-center shadow-xs ${
                              comparedRangeData.isPositive
                                ? 'border-emerald-500/45 bg-emerald-50/95 text-emerald-700 dark:bg-emerald-950/90 dark:text-emerald-300'
                                : 'border-rose-500/45 bg-rose-50/95 text-rose-700 dark:bg-rose-950/90 dark:text-rose-300'
                            }`}
                          >
                            <p className="tabular-nums-pro truncate text-[11px] leading-tight font-bold sm:text-xs">
                              <span className="sm:hidden">
                                {formatSignedCompactEur(
                                  comparedRangeData.deltaEur,
                                  privacyMode,
                                )}
                              </span>
                              <span className="hidden sm:inline">
                                {formatSignedEur(
                                  comparedRangeData.deltaEur,
                                  privacyMode,
                                )}
                              </span>
                            </p>
                            <p className="tabular-nums-pro mt-0.5 truncate text-[10px] leading-tight font-extrabold sm:text-[11px]">
                              {formatSignedPct(comparedRangeData.deltaPct)}
                              {comparedRangeData.cagrPct !== undefined &&
                                comparedRangeData.cagrPct !== null && (
                                  <span className="ml-1 text-[9px] font-semibold opacity-85">
                                    (
                                    {formatSignedPct(
                                      comparedRangeData.cagrPct,
                                      1,
                                    )}
                                    /a)
                                  </span>
                                )}
                            </p>
                            {comparedRangeData.effectiveRangeNote && (
                              <p className="truncate text-[8px] leading-tight font-medium opacity-80">
                                {comparedRangeData.effectiveRangeNote}
                              </p>
                            )}
                          </div>

                          {/* Tarjeta 3: Fin */}
                          <div className="rounded-xl border border-slate-200/90 bg-slate-50/95 px-2 py-1 text-center shadow-xs dark:border-slate-700/80 dark:bg-slate-900/95">
                            <p className="tabular-nums-pro truncate text-[11px] leading-tight font-bold text-slate-900 sm:text-xs dark:text-white">
                              <span className="sm:hidden">
                                {formatCompactEur(
                                  comparedRangeData.endValueEur,
                                  privacyMode,
                                )}
                              </span>
                              <span className="hidden sm:inline">
                                {formatEur(
                                  comparedRangeData.endValueEur,
                                  privacyMode,
                                )}
                              </span>
                            </p>
                            <p className="tabular-nums-pro mt-0.5 truncate text-[9px] leading-tight font-medium text-slate-500 sm:text-[10px] dark:text-slate-400">
                              {comparedRangeData.endDateLabel}
                              {comparedRangeData.endTag
                                ? ` · ${comparedRangeData.endTag}`
                                : ''}
                            </p>
                          </div>

                          {/* Botón cerrar comparador (único elemento clickeable para no bloquear gestos táctiles) */}
                          <button
                            type="button"
                            onClick={dismissInspector}
                            aria-label="Cerrar medición de rango"
                            title="Cerrar medición"
                            className="pointer-events-auto absolute top-1/2 right-0 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-slate-100/95 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-800 sm:h-6 sm:w-6 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>

                        {/* Desglose por activo en modo no acumulado / Histórico Mercado Base 100 */}
                        {comparedRangeData.showAssetBreakdown &&
                          comparedRangeData.assetDeltas.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              {comparedRangeData.assetDeltas.map((asset) => {
                                const pos =
                                  asset.deltaPct === null ||
                                  asset.deltaPct >= 0;
                                const pctDecimals =
                                  asset.deltaPct !== null &&
                                  Math.abs(asset.deltaPct) >= 1000
                                    ? 0
                                    : 1;
                                return (
                                  <span
                                    key={asset.id}
                                    title={
                                      asset.partialRangeLabel
                                        ? `Subida acumulada total desde su origen (${asset.partialRangeLabel})`
                                        : undefined
                                    }
                                    className="tabular-nums-pro inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-white/92 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 sm:text-[10px] dark:border-slate-800 dark:bg-slate-900/92 dark:text-slate-200"
                                  >
                                    <span
                                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: asset.color }}
                                    />
                                    <span className="max-w-[90px] truncate">
                                      {asset.name}
                                    </span>
                                    <span
                                      className={
                                        asset.deltaPct === null
                                          ? 'text-slate-400'
                                          : pos
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                      }
                                    >
                                      {formatSignedPct(
                                        asset.deltaPct,
                                        pctDecimals,
                                      )}
                                      {asset.partialRangeLabel
                                        ? ` (${asset.partialRangeLabel})`
                                        : ''}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0">
                    <TimelineZoomSlider
                      window={activeZoom}
                      minSpan={chartMode === 'future' ? 0.05 : 8}
                      startLabel={zoomStartLabel}
                      endLabel={zoomEndLabel}
                      presets={chartMode === 'future' ? futureZoomPresets : []}
                      activePresetId={
                        chartMode === 'future'
                          ? activeFuturePresetId
                          : undefined
                      }
                      isDesktop={isDesktop}
                      onChange={handleActiveZoomChange}
                      onSelectPreset={
                        chartMode === 'future'
                          ? handleSelectFuturePreset
                          : undefined
                      }
                    />
                  </div>
                </>
              )}

              {/* SECCIONES 2 Y 3 UNIFICADAS */}
              {isFullscreen ? (
                /* En Pantalla Completa: cajón inferior de altura fija (Inspector / Activos / Ajustes) + barra rápida */
                <div className="mt-2 shrink-0 border-t border-slate-200/80 pt-2 dark:border-slate-800/80">
                  {isFullscreenSlotVisible && (
                    <div className="mb-2 h-[225px] sm:h-[235px]">
                      {showFullscreenInspector && inspectedPoint ? (
                        <TimelinePointInspector
                          data={inspectedPoint}
                          isPinned={pinnedAxisValue !== null}
                          isDark={isDark}
                          isDesktop={isDesktop}
                          privacyMode={privacyMode}
                          isCashEnabled={isCashEnabledInChart}
                          isInvestmentEnabled={isInvestmentEnabledInChart}
                          fullscreenMode
                          activeTab={inspectorTab}
                          onTabChange={setInspectorTab}
                          onToggleAsset={handleToggleAssetFromInspector}
                          onClose={dismissInspector}
                        />
                      ) : fullscreenDrawerTab === 'assets' ? (
                        <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/85 dark:border-slate-800 dark:bg-slate-950/70">
                          {/* Cabecera del panel Activos con Media anual + 4 botones rápidos */}
                          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-200/80 bg-white/90 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900/90">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                                Activos ({enabledAssetsCount}/
                                {totalToggleableAssetsCount})
                              </span>
                              <span
                                title="Media anual ponderada (CAGR) de los activos marcados"
                                className={`tabular-nums-pro inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0 text-[10px] font-bold ${selectionCagrBadgeTone}`}
                              >
                                {activeSelectionWeightedCagr !== null &&
                                  activeSelectionWeightedCagr > 0.05 && (
                                    <TrendingUp className="h-2.5 w-2.5 shrink-0" />
                                  )}
                                {activeSelectionWeightedCagr !== null &&
                                  activeSelectionWeightedCagr < -0.05 && (
                                    <TrendingDown className="h-2.5 w-2.5 shrink-0" />
                                  )}
                                <span>
                                  Media:{' '}
                                  {activeSelectionWeightedCagr !== null
                                    ? `${formatSignedPct(activeSelectionWeightedCagr)}/a`
                                    : '—'}
                                </span>
                              </span>
                              <span
                                title={`${formatEur(selectedAmountEur, privacyMode)} de ${formatEur(performanceSummary.totalAmountEur, privacyMode)}`}
                                className="tabular-nums-pro hidden rounded-full border border-indigo-500/35 bg-indigo-500/12 px-1.5 py-0 text-[10px] font-semibold text-indigo-700 sm:inline-flex dark:text-indigo-300"
                              >
                                {formatPercent(selectedShareOfTotalPct, 1)} del
                                total
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onClick={handleSelectInvestmentsOnly}
                                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                Solo inversiones
                              </button>
                              <button
                                type="button"
                                onClick={handleSelectCashOnly}
                                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                Solo efectivo
                              </button>
                              <button
                                type="button"
                                onClick={handleSelectAllHoldings}
                                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                Todos
                              </button>
                              <button
                                type="button"
                                onClick={handleClearAllHoldings}
                                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                              >
                                Ninguno
                              </button>
                            </div>
                          </div>

                          {/* Cuadrícula deslizable de todos los activos para activar/desactivar */}
                          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                            {performanceSummary.items.length === 0 &&
                            !hasSalaryBucketOption ? (
                              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                Aún no tienes posiciones en tu cartera.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                                {performanceSummary.items.map((item) => {
                                  const catMeta =
                                    CATEGORY_METADATA[item.holding.category];
                                  const lineColor =
                                    holdingColors.get(item.holding.id) ??
                                    catMeta.color;
                                  const checked = enabledHoldingIds.has(
                                    item.holding.id,
                                  );
                                  const cagr = item.result.cagrPct;
                                  const cagrTone =
                                    cagr === null
                                      ? 'text-slate-400 dark:text-slate-500'
                                      : cagr > 0.05
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : cagr < -0.05
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-slate-600 dark:text-slate-300';

                                  return (
                                    <label
                                      key={`fs-asset-${item.holding.id}`}
                                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-[11px] transition-colors select-none ${
                                        checked
                                          ? 'border-slate-200/90 bg-white hover:border-indigo-400/60 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-indigo-500/50'
                                          : 'border-dashed border-slate-200/70 bg-transparent opacity-55 hover:opacity-90 dark:border-slate-800/80'
                                      }`}
                                    >
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            handleToggleHolding(item.holding)
                                          }
                                          aria-label={`Mostrar ${item.holding.name} en el gráfico`}
                                          className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-indigo-600"
                                        />
                                        <span
                                          className="h-2 w-2 shrink-0 rounded-full"
                                          style={{ backgroundColor: lineColor }}
                                        />
                                        <span className="min-w-0">
                                          <span className="block truncate font-semibold text-slate-800 dark:text-slate-100">
                                            {item.holding.name}
                                          </span>
                                          <span className="tabular-nums-pro block truncate text-[9px] text-slate-400 dark:text-slate-500">
                                            {catMeta.shortLabel} ·{' '}
                                            {formatCompactEur(
                                              item.holding.amountEur,
                                              privacyMode,
                                            )}
                                          </span>
                                        </span>
                                      </span>

                                      <span
                                        className={`tabular-nums-pro shrink-0 text-[11px] font-bold ${cagrTone}`}
                                      >
                                        {cagr !== null
                                          ? `${formatSignedPct(cagr, 1)}/a`
                                          : '—'}
                                      </span>
                                    </label>
                                  );
                                })}

                                {hasSalaryBucketOption && (
                                  <label
                                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-[11px] transition-colors select-none ${
                                      isSalaryCashEnabled
                                        ? 'border-slate-200/90 bg-white hover:border-indigo-400/60 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-indigo-500/50'
                                        : 'border-dashed border-slate-200/70 bg-transparent opacity-55 hover:opacity-90 dark:border-slate-800/80'
                                    }`}
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <input
                                        type="checkbox"
                                        checked={isSalaryCashEnabled}
                                        onChange={handleToggleSalaryCash}
                                        aria-label={`Mostrar ${SALARY_CASH_NAME} en el gráfico`}
                                        className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-indigo-600"
                                      />
                                      <span className="h-2 w-2 shrink-0 rounded-full bg-slate-500" />
                                      <span className="min-w-0">
                                        <span className="block truncate font-semibold text-slate-800 dark:text-slate-100">
                                          {SALARY_CASH_NAME}
                                        </span>
                                        <span className="tabular-nums-pro block truncate text-[9px] text-slate-400 dark:text-slate-500">
                                          Sueldo ·{' '}
                                          {formatCompactEur(
                                            simulatedProjection.monthlyInvertibleTodayEur,
                                            privacyMode,
                                          )}
                                          /m
                                        </span>
                                      </span>
                                    </span>

                                    <span className="tabular-nums-pro shrink-0 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                      {applyInflation
                                        ? `${formatSignedPct(
                                            (1 / (1 + inflationRatePct / 100) -
                                              1) *
                                              100,
                                            1,
                                          )}/a`
                                        : '0,0%/a'}
                                    </span>
                                  </label>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="h-full space-y-2 overflow-y-auto overscroll-contain pr-0.5">
                          <VariableControlsBar
                            holdings={performanceSummary.items.map(
                              (i) => i.holding,
                            )}
                            isAccumulated={isAccumulated}
                            onToggleAccumulated={handleToggleAccumulated}
                            applyFees={applyFees}
                            onToggleFees={() => setApplyFees((prev) => !prev)}
                            feeOverrides={feeOverrides}
                            onChangeFeeOverride={handleChangeFeeOverride}
                            onResetFeeOverrides={handleResetFeeOverrides}
                            spreadOverrides={spreadOverrides}
                            onChangeSpreadOverride={handleChangeSpreadOverride}
                            onResetSpreadOverrides={handleResetSpreadOverrides}
                            applyInflation={applyInflation}
                            onToggleInflation={() =>
                              setApplyInflation((prev) => !prev)
                            }
                            inflationRatePct={inflationRatePct}
                            onChangeInflationRate={setInflationRatePct}
                          />

                          <DualYearRangeSlider
                            minYear={minYear}
                            maxYear={maxYear}
                            value={yearRange}
                            onChange={handleYearRangeChange}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Barra inferior compacta con controles rápidos + Media anual esperada + pestañas Activos / Ajustes */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        aria-pressed={isAccumulated}
                        onClick={handleToggleAccumulated}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors sm:text-[11px] ${
                          isAccumulated
                            ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                        }`}
                      >
                        <Layers className="h-3 w-3 shrink-0" />
                        <span>Acumular</span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={applyFees}
                        onClick={() => setApplyFees((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors sm:text-[11px] ${
                          applyFees
                            ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                        }`}
                      >
                        <Percent className="h-3 w-3 shrink-0" />
                        <span>Comisiones</span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={applyInflation}
                        onClick={() => setApplyInflation((prev) => !prev)}
                        className={`tabular-nums-pro inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors sm:text-[11px] ${
                          applyInflation
                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-800 dark:text-rose-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                        }`}
                      >
                        <Flame className="h-3 w-3 shrink-0" />
                        <span>IPC {inflationRatePct}%</span>
                      </button>

                      {performanceSummary.items.length > 0 && (
                        <span
                          title={`Media anual esperada (CAGR) sobre ${formatEur(selectedAmountEur, privacyMode)} (${formatPercent(selectedShareOfTotalPct, 1)} del total)`}
                          className={`tabular-nums-pro inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold sm:text-[11px] ${selectionCagrBadgeTone}`}
                        >
                          {activeSelectionWeightedCagr !== null &&
                            activeSelectionWeightedCagr > 0.05 && (
                              <TrendingUp className="h-3 w-3 shrink-0" />
                            )}
                          {activeSelectionWeightedCagr !== null &&
                            activeSelectionWeightedCagr < -0.05 && (
                              <TrendingDown className="h-3 w-3 shrink-0" />
                            )}
                          <span>
                            Media:{' '}
                            {activeSelectionWeightedCagr !== null
                              ? `${formatSignedPct(activeSelectionWeightedCagr)}/a`
                              : '—'}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-expanded={
                          !showFullscreenInspector &&
                          fullscreenDrawerTab === 'assets'
                        }
                        onClick={() =>
                          handleToggleFullscreenDrawerTab('assets')
                        }
                        className={`tabular-nums-pro inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors sm:text-[11px] ${
                          !showFullscreenInspector &&
                          fullscreenDrawerTab === 'assets'
                            ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-400/60 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
                        }`}
                      >
                        <ListChecks className="h-3 w-3 shrink-0 text-indigo-500" />
                        <span>
                          Activos ({enabledAssetsCount}/
                          {totalToggleableAssetsCount})
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-150 ${
                            !showFullscreenInspector &&
                            fullscreenDrawerTab === 'assets'
                              ? ''
                              : 'rotate-180'
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        aria-expanded={
                          !showFullscreenInspector &&
                          fullscreenDrawerTab === 'controls'
                        }
                        onClick={() =>
                          handleToggleFullscreenDrawerTab('controls')
                        }
                        className={`tabular-nums-pro inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors sm:text-[11px] ${
                          !showFullscreenInspector &&
                          fullscreenDrawerTab === 'controls'
                            ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-400/60 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
                        }`}
                      >
                        <SlidersHorizontal className="h-3 w-3 shrink-0 text-indigo-500" />
                        <span>
                          {yearRange.startYear}–{yearRange.endYear}
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform duration-150 ${
                            !showFullscreenInspector &&
                            fullscreenDrawerTab === 'controls'
                              ? ''
                              : 'rotate-180'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* Modo normal: botón desplegable limpio bajo demanda (0 cambios de altura al scrollear) */
                <div className="mt-2 border-t border-slate-200/80 pt-2 dark:border-slate-800/80">
                  <button
                    type="button"
                    aria-expanded={controlsOpen}
                    onClick={() => setControlsOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-indigo-400/60 hover:bg-indigo-500/8 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200 dark:hover:border-indigo-500/50"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      <span className="truncate">
                        Opciones y ventana ({yearRange.startYear}–
                        {yearRange.endYear})
                      </span>
                      <span className="hidden items-center gap-1 sm:inline-flex">
                        {isAccumulated && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                            Acum.
                          </span>
                        )}
                        {applyFees && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                            Com.
                          </span>
                        )}
                        {applyInflation && (
                          <span className="tabular-nums-pro rounded bg-rose-500/15 px-1.5 py-0 text-[9px] font-semibold text-rose-700 dark:text-rose-300">
                            IPC {inflationRatePct}%
                          </span>
                        )}
                      </span>
                    </span>

                    <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
                      <span>{controlsOpen ? 'Ocultar' : 'Mostrar'}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-150 ${
                          controlsOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </span>
                  </button>

                  {controlsOpen && (
                    <div className="mt-2 space-y-2">
                      <VariableControlsBar
                        holdings={performanceSummary.items.map(
                          (i) => i.holding,
                        )}
                        isAccumulated={isAccumulated}
                        onToggleAccumulated={handleToggleAccumulated}
                        applyFees={applyFees}
                        onToggleFees={() => setApplyFees((prev) => !prev)}
                        feeOverrides={feeOverrides}
                        onChangeFeeOverride={handleChangeFeeOverride}
                        onResetFeeOverrides={handleResetFeeOverrides}
                        spreadOverrides={spreadOverrides}
                        onChangeSpreadOverride={handleChangeSpreadOverride}
                        onResetSpreadOverrides={handleResetSpreadOverrides}
                        applyInflation={applyInflation}
                        onToggleInflation={() =>
                          setApplyInflation((prev) => !prev)
                        }
                        inflationRatePct={inflationRatePct}
                        onChangeInflationRate={setInflationRatePct}
                      />

                      <DualYearRangeSlider
                        minYear={minYear}
                        maxYear={maxYear}
                        value={yearRange}
                        onChange={handleYearRangeChange}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* INSPECTOR EXTERNO PERSISTENTE SOLO EN MODO NORMAL (en fullscreen va acoplado en el cajón inferior) */}
              {!isFullscreen && inspectedPoint && (
                <TimelinePointInspector
                  data={inspectedPoint}
                  isPinned={pinnedAxisValue !== null}
                  isDark={isDark}
                  isDesktop={isDesktop}
                  privacyMode={privacyMode}
                  isCashEnabled={isCashEnabledInChart}
                  isInvestmentEnabled={isInvestmentEnabledInChart}
                  activeTab={inspectorTab}
                  onTabChange={setInspectorTab}
                  onToggleAsset={handleToggleAssetFromInspector}
                  onClose={dismissInspector}
                />
              )}
            </div>
          </div>

          {/* ZONA INFERIOR: LISTA DE ACTIVOS CON BANNER CONGELADO (memorizada) */}
          {assetListSection}

          {/* Montaje único en móvil (<lg): Checkpoints -> Sueldo y Gastos -> Operaciones debajo de la lista */}
          {!isDesktop && <div>{leftStackPanels}</div>}
        </div>
      </div>

      {/* Modal único de configuración fiscal por país y tramos editables */}
      <TaxSettingsModal
        isOpen={isTaxModalOpen}
        value={activeTaxConfig}
        onClose={() => setIsTaxModalOpen(false)}
        onSave={handleSaveTaxConfig}
      />
    </section>
  );
}