import { describe, expect, it } from 'bun:test';
import { DEFAULT_KITCHEN } from '@gloups/domain/rules/kitchen';

import { batchMessage } from '../../src/plans/batch-prompt.ts';

const boxes = { boxes: 3, fridgeBoxes: 2, dishes: 2 };
const target = { kcalPerBox: 600, proteinPerBox: 35, carbPerBox: 60, fatPerBox: 20, fiberPerBox: 9 };

describe('batchMessage', () => {
  it('names each moment it fills boxes for in the words of today', () => {
    const message = batchMessage({
      cookDate: '2026-11-22',
      inBox: false,
      inspiration: null,
      kitchen: DEFAULT_KITCHEN,
      minutes: 90,
      moments: [
        { mealType: 'lunch', ...boxes, ...target },
        { mealType: 'dinner', ...boxes, ...target, dishes: 1 },
        { mealType: 'snack', ...boxes, ...target },
      ],
      people: 1,
      recentTitles: [],
    });
    const each =
      'Chaque boîte vise 600 calories, 35 g de protéines, 60 g de glucides, 20 g de lipides et au moins 9 g de fibres.';
    expect(message).toContain(`Boîtes à remplir:
- Déjeuners (lunch): 3 boîtes, dont 2 mangées dans les trois jours, en 2 plats. ${each}
- Dîners (dinner): 3 boîtes, dont 2 mangées dans les trois jours, en 1 plat. ${each}
- Desserts (snack): 3 boîtes, dont 2 mangées dans les trois jours, en 2 plats. ${each}
`);
  });
});
