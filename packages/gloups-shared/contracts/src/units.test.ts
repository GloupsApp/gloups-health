import { formatPortion, formatQuantity, isCountedUnit, quantityInUnit, quantityStep } from './units';

describe('quantityStep', () => {
  it('moves a counted unit one at a time', () => {
    expect(quantityStep(3, 'carreau', 1)).toBe(4);
    expect(quantityStep(3, 'carreau', -1)).toBe(2);
    expect(quantityStep(2, 'c. à s.', 1)).toBe(3);
  });

  it('never takes a counted unit below a half', () => {
    expect(quantityStep(0.5, 'tranche', -1)).toBe(0.5);
  });

  it('moves grams by a round step people would say', () => {
    expect(quantityStep(180, 'g', 1)).toBe(190);
    expect(quantityStep(30, 'g', -1)).toBe(25);
    expect(quantityStep(8, 'g', 1)).toBe(9);
  });
});

describe('formatQuantity', () => {
  it('pluralises a counted unit above two', () => {
    expect(formatQuantity(1, 'carreau')).toBe('1 carreau');
    expect(formatQuantity(3, 'carreau')).toBe('3 carreaux');
    expect(formatQuantity(1.5, 'tranche')).toBe('1,5 tranche');
  });

  it('leaves spoons, grams and millilitres alone', () => {
    expect(formatQuantity(2, 'c. à s.')).toBe('2 c. à s.');
    expect(formatQuantity(180, 'g')).toBe('180 g');
    expect(formatQuantity(250, 'ml')).toBe('250 ml');
  });
});

describe('isCountedUnit', () => {
  it('tells what is counted from what is weighed', () => {
    expect(isCountedUnit('carreau')).toBe(true);
    expect(isCountedUnit('c. à c.')).toBe(true);
    expect(isCountedUnit('g')).toBe(false);
  });
});

describe('formatPortion', () => {
  it('puts the weight beside a portion counted in pieces', () => {
    expect(formatPortion(2, 'pièce', 120)).toBe('2 pièces, 120 g');
    expect(formatPortion(1, 'tranche', 30)).toBe('1 tranche, 30 g');
    expect(formatPortion(3, 'c. à s.', 30)).toBe('3 c. à s., 30 g');
  });

  it('says it once when the unit is already a weight', () => {
    expect(formatPortion(150, 'g', 150)).toBe('150 g');
    expect(formatPortion(250, 'ml', 250)).toBe('250 ml');
  });

  it('says only what was counted when nothing weighed it', () => {
    expect(formatPortion(1, 'bol', null)).toBe('1 bol');
    expect(formatPortion(1, 'bol', 0)).toBe('1 bol');
  });
});

describe('quantityInUnit', () => {
  const piece = { quantity: 2, unit: 'pièce', grams: 120 };

  it('puts the weight there when the unit becomes a weight', () => {
    expect(quantityInUnit(piece, 'g')).toBe(120);
    expect(quantityInUnit({ quantity: 1, unit: 'bol', grams: 250 }, 'ml')).toBe(250);
  });

  it('keeps the number when nothing weighed the portion', () => {
    expect(quantityInUnit({ quantity: 2, unit: 'pièce', grams: null }, 'g')).toBe(2);
  });

  it('makes the whole weight one portion when leaving grams', () => {
    expect(quantityInUnit({ quantity: 120, unit: 'g', grams: 120 }, 'part')).toBe(1);
  });

  it('leaves a count alone between two counted units', () => {
    expect(quantityInUnit(piece, 'tranche')).toBe(2);
  });

  it('changes nothing when the unit does not change', () => {
    expect(quantityInUnit(piece, 'pièce')).toBe(2);
  });
});

describe('quantityStep by halves', () => {
  it('always goes down on minus and up on plus', () => {
    expect(quantityStep(0.5, 'c. à s.', -1)).toBe(0.5);
    expect(quantityStep(1, 'tranche', -1)).toBe(0.5);
    expect(quantityStep(1.5, 'pièce', -1)).toBe(1);
    expect(quantityStep(1.5, 'pièce', 1)).toBe(2);
    expect(quantityStep(0.5, 'pièce', 1)).toBe(1);
    expect(quantityStep(0.3, 'pièce', 1)).toBe(0.5);
    expect(quantityStep(2.4, 'part', -1)).toBe(2);
  });

  it('lands grams on the next round figure either way', () => {
    expect(quantityStep(48, 'g', 1)).toBe(50);
    expect(quantityStep(52, 'g', -1)).toBe(50);
  });
});
