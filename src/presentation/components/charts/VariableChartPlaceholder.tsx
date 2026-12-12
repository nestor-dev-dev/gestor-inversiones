import { Layers, SlidersHorizontal } from 'lucide-react';

/**
 * Módulo reservado en el HUD para el Gráfico Variable futuro.
 * Diseñado como slot extensible (Open/Closed): cuando definas sus métricas
 * (evolución histórica, exposición geográfica, simulador o comparativas),
 * solo se sustituirá el contenido interno de este componente.
 */
export function VariableChartPlaceholder() {
  return (
    <section
      aria-label="Espacio reservado para gráfico variable"
      className="flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center dark:border-slate-700/80 dark:bg-slate-900/40"
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-500 dark:text-indigo-400">
        <SlidersHorizontal className="h-6 w-6" />
      </div>

      <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-300">
        <Layers className="h-3.5 w-3.5 text-indigo-400" />
        Módulo extensible · Disponible próximamente
      </span>

      <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
        Gráfico Variable (Slot Reservado)
      </h3>

      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Este espacio del HUD queda preparado y desacoplado para conectar tu próximo gráfico
        dinámico (por ejemplo: evolución histórica mensual, mapa de riesgo/TER o distribución por
        divisa y región) sin alterar el resto del panel.
      </p>
    </section>
  );
}