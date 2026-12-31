import { describe, expect, it } from 'bun:test';
import { matchingHabits, type PastMeal } from '@gloups/domain/rules/habits';
import { learnedPortions, type PortionFix } from '@gloups/domain/rules/portions';

import { localMoment } from '../../src/meals/clock.ts';
import { describeHabits } from '../../src/meals/habits.ts';
import { photoMessage } from '../../src/meals/photo-prompt.ts';
import { describePortions } from '../../src/meals/portions.ts';
import { textAbout, usualText } from '../../src/meals/record.ts';

const line = (name: string, kcal: number) => ({
  name,
  quantity: 20,
  unit: 'g',
  kcal,
  proteinG: 2,
  carbG: 16,
  fatG: 1,
  fiberG: 1.5,
});
const chocolate: PastMeal = {
  title: 'Chocolat chaud au lait demi-écrémé',
  items: [line('Chocolat en poudre', 78), line('Lait demi-écrémé', 110)],
};
const fix = (saidQuantity: number, realQuantity: number): PortionFix => ({
  name: 'Patate douce',
  unit: 'g',
  saidQuantity,
  realQuantity,
});

describe('the hour of a meal', () => {
  it('is the one on the person’s clock', () => {
    const at = Date.UTC(2026, 10, 18, 11, 10);
    expect(localMoment(at, 'Europe/Paris')).toBe('mercredi 18 novembre à 12:10');
    expect(localMoment(at, 'America/Montreal')).toBe('mercredi 18 novembre à 06:10');
  });
});

describe('habits', () => {
  it('are told line by line, with the values already accepted', () => {
    const text = describeHabits(matchingHabits([chocolate, chocolate], 'chocolat chaud'));
    expect(text).toBe(
      '- Chocolat chaud au lait demi-écrémé (2 fois):\n' +
        '  - Chocolat en poudre: 20 g, 78 kcal, 2 g de protéines, 16 g de glucides, 1 g de lipides, 1.5 g de fibres\n' +
        '  - Lait demi-écrémé: 20 g, 110 kcal, 2 g de protéines, 16 g de glucides, 1 g de lipides, 1.5 g de fibres',
    );
  });
});

describe('portions', () => {
  it('are told with what the model gets wrong, in its own numbers', () => {
    expect(describePortions(learnedPortions([fix(200, 150), fix(200, 150), fix(180, 150)]))).toBe(
      "- Patate douce: 150 g chez elle, tu la surestimes d'environ 33 % (rectifié 3 fois)",
    );
    expect(describePortions(learnedPortions([fix(100, 150), fix(100, 150)]))).toBe(
      "- Patate douce: 150 g chez elle, tu la sous-estimes d'environ 49 %",
    );
  });

  it('say nothing of a drift when the figures agree', () => {
    expect(describePortions(learnedPortions([fix(155, 150), fix(150, 150)]))).toBe('- Patate douce: 150 g chez elle');
  });
});

describe('a person’s record', () => {
  const porridge: PastMeal = { title: 'Porridge', items: [line("Flocons d'avoine", 184)] };
  const record = {
    timeZone: 'Europe/Paris',
    corrections: ['moins de riz'],
    meals: [porridge, chocolate, porridge],
    fixes: [fix(200, 150), fix(200, 150)],
  };

  it('brings the habits a sentence points at', () => {
    const { habits } = textAbout({ record, text: 'un chocolat chaud' });
    expect(habits).toStartWith('- Chocolat chaud');
    expect(habits).not.toContain('Porridge');
  });

  it('brings the usual plates when nothing was named', () => {
    const { habits } = usualText(record);
    expect(habits).toStartWith('- Porridge (2 fois)');
    expect(habits).not.toContain('Chocolat');
  });

  it('brings what was put right either way', () => {
    for (const personal of [usualText(record), textAbout({ record, text: 'du riz' })]) {
      expect(personal.corrections).toEqual(['moins de riz']);
      expect(personal.portions).toStartWith('- Patate douce: 150 g');
    }
  });
});

describe('the message that goes with a photo', () => {
  const plate = { eatenAt: 'mardi 19h40', personal: { corrections: [], habits: '', portions: '' } };

  it('hands a plate-distance depth reading to the model as the scale', () => {
    expect(photoMessage({ ...plate, depth: { distanceCm: 33, frameWidthCm: 34.6 } })).toContain('image large de 35 cm');
    expect(photoMessage({ ...plate, depth: { distanceCm: 80, frameWidthCm: 100 } })).toContain('capteur');
  });

  it('keeps a reading from across the room away from the model', () => {
    expect(photoMessage({ ...plate, depth: { distanceCm: 80.1, frameWidthCm: 34 } })).not.toContain('capteur');
    expect(photoMessage({ ...plate, depth: { distanceCm: 33, frameWidthCm: 100.1 } })).not.toContain('capteur');
  });

  it('hands the note over as a complement to the photo, not as the meal', () => {
    const message = photoMessage({ ...plate, note: 'avec du parmesan' });
    expect(message).toContain('avec du parmesan');
    expect(message).toContain('la photo reste ta source');
    expect(photoMessage({ ...plate, note: '' })).toBe(photoMessage(plate));
  });
});
