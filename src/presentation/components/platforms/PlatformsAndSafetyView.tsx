import { useCallback, useMemo, useRef, useState } from 'react';
import type { ECElementEvent, EChartsOption } from 'echarts';
import {
  AlertOctagon,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Globe,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  CATEGORY_METADATA,
  type LiquidityGroup,
  type PlatformRegion,
} from '../../../domain/models/asset';
import type { PlatformAlert } from '../../../domain/models/metrics';
import { formatEur, formatPercent } from '../../utils/formatters';
import { EChartCanvas } from '../charts/EChartCanvas';
import type { HudHighlight } from '../layout/KpiBar';
import { EmergencyFundCard } from './EmergencyFundCard';
import { PlatformLimitsPanel } from './PlatformLimitsPanel';

interface PlatformsAndSafetyViewProps {
  readonly highlight?: HudHighlight;
  readonly onHighlightChange?: (next: HudHighlight) => void;
}

const REGION_META: Record<
  PlatformRegion,
  { readonly label: string; readonly className: string }
> = {
  es: {
    label: 'España (ES)',
    className:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  eu_foreign: {
    label: 'Extranjero UE',
    className:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  non_eu: {
    label: 'Fuera UE',
    className:
      'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  self_custody: {
    label: 'Autocustodia',
    className:
      'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  },
};

export function PlatformsAndSafetyView({
  highlight = null,
  onHighlightChange,
}: PlatformsAndSafetyViewProps) {
  const {
    state,
    platformExposures,
    emergencyFundStatus,
    totalAlertsCount,
    setEmergencyFundConfig,
    setPlatformLimitsConfig,
  } = usePortfolio();

  const [showLimitsConfig, setShowLimitsConfig] = useState(false);
  const legendSelectedRef = useRef<Readonly<Record<string, boolean>>>({
    Inversión: true,
    Efectivo: true,
  });

  const isDark = state.uiPreferences.theme === 'dark';
  const privacyMode = state.uiPreferences.privacyMode;

  const activeGroup: LiquidityGroup | null = useMemo(() => {
    if (!highlight) return null;
    if (highlight.type === 'group') return highlight.group;
    return CATEGORY_METADATA[highlight.category].group;
  }, [highlight]);

  const handleLegendSelectChanged = useCallback(
    (selected: Readonly<Record<string, boolean>>) => {
      legendSelectedRef.current = selected;
      const invVisible = selected['Inversión'] ?? true;
      const cashVisible = selected['Efectivo'] ?? true;

      if (
        (!invVisible && activeGroup === 'investment') ||
        (!cashVisible && activeGroup === 'cash')
      ) {
        onHighlightChange?.(null);
      }
    },
    [activeGroup, onHighlightChange],
  );

  const handleChartElementClick = useCallback(
    (params: ECElementEvent) => {
      if (!onHighlightChange) return;

      // Si el usuario ya desactivó una serie en la leyenda (ej. solo ve Efectivo),
      // pulsar las barras únicamente muestra el detalle sin forzar un redibujado ni reactivar nada.
      const invVisible = legendSelectedRef.current['Inversión'] ?? true;
      const cashVisible = legendSelectedRef.current['Efectivo'] ?? true;
      if (!invVisible || !cashVisible) return;

      const clickedGroup: LiquidityGroup | null =
        params.seriesName === 'Efectivo'
          ? 'cash'
          : params.seriesName === 'Inversión'
            ? 'investment'
            : null;
      if (!clickedGroup) return;

      if (activeGroup === clickedGroup) {
        onHighlightChange(null);
      } else {
        onHighlightChange({ type: 'group', group: clickedGroup });
      }
    },
    [activeGroup, onHighlightChange],
  );

  const handleChartBlankClick = useCallback(() => {
    onHighlightChange?.(null);
  }, [onHighlightChange]);

  const allAlerts = useMemo<readonly PlatformAlert[]>(
    () => platformExposures.flatMap((p) => p.alerts),
    [platformExposures],
  );

  const chartOption = useMemo<EChartsOption>(() => {
    const textPrimary = isDark ? '#f8fafc' : '#0f172a';
    const textSecondary = isDark ? '#94a3b8' : '#475569';
    const gridLine = isDark
      ? 'rgba(148, 163, 184, 0.12)'
      : 'rgba(15, 23, 42, 0.08)';
    const surfaceBg = isDark ? '#0f172a' : '#ffffff';
    const borderCol = isDark ? '#1e293b' : '#e2e8f0';

    const sortedAsc = [...platformExposures].reverse();
    const invOpacity = activeGroup === 'cash' ? 0.16 : 1;
    const cashOpacity = activeGroup === 'investment' ? 0.16 : 1;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        borderWidth: 1,
        textStyle: { color: textPrimary, fontSize: 12 },
        formatter: (rawParams: unknown) => {
          const list = Array.isArray(rawParams) ? rawParams : [rawParams];
          const first = list[0] as { name?: string } | undefined;
          const rows = list
            .map((raw) => {
              const p = raw as {
                seriesName?: string;
                value?: number;
                color?: string;
              };
              const val = Number(p.value ?? 0);
              if (val <= 0) return '';
              return `
                <div style="display:flex;justify-content:space-between;gap:14px;font-family:JetBrains Mono,monospace;">
                  <span style="display:flex;align-items:center;gap:6px;color:${textSecondary};">
                    <span style="width:8px;height:8px;border-radius:9999px;background:${p.color ?? '#8b5cf6'};display:inline-block;"></span>
                    ${p.seriesName ?? ''}
                  </span>
                  <strong>${formatEur(val, privacyMode)}</strong>
                </div>
              `;
            })
            .filter(Boolean)
            .join('');

          return `
            <div style="min-width:190px;padding:2px 4px;">
              <div style="font-weight:600;margin-bottom:5px;">${first?.name ?? ''}</div>
              ${rows}
            </div>
          `;
        },
      },
      legend: {
        top: 0,
        right: 0,
        textStyle: { color: textSecondary, fontSize: 12 },
      },
      grid: {
        left: 10,
        right: 20,
        top: 34,
        bottom: 8,
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridLine, type: 'dashed' } },
        axisLabel: {
          color: textSecondary,
          fontSize: 11,
          formatter: (val: number) =>
            privacyMode ? '••' : `${val.toLocaleString('es-ES')} €`,
        },
      },
      yAxis: {
        type: 'category',
        data: sortedAsc.map((p) => p.platform),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: textPrimary,
          fontSize: 12,
          fontWeight: 500,
        },
      },
      series: [
        {
          name: 'Inversión',
          type: 'bar',
          stack: 'platform',
          barMaxWidth: 22,
          itemStyle: {
            color: '#8b5cf6',
            opacity: invOpacity,
            borderRadius: [0, 4, 4, 0],
          },
          data: sortedAsc.map((p) => p.investedEur),
        },
        {
          name: 'Efectivo',
          type: 'bar',
          stack: 'platform',
          barMaxWidth: 22,
          itemStyle: {
            color: '#059669',
            opacity: cashOpacity,
            borderRadius: [0, 4, 4, 0],
          },
          data: sortedAsc.map((p) => p.cashEur),
        },
      ],
    };
  }, [activeGroup, isDark, platformExposures, privacyMode]);

  const chartHeight = Math.max(240, platformExposures.length * 42 + 56);

  return (
    <section
      aria-label="Plataformas, alertas y colchón de emergencia"
      className="space-y-5"
    >
      {/* Cabecera */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
            Plataformas, Seguridad y Colchón de Emergencia
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Controla dónde está custodiado tu capital, tus límites FGD / Modelo
            721 y la salud de tu reserva de liquidez
          </p>
        </div>

        <button
          type="button"
          data-highlight-keep="true"
          onClick={() => setShowLimitsConfig((prev) => !prev)}
          className={`inline-flex w-fit shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
            showLimitsConfig
              ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span className="inline-grid text-center">
            <span
              className={`col-start-1 row-start-1 ${showLimitsConfig ? 'visible' : 'invisible'}`}
              aria-hidden={!showLimitsConfig}
            >
              Ocultar umbrales
            </span>
            <span
              className={`col-start-1 row-start-1 ${showLimitsConfig ? 'invisible' : 'visible'}`}
              aria-hidden={showLimitsConfig}
            >
              Configurar alertas
            </span>
          </span>
        </button>
      </div>

      {/* Panel editable de umbrales */}
      {showLimitsConfig && (
        <PlatformLimitsPanel
          config={state.platformLimitsConfig}
          onChangeConfig={setPlatformLimitsConfig}
        />
      )}

      {/* Colchón de emergencia (se atenúa si estás filtrando solo por Inversión) */}
      <div
        className={`rounded-2xl transition-all duration-200 ${
          activeGroup === 'investment'
            ? 'opacity-30'
            : activeGroup === 'cash'
              ? 'ring-2 ring-emerald-500/40'
              : 'opacity-100'
        }`}
      >
        <EmergencyFundCard
          status={emergencyFundStatus}
          config={state.emergencyFundConfig}
          privacyMode={privacyMode}
          onChangeConfig={setEmergencyFundConfig}
        />
      </div>

      {/* Resumen de Alertas Activas */}
      {totalAlertsCount > 0 ? (
        <div className="space-y-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/5 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            <span>
              {totalAlertsCount}{' '}
              {totalAlertsCount === 1
                ? 'alerta de seguridad/fiscalidad activa'
                : 'alertas de seguridad/fiscalidad activas'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {allAlerts.map((alert) => {
              const isDanger = alert.severity === 'danger';
              return (
                <div
                  key={alert.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    isDanger
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                      : 'border-amber-500/30 bg-white/80 text-slate-800 dark:bg-slate-900/70 dark:text-slate-200'
                  }`}
                >
                  {isDanger ? (
                    <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {alert.title} · {alert.platform}
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-90">
                      {alert.message}
                    </p>
                    <p className="tabular-nums-pro mt-1 text-[11px] font-medium opacity-80">
                      Actual: {formatEur(alert.currentEur, privacyMode)} ·
                      Umbral: {formatEur(alert.thresholdEur, false)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            Todas tus plataformas están dentro de los límites configurados (FGD,
            diversificación de bróker y umbral Modelo 721).
          </span>
        </div>
      )}

      {/* Gráfico + Tarjetas de Exposición por Plataforma */}
      {platformExposures.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-10 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <Building2 className="h-8 w-8 text-slate-400" />
          <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">
            Sin plataformas registradas todavía
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Cuando añadas posiciones en tu cartera, aquí verás el reparto
            automático por bróker, banco y custodia.
          </p>
        </div>
      ) : (
        <>
          {/* Gráfico interactivo de exposición */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800/90 dark:bg-slate-900/70">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Exposición por Entidad / Plataforma (€)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Desglose entre capital invertido y liquidez depositada (pulsa
                  un bloque o los KPIs superiores para resaltar)
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {platformExposures.length} entidades
              </span>
            </div>

            <EChartCanvas
              option={chartOption}
              height={chartHeight}
              onElementClick={handleChartElementClick}
              onBlankClick={handleChartBlankClick}
              onLegendSelectChanged={handleLegendSelectChanged}
            />
          </div>

          {/* Grid de tarjetas detalladas por plataforma */}
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {platformExposures.map((exp) => {
              const regionBadge = REGION_META[exp.region];
              const {
                fgdLimitEur,
                brokerDiversificationWarningEur,
                modelo721ThresholdEur,
              } = state.platformLimitsConfig;

              const fgdRatio =
                fgdLimitEur > 0 && exp.cashEur > 0
                  ? Math.min(100, (exp.cashEur / fgdLimitEur) * 100)
                  : null;

              const brokerRatio =
                brokerDiversificationWarningEur > 0 && exp.investedEur > 0
                  ? Math.min(
                      100,
                      (exp.investedEur / brokerDiversificationWarningEur) * 100,
                    )
                  : null;

              const isForeignCrypto =
                exp.cryptoEur > 0 &&
                (exp.region === 'eu_foreign' || exp.region === 'non_eu') &&
                modelo721ThresholdEur > 0;
              const m721Ratio = isForeignCrypto
                ? Math.min(100, (exp.cryptoEur / modelo721ThresholdEur) * 100)
                : null;

              const isCardDimmed =
                (activeGroup === 'investment' && exp.investedEur <= 0) ||
                (activeGroup === 'cash' && exp.cashEur <= 0);

              const cardRingClass =
                !isCardDimmed && activeGroup === 'investment'
                  ? 'border-violet-500/60 dark:border-violet-400/60'
                  : !isCardDimmed && activeGroup === 'cash'
                    ? 'border-emerald-500/60 dark:border-emerald-400/60'
                    : 'border-slate-200/90 dark:border-slate-800/90';

              return (
                <article
                  key={exp.platform}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm transition-all duration-200 dark:bg-slate-900/70 ${cardRingClass} ${
                    isCardDimmed ? 'opacity-25' : 'opacity-100'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                            {exp.platform}
                          </h4>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${regionBadge.className}`}
                          >
                            <Globe className="h-2.5 w-2.5" />
                            {regionBadge.label}
                          </span>
                        </div>
                        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <Wallet className="h-3 w-3" />
                          <span>
                            {exp.holdingsCount}{' '}
                            {exp.holdingsCount === 1
                              ? 'posición'
                              : 'posiciones'}
                          </span>
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="tabular-nums-pro text-base font-bold text-slate-900 dark:text-white">
                          {formatEur(exp.totalEur, privacyMode)}
                        </p>
                        <p className="tabular-nums-pro text-xs font-medium text-indigo-600 dark:text-indigo-300">
                          {formatPercent(exp.percentOfTotal)} del total
                        </p>
                      </div>
                    </div>

                    {/* Sub-métricas con resaltado por grupo */}
                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50/80 p-2.5 text-center dark:bg-slate-950/50">
                      <div
                        className={`rounded-lg py-0.5 transition-opacity ${
                          activeGroup === 'cash'
                            ? 'opacity-30'
                            : activeGroup === 'investment'
                              ? 'bg-violet-500/10'
                              : ''
                        }`}
                      >
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Invertido
                        </p>
                        <p className="tabular-nums-pro mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {formatEur(exp.investedEur, privacyMode)}
                        </p>
                      </div>

                      <div
                        className={`rounded-lg py-0.5 transition-opacity ${
                          activeGroup === 'investment'
                            ? 'opacity-30'
                            : activeGroup === 'cash'
                              ? 'bg-emerald-500/10'
                              : ''
                        }`}
                      >
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Efectivo
                        </p>
                        <p className="tabular-nums-pro mt-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatEur(exp.cashEur, privacyMode)}
                        </p>
                      </div>

                      <div
                        className={`rounded-lg py-0.5 transition-opacity ${
                          activeGroup === 'cash' ? 'opacity-30' : ''
                        }`}
                      >
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Cripto
                        </p>
                        <p className="tabular-nums-pro mt-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                          {formatEur(exp.cryptoEur, privacyMode)}
                        </p>
                      </div>
                    </div>

                    {/* Barras de control visual frente a umbrales */}
                    <div className="mt-3 space-y-2">
                      {fgdRatio !== null && (
                        <div
                          className={
                            activeGroup === 'investment' ? 'opacity-30' : ''
                          }
                        >
                          <div className="mb-1 flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Uso límite FGD (efectivo)</span>
                            <span className="tabular-nums-pro font-medium">
                              {formatPercent(fgdRatio, 1)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              style={{ width: `${fgdRatio}%` }}
                              className={`h-full rounded-full ${
                                fgdRatio >= 100
                                  ? 'bg-rose-500'
                                  : fgdRatio >= 85
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                            />
                          </div>
                        </div>
                      )}

                      {brokerRatio !== null && (
                        <div
                          className={activeGroup === 'cash' ? 'opacity-30' : ''}
                        >
                          <div className="mb-1 flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Umbral diversificación bróker</span>
                            <span className="tabular-nums-pro font-medium">
                              {formatPercent(brokerRatio, 1)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              style={{ width: `${brokerRatio}%` }}
                              className={`h-full rounded-full ${
                                brokerRatio >= 100
                                  ? 'bg-amber-500'
                                  : 'bg-violet-500'
                              }`}
                            />
                          </div>
                        </div>
                      )}

                      {m721Ratio !== null && (
                        <div
                          className={activeGroup === 'cash' ? 'opacity-30' : ''}
                        >
                          <div className="mb-1 flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Umbral Modelo 721 (cripto extranjera)</span>
                            <span className="tabular-nums-pro font-medium">
                              {formatPercent(m721Ratio, 1)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              style={{ width: `${m721Ratio}%` }}
                              className={`h-full rounded-full ${
                                m721Ratio >= 100
                                  ? 'bg-rose-500'
                                  : m721Ratio >= 80
                                    ? 'bg-amber-500'
                                    : 'bg-orange-400'
                              }`}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Alertas específicas de esta entidad */}
                  {exp.alerts.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      {exp.alerts.map((alert) => (
                        <div
                          key={alert.id}
                          className={`flex items-center gap-1.5 text-[11px] font-medium ${
                            alert.severity === 'danger'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{alert.title}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}