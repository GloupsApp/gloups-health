import type { ShoppingItem } from '@gloups/contracts';
import { mergeLines } from './shopping-merge';

const item = (name: string, quantity: string | null, extra: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id: `${name}-${quantity}`,
  name,
  quantity,
  checked: false,
  plannedMealId: null,
  plannedDate: null,
  usedFor: null,
  batchId: null,
  alternative: null,
  ...extra,
});

describe('mergeLines', () => {
  it('adds up the same thing bought for several dishes', () => {
    const [line] = mergeLines(
      [
        item('Oignons', '2', { usedFor: 'Chili' }),
        item('oignon', '1', { usedFor: 'Curry' }),
      ],
      '2026-09-23',
    );
    expect(line.quantity).toBe('3');
    expect(line.usedFor).toBe('Chili, Curry');
    expect(line.ids).toHaveLength(2);
  });

  it('converts weights, and keeps what does not share a unit side by side', () => {
    expect(mergeLines([item('Riz', '300 g'), item('Riz', '0,8 kg')], '')[0].quantity).toBe('1,1 kg');
    expect(mergeLines([item('Tomates', '2'), item('Tomates', '400 g')], '')[0].quantity).toBe('2 + 400 g');
    expect(mergeLines([item('Filets de poulet', '2 filets'), item('Filets de poulet', '1 filet')], '')[0].quantity).toBe('3 filets');
  });

  it('is ticked only when every item behind it is', () => {
    const lines = mergeLines([item('Lait', '1 l', { checked: true }), item('Lait', '50 cl')], '');
    expect(lines[0].checked).toBe(false);
    expect(lines[0].quantity).toBe('50 cl');
  });
});
