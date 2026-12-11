import { describe, expect, it } from 'bun:test';
import { dateAt } from '../../shared/domain/wall-clock';
import { weightsToWrite } from './health';

const at = (hour: number) => dateAt(Date.UTC(2026, 8, 10, hour));
const reading = (hour: number, kg: number) => ({ measuredAt: at(hour), kg });

describe('weightsToWrite', () => {
  it('writes a reading it has never seen', () => {
    expect(weightsToWrite([reading(8, 80)], [], [])).toEqual({ writes: [reading(8, 80)], skipped: 0 });
  });

  it('never overrules a reading the person typed or put right', () => {
    const stored = [{ measuredAt: at(8), kg: 79, source: 'manual' as const }];

    expect(weightsToWrite([reading(8, 80)], stored, [])).toEqual({ writes: [], skipped: 1 });
  });

  it('never brings back a reading the person deleted', () => {
    expect(weightsToWrite([reading(8, 80)], [], [at(8)])).toEqual({ writes: [], skipped: 1 });
  });

  it('updates a synced reading that changed', () => {
    const stored = [{ measuredAt: at(8), kg: 79, source: 'health' as const }];

    expect(weightsToWrite([reading(8, 80)], stored, []).writes).toEqual([reading(8, 80)]);
  });

  it('writes nothing for a synced reading that did not change, without counting it skipped', () => {
    const stored = [{ measuredAt: at(8), kg: 80, source: 'health' as const }];

    expect(weightsToWrite([reading(8, 80)], stored, [])).toEqual({ writes: [], skipped: 0 });
  });

  it('keeps the first of two new readings at the same instant', () => {
    expect(weightsToWrite([reading(8, 80), reading(8, 81)], [], []).writes).toEqual([reading(8, 80)]);
  });
});
