import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  FolderOpen,
  HardDrive,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import type { PortfolioState } from '../../../domain/models/portfolio';
import type { SimulationPlan } from '../../../domain/models/simulation';
import type { SavedLocalPortfolio } from '../../../infrastructure/storage/savedPortfoliosRepository';
import { formatEur } from '../../utils/formatters';

export type LocalPortfoliosModalTab = 'save' | 'list';

interface LocalPortfoliosModalProps {
  readonly isOpen: boolean;
  readonly initialTab: LocalPortfoliosModalTab;
  readonly onClose: () => void;
  readonly onNotify: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

function computeProfileTotalEur(profile: SavedLocalPortfolio): number {
  return profile.state.holdings.reduce(
    (sum, h) => sum + (Number.isFinite(h.amountEur) ? Math.max(0, h.amountEur) : 0),
    0,
  );
}

function formatDateTimeEs(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function serializeComparableData(
  state: PortfolioState,
  simulationPlan?: SimulationPlan,
): string {
  return JSON.stringify({
    holdings: state.holdings,
    checkpoints: state.checkpoints ?? [],
    simulationPlan: simulationPlan ?? state.simulationPlan ?? null,
    rebalanceConfig: state.rebalanceConfig,
    emergencyFundConfig: state.emergencyFundConfig,
    platformLimitsConfig: state.platformLimitsConfig,
  });
}

export function LocalPortfoliosModal({
  isOpen,
  initialTab,
  onClose,
  onNotify,
}: LocalPortfoliosModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Carteras guardadas en el navegador"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <LocalPortfoliosModalContent
          key={initialTab}
          initialTab={initialTab}
          onClose={onClose}
          onNotify={onNotify}
        />
      </div>
    </div>,
    document.body,
  );
}

interface LocalPortfoliosModalContentProps {
  readonly initialTab: LocalPortfoliosModalTab;
  readonly onClose: () => void;
  readonly onNotify: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

function LocalPortfoliosModalContent({
  initialTab,
  onClose,
  onNotify,
}: LocalPortfoliosModalContentProps) {
  const {
    state,
    summary,
    checkpoints,
    simulationPlan,
    savedPortfolios,
    activeSavedPortfolioId,
    activeSavedPortfolio,
    saveCurrentPortfolioLocally,
    loadSavedPortfolio,
    updateSavedPortfolioMeta,
    overwriteSavedPortfolioWithCurrent,
    duplicateSavedPortfolio,
    deleteSavedPortfolio,
  } = usePortfolio();

  const privacyMode = state.uiPreferences.privacyMode;

  const [activeTab, setActiveTab] =
    useState<LocalPortfoliosModalTab>(initialTab);
  const [newName, setNewName] = useState<string>(() =>
    activeSavedPortfolio
      ? `${activeSavedPortfolio.name} (nuevo)`
      : `Mi cartera ${savedPortfolios.length + 1}`,
  );
  const [newAutoSave, setNewAutoSave] = useState<boolean>(true);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Estado de edición inline dentro de "Guardados"
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editAutoSave, setEditAutoSave] = useState<boolean>(false);

  const activeHasUnsavedChanges = useMemo(() => {
    if (!activeSavedPortfolio || activeSavedPortfolio.autoSave) return false;
    return (
      serializeComparableData(state, simulationPlan) !==
      serializeComparableData(
        activeSavedPortfolio.state,
        activeSavedPortfolio.state.simulationPlan,
      )
    );
  }, [activeSavedPortfolio, simulationPlan, state]);

  const handleCreateLocalSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaveError(null);

    const trimmed = newName.trim();
    if (!trimmed) {
      setSaveError('Escribe un nombre para identificar esta cartera.');
      return;
    }

    const created = saveCurrentPortfolioLocally({
      name: trimmed,
      autoSave: newAutoSave,
    });
    onNotify(
      `Cartera "${created.name}" guardada en local${created.autoSave ? ' (autoguardado activo)' : ''}.`,
      'success',
    );
    setActiveTab('list');
  };

  const handleOverwriteProfile = (profileId: string) => {
    const updated = overwriteSavedPortfolioWithCurrent(profileId);
    if (updated) {
      onNotify(
        `Modificaciones actuales guardadas en "${updated.name}".`,
        'success',
      );
      setActiveTab('list');
    }
  };

  const handleLoad = (profile: SavedLocalPortfolio) => {
    const loaded = loadSavedPortfolio(profile.id);
    if (!loaded) return;
    onNotify(`Cartera "${loaded.name}" cargada como actual.`, 'success');
    onClose();
  };

  const startEdit = (profile: SavedLocalPortfolio) => {
    setEditingId(profile.id);
    setEditName(profile.name);
    setEditAutoSave(profile.autoSave);
  };

