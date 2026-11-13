import type { account as en } from "../en/account";
import type { Messages } from "../types";

export const account: Messages<typeof en> = {
  sex: {
    male: "Homme",
    female: "Femme",
  },
  measure: {
    height: "Taille",
    weight: "Poids",
  },
  dailyGoal: "Ton objectif du jour",
  targetWeight: "Poids visé",
  healthStore: {
    ios: "Santé",
    iosFull: "Apple Santé",
  },
  google: {
    continue: "Continuer avec Google",
  },
  forget: {
    network: "Pas de réseau, rien n'a été effacé.",
    server: "Le serveur n'a pas répondu, rien n'a été effacé.",
  },
  welcome: {
    title: "Photographie.\nC'est compté.",
    subtitle: "Une photo ou une phrase, et c'est dans ton journal.",
    sampleLabel:
      "Exemple : Poulet curry, 566 calories. Riz basmati 240 calories, poulet grillé 198 calories, sauce coco 128 calories.",
    sample: {
      title: "Poulet curry",
      items: "3 aliments",
      rice: "Riz basmati",
      chicken: "Poulet grillé",
      sauce: "Sauce coco",
    },
    start: "Commencer",
    haveAccount: "J'ai déjà un compte",
    footnote:
      "Avec Apple, Google ou ton adresse. Ton premier repas est noté en quinze secondes.",
  },
  signIn: {
    troubles: {
      wrong_password: "Adresse ou mot de passe incorrect.",
      address_taken: "Cette adresse a déjà un compte. Connecte-toi plutôt.",
      address_invalid: "Cette adresse ne semble pas valide.",
      password_too_short:
        "Choisis un mot de passe d’au moins {{min}} caractères.",
      password_too_long: "Ton mot de passe dépasse {{max}} caractères.",
      other_sign_in:
        "Cette adresse a déjà un compte avec un mot de passe. Connecte-toi avec lui.",
      too_many_tries:
        "Trop d’essais d’affilée. Attends une minute, puis réessaie.",
      refused: "La connexion n’a pas abouti. Réessaie dans un instant.",
      network: "Pas de réseau. Réessaie quand tu es connecté.",
    },
    emptyFields: "Écris ton adresse et ton mot de passe.",
    title: {
      signUp: "Ton compte",
      signIn: "Content de te revoir",
    },
    subtitle: {
      signUp: "Ton journal reste à toi, et te suit d’un téléphone à l’autre.",
      signIn: "Retrouve ton journal là où tu l’as laissé.",
    },
    orEmail: "ou avec ton adresse",
    email: "Adresse email",
    password: "Mot de passe",
    newPassword: "Mot de passe, {{min}} caractères ou plus",
    submit: {
      signUp: "Créer mon compte",
      signIn: "Me connecter",
    },
    switchMode: {
      signUp: "J’ai déjà un compte",
      signIn: "Créer un compte",
    },
  },
  consent: {
    points: {
      storage: "Elles sont stockées sur un serveur privé en France.",
      ai: "Tes photos de repas et tes messages au coach, avec le contexte utile (repas, poids, objectif, allergies), sont envoyés à Claude, un modèle d'IA exploité par Anthropic aux États-Unis. Anthropic ne s'en sert pas pour entraîner ses modèles.",
      neverSold:
        "Elles ne sont jamais vendues, ni utilisées pour la publicité.",
      withdraw:
        "Tu peux retirer ton accord à tout moment en effaçant tes données dans Réglages.",
    },
    saveFailed: {
      title: "Ton accord n’a pas été enregistré",
      body: "Réessaie dans un instant.",
    },
    refuse: {
      title: "Gloups ne peut pas fonctionner sans ton accord",
      body: "Tu peux effacer toutes tes données maintenant.",
      erase: "Tout effacer",
    },
    eraseFailed: {
      title: "Effacement impossible",
      body: "L'effacement s'est arrêté en route. Réessaie dans un instant.",
    },
    title: "Tes données de santé",
    intro:
      "Pour fonctionner, Gloups traite des données de santé: ton poids, ta taille, tes repas, et ce que tu autorises dans Santé. Il lui faut ton accord.",
    accept: "J'accepte",
    privacy: "Lire la politique de confidentialité",
    decline: "Refuser",
  },
  onboarding: {
    goals: {
      lose: { label: "Perdre du poids", detail: "Environ 0,5 kg par semaine" },
      maintain: { label: "Maintenir", detail: "Rester où tu es" },
      gain: {
        label: "Prendre du muscle",
        detail: "Surplus léger, protéines relevées",
      },
    },
    hints: {
      year: "Une année à partir de 1920.",
      adultsOnly: "Gloups est fait pour les adultes, à partir de {{age}} ans.",
      height: "Entre 100 et 250 cm.",
      weight: "Entre 30 et 400 kg.",
    },
    stepLabel: "Étape {{step}} sur {{total}}",
    stepCount: "{{step}} sur {{total}}",
    who: {
      title: "Qui es-tu ?",
      hint: "Pour estimer ce que ton corps dépense.",
      notExpecting: "Pas enceinte",
      expecting: "Enceinte ou allaitante",
      birthYear: "Année de naissance",
    },
    healthCard: {
      title: "Gloups peut lire ta taille et ton poids dans {{store}}",
      body: "Tu n'auras plus qu'à vérifier.",
      connect: "Connecter",
    },
    body: {
      title: "Ta morphologie",
      hint: "Modifiable dans les réglages.",
    },
    goal: {
      title: "Où tu veux aller ?",
      hint: "On en déduit ton objectif du jour.",
      expecting:
        "Pendant une grossesse ou un allaitement, Gloups ne calcule pas de déficit.",
      targetWeightKilos: "Poids visé en kilos",
      kiloLess: "Un kilo de moins",
      kiloMore: "Un kilo de plus",
      pace: "Rythme par semaine",
      rate: "{{rate}} kg",
      tooFast:
        "Trop rapide pour tenir. {{rate}} kg par semaine tiendrait mieux.",
      underFloor:
        "Sous {{floor}} kg, tu passerais sous le seuil de santé. Vise {{floor}} kg au moins.",
    },
    saveFailed: "Ton profil n'est pas parti. Vérifie ta connexion et réessaie.",
    dailyGoalWouldBe: "Ton objectif du jour serait",
    finish: "Terminer",
    inCentimeters: "{{label}} en centimètres",
    inKilos: "{{label}} en kilos",
  },
  paywall: {
    included: {
      photos: "Analyses photo illimitées",
      coach: "Demandes au coach illimitées",
    },
    reasons: {
      quota: {
        title: "Tes 3 analyses du jour sont utilisées",
        body: "Elles reviennent demain matin. Abonné, tu photographies sans compter.",
        closed: "Elles reviennent demain matin. L'illimité arrive bientôt.",
        stay: "Continuer avec 3 analyses par jour",
      },
      low: {
        title: "Plus qu'une analyse aujourd'hui",
        body: "Abonné, tu photographies sans compter.",
        closed:
          "Tes 3 analyses reviennent demain matin. L'illimité arrive bientôt.",
        stay: "Garder ma dernière analyse",
      },
      settings: {
        title: "Gloups illimité",
        body: "Gratuit, 3 analyses par jour. Abonné, tout est illimité.",
        closed: "Gratuit, 3 analyses par jour. L'illimité arrive bientôt.",
        stay: "Rester en gratuit",
      },
      coach: {
        title: "Ton coach, quand tu veux",
        body: "Tes demandes reviennent lundi. Abonné, tu lui écris quand tu veux.",
        closed: "Tes demandes reviennent lundi. L'illimité arrive bientôt.",
        stay: "Attendre lundi",
      },
    },
    notAvailable: "L'abonnement n'est pas encore disponible sur cette version.",
    restored: "Ton abonnement est de retour.",
    noneFound: "Aucun abonnement trouvé sur ton compte {{store}}.",
    unreachable: {
      googlePlay:
        "Impossible de joindre Google Play. Réessaie dans un instant.",
      appStore: "Impossible de joindre l'App Store. Réessaie dans un instant.",
    },
    purchasePending:
      "L'achat est passé. Il met un moment à arriver jusqu'à Gloups : rouvre cet écran dans une minute.",
    offerUnavailable: "L'offre n'est pas disponible pour le moment.",
    purchaseFailed: "L'achat n'a pas abouti. Rien ne t'a été facturé.",
    paid: {
      title: "Gloups illimité\nest à toi",
      body: "Analyses et coach sans limite. L'abonnement se gère dans ton compte {{store}}.",
      manage: "Gérer mon abonnement",
    },
    plan: "Gloups illimité",
    soon: "Bientôt",
    perMonth: "{{price}} / mois",
    alwaysFree:
      "Toujours gratuit : 3 analyses par jour, le scan, la saisie et tes courbes.",
    subscribe: "S'abonner",
    legal:
      "Abonnement mensuel, renouvelé automatiquement chaque mois tant que tu ne le résilies pas. Le paiement est débité sur ton compte {{store}} à la confirmation de l'achat. Pour résilier, va dans les réglages de ce compte au moins 24 heures avant la fin du mois en cours.",
    legalWithPrice:
      "Abonnement mensuel à {{price}}, renouvelé automatiquement chaque mois tant que tu ne le résilies pas. Le paiement est débité sur ton compte {{store}} à la confirmation de l'achat. Pour résilier, va dans les réglages de ce compte au moins 24 heures avant la fin du mois en cours.",
    links: {
      terms: "Conditions",
      privacy: "Confidentialité",
      restore: "Restaurer mes achats",
    },
  },
  agents: {
    scopes: {
      mealsRead: "Lire tes repas",
      mealsWrite: "Noter et corriger tes repas",
      bodyRead: "Lire ton poids",
      bodyWrite: "Noter une pesée",
      planRead: "Lire tes menus et tes courses",
      planWrite: "Changer tes menus et tes courses",
    },
    disconnectTitle: "Déconnecter {{name}} ?",
    disconnectBody: "Il perd tout de suite l’accès à ton Gloups.",
    disconnect: "Déconnecter",
    disconnectName: "Déconnecter {{name}}",
    failedTitle: "Pas déconnecté",
    failedBody:
      "{{name}} n’a pas pu être déconnecté. Réessaie dans un instant.",
    title: "Assistants connectés",
    intro:
      "Les assistants IA à qui tu as ouvert ton Gloups. Chacun ne voit que ce que tu as accepté, et jamais ton adresse e-mail.",
    loadFailed: "La liste n’a pas pu être chargée.",
    emptyTitle: "Aucun assistant pour l’instant",
    emptyBody:
      "Dans ton assistant, ajoute un connecteur avec cette adresse. Il t’enverra te connecter et choisir ce qu’il peut faire.",
    connectedOn: "connecté le {{date}}",
    footnote:
      "Ce que tu ouvres à un assistant part chez lui et chez le service d’IA qui le fait tourner, selon leurs propres conditions. Le déconnecter coupe son accès tout de suite.",
  },
  offline: {
    removeTitle: "Supprimer le catalogue ?",
    removeBody: "Il faudra le retélécharger pour scanner hors ligne.",
    title: "Scanner sans réseau",
    intro:
      "Le catalogue d'un pays tient sur ton téléphone. Une fois posé, un code-barres est lu instantanément, même au fond d'un magasin sans réseau.",
    catalog: "Catalogue {{country}}",
    downloading: "Téléchargement en cours",
    downloadingPercent: "Téléchargement {{percent}} %",
    installed: "{{products}} produits, posé le {{date}}",
    unavailable: "Indisponible pour le moment",
    available: "{{products}} produits, {{megabytes}} Mo",
    switchLabel: "Catalogue {{country}} sur le téléphone",
    update: "Mettre à jour · {{date}}",
    failed: "Le téléchargement n'a pas abouti. Rien n'a été gardé à moitié.",
    wifi: "À télécharger en wifi. Hors ligne, tu as les valeurs et la note.",
    countries: { fr: "France", us: "États-Unis" },
    countryTitle: "Pays",
    countryHint:
      "Un pays à la fois. Les produits gardent le nom qu'ils ont en rayon.",
    countryUnavailable:
      "Le catalogue {{country}} n'est pas encore prêt. Réessaie plus tard.",
    switchTitle: "Passer au catalogue {{country}} ?",
    switchBody:
      "{{megabytes}} Mo à télécharger. Il remplace le catalogue {{country}}.",
    switchConfirm: "Télécharger",
  },
  health: {
    rows: {
      activity: "Calories dépensées",
      weight: "Poids",
      steps: "Pas et séances",
    },
    title: "Santé compte pour toi",
    intro: "Bouger plus que d'habitude fait monter ton objectif du jour.",
    reading: "Lecture en cours...",
    syncNow: "Synchroniser maintenant",
    connect: "Connecter",
    reads: "Gloups lit",
    sources:
      "Garmin, Fitbit, Withings, Oura et Polar écrivent déjà dans {{store}}. Rien de plus à connecter.",
    status: {
      notConnected: "Pas encore connecté",
      upToDate: "À jour, rien de nouveau",
      daysOne: "{{count}} journée reprise",
      daysOther: "{{count}} journées reprises",
      denied: "Accès refusé, à rouvrir dans {{store}}",
      unavailable: "{{store}} n'est pas disponible sur cet appareil",
      failed: "La dernière lecture a échoué",
    },
  },
  favorites: {
    edit: "Retoucher",
    remove: "Retirer",
    editName: "Retoucher {{title}}",
    removeName: "Retirer {{title}} des favoris",
    rowShow: "{{title}}, {{kcal}} calories. Voir le détail",
    rowHide: "{{title}}, {{kcal}} calories. Masquer le détail",
    logName: "Noter {{title}} aujourd'hui",
    log: "Noter",
    logToday: "Noter aujourd'hui",
    removeTitle: "Retirer {{title}} ?",
    removeBody: "Tes repas déjà notés ne bougent pas.",
    notLoggedTitle: "Pas noté",
    notLoggedBody: "{{title}} n'a pas pu être noté. Réessaie dans un instant.",
    title: "Favoris",
    emptyTitle: "Pas encore de favori",
    emptyBody: "Touche l'étoile d'un repas ou d'un aliment pour le garder ici.",
    meals: "Repas",
    foods: "Aliments",
    itemsOne: "{{count}} aliment",
    itemsOther: "{{count}} aliments",
    swipeHint:
      "Balaie une ligne vers la gauche pour la retoucher ou la retirer.",
  },
  kitchen: {
    novelty: {
      classics: {
        label: "Les classiques",
        detail: "Des plats que tu connais, en plus léger",
      },
      new: {
        label: "Un peu de nouveauté",
        detail: "De temps en temps, une cuisine d'ailleurs",
      },
    },
    dislikes: "Ce que tu n'aimes pas",
    dislikesPlaceholder: "Coriandre, champignons, abats...",
    title: "Ta cuisine",
    intro:
      "Les idées, le batch cooking et le coach respectent tout ce qui est ici.",
    table: {
      title: "À table",
      footer:
        "Les quantités sont pour tout le monde, les calories restent les tiennes.",
    },
    householdOne: "{{count}} personne",
    householdOther: "{{count}} personnes",
    fewer: "Moins",
    more: "Plus",
    time: {
      title: "Le temps que tu veux y passer",
      footer: "Chaque recette s'y tient : sa durée, ses étapes, sa difficulté.",
    },
    dishes: "Tes plats",
    diet: "Ce que tu manges",
    allergies: {
      title: "Allergies et intolérances",
      footer: "Jamais dans une recette, sauce comprise.",
    },
    pantry: {
      title: "Toujours au placard",
      footer: "Jamais ajouté à la liste de courses. Touche pour le retirer.",
    },
    appliances: {
      title: "Tes appareils",
      footer:
        "Les recettes n'utilisent que ceux-là, et en profitent quand ça va plus vite.",
    },
  },
  profile: {
    breakfast: "Petit-déj",
    failed: "L'enregistrement n'a pas abouti. Vérifie tes valeurs et réessaie.",
    goals: {
      lose: "Perdre",
      maintain: "Maintenir",
      gain: "Prendre",
    },
    discard: {
      title: "Abandonner tes modifications ?",
      body: "Ce que tu as changé ne sera pas enregistré.",
      confirm: "Abandonner",
    },
    rates: {
      perWeek: "{{rate}} kg par semaine",
      byDate: "Le {{date}}",
      less: "{{kcal}} calories de moins par jour",
      lessShare:
        "{{kcal}} calories de moins par jour, {{percent}} % de ta dépense",
      more: "{{kcal}} calories de plus par jour",
      tooFast: "Trop rapide",
    },
    fix: {
      maintain: "Choisir de maintenir",
      aim: "Viser {{kg}} kg",
    },
    title: "Ton profil",
    goal: "Ton but",
    expecting:
      "Pendant une grossesse ou un allaitement, Gloups ne calcule pas de déficit. Choisis de maintenir.",
    stayAround: "Rester autour de",
    weighIn: "Ta pesée",
    targetWeightKilos: "Poids visé, en kilos",
    atThisPace: "À ce rythme",
    atYourPace: "À ton rythme actuel",
    pickTarget: "Choisis un poids visé",
    noDate: "Pas de date à ce rythme",
    floorWarning:
      "Sous {{floor}} kg, tu passerais sous le seuil de santé de ta taille.",
    floorFact: "Seuil de santé pour ta taille : {{floor}} kg.",
    pace: "Ton rythme",
    keepPace: "Si tu gardes ce rythme",
    maxPace:
      "Maximum tenable : {{rate}} kg par semaine. Au-delà, le poids revient vite.",
    you: "Toi",
    bodyA11y: {
      female: "{{sex}}, {{kg}} kilos, {{cm}} centimètres, née en {{year}}",
      male: "{{sex}}, {{kg}} kilos, {{cm}} centimètres, né en {{year}}",
    },
    pregnancy: "Grossesse ou allaitement",
    no: "Non",
    yes: "Oui",
    bornIn: {
      female: "Née en",
      male: "Né en",
    },
    weightFollows: "Ton poids suit ta balance dans Santé.",
    activity: "Ton activité",
    typicalDay: "Journée ordinaire",
    perDay: "{{kcal}} cal par jour",
    readFromHealth: "Lu dans Santé sur 14 jours. Rien à régler.",
    noWatch: "Sans montre, Gloups part d'une journée ordinaire.",
    typicalDayOnly: "Gloups part d'une journée ordinaire.",
    linkHealth: "Relier Santé",
    meals: "Tes repas",
    uncheckMeal: "Décoche un repas que tu sautes d'habitude.",
    minor: "Gloups calcule pour les adultes, à partir de 18 ans.",
    budget: {
      maintain: "Autant que ce que ton corps dépense",
      burn: "Ta dépense {{kcal}} cal",
      less: "moins {{kcal}} cal",
      more: "plus {{kcal}} cal",
      adjusted: ", ajustement compris",
    },
    inUnit: "{{label}}, en {{unit}}",
  },
};
