import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  Calendar,
  Check,
  GitMerge,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import { CATEGORY_METADATA } from '../../../domain/models/asset';
import type {
  CheckpointHoldingSnapshot,
  PortfolioCheckpoint,
} from '../../../domain/models/checkpoint';
import {
  areCheckpointsConsecutive,
  createHoldingSnapshots,
  findNearbyMergeCandidates,
  getLocalTodayDateKey,
  sortCheckpointsChronologically,
} from '../../../domain/services/checkpointService';
import { formatEur } from '../../utils/formatters';

interface CheckpointsManagerPanelProps {
  readonly privacyMode: boolean;
  readonly onNotify?: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

interface EditableSnapshotRow {
  readonly holdingId: string;
  readonly category: CheckpointHoldingSnapshot['category'];
  readonly name: string;
  readonly platform?: string;
  readonly amountText: string;
}

interface EditorState {
  readonly mode: 'create' | 'edit';
  readonly checkpointId?: string;
  readonly date: string;
  readonly note: string;
  readonly isTodayLive: boolean;
  readonly rows: readonly EditableSnapshotRow[];
}

function formatDateEs(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function defaultPastDateKey(todayKey: string): string {
  const [y, m, d] = todayKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return getLocalTodayDateKey(dt);
}

function parseAmountText(raw: string): number {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0
    ? Math.round((parsed + Number.EPSILON) * 100) / 100
    : 0;
}

const SOURCE_BADGES: Record<
  PortfolioCheckpoint['source'],
  { readonly label: string; readonly className: string }
> = {
  auto: {
    label: 'Auto',
    className:
      'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
  manual: {
    label: 'Manual',
    className:
      'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  },
  merged: {
    label: 'Fusión',
    className:
      'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  },
};

export function CheckpointsManagerPanel({
  privacyMode,
  onNotify,
}: CheckpointsManagerPanelProps) {
  const {
    state,
    checkpoints,
    addManualCheckpoint,
    updateCheckpoint,
    deleteCheckpoint,
    mergeCheckpoints,
  } = usePortfolio();

  const todayKey = getLocalTodayDateKey();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);

  const sortedAsc = useMemo(
    () => sortCheckpointsChronologically(checkpoints),
    [checkpoints],
  );

  // Mapa de diferencia respecto al checkpoint inmediatamente anterior
  const deltaById = useMemo(() => {
    const map = new Map<string, { readonly eur: number; readonly pct: number | null }>();
    for (let i = 1; i < sortedAsc.length; i += 1) {
      const prev = sortedAsc[i - 1];
      const curr = sortedAsc[i];
      const eur = Math.round((curr.totalEur - prev.totalEur) * 100) / 100;
      const pct =
        prev.totalEur > 0 ? ((curr.totalEur - prev.totalEur) / prev.totalEur) * 100 : null;
      map.set(curr.id, { eur, pct });
    }
    return map;
  }, [sortedAsc]);

  // Más recientes arriba para tener "Hoy" y cambios recientes siempre a mano
  const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);

  // Detecta rachas consecutivas cercanas (<= 7 días) para proponer fusión en 1 clic
  const nearbyGroups = useMemo(
    () => findNearbyMergeCandidates(sortedAsc, 7),
    [sortedAsc],
  );

  const validSelectedIds = useMemo(() => {
    const existingSet = new Set(sortedAsc.map((cp) => cp.id));
    return selectedIds.filter((id) => existingSet.has(id));
  }, [selectedIds, sortedAsc]);

  const canMergeSelected = useMemo(
    () => areCheckpointsConsecutive(sortedAsc, validSelectedIds),
    [sortedAsc, validSelectedIds],
  );

  const openCreateForm = () => {
    const baseSnaps = createHoldingSnapshots(state.holdings);
    setFormError(null);
    setEditor({
      mode: 'create',
      date: defaultPastDateKey(todayKey),
      note: '',
      isTodayLive: false,
      rows: baseSnaps.map((s) => ({
        holdingId: s.holdingId,
        category: s.category,
        name: s.name,
        platform: s.platform,
        amountText: String(s.amountEur),
      })),
    });
  };

  const openEditForm = (cp: PortfolioCheckpoint) => {
    const isTodayLive = cp.date === todayKey;
    const rowsById = new Map<string, EditableSnapshotRow>();

    for (const snap of cp.holdings) {
      rowsById.set(snap.holdingId, {
        holdingId: snap.holdingId,
        category: snap.category,
        name: snap.name,
        platform: snap.platform,
        amountText: String(snap.amountEur),
      });
    }

    // Incluye posiciones actuales que aún no existían en ese checkpoint (a 0 €) para facilitar su edición
    if (!isTodayLive) {
      for (const h of state.holdings) {
        if (!rowsById.has(h.id)) {
          rowsById.set(h.id, {
            holdingId: h.id,
            category: h.category,
            name: h.name,
            platform: h.platform,
            amountText: '0',
          });
        }
      }
    }

    setFormError(null);
    setEditor({
      mode: 'edit',
      checkpointId: cp.id,
      date: cp.date,
      note: cp.note ?? '',
      isTodayLive,
      rows: [...rowsById.values()],
    });
  };

  const handleRowAmountChange = (holdingId: string, amountText: string) => {
    setEditor((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        rows: prev.rows.map((r) =>
          r.holdingId === holdingId ? { ...r, amountText } : r,
        ),
      };
    });
  };

  const editorTotalEur = useMemo(() => {
    if (!editor) return 0;
    return (
      Math.round(
        editor.rows.reduce((sum, r) => sum + parseAmountText(r.amountText), 0) *
          100,
      ) / 100
    );
  }, [editor]);

  const handleSaveEditor = () => {
    if (!editor) return;
    setFormError(null);

    const holdingsPayload: CheckpointHoldingSnapshot[] = editor.rows
      .map((r) => ({
        holdingId: r.holdingId,
        category: r.category,
        name: r.name,
        ...(r.platform ? { platform: r.platform } : {}),
        amountEur: parseAmountText(r.amountText),
      }))
      .filter((h) => h.amountEur > 0 || editor.isTodayLive);

    if (editor.mode === 'create') {
      const result = addManualCheckpoint({
        date: editor.date,
        note: editor.note,
        holdings: holdingsPayload,
      });
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setEditor(null);
      onNotify?.(
        `Checkpoint del ${formatDateEs(editor.date)} añadido.`,
        'success',
      );
      return;
    }

    if (!editor.checkpointId) return;

    const result = updateCheckpoint(editor.checkpointId, {
      ...(editor.isTodayLive ? {} : { date: editor.date, holdings: holdingsPayload }),
      note: editor.note,
    });

    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setEditor(null);
    onNotify?.('Checkpoint actualizado correctamente.', 'success');
  };

  const handleDelete = (cp: PortfolioCheckpoint) => {
    const confirmed = window.confirm(
      `¿Eliminar el checkpoint del ${formatDateEs(cp.date)} (${formatEur(cp.totalEur, privacyMode)})?`,
    );
    if (!confirmed) return;

    deleteCheckpoint(cp.id);
    setSelectedIds((prev) => prev.filter((id) => id !== cp.id));
    if (editor?.checkpointId === cp.id) {
      setEditor(null);
    }
    onNotify?.(`Checkpoint del ${formatDateEs(cp.date)} eliminado.`, 'info');
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleMergeIds = (ids: readonly string[]) => {
    const result = mergeCheckpoints(ids);
    if (!result.ok) {
      onNotify?.(result.error, 'error');
      return;
    }
    setSelectedIds([]);
    onNotify?.(
      `${ids.length} checkpoints fusionados en ${formatDateEs(result.checkpoint.date)}.`,
      'success',
    );
  };

  return (
    <section
      id="variable-checkpoints-panel"
      aria-label="Gestor de checkpoints históricos"
      className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-4 dark:border-slate-800/90 dark:bg-slate-900/75"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
            <BookmarkCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Checkpoints
              </h3>
              <span className="tabular-nums-pro rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {sortedAsc.length}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              1 punto automático al día · El último es Hoy
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Añadir pasado</span>
        </button>
      </div>

      {/* Formulario inline de Alta / Edición (siempre visible arriba al abrirlo) */}
      {editor && (
        <div className="mt-3 space-y-3 rounded-xl border border-indigo-500/35 bg-indigo-500/5 p-3 dark:bg-slate-950/70">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              {editor.mode === 'create'
                ? 'Nuevo checkpoint histórico'
                : editor.isTodayLive
                  ? 'Editar nota del checkpoint de Hoy'
                  : `Editar checkpoint (${formatDateEs(editor.date)})`}
            </p>
            <button
              type="button"
              onClick={() => {
                setEditor(null);
                setFormError(null);
              }}
              aria-label="Cerrar editor de checkpoint"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cp-date-input"
                className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-slate-600 uppercase dark:text-slate-300"
              >
                <Calendar className="h-3 w-3" />
                Fecha (máx. hoy)
              </label>
              <input
                id="cp-date-input"
                type="date"
                max={todayKey}
                min="1990-01-01"
                disabled={editor.isTodayLive}
                value={editor.date}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, date: e.target.value } : null,
                  )
                }
                className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none disabled:opacity-55 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="cp-note-input"
                className="mb-1 block text-[10px] font-semibold text-slate-600 uppercase dark:text-slate-300"
              >
                Nota (opcional)
              </label>
              <input
                id="cp-note-input"
                type="text"
                maxLength={80}
                placeholder="Ej: Aporte mensual, rebalanceo..."
                value={editor.note}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, note: e.target.value } : null,
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          {editor.isTodayLive ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Los importes de <strong>Hoy</strong> se sincronizan
              automáticamente con tu cartera actual. Edita cualquier activo en{' '}
              <strong>Cartera</strong> o <strong>Rebalanceo</strong> y este
              punto se actualizará al instante.
            </p>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Importes en esa fecha (€)
                </span>
                <span className="tabular-nums-pro font-bold text-indigo-600 dark:text-indigo-300">
                  Total: {formatEur(editorTotalEur, privacyMode)}
                </span>
              </div>

              {editor.rows.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Añade primero algún activo a tu cartera para registrar sus
                  saldos históricos.
                </p>
              ) : (
                <div className="max-h-48 divide-y divide-slate-200/70 overflow-y-auto rounded-lg border border-slate-200 bg-white/90 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/90">
                  {editor.rows.map((row) => {
                    const catMeta = CATEGORY_METADATA[row.category];
                    return (
                      <div
                        key={row.holdingId}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: catMeta.color }}
                          />
                          <span className="truncate text-[11px] font-medium text-slate-800 dark:text-slate-100">
                            {row.name}
                          </span>
                        </div>

                        <div className="relative shrink-0">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.amountText}
                            aria-label={`Importe en euros para ${row.name}`}
                            onChange={(e) =>
                              handleRowAmountChange(
                                row.holdingId,
                                e.target.value,
                              )
                            }
                            className="tabular-nums-pro w-24 rounded-md border border-slate-300 bg-white py-1 pr-5 pl-2 text-right text-[11px] font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                          <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-slate-400">
                            €
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {formError && (
            <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditor(null);
                setFormError(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSaveEditor}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Guardar</span>
            </button>
          </div>
        </div>
      )}

      {/* Sugerencia automática de fusión cuando hay varios checkpoints muy seguidos (<= 7 días) */}
      {nearbyGroups.length > 0 && validSelectedIds.length < 2 && (
        <div className="mt-3 space-y-1.5">
          {nearbyGroups.map((group) => (
            <div
              key={group.checkpointIds.join('-')}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-[11px] text-violet-800 dark:text-violet-200"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <GitMerge className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                <span className="truncate">
                  <strong>{group.checkpointIds.length} seguidos</strong> en{' '}
                  {group.spanDays}{' '}
                  {group.spanDays === 1 ? 'día' : 'días'} (
                  {formatDateEs(group.startDate)} – {formatDateEs(group.endDate)}
                  )
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleMergeIds(group.checkpointIds)}
                className="shrink-0 rounded-lg bg-violet-600 px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-violet-500"
              >
                Fusionar en 1
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Barra de fusión manual cuando el usuario marca 2+ casillas */}
      {validSelectedIds.length >= 2 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-3 py-2 text-[11px]">
          <span className="font-medium text-indigo-800 dark:text-indigo-200">
            {canMergeSelected
              ? `${validSelectedIds.length} checkpoints consecutivos listos para fusionar`
              : 'Solo puedes fusionar checkpoints que vayan seguidos en el tiempo'}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              Limpiar
            </button>
            <button
              type="button"
              disabled={!canMergeSelected}
              onClick={() => handleMergeIds(validSelectedIds)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              <GitMerge className="h-3 w-3" />
              <span>Fusionar ({validSelectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Listado de checkpoints */}
      {sortedDesc.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
          Todavía no hay checkpoints guardados. Se creará uno automáticamente
          cada día que modifiques tu cartera, o puedes añadir fechas pasadas
          arriba.
        </div>
      ) : (
        <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/80 dark:divide-slate-800/70 dark:border-slate-800">
          {sortedDesc.map((cp) => {
            const isToday = cp.date === todayKey;
            const checked = validSelectedIds.includes(cp.id);
            const badge = SOURCE_BADGES[cp.source];
            const delta = deltaById.get(cp.id);

            return (
              <div
                key={cp.id}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 text-xs transition-colors ${
                  checked
                    ? 'bg-indigo-500/10'
                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleSelect(cp.id)}
                    aria-label={`Seleccionar checkpoint del ${cp.date} para fusionar`}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-indigo-600"
                  />

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums-pro font-semibold text-slate-900 dark:text-white">
                        {formatDateEs(cp.date)}
                      </span>
                      {isToday ? (
                        <span className="rounded-full bg-indigo-500/15 px-1.5 py-0 text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                          Hoy · Actual
                        </span>
                      ) : (
                        <span
                          className={`rounded-full px-1.5 py-0 text-[9px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="tabular-nums-pro font-bold text-slate-800 dark:text-slate-100">
                        {formatEur(cp.totalEur, privacyMode)}
                      </span>
                      {delta && (
                        <span
                          className={`tabular-nums-pro text-[10px] font-semibold ${
                            delta.eur > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : delta.eur < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {delta.eur > 0 ? '+' : ''}
                          {formatEur(delta.eur, privacyMode)}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        · {cp.holdings.length}{' '}
                        {cp.holdings.length === 1 ? 'activo' : 'activos'}
                      </span>
                    </div>

                    {cp.note && (
                      <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {cp.note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditForm(cp)}
                    title="Editar checkpoint"
                    aria-label={`Editar checkpoint del ${cp.date}`}
                    className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(cp)}
                    title="Eliminar checkpoint"
                    aria-label={`Eliminar checkpoint del ${cp.date}`}
                    className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}