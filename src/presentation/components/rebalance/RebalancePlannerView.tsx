import { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import type { BandStatus } from '../../../domain/models/metrics';
import { calculateRebalancePlan } from '../../../domain/services/rebalanceCalculator';
import { formatEur, formatPercent } from '../../utils/formatters';
import { EChartCanvas } from '../charts/EChartCanvas';
import { RebalanceTargetEditor } from './RebalanceTargetEditor';

interface RebalancePlannerViewProps {
  readonly onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const QUICK_CONTRIBUTIONS = [100, 250, 500, 1000, 2000] as const;

const BAND_BADGE: Record<
  BandStatus,
  { readonly label: string; readonly className: string }
> = {
  within: {
    label: 'En horquilla',
    className:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  below: {
    label: 'Por debajo',
    className:
      'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  },
  above: {
    label: 'Por encima',
    className:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
};

export function RebalancePlannerView({ onNotify }: RebalancePlannerViewProps) {
  const { state, setRebalanceConfig, updateHoldingAmount } = usePortfolio();
  const [contributionText, setContributionText] = useState<string>('500');

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;

  const contributionEur = useMemo(() => {
    const parsed = Number(contributionText.replace(',', '.').trim());
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return parsed;
  }, [contributionText]);

  const plan = useMemo(
    () =>
      calculateRebalancePlan(
        state.holdings,
        state.rebalanceConfig,
        contributionEur,
      ),
    [contributionEur, state.holdings, state.rebalanceConfig],
  );

  const canApplyDirectly =
    state.rebalanceConfig.mode === 'by_holding' &&
    plan.isTargetSumValid &&
    plan.contributionEur > 0 &&
    plan.items.some((item) => item.suggestedContributionEur > 0);

  const handleApplyContribution = () => {
    if (!canApplyDirectly) return;

    const confirmed = window.confirm(
      `¿Sumar ${formatEur(plan.contributionEur, false)} a tus posiciones según este plan de rebalanceo sin ventas?`,
    );
    if (!confirmed) return;

    let updatedCount = 0;
    for (const item of plan.items) {
      if (item.suggestedContributionEur > 0) {
        updateHoldingAmount(item.targetId, item.projectedEur);
        updatedCount += 1;
      }
    }

    setContributionText('0');
    onNotify(
      `Aportación de ${formatEur(plan.contributionEur, privacyMode)} aplicada en ${updatedCount} posiciones.`,
      'success',
    );
  };

  const chartOption = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const gridLine = isDark
      ? 'rgba(148, 163, 184, 0.12)'
      : 'rgba(15, 23, 42, 0.08)';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const labels = plan.items.map((i) =>
      i.label.length > 26 ? `${i.label.slice(0, 24)}…` : i.label,
    );

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 12 },
        valueFormatter: (val) => `${Number(val ?? 0).toFixed(2)}%`,
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: textSecondary, fontSize: 12 },
      },
      grid: {
        left: 10,
        right: 16,
        top: 36,
        bottom: 8,
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: textSecondary,
          fontSize: 11,
          interval: 0,
          rotate: plan.items.length > 4 ? 14 : 0,
        },
      },
      yAxis: {
        type: 'value',
        max: 100,
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        axisLabel: {
          color: textSecondary,
          fontSize: 11,
          formatter: '{value}%',
        },
      },
      series: [
        {
          name: 'Peso Actual',
          type: 'bar',
          barMaxWidth: 24,
          itemStyle: { color: '#64748b', borderRadius: [4, 4, 0, 0] },
          data: plan.items.map((i) => Number(i.currentPercent.toFixed(2))),
        },
        {
          name: 'Tras Aportación',
          type: 'bar',
          barMaxWidth: 24,
          itemStyle: { color: '#6366f1', borderRadius: [4, 4, 0, 0] },
          data: plan.items.map((i) => Number(i.projectedPercent.toFixed(2))),
        },
        {
          name: 'Objetivo',
          type: 'bar',
          barMaxWidth: 24,
          itemStyle: { color: '#10b981', borderRadius: [4, 4, 0, 0] },
          data: plan.items.map((i) => Number(i.targetPercent.toFixed(2))),
        },
      ],
    };
  }, [isDark, plan.items]);

  return (
    <section
      aria-label="Planificador de aportación y rebalanceo sin ventas"
      className="space-y-5"
    >
      {/* Cabecera */}
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            Planificador de Aportación y Rebalanceo sin Ventas
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Dirige tu dinero nuevo hacia los activos infraponderados para acercarte a tus pesos objetivo con 0 € en impuestos
          </p>
        </div>

        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          0 ventas · Sin fricción fiscal
        </span>
      </div>

      {/* Tarjeta de importe a aportar */}
      <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-500/10 via-white to-cyan-500/5 p-5 shadow-sm dark:from-indigo-950/35 dark:via-slate-900/90 dark:to-cyan-950/20">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="space-y-2">
            <label
              htmlFor="rebalance-contribution"
              className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <Coins className="h-4 w-4 text-indigo-500" />
              ¿Cuánto vas a aportar hoy? (€)
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-44">
                <input
                  id="rebalance-contribution"
                  type="text"
                  inputMode="decimal"
                  value={contributionText}
                  onChange={(e) => setContributionText(e.target.value)}
                  placeholder="500"
                  className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-8 pl-3.5 text-base font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm font-semibold text-slate-400">
                  €
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_CONTRIBUTIONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setContributionText(String(preset))}
                    className={`tabular-nums-pro rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                      contributionEur === preset
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    +{preset.toLocaleString('es-ES')} €
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Resumen numérico Base Actual -> Base Proyectada */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[10px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Base evaluada
              </p>
              <p className="tabular-nums-pro text-sm font-bold text-slate-900 dark:text-white">
                {formatEur(plan.currentBaseEur, privacyMode)}
              </p>
            </div>

            <ArrowRight className="hidden h-4 w-4 text-slate-400 sm:block" />

            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2">
              <p className="text-[10px] font-medium tracking-wider text-indigo-600 uppercase dark:text-indigo-300">
                Base proyectada
              </p>
              <p className="tabular-nums-pro text-sm font-bold text-indigo-700 dark:text-indigo-200">
                {formatEur(plan.projectedBaseEur, privacyMode)}
              </p>
            </div>

            {canApplyDirectly && (
              <button
                type="button"
                onClick={handleApplyContribution}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-emerald-600/20 transition-all hover:bg-emerald-500"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Aplicar aportación</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabla de reparto sugerido + Gráfico comparativo */}
      {plan.items.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-indigo-500" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Reparto Sugerido de tu Aportación
                </h3>
              </div>

              {!plan.isTargetSumValid && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  Ajusta la suma de objetivos al 100% para obtener un reparto exacto.
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                    <th className="py-2.5 pr-3 pl-5 font-medium">Elemento</th>
                    <th className="px-3 py-2.5 text-right font-medium">Actual</th>
                    <th className="px-3 py-2.5 text-right font-medium">Objetivo</th>
                    <th className="px-3 py-2.5 text-right font-medium">Desvío</th>
                    <th className="px-3 py-2.5 font-medium">Estado</th>
                    <th className="px-3 py-2.5 text-right font-medium">Aportar (€)</th>
                    <th className="py-2.5 pr-5 pl-3 text-right font-medium">
                      Tras aportar
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {plan.items.map((item) => {
                    const hasBands =
                      item.minBandPercent !== undefined ||
                      item.maxBandPercent !== undefined;
                    const badge = BAND_BADGE[item.bandStatus];

                    return (
                      <tr
                        key={item.targetId}
                        className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-3 pr-3 pl-5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: item.color ?? '#6366f1' }}
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 dark:text-slate-100">
                                {item.label}
                              </p>
                              {item.subtitle && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.subtitle}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="tabular-nums-pro px-3 py-3 text-right">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {formatPercent(item.currentPercent, 1)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatEur(item.currentEur, privacyMode)}
                          </p>
                        </td>

                        <td className="tabular-nums-pro px-3 py-3 text-right">
                          <p className="font-semibold text-indigo-600 dark:text-indigo-300">
                            {formatPercent(item.targetPercent, 1)}
                          </p>
                          {hasBands && (
                            <p className="text-[10px] text-slate-400 dark:text-slate-500">
                              [{item.minBandPercent ?? '0'}% –{' '}
                              {item.maxBandPercent ?? '100'}%]
                            </p>
                          )}
                        </td>

                        <td className="tabular-nums-pro px-3 py-3 text-right">
                          <span
                            className={`inline-flex items-center gap-0.5 font-medium ${
                              item.driftPercent > 0.5
                                ? 'text-amber-600 dark:text-amber-400'
                                : item.driftPercent < -0.5
                                  ? 'text-cyan-600 dark:text-cyan-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {item.driftPercent > 0.5 && (
                              <TrendingUp className="h-3 w-3" />
                            )}
                            {item.driftPercent < -0.5 && (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {item.driftPercent > 0 ? '+' : ''}
                            {formatPercent(item.driftPercent, 1)}
                          </span>
                        </td>

                        <td className="px-3 py-3">
                          {hasBands ? (
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500">
                              Sin banda
                            </span>
                          )}
                        </td>

                        <td className="tabular-nums-pro px-3 py-3 text-right">
                          <span
                            className={`inline-flex rounded-lg px-2.5 py-1 text-xs font-bold ${
                              item.suggestedContributionEur > 0
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                            }`}
                          >
                            +
                            {formatEur(
                              item.suggestedContributionEur,
                              privacyMode,
                            )}
                          </span>
                        </td>

                        <td className="tabular-nums-pro py-3 pr-5 pl-3 text-right">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {formatPercent(item.projectedPercent, 1)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatEur(item.projectedEur, privacyMode)}
                          </p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Gráfico comparativo Actual vs Tras Aportación vs Objetivo */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Convergencia hacia tu Distribución Objetivo (%)
            </h3>
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              Compara tu peso actual frente al resultado inmediato tras aplicar la aportación sugerida
            </p>
            <EChartCanvas option={chartOption} height={270} />
          </div>
        </div>
      )}

      {/* Editor de objetivos */}
      <RebalanceTargetEditor
        holdings={state.holdings}
        config={state.rebalanceConfig}
        onChangeConfig={setRebalanceConfig}
      />
    </section>
  );
}