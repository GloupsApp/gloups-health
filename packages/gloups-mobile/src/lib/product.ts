import { streamPath } from '@/api/client';
import type { ProductScore } from '@gloups/contracts';
import type { Theme } from '@/theme/tokens';

const BAND_LABEL: Record<ProductScore['band'], string> = {
  excellent: 'Excellent',
  good: 'Bon',
  poor: 'Médiocre',
  bad: 'Mauvais',
};

/** Where to fetch a product's packaging shot: our copy, never theirs. */
export function productImage(product: { barcode: string; imageUrl: string | null }): string | null {
  return product.imageUrl ? streamPath(`/catalog/image/${product.barcode}`) : null;
}

export function bandLabel(band: ProductScore['band']): string {
  return BAND_LABEL[band];
}

/** The band as a fill or a ring. Text on it takes theme.color.onBand. */
export function bandColor(band: ProductScore['band'], theme: Theme): string {
  if (band === 'excellent' || band === 'good') return theme.color.positive;
  return band === 'poor' ? theme.color.accent : theme.color.danger;
}

/** The band as text on a card or surface. */
export function bandText(band: ProductScore['band'], theme: Theme): string {
  if (band === 'excellent' || band === 'good') return theme.color.positiveText;
  return band === 'poor' ? theme.color.accentText : theme.color.danger;
}

/** What the letter means in a sentence, since the letter alone teaches nobody. */
export function nutriscoreMeaning(grade: string): string {
  switch (grade) {
    case 'a':
      return 'La meilleure des cinq notes nutritionnelles.';
    case 'b':
      return 'Bonne qualité nutritionnelle.';
    case 'c':
      return 'Qualité nutritionnelle moyenne.';
    case 'd':
      return 'Qualité nutritionnelle faible.';
    default:
      return 'La plus basse des cinq notes nutritionnelles.';
  }
}

export function novaMeaning(group: number): string {
  switch (group) {
    case 1:
      return 'Aliment brut ou peu transformé.';
    case 2:
      return 'Ingrédient culinaire, comme une huile ou du sucre.';
    case 3:
      return 'Aliment transformé, recette de cuisine industrielle.';
    default:
      return 'Ultra-transformé, le plus éloigné de la cuisine.';
  }
}
