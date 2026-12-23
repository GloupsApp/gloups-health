import type { Estimation } from '@gloups/domain/Ai/Estimation';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { ESTIMATION_SYSTEM_PROMPT } from './prompt.ts';

export const CORRECTION_SYSTEM_PROMPT = `${ESTIMATION_SYSTEM_PROMPT}

On te donne une estimation précédente et ce que la personne dit pour la corriger. Renvoie l'estimation entière corrigée, pas seulement la différence.

Ne change que ce que la correction implique. Si elle porte sur la portion, garde les mêmes aliments et ajuste les quantités. Si elle retire un aliment, retire sa ligne. Si elle en ajoute un, ajoute une ligne sans toucher aux autres. La personne connaît son assiette mieux que la photo: fais-lui confiance.

Une correction précise fait baisser uncertainty, parce que la principale inconnue vient d'être levée.`;

/** Not through the schema of an answer: a meal logged long ago may be outside its limits. */
const encodeIndented = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown, { space: 2 }));

export function correctionMessage(asked: {
  readonly previous: Estimation;
  readonly correction: string;
  /** The hour as the person reads it on their own clock, never as UTC. */
  readonly eatenAt: string;
  /** Whether the photo of the meal travels with the message. */
  readonly photo: boolean;
}): string {
  // Last, so the start of the message stays the same with or without a photo.
  const photo = asked.photo
    ? '\n\nLa photo du repas est jointe: regarde-la pour ce que la correction ajoute, retire ou renomme.'
    : '';
  return `Heure du repas: ${asked.eatenAt}

Estimation précédente:
${Result.getOrThrow(encodeIndented(asked.previous))}

Ce que la personne corrige: ${asked.correction}${photo}`;
}