  const commitEdit = (profileId: string) => {
    const trimmed = editName.trim();
    if (!trimmed) return;
    const updated = updateSavedPortfolioMeta(profileId, {
      name: trimmed,
      autoSave: editAutoSave,
    });
    setEditingId(null);
    if (updated) {
      onNotify(
        `Guardado "${updated.name}" actualizado (${updated.autoSave ? 'autoguardado ON' : 'autoguardado OFF'}).`,
        'success',
      );
    }
  };

  const handleDuplicate = (profile: SavedLocalPortfolio) => {
    const copy = duplicateSavedPortfolio(profile.id);
    if (!copy) return;
    onNotify(
      `Duplicado "${copy.name}" creado (sin autoguardado para experimentar).`,
      'info',
    );
  };

  const handleDelete = (profile: SavedLocalPortfolio) => {
    const confirmed = window.confirm(
      `¿Eliminar "${profile.name}" de tus carteras guardadas en local?`,
    );
    if (!confirmed) return;
    deleteSavedPortfolio(profile.id);
    if (editingId === profile.id) setEditingId(null);
    onNotify(`"${profile.name}" eliminado de Guardados.`, 'info');
  };

  return (
    <>
      {/* Cabecera */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
            <HardDrive className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-white">
              Carteras en Local (Navegador)
            </h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Guarda varias carteras, duplícalas para experimentar y cambia en 1
              clic
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ventana"
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Pestañas Guardar en local / Guardados */}
      <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2 sm:px-5 dark:border-slate-800 dark:bg-slate-950/60">
        <div
          role="tablist"
          aria-label="Modo de almacenamiento local"
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'save'}
            onClick={() => setActiveTab('save')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'save'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>Guardar en local</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'list'}
            onClick={() => setActiveTab('list')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              activeTab === 'list'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Guardados ({savedPortfolios.length})</span>
          </button>
        </div>
      </div>

      {/* Cuerpo deslizable */}
      <div className="overflow-y-auto p-4 sm:p-5">
        {activeTab === 'save' ? (
          <div className="space-y-4">
            {/* Resumen de la cartera actual que se va a guardar */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Instantánea actual a guardar
                </span>
                <span className="tabular-nums-pro text-sm font-bold text-slate-900 dark:text-white">
                  {formatEur(summary.kpis.totalWealthEur, privacyMode)}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {state.holdings.length}{' '}
                {state.holdings.length === 1 ? 'posición' : 'posiciones'} ·{' '}
                {checkpoints.length}{' '}
                {checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'} ·{' '}
                {simulationPlan.operations.length}{' '}
                {simulationPlan.operations.length === 1
                  ? 'operación futura'
                  : 'operaciones futuras'}{' '}
                (incluye sueldo, gastos, rebalanceo e impuestos)
              </p>
            </div>

            {/* Si ya hay un perfil activo sin autoguardado, botón directo para actualizarlo */}
            {activeSavedPortfolio && !activeSavedPortfolio.autoSave && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                    Perfil cargado: {activeSavedPortfolio.name}
                  </p>
                  <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/90">
                    Autoguardado desactivado. Inyecta tus modificaciones en este
                    guardado o crea una copia nueva abajo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleOverwriteProfile(activeSavedPortfolio.id)
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Actualizar</span>
                </button>
              </div>
            )}

            {/* Formulario Guardar nuevo en local: Nombre + Autoguardado al lado */}
            <form onSubmit={handleCreateLocalSave} className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="local-portfolio-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Nombre de la cartera guardada *
                </label>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    id="local-portfolio-name"
                    type="text"
                    autoFocus
                    maxLength={60}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Ej: Mi Cartera Real, Plan Agresivo, Cartera Ana..."
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />

                  <label
                    title="Si está activo, cada cambio que hagas mientras esta cartera esté abierta se guardará automáticamente"
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors select-none ${
                      newAutoSave
                        ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={newAutoSave}
                      onChange={(e) => setNewAutoSave(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-emerald-600"
                    />
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    <span>Autoguardado</span>
                  </label>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {newAutoSave
                    ? 'Tus próximos cambios se sincronizarán solos en este perfil. Si luego quieres hacer experimentos sin tocarlo, usa Duplicar.'
                    : 'Se guardará como foto fija: podrás experimentar libremente y pulsar Actualizar si quieres conservar los cambios.'}
                </p>
              </div>

              {saveError && (
                <p className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300">
                  {saveError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Guardar en local</span>
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="space-y-3">
            {savedPortfolios.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-8 text-center dark:border-slate-800 dark:bg-slate-950/40">
                <FolderOpen className="h-7 w-7 text-slate-400" />
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Todavía no tienes carteras guardadas en local
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Guarda tu cartera actual con un nombre para poder cambiar
                    entre varios perfiles o duplicarla y hacer pruebas.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('save')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Guardar cartera actual</span>
                </button>
              </div>
            ) : (
              <>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Selecciona cualquier cartera para aplicarla como actual. Si la
                  actual no tiene autoguardado, usa <strong>Actualizar</strong>{' '}
                  para guardar en ella tus cambios recientes.
                </p>

                <div className="space-y-2">
                  {savedPortfolios.map((profile) => {
                    const isActive = profile.id === activeSavedPortfolioId;
                    const isEditing = editingId === profile.id;
                    const showManualUpdate = isActive && !profile.autoSave;
                    const totalEur = computeProfileTotalEur(profile);
                    const holdingsCount = profile.state.holdings.length;
                    const cpsCount = profile.state.checkpoints?.length ?? 0;
                    const opsCount =
                      profile.state.simulationPlan?.operations.length ?? 0;

                    return (
                      <div
                        key={profile.id}
                        className={`rounded-xl border p-3 transition-all ${
                          isActive
                            ? 'border-indigo-500/60 bg-indigo-500/8 ring-1 ring-indigo-500/25'
                            : 'border-slate-200/90 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-slate-700'
                        }`}
                      >
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                type="text"
                                autoFocus
                                maxLength={60}
                                value={editName}
                                aria-label="Nuevo nombre de cartera guardada"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitEdit(profile.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingId(null);
                                  }
                                }}
                                onChange={(e) => setEditName(e.target.value)}
                                className="min-w-0 flex-1 rounded-lg border border-indigo-500 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-white"
                              />

                              <label
                                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold select-none ${
                                  editAutoSave
                                    ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                    : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={editAutoSave}
                                  onChange={(e) =>
                                    setEditAutoSave(e.target.checked)
                                  }
                                  className="h-3.5 w-3.5 rounded accent-emerald-600"
                                />
                                <RefreshCw className="h-3 w-3" />
                                <span>Autoguardado</span>
                              </label>
                            </div>

                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => commitEdit(profile.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Guardar</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
                                  {profile.name}
                                </span>

                                {isActive && (
                                  <span className="rounded-full bg-indigo-600 px-2 py-0 text-[9px] font-bold text-white">
                                    Actual
                                  </span>
                                )}

                                {profile.autoSave && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                                    <RefreshCw className="h-2.5 w-2.5" />
                                    Autoguardado
                                  </span>
                                )}

                                {showManualUpdate && activeHasUnsavedChanges && (
                                  <span className="rounded-full bg-amber-500/20 px-2 py-0 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                                    Sin guardar
                                  </span>
                                )}
                              </div>

                              <div className="tabular-nums-pro flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                                <strong className="font-semibold text-slate-900 dark:text-white">
                                  {formatEur(totalEur, privacyMode)}
                                </strong>
                                <span>· {holdingsCount} act.</span>
                                <span>· {cpsCount} cp.</span>
                                <span>· {opsCount} op.</span>
                              </div>

                              <p className="tabular-nums-pro text-[10px] text-slate-400 dark:text-slate-500">
                                Guardado: {formatDateTimeEs(profile.updatedAt)}
                              </p>
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {showManualUpdate && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOverwriteProfile(profile.id)
                                  }
                                  title="Guardar tus modificaciones actuales dentro de esta cartera"
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-xs transition-colors ${
                                    activeHasUnsavedChanges
                                      ? 'bg-emerald-600 hover:bg-emerald-500'
                                      : 'bg-emerald-600/85 hover:bg-emerald-500'
                                  }`}
                                >
                                  <Save className="h-3.5 w-3.5" />
                                  <span>Actualizar</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleLoad(profile)}
                                title={
                                  isActive
                                    ? 'Descartar cambios no guardados y volver a la última copia guardada'
                                    : 'Cargar esta cartera como actual'
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                                  isActive
                                    ? 'border border-indigo-500/40 bg-indigo-500/15 text-indigo-700 hover:bg-indigo-500/25 dark:text-indigo-200'
                                    : 'bg-indigo-600 text-white shadow-xs hover:bg-indigo-500'
                                }`}
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                <span>{isActive ? 'Recargar' : 'Cargar'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => startEdit(profile)}
                                title="Editar nombre y autoguardado"
                                aria-label={`Editar ${profile.name}`}
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-indigo-300"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDuplicate(profile)}
                                title="Duplicar para experimentar sin tocar el original"
                                aria-label={`Duplicar ${profile.name}`}
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-cyan-400 hover:text-cyan-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-cyan-300"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDelete(profile)}
                                title="Eliminar guardado local"
                                aria-label={`Eliminar ${profile.name}`}
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-rose-400 hover:bg-rose-500/10 hover:text-rose-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}