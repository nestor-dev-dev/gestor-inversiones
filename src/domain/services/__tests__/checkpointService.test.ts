import { describe, expect, it } from 'vitest';
import { BASELINE_RETURNS_DATABASE } from '../../../data/historical/baselineReturns';
import type { PortfolioHolding } from '../../models/asset';
import type { PortfolioCheckpoint } from '../../models/checkpoint';
import {
  addManualCheckpoint,
  areCheckpointsConsecutive,
  deleteCheckpoint,
  evaluateCheckpointStaleness,
  findNearbyMergeCandidates,
  mergeConsecutiveCheckpoints,
  updateCheckpoint,
  upsertDailyCheckpoint,
} from '../checkpointService';
import { evaluatePortfolioHistoricalPerformance } from '../historicalCalculator';
import { buildContinuousTimelineProjection } from '../timelineProjection';

function createHolding(
  overrides: Partial<PortfolioHolding>,
): PortfolioHolding {
  return {
    id: 'h-1',
    category: 'equity_funds',
    name: 'Fondo Global',
    isCustom: false,
    amountEur: 1000,
    taxTreatment: 'traspasable',
    platform: 'MyInvestor',
    platformRegion: 'es',
    updatedAt: '2026-12-13T10:00:00.000Z',
    ...overrides,
  };
}

describe('checkpointService', () => {
  it('agrupa automáticamente varias modificaciones del mismo día en un único checkpoint', () => {
    const firstHoldings = [createHolding({ id: 'a', amountEur: 1000 })];
    const secondHoldings = [
      createHolding({ id: 'a', amountEur: 1500 }),
      createHolding({ id: 'b', name: 'Bitcoin', category: 'crypto', amountEur: 500 }),
    ];

    const afterFirst = upsertDailyCheckpoint([], firstHoldings, {
      dateKey: '2026-12-13',
      nowIso: '2026-12-13T09:00:00.000Z',
    });
    const afterSecond = upsertDailyCheckpoint(afterFirst, secondHoldings, {
      dateKey: '2026-12-13',
      nowIso: '2026-12-13T16:30:00.000Z',
    });

    expect(afterSecond).toHaveLength(1);
    expect(afterSecond[0].id).toBe(afterFirst[0].id);
    expect(afterSecond[0].totalEur).toBe(2000);
    expect(afterSecond[0].holdings).toHaveLength(2);
  });

  it('impide crear o editar checkpoints con fecha posterior a hoy', () => {
    const futureRes = addManualCheckpoint(
      [],
      {
        date: '2026-12-14',
        holdings: [
          { holdingId: 'a', category: 'equity_funds', name: 'Fondo', amountEur: 1000 },
        ],
      },
      '2026-12-13',
    );
    expect(futureRes.ok).toBe(false);

    const validRes = addManualCheckpoint(
      [],
      {
        date: '2026-12-10',
        holdings: [
          { holdingId: 'a', category: 'equity_funds', name: 'Fondo', amountEur: 800 },
        ],
      },
      '2026-12-13',
    );
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) return;

    const badEdit = updateCheckpoint(
      validRes.checkpoints,
      validRes.checkpoint.id,
      { date: '2026-12-20' },
      '2026-12-13',
    );
    expect(badEdit.ok).toBe(false);
  });

  it('fusiona solo checkpoints consecutivos y conserva el estado final del bloque', () => {
    const cps: PortfolioCheckpoint[] = [
      {
        id: 'cp-1',
        date: '2026-12-01',
        updatedAt: '2026-12-01T12:00:00.000Z',
        source: 'auto',
        holdings: [{ holdingId: 'a', category: 'equity_funds', name: 'A', amountEur: 1000 }],
        totalEur: 1000,
      },
      {
        id: 'cp-2',
        date: '2026-12-02',
        updatedAt: '2026-12-02T12:00:00.000Z',
        source: 'auto',
        holdings: [{ holdingId: 'a', category: 'equity_funds', name: 'A', amountEur: 1200 }],
        totalEur: 1200,
      },
      {
        id: 'cp-3',
        date: '2026-12-03',
        updatedAt: '2026-12-03T12:00:00.000Z',
        source: 'auto',
        holdings: [{ holdingId: 'a', category: 'equity_funds', name: 'A', amountEur: 1500 }],
        totalEur: 1500,
      },
      {
        id: 'cp-4',
        date: '2026-12-13',
        updatedAt: '2026-12-13T12:00:00.000Z',
        source: 'auto',
        holdings: [{ holdingId: 'a', category: 'equity_funds', name: 'A', amountEur: 2000 }],
        totalEur: 2000,
      },
    ];

    expect(areCheckpointsConsecutive(cps, ['cp-1', 'cp-3'])).toBe(false);
    const badMerge = mergeConsecutiveCheckpoints(cps, ['cp-1', 'cp-3']);
    expect(badMerge.ok).toBe(false);

    const suggestions = findNearbyMergeCandidates(cps, 7);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].checkpointIds).toEqual(['cp-1', 'cp-2', 'cp-3']);

    const merged = mergeConsecutiveCheckpoints(cps, ['cp-1', 'cp-2', 'cp-3']);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;

    expect(merged.checkpoints).toHaveLength(2);
    expect(merged.checkpoint.date).toBe('2026-12-03');
    expect(merged.checkpoint.totalEur).toBe(1500);
    expect(merged.checkpoint.source).toBe('merged');

    const afterDelete = deleteCheckpoint(merged.checkpoints, merged.checkpoint.id);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].id).toBe('cp-4');
  });

  it('detecta correctamente cuando el último checkpoint tiene más de 3 meses de antigüedad', () => {
    const makeCp = (date: string): PortfolioCheckpoint => ({
      id: `cp-${date}`,
      date,
      updatedAt: `${date}T12:00:00.000Z`,
      source: 'manual',
      holdings: [{ holdingId: 'a', category: 'equity_funds', name: 'A', amountEur: 1000 }],
      totalEur: 1000,
    });

    // Exactamente 3 meses (14 sep -> 14 dic): aún en plazo
    const exact3m = evaluateCheckpointStaleness([makeCp('2026-09-14')], '2026-12-14');
    expect(exact3m.isStale).toBe(false);

    // 3 meses y 1 día (13 sep -> 14 dic): dispara aviso
    const over3m = evaluateCheckpointStaleness([makeCp('2026-09-13')], '2026-12-14');
    expect(over3m.isStale).toBe(true);
    expect(over3m.latestDate).toBe('2026-09-13');
    expect(over3m.daysOld).toBe(92);

    // Sin checkpoints: no molesta
    expect(evaluateCheckpointStaleness([], '2026-12-14').isStale).toBe(false);
  });
});

