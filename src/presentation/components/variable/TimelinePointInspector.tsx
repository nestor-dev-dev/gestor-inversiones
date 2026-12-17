import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Pin, X } from 'lucide-react';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
} from '../../../domain/models/asset';
import type { InspectorMobileTab } from '../../../infrastructure/storage/workspaceUiRepository';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
} from '../../utils/formatters';

export interface InspectorAssetSlice {
  readonly id: string;
  readonly name: string;
  readonly category: AssetCategoryId;
  readonly color: string;
  /** Importe real en EUR en ese instante temporal (usado para ambos donuts) */
  readonly valueEur: number;
  readonly valueText: string;
  readonly shareText?: string;
  /** true si está visible en el gráfico; false si está oculto/desactivado */
  readonly enabled?: boolean;
  /** true si el usuario puede activarlo/desactivarlo directamente desde este panel */
  readonly toggleable?: boolean;
}

export interface InspectedPointData {
  readonly title: string;
  readonly badge?: {
    readonly label: string;
    readonly tone: 'today' | 'checkpoint' | 'deficit';
  };
  readonly note?: string;
  readonly deficitWarning?: string;
  readonly totalEur: number;
  readonly totalText?: string;
  readonly rows: readonly InspectorAssetSlice[];
}

interface TimelinePointInspectorProps {
  readonly data: InspectedPointData;
  readonly isPinned: boolean;
  readonly isDark: boolean;
  readonly isDesktop: boolean;
  readonly privacyMode: boolean;
  readonly isCashEnabled?: boolean;
  readonly isInvestmentEnabled?: boolean;
  /** En pantalla completa se acopla en flujo dentro del cajón inferior sin tapar el gráfico */
  readonly fullscreenMode?: boolean;
  /** Pestaña persistente (Activos | Donuts) controlada desde VariableWorkspaceView */
  readonly activeTab?: InspectorMobileTab;
  readonly onTabChange?: (tab: InspectorMobileTab) => void;
  readonly onToggleAsset?: (assetId: string) => void;
  readonly onClose: () => void;
}

