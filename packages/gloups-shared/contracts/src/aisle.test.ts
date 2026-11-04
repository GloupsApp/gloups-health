import { aisleFor, inPantry } from './aisle';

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
