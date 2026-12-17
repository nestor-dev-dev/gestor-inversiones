import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  Copy,
  Pencil,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  TAX_TREATMENT_LABELS,
  resolveConfiguredSpreadPct,
  type PortfolioHolding,
  type TaxTreatment,
} from '../../../domain/models/asset';
import type { HoldingMetric } from '../../../domain/models/metrics';
import { formatEur, formatPercent, formatTer } from '../../utils/formatters';

interface HoldingRowProps {
  readonly metric: HoldingMetric;
  readonly annualReturnPct: number | null;
  readonly annualReturnHint?: string;
  readonly privacyMode: boolean;
  readonly onUpdateAmount: (id: string, amountEur: number) => void;
  readonly onEdit: (holding: PortfolioHolding) => void;
  readonly onDelete: (holding: PortfolioHolding) => void;
  readonly onNotify: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
}

const TAX_BADGE_STYLES: Record<TaxTreatment, string> = {
  traspasable:
    'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  no_traspasable:
    'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  retencion_origen:
    'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  exento_o_na:
    'border-slate-300/60 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function formatSignedAnnualPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const sign = value > 0.005 ? '+' : '';
  return `${sign}${value.toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function getReturnToneText(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return 'text-slate-400 dark:text-slate-500';
  }
  if (value > 0.05) return 'text-emerald-600 dark:text-emerald-400';
  if (value < -0.05) return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-600 dark:text-slate-300';
}

function getReturnPillClass(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
  }
  if (value > 0.05) {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  }
  if (value < -0.05) {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300';
  }
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
}

function useHoldingInlineActions({
  holding,
  privacyMode,
  onUpdateAmount,
  onDelete,
  onNotify,
}: {
  holding: PortfolioHolding;
  privacyMode: boolean;
  onUpdateAmount: (id: string, amountEur: number) => void;
  onDelete: (holding: PortfolioHolding) => void;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}) {
  const [isEditingAmount, setIsEditingAmount] = useState(false);
  const [draftAmount, setDraftAmount] = useState(String(holding.amountEur));
  const [copiedIsin, setCopiedIsin] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isEditingAmount) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditingAmount]);

  const startInlineEdit = () => {
    setDraftAmount(String(holding.amountEur));
    setIsEditingAmount(true);
  };

  const cancelInlineEdit = () => {
    setIsEditingAmount(false);
    setDraftAmount(String(holding.amountEur));
  };

  const commitInlineEdit = () => {
    const normalized = draftAmount.replace(',', '.').trim();
    const parsed = Number(normalized);

    if (!Number.isFinite(parsed) || parsed < 0) {
      onNotify('Introduce un importe válido mayor o igual a 0 €.', 'error');
      return;
    }

    onUpdateAmount(holding.id, parsed);
    setIsEditingAmount(false);
    onNotify(`Importe actualizado en ${holding.name}.`, 'success');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitInlineEdit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelInlineEdit();
    }
  };

  const handleCopyIsin = async () => {
    if (!holding.isin) return;
    try {
      await navigator.clipboard.writeText(holding.isin);
      setCopiedIsin(true);
      onNotify(`ISIN ${holding.isin} copiado al portapapeles.`, 'info');
      window.setTimeout(() => setCopiedIsin(false), 1800);
    } catch {
      onNotify('No se pudo copiar el ISIN automáticamente.', 'error');
    }
  };

  const handleDeleteClick = () => {
    const confirmed = window.confirm(
      `¿Eliminar "${holding.name}" (${formatEur(holding.amountEur, privacyMode)}) de tu cartera?`,
    );
    if (confirmed) {
      onDelete(holding);
    }
  };

  return {
    isEditingAmount,
    draftAmount,
    setDraftAmount,
    copiedIsin,
    inputRef,
    startInlineEdit,
    cancelInlineEdit,
    commitInlineEdit,
    handleKeyDown,
    handleCopyIsin,
    handleDeleteClick,
  };
}

/**
 * Fila de tabla para escritorio (md+).
 */
export function HoldingRow({
  metric,
  annualReturnPct,
  annualReturnHint,
  privacyMode,
  onUpdateAmount,
  onEdit,
  onDelete,
  onNotify,
}: HoldingRowProps) {
  const { holding, percentOfCategory, percentOfTotal } = metric;
  const effectiveSpreadPct = resolveConfiguredSpreadPct(holding);
  const {
    isEditingAmount,
    draftAmount,
    setDraftAmount,
    copiedIsin,
    inputRef,
    startInlineEdit,
    cancelInlineEdit,
    commitInlineEdit,
    handleKeyDown,
    handleCopyIsin,
    handleDeleteClick,
  } = useHoldingInlineActions({
    holding,
    privacyMode,
    onUpdateAmount,
    onDelete,
    onNotify,
  });

  return (
    <tr className="group transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40">
      {/* Nombre, gestora, ISIN/ticker */}
      <td className="py-3 pr-3 pl-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {holding.name}
            </span>
            {holding.isCustom && (
              <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-600 dark:text-fuchsia-300">
                Personalizado
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {holding.provider && <span>{holding.provider}</span>}

            {holding.isin && (
              <button
                type="button"
                onClick={handleCopyIsin}
                title="Copiar ISIN"
                className="tabular-nums-pro inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition-colors hover:bg-indigo-500/15 hover:text-indigo-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                <span>{holding.isin}</span>
                {copiedIsin ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3 opacity-70" />
                )}
              </button>
            )}

            {holding.ticker && (
              <span className="tabular-nums-pro rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {holding.ticker}
              </span>
            )}
          </div>

          {holding.notes && (
            <p className="mt-0.5 line-clamp-1 text-[11px] italic text-slate-400 dark:text-slate-500">
              {holding.notes}
            </p>
          )}
        </div>
      </td>

      {/* Plataforma */}
      <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
        <span className="text-xs font-medium">{holding.platform}</span>
      </td>

      {/* Fiscalidad */}
      <td className="px-3 py-3">
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${TAX_BADGE_STYLES[holding.taxTreatment]}`}
        >
          {TAX_TREATMENT_LABELS[holding.taxTreatment]}
        </span>
      </td>

      {/* TER anual + Spread / comisión de operación */}
      <td
        title={`TER anual: ${formatTer(holding.ter)} · Spread / com. por operación: ${formatTer(effectiveSpreadPct)}`}
        className="tabular-nums-pro px-3 py-3 text-right text-xs text-slate-600 dark:text-slate-300"
      >
        <div>{formatTer(holding.ter)}</div>
        {effectiveSpreadPct > 0 && (
          <div className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
            Spr. {formatTer(effectiveSpreadPct)}
          </div>
        )}
      </td>

      {/* Rentabilidad anual media */}
      <td
        className="px-3 py-3 text-right"
        title={annualReturnHint ?? 'Rentabilidad anual media estimada (EUR)'}
      >
        <div
          className={`tabular-nums-pro inline-flex items-center justify-end gap-0.5 text-xs font-semibold ${getReturnToneText(annualReturnPct)}`}
        >
          {annualReturnPct !== null && annualReturnPct > 0.05 && (
            <TrendingUp className="h-3 w-3 shrink-0" />
          )}
          {annualReturnPct !== null && annualReturnPct < -0.05 && (
            <TrendingDown className="h-3 w-3 shrink-0" />
          )}
          <span>{formatSignedAnnualPct(annualReturnPct)}</span>
        </div>
        {annualReturnHint && (
          <p className="text-[10px] text-slate-400 dark:text-slate-500">
            {annualReturnHint}
          </p>
        )}
      </td>

      {/* Importe EUR con edición inline */}
      <td className="px-3 py-3 text-right">
        {isEditingAmount ? (
          <div className="inline-flex items-center justify-end gap-1">
            <input
              ref={inputRef}
              type="text"
              inputMode="decimal"
              value={draftAmount}
              onChange={(e) => setDraftAmount(e.target.value)}
              onKeyDown={handleKeyDown}
              aria-label={`Editar importe de ${holding.name}`}
              className="tabular-nums-pro w-24 rounded-lg border border-indigo-500 bg-white px-2 py-1 text-right text-xs font-semibold text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-white"
            />
            <button
              type="button"
              onClick={commitInlineEdit}
              title="Guardar (Enter)"
              className="rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-500"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={cancelInlineEdit}
              title="Cancelar (Esc)"
              className="rounded-md bg-slate-200 p-1 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startInlineEdit}
            title="Haz clic para actualizar el importe rápidamente"
            className="tabular-nums-pro rounded-lg px-2 py-1 text-right text-xs font-semibold text-slate-900 transition-colors hover:bg-indigo-500/10 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-300"
          >
            {formatEur(holding.amountEur, privacyMode)}
          </button>
        )}
      </td>

      {/* % dentro de categoría */}
      <td className="tabular-nums-pro px-3 py-3 text-right text-xs text-slate-600 dark:text-slate-300">
        {formatPercent(percentOfCategory)}
      </td>

      {/* % sobre patrimonio global */}
      <td className="tabular-nums-pro px-3 py-3 text-right text-xs font-medium text-indigo-600 dark:text-indigo-300">
        {formatPercent(percentOfTotal)}
      </td>

      {/* Acciones */}
      <td className="py-3 pr-4 pl-2 text-right">
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => onEdit(holding)}
            title="Editar detalles del activo"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDeleteClick}
            title="Eliminar posición"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}

