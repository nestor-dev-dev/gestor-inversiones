import { useCallback, useMemo, useState } from 'react';
import type { ECElementEvent, EChartsOption } from 'echarts';
import { RotateCcw } from 'lucide-react';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
} from '../../../domain/models/asset';
import type { CategoryBreakdown } from '../../../domain/models/metrics';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
} from '../../utils/formatters';
import type { HudHighlight } from '../layout/KpiBar';
import { EChartCanvas } from './EChartCanvas';

interface CategoryDonutChartProps {
  readonly categories: readonly CategoryBreakdown[];
  readonly totalWealthEur: number;
  readonly isDark: boolean;
  readonly privacyMode: boolean;
  readonly selectedCategory?: AssetCategoryId | null;
  readonly highlight?: HudHighlight;
  readonly hiddenCategories?: readonly AssetCategoryId[];
  readonly onToggleHiddenCategory?: (category: AssetCategoryId) => void;
  readonly onShowAllCategories?: () => void;
  readonly onSelectCategory?: (category: AssetCategoryId) => void;
  readonly onClearHighlight?: () => void;
}

export function CategoryDonutChart({
  categories,
  totalWealthEur,
  isDark,
  privacyMode,
  selectedCategory = null,
  highlight,
  hiddenCategories: controlledHiddenCategories,
  onToggleHiddenCategory,
  onShowAllCategories,
  onSelectCategory,
  onClearHighlight,
}: CategoryDonutChartProps) {
  const [internalHiddenCategories, setInternalHiddenCategories] = useState<
    readonly AssetCategoryId[]
  >([]);

  const hiddenCategories =
    controlledHiddenCategories ?? internalHiddenCategories;

  const activeCategories = useMemo(
    () =>
      [...categories]
        .filter((c) => c.totalEur > 0)
        .sort((a, b) => b.totalEur - a.totalEur),
    [categories],
  );

  const effectiveHighlight: HudHighlight = useMemo(() => {
    if (highlight !== undefined) return highlight;
    if (selectedCategory) {
      return { type: 'category', category: selectedCategory };
    }
    return null;
  }, [highlight, selectedCategory]);

  const hiddenSet = useMemo(
    () => new Set<AssetCategoryId>(hiddenCategories),
    [hiddenCategories],
  );

  const visibleCategories = useMemo(
    () => activeCategories.filter((c) => !hiddenSet.has(c.category)),
    [activeCategories, hiddenSet],
  );

  const visibleTotalEur = useMemo(
    () => visibleCategories.reduce((sum, c) => sum + c.totalEur, 0),
    [visibleCategories],
  );

  const hiddenActiveCount = useMemo(
    () => activeCategories.filter((c) => hiddenSet.has(c.category)).length,
    [activeCategories, hiddenSet],
  );

  const handleToggleHidden = (catId: AssetCategoryId) => {
    if (onToggleHiddenCategory) {
      onToggleHiddenCategory(catId);
      return;
    }
    setInternalHiddenCategories((prev) =>
      prev.includes(catId)
        ? prev.filter((id) => id !== catId)
        : [...prev, catId],
    );
  };

  const handleShowAll = () => {
    if (onShowAllCategories) {
      onShowAllCategories();
      return;
    }
    setInternalHiddenCategories([]);
  };

  const handleElementClick = useCallback(
    (params: ECElementEvent) => {
      if (!onSelectCategory) return;
      const data = params.data as { categoryId?: AssetCategoryId } | undefined;
      if (data?.categoryId) {
        onSelectCategory(data.categoryId);
      }
    },
    [onSelectCategory],
  );

  const isCategoryDimmed = useCallback(
    (catId: AssetCategoryId): boolean => {
      if (!effectiveHighlight) return false;
      if (effectiveHighlight.type === 'category') {
        return effectiveHighlight.category !== catId;
      }
      return CATEGORY_METADATA[catId].group !== effectiveHighlight.group;
    },
    [effectiveHighlight],
  );

  const option = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const centerTotal =
      hiddenActiveCount > 0 ? visibleTotalEur : totalWealthEur;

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
          const amount = formatEur(Number(item.value ?? 0), privacyMode);
          const pct = formatPercent(Number(item.percent ?? 0));
          return `
            <div style="min-width: 165px; padding: 2px 4px;">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
                <span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${item.color ?? '#6366f1'};"></span>
                <strong style="font-weight:600;">${item.name ?? ''}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Importe</span>
                <span>${amount}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                <span style="color:${textSecondary};">Peso</span>
                <strong>${pct}</strong>
              </div>
            </div>
          `;
        },
      },
      graphic: [
        {
          type: 'group',
          left: 'center',
          top: '43%',
          children: [
            {
              type: 'text',
              style: {
                text: hiddenActiveCount > 0 ? 'VISIBLE' : 'PATRIMONIO',
                textAlign: 'center',
                fill: textSecondary,
                fontSize: 10,
                fontWeight: 600,
                fontFamily: 'Inter, sans-serif',
              },
              top: 0,
              left: 'center',
            },
            {
              type: 'text',
              style: {
                text: formatCompactEur(centerTotal, privacyMode),
                textAlign: 'center',
                fill: textPrimary,
                fontSize: 20,
                fontWeight: 700,
                fontFamily: 'JetBrains Mono, monospace',
              },
              top: 17,
              left: 'center',
            },
          ],
        },
      ],
      series: [
        {
          name: 'Distribución por Categoría',
          type: 'pie',
          radius: ['58%', '82%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          padAngle: 2,
          itemStyle: {
            borderRadius: 6,
            borderColor: isDark ? '#020617' : '#ffffff',
            borderWidth: 2,
          },
          label: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 6,
          },
          data: visibleCategories.map((cat) => {
            const dimmed = isCategoryDimmed(cat.category);
            return {
              value: cat.totalEur,
              name: cat.shortLabel,
              categoryId: cat.category,
              itemStyle: {
                color: cat.color,
                opacity: dimmed ? 0.22 : 1,
              },
            };
          }),
        },
      ],
    };
  }, [
    hiddenActiveCount,
    isCategoryDimmed,
    isDark,
    privacyMode,
    totalWealthEur,
    visibleCategories,
    visibleTotalEur,
  ]);

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800/90 dark:bg-slate-900/70">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Distribución por Categoría
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pulsa un sector para resaltar o un botón de la leyenda para ocultar
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {hiddenActiveCount > 0 && (
            <button
              type="button"
              data-highlight-keep="true"
              onClick={handleShowAll}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-600 transition-colors hover:bg-indigo-500/25 dark:text-indigo-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Activar todas</span>
            </button>
          )}
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {visibleCategories.length}/{activeCategories.length} activas
          </span>
        </div>
      </div>

      {activeCategories.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-16 text-xs text-slate-500 dark:text-slate-400">
          Añade posiciones para visualizar la distribución por categoría.
        </div>
      ) : (
        <>
          {visibleCategories.length === 0 ? (
            <div className="flex h-[240px] flex-col items-center justify-center gap-2 text-center text-xs text-slate-500 dark:text-slate-400">
              <span>Has ocultado todas las categorías del gráfico.</span>
              <button
                type="button"
                data-highlight-keep="true"
                onClick={handleShowAll}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Activar todas
              </button>
            </div>
          ) : (
            <EChartCanvas
              option={option}
              height={240}
              onElementClick={handleElementClick}
              onBlankClick={onClearHighlight}
            />
          )}

          {/* Leyenda completa siempre visible sin paginación <1/2> */}
          <div
            data-highlight-keep="true"
            className="mt-3 flex flex-wrap items-center justify-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800/80"
          >
            {activeCategories.map((cat) => {
              const isHidden = hiddenSet.has(cat.category);
              const dimmed = !isHidden && isCategoryDimmed(cat.category);

              return (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => handleToggleHidden(cat.category)}
                  title={
                    isHidden
                      ? `Volver a mostrar ${cat.label}`
                      : `Ocultar ${cat.label} de los gráficos`
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-all ${
                    isHidden
                      ? 'border-slate-200 bg-slate-100/70 text-slate-400 line-through opacity-60 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500'
                      : dimmed
                        ? 'border-slate-200/70 bg-white/60 text-slate-500 opacity-45 dark:border-slate-800/70 dark:bg-slate-900/50 dark:text-slate-400'
                        : 'border-slate-200 bg-slate-50/90 text-slate-700 hover:border-slate-300 hover:bg-white dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-600'
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isHidden ? '#64748b' : cat.color,
                    }}
                  />
                  <span>{cat.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}