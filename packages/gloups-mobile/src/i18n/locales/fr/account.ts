import type { account as en } from "../en/account";
import type { Messages } from "../types";

export const account: Messages<typeof en> = {
  agents: {
    connectedOn: "connecté le {{date}}",
    disconnect: "Déconnecter",
    disconnectBody: "Il perd tout de suite l’accès à ton Gloups.",
    disconnectName: "Déconnecter {{name}}",
    disconnectTitle: "Déconnecter {{name}} ?",
    emptyBody:
      "Dans ton assistant, ajoute un connecteur avec cette adresse. Il t’enverra te connecter et choisir ce qu’il peut faire.",
    emptyTitle: "Aucun assistant pour l’instant",
    failedBody:
      "{{name}} n’a pas pu être déconnecté. Réessaie dans un instant.",
    failedTitle: "Pas déconnecté",
    footnote:
      "Ce que tu ouvres à un assistant part chez lui et chez le service d’IA qui le fait tourner, selon leurs propres conditions. Le déconnecter coupe son accès tout de suite.",
    intro:
      "Les assistants IA à qui tu as ouvert ton Gloups. Chacun ne voit que ce que tu as accepté, et jamais ton adresse e-mail.",
    loadFailed: "La liste n’a pas pu être chargée.",
    scopes: {
      bodyRead: "Lire ton poids",
      bodyWrite: "Noter une pesée",
      mealsRead: "Lire tes repas",
      mealsWrite: "Noter et corriger tes repas",
      planRead: "Lire tes menus et tes courses",
      planWrite: "Changer tes menus et tes courses",
    },
    title: "Assistants connectés",
  },
  consent: {
    accept: "J'accepte",
    decline: "Refuser",
    eraseFailed: {
      body: "L'effacement s'est arrêté en route. Réessaie dans un instant.",
      title: "Effacement impossible",
    },
    intro: {
      android:
        "Pour fonctionner, Gloups traite des données de santé : ton poids, ta taille et tes repas. Il lui faut ton accord.",
      ios: "Pour fonctionner, Gloups traite des données de santé : ton poids, ta taille, tes repas, et ce que tu autorises dans Santé. Il lui faut ton accord.",
    },
    points: {
      ai: "Tes photos de repas, les repas et les corrections que tu décris, tes messages au coach et ce que tu demandes à la cuisine (idées, semaines, sessions de batch cooking), avec le contexte utile (repas, poids, objectif, allergies), sont envoyés à Gemma, un modèle d'IA exploité par Cloudflare sur son réseau mondial, qui peut se trouver hors de l'Union européenne. Cloudflare ne s'en sert pas pour entraîner des modèles d'IA.",
      neverSold:
        "Elles ne sont jamais vendues, ni utilisées pour la publicité.",
      storage: "Elles sont stockées dans l’Union européenne.",
      withdraw:
        "Tu peux retirer ton accord à tout moment en effaçant tes données dans Réglages.",
    },
    privacy: "Lire la politique de confidentialité",
    refuse: {
      body: "Tu peux effacer toutes tes données maintenant.",
      erase: "Tout effacer",
      title: "Gloups ne peut pas fonctionner sans ton accord",
    },
    saveFailed: {
      body: "Réessaie dans un instant.",
      title: "Ton accord n’a pas été enregistré",
    },
    title: "Tes données de santé",
  },
  dailyGoal: "Ton objectif du jour",
  favorites: {
    edit: "Retoucher",
    editName: "Retoucher {{title}}",
    emptyBody: "Touche l'étoile d'un repas ou d'un aliment pour le garder ici.",
    emptyTitle: "Pas encore de favori",
    foods: "Aliments",
    itemsOne: "{{count}} aliment",
    itemsOther: "{{count}} aliments",
    log: "Noter",
    logName: "Noter {{title}} aujourd'hui",
    logToday: "Noter aujourd'hui",
    meals: "Repas",
    notLoggedBody: "{{title}} n'a pas pu être noté. Réessaie dans un instant.",
    notLoggedTitle: "Pas noté",
    remove: "Retirer",
    removeBody: "Tes repas déjà notés ne bougent pas.",
    removeName: "Retirer {{title}} des favoris",
    removeTitle: "Retirer {{title}} ?",
    rowHide: "{{title}}, {{kcal}} calories. Masquer le détail",
    rowShow: "{{title}}, {{kcal}} calories. Voir le détail",
    swipeHint:
      "Balaie une ligne vers la gauche pour la retoucher ou la retirer.",
    title: "Favoris",
  },
  forget: {
    network: "Pas de réseau, rien n'a été effacé.",
    server: "Le serveur n'a pas répondu, rien n'a été effacé.",
  },
  google: {
    continue: "Continuer avec Google",
  },
  health: {
    connect: "Connecter",
    intro: "Bouger plus que d'habitude fait monter ton objectif du jour.",
    reading: "Lecture en cours...",
    reads: "Gloups lit",
    nothing:
      "Rien n'est arrivé ? Vérifie ce que Gloups peut lire dans l'app Santé.",
    rows: {
      activity: "Calories dépensées",
      steps: "Pas et séances",
      weight: "Poids",
    },
    sources:
      "Garmin, Fitbit, Withings, Oura et Polar écrivent déjà dans {{store}}. Rien de plus à connecter.",
    status: {
      daysOne: "{{count}} journée reprise",
      daysOther: "{{count}} journées reprises",
      denied: "Accès refusé, à rouvrir dans {{store}}",
      failed: "La dernière lecture a échoué",
      notConnected: "Pas encore connecté",
      unavailable: "{{store}} n'est pas disponible sur cet appareil",
      upToDate: "À jour, rien de nouveau",
    },
    syncNow: "Synchroniser maintenant",
    title: "Santé compte pour toi",
  },
  healthStore: {
    ios: "Santé",
    iosFull: "Apple Santé",
  },
  kitchen: {
    allergies: {
      footer: "Jamais dans une recette, sauce comprise.",
      title: "Allergies et intolérances",
    },
    appliances: {
      footer:
        "Les recettes n'utilisent que ceux-là, et en profitent quand ça va plus vite.",
      title: "Tes appareils",
    },
    diet: "Ce que tu manges",
    dishes: "Tes plats",
    dislikes: "Ce que tu n'aimes pas",
    dislikesPlaceholder: "Coriandre, champignons, abats...",
    failed:
      "Ta cuisine n’a pas été enregistrée. Vérifie ta connexion et réessaie.",
    fewer: "Moins",
    householdOne: "{{count}} personne",
    householdOther: "{{count}} personnes",
    intro:
      "Les idées, le batch cooking et le coach respectent tout ce qui est ici.",
    more: "Plus",
    novelty: {
      classics: {
        detail: "Des plats que tu connais, en plus léger",
        label: "Les classiques",
      },
      new: {
        detail: "De temps en temps, une cuisine d'ailleurs",
        label: "Un peu de nouveauté",
      },
    },
    pantry: {
      footer: "Jamais ajouté à la liste de courses. Touche pour le retirer.",
      title: "Toujours au placard",
    },
    table: {
      footer:
        "Les quantités sont pour tout le monde, les calories restent les tiennes.",
      title: "À table",
    },
    time: {
      footer: "Chaque recette s'y tient : sa durée, ses étapes, sa difficulté.",
      title: "Le temps que tu veux y passer",
    },
    title: "Ta cuisine",
  },
  measure: {
    height: "Taille",
    weight: "Poids",
  },
  offline: {
    available: "{{products}} produits, {{megabytes}} Mo",
    catalog: "Catalogue {{country}}",
    countries: { fr: "France", us: "États-Unis" },
    countryHint:
      "Un pays à la fois. Les produits gardent le nom qu'ils ont en rayon.",
    countryTitle: "Pays",
    countryUnavailable:
      "Le catalogue {{country}} n'est pas encore prêt. Réessaie plus tard.",
    downloading: "Téléchargement en cours",
    downloadingPercent: "Téléchargement {{percent}} %",
    failed: "Le téléchargement n'a pas abouti. Rien n'a été gardé à moitié.",
    installed: "{{products}} produits, posé le {{date}}",
    intro:
      "Le catalogue d'un pays tient sur ton téléphone. Une fois posé, un code-barres est lu instantanément, même au fond d'un magasin sans réseau.",
    removeBody: "Il faudra le retélécharger pour scanner hors ligne.",
    removeTitle: "Supprimer le catalogue ?",
    switchBody:
      "{{megabytes}} Mo à télécharger. Il remplace le catalogue {{country}}.",
    switchConfirm: "Télécharger",
    switchLabel: "Catalogue {{country}} sur le téléphone",
    switchTitle: "Passer au catalogue {{country}} ?",
    title: "Scanner sans réseau",
    unavailable: "Indisponible pour le moment",
    update: "Mettre à jour · {{date}}",
    wifi: "À télécharger en wifi. Hors ligne, tu as les valeurs et la note.",
  },
  onboarding: {
    body: {
      hint: "Modifiable dans les réglages.",
      title: "Ta morphologie",
    },
    dailyGoalWouldBe: "Ton objectif du jour serait",
    finish: "Terminer",
    goal: {
      expecting:
        "Pendant une grossesse ou un allaitement, Gloups ne calcule pas de déficit.",
      hint: "On en déduit ton objectif du jour.",
      kiloLess: "Un kilo de moins",
      kiloMore: "Un kilo de plus",
      nothingToLose:
        "Le seuil de santé pour ta taille est de {{floor}} kg, donc il n'y a pas de poids à perdre. Choisis de maintenir ou de prendre du muscle.",
      pace: "Rythme par semaine",
      rate: "{{rate}} kg",
      targetWeightKilos: "Poids visé en kilos",
      title: "Où tu veux aller ?",
      tooFast:
        "C'est plus d'un quart de ta dépense. {{rate}} kg par semaine est plus doux.",
      tooFastGain:
        "C'est plus de {{percent}} % de ton poids par semaine, au-delà de ce qui est conseillé pour prendre du muscle. {{rate}} kg par semaine suffisent.",
      underFloor:
        "Sous {{floor}} kg, tu passerais sous le seuil de santé. Vise {{floor}} kg au moins.",
    },
    goals: {
      gain: {
        detail: "Surplus léger, avec un entraînement de force",
        label: "Prendre du muscle",
      },
      lose: {
        detail: "Un déficit, au rythme que tu choisis",
        label: "Perdre du poids",
      },
      maintain: { detail: "Rester où tu es", label: "Maintenir" },
    },
    healthCard: {
      body: "Tu n'auras plus qu'à vérifier.",
      connect: "Remplir depuis Santé",
      title: "Gloups peut lire ta taille et ton poids dans {{store}}",
    },
    hints: {
      aimHigher: "Pour prendre du muscle, vise plus que tes {{kg}} kg.",
      aimLower: "Pour perdre du poids, vise moins que tes {{kg}} kg.",
      adultsOnly: "Gloups est fait pour les adultes, à partir de {{age}} ans.",
      height: "Entre 100 et 250 cm.",
      weight: "Entre 30 et 400 kg.",
      year: "Une année à partir de 1920.",
    },
    inCentimeters: "{{label}} en centimètres",
    inKilos: "{{label}} en kilos",
    saveFailed: "Ton profil n'est pas parti. Vérifie ta connexion et réessaie.",
    stepCount: "{{step}} sur {{total}}",
    stepLabel: "Étape {{step}} sur {{total}}",
    who: {
      birthYear: "Année de naissance",
      expecting: "Enceinte ou allaitante",
      hint: "Pour estimer ce que ton corps dépense.",
      notExpecting: "Pas enceinte",
      title: "Qui es-tu ?",
    },
  },
  paywall: {
    alwaysFree:
      "Toujours gratuit : 3 analyses par jour, le scan, la saisie et tes courbes.",
    included: {
      coach: "Pas de quota par semaine sur tes demandes au coach",
      photos: "Pas de quota par jour sur tes analyses",
    },
    legal:
      "Abonnement mensuel, renouvelé automatiquement chaque mois tant que tu ne le résilies pas. Le paiement est débité sur ton compte {{store}} à la confirmation de l'achat. Pour résilier, va dans les réglages de ce compte au moins 24 heures avant la fin du mois en cours.",
    legalWithPrice:
      "Abonnement mensuel à {{price}}, renouvelé automatiquement chaque mois tant que tu ne le résilies pas. Le paiement est débité sur ton compte {{store}} à la confirmation de l'achat. Pour résilier, va dans les réglages de ce compte au moins 24 heures avant la fin du mois en cours.",
    links: {
      privacy: "Confidentialité",
      restore: "Restaurer mes achats",
      terms: "Conditions",
    },
    noneFound: "Aucun abonnement trouvé sur ton compte {{store}}.",
    offerUnavailable: "L'offre n'est pas disponible pour le moment.",
    paid: {
      body: "Tu n’as plus de quota, ni sur les analyses ni sur le coach. L'abonnement se gère dans ton compte {{store}}.",
      manage: "Gérer mon abonnement",
      title: "Gloups illimité\nest à toi",
    },
    perMonth: "{{price}} / mois",
    plan: "Gloups illimité",
    purchaseFailed: "L'achat n'a pas abouti. Rien ne t'a été facturé.",
    purchasePending:
      "L'achat est passé. Il met un moment à arriver jusqu'à Gloups : rouvre cet écran dans une minute.",
    reasons: {
      coach: {
        body: "Tes demandes reviennent lundi. Abonné, tu lui écris quand tu veux.",
        stay: "Attendre lundi",
        title: "Ton coach, quand tu veux",
      },
      low: {
        body: "Abonné, tu photographies sans compter.",
        stay: "Garder ma dernière analyse",
        title: "Plus qu'une analyse aujourd'hui",
      },
      quota: {
        body: "Elles reviennent demain matin. Abonné, tu photographies sans compter.",
        stay: "Continuer avec 3 analyses par jour",
        title: "Tes 3 analyses du jour sont utilisées",
      },
      settings: {
        body: "Gratuit, 3 analyses par jour. Abonné, tu n’as plus de quota.",
        stay: "Rester en gratuit",
        title: "Gloups illimité",
      },
    },
    restored: "Ton abonnement est de retour.",
    shared:
      "L’IA a une réserve limitée que tout le monde partage, abonnés compris. Quand elle est épuisée, les analyses et le coach reviennent sous 24 heures environ. Tu peux toujours noter à la main.",
    subscribe: "S'abonner",
    unreachable: {
      appStore: "Impossible de joindre l'App Store. Réessaie dans un instant.",
      googlePlay:
        "Impossible de joindre Google Play. Réessaie dans un instant.",
    },
  },
  policy: {
    body: "Elle dit maintenant où ton journal est conservé, quelle IA lit tes repas et qui l’exploite, qui reçoit les rapports de plantage, et le temps que prend l’effacement de ton compte.",
    read: "La lire",
    title: "Notre politique de confidentialité a changé",
  },
  profile: {
    activity: "Ton activité",
    atThisPace: "À ce rythme",
    atYourPace: "À ton rythme actuel",
    bodyA11y: {
      female: "{{sex}}, {{kg}} kilos, {{cm}} centimètres, née en {{year}}",
      male: "{{sex}}, {{kg}} kilos, {{cm}} centimètres, né en {{year}}",
    },
    bornIn: {
      female: "Née en",
      male: "Né en",
    },
    breakfast: "Petit-déj",
    budget: {
      adjusted: ", ajustement compris",
      burn: "Ta dépense {{kcal}} cal",
      less: "moins {{kcal}} cal",
      maintain: "Autant que ce que ton corps dépense",
      more: "plus {{kcal}} cal",
    },
    discard: {
      body: "Ce que tu as changé ne sera pas enregistré.",
      confirm: "Abandonner",
      title: "Abandonner tes modifications ?",
    },
    expecting:
      "Pendant une grossesse ou un allaitement, Gloups ne calcule pas de déficit. Choisis de maintenir.",
    failed: "L'enregistrement n'a pas abouti. Vérifie tes valeurs et réessaie.",
    fix: {
      aim: "Viser {{kg}} kg",
      maintain: "Choisir de maintenir",
    },
    floorFact: "Seuil de santé pour ta taille : {{floor}} kg.",
    floorWarning:
      "Sous {{floor}} kg, tu passerais sous le seuil de santé de ta taille.",
    goal: "Ton but",
    goals: {
      gain: "Prendre",
      lose: "Perdre",
      maintain: "Maintenir",
    },
    inUnit: "{{label}}, en {{unit}}",
    keepPace: "Si tu gardes ce rythme",
    linkHealth: "Relier Santé",
    maxGain:
      "Gloups te conseille {{rate}} kg par semaine au plus. Au-delà d'environ {{percent}} % de ton poids par semaine, tu risques de prendre plus de gras.",
    maxPace:
      "Gloups te conseille {{rate}} kg par semaine au plus, pour rester sous un quart de ta dépense.",
    meals: "Tes repas",
    minor: "Gloups calcule pour les adultes, à partir de 18 ans.",
    no: "Non",
    noDate: "Pas de date à ce rythme",
    noWatch: "Sans montre, Gloups part d'une journée ordinaire.",
    pace: "Ton rythme",
    perDay: "{{kcal}} cal par jour",
    pickTarget: "Choisis un poids visé",
    pregnancy: "Grossesse ou allaitement",
    rates: {
      byDate: "Le {{date}}",
      less: "{{kcal}} calories de moins par jour",
      lessShare:
        "{{kcal}} calories de moins par jour, {{percent}} % de ta dépense",
      more: "{{kcal}} calories de plus par jour",
      perWeek: "{{rate}} kg par semaine",
      tooFast: "Trop rapide",
    },
    readFromHealth: "Lu dans Santé sur 14 jours. Rien à régler.",
    stayAround: "Rester autour de",
    targetWeightKilos: "Poids visé, en kilos",
    title: "Ton profil",
    typicalDay: "Journée ordinaire",
    typicalDayOnly: "Gloups part d'une journée ordinaire.",
    uncheckMeal: "Décoche un repas que tu sautes d'habitude.",
    weighIn: "Ta pesée",
    weightFollows: "Ton poids suit ta balance dans Santé.",
    yes: "Oui",
    you: "Toi",
  },
  sex: {
    female: "Femme",
    male: "Homme",
  },
  signIn: {
    email: "Adresse email",
    emptyFields: "Écris ton adresse et ton mot de passe.",
    newPassword: "Mot de passe, {{min}} caractères ou plus",
    orEmail: "ou avec ton adresse",
    password: "Mot de passe",
    submit: {
      signIn: "Me connecter",
      signUp: "Créer mon compte",
    },
    subtitle: {
      signIn: "Retrouve ton journal là où tu l’as laissé.",
      signUp: "Ton journal reste à toi, et te suit d’un téléphone à l’autre.",
    },
    switchMode: {
      signIn: "Créer un compte",
      signUp: "J’ai déjà un compte",
    },
    title: {
      signIn: "Content de te revoir",
      signUp: "Ton compte",
    },
    troubles: {
      address_invalid: "Cette adresse ne semble pas valide.",
      address_taken: "Cette adresse a déjà un compte. Connecte-toi plutôt.",
      network: "Pas de réseau. Réessaie quand tu es connecté.",
      other_sign_in:
        "Cette adresse a déjà un compte avec un mot de passe. Connecte-toi avec lui.",
      password_too_long: "Ton mot de passe dépasse {{max}} caractères.",
      password_too_short:
        "Choisis un mot de passe d’au moins {{min}} caractères.",
      refused: "La connexion n’a pas abouti. Réessaie dans un instant.",
      too_many_tries:
        "Trop d’essais d’affilée. Attends une minute, puis réessaie.",
      wrong_password: "Adresse ou mot de passe incorrect.",
    },
  },
  targetWeight: "Poids visé",
  welcome: {
    footnote: {
      android:
        "Avec Google ou ton adresse. Ton premier repas est noté en quinze secondes.",
      ios: "Avec Apple, Google ou ton adresse. Ton premier repas est noté en quinze secondes.",
    },
    haveAccount: "J'ai déjà un compte",
    sample: {
      chicken: "Poulet grillé",
      items: "3 aliments",
      rice: "Riz basmati",
      sauce: "Sauce coco",
      title: "Poulet curry",
    },
    sampleLabel:
      "Exemple : Poulet curry, 566 calories. Riz basmati 240 calories, poulet grillé 198 calories, sauce coco 128 calories.",
    start: "Commencer",
    subtitle: "Une photo ou une phrase, et c'est dans ton journal.",
    title: "Photographie.\nC'est compté.",
  },
};
