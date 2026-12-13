import {
  ASSET_CATEGORIES,
  type AssetCategoryId,
  type PortfolioHolding,
} from '../models/asset';
import type {
  CheckpointHoldingSnapshot,
  CheckpointMutationResult,
  CheckpointSource,
  NearbyCheckpointGroup,
  PortfolioCheckpoint,
} from '../models/checkpoint';

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_CATEGORIES = new Set<string>(ASSET_CATEGORIES);
const VALID_SOURCES = new Set<CheckpointSource>(['auto', 'manual', 'merged']);

/** Umbral de antigüedad tras el que se avisa para actualizar datos con un nuevo checkpoint */
export const CHECKPOINT_STALE_MONTHS = 3;

export interface CheckpointStalenessStatus {
  readonly isStale: boolean;
  readonly latestDate: string | null;
  readonly daysOld: number;
  readonly monthsOld: number;
}

function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitizeAmount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return roundTo2(value);
}

function createCheckpointId(dateKey: string): string {
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `cp-${dateKey}-${randomSuffix}`;
}

/**
 * Devuelve la fecha local actual en formato YYYY-MM-DD.
 */
export function getLocalTodayDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Comprueba que una clave YYYY-MM-DD sea una fecha de calendario real (ej. rechaza 2026-02-31).
 */
export function isValidDateKey(dateKey: string): boolean {
  if (!DATE_KEY_REGEX.test(dateKey)) return false;
  const [yearStr, monthStr, dayStr] = dateKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Convierte YYYY-MM-DD a timestamp UTC al mediodía (12:00 UTC) para evitar saltos por huso horario.
 */
export function dateKeyToUtcNoonMs(dateKey: string): number {
  const [yearStr, monthStr, dayStr] = dateKey.split('-');
  return Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr), 12, 0, 0);
}

/**
 * Diferencia absoluta en días enteros entre dos claves YYYY-MM-DD.
 */
export function daysBetweenDateKeys(dateA: string, dateB: string): number {
  const diffMs = Math.abs(dateKeyToUtcNoonMs(dateB) - dateKeyToUtcNoonMs(dateA));
  return Math.round(diffMs / (24 * 60 * 60 * 1000));
}

/**
 * Suma meses calendario exactos a una clave YYYY-MM-DD ajustando el último día del mes.
 */
