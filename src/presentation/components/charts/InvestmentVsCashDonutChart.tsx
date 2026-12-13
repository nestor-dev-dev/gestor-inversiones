import { useCallback, useMemo } from 'react';
import type { ECElementEvent, EChartsOption } from 'echarts';
import { Filter, RotateCcw } from 'lucide-react';
import {
  CATEGORY_METADATA,
  type LiquidityGroup,
} from '../../../domain/models/asset';
import type { InvestmentVsCashSummary } from '../../../domain/models/metrics';
import { formatEur, formatPercent } from '../../utils/formatters';
import type { HudHighlight } from '../layout/KpiBar';
import { EChartCanvas } from './EChartCanvas';

interface InvestmentVsCashDonutChartProps {
  readonly data: InvestmentVsCashSummary;
  readonly isDark: boolean;
  readonly privacyMode: boolean;
  readonly highlight?: HudHighlight;
  readonly excludedLabels?: readonly string[];
  readonly onResetExcluded?: () => void;
  readonly onSelectGroup?: (group: LiquidityGroup) => void;
  readonly onClearHighlight?: () => void;
}

export function InvestmentVsCashDonutChart({
  data,
  isDark,
  privacyMode,
  highlight = null,
  excludedLabels = [],
  onResetExcluded,
  onSelectGroup,
  onClearHighlight,
}: InvestmentVsCashDonutChartProps) {
  const hasData = data.investedEur > 0 || data.cashEur > 0;
  const isFiltered = excludedLabels.length > 0;

  const activeGroup: LiquidityGroup | null = useMemo(() => {
    if (!highlight) return null;
    if (highlight.type === 'group') return highlight.group;
    return CATEGORY_METADATA[highlight.category].group;
  }, [highlight]);

  const handleElementClick = useCallback(
    (params: ECElementEvent) => {
      if (!onSelectGroup) return;
      const point = params.data as { groupId?: LiquidityGroup } | undefined;
      if (point?.groupId) {
        onSelectGroup(point.groupId);
      }
    },
    [onSelectGroup],
  );

  const option = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const centerLabel = activeGroup === 'cash' ? 'EFECTIVO' : 'INVERTIDO';
    const centerValue =
      activeGroup === 'cash'
        ? formatPercent(data.cashPercent, 1)
        : formatPercent(data.investedPercent, 1);

    const centerChildren = [
      {
        type: 'text' as const,
        style: {
          text: centerLabel,
          textAlign: 'center' as const,
          fill: textSecondary,
          fontSize: 10,
          fontWeight: 600,
          fontFamily: 'Inter, sans-serif',
        },
        top: 0,
        left: 'center',
      },
      {
        type: 'text' as const,
        style: {
          text: centerValue,
          textAlign: 'center' as const,
          fill: textPrimary,
          fontSize: 22,
          fontWeight: 700,
          fontFamily: 'JetBrains Mono, monospace',
        },
        top: 17,
        left: 'center',
      },
      ...(isFiltered
        ? [
            {
              type: 'text' as const,
              style: {
                text: 'FILTRADO',
                textAlign: 'center' as const,
                fill: isDark ? '#fbbf24' : '#d97706',
                fontSize: 9,
                fontWeight: 700,
                fontFamily: 'Inter, sans-serif',
              },
              top: 45,
              left: 'center',
            },
          ]
        : []),
    ];

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 12 },
        formatter: (rawParams: unknown) => {
          const item = rawParams as {
            name?: string;
            value?: number;
            percent?: number;
            color?: string;
          };
          return `
            <div style="min-width: 165px; padding: 2px 4px;">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
                <span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${item.color ?? '#6366f1'};"></span>
                <strong style="font-weight:600;">${item.name ?? ''}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Importe</span>
                <span>${formatEur(Number(item.value ?? 0), privacyMode)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Ratio</span>
                <strong>${formatPercent(Number(item.percent ?? 0))}</strong>
              </div>
            </div>
          `;
        },
      },
      graphic: [
        {
          type: 'group',
          left: 'center',
          top: isFiltered ? '34%' : '39%',
          children: centerChildren,
        },
      ],
      series: [
        {
          name: 'Inversión vs. Efectivo',
          type: 'pie',
          radius: ['58%', '78%'],
          center: ['50%', '46%'],
          padAngle: 3,
          itemStyle: {
            borderRadius: 6,
            borderColor: isDark ? '#020617' : '#ffffff',
            borderWidth: 2,
          },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 5 },
          data: [
            {
              value: data.investedEur,
              name: 'Inversión',
              groupId: 'investment' as LiquidityGroup,
              itemStyle: {
                color: '#6366f1',
                opacity: activeGroup === 'cash' ? 0.22 : 1,
              },
            },
            {
              value: data.cashEur,
              name: 'Efectivo',
              groupId: 'cash' as LiquidityGroup,
              itemStyle: {
                color: '#10b981',
                opacity: activeGroup === 'investment' ? 0.22 : 1,
              },
            },
          ],
        },
      ],
    };
  }, [
    activeGroup,
    data.cashEur,
    data.cashPercent,
    data.investedEur,
    data.investedPercent,
    isDark,
    isFiltered,
    privacyMode,
  ]);

  const investmentDimmed = activeGroup === 'cash';
  const cashDimmed = activeGroup === 'investment';

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-4 shadow-sm transition-all sm:p-5 dark:bg-slate-900/70 ${
        isFiltered
          ? 'border-amber-500/60 ring-1 ring-amber-500/25 dark:border-amber-400/55 dark:ring-amber-400/20'
          : 'border-slate-200/90 dark:border-slate-800/90'
      }`}
    >
      <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Inversión vs. Efectivo
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isFiltered
              ? 'Proporción recalculada según las categorías visibles'
              : 'Proporción global entre activos invertidos y liquidez disponible'}
          </p>
        </div>

        {isFiltered && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
            <Filter className="h-3 w-3" />
            <span>
              Filtrado (-{excludedLabels.length})
            </span>
          </span>
        )}
      </div>

      {/* Franja destacada cuando hay categorías excluidas */}
      {isFiltered && (
        <div
          data-highlight-keep="true"
          className="mt-2 mb-1 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
        >
          <span className="min-w-0 truncate">
            <strong>Sin:</strong> {excludedLabels.join(', ')}
          </span>
          {onResetExcluded && (
            <button
              type="button"
              onClick={onResetExcluded}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-700 underline decoration-amber-500/60 underline-offset-2 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Restaurar</span>
            </button>
          )}
        </div>
      )}

      {!hasData ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-center text-xs text-slate-500 dark:text-slate-400">
          <span>
            {isFiltered
              ? 'Has ocultado todas las categorías activas.'
              : 'Sin datos para calcular el ratio inversión / efectivo.'}
          </span>
          {isFiltered && onResetExcluded && (
            <button
              type="button"
              data-highlight-keep="true"
              onClick={onResetExcluded}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Activar todas</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <EChartCanvas
            option={option}
            height={230}
            onElementClick={handleElementClick}
            onBlankClick={onClearHighlight}
          />

          {/* Leyenda tabular inferior interactiva */}
          <div className="mt-auto grid grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              data-highlight-keep="true"
              onClick={() => onSelectGroup?.('investment')}
              className={`rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 text-left transition-all ${
                onSelectGroup ? 'cursor-pointer hover:border-indigo-500/60' : ''
              } ${investmentDimmed ? 'opacity-35' : 'opacity-100'}`}
            >
              <div className="flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-300">
                <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                Inversión
              </div>
              <p className="tabular-nums-pro mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
                {formatEur(data.investedEur, privacyMode)}
              </p>
              <p className="tabular-nums-pro text-xs text-slate-500 dark:text-slate-400">
                {formatPercent(data.investedPercent)}
              </p>
            </button>

            <button
              type="button"
              data-highlight-keep="true"
              onClick={() => onSelectGroup?.('cash')}
              className={`rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-left transition-all ${
                onSelectGroup
                  ? 'cursor-pointer hover:border-emerald-500/60'
                  : ''
              } ${cashDimmed ? 'opacity-35' : 'opacity-100'}`}
            >
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Efectivo
              </div>
              <p className="tabular-nums-pro mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
                {formatEur(data.cashEur, privacyMode)}
              </p>
              <p className="tabular-nums-pro text-xs text-slate-500 dark:text-slate-400">
                {formatPercent(data.cashPercent)}
              </p>
            </button>
          </div>
        </>
      )}
    </div>
  );
}