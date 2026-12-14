import { describe, expect, it } from 'vitest';
import { portfolioReducer } from '../../../application/portfolioReducer';
import {
  CATALOG_BY_CATEGORY,
  FULL_CATALOG,
  findCatalogProductById,
  findCatalogVariant,
  findLinkedCatalogProduct,
  getCatalogStats,
  searchCatalogProducts,
} from '../../../data/catalog';
import {
  createDemoPortfolioState,
  createEmptyPortfolioState,
} from '../../../data/seedPortfolio';
import { ASSET_CATEGORIES } from '../../../domain/models/asset';
import { DEFAULT_SIMULATION_PLAN } from '../../../domain/models/simulation';
import {
  parsePortfolioFromJson,
  serializeHoldingsToCsv,
  serializePortfolioToJson,
} from '../backupSerializer';
import {
  LocalStoragePortfolioRepository,
  type KeyValueStorage,
} from '../portfolioRepository';
import {
  LocalStorageSavedPortfoliosRepository,
  buildDuplicateName,
  clonePortfolioState,
} from '../savedPortfoliosRepository';
import {
  loadWorkspaceUiState,
  patchVariableWorkspaceUiState,
  patchWorkspaceUiState,
} from '../workspaceUiRepository';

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

describe('Catálogo maestro de activos (10 categorías + Fondo/ETF + RWA + Brókers)', () => {
  it('cubre las 10 categorías con >= 20 opciones en todas salvo Oro', () => {
    const stats = getCatalogStats();
    expect(ASSET_CATEGORIES).toHaveLength(10);
    expect(stats.totalProducts).toBeGreaterThanOrEqual(200);
    expect(stats.totalVariants).toBeGreaterThanOrEqual(270);

    for (const cat of ASSET_CATEGORIES) {
      if (cat === 'gold') {
        expect(CATALOG_BY_CATEGORY[cat].length).toBeGreaterThanOrEqual(4);
      } else {
        expect(CATALOG_BY_CATEGORY[cat].length).toBeGreaterThanOrEqual(20);
      }
    }

    const allIsins = new Set(
      FULL_CATALOG.flatMap((p) => p.variants.map((v) => v.isin).filter(Boolean)),
    );
    expect(allIsins.has('IE0003P15332')).toBe(true);
    expect(allIsins.has('ES0165265002')).toBe(true);
    expect(allIsins.has('IE00BH65QP47')).toBe(true);
    expect(allIsins.has('IE00B4ND3602')).toBe(true);
  });

  it('separa los TER de Fondo Indexado y de ETF y enlaza ambos vehículos', () => {
    const worldFund = findCatalogProductById('eq-msci-world');
    expect(worldFund).toBeDefined();
    expect(findLinkedCatalogProduct(worldFund!)?.id).toBe('etf-msci-world');

    const sp500Etf = findCatalogProductById('etf-sp500');
    expect(sp500Etf).toBeDefined();
    expect(findLinkedCatalogProduct(sp500Etf!)?.id).toBe('eq-sp500');

    expect(findCatalogVariant('eq-msci-acwi-imi', 'lg-acwi-imi')?.variant.ter).toBe(0.16);
    expect(findCatalogVariant('etf-msci-acwi', 'etf-amundi-acwi')?.variant.ter).toBe(0.09);
    expect(findCatalogVariant('eq-sp500', 'ishares-us-class-s')?.variant.ter).toBe(0.05);
    expect(findCatalogVariant('etf-sp500', 'etf-spdr-sp500')?.variant.ter).toBe(0.03);
    expect(findCatalogVariant('rf-global-aggregate', 'vanguard-global-bond')?.variant.ter).toBe(0.15);
    expect(findCatalogVariant('etf-global-agg-bond', 'etf-vanguard-vagf')?.variant.ter).toBe(0.08);
  });

  it('incluye criptos RWA, brókers populares (XTB, DEGIRO) y busca sin tildes por ISIN o ticker', () => {
    expect(searchCatalogProducts('crypto', 'usdy').some((p) => p.id === 'crypto-rwa-usdy')).toBe(true);
    expect(searchCatalogProducts('crypto', 'buidl').some((p) => p.id === 'crypto-rwa-buidl')).toBe(true);
    expect(searchCatalogProducts('crypto', 'susds').some((p) => p.id === 'crypto-rwa-susds')).toBe(true);

    expect(searchCatalogProducts('remunerated_account', 'xtb').some((p) => p.id === 'rem-xtb-cash')).toBe(true);
    expect(searchCatalogProducts('non_remunerated_account', 'degiro').some((p) => p.id === 'cash-degiro')).toBe(true);

    const byIsin = searchCatalogProducts('all', 'ie0003p15332');
    expect(byIsin).toHaveLength(1);
    expect(byIsin[0].id).toBe('eq-msci-acwi-imi');

    const byAccentlessTag = searchCatalogProducts('equity_funds', 'tecnologia');
    expect(byAccentlessTag.some((p) => p.id === 'eq-nasdaq-100')).toBe(true);
  });
});

