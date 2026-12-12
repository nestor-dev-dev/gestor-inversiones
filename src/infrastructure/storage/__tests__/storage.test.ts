import { describe, expect, it } from 'vitest';
import { portfolioReducer } from '../../../application/portfolioReducer';
import {
  CATALOG_BY_CATEGORY,
  FULL_CATALOG,
  getCatalogStats,
  searchCatalogProducts,
} from '../../../data/catalog';
import {
  createDemoPortfolioState,
  createEmptyPortfolioState,
} from '../../../data/seedPortfolio';
import { ASSET_CATEGORIES } from '../../../domain/models/asset';
import {
  parsePortfolioFromJson,
  serializeHoldingsToCsv,
  serializePortfolioToJson,
} from '../backupSerializer';
import {
  LocalStoragePortfolioRepository,
  type KeyValueStorage,
} from '../portfolioRepository';

function createInMemoryStorage(): KeyValueStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('Catálogo maestro de activos', () => {
  it('cubre las 9 categorías con un catálogo amplio y los activos clave de estrategia', () => {
    const stats = getCatalogStats();
    expect(stats.totalProducts).toBeGreaterThanOrEqual(80);
    expect(stats.totalVariants).toBeGreaterThanOrEqual(120);

    for (const cat of ASSET_CATEGORIES) {
      expect(CATALOG_BY_CATEGORY[cat].length).toBeGreaterThan(0);
    }

    // Fondos RV tiene al menos 20 índices base con múltiples gestoras
    expect(CATALOG_BY_CATEGORY.equity_funds.length).toBeGreaterThanOrEqual(20);

    // Verifica que están los ISIN clave
    const allIsins = new Set(
      FULL_CATALOG.flatMap((p) => p.variants.map((v) => v.isin).filter(Boolean)),
    );
    expect(allIsins.has('IE0003P15332')).toBe(true); // L&G MSCI ACWI IMI
    expect(allIsins.has('ES0165265002')).toBe(true); // MyInvestor Nasdaq 100
    expect(allIsins.has('IE00BH65QP47')).toBe(true); // Vanguard Global Short-Term Bond
    expect(allIsins.has('IE00B4ND3602')).toBe(true); // iShares Physical Gold ETC
  });

  it('busca sin distinguir tildes ni mayúsculas por nombre, gestora o ISIN', () => {
    const byIsin = searchCatalogProducts('all', 'ie0003p15332');
    expect(byIsin).toHaveLength(1);
    expect(byIsin[0].id).toBe('eq-msci-acwi-imi');

    const byAccentlessTag = searchCatalogProducts('equity_funds', 'tecnologia');
    expect(byAccentlessTag.some((p) => p.id === 'eq-nasdaq-100')).toBe(true);
  });
});

describe('Persistencia localStorage y Backup JSON/CSV', () => {
  it('guarda y recupera el estado completo desde el repositorio', () => {
    const memory = createInMemoryStorage();
    const repo = new LocalStoragePortfolioRepository(memory, 'test_key');
    const demo = createDemoPortfolioState();

    expect(repo.save(demo)).toBe(true);

    const loaded = repo.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.holdings).toHaveLength(demo.holdings.length);
    expect(loaded?.uiPreferences.theme).toBe('dark');
  });

  it('tolera JSON corrupto en localStorage devolviendo null sin lanzar excepción', () => {
    const memory = createInMemoryStorage();
    memory.setItem('test_key', '{corrupto!!!');
    const repo = new LocalStoragePortfolioRepository(memory, 'test_key');

    expect(repo.load()).toBeNull();
  });

  it('exporta e importa copias JSON válidas y rechaza ficheros inválidos', () => {
    const demo = createDemoPortfolioState();
    const json = serializePortfolioToJson(demo);
    const parsed = parsePortfolioFromJson(json);

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.holdings).toHaveLength(demo.holdings.length);
    }

    const badJson = parsePortfolioFromJson('{"foo": "bar"}');
    expect(badJson.ok).toBe(false);
  });

  it('serializa posiciones a CSV con BOM UTF-8 y cabeceras', () => {
    const demo = createDemoPortfolioState();
    const csv = serializeHoldingsToCsv(demo.holdings);

    expect(csv.startsWith('\uFEFFCategoria,Grupo,Nombre')).toBe(true);
    expect(csv).toContain('IE0003P15332');
    expect(csv).toContain('MyInvestor');
  });
});

describe('portfolioReducer', () => {
  it('añade, actualiza y elimina posiciones limpiando objetivos huérfanos', () => {
    let state = createEmptyPortfolioState();

    state = portfolioReducer(state, {
      type: 'ADD_HOLDING',
      payload: {
        id: 'h-1',
        category: 'equity_funds',
        name: 'MSCI World',
        isCustom: false,
        amountEur: 500,
        taxTreatment: 'traspasable',
        platform: 'MyInvestor',
        platformRegion: 'es',
      },
    });
    expect(state.holdings).toHaveLength(1);

    state = portfolioReducer(state, {
      type: 'SET_REBALANCE_CONFIG',
      payload: {
        mode: 'by_holding',
        excludeCashFromTargets: true,
        targets: [{ targetId: 'h-1', targetPercent: 100 }],
      },
    });

    state = portfolioReducer(state, {
      type: 'UPDATE_HOLDING_AMOUNT',
      payload: { id: 'h-1', amountEur: 750.556 },
    });
    expect(state.holdings[0].amountEur).toBe(750.56);

    state = portfolioReducer(state, {
      type: 'DELETE_HOLDING',
      payload: { id: 'h-1' },
    });
    expect(state.holdings).toHaveLength(0);
    expect(state.rebalanceConfig.targets).toHaveLength(0);
  });

  it('alterna modo privacidad y tema oscuro/claro', () => {
    let state = createEmptyPortfolioState();
    expect(state.uiPreferences.theme).toBe('dark');
    expect(state.uiPreferences.privacyMode).toBe(false);

    state = portfolioReducer(state, { type: 'TOGGLE_PRIVACY_MODE' });
    state = portfolioReducer(state, { type: 'TOGGLE_THEME' });

    expect(state.uiPreferences.privacyMode).toBe(true);
    expect(state.uiPreferences.theme).toBe('light');
  });
});