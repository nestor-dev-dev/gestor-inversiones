import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { CATEGORY_METADATA } from '../../../domain/models/asset';
import type {
  HistoricalDataSource,
  SeriesFreshnessSummary,
} from '../../../domain/models/historical';

interface DataFreshnessPopoverProps {
  readonly summary: SeriesFreshnessSummary;
  readonly isSyncing: boolean;
  readonly onForceRefresh: () => void;
  /** Oculta el texto "actualizados" cuando la barra superior del gráfico tiene poco ancho */
  readonly compact?: boolean;
}

const SOURCE_LABELS: Record<HistoricalDataSource, string> = {
  yahoo: 'Yahoo',
  ecb: 'BCE',
  stooq: 'Stooq',
  cryptocompare: 'CryptoCompare',
  derived: 'Fija',
  baseline: 'Base',
  custom: 'Manual',
};

function formatDateShort(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '—';
  return new Date(time).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function normalizeQuery(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function DataFreshnessPopover({
  summary,
  isSyncing,
  onForceRefresh,
  compact = false,
}: DataFreshnessPopoverProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && containerRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('scroll', handleScroll, {
      capture: true,
      passive: true,
    });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('scroll', handleScroll, { capture: true });
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const filteredItems = useMemo(() => {
    const q = normalizeQuery(query);
    if (!q) return summary.items;
    return summary.items.filter((item) => {
      const catLabel = CATEGORY_METADATA[item.category].shortLabel;
      const haystack = normalizeQuery(
        `${item.label} ${item.id} ${catLabel} ${SOURCE_LABELS[item.source]}`,
      );
      return haystack.includes(q);
    });
  }, [query, summary.items]);

  const allFresh =
    summary.totalCount > 0 && summary.freshCount === summary.totalCount;
  const dotColor = isSyncing
    ? 'bg-indigo-400 animate-pulse'
    : allFresh
      ? 'bg-emerald-500'
      : summary.freshCount > 0
        ? 'bg-amber-400'
        : 'bg-slate-400';

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Estado de actualización de datos históricos"
        title="Ver estado y fechas de actualización de todos los activos"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/90 px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:border-indigo-400/60 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-indigo-500/60 dark:hover:bg-slate-700/80 dark:hover:text-white"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
        <span className="tabular-nums-pro">
          {summary.freshCount}/{summary.totalCount}
        </span>
        {!compact && (
          <span className="hidden text-[10px] font-medium text-slate-500 sm:inline dark:text-slate-400">
            actualizados
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[min(23rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          {/* Cabecera del panel */}
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 p-3.5 dark:border-slate-800">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Históricos en EUR ({summary.freshCount}/{summary.totalCount})
                </h4>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Ordenados por última actualización · Revisión automática cada 30
                días
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={isSyncing}
                onClick={onForceRefresh}
                title="Comprobar si hay datos más recientes en el servidor"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 transition-colors hover:border-indigo-400 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80 dark:hover:text-indigo-300"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`}
                />
                <span>Revisar</span>
              </button>

              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar panel de actualizaciones"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Buscador rápido */}
          <div className="border-b border-slate-100 p-2.5 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrar entre las 230+ series..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Limpiar filtro"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* Lista deslizable ordenada por fecha de última actualización */}
          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-slate-800/70">
            {filteredItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No hay series que coincidan con "{query}".
              </p>
            ) : (
              filteredItems.map((item) => {
                const catMeta = CATEGORY_METADATA[item.category];
                const itemDot =
                  item.status === 'fresh'
                    ? 'bg-emerald-500'
                    : item.status === 'stale'
                      ? 'bg-amber-400'
                      : 'bg-slate-400';

                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${itemDot}`}
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                          {item.label}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                          <span
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0 font-medium"
                            style={{
                              backgroundColor: `${catMeta.color}1f`,
                              color: catMeta.color,
                            }}
                          >
                            {catMeta.shortLabel}
                          </span>
                          <span className="tabular-nums-pro">
                            {item.firstYear && item.lastYear
                              ? `${item.firstYear}–${item.lastYear} (${item.yearsAvailable}a)`
                              : 'Sin años'}
                          </span>
                          <span>· {SOURCE_LABELS[item.source]}</span>
                        </div>
                      </div>
                    </div>

                    <span className="tabular-nums-pro shrink-0 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {formatDateShort(item.lastUpdatedAt)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}