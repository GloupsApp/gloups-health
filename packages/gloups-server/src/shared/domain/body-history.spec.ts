import { describe, expect, it } from 'bun:test';
import { adjustAt, weightAt } from './body-history';
import { dateAt } from './wall-clock';

const at = (day: number) => dateAt(Date.UTC(2026, 8, day, 12));

describe('weightAt', () => {
  const weights = [
    { measuredAt: at(1), kg: 80 },
    { measuredAt: at(10), kg: 78 },
    { measuredAt: at(20), kg: 76 },
  ];

  it('takes the last reading on or before the day', () => {
    expect(weightAt(weights, at(15))).toBe(78);
    expect(weightAt(weights, at(20))).toBe(76);
    expect(weightAt(weights, at(30))).toBe(76);
  });

  it('knows nothing before the first reading', () => {
    expect(weightAt(weights, at(0))).toBeNull();
    expect(weightAt([], at(5))).toBeNull();
  });
});

describe('adjustAt', () => {
  it('takes off what was added since, and puts back what was undone since', () => {
    const adjustments = [
      { createdAt: at(5), deltaKcal: -150, undoneAt: null },
      { createdAt: at(12), deltaKcal: -200, undoneAt: at(14) },
      { createdAt: at(19), deltaKcal: -150, undoneAt: null },
    ];
    // Today: -150 and -150 are on, the -200 was given back.
    expect(adjustAt(adjustments, at(25), -300)).toBe(-300);
    expect(adjustAt(adjustments, at(13), -300)).toBe(-350);
    expect(adjustAt(adjustments, at(10), -300)).toBe(-150);
    expect(adjustAt(adjustments, at(1), -300)).toBe(0);
  });
});