export function addCalendarMonthsToDateKey(
  dateKey: string,
  monthsToAdd: number,
): string {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const baseYear = Number(yStr);
  const baseMonthIdx = Number(mStr) - 1;
  const baseDay = Number(dStr);

  const totalMonths = baseYear * 12 + baseMonthIdx + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = ((totalMonths % 12) + 12) % 12;

  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthIdx + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(baseDay, daysInTargetMonth);

  return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function sortCheckpointsChronologically(
  checkpoints: readonly PortfolioCheckpoint[],
): PortfolioCheckpoint[] {
  return [...checkpoints].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Devuelve el checkpoint más reciente por fecha calendario (o null si no existe ninguno).
 */
export function getLatestCheckpoint(
  checkpoints: readonly PortfolioCheckpoint[],
): PortfolioCheckpoint | null {
  if (checkpoints.length === 0) return null;
  const sorted = sortCheckpointsChronologically(checkpoints);
  return sorted[sorted.length - 1] ?? null;
}

/**
 * Comprueba si el último checkpoint tiene más de `maxMonths` (por defecto 3 meses) de antigüedad
 * respecto a `todayDateKey`, para avisar al usuario de que actualice sus datos.
 */
export function evaluateCheckpointStaleness(
  checkpoints: readonly PortfolioCheckpoint[],
  todayDateKey: string = getLocalTodayDateKey(),
  maxMonths = CHECKPOINT_STALE_MONTHS,
): CheckpointStalenessStatus {
  const latest = getLatestCheckpoint(checkpoints);
  if (!latest) {
    return {
      isStale: false,
      latestDate: null,
      daysOld: 0,
      monthsOld: 0,
    };
  }

  if (latest.date >= todayDateKey) {
    return {
      isStale: false,
      latestDate: latest.date,
      daysOld: 0,
      monthsOld: 0,
    };
  }

  const daysOld = daysBetweenDateKeys(latest.date, todayDateKey);
  const monthsOld = Math.floor(daysOld / 30.4375);
  const staleThresholdDate = addCalendarMonthsToDateKey(latest.date, maxMonths);
  const isStale = staleThresholdDate < todayDateKey;

  return {
    isStale,
    latestDate: latest.date,
    daysOld,
    monthsOld,
  };
}

export function computeSnapshotsTotalEur(
  holdings: readonly CheckpointHoldingSnapshot[],
): number {
  return roundTo2(
    holdings.reduce((sum, h) => sum + sanitizeAmount(h.amountEur), 0),
  );
}

export function createHoldingSnapshots(
  holdings: readonly PortfolioHolding[],
): CheckpointHoldingSnapshot[] {
  return holdings.map((h) => ({
    holdingId: h.id,
    category: h.category,
    name: h.name,
    amountEur: sanitizeAmount(h.amountEur),
    ...(h.catalogProductId ? { catalogProductId: h.catalogProductId } : {}),
    ...(h.platform ? { platform: h.platform } : {}),
    ...(typeof h.ter === 'number' && Number.isFinite(h.ter) ? { ter: h.ter } : {}),
    ...(typeof h.expectedAnnualReturnPct === 'number' &&
    Number.isFinite(h.expectedAnnualReturnPct)
      ? { expectedAnnualReturnPct: h.expectedAnnualReturnPct }
      : {}),
  }));
}

/**
 * Registra o actualiza automáticamente el checkpoint del día (mismo día = mismo checkpoint).
 * Si ya existe uno en esa fecha, actualiza su instantánea sin crear duplicados.
 */
export function upsertDailyCheckpoint(
  checkpoints: readonly PortfolioCheckpoint[],
  holdings: readonly PortfolioHolding[],
  options?: {
    readonly dateKey?: string;
    readonly note?: string;
    readonly nowIso?: string;
  },
): PortfolioCheckpoint[] {
  const todayKey = getLocalTodayDateKey();
  const targetDate =
    options?.dateKey && isValidDateKey(options.dateKey) && options.dateKey <= todayKey
      ? options.dateKey
      : todayKey;

  const nowIso = options?.nowIso ?? new Date().toISOString();
  const snapshots = createHoldingSnapshots(holdings);
  const totalEur = computeSnapshotsTotalEur(snapshots);

  const existingIndex = checkpoints.findIndex((cp) => cp.date === targetDate);

  if (existingIndex >= 0) {
    const existing = checkpoints[existingIndex];
    const updated: PortfolioCheckpoint = {
      ...existing,
      updatedAt: nowIso,
      holdings: snapshots,
      totalEur,
      ...(options?.note?.trim()
        ? { note: options.note.trim() }
        : existing.note
          ? { note: existing.note }
          : {}),
    };

    const next = [...checkpoints];
    next[existingIndex] = updated;
    return sortCheckpointsChronologically(next);
  }

  const created: PortfolioCheckpoint = {
    id: createCheckpointId(targetDate),
    date: targetDate,
    updatedAt: nowIso,
    source: 'auto',
    ...(options?.note?.trim() ? { note: options.note.trim() } : {}),
    holdings: snapshots,
    totalEur,
  };

  return sortCheckpointsChronologically([...checkpoints, created]);
}

/**
 * Añade un checkpoint manual (fecha máxima: hoy).
 */
export function addManualCheckpoint(
  checkpoints: readonly PortfolioCheckpoint[],
  input: {
    readonly date: string;
    readonly holdings: readonly CheckpointHoldingSnapshot[];
    readonly note?: string;
    readonly overwriteExisting?: boolean;
  },
  todayDateKey: string = getLocalTodayDateKey(),
): CheckpointMutationResult {
  if (!isValidDateKey(input.date)) {
    return {
      ok: false,
      error: 'La fecha del checkpoint no es válida (usa formato AAAA-MM-DD).',
    };
  }

  if (input.date > todayDateKey) {
    return {
      ok: false,
      error: 'No se pueden añadir checkpoints con fecha posterior a hoy.',
    };
  }

  const cleanHoldings: CheckpointHoldingSnapshot[] = input.holdings.map((h) => ({
    ...h,
    amountEur: sanitizeAmount(h.amountEur),
  }));
  const totalEur = computeSnapshotsTotalEur(cleanHoldings);
  const nowIso = new Date().toISOString();
  const existing = checkpoints.find((cp) => cp.date === input.date);

  if (existing && !input.overwriteExisting) {
    return {
      ok: false,
      error: `Ya existe un checkpoint el ${input.date}. Edítalo o sustitúyelo.`,
    };
  }

  const checkpoint: PortfolioCheckpoint = {
    id: existing?.id ?? createCheckpointId(input.date),
    date: input.date,
    updatedAt: nowIso,
    source: 'manual',
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    holdings: cleanHoldings,
    totalEur,
  };

  const withoutSameDate = checkpoints.filter((cp) => cp.date !== input.date);
  return {
    ok: true,
    checkpoints: sortCheckpointsChronologically([...withoutSameDate, checkpoint]),
    checkpoint,
  };
}

/**
 * Edita un checkpoint existente (fecha <= hoy, nota y/o importes de sus activos).
 */
export function updateCheckpoint(
  checkpoints: readonly PortfolioCheckpoint[],
  checkpointId: string,
  patch: {
    readonly date?: string;
    readonly note?: string;
    readonly holdings?: readonly CheckpointHoldingSnapshot[];
  },
  todayDateKey: string = getLocalTodayDateKey(),
): CheckpointMutationResult {
  const existing = checkpoints.find((cp) => cp.id === checkpointId);
  if (!existing) {
    return { ok: false, error: 'No se encontró el checkpoint seleccionado.' };
  }

  const nextDate = patch.date ?? existing.date;
  if (!isValidDateKey(nextDate)) {
    return { ok: false, error: 'La fecha introducida no es válida.' };
  }
  if (nextDate > todayDateKey) {
    return {
      ok: false,
      error: 'La fecha de un checkpoint no puede ser posterior a hoy.',
    };
  }

  const collision = checkpoints.find(
    (cp) => cp.id !== checkpointId && cp.date === nextDate,
  );
  if (collision) {
    return {
      ok: false,
      error: `Ya existe otro checkpoint el ${nextDate}. Fusiona ambos o elige otra fecha.`,
    };
  }

  const nextHoldings = patch.holdings
    ? patch.holdings.map((h) => ({ ...h, amountEur: sanitizeAmount(h.amountEur) }))
    : existing.holdings;

  const trimmedNote =
    patch.note !== undefined ? patch.note.trim() : existing.note;

  const updated: PortfolioCheckpoint = {
    ...existing,
    date: nextDate,
    updatedAt: new Date().toISOString(),
    holdings: nextHoldings,
    totalEur: computeSnapshotsTotalEur(nextHoldings),
    ...(trimmedNote ? { note: trimmedNote } : { note: undefined }),
  };

  const nextList = checkpoints.map((cp) =>
    cp.id === checkpointId ? updated : cp,
  );

  return {
    ok: true,
    checkpoints: sortCheckpointsChronologically(nextList),
    checkpoint: updated,
  };
}

/**
 * Elimina un checkpoint por su ID.
 */
export function deleteCheckpoint(
  checkpoints: readonly PortfolioCheckpoint[],
  checkpointId: string,
): PortfolioCheckpoint[] {
  return sortCheckpointsChronologically(
    checkpoints.filter((cp) => cp.id !== checkpointId),
  );
}

/**
 * Verifica que los checkpoints seleccionados sean al menos 2 y vayan estrictamente seguidos.
 */
export function areCheckpointsConsecutive(
  checkpoints: readonly PortfolioCheckpoint[],
  selectedIds: readonly string[],
): boolean {
  const uniqueIds = new Set(selectedIds);
  if (uniqueIds.size < 2) return false;

  const sorted = sortCheckpointsChronologically(checkpoints);
  const indices: number[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    if (uniqueIds.has(sorted[i].id)) {
      indices.push(i);
    }
  }

  if (indices.length !== uniqueIds.size) return false;

  for (let i = 1; i < indices.length; i += 1) {
    if (indices[i] !== indices[i - 1] + 1) {
      return false;
    }
  }

  return true;
}

/**
 * Fusiona varios checkpoints consecutivos en uno solo, conservando las posiciones
 * del último checkpoint del bloque (estado final resultante tras los cambios seguidos).
 */
export function mergeConsecutiveCheckpoints(
  checkpoints: readonly PortfolioCheckpoint[],
  selectedIds: readonly string[],
  options?: {
    readonly keepDate?: 'latest' | 'earliest';
    readonly note?: string;
  },
): CheckpointMutationResult {
  if (!areCheckpointsConsecutive(checkpoints, selectedIds)) {
    return {
      ok: false,
      error:
        'Para fusionar debes seleccionar al menos 2 checkpoints que vayan seguidos en el tiempo.',
    };
  }

  const uniqueIds = new Set(selectedIds);
  const sorted = sortCheckpointsChronologically(checkpoints);
  const group = sorted.filter((cp) => uniqueIds.has(cp.id));

  const earliest = group[0];
  const latest = group[group.length - 1];
  const targetDate =
    options?.keepDate === 'earliest' ? earliest.date : latest.date;

  const defaultNote = `Fusión (${group.length} checkpoints: ${earliest.date} – ${latest.date})`;
  const merged: PortfolioCheckpoint = {
    id: latest.id,
    date: targetDate,
    updatedAt: new Date().toISOString(),
    source: 'merged',
    note: options?.note?.trim() || defaultNote,
    holdings: latest.holdings,
    totalEur: latest.totalEur,
  };

  const remaining = sorted.filter((cp) => !uniqueIds.has(cp.id));
  return {
    ok: true,
    checkpoints: sortCheckpointsChronologically([...remaining, merged]),
    checkpoint: merged,
  };
}

/**
 * Detecta rachas de checkpoints consecutivos separados por pocos días (por defecto <= 7 días)
 * para sugerir fusiones rápidas en la interfaz.
 */
export function findNearbyMergeCandidates(
  checkpoints: readonly PortfolioCheckpoint[],
  maxGapDays = 7,
): NearbyCheckpointGroup[] {
  const sorted = sortCheckpointsChronologically(checkpoints);
  if (sorted.length < 2) return [];

  const groups: NearbyCheckpointGroup[] = [];
  let currentRun: PortfolioCheckpoint[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (daysBetweenDateKeys(prev.date, curr.date) <= maxGapDays) {
      currentRun.push(curr);
    } else {
      if (currentRun.length >= 2) {
        groups.push({
          checkpointIds: currentRun.map((c) => c.id),
          startDate: currentRun[0].date,
          endDate: currentRun[currentRun.length - 1].date,
          spanDays: daysBetweenDateKeys(
            currentRun[0].date,
            currentRun[currentRun.length - 1].date,
          ),
        });
      }
      currentRun = [curr];
    }
  }

  if (currentRun.length >= 2) {
    groups.push({
      checkpointIds: currentRun.map((c) => c.id),
      startDate: currentRun[0].date,
      endDate: currentRun[currentRun.length - 1].date,
      spanDays: daysBetweenDateKeys(
        currentRun[0].date,
        currentRun[currentRun.length - 1].date,
      ),
    });
  }

  return groups;
}

/**
 * Saneado defensivo de checkpoints al leer de localStorage o importar un backup JSON.
 */
export function sanitizeCheckpoints(
  raw: unknown,
  todayDateKey: string = getLocalTodayDateKey(),
): PortfolioCheckpoint[] {
  if (!Array.isArray(raw)) return [];

  const byDate = new Map<string, PortfolioCheckpoint>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.date !== 'string' || !isValidDateKey(rec.date)) continue;
    if (rec.date > todayDateKey) continue;
    if (!Array.isArray(rec.holdings)) continue;

    const holdings: CheckpointHoldingSnapshot[] = [];
    for (const h of rec.holdings) {
      if (!h || typeof h !== 'object') continue;
      const hr = h as Record<string, unknown>;
      if (
        typeof hr.holdingId !== 'string' ||
        typeof hr.name !== 'string' ||
        typeof hr.category !== 'string' ||
        !VALID_CATEGORIES.has(hr.category) ||
        typeof hr.amountEur !== 'number'
      ) {
        continue;
      }

      holdings.push({
        holdingId: hr.holdingId,
        category: hr.category as AssetCategoryId,
        name: hr.name,
        amountEur: sanitizeAmount(hr.amountEur),
        ...(typeof hr.catalogProductId === 'string'
          ? { catalogProductId: hr.catalogProductId }
          : {}),
        ...(typeof hr.platform === 'string' ? { platform: hr.platform } : {}),
        ...(typeof hr.ter === 'number' && Number.isFinite(hr.ter)
          ? { ter: hr.ter }
          : {}),
        ...(typeof hr.expectedAnnualReturnPct === 'number' &&
        Number.isFinite(hr.expectedAnnualReturnPct)
          ? { expectedAnnualReturnPct: hr.expectedAnnualReturnPct }
          : {}),
      });
    }

    const source: CheckpointSource =
      typeof rec.source === 'string' &&
      VALID_SOURCES.has(rec.source as CheckpointSource)
        ? (rec.source as CheckpointSource)
        : 'auto';

    const clean: PortfolioCheckpoint = {
      id: typeof rec.id === 'string' && rec.id ? rec.id : createCheckpointId(rec.date),
      date: rec.date,
      updatedAt:
        typeof rec.updatedAt === 'string'
          ? rec.updatedAt
          : new Date().toISOString(),
      source,
      ...(typeof rec.note === 'string' && rec.note.trim()
        ? { note: rec.note.trim() }
        : {}),
      holdings,
      totalEur: computeSnapshotsTotalEur(holdings),
    };

    const existing = byDate.get(clean.date);
    if (!existing || Date.parse(clean.updatedAt) >= Date.parse(existing.updatedAt)) {
      byDate.set(clean.date, clean);
    }
  }

  return sortCheckpointsChronologically([...byDate.values()]);
}