interface DonutSliceInput {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

interface MiniSvgDonutProps {
  readonly slices: readonly DonutSliceInput[];
  readonly size: number;
  readonly centerValue: string;
  readonly centerLabel: string;
  readonly isDark: boolean;
  readonly privacyMode: boolean;
}

function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number,
): { readonly x: number; readonly y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number,
): string {
  const sweep = endDeg - startDeg;
  const largeArc = sweep > 180 ? 1 : 0;
  const outerStart = polarToCartesian(cx, cy, outerR, startDeg);
  const outerEnd = polarToCartesian(cx, cy, outerR, endDeg);
  const innerEnd = polarToCartesian(cx, cy, innerR, endDeg);
  const innerStart = polarToCartesian(cx, cy, innerR, startDeg);

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * Donut SVG puro (< 0,1 ms por frame) para actualizaciones instantáneas a 120–155 FPS
 * en móvil y PC sin sobrecarga de instancias ECharts ni retrasos de ResizeObserver.
 */
const MiniSvgDonut = memo(function MiniSvgDonut({
  slices,
  size,
  centerValue,
  centerLabel,
  isDark,
  privacyMode,
}: MiniSvgDonutProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const innerR = 35;
  const outerR = 52;
  const midR = (innerR + outerR) / 2;
  const ringThickness = outerR - innerR;
  const separatorColor = isDark ? '#0f172a' : '#ffffff';
  const emptyStroke = isDark ? '#1e293b' : '#e2e8f0';

  const { total, segments } = useMemo(() => {
    const positive = slices.filter((s) => s.value > 0);
    const sum = positive.reduce((acc, s) => acc + s.value, 0);
    if (sum <= 0) {
      return {
        total: 0,
        segments: [] as Array<{
          readonly slice: DonutSliceInput;
          readonly pct: number;
          readonly isFullCircle: boolean;
          readonly path: string;
        }>,
      };
    }

    const visible = positive.filter((s) => s.value / sum >= 0.001);
    const effective = visible.length > 0 ? visible : [positive[0]];
    const effSum = effective.reduce((acc, s) => acc + s.value, 0);

    if (effective.length === 1) {
      return {
        total: sum,
        segments: [
          {
            slice: effective[0],
            pct: 100,
            isFullCircle: true,
            path: '',
          },
        ],
      };
    }

    let cursorDeg = 0;
    const built = effective.map((slice, idx) => {
      const ratio = slice.value / effSum;
      const sweepDeg =
        idx === effective.length - 1
          ? Math.max(0.4, 360 - cursorDeg)
          : Math.min(359.2, Math.max(0.4, ratio * 360));
      const startDeg = cursorDeg;
      const endDeg = Math.min(360, startDeg + sweepDeg);
      cursorDeg = endDeg;

      return {
        slice,
        pct: (slice.value / sum) * 100,
        isFullCircle: false,
        path: describeDonutArc(60, 60, innerR, outerR, startDeg, endDeg),
      };
    });

    return { total: sum, segments: built };
  }, [slices]);

  const hoveredSegment = hoveredId
    ? segments.find((seg) => seg.slice.id === hoveredId) ?? null
    : null;

  const displayValue = hoveredSegment
    ? formatPercent(hoveredSegment.pct, 1)
    : centerValue;
  const displayLabel = hoveredSegment
    ? hoveredSegment.slice.label
    : centerLabel;

  const valueFontClass =
    size <= 108 ? 'text-[10.5px]' : size <= 134 ? 'text-[11.5px]' : 'text-[13px]';

  return (
    <div
      style={{ width: size, height: size }}
      onMouseLeave={() => setHoveredId(null)}
      className="relative mx-auto shrink-0 select-none"
    >
      <svg
        viewBox="0 0 120 120"
        width={size}
        height={size}
        role="img"
        aria-label={`${centerLabel}: ${centerValue}`}
        className="block h-full w-full overflow-visible"
      >
        {total <= 0 || segments.length === 0 ? (
          <circle
            cx={60}
            cy={60}
            r={midR}
            fill="none"
            stroke={emptyStroke}
            strokeWidth={ringThickness}
          />
        ) : (
          segments.map((seg) => {
            const dimmed =
              hoveredId !== null && hoveredId !== seg.slice.id;
            const tooltipText = `${seg.slice.label}: ${formatEur(seg.slice.value, privacyMode)} (${formatPercent(seg.pct, 1)})`;

            if (seg.isFullCircle) {
              return (
                <circle
                  key={seg.slice.id}
                  cx={60}
                  cy={60}
                  r={midR}
                  fill="none"
                  stroke={seg.slice.color}
                  strokeWidth={ringThickness}
                  onMouseEnter={() => setHoveredId(seg.slice.id)}
                  className="cursor-pointer transition-opacity duration-100"
                  style={{ opacity: dimmed ? 0.4 : 1 }}
                >
                  <title>{tooltipText}</title>
                </circle>
              );
            }

            return (
              <path
                key={seg.slice.id}
                d={seg.path}
                fill={seg.slice.color}
                stroke={separatorColor}
                strokeWidth={1.8}
                strokeLinejoin="round"
                onMouseEnter={() => setHoveredId(seg.slice.id)}
                className="cursor-pointer transition-opacity duration-100"
                style={{ opacity: dimmed ? 0.4 : 1 }}
              >
                <title>{tooltipText}</title>
              </path>
            );
          })
        )}
      </svg>

      {/* Etiqueta central nítida y alineada */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
        <span
          className={`tabular-nums-pro max-w-full truncate leading-tight font-bold text-slate-900 dark:text-slate-50 ${valueFontClass}`}
        >
          {displayValue}
        </span>
        <span className="mt-0.5 max-w-full truncate text-[7.5px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          {displayLabel}
        </span>
      </div>
    </div>
  );
});

export const TimelinePointInspector = memo(function TimelinePointInspector({
  data,
  isPinned,
  isDark,
  isDesktop,
  privacyMode,
  isCashEnabled = true,
  isInvestmentEnabled = true,
  fullscreenMode = false,
  activeTab,
  onTabChange,
  onToggleAsset,
  onClose,
}: TimelinePointInspectorProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [containerMaxHeightPx, setContainerMaxHeightPx] = useState<number>(420);
  const [internalTab, setInternalTab] = useState<InspectorMobileTab>('assets');

  const mobileFsTab = activeTab ?? internalTab;
  const setMobileFsTab = onTabChange ?? setInternalTab;

  // En modo normal calcula la altura máxima disponible; en fullscreen la fija el cajón padre
  useEffect(() => {
    if (fullscreenMode) return;
    let rafId = 0;

    const updateMaxHeight = () => {
      rafId = 0;
      const el = wrapperRef.current;
      if (!el || typeof window === 'undefined') return;

      const vv = window.visualViewport;
      let effectiveBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;

      let ancestor = el.parentElement;
      while (
        ancestor &&
        ancestor !== document.body &&
        ancestor !== document.documentElement
      ) {
        const oy = window.getComputedStyle(ancestor).overflowY;
        if (
          oy === 'auto' ||
          oy === 'scroll' ||
          oy === 'hidden' ||
          oy === 'clip'
        ) {
          effectiveBottom = Math.min(
            effectiveBottom,
            ancestor.getBoundingClientRect().bottom,
          );
          break;
        }
        ancestor = ancestor.parentElement;
      }

      const top = el.getBoundingClientRect().top;
      const available = Math.floor(effectiveBottom - top - 10);
      const safeMax = Math.max(
        110,
        Math.min(isDesktop ? 620 : 560, available),
      );
      setContainerMaxHeightPx((prev) =>
        Math.abs(prev - safeMax) >= 4 ? safeMax : prev,
      );
    };

    const scheduleUpdate = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateMaxHeight);
    };

    scheduleUpdate();
    window.addEventListener('resize', scheduleUpdate);
    window.visualViewport?.addEventListener('resize', scheduleUpdate);

    let observer: ResizeObserver | undefined;
    if (
      typeof ResizeObserver !== 'undefined' &&
      wrapperRef.current?.parentElement
    ) {
      observer = new ResizeObserver(scheduleUpdate);
      observer.observe(wrapperRef.current.parentElement);
    }

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
      window.visualViewport?.removeEventListener('resize', scheduleUpdate);
      observer?.disconnect();
    };
  }, [fullscreenMode, isDesktop]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<AssetCategoryId, number>();
    for (const row of data.rows) {
      if (row.enabled === false || row.valueEur <= 0) continue;
      totals.set(row.category, (totals.get(row.category) ?? 0) + row.valueEur);
    }

    const total = [...totals.values()].reduce((s, v) => s + v, 0);
    return [...totals.entries()]
      .map(([category, amountEur]) => {
        const meta = CATEGORY_METADATA[category];
        return {
          category,
          label: meta.shortLabel,
          color: meta.color,
          amountEur,
          pct: total > 0 ? (amountEur / total) * 100 : 0,
        };
      })
      .sort((a, b) => b.amountEur - a.amountEur);
  }, [data.rows]);

  const investVsCash = useMemo(() => {
    let investedEur = 0;
    let cashEur = 0;
    for (const row of data.rows) {
      if (row.enabled === false || row.valueEur <= 0) continue;
      if (CATEGORY_METADATA[row.category].group === 'cash') {
        cashEur += row.valueEur;
      } else {
        investedEur += row.valueEur;
      }
    }
    const total = investedEur + cashEur;
    return {
      investedEur,
      cashEur,
      total,
      investedPct: total > 0 ? (investedEur / total) * 100 : 0,
      cashPct: total > 0 ? (cashEur / total) * 100 : 0,
    };
  }, [data.rows]);

  const categorySlices = useMemo<readonly DonutSliceInput[]>(
    () =>
      categoryBreakdown.map((item) => ({
        id: item.category,
        label: item.label,
        value: item.amountEur,
        color: item.color,
      })),
    [categoryBreakdown],
  );

  const investVsCashSlices = useMemo<readonly DonutSliceInput[]>(() => {
    const list: DonutSliceInput[] = [];
    if (isInvestmentEnabled && investVsCash.investedEur > 0) {
      list.push({
        id: 'investment',
        label: 'Inversión',
        value: investVsCash.investedEur,
        color: '#8b5cf6',
      });
    }
    if (isCashEnabled && investVsCash.cashEur > 0) {
      list.push({
        id: 'cash',
        label: 'Efectivo',
        value: investVsCash.cashEur,
        color: '#10b981',
      });
    }
    return list;
  }, [
    investVsCash.cashEur,
    investVsCash.investedEur,
    isCashEnabled,
    isInvestmentEnabled,
  ]);

  const showCashCenter = !isInvestmentEnabled && isCashEnabled;
  const investVsCashCenterValue = formatPercent(
    showCashCenter ? investVsCash.cashPct : investVsCash.investedPct,
    1,
  );
  const investVsCashCenterLabel = showCashCenter ? 'EFECTIVO' : 'INVERTIDO';

  const hasPositiveTotal = investVsCash.total > 0;
  const hasAnyToggleable = Boolean(
    onToggleAsset && data.rows.some((r) => r.toggleable !== false),
  );

  const renderAssetRow = (row: InspectorAssetSlice, compact: boolean) => {
    const isEnabled = row.enabled !== false;
    const canToggle = Boolean(onToggleAsset && row.toggleable !== false);

    const inner = (
      <>
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full transition-opacity ${
              isEnabled ? 'opacity-100' : 'opacity-35'
            }`}
            style={{ backgroundColor: row.color }}
          />
          <span
            className={`truncate ${
              isEnabled
                ? 'font-medium text-slate-700 dark:text-slate-200'
                : 'text-slate-400 line-through dark:text-slate-500'
            }`}
          >
            {row.name}
          </span>
        </span>

        <div className="flex shrink-0 items-center gap-1">
          {isEnabled ? (
            <>
              <span className="tabular-nums-pro font-semibold text-slate-900 dark:text-slate-100">
                {row.valueText}
              </span>
              {row.shareText && (
                <span
                  title="Peso sobre el total de activos seleccionados en este punto"
                  className="tabular-nums-pro rounded bg-slate-100 px-1 py-0 text-[9px] font-medium text-slate-600 sm:text-[10px] dark:bg-slate-800 dark:text-slate-300"
                >
                  {row.shareText}
                </span>
              )}
            </>
          ) : (
            <span className="rounded bg-slate-200/80 px-1.5 py-0 text-[9px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Oculto
            </span>
          )}
          {canToggle &&
            (isEnabled ? (
              <Eye className="h-3 w-3 shrink-0 text-indigo-500/75 dark:text-indigo-400/75" />
            ) : (
              <EyeOff className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
            ))}
        </div>
      </>
    );

    const padClass = compact ? 'px-2 py-1 text-[10.5px]' : 'px-2 py-1 text-[11px]';

    if (canToggle) {
      return (
        <button
          key={row.id}
          type="button"
          aria-pressed={isEnabled}
          title={
            isEnabled
              ? `Ocultar ${row.name} del gráfico`
              : `Mostrar ${row.name} en el gráfico`
          }
          onClick={() => onToggleAsset?.(row.id)}
          className={`flex w-full items-center justify-between gap-2 rounded-lg border text-left transition-colors active:scale-[0.99] ${padClass} ${
            isEnabled
              ? 'border-slate-200/80 bg-white hover:border-indigo-400/60 hover:bg-indigo-500/8 dark:border-slate-800 dark:bg-slate-900/75 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10'
              : 'border-dashed border-slate-200/70 bg-transparent opacity-65 hover:border-slate-300 hover:opacity-100 dark:border-slate-800/80 dark:hover:border-slate-700'
          }`}
        >
          {inner}
        </button>
      );
    }

    return (
      <div
        key={row.id}
        className={`flex items-center justify-between gap-2 rounded-lg border border-transparent ${padClass}`}
      >
        {inner}
      </div>
    );
  };

  return (
    <div
      ref={wrapperRef}
      role="status"
      aria-live="polite"
      data-chart-inspector="true"
      data-highlight-keep="true"
      onPointerDown={(e) => e.stopPropagation()}
      style={
        fullscreenMode ? undefined : { maxHeight: `${containerMaxHeightPx}px` }
      }
      className={
        fullscreenMode
          ? 'flex h-full w-full flex-col overflow-hidden rounded-xl border border-indigo-500/35 bg-slate-50/90 dark:border-slate-700/90 dark:bg-slate-950/75'
          : 'absolute top-full right-0 left-0 z-30 mt-1.5 flex flex-col overflow-hidden rounded-2xl border border-indigo-500/40 bg-white/98 shadow-2xl dark:border-slate-700 dark:bg-slate-900/98'
      }
    >
      {/* Cabecera fija */}
      <div
        className={`flex shrink-0 touch-none items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 select-none dark:border-slate-800 dark:bg-slate-900/90 ${
          fullscreenMode ? 'px-2.5 py-1' : 'px-3 py-2'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="tabular-nums-pro text-xs font-bold text-slate-900 dark:text-white">
              {data.title}
            </span>
            {data.badge && (
              <span
                className={`rounded-full px-1.5 py-0 text-[9px] font-bold ${
                  data.badge.tone === 'deficit'
                    ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                    : data.badge.tone === 'today'
                      ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                      : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                }`}
              >
                {data.badge.label}
              </span>
            )}
            {isPinned ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-500/15 px-1.5 py-0 text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                <Pin className="h-2.5 w-2.5" />
                Fijado
              </span>
            ) : (
              isDesktop && (
                <span className="hidden text-[10px] text-slate-400 xl:inline dark:text-slate-500">
                  · Clic en el gráfico para fijar y activar/desactivar activos
                </span>
              )
            )}
            {data.note && (
              <span className="hidden truncate text-[10px] text-slate-500 sm:inline dark:text-slate-400">
                · {data.note}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* En móvil y PC vertical (<lg) fullscreen: conmutador persistente Activos | Donuts */}
            {fullscreenMode && !isDesktop && hasPositiveTotal && (
              <div
                role="tablist"
                aria-label="Vista del inspector"
                className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileFsTab === 'assets'}
                  onClick={() => setMobileFsTab('assets')}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    mobileFsTab === 'assets'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Activos
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileFsTab === 'donuts'}
                  onClick={() => setMobileFsTab('donuts')}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    mobileFsTab === 'donuts'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Donuts
                </button>
              </div>
            )}

            {data.totalText && (
              <span className="tabular-nums-pro shrink-0 text-xs font-bold text-indigo-600 dark:text-cyan-300">
                Total: {data.totalText}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar detalle del punto"
          className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* CUERPO: Layout horizontal equilibrado en Pantalla Completa vs. apilado en modo normal */}
      {fullscreenMode ? (
        isDesktop ? (
          /* PC PANTALLA COMPLETA: 3 columnas horizontales que ocupan 100% de la altura sin cortar nada */
          <div className="grid min-h-0 flex-1 grid-cols-12 gap-2 p-2">
            {/* Columna 1: Lista compacta de activos con scroll propio */}
            <div
              className={`flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain pr-0.5 ${
                hasPositiveTotal
                  ? 'col-span-4 xl:col-span-5'
                  : 'col-span-12'
              }`}
            >
              {data.deficitWarning && (
                <div className="flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-500/12 px-2 py-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-3 w-3 shrink-0 text-rose-500" />
                  <span className="truncate">{data.deficitWarning}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-1 xl:grid-cols-2">
                {data.rows.map((row) => renderAssetRow(row, true))}
              </div>
            </div>

            {/* Columna 2: Distribución por Categoría (Donut SVG instantáneo + leyenda a la derecha) */}
            {hasPositiveTotal && (
              <div className="col-span-4 flex min-h-0 flex-col rounded-xl border border-slate-200/80 bg-white/90 p-2 dark:border-slate-800 dark:bg-slate-900/75">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <h4 className="truncate text-[11px] font-semibold text-slate-900 dark:text-white">
                    Distribución por Categoría
                  </h4>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    {categoryBreakdown.length} activas
                  </span>
                </div>

                <div className="flex min-h-0 flex-1 items-center gap-2">
                  <MiniSvgDonut
                    slices={categorySlices}
                    size={132}
                    centerValue={formatCompactEur(
                      investVsCash.total,
                      privacyMode,
                    )}
                    centerLabel="TOTAL"
                    isDark={isDark}
                    privacyMode={privacyMode}
                  />

                  <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
                    {categoryBreakdown.map((item) => (
                      <div
                        key={item.category}
                        className="tabular-nums-pro flex items-center justify-between gap-1.5 rounded-md border border-slate-200/70 bg-slate-50/80 px-1.5 py-0.5 text-[10px] dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                            {item.label}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold text-slate-500 dark:text-slate-300">
                          {item.pct < 0.1
                            ? '<0,1%'
                            : formatPercent(item.pct, 1)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Columna 3: Inversión vs. Efectivo (Donut SVG instantáneo + tarjetas apiladas a la derecha) */}
            {hasPositiveTotal && (
              <div className="col-span-4 xl:col-span-3 flex min-h-0 flex-col rounded-xl border border-slate-200/80 bg-white/90 p-2 dark:border-slate-800 dark:bg-slate-900/75">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-1">
                  <h4 className="truncate text-[11px] font-semibold text-slate-900 dark:text-white">
                    Inversión vs. Efectivo
                  </h4>
                  <span className="shrink-0 text-[10px] text-slate-400">
                    Selección
                  </span>
                </div>

                <div className="flex min-h-0 flex-1 items-center gap-2">
                  <MiniSvgDonut
                    slices={investVsCashSlices}
                    size={132}
                    centerValue={investVsCashCenterValue}
                    centerLabel={investVsCashCenterLabel}
                    isDark={isDark}
                    privacyMode={privacyMode}
                  />

                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div
                      className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                        isInvestmentEnabled
                          ? 'border-violet-500/25 bg-violet-500/10'
                          : 'border-violet-500/20 bg-violet-500/5 opacity-35'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" />
                        <span className="truncate">Inversión</span>
                      </div>
                      {isInvestmentEnabled ? (
                        <div className="tabular-nums-pro mt-0.5 flex items-baseline justify-between gap-1">
                          <span className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                            {formatCompactEur(
                              investVsCash.investedEur,
                              privacyMode,
                            )}
                          </span>
                          <span className="shrink-0 text-[9px] text-slate-500 dark:text-slate-400">
                            {formatPercent(investVsCash.investedPct, 1)}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500">
                          Oculto
                        </p>
                      )}
                    </div>

                    <div
                      className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                        isCashEnabled
                          ? 'border-emerald-500/25 bg-emerald-500/10'
                          : 'border-emerald-500/20 bg-emerald-500/5 opacity-35'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                        <span className="truncate">Efectivo</span>
                      </div>
                      {isCashEnabled ? (
                        <div className="tabular-nums-pro mt-0.5 flex items-baseline justify-between gap-1">
                          <span className="truncate text-[11px] font-bold text-slate-900 dark:text-white">
                            {formatCompactEur(
                              investVsCash.cashEur,
                              privacyMode,
                            )}
                          </span>
                          <span className="shrink-0 text-[9px] text-slate-500 dark:text-slate-400">
                            {formatPercent(investVsCash.cashPct, 1)}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500">
                          Oculto
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* MÓVIL / PC VERTICAL PANTALLA COMPLETA: Pestaña persistente Activos o Donuts SVG 120 FPS */
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y p-2">
            {mobileFsTab === 'donuts' && hasPositiveTotal ? (
              <div className="grid h-full grid-cols-2 gap-2">
                <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white/90 p-1.5 dark:border-slate-800 dark:bg-slate-900/75">
                  <div className="flex items-center justify-between gap-1">
                    <h4 className="truncate text-[10px] font-semibold text-slate-900 dark:text-white">
                      Categorías
                    </h4>
                    <span className="shrink-0 text-[9px] text-slate-400">
                      {categoryBreakdown.length}
                    </span>
                  </div>
                  <MiniSvgDonut
                    slices={categorySlices}
                    size={104}
                    centerValue={formatCompactEur(
                      investVsCash.total,
                      privacyMode,
                    )}
                    centerLabel="TOTAL"
                    isDark={isDark}
                    privacyMode={privacyMode}
                  />
                  <div className="flex flex-wrap justify-center gap-1">
                    {categoryBreakdown.slice(0, 3).map((item) => (
                      <span
                        key={item.category}
                        className="tabular-nums-pro inline-flex items-center gap-0.5 text-[9px] font-medium text-slate-600 dark:text-slate-300"
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>{formatPercent(item.pct, 0)}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white/90 p-1.5 dark:border-slate-800 dark:bg-slate-900/75">
                  <h4 className="truncate text-[10px] font-semibold text-slate-900 dark:text-white">
                    Inversión vs. Efectivo
                  </h4>
                  <MiniSvgDonut
                    slices={investVsCashSlices}
                    size={104}
                    centerValue={investVsCashCenterValue}
                    centerLabel={investVsCashCenterLabel}
                    isDark={isDark}
                    privacyMode={privacyMode}
                  />
                  <div className="tabular-nums-pro flex items-center justify-center gap-2 text-[9px] font-semibold">
                    <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
                      {formatPercent(investVsCash.investedPct, 0)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {formatPercent(investVsCash.cashPct, 0)}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {data.deficitWarning && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-rose-500/12 px-2 py-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="h-3 w-3 shrink-0 text-rose-500" />
                    <span>{data.deficitWarning}</span>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {data.rows.map((row) => renderAssetRow(row, true))}
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        /* MODO NORMAL (desplegable debajo de la gráfica con Donuts SVG instantáneos en tiempo real) */
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain touch-pan-y p-3 pb-6">
          {data.deficitWarning && (
            <div className="flex items-center gap-1.5 rounded-lg bg-rose-500/12 px-2.5 py-1.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
              <span>{data.deficitWarning}</span>
            </div>
          )}

          {/* Desglose por activo (orden fijo: pulsa para activar o desactivar sin moverlo de sitio) */}
          <div className="space-y-1.5">
            {hasAnyToggleable && (
              <p className="text-[10px] text-slate-400 dark:text-slate-500">
                Pulsa un activo para activarlo o desactivarlo en el gráfico
              </p>
            )}

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {data.rows.map((row) => renderAssetRow(row, false))}
            </div>
          </div>

          {/* Ambas ruedas SVG en tiempo real */}
          {hasPositiveTotal && (
            <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2 dark:border-slate-800">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-1 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold text-slate-900 dark:text-white">
                    Distribución por Categoría
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    {categoryBreakdown.length} activas
                  </span>
                </div>

                <MiniSvgDonut
                  slices={categorySlices}
                  size={140}
                  centerValue={formatCompactEur(
                    investVsCash.total,
                    privacyMode,
                  )}
                  centerLabel="PATRIMONIO"
                  isDark={isDark}
                  privacyMode={privacyMode}
                />

                <div className="mt-1.5 flex flex-wrap gap-1">
                  {categoryBreakdown.map((item) => (
                    <span
                      key={item.category}
                      className="tabular-nums-pro inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span>{item.label}</span>
                      <span className="text-slate-400">
                        {item.pct < 0.1 ? '<0,1%' : formatPercent(item.pct, 1)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="mb-1 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold text-slate-900 dark:text-white">
                    Inversión vs. Efectivo
                  </h4>
                  <span className="text-[10px] text-slate-400">
                    Sobre selección
                  </span>
                </div>

                <MiniSvgDonut
                  slices={investVsCashSlices}
                  size={140}
                  centerValue={investVsCashCenterValue}
                  centerLabel={investVsCashCenterLabel}
                  isDark={isDark}
                  privacyMode={privacyMode}
                />

                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <div
                    className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                      isInvestmentEnabled
                        ? 'border-violet-500/25 bg-violet-500/10'
                        : 'border-violet-500/20 bg-violet-500/5 opacity-35'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                      <span className="h-2 w-2 rounded-full bg-violet-500" />
                      <span>Inversión</span>
                    </div>
                    {isInvestmentEnabled ? (
                      <>
                        <p className="tabular-nums-pro mt-0.5 truncate text-[11px] font-bold text-slate-900 dark:text-white">
                          {formatCompactEur(
                            investVsCash.investedEur,
                            privacyMode,
                          )}
                        </p>
                        <p className="tabular-nums-pro text-[9px] text-slate-500 dark:text-slate-400">
                          {formatPercent(investVsCash.investedPct, 1)}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Desactivado
                        </p>
                        <p className="text-[9px] text-slate-400 dark:text-slate-500">
                          Oculto en selección
                        </p>
                      </>
                    )}
                  </div>

                  <div
                    className={`rounded-lg border px-2 py-1.5 transition-opacity ${
                      isCashEnabled
                        ? 'border-emerald-500/25 bg-emerald-500/10'
                        : 'border-emerald-500/20 bg-emerald-500/5 opacity-35'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span>Efectivo</span>
                    </div>
                    {isCashEnabled ? (
                      <>
                        <p className="tabular-nums-pro mt-0.5 truncate text-[11px] font-bold text-slate-900 dark:text-white">
                          {formatCompactEur(investVsCash.cashEur, privacyMode)}
                        </p>
                        <p className="tabular-nums-pro text-[9px] text-slate-500 dark:text-slate-400">
                          {formatPercent(investVsCash.cashPct, 1)}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Desactivado
                        </p>
                        <p className="text-[9px] text-slate-400 dark:text-slate-500">
                          Oculto en selección
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});