import { useMemo, type ReactNode } from 'react';
import { ShieldCheck, TrendingUp } from 'lucide-react';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type LiquidityGroup,
} from '../../../domain/models/asset';
import type { CategoryBreakdown } from '../../../domain/models/metrics';
import { formatEur, formatPercent } from '../../utils/formatters';
import type { HudHighlight } from '../layout/KpiBar';

interface CategoryVsCashBarChartProps {
  readonly categories: readonly CategoryBreakdown[];
  readonly totalWealthEur: number;
  readonly isDark: boolean;
  readonly privacyMode: boolean;
  readonly highlight?: HudHighlight;
  readonly onSelectCategory?: (category: AssetCategoryId) => void;
  /** Slot opcional que aparece justo debajo de Inversiones en pantallas verticales (<lg) */
  readonly investmentDrilldownSlot?: ReactNode;
}

interface BarTableBlockProps {
  readonly title: string;
  readonly group: LiquidityGroup;
  readonly items: readonly CategoryBreakdown[];
  readonly maxEur: number;
  readonly groupTotalEur: number;
  readonly totalWealthEur: number;
  readonly privacyMode: boolean;
  readonly highlight: HudHighlight;
  readonly onSelectCategory?: (category: AssetCategoryId) => void;
}

function BarTableBlock({
  title,
  group,
  items,
  maxEur,
  groupTotalEur,
  totalWealthEur,
  privacyMode,
  highlight,
  onSelectCategory,
}: BarTableBlockProps) {
  const Icon = group === 'cash' ? ShieldCheck : TrendingUp;
  const groupPct =
    totalWealthEur > 0 ? (groupTotalEur / totalWealthEur) * 100 : 0;

  const isWholeBlockDimmed =
    highlight !== null &&
    ((highlight.type === 'group' && highlight.group !== group) ||
      (highlight.type === 'category' &&
        CATEGORY_METADATA[highlight.category].group !== group));

  return (
    <div
      className={`rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm transition-opacity sm:p-5 dark:border-slate-800/90 dark:bg-slate-900/70 ${
        isWholeBlockDimmed ? 'opacity-45' : 'opacity-100'
      }`}
    >
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800/80">
        <div className="flex items-center gap-2">
          <div
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
              group === 'cash'
                ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                : 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-400'
            }`}
          >
            <Icon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {title}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {items.length} {items.length === 1 ? 'categoría' : 'categorías'}{' '}
              con saldo
            </p>
          </div>
        </div>

        <div className="text-right">
          <p className="tabular-nums-pro text-sm font-bold text-slate-900 dark:text-white">
            {formatEur(groupTotalEur, privacyMode)}
          </p>
          <p className="tabular-nums-pro text-[11px] text-slate-500 dark:text-slate-400">
            {formatPercent(groupPct, 1)} del total
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Sin posiciones registradas en este bloque.
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((cat) => {
            const widthPct =
              maxEur > 0 ? Math.max(2, (cat.totalEur / maxEur) * 100) : 0;

            const isRowDimmed =
              highlight !== null &&
              ((highlight.type === 'category' &&
                highlight.category !== cat.category) ||
                (highlight.type === 'group' && cat.group !== highlight.group));

            const isRowSelected =
              highlight?.type === 'category' &&
              highlight.category === cat.category;

            return (
              <button
                key={cat.category}
                type="button"
                data-highlight-keep="true"
                onClick={() => onSelectCategory?.(cat.category)}
                className={`group w-full rounded-xl border p-2.5 text-left transition-all ${
                  isRowSelected
                    ? 'border-indigo-500/60 bg-indigo-500/5 dark:border-indigo-400/60'
                    : 'border-transparent hover:border-slate-200 hover:bg-slate-50/80 dark:hover:border-slate-800 dark:hover:bg-slate-800/40'
                } ${isRowDimmed ? 'opacity-25' : 'opacity-100'}`}
              >
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span>{cat.shortLabel}</span>
                  </span>

                  <span className="tabular-nums-pro text-xs text-slate-600 dark:text-slate-300">
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      {formatEur(cat.totalEur, privacyMode)}
                    </strong>{' '}
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      ({formatPercent(cat.percentOfTotal, 1)})
                    </span>
                  </span>
                </div>

                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800/90">
                  <div
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: cat.color,
                    }}
                    className="h-full rounded-full transition-all duration-300"
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CategoryVsCashBarChart({
  categories,
  totalWealthEur,
  privacyMode,
  highlight = null,
  onSelectCategory,
  investmentDrilldownSlot,
}: CategoryVsCashBarChartProps) {
  const { investmentItems, cashItems, maxEur, investmentTotal, cashTotal } =
    useMemo(() => {
      const nonZero = categories.filter((c) => c.totalEur > 0);
      const inv = nonZero
        .filter((c) => c.group === 'investment')
        .sort((a, b) => b.totalEur - a.totalEur);
      const cash = nonZero
        .filter((c) => c.group === 'cash')
        .sort((a, b) => b.totalEur - a.totalEur);

      const globalMax = nonZero.reduce(
        (max, c) => (c.totalEur > max ? c.totalEur : max),
        0,
      );

      return {
        investmentItems: inv,
        cashItems: cash,
        maxEur: globalMax,
        investmentTotal: inv.reduce((sum, c) => sum + c.totalEur, 0),
        cashTotal: cash.reduce((sum, c) => sum + c.totalEur, 0),
      };
    }, [categories]);

  if (investmentItems.length === 0 && cashItems.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 text-center text-xs text-slate-500 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70 dark:text-slate-400">
        No hay categorías con saldo todavía.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <BarTableBlock
          title="Tabla de Inversión (€)"
          group="investment"
          items={investmentItems}
          maxEur={maxEur}
          groupTotalEur={investmentTotal}
          totalWealthEur={totalWealthEur}
          privacyMode={privacyMode}
          highlight={highlight}
          onSelectCategory={onSelectCategory}
        />

        {/* En pantallas verticales (<lg), el desglose de inversiones aparece aquí */}
        {investmentDrilldownSlot && (
          <div className="lg:hidden">{investmentDrilldownSlot}</div>
        )}
      </div>

      <BarTableBlock
        title="Tabla de Efectivo / Liquidez (€)"
        group="cash"
        items={cashItems}
        maxEur={maxEur}
        groupTotalEur={cashTotal}
        totalWealthEur={totalWealthEur}
        privacyMode={privacyMode}
        highlight={highlight}
        onSelectCategory={onSelectCategory}
      />
    </div>
  );
}