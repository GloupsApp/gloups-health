import type { Allergy, Appliance, CookingLevel, Diet } from '@gloups/contracts';

/** In the order a French kitchen would list them, the everyday ones first. */
export const APPLIANCES: { key: Appliance; label: string; detail: string; path: string }[] = [
  { key: 'oven', label: 'Four', detail: '', path: 'M4 4h16v16H4zM4 9h16M8 6.5h.01M11 6.5h.01M8 13h8v4H8z' },
  { key: 'hob', label: 'Plaques', detail: '', path: 'M3 5h18v14H3zM8.5 12a2.5 2.5 0 1 0 0-.01M15.5 12a2.5 2.5 0 1 0 0-.01' },
  { key: 'microwave', label: 'Micro-ondes', detail: '', path: 'M3 6h18v12H3zM16 6v12M5.5 9.5h8v5h-8zM18.5 10h.01M18.5 13h.01' },
  { key: 'airfryer', label: 'Airfryer', detail: '', path: 'M7 4h10a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2zM5 12h14M10 8h4M10 16h4' },
  { key: 'cookingRobot', label: 'Robot cuiseur', detail: 'Thermomix, Companion...', path: 'M8 9h8l-1 11H9zM6 9h12M10 4h4l1 5H9zM16 12h2.5a1.5 1.5 0 0 1 0 3H16' },
  { key: 'multicooker', label: 'Multicuiseur', detail: 'Cookeo, autocuiseur...', path: 'M4 11h16v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM6 11a6 6 0 0 1 12 0M12 5V3.5M2.5 12H4M20 12h1.5' },
  { key: 'steamer', label: 'Cuiseur vapeur', detail: '', path: 'M5 10h14v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM4 10h16M5 15h14M9 3c-1 1.5 1 2.5 0 4M13 3c-1 1.5 1 2.5 0 4' },
  { key: 'blender', label: 'Mixeur', detail: '', path: 'M7 3h10l-2 11H9zM9 14h6l1 7H8zM12 17.5h.01M9.5 7h5' },
  { key: 'slowCooker', label: 'Mijoteuse', detail: '', path: 'M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM3 10h18M9 7h6M12 5v2' },
];

export const APPLIANCE_LABEL = Object.fromEntries(
  APPLIANCES.map((one) => [one.key, one.label]),
) as Record<Appliance, string>;

/** How much cooking a recipe may ask for, as the person would say it. */
export const COOKING_LEVELS: { key: CookingLevel; label: string; detail: string }[] = [
  { key: 'express', label: 'Vite fait', detail: '15\u00a0min, 4 étapes au plus, rien de compliqué' },
  { key: 'easy', label: 'Tranquille', detail: '30\u00a0min, 5 étapes au plus' },
  { key: 'keen', label: 'Je prends mon temps', detail: "Jusqu'à 1\u00a0h, des recettes plus travaillées" },
];

export const DIETS: { key: Diet; label: string }[] = [
  { key: 'omnivore', label: 'De tout' },
  { key: 'flexitarian', label: 'Flexitarien' },
  { key: 'pescatarian', label: 'Pescétarien' },
  { key: 'vegetarian', label: 'Végétarien' },
  { key: 'vegan', label: 'Végan' },
  { key: 'halal', label: 'Halal' },
];

/** The most common first: gluten and lactose are what most people tick. */
export const ALLERGIES: { key: Allergy; label: string }[] = [
  { key: 'gluten', label: 'Gluten' },
  { key: 'lactose', label: 'Lactose' },
  { key: 'milk', label: 'Lait' },
  { key: 'eggs', label: 'Œufs' },
  { key: 'peanuts', label: 'Arachides' },
  { key: 'nuts', label: 'Fruits à coque' },
  { key: 'fish', label: 'Poisson' },
  { key: 'crustaceans', label: 'Crustacés' },
  { key: 'molluscs', label: 'Mollusques' },
  { key: 'soy', label: 'Soja' },
  { key: 'sesame', label: 'Sésame' },
  { key: 'celery', label: 'Céleri' },
  { key: 'mustard', label: 'Moutarde' },
  { key: 'sulphites', label: 'Sulfites' },
  { key: 'lupin', label: 'Lupin' },
];
