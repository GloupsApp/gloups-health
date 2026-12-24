import type { details as en } from "../en/details";
import type { Messages } from "../types";

export const details: Messages<typeof en> = {
  activity: {
    adjustment: "Ajustement",
    adjustmentDetail: "Revu toutes les 2 semaines d'après ta balance.",
    ago: {
      hours: "il y a {{hours}} h",
      justNow: "à l'instant",
      minutes: "il y a {{minutes}} min",
    },
    average: "Ta moyenne bougée",
    averageLabel: "Ta moyenne bougée : {{kcal}} calories par jour",
    beyond: "Au-delà de {{kcal}} cal bougées, ton objectif du jour monte.",
    bodyBurns: "Ton corps dépense",
    burnProfile:
      "Ta dépense : ton corps au repos ({{resting}} cal, d'après ton sexe, ton âge, ta taille et ton poids), plus une journée ordinaire ({{usual}} cal, d'après ton profil, le temps d'avoir une semaine de montre).",
    burnTypicalDay:
      "Ta dépense : ton corps au repos ({{resting}} cal, d'après ton sexe, ton âge, ta taille et ton poids), plus une journée ordinaire ({{usual}} cal, d'après ton profil).",
    burnWatch:
      "Ta dépense : ton corps au repos ({{resting}} cal, d'après ton sexe, ton âge, ta taille et ton poids), plus ce que tu bouges d'habitude ({{usual}} cal, ta moyenne {{store}} des 14 derniers jours).",
    changeGoal: "Changer mon objectif",
    expecting:
      "Ton objectif du jour ne compte pas l'énergie en plus dont tu peux avoir besoin : suis ton médecin ou ta sage-femme.",
    floor: "Plancher de sécurité",
    floorExplained:
      "Plancher de sécurité : Gloups ne prescrit jamais moins de {{kcal}} cal par jour, quel que soit le rythme visé.",
    fortnight: {
      barLabel: "{{day}}, {{kcal}} calories",
      day: "{{day}} · {{kcal}} cal",
      dayNotWorn: "{{day}} · {{kcal}} cal, montre pas portée",
      end: "aujourd'hui",
      start: "il y a 14 jours",
      today: "Aujourd'hui",
    },
    gain: "Pour prendre du poids",
    gainRate: "Pour prendre {{rate}} kg par semaine",
    howCalculated: "Comment c'est calculé",
    lose: "Pour perdre du poids",
    loseRate: "Pour perdre {{rate}} kg par semaine",
    movedMore: "Bougé en plus aujourd'hui",
    movedOfUsual: "{{done}} cal bougées sur {{usual}} cal d'habitude",
    neverSynced: "Jamais lu depuis {{store}}.",
    noWatch: "Avec une montre, tes journées actives font monter ton objectif.",
    pace: "1 kg de graisse vaut environ 7 700 cal. Réparti sur 7 jours, ton rythme fait {{kcal}} cal par jour.",
    perDay: " cal par jour",
    raised: {
      after: ".",
      before: "Ton objectif du jour monte : ",
      highlight: "+ {{kcal}} cal à manger",
    },
    store: "Apple Santé",
    sync: "Relire {{store}}",
    syncedAgo: "Lu {{when}}.",
    syncedOn: "Lu {{when}}.",
    title: "D'où viennent tes {{kcal}} cal",
    total: "= Ton objectif du jour",
    totalLabel: "Égal ton objectif du jour : {{kcal}} calories",
    undoAdjustment: "Revenir à l'objectif précédent",
    until: {
      after: " et ton objectif du jour commence à monter.",
      before: "Encore ",
      kcal: "{{kcal}} cal à bouger",
      walk: "{{walk}} de marche",
    },
    unwornDays: "Les jours sans montre ne comptent pas.",
    walk: {
      hours: "{{hours}} h",
      hoursMinutes: "{{hours}} h {{padded}}",
      minutes: "{{minutes}} min",
    },
    watchCredit:
      "Au-delà de ta journée habituelle, chaque 100 cal bougées t'en donnent {{kcal}} cal à manger : une montre peut se tromper d'un cinquième ou plus.",
  },
  day: {
    add: "Ajouter à ce jour",
    addLabel: "Ajouter un repas au {{day}}",
    daysAgo: "Il y a {{days}} jours",
    eaten: "cal mangées",
    eatenLabel: "{{eaten}} calories mangées sur {{budget}} calories",
    eatenLabelOver:
      "{{eaten}} calories mangées sur {{budget}} calories, {{over}} calories au-dessus de l'objectif",
    failed: "Cette journée n'est pas arrivée. Réessaie dans un instant.",
    goToToday: "Aller à aujourd'hui",
    loading: "La journée se charge",
    next: "Jour suivant",
    of: "sur {{budget}} cal",
    ofOver: "sur {{budget}} cal · {{over}} cal au-dessus",
    offline: "Pas de réseau : cette journée revient avec la connexion.",
    previous: "Jour précédent",
    staleFailed:
      "Le serveur n'a pas répondu : voici la journée telle qu'elle était.",
    staleOffline: "Pas de réseau : voici la journée telle qu'elle était.",
    today: "Aujourd'hui",
    yesterday: "Hier",
  },
  macro: {
    left: "Il te reste {{grams}} g.",
    leftKcal: "Il te reste {{grams}} g, soit {{kcal}} cal.",
    mealLabel_one: "{{title}}, {{mealType}}, {{count}} gramme",
    mealLabel_other: "{{title}}, {{mealType}}, {{count}} grammes",
    missing: "Ouvre ta journée pour voir le détail.",
    reached: "Objectif atteint.",
    reachedOver: "Objectif atteint, {{grams}} g au-dessus.",
    sources: "D'où ça vient aujourd'hui",
    summaryLabel_one: "{{label}} : {{count}} gramme sur {{target}}",
    summaryLabel_other: "{{label}} : {{count}} grammes sur {{target}}",
    what: "À quoi ça sert",
    where: "Où en trouver",
  },
  macros: {
    carb: {
      label: "Glucides",
      short: "Gluc.",
      what: "L'énergie de tous les jours. Ce n'est pas un plafond à craindre : c'est ce qui reste une fois les protéines et les lipides posés.",
      where: "Pain, pâtes, riz, pommes de terre, fruits, sucre.",
    },
    fat: {
      label: "Lipides",
      short: "Lip.",
      what: "Les lipides apportent des acides gras que ton corps ne sait pas fabriquer, et aident à absorber les vitamines A, D et E.",
      where: "Huile, beurre, fromage, oléagineux, avocat, poisson gras.",
    },
    fiber: {
      label: "Fibres",
      short: "Fibres",
      what: "Les fibres aident ta digestion. Au moins 30 g par jour sont conseillés.",
      where:
        "Légumes, fruits avec la peau, légumineuses, céréales complètes, oléagineux.",
    },
    protein: {
      label: "Protéines",
      short: "Prot.",
      what: "Les protéines construisent et réparent le muscle, et peuvent aider à se sentir rassasié. Quand tu perds du poids, en manger assez aide à garder du muscle.",
      where: "Viande, poisson, œufs, laitages, légumineuses, tofu.",
    },
  },
  nutrient: {
    calories: "calories",
    energyShare: "% de l'énergie",
    grams_one: "gramme",
    grams_other: "grammes",
    level: {
      high: "Élevé",
      low: "Faible",
      moderate: "Moyen",
      rich: "Riche",
      source: "Source",
    },
    maybeDrink:
      "On ne sait pas si ce produit est une boisson. Ces limites sont celles d'un aliment : la plupart sont deux fois plus basses pour une boisson.",
    missing: "Rien à afficher pour ce nutriment.",
    per100g: "pour 100 g",
    source: "Lu sur l'étiquette du produit, via Open Food Facts.",
    summaryLabel:
      "{{value}} {{unit}} pour 100 g, {{level}}. Repères à {{low}} et {{high}} {{scaleUnit}}.",
    thresholdsBeneficial:
      "Seuils du règlement européen 1924/2006, ceux qui autorisent un emballage à écrire « source de » et « riche en ».",
    thresholdsEnergy:
      "Ces deux repères sont les nôtres, pas ceux d'une autorité : les calories ne figurent pas sur l'échelle officielle.",
    thresholdsFsa:
      "Seuils de l'échelle britannique FSA, celle des pastilles vertes, oranges et rouges sur les emballages.",
    why: "Pourquoi ça compte",
  },
  nutrients: {
    additives: {
      allUnchecked_one: "Pas encore vérifié",
      allUnchecked_other: "Pas encore vérifiés",
      allUnknown: "Pas d'avis de l'EFSA",
      flagged: "L'EFSA voit un risque de manger trop de {{codes}}",
      levelClear: "SANS ALERTE",
      levelUnchecked: "NON VÉRIFIÉ",
      levelUnknown: "SANS AVIS",
      levelWatch: "À SURVEILLER",
      noneFlagged: "L'EFSA ne voit pas de risque d'en manger trop",
      opinion: "Avis de l'EFSA sur {{code}}",
      titleMany: "{{count}} additifs",
      titleOne: "Un additif",
      unchecked_one: "{{count}} non vérifié",
      unchecked_other: "{{count}} non vérifiés",
      unknown: "{{count}} sans avis de l'EFSA",
    },
    label: {
      energy: "Calories",
      fat: "Matières grasses",
      fiber: "Fibres",
      protein: "Protéines",
      salt: "Sel",
      saturatedFat: "Gras saturés",
      sugars: "Sucres",
    },
    level: {
      high: "ÉLEVÉ",
      low: "FAIBLE",
      moderate: "MOYEN",
      rich: "RICHE",
      source: "SOURCE",
    },
    nova: {
      detail: "{{label}} (NOVA {{group}} sur 4)",
      group1: "Brut ou peu transformé",
      group2: "Ingrédient de cuisine",
      group3: "Transformé",
      group4: "Ultra-transformé",
      title: "Transformation",
    },
    organic: {
      detail: "Certifié par un label officiel",
      level: "BIO",
      title: "Bio",
    },
    value: "{{value}} {{unit}} pour 100 g",
    what: {
      energy:
        "L'énergie que le produit apporte. Ce n'est ni bon ni mauvais en soi : c'est ce que ton objectif du jour compte.",
      fat: "Les matières grasses au total. Elles aident à absorber les vitamines A, D et E, et sont plus de deux fois plus caloriques que le sucre à poids égal.",
      fiber:
        "Les fibres aident ta digestion. Au moins 30 g par jour sont conseillés.",
      protein:
        "Les protéines construisent et réparent le muscle, et peuvent aider à se sentir rassasié. Un produit en est riche quand elles pèsent un cinquième de son énergie.",
      salt: "Le sel fait monter la tension. L'OMS conseille moins de 5 g par jour, et les adultes en mangent 11 g en moyenne.",
      saturatedFat:
        "Trop de gras saturés fait monter le cholestérol. L'OMS conseille de rester à 10 % des calories de la journée, environ 22 g pour 2 000.",
      sugars:
        "Tous les sucres de l'étiquette, ajoutés ou déjà présents dans l'aliment.",
    },
  },
  sources: {
    choice: "Notre choix",
    figures: {
      additives: {
        title: "Additifs",
        words:
          "L'EFSA, l'autorité européenne de sécurité des aliments, fixe combien d'un additif on peut manger par jour, et dit si certains risquent d'en manger plus. On lit ses avis via Open Food Facts. Les points qu'un additif enlève sont notre choix : quelques-uns sans avis, tous quand le risque est élevé, et la note s'arrête alors à {{ceiling}}.",
      },
      adults: {
        title: "Réservé aux adultes",
        words:
          "Gloups s'adresse aux personnes de {{age}} ans et plus. Les équations qu'on utilise ont été établies sur des adultes, et l'âge exact est notre choix.",
      },
      average: {
        title: "Ton poids moyen",
        words:
          "D'un jour à l'autre, ton poids bouge surtout avec l'eau. On montre donc la moyenne de tes sept derniers jours, et on lit la tendance sur quatre semaines. Ces durées sont les nôtres.",
      },
      carbs: {
        title: "Glucides",
        words:
          "Les glucides prennent les calories qui restent une fois les protéines et les lipides posés. C'est souvent en dessous des 45 à 60 % que l'EFSA, l'autorité européenne de sécurité des aliments, donne en repère.",
      },
      claims: {
        title: "Source de, et riche en",
        words:
          "Ces deux niveaux suivent les règles européennes des emballages : 3 g et 6 g de fibres pour 100 g, 12 % et 20 % de l'énergie pour les protéines.",
      },
      coach: {
        title: "Le coach et les conseils",
        words:
          "Ils sont écrits par une IA à partir de ton journal. Ce sont des idées, elles peuvent être fausses et ne remplacent jamais un médecin ou un diététicien.",
      },
      cooling: {
        title: "Refroidir et décongeler",
        words:
          "Mets un plat cuit au frigo dans les deux heures, et mange-le dans les {{days}} jours : moins de trois, c'est ce qui est souvent conseillé. On met les boîtes d'après au congélateur. Décongèle-les au frigo.",
      },
      date: {
        title: "La date où tu atteins ton objectif",
        words:
          "Elle suit ta propre tendance, et ralentit à mesure que tu t'allèges, car un corps plus léger dépense moins. C'est une projection, pas une promesse.",
      },
      energyMarks: {
        title: "Faible, moyen et élevé en calories",
        words:
          "Les deux repères des calories, {{low}} et {{high}} pour 100 g, ou {{lowDrink}} et {{highDrink}} pour une boisson, sont les nôtres. Les feux tricolores officiels ne donnent pas de couleur aux calories.",
      },
      estimates: {
        title: "Les calories d'un repas",
        words:
          "À partir d'une photo ou d'une phrase, une IA estime les aliments et les portions, puis on prend les valeurs de la table Ciqual de l'Anses quand l'aliment s'y trouve. Elle peut se tromper : vérifie les quantités.",
      },
      fat: {
        title: "Lipides",
        words:
          "Les lipides prennent environ {{percent}} % de ta journée, le maximum conseillé par l'OMS. L'Anses, l'agence sanitaire française, conseille plutôt 35 à 40 %. Ils apportent des acides gras que ton corps ne sait pas fabriquer, et aident à absorber les vitamines A, D et E.",
      },
      fiber: {
        title: "Fibres",
        words:
          "On vise au moins {{grams}} g par jour, comme le conseille le NHS, le service de santé britannique. On en demande un peu plus quand ton objectif du jour est élevé, ce qui est notre choix.",
      },
      floor: {
        title: "Le plancher de sécurité",
        words:
          "On ne fixe jamais d'objectif sous {{woman}} calories pour une femme ou {{man}} pour un homme, le bas des fourchettes des recommandations américaines sur l'obésité.",
      },
      gaining: {
        title: "Le rythme d'une prise de poids",
        words:
          "Pour prendre du poids, on part de {{rate}} kg par semaine, le rythme le plus lent qu'on propose. On te prévient au-delà de {{percent}} % de ton poids par semaine, le haut de la fourchette que conseille l'étude. Il ne construit du muscle qu'avec un entraînement de force.",
      },
      healthyWeight: {
        title: "Le poids sain le plus bas",
        words:
          "On retient un indice de masse corporelle de {{index}} comme poids sain le plus bas pour un adulte. On ne prévoit aucune perte en dessous.",
      },
      kcalPerGram: {
        title: "Les calories d'un gramme",
        words:
          "Un gramme de protéines ou de glucides compte pour 4 calories, un gramme de lipides pour 9 et un gramme d'alcool pour 7, les valeurs des étiquettes européennes.",
      },
      kilo: {
        title: "Les calories d'un kilo",
        words:
          "On compte environ {{kcal}} calories pour un kilo de poids. C'est une règle approchée : ton corps peut en demander plus ou moins.",
      },
      levels: {
        title: "Faible, moyen et élevé",
        words:
          "Pour les sucres, les matières grasses, les gras saturés et le sel, ils suivent les feux tricolores des étiquettes britanniques, pour 100 g. Les boissons ont des limites plus basses, quand on sait que le produit en est une.",
      },
      losing: {
        title: "Le rythme d'une perte de poids",
        words:
          "Le NHS, le service de santé britannique, conseille de perdre 0,5 à 1 kg par semaine. On reste à {{rate}} kg au plus, et on te prévient quand un rythme prend plus d'un quart de ta dépense. Cette limite est la nôtre.",
      },
      meals: {
        title: "Ce que chaque repas doit apporter",
        words:
          "On répartit ta journée entre les repas : environ un cinquième au petit-déjeuner, un peu plus d'un quart au déjeuner et au dîner, un dixième pour une collation.",
      },
      ordinaryDay: {
        title: "Une journée ordinaire",
        words:
          "Sans une semaine de données d'une montre, on multiplie ta dépense au repos par {{factor}}, un facteur courant pour une activité légère. Certains profils plus anciens en gardent un autre, de {{lowest}} à {{highest}}. C'est un point de départ, que tes pesées corrigent ensuite.",
      },
      pregnancy: {
        title: "Grossesse et allaitement",
        words: "On ne prévoit alors aucune perte de poids. {{goal}}",
      },
      processing: {
        title: "Transformation",
        words:
          "Le groupe, de 1 à 4, vient de la classification NOVA. Open Food Facts le calcule à partir des ingrédients.",
      },
      protein: {
        title: "Protéines",
        words:
          "On vise {{grams}} g par kilo de poids visé, le haut de la fourchette étudiée pour perdre du poids, où en manger assez aide à garder du muscle. Sans poids visé, on prend ton poids, jusqu'à un indice de masse corporelle de {{index}}. Calculer sur l'un ou l'autre est notre choix. Le repère habituel des adultes est plus bas, 0,83 g par kilo.",
      },
      rest: {
        title: "Ce que ton corps dépense au repos",
        words:
          "On l'estime d'après ton sexe, ton âge, ta taille et ton poids, avec l'équation de Mifflin-St Jeor. Elle a été établie sur des adultes, et ta dépense réelle peut s'en écarter.",
      },
      review: {
        title: "La révision toutes les deux semaines",
        words:
          "On compare ce que tu as noté à l'évolution de ton poids sur quatre semaines, et on ajuste ton objectif de {{kcal}} calories au plus. La méthode est la nôtre, et tu peux revenir en arrière.",
      },
      score: {
        title: "La note sur 100",
        words:
          "C'est notre lecture, pas une note officielle. Elle compte le Nutri-Score pour {{nutrition}} points, les additifs pour {{additives}}, la transformation pour {{processing}} et le label bio pour {{organic}}.",
      },
      walking: {
        title: "Les temps de marche",
        words:
          "Ils supposent un pas modéré sur le plat, et ton poids. Ils sont arrondis à cinq minutes.",
      },
      watch: {
        title: "Ce qu'une montre ajoute",
        words:
          "Dès que ta montre a une semaine de données, ta journée habituelle est la moyenne de tes {{days}} derniers jours, sans ceux où tu ne la portais pas. Une montre peut se tromper d'un cinquième ou plus sur les calories dépensées. On ne compte donc que la moitié de ce que tu bouges au-delà de ta journée habituelle, un choix prudent de notre part.",
      },
      weekAdvice: {
        title: "Le conseil sur ta semaine",
        words:
          "Des règles fixes le choisissent, pas une IA. On compare tes propres soirs avec et sans collation ou assez de protéines, et on regarde les jours notés et ton objectif du jour. C'est une tendance, pas une cause.",
      },
    },
    link: "{{name}}, sur {{site}}",
    linkHint: "S'ouvre dans ton navigateur",
    notMedical:
      "Gloups donne des estimations, pas un avis médical. Demande à un médecin ou à un diététicien avant de changer ta façon de manger, surtout en cas de grossesse, d'allaitement, de maladie, de traitement, ou de trouble alimentaire présent ou passé.",
    sections: {
      goal: "Ton objectif du jour",
      keeping: "Conserver les plats",
      macros: "Protéines, lipides, glucides et fibres",
      meals: "Repas, coach et conseils",
      people: "Pour qui Gloups n'est pas fait",
      products: "Produits",
      weight: "Ton poids",
    },
    title: "Calculs et sources",
  },
  weight: {
    arrival: "{{arrival}}.",
    arrivalRate: "{{arrival}}, à {{rate}} kg par semaine.",
    milestonePassed: "{{kg}} kg passé le {{day}}.",
    moved: "{{moved}} sur {{total}} kg",
    nextStep: "Prochain palier : {{kg}} kg, encore {{left}} kg.",
    path: "Le chemin",
    pathLabel: "Le chemin : {{start}} kilos au départ, {{target}} kilos visés.",
    pathLabelMoved:
      "Le chemin : {{moved}} kilos depuis {{start}} kilos au départ, {{target}} kilos visés.",
    start: "{{start}} kg au départ",
    target: "Poids visé",
    targetHint: "Ouvre ton profil pour le changer",
    targetLabel: "Poids visé {{kg}} kilos",
    title: "Poids",
    weighInPassed: "Ta pesée a passé {{kg}} kg, ta moyenne va suivre.",
  },
};
