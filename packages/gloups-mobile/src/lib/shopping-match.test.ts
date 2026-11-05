import { matchingItem } from './shopping-match';
import type { ShoppingItem } from '@gloups/contracts';

const item = (name: string, checked = false): ShoppingItem => ({
  id: name,
  name,
  quantity: null,
  checked,
  plannedMealId: null,
  plannedDate: null,
  usedFor: null,
  batchId: null,
  alternative: null,
});

describe('matchingItem', () => {
  const list = [item('Cabillaud'), item('Riz basmati'), item('Haricots verts surgelés')];

  it('finds the line a packaged product answers', () => {
    expect(matchingItem('Filet de cabillaud MSC 2x130g', list)?.name).toBe('Cabillaud');
    expect(matchingItem('Riz basmati Taureau Ailé 1kg', list)?.name).toBe('Riz basmati');
  });

  it('ignores accents and case', () => {
    expect(matchingItem('HARICOTS VERTS EXTRA-FINS SURGELÉS', list)?.name).toBe(
      'Haricots verts surgelés',
    );
  });

  it('says nothing when the product is not on the list', () => {
    expect(matchingItem('Muesli chocolat noisette', list)).toBeNull();
  });

  it('leaves out what is already ticked', () => {
    expect(matchingItem('Filet de cabillaud', [item('Cabillaud', true)])).toBeNull();
  });

  it('does not match on a word that means nothing', () => {
    expect(matchingItem('Yaourt nature bio', [item('Filet de poulet')])).toBeNull();
  });
});
