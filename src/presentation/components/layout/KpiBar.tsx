import { Coins, Percent, ShieldCheck, TrendingUp } from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import { formatEur, formatPercent, formatTer } from '../../utils/formatters';

export function KpiBar() {
  const { summary, state } = usePortfolio();
  const { kpis } = summary;
  const privacy = state.uiPreferences.privacyMode;

  const cards = [
    {
      id: 'wealth',
      label: 'Patrimonio Total',
      value: formatEur(kpis.totalWealthEur, privacy),
      subtext: `${kpis.holdingsCount} posiciones · ${kpis.activeCategoriesCount} categorías activas`,
      icon: Coins,
      accent: 'from-indigo-500/20 to-indigo-500/5 text-indigo-400 border-indigo-500/25',
    },
    {
      id: 'invested',
      label: 'Total Invertido',
      value: formatEur(kpis.totalInvestedEur, privacy),
      subtext: `${formatPercent(kpis.investedPercent)} del patrimonio total`,
      icon: TrendingUp,
      accent: 'from-cyan-500/20 to-cyan-500/5 text-cyan-400 border-cyan-500/25',
    },
    {
      id: 'cash',
      label: 'Liquidez Total',
      value: formatEur(kpis.totalCashEur, privacy),
      subtext: `${formatPercent(kpis.cashPercent)} en cuentas remuneradas y efectivo`,
      icon: ShieldCheck,
      accent: 'from-emerald-500/20 to-emerald-500/5 text-emerald-400 border-emerald-500/25',
    },
    {
      id: 'ter',
      label: 'TER Medio Ponderado',
      value: kpis.totalInvestedEur > 0 ? formatTer(kpis.weightedTerOnInvested) : '0,00%',
      subtext: `Coste estimado: ${formatEur(kpis.estimatedAnnualFeeEur, privacy)} / año`,
      icon: Percent,
      accent: 'from-amber-500/20 to-amber-500/5 text-amber-400 border-amber-500/25',
    },
  ] as const;

  return (
    <section
      aria-label="Indicadores clave de cartera"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <article
            key={card.id}
            className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all hover:border-slate-300 dark:border-slate-800/90 dark:bg-slate-900/70 dark:hover:border-slate-700"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  {card.label}
                </p>
                <p className="tabular-nums-pro mt-1.5 truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                  {card.value}
                </p>
              </div>
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br ${card.accent}`}
              >
                <Icon className="h-5 w-5" />
              </div>
            </div>
            <p className="mt-2.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {card.subtext}
            </p>
          </article>
        );
      })}
    </section>
  );
}