describe('timelineProjection (Pasado + Hoy + 50a Futuro)', () => {
  it('une checkpoints pasados con el presente y proyecta 50 años manteniendo orden y totales', () => {
    const currentHoldings: PortfolioHolding[] = [
      createHolding({
        id: 'low',
        name: 'Renta Fija 2%',
        category: 'fixed_income_funds',
        amountEur: 1000,
        expectedAnnualReturnPct: 2,
      }),
      createHolding({
        id: 'high',
        name: 'Bolsa 10%',
        category: 'equity_funds',
        amountEur: 2000,
        expectedAnnualReturnPct: 10,
      }),
    ];

    const checkpoints: PortfolioCheckpoint[] = [
      {
        id: 'cp-past-1',
        date: '2026-11-01',
        updatedAt: '2026-11-01T12:00:00.000Z',
        source: 'manual',
        holdings: [
          { holdingId: 'low', category: 'fixed_income_funds', name: 'Renta Fija 2%', amountEur: 500 },
          { holdingId: 'high', category: 'equity_funds', name: 'Bolsa 10%', amountEur: 1000 },
        ],
        totalEur: 1500,
      },
      {
        id: 'cp-past-2',
        date: '2026-12-01',
        updatedAt: '2026-12-01T12:00:00.000Z',
        source: 'auto',
        holdings: [
          { holdingId: 'low', category: 'fixed_income_funds', name: 'Renta Fija 2%', amountEur: 1000 },
          { holdingId: 'high', category: 'equity_funds', name: 'Bolsa 10%', amountEur: 1500 },
        ],
        totalEur: 2500,
      },
    ];

    const perfSummary = evaluatePortfolioHistoricalPerformance(
      currentHoldings,
      BASELINE_RETURNS_DATABASE,
      { startYear: 2020, endYear: 2025 },
      { applyFees: false, applyInflation: false },
    );

    const projection = buildContinuousTimelineProjection(
      checkpoints,
      perfSummary.items,
      new Set(['low', 'high']),
      { todayDateKey: '2026-12-13', horizonYears: 50 },
    );

    expect(projection.timeline).toHaveLength(53);
    expect(projection.pastCheckpointsCount).toBe(2);
    expect(projection.timeline[0].date).toBe('2026-11-01');
    expect(projection.timeline[2].isToday).toBe(true);
    expect(projection.timeline[2].date).toBe('2026-12-13');
    expect(projection.timeline[52].date).toBe('2076-12-13');

    expect(projection.assetSeries[0].holdingId).toBe('low');
    expect(projection.assetSeries[1].holdingId).toBe('high');

    expect(projection.totalPoints[0][1]).toBe(1500);
    expect(projection.totalPoints[1][1]).toBe(2500);
    expect(projection.totalPoints[2][1]).toBe(3000);
    expect(projection.todayTotalEur).toBe(3000);
    expect(projection.finalTotalEur).toBeGreaterThan(200000);
  });
});