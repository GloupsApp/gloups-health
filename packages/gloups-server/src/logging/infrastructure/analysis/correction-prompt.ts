import type { Estimation } from '@gloups/contracts';
import { ESTIMATION_SYSTEM_PROMPT } from './prompt';

export const CORRECTION_SYSTEM_PROMPT = `${ESTIMATION_SYSTEM_PROMPT}

On te donne une estimation précédente et ce que la personne dit pour la corriger. Renvoie l'estimation entière corrigée, pas seulement la différence.

Ne change que ce que la correction implique. Si elle porte sur la portion, garde les mêmes aliments et ajuste les quantités. Si elle retire un aliment, retire sa ligne. Si elle en ajoute un, ajoute une ligne sans toucher aux autres. La personne connaît son assiette mieux que la photo: fais-lui confiance.

Une correction précise fait baisser uncertainty, parce que la principale inconnue vient d'être levée.`;

export function buildCorrectionMessage(input: {
  previous: Estimation;
  correction: string;
  eatenAtLabel: string;
  /** Set when the photo of the meal travels with the message. */
  photo?: boolean;
}): string {
  // Last, so the start of the message stays the same with or without a photo.
  const photo =
    input.photo === true
      ? '\n\nLa photo du repas est jointe: regarde-la pour ce que la correction ajoute, retire ou renomme.'
      : '';

  return `Heure du repas: ${input.eatenAtLabel}

Estimation précédente:
${JSON.stringify(input.previous, null, 2)}

Ce que la personne corrige: ${input.correction}${photo}`;
}
