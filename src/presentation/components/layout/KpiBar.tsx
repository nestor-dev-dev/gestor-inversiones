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

export type KpiBarLayout = 'all' | 'pinned' | 'mobile-extras';

interface KpiBarProps {
  readonly highlight?: HudHighlight;
  readonly onHighlightChange?: (next: HudHighlight) => void;
  readonly interactive?: boolean;
  readonly layout?: KpiBarLayout;
}

export function KpiBar({
  highlight = null,
  onHighlightChange,
  interactive = false,
  layout = 'all',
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
  const isPinned = layout === 'pinned';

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

  const allCards = [
    {
      id: 'wealth' as const,
      label: 'Patrimonio Total',
      value: formatEur(kpis.totalWealthEur, privacy),
      subtext: `${kpis.holdingsCount} posiciones · ${kpis.activeCategoriesCount} categorías`,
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
          ? 'Mostrar todo sin filtro'
          : undefined,
      pinnedMobileVisible: false,
    },
    {
      id: 'invested' as const,
      label: 'Total Invertido',
      value: formatEur(kpis.totalInvestedEur, privacy),
      subtext: `${formatPercent(kpis.investedPercent)} del patrimonio`,
      icon: TrendingUp,
      accent:
        'from-violet-500/20 to-violet-500/5 text-violet-400 border-violet-500/25',
      clickable: canInteract,
      activeRing: isInvestedActive
        ? 'border-violet-500/80 ring-2 ring-violet-500/35 dark:border-violet-400/80'
        : activeGroup === 'investment'
          ? 'border-violet-500/50 dark:border-violet-400/50'
          : '',
      dimmed: activeGroup === 'cash',
      activeBadge: isInvestedActive ? 'Activo' : null,
      onClick: () => handleToggleGroup('investment'),
      title: canInteract
        ? 'Pulsa para resaltar solo tus inversiones'
        : undefined,
      pinnedMobileVisible: true,
    },
    {
      id: 'cash' as const,
      label: 'Liquidez Total',
      value: formatEur(kpis.totalCashEur, privacy),
      subtext: `${formatPercent(kpis.cashPercent)} en cuentas y efectivo`,
      icon: ShieldCheck,
      accent:
        'from-emerald-500/20 to-emerald-500/5 text-emerald-400 border-emerald-500/25',
      clickable: canInteract,
      activeRing: isCashActive
        ? 'border-emerald-500/80 ring-2 ring-emerald-500/35 dark:border-emerald-400/80'
        : activeGroup === 'cash'
          ? 'border-emerald-500/50 dark:border-emerald-400/50'
          : '',
      dimmed: activeGroup === 'investment',
      activeBadge: isCashActive ? 'Activo' : null,
      onClick: () => handleToggleGroup('cash'),
      title: canInteract
        ? 'Pulsa para resaltar solo tu efectivo y liquidez'
        : undefined,
      pinnedMobileVisible: true,
    },
    {
      id: 'ter' as const,
      label: 'TER Medio Ponderado',
      value:
        kpis.totalInvestedEur > 0
          ? formatTer(kpis.weightedTerOnInvested)
          : '0,00%',
      subtext: `Coste: ${formatEur(kpis.estimatedAnnualFeeEur, privacy)} / año`,
      icon: Percent,
      accent:
        'from-amber-500/20 to-amber-500/5 text-amber-400 border-amber-500/25',
      clickable: false,
      activeRing: '',
      dimmed: false,
      activeBadge: null as string | null,
      onClick: undefined,
      title: undefined,
      pinnedMobileVisible: false,
    },
  ];

  const cardsToRender =
    layout === 'mobile-extras'
      ? allCards.filter((c) => !c.pinnedMobileVisible)
      : allCards;

  const gridClass =
    layout === 'mobile-extras'
      ? 'grid grid-cols-2 gap-2.5 md:hidden'
      : isPinned
        ? 'grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-2.5'
        : 'grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4';

  return (
    <section
      aria-label={
        layout === 'mobile-extras'
          ? 'Patrimonio total y TER medio'
          : 'Indicadores clave de cartera'
      }
      className={gridClass}
    >
      {cardsToRender.map((card) => {
        const Icon = card.icon;
        const hideOnMobile = isPinned && !card.pinnedMobileVisible;

        const baseClasses = `${
          hideOnMobile ? 'hidden md:block' : 'block'
        } group relative w-full overflow-hidden rounded-xl border border-slate-200/90 bg-white ${
          isPinned ? 'px-3 py-2 sm:px-3.5 sm:py-2.5' : 'rounded-2xl p-3.5 sm:p-4'
        } text-left shadow-sm transition-all dark:border-slate-800/90 dark:bg-slate-900/80 ${
          card.clickable
            ? 'cursor-pointer hover:border-indigo-400/70 hover:shadow-md active:scale-[0.99] dark:hover:border-indigo-500/60'
            : 'hover:border-slate-300 dark:hover:border-slate-700'
        } ${card.activeRing} ${card.dimmed ? 'opacity-40' : 'opacity-100'}`;

        const content = (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-[10px] font-medium tracking-wide text-slate-500 uppercase sm:text-[11px] dark:text-slate-400">
                    {card.label}
                  </p>
                  {card.activeBadge && (
                    <span className="shrink-0 rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">
                      {card.activeBadge}
                    </span>
                  )}
                </div>
                <p
                  className={`tabular-nums-pro mt-0.5 truncate font-bold tracking-tight text-slate-900 dark:text-white ${
                    isPinned
                      ? 'text-base sm:text-lg lg:text-xl'
                      : 'text-lg sm:text-2xl'
                  }`}
                >
                  {card.value}
                </p>
              </div>
              <div
                className={`flex shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br ${
                  isPinned
                    ? 'h-7 w-7 sm:h-8 sm:w-8'
                    : 'h-8 w-8 sm:h-10 sm:w-10'
                } ${card.accent}`}
              >
                <Icon
                  className={
                    isPinned
                      ? 'h-3.5 w-3.5 sm:h-4 sm:w-4'
                      : 'h-4 w-4 sm:h-5 sm:w-5'
                  }
                />
              </div>
            </div>
            <p
              className={`truncate text-slate-500 dark:text-slate-400 ${
                isPinned
                  ? 'mt-0.5 text-[10px] sm:text-[11px]'
                  : 'mt-1.5 text-[11px] sm:text-xs'
              }`}
            >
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