import { useEffect, useRef, useState } from 'react';
import { Coins, Percent, ShieldCheck, TrendingUp } from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  type AssetCategoryId,
  type LiquidityGroup,
} from '../../../domain/models/asset';
import {
  formatCompactEur,
  formatEur,
  formatPercent,
  formatTer,
} from '../../utils/formatters';

export type HudHighlight =
  | null
  | { readonly type: 'category'; readonly category: AssetCategoryId }
  | { readonly type: 'group'; readonly group: LiquidityGroup };

export type KpiBarLayout = 'all' | 'pinned' | 'mobile-extras';

type KpiCardId = 'wealth' | 'invested' | 'cash' | 'ter';

interface KpiBarProps {
  readonly highlight?: HudHighlight;
  readonly onHighlightChange?: (next: HudHighlight) => void;
  readonly interactive?: boolean;
  readonly layout?: KpiBarLayout;
}

function formatMobileCompactAmount(value: number, privacy: boolean): string {
  if (privacy) return '••• €';
  if (Math.abs(value) >= 10000) {
    return formatCompactEur(value, false);
  }
  return formatEur(value, false);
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

  const [expandedMobileId, setExpandedMobileId] = useState<KpiCardId | null>(
    null,
  );
  const mobileHudRef = useRef<HTMLDivElement | null>(null);

  // Repliega el botón expandido SOLO con un toque limpio fuera (nunca al deslizar/scrollear)
  useEffect(() => {
    if (expandedMobileId === null) return;

    let outsideTap: {
      readonly pointerId: number;
      readonly startX: number;
      readonly startY: number;
    } | null = null;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && mobileHudRef.current?.contains(target)) {
        outsideTap = null;
        return;
      }
      outsideTap = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
      };
    };

    const handlePointerMove = (event: PointerEvent) => {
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

    const handlePointerUp = (event: PointerEvent) => {
      if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
      const dist = Math.hypot(
        event.clientX - outsideTap.startX,
        event.clientY - outsideTap.startY,
      );
      outsideTap = null;
      if (dist <= 10) {
        setExpandedMobileId(null);
      }
    };

    const handlePointerCancel = () => {
      outsideTap = null;
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointermove', handlePointerMove, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('pointercancel', handlePointerCancel, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointermove', handlePointerMove, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('pointercancel', handlePointerCancel, true);
    };
  }, [expandedMobileId]);

  // En móvil ya van los 4 en el segundo HUD superior: no se duplican tarjetas abajo
  if (layout === 'mobile-extras') {
    return null;
  }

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

  const handleMobilePillClick = (id: KpiCardId) => {
    const isAlreadyExpanded = expandedMobileId === id;
    if (isAlreadyExpanded) {
      setExpandedMobileId(null);
      if (canInteract && onHighlightChange && (id === 'invested' || id === 'cash')) {
        onHighlightChange(null);
      }
      return;
    }

    setExpandedMobileId(id);
    if (!canInteract || !onHighlightChange) return;

    if (id === 'invested') {
      onHighlightChange({ type: 'group', group: 'investment' });
    } else if (id === 'cash') {
      onHighlightChange({ type: 'group', group: 'cash' });
    } else if (id === 'wealth') {
      onHighlightChange(null);
    }
  };

  const allCards = [
    {
      id: 'wealth' as const,
      label: 'Patrimonio Total',
      shortLabel: 'Patrimonio',
      value: formatEur(kpis.totalWealthEur, privacy),
      compactValue: formatMobileCompactAmount(kpis.totalWealthEur, privacy),
      subtext: `${kpis.holdingsCount} posiciones · ${kpis.activeCategoriesCount} categorías`,
      icon: Coins,
      accent:
        'from-indigo-500/20 to-indigo-500/5 text-indigo-400 border-indigo-500/25',
      mobileBaseClass:
        'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:border-indigo-400/35 dark:bg-indigo-500/18 dark:text-indigo-200',
      mobileExpandedClass:
        'border-indigo-500/80 bg-indigo-500/20 text-indigo-900 ring-1 ring-indigo-500/40 dark:border-indigo-400/80 dark:bg-indigo-500/25 dark:text-indigo-100',
      mobileLabelClass: 'text-indigo-600 dark:text-indigo-300',
      clickable: canInteract && highlight !== null,
      activeRing: '',
      dimmed: false,
      activeBadge: null as string | null,
      onClick: handleClearHighlight,
      title:
        canInteract && highlight !== null
          ? 'Mostrar todo sin filtro'
          : undefined,
    },
    {
      id: 'invested' as const,
      label: 'Total Invertido',
      shortLabel: 'Invertido',
      value: formatEur(kpis.totalInvestedEur, privacy),
      compactValue: formatMobileCompactAmount(kpis.totalInvestedEur, privacy),
      subtext: `${formatPercent(kpis.investedPercent)} del patrimonio`,
      icon: TrendingUp,
      accent:
        'from-violet-500/20 to-violet-500/5 text-violet-400 border-violet-500/25',
      mobileBaseClass:
        'border-violet-500/35 bg-violet-500/12 text-violet-700 dark:border-violet-400/35 dark:bg-violet-500/18 dark:text-violet-200',
      mobileExpandedClass:
        'border-violet-500/80 bg-violet-500/20 text-violet-900 ring-1 ring-violet-500/40 dark:border-violet-400/80 dark:bg-violet-500/25 dark:text-violet-100',
      mobileLabelClass: 'text-violet-600 dark:text-violet-300',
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
    },
    {
      id: 'cash' as const,
      label: 'Liquidez Total',
      shortLabel: 'Liquidez',
      value: formatEur(kpis.totalCashEur, privacy),
      compactValue: formatMobileCompactAmount(kpis.totalCashEur, privacy),
      subtext: `${formatPercent(kpis.cashPercent)} en cuentas y efectivo`,
      icon: ShieldCheck,
      accent:
        'from-emerald-500/20 to-emerald-500/5 text-emerald-400 border-emerald-500/25',
      mobileBaseClass:
        'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200',
      mobileExpandedClass:
        'border-emerald-500/80 bg-emerald-500/20 text-emerald-900 ring-1 ring-emerald-500/40 dark:border-emerald-400/80 dark:bg-emerald-500/25 dark:text-emerald-100',
      mobileLabelClass: 'text-emerald-600 dark:text-emerald-300',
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
    },
    {
      id: 'ter' as const,
      label: 'TER Medio Ponderado',
      shortLabel: 'TER Medio',
      value:
        kpis.totalInvestedEur > 0
          ? formatTer(kpis.weightedTerOnInvested)
          : '0,00%',
      compactValue:
        kpis.totalInvestedEur > 0
          ? formatTer(kpis.weightedTerOnInvested)
          : '0,00%',
      subtext: `Coste: ${formatEur(kpis.estimatedAnnualFeeEur, privacy)} / año`,
      icon: Percent,
      accent:
        'from-amber-500/20 to-amber-500/5 text-amber-400 border-amber-500/25',
      mobileBaseClass:
        'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:border-amber-400/35 dark:bg-amber-500/18 dark:text-amber-200',
      mobileExpandedClass:
        'border-amber-500/80 bg-amber-500/20 text-amber-900 ring-1 ring-amber-500/40 dark:border-amber-400/80 dark:bg-amber-500/25 dark:text-amber-100',
      mobileLabelClass: 'text-amber-600 dark:text-amber-300',
      clickable: false,
      activeRing: '',
      dimmed: false,
      activeBadge: null as string | null,
      onClick: undefined,
      title: undefined,
    },
  ];

  const desktopGridClass = isPinned
    ? 'hidden md:grid md:grid-cols-4 md:gap-2.5'
    : 'hidden md:grid md:grid-cols-2 md:gap-3 xl:grid-cols-4';

  return (
    <section aria-label="Indicadores clave de cartera">
      {/* MÓVIL (<md): Segundo HUD compacto de 4 botones por color + valor (sin iconos) */}
      <div
        ref={mobileHudRef}
        data-highlight-keep="true"
        className="flex w-full items-stretch gap-1 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 md:hidden dark:border-slate-800 dark:bg-slate-900/85"
      >
        {allCards.map((card) => {
          const isExpanded = expandedMobileId === card.id;
          const hasAnyExpanded = expandedMobileId !== null;
          const isCompressed = hasAnyExpanded && !isExpanded;

          return (
            <button
              key={`mob-${card.id}`}
              type="button"
              data-highlight-keep="true"
              aria-expanded={isExpanded}
              aria-label={`${card.label}: ${card.value}`}
              onClick={() => handleMobilePillClick(card.id)}
              style={{
                flexGrow: isExpanded ? 3.6 : isCompressed ? 0.85 : 1,
                flexBasis: 0,
              }}
              className={`min-w-0 overflow-hidden rounded-lg border transition-[flex-grow,background-color,border-color,opacity] duration-200 ease-out active:scale-[0.98] ${
                isExpanded
                  ? `${card.mobileExpandedClass} px-2.5 py-1.5 text-left`
                  : `${card.mobileBaseClass} flex items-center justify-center px-1 py-1.5 text-center`
              } ${card.dimmed && !isExpanded ? 'opacity-45' : 'opacity-100'}`}
            >
              {isExpanded ? (
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span
                      className={`truncate text-[9px] font-bold tracking-wide uppercase ${card.mobileLabelClass}`}
                    >
                      {card.label}
                    </span>
                    <span className="tabular-nums-pro shrink-0 text-xs font-extrabold text-slate-900 dark:text-white">
                      {card.value}
                    </span>
                  </div>
                  <p className="tabular-nums-pro mt-0.5 truncate text-[10px] font-medium text-slate-600 dark:text-slate-300">
                    {card.subtext}
                  </p>
                </div>
              ) : (
                <span
                  className={`tabular-nums-pro block w-full truncate font-bold tracking-tight ${
                    isCompressed ? 'text-[10px]' : 'text-[11px]'
                  }`}
                >
                  {isCompressed
                    ? card.id === 'ter'
                      ? card.compactValue
                      : formatCompactEur(
                          card.id === 'wealth'
                            ? kpis.totalWealthEur
                            : card.id === 'invested'
                              ? kpis.totalInvestedEur
                              : kpis.totalCashEur,
                          privacy,
                        )
                    : card.compactValue}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* PC (md+): Exactamente igual que antes */}
      <div className={desktopGridClass}>
        {allCards.map((card) => {
          const Icon = card.icon;

          const baseClasses = `group relative block w-full overflow-hidden rounded-xl border border-slate-200/90 bg-white ${
            isPinned
              ? 'px-3 py-2 sm:px-3.5 sm:py-2.5'
              : 'rounded-2xl p-3.5 sm:p-4'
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
      </div>
    </section>
  );
}