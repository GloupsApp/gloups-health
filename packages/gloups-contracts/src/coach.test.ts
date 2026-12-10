import { parse } from './schema';
import { coachPlateSchema, plateDescription } from './coach';

describe('plateDescription', () => {
  it('reads the plate back as the sentence a typed meal would be', () => {
    const plate = parse(coachPlateSchema, {
      title: 'Ton dîner',
      items: [
        { name: 'patate douce rôtie', quantity: '250 g' },
        { name: 'feta', quantity: '30 g' },
      ],
      totalKcal: 520,
      proteinG: 40,
    });
    expect(plateDescription(plate)).toBe('250 g de patate douce rôtie, 30 g de feta');
  });
});
