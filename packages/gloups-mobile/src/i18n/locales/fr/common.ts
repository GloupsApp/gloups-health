import type { common as en } from "../en/common";
import type { Messages } from "../types";

export const common: Messages<typeof en> = {
  back: "Retour",
  cancel: "Annuler",
  close: "Fermer",
  continue: "Continuer",
  delete: "Supprimer",
  done: "Terminé",
  edit: "Modifier",
  later: "Plus tard",
  mealType: {
    breakfast: "Petit-déjeuner",
    dinner: "Dîner",
    lunch: "Déjeuner",
    snack: "Collation",
  },
  ok: "OK",
  openSettings: "Ouvrir les réglages",
  retry: "Réessayer",
  save: "Enregistrer",
  /** In place of a screen that failed. */
  unavailable: "Cet écran n’a pas pu s’afficher. Réessaie dans un instant.",
  usedUp:
    "L’IA gratuite était épuisée. Elle revient sous 24 heures environ, et tu peux réessayer à tout moment. Rien n’a été décompté.",
};
