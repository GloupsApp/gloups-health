import { describe, expect, it } from '@effect/vitest';

import { aisleFor, inPantry } from '../../src/rules/aisle.ts';

describe('aisleFor', () => {
  it.each([
    ['Tomates', 'produce'],
    ['Pommes de terre', 'produce'],
    ['Filets de poulet', 'meat'],
    ['Pavés de saumon', 'fish'],
    ['Œufs', 'dairy'],
    ['Crème fraîche épaisse', 'dairy'],
    ['Lait de coco', 'grocery'],
    ['Haricots rouges', 'grocery'],
    ['Haricots verts', 'produce'],
    ['Épinards surgelés', 'frozen'],
    ['Riz basmati', 'grocery'],
    ['Lardons fumés', 'deli'],
    ['Baguette', 'bakery'],
    ['Chocolat noir', 'sweet'],
    ['Eau pétillante', 'drinks'],
    ['Liquide vaisselle', 'household'],
    ['Filet de bar', 'fish'],
    ['Barre de céréales', 'sweet'],
    ["Jus d'orange", 'drinks'],
    ['Steaks hachés', 'meat'],
    ['Truc inconnu', 'other'],
  ])('%s goes to %s', (name, aisle) => {
    expect(aisleFor(name)).toBe(aisle);
  });
});

describe('inPantry', () => {
  it('covers a line starting with a pantry word, accents and case aside', () => {
    expect(inPantry('Riz basmati', ['riz'])).toBe(true);
    expect(inPantry("Huile d'olive", ['huile'])).toBe(true);
    expect(inPantry('Épices', ['epices'])).toBe(true);
  });

  it('does not match inside a word, nor on an empty pantry', () => {
    expect(inPantry('Chorizo', ['riz'])).toBe(false);
    expect(inPantry('Riz', [])).toBe(false);
  });
});

describe('aisleFor, whole words', () => {
  it.each([
    ['Noix de Saint-Jacques', 'fish'],
    ["Selle d'agneau", 'meat'],
    ['Soupe maison', 'other'],
    ['Sel fin', 'grocery'],
    ['Maïs doux', 'produce'],
    ['Noix', 'grocery'],
    ['Viande hachée', 'meat'],
    ['Haricots surgelés', 'frozen'],
  ])('%s goes to %s', (name, aisle) => {
    expect(aisleFor(name)).toBe(aisle);
  });
});

describe('aisleFor, in English', () => {
  it.each([
    ['Tomatoes', 'produce'],
    ['Potatoes', 'produce'],
    ['Chicken thighs', 'meat'],
    ['Salmon fillets', 'fish'],
    ['Eggs', 'dairy'],
    ['Sour cream', 'dairy'],
    ['Coconut milk', 'grocery'],
    ['Oat milk', 'grocery'],
    ['Kidney beans', 'grocery'],
    ['Green beans', 'produce'],
    ['Frozen spinach', 'frozen'],
    ['Ice cream', 'frozen'],
    ['Basmati rice', 'grocery'],
    ['Black pepper', 'grocery'],
    ['Red peppers', 'produce'],
    ['Smoked bacon', 'deli'],
    ['Sliced ham', 'deli'],
    ['Sourdough bread', 'bakery'],
    ['Breadcrumbs', 'grocery'],
    ['Dark chocolate', 'sweet'],
    ['Cereal bar', 'sweet'],
    ['Sea bass', 'fish'],
    ['Sparkling water', 'drinks'],
    ['Orange juice', 'drinks'],
    ['Red wine vinegar', 'grocery'],
    ['Dish soap', 'household'],
    ['Paper towels', 'household'],
    ['Strawberries', 'produce'],
    ['Mangoes', 'produce'],
    ['Eggplant', 'produce'],
    ["Lamb's lettuce", 'produce'],
    ['Ground beef', 'meat'],
    ['Peanut butter', 'grocery'],
    ['Greek yogurt', 'dairy'],
    ['Unknown thing', 'other'],
  ])('%s goes to %s', (name, aisle) => {
    expect(aisleFor(name, 'en')).toBe(aisle);
  });

  it('still reads a line written in French', () => {
    expect(aisleFor('Lait de coco', 'en')).toBe('grocery');
    expect(aisleFor('Baguette', 'en')).toBe('bakery');
  });
});

describe('aisleFor, French names the English words would move', () => {
  it.each([
    ['Pâte à tarte', 'other'],
    ['Pâte sablée pur beurre', 'dairy'],
    ['Fromage à pâte molle', 'dairy'],
    ['Pâté de foie de volaille', 'meat'],
    ['Corned-beef', 'other'],
    ['Salami pur porc', 'meat'],
    ['Prune', 'produce'],
    ['Porridge banane', 'produce'],
    ['Cake aux fruits', 'produce'],
    ['Milk-shake', 'other'],
    ['Chili con carne', 'other'],
    ['Haddock fumé', 'other'],
  ])('%s stays in %s', (name, aisle) => {
    expect(aisleFor(name)).toBe(aisle);
    expect(aisleFor(name, 'fr')).toBe(aisle);
  });
});

describe('inPantry, in English', () => {
  it('covers a line starting with a pantry word', () => {
    expect(inPantry('Olive oil', ['olive'])).toBe(true);
    expect(inPantry('Brown rice', ['rice'])).toBe(true);
    expect(inPantry('Licorice', ['rice'])).toBe(false);
  });
});
