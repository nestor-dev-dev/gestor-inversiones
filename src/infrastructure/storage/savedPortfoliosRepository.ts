import type { PortfolioState } from '../../domain/models/portfolio';
import {
  parseAndSanitizePortfolioState,
  type KeyValueStorage,
} from './portfolioRepository';

export const SAVED_PORTFOLIOS_STORAGE_KEY = 'patrimonio_pro_saved_portfolios_v1';

export interface SavedLocalPortfolio {
  readonly id: string;
  readonly name: string;
  readonly autoSave: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly state: PortfolioState;
}

export interface SavedPortfoliosStore {
  readonly activeProfileId: string | null;
  readonly profiles: readonly SavedLocalPortfolio[];
}

export interface SavedPortfoliosRepository {
  load(): SavedPortfoliosStore;
  save(store: SavedPortfoliosStore): boolean;
  clear(): void;
}

export const EMPTY_SAVED_PORTFOLIOS_STORE: SavedPortfoliosStore = {
  activeProfileId: null,
  profiles: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function generateSavedPortfolioId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `saved-${crypto.randomUUID()}`;
  }
  return `saved-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Copia profunda del estado de cartera para garantizar aislamiento total
 * entre el estado activo y cada instantánea guardada en local.
 */
export function clonePortfolioState(state: PortfolioState): PortfolioState {
  return JSON.parse(JSON.stringify(state)) as PortfolioState;
}

/**
 * Genera un nombre único para duplicados:
 * "Mi cartera" -> "Mi cartera (copia)" -> "Mi cartera (copia 2)"...
 */
export function buildDuplicateName(
  baseName: string,
  existingNames: readonly string[],
): string {
  const cleaned = baseName
    .trim()
    .replace(/\s*\(copia(?:\s+\d+)?\)\s*$/i, '')
    .trim();
  const root = cleaned || 'Cartera';
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));

  const firstCandidate = `${root} (copia)`;
  if (!taken.has(firstCandidate.toLowerCase())) {
    return firstCandidate;
  }

  let index = 2;
  while (taken.has(`${root} (copia ${index})`.toLowerCase()) && index < 999) {
    index += 1;
  }
  return `${root} (copia ${index})`;
}

function sanitizeSavedProfile(raw: unknown): SavedLocalPortfolio | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;

  const state = parseAndSanitizePortfolioState(raw.state);
  if (!state) return null;

  const nowIso = new Date().toISOString();
  return {
    id: raw.id.trim(),
    name: raw.name.trim().slice(0, 60),
    autoSave: Boolean(raw.autoSave),
    createdAt:
      typeof raw.createdAt === 'string' && raw.createdAt.trim()
        ? raw.createdAt
        : nowIso,
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt
        : nowIso,
    state,
  };
}

export function parseAndSanitizeSavedPortfoliosStore(
  raw: unknown,
): SavedPortfoliosStore {
  if (!isRecord(raw) || !Array.isArray(raw.profiles)) {
    return EMPTY_SAVED_PORTFOLIOS_STORE;
  }

  const seenIds = new Set<string>();
  const profiles: SavedLocalPortfolio[] = [];

  for (const item of raw.profiles) {
    const clean = sanitizeSavedProfile(item);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    profiles.push(clean);
  }

  const activeProfileId =
    typeof raw.activeProfileId === 'string' && seenIds.has(raw.activeProfileId)
      ? raw.activeProfileId
      : null;

  return {
    activeProfileId,
    profiles,
  };
}

function getBrowserLocalStorage(): KeyValueStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

export class LocalStorageSavedPortfoliosRepository
  implements SavedPortfoliosRepository
{
  private readonly storage: KeyValueStorage | null;
  private readonly storageKey: string;

  constructor(
    storage?: KeyValueStorage | null,
    storageKey = SAVED_PORTFOLIOS_STORAGE_KEY,
  ) {
    this.storage = storage === undefined ? getBrowserLocalStorage() : storage;
    this.storageKey = storageKey;
  }

  load(): SavedPortfoliosStore {
    if (!this.storage) return EMPTY_SAVED_PORTFOLIOS_STORE;

    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return EMPTY_SAVED_PORTFOLIOS_STORE;
      const parsed: unknown = JSON.parse(raw);
      return parseAndSanitizeSavedPortfoliosStore(parsed);
    } catch {
      return EMPTY_SAVED_PORTFOLIOS_STORE;
    }
  }

  save(store: SavedPortfoliosStore): boolean {
    if (!this.storage) return false;

    try {
      this.storage.setItem(this.storageKey, JSON.stringify(store));
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Silencioso en entornos con almacenamiento restringido
    }
  }
}

export const defaultSavedPortfoliosRepository =
  new LocalStorageSavedPortfoliosRepository();