/**
 * Tarjeta nativa para móvil (<md), evitando scroll horizontal.
 */
export function HoldingMobileCard({
  metric,
  annualReturnPct,
  annualReturnHint,
  privacyMode,
  onUpdateAmount,
  onEdit,
  onDelete,
  onNotify,
}: HoldingRowProps) {
  const { holding, percentOfCategory, percentOfTotal } = metric;
  const effectiveSpreadPct = resolveConfiguredSpreadPct(holding);
  const {
    isEditingAmount,
    draftAmount,
    setDraftAmount,
    copiedIsin,
    inputRef,
    startInlineEdit,
    cancelInlineEdit,
    commitInlineEdit,
    handleKeyDown,
    handleCopyIsin,
    handleDeleteClick,
  } = useHoldingInlineActions({
    holding,
    privacyMode,
    onUpdateAmount,
    onDelete,
    onNotify,
  });

  return (
    <div className="space-y-2.5 p-3.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {holding.name}
            </p>
            {holding.isCustom && (
              <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-600 dark:text-fuchsia-300">
                Personalizado
              </span>
            )}
            <span
              title={annualReturnHint}
              className={`tabular-nums-pro inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${getReturnPillClass(annualReturnPct)}`}
            >
              {annualReturnPct !== null && annualReturnPct < -0.05 ? (
                <TrendingDown className="h-2.5 w-2.5" />
              ) : (
                <TrendingUp className="h-2.5 w-2.5" />
              )}
              {formatSignedAnnualPct(annualReturnPct)}/año
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {holding.platform}
            </span>
            {holding.provider && <span>· {holding.provider}</span>}
          </div>
        </div>

        {/* Importe + edición inline */}
        <div className="shrink-0 text-right">
          {isEditingAmount ? (
            <div className="inline-flex items-center gap-1">
              <input
                ref={inputRef}
                type="text"
                inputMode="decimal"
                value={draftAmount}
                onChange={(e) => setDraftAmount(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label={`Editar importe de ${holding.name}`}
                className="tabular-nums-pro w-24 rounded-lg border border-indigo-500 bg-white px-2 py-1 text-right text-xs font-semibold text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-white"
              />
              <button
                type="button"
                onClick={commitInlineEdit}
                title="Guardar"
                className="rounded-md bg-emerald-600 p-1 text-white"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={cancelInlineEdit}
                title="Cancelar"
                className="rounded-md bg-slate-200 p-1 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startInlineEdit}
              className="tabular-nums-pro rounded-lg bg-slate-100/80 px-2 py-1 text-xs font-bold text-slate-900 dark:bg-slate-800/80 dark:text-white"
            >
              {formatEur(holding.amountEur, privacyMode)}
            </button>
          )}
          <p className="tabular-nums-pro mt-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
            {formatPercent(percentOfTotal)} total ·{' '}
            {formatPercent(percentOfCategory)} cat.
          </p>
        </div>
      </div>

      {/* Badges y acciones inferiores */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800/70">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-medium ${TAX_BADGE_STYLES[holding.taxTreatment]}`}
          >
            {TAX_TREATMENT_LABELS[holding.taxTreatment]}
          </span>
          <span className="tabular-nums-pro rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            TER {formatTer(holding.ter)}
          </span>
          {effectiveSpreadPct > 0 && (
            <span
              title="Spread / comisión estimada por operación (compra o venta)"
              className="tabular-nums-pro rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
            >
              Spread {formatTer(effectiveSpreadPct)}
            </span>
          )}
          {holding.isin && (
            <button
              type="button"
              onClick={handleCopyIsin}
              className="tabular-nums-pro inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              <span>{holding.isin}</span>
              {copiedIsin ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3 opacity-70" />
              )}
            </button>
          )}
        </div>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(holding)}
            title="Editar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDeleteClick}
            title="Eliminar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {holding.notes && (
        <p className="text-[11px] italic text-slate-400 dark:text-slate-500">
          {holding.notes}
        </p>
      )}
    </div>
  );
}