import { Coins, Percent, ShieldCheck, TrendingUp } from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type LiquidityGroup,
} from '../../../domain/models/asset';
import { formatEur, formatPercent, formatTer } from '../../utils/formatters';

export type HudHighlight =
  | null
  | { readonly type: 'category'; readonly category: AssetCategoryId }
  | { readonly type: 'group'; readonly group: LiquidityGroup };

interface KpiBarProps {
  readonly highlight?: HudHighlight;
  readonly onHighlightChange?: (next: HudHighlight) => void;
  readonly interactive?: boolean;
}

export function KpiBar({
  highlight = null,
  onHighlightChange,
  interactive = false,
}: KpiBarProps) {
  const { summary, state } = usePortfolio();
  const { kpis } = summary;
  const privacy = state.uiPreferences.privacyMode;

  const activeGroup: LiquidityGroup | null =
    highlight === null
      ? null
      : highlight.type === 'group'
        ? highlight.group
        : CATEGORY_METADATA[highlight.category].group;

  const isInvestedActive =
    highlight?.type === 'group' && highlight.group === 'investment';
  const isCashActive =
    highlight?.type === 'group' && highlight.group === 'cash';

  const canInteract = interactive && Boolean(onHighlightChange);

  const handleToggleGroup = (group: LiquidityGroup) => {
    if (!canInteract || !onHighlightChange) return;
    if (highlight?.type === 'group' && highlight.group === group) {
      onHighlightChange(null);
      return;
    }
    onHighlightChange({ type: 'group', group });
  };

  const handleClearHighlight = () => {
    if (!canInteract || !onHighlightChange) return;
    onHighlightChange(null);
  };

  const cards = [
    {
      id: 'wealth',
      label: 'Patrimonio Total',
      value: formatEur(kpis.totalWealthEur, privacy),
      subtext: `${kpis.holdingsCount} posiciones · ${kpis.activeCategoriesCount} categorías activas`,
      icon: Coins,
      accent:
        'from-indigo-500/20 to-indigo-500/5 text-indigo-400 border-indigo-500/25',
      clickable: canInteract && highlight !== null,
      activeRing: '',
      dimmed: false,
      activeBadge: null as string | null,
      onClick: handleClearHighlight,
      title:
        canInteract && highlight !== null
          ? 'Mostrar todas las categorías en claro'
          : undefined,
    },
    {
      id: 'invested',
      label: 'Total Invertido',
      value: formatEur(kpis.totalInvestedEur, privacy),
      subtext: `${formatPercent(kpis.investedPercent)} del patrimonio total`,
      icon: TrendingUp,
      accent:
        'from-cyan-500/20 to-cyan-500/5 text-cyan-400 border-cyan-500/25',
      clickable: canInteract,
      activeRing: isInvestedActive
        ? 'border-cyan-500/70 ring-2 ring-cyan-500/40 dark:border-cyan-400/70'
        : activeGroup === 'investment'
          ? 'border-indigo-500/50 dark:border-indigo-400/50'
          : '',
      dimmed: activeGroup === 'cash',
      activeBadge: isInvestedActive ? 'Resaltado' : null,
      onClick: () => handleToggleGroup('investment'),
      title: canInteract
        ? 'Haz clic para resaltar solo tus inversiones en los gráficos'
        : undefined,
    },
    {
      id: 'cash',
      label: 'Liquidez Total',
      value: formatEur(kpis.totalCashEur, privacy),
      subtext: `${formatPercent(kpis.cashPercent)} en cuentas remuneradas y efectivo`,
      icon: ShieldCheck,
      accent:
        'from-emerald-500/20 to-emerald-500/5 text-emerald-400 border-emerald-500/25',
      clickable: canInteract,
      activeRing: isCashActive
        ? 'border-emerald-500/70 ring-2 ring-emerald-500/40 dark:border-emerald-400/70'
        : activeGroup === 'cash'
          ? 'border-emerald-500/50 dark:border-emerald-400/50'
          : '',
      dimmed: activeGroup === 'investment',
      activeBadge: isCashActive ? 'Resaltado' : null,
      onClick: () => handleToggleGroup('cash'),
      title: canInteract
        ? 'Haz clic para resaltar solo el efectivo y liquidez en los gráficos'
        : undefined,
    },
    {
      id: 'ter',
      label: 'TER Medio Ponderado',
      value:
        kpis.totalInvestedEur > 0
          ? formatTer(kpis.weightedTerOnInvested)
          : '0,00%',
      subtext: `Coste estimado: ${formatEur(kpis.estimatedAnnualFeeEur, privacy)} / año`,
      icon: Percent,
      accent:
        'from-amber-500/20 to-amber-500/5 text-amber-400 border-amber-500/25',
      clickable: false,
      activeRing: '',
      dimmed: false,
      activeBadge: null as string | null,
      onClick: undefined,
      title: undefined,
    },
  ] as const;

  return (
    <section
      aria-label="Indicadores clave de cartera"
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        const baseClasses = `group relative w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 text-left shadow-sm transition-all dark:border-slate-800/90 dark:bg-slate-900/70 ${
          card.clickable
            ? 'cursor-pointer hover:border-indigo-400/70 hover:shadow-md active:scale-[0.99] dark:hover:border-indigo-500/60'
            : 'hover:border-slate-300 dark:hover:border-slate-700'
        } ${card.activeRing} ${card.dimmed ? 'opacity-45' : 'opacity-100'}`;

        const content = (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[11px] font-medium tracking-wide text-slate-500 uppercase sm:text-xs dark:text-slate-400">
                    {card.label}
                  </p>
                  {card.activeBadge && (
                    <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                      {card.activeBadge}
                    </span>
                  )}
                </div>
                <p className="tabular-nums-pro mt-1.5 truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                  {card.value}
                </p>
              </div>
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br sm:h-10 sm:w-10 ${card.accent}`}
              >
                <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
            </div>
            <p className="mt-2 truncate text-xs text-slate-500 dark:text-slate-400">
              {card.subtext}
            </p>
          </>
        );

        if (card.clickable) {
          return (
            <button
              key={card.id}
              type="button"
              title={card.title}
              data-highlight-keep="true"
              onClick={card.onClick}
              aria-pressed={Boolean(card.activeBadge)}
              className={baseClasses}
            >
              {content}
            </button>
          );
        }

        return (
          <article key={card.id} className={baseClasses}>
            {content}
          </article>
        );
      })}
    </section>
  );
}