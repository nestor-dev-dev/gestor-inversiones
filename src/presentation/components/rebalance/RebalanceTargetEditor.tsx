import { useMemo, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  ASSET_CATEGORIES,
  CATEGORY_METADATA,
  type AssetCategoryId,
  type PortfolioHolding,
} from '../../../domain/models/asset';
import type {
  RebalanceConfig,
  RebalanceMode,
  TargetAllocation,
} from '../../../domain/models/portfolio';
import { formatEur, formatPercent } from '../../utils/formatters';

type TargetInputUnit = 'percent' | 'eur';

interface RebalanceTargetEditorProps {
  readonly holdings: readonly PortfolioHolding[];
  readonly config: RebalanceConfig;
  readonly projectedBaseEur: number;
  readonly privacyMode?: boolean;
  readonly onChangeConfig: (next: RebalanceConfig) => void;
}

interface SelectableCandidate {
  readonly id: string;
  readonly label: string;
  readonly subtitle?: string;
  readonly color: string;
  readonly currentEur: number;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseOptionalPercent(raw: string): number | undefined {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.min(100, roundTo2(parsed));
}

export function RebalanceTargetEditor({
  holdings,
  config,
  projectedBaseEur,
  privacyMode = false,
  onChangeConfig,
}: RebalanceTargetEditorProps) {
  const [selectedAddId, setSelectedAddId] = useState<string>('');
  const [inputUnit, setInputUnit] = useState<TargetInputUnit>('percent');
  // Borrador local para evitar saltos de redondeo al teclear en "€ Objetivo"
  const [eurDrafts, setEurDrafts] = useState<Readonly<Record<string, string>>>(
    {},
  );

  const eligibleHoldings = useMemo(
    () =>
      config.excludeCashFromTargets
        ? holdings.filter(
            (h) => CATEGORY_METADATA[h.category].group === 'investment',
          )
        : holdings,
    [config.excludeCashFromTargets, holdings],
  );

  const candidates = useMemo<readonly SelectableCandidate[]>(() => {
    if (config.mode === 'by_category') {
      const totals = new Map<AssetCategoryId, number>();
      for (const h of eligibleHoldings) {
        totals.set(h.category, (totals.get(h.category) ?? 0) + h.amountEur);
      }

      return ASSET_CATEGORIES.filter(
        (catId) =>
          !config.excludeCashFromTargets ||
          CATEGORY_METADATA[catId].group === 'investment',
      ).map((catId) => {
        const meta = CATEGORY_METADATA[catId];
        return {
          id: catId,
          label: meta.label,
          subtitle: meta.group === 'cash' ? 'Efectivo' : 'Inversión',
          color: meta.color,
          currentEur: totals.get(catId) ?? 0,
        };
      });
    }

    return eligibleHoldings.map((h) => ({
      id: h.id,
      label: h.name,
      subtitle: `${CATEGORY_METADATA[h.category].shortLabel} · ${h.platform}`,
      color: CATEGORY_METADATA[h.category].color,
      currentEur: h.amountEur,
    }));
  }, [config.excludeCashFromTargets, config.mode, eligibleHoldings]);

  const candidateMap = useMemo(() => {
    const map = new Map<string, SelectableCandidate>();
    for (const c of candidates) {
      map.set(c.id, c);
    }
    return map;
  }, [candidates]);

  const configuredIds = useMemo(
    () => new Set(config.targets.map((t) => t.targetId)),
    [config.targets],
  );

  const availableToAdd = useMemo(
    () => candidates.filter((c) => !configuredIds.has(c.id)),
    [candidates, configuredIds],
  );

  const totalTargetPercent = useMemo(
    () =>
      roundTo2(
        config.targets.reduce((sum, t) => sum + (t.targetPercent || 0), 0),
      ),
    [config.targets],
  );

  const totalTargetEur = useMemo(
    () => roundTo2((totalTargetPercent / 100) * projectedBaseEur),
    [projectedBaseEur, totalTargetPercent],
  );

  const isSumValid =
    config.targets.length > 0 && Math.abs(totalTargetPercent - 100) < 0.01;

  const clearEurDraft = (targetId: string) => {
    setEurDrafts((prev) => {
      if (!(targetId in prev)) return prev;
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
  };

  const handleModeChange = (nextMode: RebalanceMode) => {
    if (nextMode === config.mode) return;
    setEurDrafts({});
    onChangeConfig({
      ...config,
      mode: nextMode,
      targets: [],
    });
    setSelectedAddId('');
  };

  const handleUnitChange = (nextUnit: TargetInputUnit) => {
    setEurDrafts({});
    setInputUnit(nextUnit);
  };

  const handleToggleExcludeCash = () => {
    setEurDrafts({});
    const nextExclude = !config.excludeCashFromTargets;
    const cleanedTargets = nextExclude
      ? config.targets.filter((t) => {
          if (config.mode === 'by_category') {
            const meta = CATEGORY_METADATA[t.targetId as AssetCategoryId];
            return meta?.group !== 'cash';
          }
          const h = holdings.find((item) => item.id === t.targetId);
          return !h || CATEGORY_METADATA[h.category].group !== 'cash';
        })
      : config.targets;

    onChangeConfig({
      ...config,
      excludeCashFromTargets: nextExclude,
      targets: cleanedTargets,
    });
  };

  const handleAddTarget = () => {
    const idToAdd = selectedAddId || availableToAdd[0]?.id;
    if (!idToAdd) return;

    const remaining = Math.max(0, roundTo2(100 - totalTargetPercent));
    const nextTarget: TargetAllocation = {
      targetId: idToAdd,
      targetPercent: remaining,
    };

    onChangeConfig({
      ...config,
      targets: [...config.targets, nextTarget],
    });
    setSelectedAddId('');
  };

  const handleRemoveTarget = (targetId: string) => {
    clearEurDraft(targetId);
    onChangeConfig({
      ...config,
      targets: config.targets.filter((t) => t.targetId !== targetId),
    });
  };

  const handleUpdateTarget = (
    targetId: string,
    patch: Partial<Omit<TargetAllocation, 'targetId'>>,
  ) => {
    onChangeConfig({
      ...config,
      targets: config.targets.map((t) =>
        t.targetId === targetId ? { ...t, ...patch } : t,
      ),
    });
  };

  const applyEurValueToTarget = (targetId: string, rawEur: string) => {
    const cleaned = rawEur.replace(',', '.').trim();
    if (!cleaned) {
      handleUpdateTarget(targetId, { targetPercent: 0 });
      return;
    }

    const parsedEur = Number(cleaned);
    if (!Number.isFinite(parsedEur) || parsedEur < 0 || projectedBaseEur <= 0) {
      return;
    }

    const nextPercent = Math.min(
      100,
      roundTo2((parsedEur / projectedBaseEur) * 100),
    );
    handleUpdateTarget(targetId, { targetPercent: nextPercent });
  };

  const handleEurDraftChange = (targetId: string, rawEur: string) => {
    setEurDrafts((prev) => ({ ...prev, [targetId]: rawEur }));
    applyEurValueToTarget(targetId, rawEur);
  };

  const handleEurKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    targetId: string,
  ) => {
    if (event.key === 'Enter' || event.key === 'Escape') {
      clearEurDraft(targetId);
      event.currentTarget.blur();
    }
  };

  const handleAutoFillFromCurrent = () => {
    setEurDrafts({});
    const nonZero = candidates.filter((c) => c.currentEur > 0);
    const source = nonZero.length > 0 ? nonZero : candidates;
    if (source.length === 0) return;

    const total = source.reduce((sum, c) => sum + c.currentEur, 0);
    const nextTargets: TargetAllocation[] = source.map((c) => ({
      targetId: c.id,
      targetPercent:
        total > 0
          ? roundTo2((c.currentEur / total) * 100)
          : roundTo2(100 / source.length),
    }));

    const sum = roundTo2(
      nextTargets.reduce((acc, t) => acc + t.targetPercent, 0),
    );
    const diff = roundTo2(100 - sum);
    if (diff !== 0 && nextTargets.length > 0) {
      nextTargets[0] = {
        ...nextTargets[0],
        targetPercent: roundTo2(
          Math.max(0, nextTargets[0].targetPercent + diff),
        ),
      };
    }

    onChangeConfig({
      ...config,
      targets: nextTargets,
    });
  };

  const handleNormalizeTo100 = () => {
    setEurDrafts({});
    if (config.targets.length === 0) return;

    const currentSum = config.targets.reduce(
      (sum, t) => sum + (t.targetPercent || 0),
      0,
    );

    const normalized: TargetAllocation[] = config.targets.map((t) => ({
      ...t,
      targetPercent:
        currentSum > 0
          ? roundTo2((t.targetPercent / currentSum) * 100)
          : roundTo2(100 / config.targets.length),
    }));

    const sum = roundTo2(
      normalized.reduce((acc, t) => acc + t.targetPercent, 0),
    );
    const diff = roundTo2(100 - sum);
    if (diff !== 0 && normalized.length > 0) {
      normalized[0] = {
        ...normalized[0],
        targetPercent: roundTo2(
          Math.max(0, normalized[0].targetPercent + diff),
        ),
      };
    }

    onChangeConfig({
      ...config,
      targets: normalized,
    });
  };

  return (
    <div className="space-y-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/70">
      {/* Cabecera compacta + selectores */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Pesos Objetivo y Horquillas
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Define tu reparto en <strong>%</strong> o en{' '}
              <strong>€ objetivo</strong> sobre la base proyectada
            </p>
          </div>

          <div
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              isSumValid
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isSumValid ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="tabular-nums-pro">
              {formatPercent(totalTargetPercent, 1)}
              {inputUnit === 'eur' && projectedBaseEur > 0
                ? ` · ${formatEur(totalTargetEur, privacyMode)}`
                : ''}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Selector % Objetivo vs € Objetivo */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/60">
            <button
              type="button"
              onClick={() => handleUnitChange('percent')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                inputUnit === 'percent'
                  ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              % Objetivo
            </button>
            <button
              type="button"
              onClick={() => handleUnitChange('eur')}
              disabled={projectedBaseEur <= 0}
              title={
                projectedBaseEur <= 0
                  ? 'Añade capital o una aportación para editar en euros'
                  : 'Editar objetivos directamente en euros'
              }
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all disabled:opacity-40 ${
                inputUnit === 'eur'
                  ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              € Objetivo
            </button>
          </div>

          {/* Selector Por Activo vs Por Categoría */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/60">
            <button
              type="button"
              onClick={() => handleModeChange('by_holding')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                config.mode === 'by_holding'
                  ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Por Activo
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('by_category')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                config.mode === 'by_category'
                  ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Por Categoría
            </button>
          </div>
        </div>
      </div>

      {/* Opciones rápidas */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={config.excludeCashFromTargets}
            onChange={handleToggleExcludeCash}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-indigo-600"
          />
          <span>Excluir efectivo (solo invertido)</span>
        </label>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleAutoFillFromCurrent}
            disabled={candidates.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-indigo-500 hover:text-indigo-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-indigo-300"
          >
            <Sparkles className="h-3 w-3 text-indigo-400" />
            <span>Copiar pesos</span>
          </button>

          {config.targets.length > 0 && !isSumValid && (
            <button
              type="button"
              onClick={handleNormalizeTo100}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-600 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
            >
              <Wand2 className="h-3 w-3" />
              <span>Ajustar a 100%</span>
            </button>
          )}
        </div>
      </div>

      {/* Lista de objetivos configurados (scroll interno solo en escritorio xl) */}
      {config.targets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-400">
          Aún no has definido objetivos. Añade elementos abajo o pulsa{' '}
          <strong className="text-slate-700 dark:text-slate-200">
            Copiar pesos
          </strong>{' '}
          para empezar rápido.
        </div>
      ) : (
        <div className="space-y-2 xl:max-h-[560px] xl:overflow-y-auto xl:pr-0.5">
          {config.targets.map((target) => {
            const meta = candidateMap.get(target.targetId);
            const targetEurValue = roundTo2(
              (target.targetPercent / 100) * projectedBaseEur,
            );
            const eurInputValue =
              eurDrafts[target.targetId] !== undefined
                ? eurDrafts[target.targetId]
                : String(targetEurValue);

            return (
              <div
                key={target.targetId}
                style={{ borderLeftColor: meta?.color ?? '#6366f1' }}
                className="space-y-2 rounded-xl border border-l-4 border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/45"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {meta?.label ?? 'Elemento no disponible'}
                    </p>
                    {meta?.subtitle && (
                      <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {meta.subtitle}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveTarget(target.targetId)}
                    title="Eliminar objetivo"
                    className="shrink-0 rounded-lg p-1 text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {inputUnit === 'eur' ? 'Objetivo (€)' : 'Objetivo (%)'}
                    </label>
                    {inputUnit === 'eur' ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={eurInputValue}
                        onFocus={() =>
                          setEurDrafts((prev) => ({
                            ...prev,
                            [target.targetId]: String(targetEurValue),
                          }))
                        }
                        onChange={(e) =>
                          handleEurDraftChange(target.targetId, e.target.value)
                        }
                        onBlur={() => clearEurDraft(target.targetId)}
                        onKeyDown={(e) => handleEurKeyDown(e, target.targetId)}
                        aria-label={`Objetivo en euros para ${meta?.label ?? target.targetId}`}
                        className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    ) : (
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        value={target.targetPercent}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          handleUpdateTarget(target.targetId, {
                            targetPercent:
                              Number.isFinite(val) && val >= 0
                                ? Math.min(100, val)
                                : 0,
                          });
                        }}
                        aria-label={`Peso objetivo para ${meta?.label ?? target.targetId}`}
                        className="tabular-nums-pro w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    )}
                    <p className="tabular-nums-pro mt-0.5 text-right text-[10px] text-slate-400">
                      {inputUnit === 'eur'
                        ? formatPercent(target.targetPercent, 1)
                        : formatEur(targetEurValue, privacyMode)}
                    </p>
                  </div>

                  <div>
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Mín. %
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="—"
                      value={
                        target.minBandPercent !== undefined
                          ? String(target.minBandPercent)
                          : ''
                      }
                      onChange={(e) =>
                        handleUpdateTarget(target.targetId, {
                          minBandPercent: parseOptionalPercent(e.target.value),
                        })
                      }
                      aria-label={`Banda mínima para ${meta?.label ?? target.targetId}`}
                      className="tabular-nums-pro w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    />
                  </div>

                  <div>
                    <label className="mb-0.5 block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Máx. %
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="—"
                      value={
                        target.maxBandPercent !== undefined
                          ? String(target.maxBandPercent)
                          : ''
                      }
                      onChange={(e) =>
                        handleUpdateTarget(target.targetId, {
                          maxBandPercent: parseOptionalPercent(e.target.value),
                        })
                      }
                      aria-label={`Banda máxima para ${meta?.label ?? target.targetId}`}
                      className="tabular-nums-pro w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Barra para añadir nuevo objetivo */}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
        <select
          value={selectedAddId || availableToAdd[0]?.id || ''}
          onChange={(e) => setSelectedAddId(e.target.value)}
          disabled={availableToAdd.length === 0}
          aria-label="Seleccionar elemento para añadir al rebalanceo"
          className="min-w-[160px] flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          {availableToAdd.length === 0 ? (
            <option value="">Todos los elementos ya están añadidos</option>
          ) : (
            availableToAdd.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} {c.subtitle ? `(${c.subtitle})` : ''}
              </option>
            ))
          )}
        </select>

        <button
          type="button"
          onClick={handleAddTarget}
          disabled={availableToAdd.length === 0}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Añadir</span>
        </button>
      </div>
    </div>
  );
}