describe('Persistencia localStorage y Backup JSON/CSV', () => {
  it('guarda y recupera el estado completo (incluyendo hideEmptyCategories, rentabilidad y operaciones modificadas)', () => {
    const memory = createInMemoryStorage();
    const repo = new LocalStoragePortfolioRepository(memory, 'test_key');

    let state = createDemoPortfolioState();
    expect(state.uiPreferences.hideEmptyCategories).toBe(true);

    state = portfolioReducer(state, { type: 'TOGGLE_HIDE_EMPTY_CATEGORIES' });
    state = portfolioReducer(state, {
      type: 'SET_SIMULATION_PLAN',
      payload: {
        ...DEFAULT_SIMULATION_PLAN,
        horizonYears: 45,
        operations: [
          {
            id: 'stage-3-edited',
            name: 'Etapa 3 · Jubilación',
            frequency: 'monthly',
            kind: 'sell',
            start: { mode: 'exact', exactDate: '2056-12-14' },
            end: { mode: 'next_operation' },
            adjustForInflation: true,
            sellAllocationMode: 'proportional',
            amountBasis: 'net',
            totalAmountEur: 2200,
            lines: [],
          },
        ],
      },
    });
    state = portfolioReducer(state, {
      type: 'ADD_HOLDING',
      payload: {
        id: 'custom-real-estate',
        category: 'other',
        name: 'Plaza de garaje',
        isCustom: true,
        amountEur: 18000,
        expectedAnnualReturnPct: 6.5,
        taxTreatment: 'no_traspasable',
        platform: 'Patrimonio Inmobiliario',
        platformRegion: 'es',
      },
    });

    expect(repo.save(state)).toBe(true);

    const loaded = repo.load();
    expect(loaded).not.toBeNull();
    expect(loaded?.holdings).toHaveLength(state.holdings.length);
    expect(loaded?.uiPreferences.theme).toBe('dark');
    expect(loaded?.uiPreferences.hideEmptyCategories).toBe(false);
    expect(loaded?.simulationPlan?.operations[0]?.totalAmountEur).toBe(2200);

    const savedCustom = loaded?.holdings.find(
      (h) => h.id === 'custom-real-estate',
    );
    expect(savedCustom?.expectedAnnualReturnPct).toBe(6.5);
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

  it('serializa posiciones a CSV con BOM UTF-8, cabeceras y Rentabilidad_Anual_Pct', () => {
    const state = portfolioReducer(createDemoPortfolioState(), {
      type: 'ADD_HOLDING',
      payload: {
        id: 'custom-return-csv',
        category: 'other',
        name: 'Activo Custom Rentable',
        isCustom: true,
        amountEur: 1000,
        expectedAnnualReturnPct: 8.25,
        taxTreatment: 'no_traspasable',
        platform: 'Propio',
        platformRegion: 'es',
      },
    });

    const csv = serializeHoldingsToCsv(state.holdings);

    expect(csv.startsWith('\uFEFFCategoria,Grupo,Nombre')).toBe(true);
    expect(csv).toContain('Rentabilidad_Anual_Pct');
    expect(csv).toContain('8.25');
    expect(csv).toContain('IE0003P15332');
    expect(csv).toContain('MyInvestor');
  });
});

describe('Persistencia de vista y controles tras F5 (workspaceUiRepository)', () => {
  it('conserva la pestaña activa, activos desactivados en Variable, inflación y rango tras recargar', () => {
    const memory = createInMemoryStorage();

    patchWorkspaceUiState(
      {
        activeSection: 'variable',
        selectedCategory: 'equity_funds',
        analyticsHiddenCategories: ['crypto'],
        rebalanceContributionText: '1250',
      },
      memory,
    );

    patchVariableWorkspaceUiState(
      {
        enabledOverrides: { 'demo-btc-revolutx': false },
        applyInflation: true,
        inflationRatePct: 3,
        yearRange: { startYear: 1990, endYear: 2026 },
        futureZoomPresetId: '15y',
      },
      memory,
    );

    const reloaded = loadWorkspaceUiState(memory);
    expect(reloaded.activeSection).toBe('variable');
    expect(reloaded.selectedCategory).toBe('equity_funds');
    expect(reloaded.analyticsHiddenCategories).toEqual(['crypto']);
    expect(reloaded.rebalanceContributionText).toBe('1250');
    expect(reloaded.variable.enabledOverrides['demo-btc-revolutx']).toBe(false);
    expect(reloaded.variable.applyInflation).toBe(true);
    expect(reloaded.variable.inflationRatePct).toBe(3);
    expect(reloaded.variable.yearRange).toEqual({
      startYear: 1990,
      endYear: 2026,
    });
    expect(reloaded.variable.futureZoomPresetId).toBe('15y');
  });
});

describe('Carteras guardadas en local (savedPortfoliosRepository)', () => {
  it('guarda, recupera y sanea múltiples perfiles locales y valida activeProfileId', () => {
    const memory = createInMemoryStorage();
    const repo = new LocalStorageSavedPortfoliosRepository(memory, 'saved_test');

    const demo = createDemoPortfolioState();
    const empty = createEmptyPortfolioState();

    const saved = repo.save({
      activeProfileId: 'p-1',
      profiles: [
        {
          id: 'p-1',
          name: 'Mi Cartera Real',
          autoSave: true,
          createdAt: '2026-12-14T00:00:00.000Z',
          updatedAt: '2026-12-14T00:00:00.000Z',
          state: demo,
        },
        {
          id: 'p-2',
          name: 'Experimento',
          autoSave: false,
          createdAt: '2026-12-14T00:00:00.000Z',
          updatedAt: '2026-12-14T00:00:00.000Z',
          state: empty,
        },
      ],
    });
    expect(saved).toBe(true);

    const loaded = repo.load();
    expect(loaded.activeProfileId).toBe('p-1');
    expect(loaded.profiles).toHaveLength(2);
    expect(loaded.profiles[0].autoSave).toBe(true);
    expect(loaded.profiles[1].autoSave).toBe(false);
    expect(loaded.profiles[0].state.holdings).toHaveLength(demo.holdings.length);
  });

  it('aísla copias profundas (clonePortfolioState) y numera duplicados sin encadenar "(copia) (copia)"', () => {
    const original = createDemoPortfolioState();
    const cloned = clonePortfolioState(original);
    expect(cloned).not.toBe(original);
    expect(cloned.holdings).not.toBe(original.holdings);
    expect(cloned.holdings[0].amountEur).toBe(original.holdings[0].amountEur);

    expect(buildDuplicateName('Mi cartera', ['Mi cartera'])).toBe(
      'Mi cartera (copia)',
    );
    expect(
      buildDuplicateName('Mi cartera (copia)', [
        'Mi cartera',
        'Mi cartera (copia)',
      ]),
    ).toBe('Mi cartera (copia 2)');
  });

  it('tolera JSON corrupto en savedPortfoliosRepository devolviendo tienda vacía', () => {
    const memory = createInMemoryStorage();
    memory.setItem('saved_test', 'not-valid-json');
    const repo = new LocalStorageSavedPortfoliosRepository(memory, 'saved_test');

    const loaded = repo.load();
    expect(loaded.activeProfileId).toBeNull();
    expect(loaded.profiles).toHaveLength(0);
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

  it('alterna modo privacidad, ocultar categorías vacías y tema oscuro/claro', () => {
    let state = createEmptyPortfolioState();
    expect(state.uiPreferences.theme).toBe('dark');
    expect(state.uiPreferences.privacyMode).toBe(false);
    expect(state.uiPreferences.hideEmptyCategories).toBe(true);

    state = portfolioReducer(state, { type: 'TOGGLE_PRIVACY_MODE' });
    state = portfolioReducer(state, { type: 'TOGGLE_HIDE_EMPTY_CATEGORIES' });
    state = portfolioReducer(state, { type: 'TOGGLE_THEME' });

    expect(state.uiPreferences.privacyMode).toBe(true);
    expect(state.uiPreferences.hideEmptyCategories).toBe(false);
    expect(state.uiPreferences.theme).toBe('light');
  });
});