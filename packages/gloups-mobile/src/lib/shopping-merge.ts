import { normalise, type ShoppingItem } from '@gloups/contracts';
import { formatDecimal } from '@/i18n/format';

/** One line on the list, standing for every item of the same thing. */
export interface ShoppingLine {
  key: string;
  name: string;
  quantity: string | null;
  usedFor: string | null;
  alternative: string | null;
  /** Ticked only once every item behind it is. */
  checked: boolean;
  /** Needed for tonight's dinner. */
  tonight: boolean;
  ids: string[];
}

const QUANTITY = /^(\d+(?:[.,]\d+)?)\s*(kg|g|l|cl|ml)?\b\s*(.*)$/i;
const TO_BASE: Record<string, [string, number]> = {
  kg: ['g', 1000],
  g: ['g', 1],
  l: ['ml', 1000],
  cl: ['ml', 10],
  ml: ['ml', 1],
};

function format(value: number): string {
  return formatDecimal(Math.round(value * 10) / 10);
}

/**
 * "300 g" and "0,5 kg" add up to "800 g", "2 filets" and "1 filet" to "3
 * filets"; anything that does not share a unit is kept side by side.
 */
function addQuantities(quantities: string[]): string | null {
  if (quantities.length === 0) return null;
  if (quantities.length === 1) return quantities[0];

  const parsed = quantities.map((text) => QUANTITY.exec(text.trim()));
  if (parsed.every((match) => match !== null)) {
    const units = parsed.map((match) => {
      const unit = match![2]?.toLowerCase();
      return unit === undefined ? normalise(match![3]).replace(/s /g, ' ') : TO_BASE[unit][0];
    });
    if (units.every((unit) => unit === units[0])) {
      const total = parsed.reduce((sum, match) => {
        const unit = match![2]?.toLowerCase();
        const value = Number(match![1].replace(',', '.'));
        return sum + (unit === undefined ? value : value * TO_BASE[unit][1]);
      }, 0);
      const first = parsed[0]!;
      if (first[2] === undefined) return `${format(total)} ${first[3]}`.trim();
      const base = units[0];
      if (total >= 1000) return `${format(total / 1000)} ${base === 'g' ? 'kg' : 'l'}`;
      return `${format(total)} ${base}`;
    }
  }
  return quantities.join(' + ');
}

/** Singular and plural, case and accents aside: "Oignons" and "oignon" are one line. */
function keyOf(name: string): string {
  return normalise(name)
    .trim()
    .split(' ')
    .map((word) => word.replace(/[sx]$/, ''))
    .join(' ');
}

export function mergeLines(items: ShoppingItem[], today: string): ShoppingLine[] {
  const groups = new Map<string, ShoppingItem[]>();
  for (const item of items) {
    const key = keyOf(item.name);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }

  return [...groups].map(([key, group]) => {
    const waiting = group.filter((item) => !item.checked);
    const counted = waiting.length > 0 ? waiting : group;
    const uses = [...new Set(group.flatMap((item) => (item.usedFor === null ? [] : item.usedFor.split(', '))))];
    return {
      key,
      name: group[0].name,
      quantity: addQuantities(counted.flatMap((item) => (item.quantity === null ? [] : [item.quantity]))),
      usedFor: uses.length === 0 ? null : uses.join(', '),
      alternative: group.find((item) => item.alternative !== null)?.alternative ?? null,
      checked: waiting.length === 0,
      tonight: group.some((item) => item.plannedDate === today),
      ids: group.map((item) => item.id),
    };
  });
}
