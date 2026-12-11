import { Array as Arr } from 'effect';
import { pipe } from 'effect/Function';
import { ESTIMATION_SYSTEM_PROMPT } from './prompt';

export const PHOTO_SYSTEM_PROMPT = `${ESTIMATION_SYSTEM_PROMPT}

Ici tu travailles depuis une photo, et les portions par défaut données plus haut ne s'appliquent pas: elles servent quand rien n'est décrit, or ici tout est sous tes yeux. Estime chaque quantité d'après ce qui est réellement visible dans l'image, jamais d'après une portion standard. Une assiette à moitié vide est une demi-portion, un tas généreux en est une et demie.

Deux choses avant de compter quoi que ce soit.

D'abord l'échelle. Choisis ce qui te la donne et écris-le dans le champ scale, en quelques mots: "assiette de 26 cm", "fourchette de 20 cm", "canette de 33 cl", "main". Une assiette standard fait 26 cm, une assiette à dessert 21 cm, une fourchette 20 cm, une canette 33 cl. Toutes les quantités qui suivent en découlent: pose la référence, mesure ensuite. Juge le volume et non la surface, un tas de riz haut contient le double d'un tas étalé de même diamètre.

Ensuite la matière grasse de cuisson. Dès que le plat est poêlé, sauté, rôti, doré ou gratiné, ajoute-la comme une ligne à part même si elle ne se voit pas: c'est ce qu'une photo cache le mieux et ce qui manque le plus souvent. Une omelette ou des œufs au plat portent 8 g, une poêlée de légumes 10 g, un poisson doré 10 g, des légumes rôtis au four 10 g. Une sauce brillante est plus grasse qu'une sauce mate. Ne l'ajoute pas pour un plat cru, bouilli ou vapeur.

Quand l'assiette est prise de loin ou de biais, monte uncertainty plutôt que de deviner une portion précise.

Quand tu donnes un ciqualCode, laisse kcal, proteinG, carbG, fatG, fiberG et alcoholG à null: ils sont calculés depuis la table et les grammes, et les écrire ne ferait que ralentir la réponse. Ne les remplis que quand ciqualCode est null. Les alternatives gardent toujours leurs propres valeurs complètes.`;

const MAX_PLATE_DISTANCE_CM = 80;
const MAX_FRAME_WIDTH_CM = 100;

export function buildPhotoMessage(input: {
  /** The hour as the person reads it on their own clock, never as UTC. */
  eatenAtLabel: string;
  note?: string;
  depth?: { distanceCm: number; frameWidthCm: number };
  recentCorrections: string[];
  habits: string;
  portions: string;
}): string {
  // The note fills in what a picture cannot show; it never stands for the whole plate.
  const note =
    input.note !== undefined && input.note !== ''
      ? `\n\nCe que la personne précise, en plus de la photo: ${input.note}\nC'est un complément, la photo reste ta source. Sers-t'en pour ce que l'image ne dit pas (une quantité, un ingrédient caché, une cuisson, une sauce) ou pour corriger ce qu'elle montre mal, et garde tout ce qui est visible même si la précision n'en parle pas.`
      : '';

  // A plate is shot from a forearm away: a reading past that is the sensor seeing the room,
  // and handed over as a measurement it would scale every portion by the room.
  const measured =
    input.depth !== undefined &&
    input.depth.distanceCm <= MAX_PLATE_DISTANCE_CM &&
    input.depth.frameWidthCm <= MAX_FRAME_WIDTH_CM
      ? input.depth
      : undefined;

  // A measurement rather than a guess: the sensor says how wide the frame is
  // at the plate, so a plate that fills four fifths of it has a known size.
  const depth =
    measured !== undefined
      ? `\n\nMesure du capteur de profondeur: la photo a été prise à ${Math.round(measured.distanceCm)} cm, et la largeur de l'image au niveau de l'assiette est de ${Math.round(measured.frameWidthCm)} cm. C'est une mesure, pas une estimation: c'est ta référence d'échelle avant toute autre, et scale doit le dire ("capteur: image large de ${Math.round(measured.frameWidthCm)} cm").`
      : '';

  // The same lines the typed path gets. A photo names nothing, so these are
  // the plates that come back most often: the usual assiette is more likely
  // than a fresh guess at the same assiette.
  const habits =
    input.habits === ''
      ? ''
      : `\n\nCe que cette personne mange d'habitude, avec les valeurs qu'elle a déjà acceptées. Si l'assiette est l'une d'elles, reprends ses lignes plutôt que de réestimer:\n${input.habits}`;

  // Portions she has put right by hand, more than once, on the same food. A
  // photo is judged against a reference; these are the references that came
  // from her kitchen rather than from an average.
  const portions =
    input.portions === ''
      ? ''
      : `\n\nCe qu'elle sert vraiment, d'après ses propres rectifications. Sers-toi de ces quantités plutôt que des portions par défaut:\n${input.portions}`;

  const corrections =
    input.recentCorrections.length > 0
      ? `\n\nCorrections récentes de cette personne, à prendre en compte:\n${pipe(
          input.recentCorrections,
          Arr.map((correction) => `- ${correction}`),
          Arr.join('\n'),
        )}`
      : '';

  return `Heure du repas: ${input.eatenAtLabel}\n\nEstime ce repas depuis la photo.${note}${depth}${habits}${portions}${corrections}`;
}
