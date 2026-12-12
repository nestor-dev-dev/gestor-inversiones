import { RotateCcw, Shield } from 'lucide-react';
import {
  DEFAULT_PLATFORM_LIMITS_CONFIG,
  type PlatformLimitsConfig,
} from '../../../domain/models/portfolio';

interface PlatformLimitsPanelProps {
  readonly config: PlatformLimitsConfig;
  readonly onChangeConfig: (next: PlatformLimitsConfig) => void;
}

export function PlatformLimitsPanel({
  config,
  onChangeConfig,
}: PlatformLimitsPanelProps) {
  const handleNumericChange = (
    key: keyof PlatformLimitsConfig,
    raw: string,
  ) => {
    const parsed = Number(raw.replace(',', '.').trim());
    onChangeConfig({
      ...config,
      [key]: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
    });
  };

  return (
    <div className="rounded-2xl border border-indigo-500/30 bg-white p-4 shadow-sm dark:bg-slate-900/80">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-indigo-500" />
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Umbrales de Alertas de Seguridad y Fiscalidad
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pon 0 en cualquier campo si prefieres desactivar esa alerta específica
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onChangeConfig({ ...DEFAULT_PLATFORM_LIMITS_CONFIG })}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3 w-3" />
          Restaurar estándar
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label
            htmlFor="limit-fgd"
            className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Límite cobertura FGD en efectivo (€)
          </label>
          <input
            id="limit-fgd"
            type="number"
            min={0}
            step={5000}
            value={config.fgdLimitEur}
            onChange={(e) => handleNumericChange('fgdLimitEur', e.target.value)}
            className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <p className="mt-1 text-[10px] text-slate-400">
            Aviso preventivo al 85% del umbral.
          </p>
        </div>

        <div>
          <label
            htmlFor="limit-broker"
            className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Aviso diversificación bróker (€)
          </label>
          <input
            id="limit-broker"
            type="number"
            min={0}
            step={10000}
            value={config.brokerDiversificationWarningEur}
            onChange={(e) =>
              handleNumericChange(
                'brokerDiversificationWarningEur',
                e.target.value,
              )
            }
            className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <p className="mt-1 text-[10px] text-slate-400">
            Para valorar un segundo bróker ante riesgo operativo.
          </p>
        </div>

        <div>
          <label
            htmlFor="limit-m721"
            className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Umbral Modelo 721 cripto extranjera (€)
          </label>
          <input
            id="limit-m721"
            type="number"
            min={0}
            step={5000}
            value={config.modelo721ThresholdEur}
            onChange={(e) =>
              handleNumericChange('modelo721ThresholdEur', e.target.value)
            }
            className="tabular-nums-pro w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <p className="mt-1 text-[10px] text-slate-400">
            Solo aplica a exchanges extranjeros (excluye autocustodia).
          </p>
        </div>
      </div>
    </div>
  );
}