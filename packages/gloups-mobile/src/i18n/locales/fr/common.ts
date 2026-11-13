import type { common as en } from "../en/common";
import type { Messages } from "../types";

export const common: Messages<typeof en> = {
  cancel: "Annuler",
  ok: "OK",
  close: "Fermer",
  done: "Terminé",
  save: "Enregistrer",
  retry: "Réessayer",
  later: "Plus tard",
  delete: "Supprimer",
  edit: "Modifier",
  back: "Retour",
  continue: "Continuer",
  openSettings: "Ouvrir les réglages",
  mealType: {
    breakfast: "Petit-déjeuner",
    lunch: "Déjeuner",
    dinner: "Dîner",
    snack: "Collation",
  },
};
