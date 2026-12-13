import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  EmergencyFundLevel,
  EmergencyFundStatus,
} from '../../../domain/models/metrics';
import type { EmergencyFundConfig } from '../../../domain/models/portfolio';
import { formatEur, formatPercent } from '../../utils/formatters';

interface EmergencyFundCardProps {
  readonly status: EmergencyFundStatus;
  readonly config: EmergencyFundConfig;
  readonly privacyMode: boolean;
  readonly onChangeConfig: (next: EmergencyFundConfig) => void;
}

const MONTH_PRESETS = [3, 6, 9, 12] as const;

const STATUS_STYLES: Record<
  EmergencyFundLevel,
  {
    readonly label: string;
    readonly badgeClass: string;
    readonly barClass: string;
    readonly Icon: typeof ShieldCheck;
  }
> = {
  covered: {
    label: 'Colchón cubierto',
    badgeClass:
      'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    barClass: 'from-emerald-500 to-teal-400',
    Icon: CheckCircle2,
  },
  building: {
    label: 'En construcción',
    badgeClass:
      'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300',
    barClass: 'from-amber-500 to-yellow-400',
    Icon: AlertTriangle,
  },
  critical: {
    label: 'Prioridad alta',
    badgeClass:
      'border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-300',
    barClass: 'from-rose-500 to-orange-400',
    Icon: ShieldAlert,
  },
};

export function EmergencyFundCard({
  status,
  config,
  privacyMode,
  onChangeConfig,
}: EmergencyFundCardProps) {
  const [showConfig, setShowConfig] = useState(false);

  const visual = STATUS_STYLES[status.status];
  const StatusIcon = visual.Icon;

  const handleExpenseChange = (rawValue: string) => {
    const parsed = Number(rawValue.replace(',', '.').trim());
    onChangeConfig({
      ...config,
      monthlyEssentialExpensesEur:
        Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
    });
  };

  const handleMonthsChange = (months: number) => {
    onChangeConfig({
      ...config,
      targetMonths: Number.isFinite(months) && months >= 0 ? months : 0,
    });
  };

  return (
    <article className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800/90 dark:bg-slate-900/70">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-500 dark:text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Colchón de Emergencia
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${visual.badgeClass}`}
              >
                <StatusIcon className="h-3 w-3" />
                {visual.label}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Objetivo: {config.targetMonths} meses de gastos esenciales (
              {formatEur(config.monthlyEssentialExpensesEur, privacyMode)}/mes)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowConfig((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
            showConfig
              ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{showConfig ? 'Ocultar ajustes' : 'Configurar colchón'}</span>
        </button>
      </div>

      {/* Panel de configuración justo debajo del botón para que se vea al instante en móvil */}
      {showConfig && (
        <div className="mt-4 space-y-3.5 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3.5 sm:p-4 dark:bg-slate-950/60">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="ef-monthly-expenses"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Gasto mensual esencial (€/mes)
              </label>
              <input
                id="ef-monthly-expenses"
                type="number"
                min={0}
                step={50}
                value={config.monthlyEssentialExpensesEur}
                onChange={(e) => handleExpenseChange(e.target.value)}
                className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="ef-target-months"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Meses objetivo de cobertura
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ef-target-months"
                  type="number"
                  min={1}
                  max={36}
                  step={1}
                  value={config.targetMonths}
                  onChange={(e) => handleMonthsChange(Number(e.target.value))}
                  className="tabular-nums-pro w-20 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {MONTH_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleMonthsChange(m)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        config.targetMonths === m
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={config.includeNonRemuneratedCash}
              onChange={() =>
                onChangeConfig({
                  ...config,
                  includeNonRemuneratedCash: !config.includeNonRemuneratedCash,
                })
              }
              className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
            />
            <span>
              Incluir también cuentas no remuneradas (corrientes) en el cálculo
              del colchón
            </span>
          </label>
        </div>
      )}

      {/* Barra de progreso principal */}
      <div className="mt-5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <div className="flex items-baseline gap-2">
            <span className="tabular-nums-pro text-lg font-bold text-slate-900 dark:text-white">
              {formatEur(status.currentLiquidEur, privacyMode)}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              de {formatEur(status.targetEur, privacyMode)} objetivo
            </span>
          </div>

          <span className="tabular-nums-pro font-semibold text-slate-700 dark:text-slate-200">
            {status.coveredMonths.toLocaleString('es-ES', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}{' '}
            / {status.targetMonths} meses (
            {formatPercent(status.rawCoveragePercent, 1)})
          </span>
        </div>

        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            role="progressbar"
            aria-valuenow={Math.round(status.progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ width: `${status.progressPercent}%` }}
            className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${visual.barClass}`}
          />
        </div>

        {/* Métricas de detalle */}
        <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Liquidez computada
            </p>
            <p className="tabular-nums-pro mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
              {formatEur(status.currentLiquidEur, privacyMode)}
            </p>
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              {config.includeNonRemuneratedCash
                ? 'Cuentas remuneradas + corrientes'
                : 'Solo cuentas remuneradas'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Meses cubiertos
            </p>
            <p className="tabular-nums-pro mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
              {status.coveredMonths.toLocaleString('es-ES', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{' '}
              meses
            </p>
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              Meta: {status.targetMonths} meses
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
              {status.missingEur > 0 ? 'Falta para completar' : 'Excedente libre'}
            </p>
            <p
              className={`tabular-nums-pro mt-0.5 text-sm font-bold ${
                status.missingEur > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {status.missingEur > 0
                ? formatEur(status.missingEur, privacyMode)
                : `+${formatEur(status.surplusEur, privacyMode)}`}
            </p>
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              {status.missingEur > 0
                ? 'Prioridad antes de asumir más riesgo'
                : 'Disponible para invertir o metas a corto plazo'}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}