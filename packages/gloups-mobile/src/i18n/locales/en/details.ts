/** The detail screens: the goal's addition, a past day, a macro, a nutrient, the weight. */
export const details = {
  activity: {
    adjustment: "Adjustment",
    adjustmentDetail: "Reviewed every 2 weeks from your scale.",
    ago: {
      hours: "{{hours}} h ago",
      justNow: "just now",
      minutes: "{{minutes}} min ago",
    },
    average: "Your average movement",
    averageLabel: "Your average movement: {{kcal}} calories a day",
    beyond: "Past {{kcal}} cal moved, your daily goal goes up.",
    bodyBurns: "Your body burns",
    burnProfile:
      "Your burn: your body at rest ({{resting}} cal, from your sex, age, height and weight), plus an ordinary day ({{usual}} cal, from your profile, until you have a week of watch data).",
    burnTypicalDay:
      "Your burn: your body at rest ({{resting}} cal, from your sex, age, height and weight), plus an ordinary day ({{usual}} cal, from your profile).",
    burnWatch:
      "Your burn: your body at rest ({{resting}} cal, from your sex, age, height and weight), plus what you usually move ({{usual}} cal, your {{store}} average over the last 14 days).",
    changeGoal: "Change my goal",
    expecting:
      "Your daily goal does not count the extra energy you may need: follow your doctor or midwife.",
    floor: "Safety floor",
    floorExplained:
      "Safety floor: Gloups never sets less than {{kcal}} cal a day, whatever pace you aim for.",
    fortnight: {
      barLabel: "{{day}}, {{kcal}} calories",
      day: "{{day}} · {{kcal}} cal",
      dayNotWorn: "{{day}} · {{kcal}} cal, watch not worn",
      end: "today",
      start: "14 days ago",
      today: "Today",
    },
    gain: "To gain weight",
    gainRate: "To gain {{rate}} kg a week",
    howCalculated: "How it's calculated",
    lose: "To lose weight",
    loseRate: "To lose {{rate}} kg a week",
    movedMore: "Extra movement today",
    movedOfUsual: "{{done}} cal moved of your usual {{usual}} cal",
    neverSynced: "Never read from {{store}}.",
    noWatch: "With a watch, your active days raise your goal.",
    pace: "1 kg of fat is about 7,700 cal. Spread over 7 days, your pace comes to {{kcal}} cal a day.",
    perDay: " cal a day",
    raised: {
      after: ".",
      before: "Your daily goal goes up: ",
      highlight: "+ {{kcal}} cal to eat",
    },
    store: "Apple Health",
    sync: "Read {{store}} again",
    syncedAgo: "Read {{when}}.",
    syncedOn: "Read on {{when}}.",
    title: "Where your {{kcal}} cal come from",
    total: "= Your daily goal",
    totalLabel: "Equals your daily goal: {{kcal}} calories",
    undoAdjustment: "Go back to the previous goal",
    until: {
      after: " and your daily goal starts going up.",
      before: "Another ",
      kcal: "{{kcal}} cal to move",
      walk: "{{walk}} of walking",
    },
    unwornDays: "Days without the watch don't count.",
    walk: {
      hours: "{{hours}} h",
      hoursMinutes: "{{hours}} h {{minutes}} min",
      minutes: "{{minutes}} min",
    },
    watchCredit:
      "Past your usual day, every 100 cal moved gives you {{kcal}} cal to eat: a watch can be wrong by a fifth or more.",
  },
  day: {
    add: "Add to this day",
    addLabel: "Add a meal to {{day}}",
    daysAgo: "{{days}} days ago",
    eaten: "cal eaten",
    eatenLabel: "{{eaten}} calories eaten of {{budget}} calories",
    eatenLabelOver:
      "{{eaten}} calories eaten of {{budget}} calories, {{over}} calories over your goal",
    failed: "This day didn't come through. Try again in a moment.",
    goToToday: "Go to today",
    loading: "The day is loading",
    next: "Next day",
    of: "of {{budget}} cal",
    ofOver: "of {{budget}} cal · {{over}} cal over",
    offline: "No network: this day comes back with the connection.",
    previous: "Previous day",
    staleFailed: "The server didn't answer: here is the day as it was.",
    staleOffline: "No network: here is the day as it was.",
    today: "Today",
    yesterday: "Yesterday",
  },
  macro: {
    left: "{{grams}} g left.",
    leftKcal: "{{grams}} g left, or {{kcal}} cal.",
    mealLabel_one: "{{title}}, {{mealType}}, {{count}} gram",
    mealLabel_other: "{{title}}, {{mealType}}, {{count}} grams",
    missing: "Open your day to see the details.",
    reached: "Goal reached.",
    reachedOver: "Goal reached, {{grams}} g over.",
    sources: "Where it came from today",
    summaryLabel_one: "{{label}}: {{count}} gram of {{target}}",
    summaryLabel_other: "{{label}}: {{count}} grams of {{target}}",
    what: "What it does",
    where: "Where to find it",
  },
  macros: {
    carb: {
      label: "Carbs",
      short: "Carbs",
      what: "Your body's everyday energy. It isn't a ceiling to fear: it's what's left once protein and fat are set.",
      where: "Bread, pasta, rice, potatoes, fruit, sugar.",
    },
    fat: {
      label: "Fat",
      short: "Fat",
      what: "Fat gives you fatty acids your body cannot make, and helps you absorb vitamins A, D and E.",
      where: "Oil, butter, cheese, nuts, avocado, oily fish.",
    },
    fiber: {
      label: "Fiber",
      short: "Fiber",
      what: "Fiber helps your digestion. At least 30 g a day is advised.",
      where: "Vegetables, fruit with the skin on, legumes, whole grains, nuts.",
    },
    protein: {
      label: "Protein",
      short: "Prot.",
      what: "Protein builds and repairs muscle, and can help you feel full. When you lose weight, eating enough helps you keep muscle.",
      where: "Meat, fish, eggs, dairy, legumes, tofu.",
    },
  },
  nutrient: {
    calories: "calories",
    energyShare: "% of energy",
    grams_one: "gram",
    grams_other: "grams",
    level: {
      high: "High",
      low: "Low",
      moderate: "Medium",
      rich: "Rich",
      source: "Source",
    },
    maybeDrink:
      "We do not know if this product is a drink. These limits are those of a food: most of them are half as high for a drink.",
    missing: "Nothing to show for this nutrient.",
    per100g: "per 100 g",
    source: "Read from the product label, via Open Food Facts.",
    summaryLabel:
      "{{value}} {{unit}} per 100 g, {{level}}. Marks at {{low}} and {{high}} {{scaleUnit}}.",
    thresholdsBeneficial:
      "Thresholds from EU Regulation 1924/2006, the ones that let a package say “source of” and “high in.”",
    thresholdsEnergy:
      "These two marks are ours, not an authority's: calories aren't on the official scale.",
    thresholdsFsa:
      "Thresholds from the UK FSA scale, the one behind the green, amber and red dots on packaging.",
    why: "Why it matters",
  },
  nutrients: {
    additives: {
      allUnchecked_one: "Not checked yet",
      allUnchecked_other: "Not checked yet",
      allUnknown: "No EFSA opinion",
      flagged: "EFSA sees a risk of eating too much {{codes}}",
      levelClear: "CLEAR",
      levelUnchecked: "UNCHECKED",
      levelUnknown: "UNKNOWN",
      levelWatch: "WATCH",
      noneFlagged: "EFSA sees no risk of eating too much",
      opinion: "EFSA opinion on {{code}}",
      titleMany: "{{count}} additives",
      titleOne: "One additive",
      unchecked_one: "{{count}} unchecked",
      unchecked_other: "{{count}} unchecked",
      unknown: "{{count}} with no EFSA opinion",
    },
    label: {
      energy: "Calories",
      fat: "Fat",
      fiber: "Fiber",
      protein: "Protein",
      salt: "Salt",
      saturatedFat: "Saturated fat",
      sugars: "Sugars",
    },
    level: {
      high: "HIGH",
      low: "LOW",
      moderate: "MEDIUM",
      rich: "RICH",
      source: "SOURCE",
    },
    nova: {
      detail: "{{label}} (NOVA {{group}} of 4)",
      group1: "Raw or minimally processed",
      group2: "Culinary ingredient",
      group3: "Processed",
      group4: "Ultra-processed",
      title: "Processing",
    },
    organic: {
      detail: "Certified by an official label",
      level: "ORGANIC",
      title: "Organic",
    },
    value: "{{value}} {{unit}} per 100 g",
    what: {
      energy:
        "The energy the product brings. It's neither good nor bad in itself: it's what your daily goal counts.",
      fat: "Total fat. It helps you absorb vitamins A, D and E, and has more than twice the calories of sugar, weight for weight.",
      fiber: "Fiber helps your digestion. At least 30 g a day is advised.",
      protein:
        "Protein builds and repairs muscle, and can help you feel full. A product is high in it when protein makes up a fifth of its energy.",
      salt: "Salt raises blood pressure. The WHO advises less than 5 g a day, and adults eat 11 g on average.",
      saturatedFat:
        "Too much saturated fat raises cholesterol. The WHO advises keeping it to 10% of the day's calories, about 22 g for 2,000.",
      sugars:
        "All the sugars on the label, whether added or already in the food.",
    },
  },
  sources: {
    choice: "Our own choice",
    figures: {
      additives: {
        title: "Additives",
        words:
          "EFSA, the European Food Safety Authority, sets how much of an additive someone can eat each day, and says whether some people may eat more. We read its opinions through Open Food Facts. The points an additive takes off are our choice: a few when there is no opinion, all of them at a high risk, and the score then stops at {{ceiling}}.",
      },
      adults: {
        title: "Adults only",
        words:
          "Gloups is for people aged {{age}} and over. The equations we use were built on adults, and the exact age is our choice.",
      },
      average: {
        title: "Your average weight",
        words:
          "From day to day, your weight moves mostly with water. So we show the average of your last seven days, and read the trend over four weeks. Those lengths are ours.",
      },
      carbs: {
        title: "Carbs",
        words:
          "Carbs take the calories left once protein and fat are set. That is often under the 45 to 60% that EFSA, the European Food Safety Authority, gives as a reference.",
      },
      claims: {
        title: "Source of, and rich in",
        words:
          "These two levels follow the European rules for food packages: 3 g and 6 g of fiber per 100 g, 12% and 20% of the energy from protein.",
      },
      coach: {
        title: "The coach and the tips",
        words:
          "They are written by an AI from your own journal. They are ideas, can be wrong, and never replace a doctor or a dietitian.",
      },
      cooling: {
        title: "Cooling and thawing",
        words:
          "Put a cooked dish in the fridge within two hours, and eat it within {{days}} days: less than three is what is often advised. We put the boxes for later in the freezer. Thaw them in the fridge.",
      },
      date: {
        title: "The date you reach your goal",
        words:
          "It follows your own trend, and slows down as you get lighter, because a lighter body burns less. It is a projection, not a promise.",
      },
      energyMarks: {
        title: "Low, medium and high in calories",
        words:
          "The two marks for calories, {{low}} and {{high}} per 100 g, or {{lowDrink}} and {{highDrink}} for a drink, are ours. The official traffic lights give no color to calories.",
      },
      estimates: {
        title: "The calories of a meal",
        words:
          "From a photo or a sentence, an AI estimates the foods and the portions, then we use the values of the French Ciqual table when it has the food. It can be wrong: check the quantities.",
      },
      fat: {
        title: "Fat",
        words:
          "Fat gets about {{percent}}% of your day, the most the WHO advises. Anses, the French health and food safety agency, advises 35 to 40%. Fat gives you fatty acids your body cannot make, and helps you absorb vitamins A, D and E.",
      },
      fiber: {
        title: "Fiber",
        words:
          "We aim for at least {{grams}} g a day, as the British health service, the NHS, advises. We ask a little more when your daily goal is high, which is our choice.",
      },
      floor: {
        title: "The safety floor",
        words:
          "We never set a daily goal under {{woman}} calories for a woman or {{man}} for a man, the low end of the ranges in American obesity guidelines.",
      },
      gaining: {
        title: "The pace of a gain",
        words:
          "To gain, we start with {{rate}} kg a week, the slowest pace we offer. We warn you past {{percent}}% of your weight a week, the top of the range the study advises. It builds muscle only together with strength training.",
      },
      healthyWeight: {
        title: "The lowest healthy weight",
        words:
          "We take a body mass index of {{index}} as the lowest healthy weight for an adult. We plan no weight loss below it.",
      },
      kcalPerGram: {
        title: "Calories in a gram",
        words:
          "A gram of protein or carbs counts for 4 calories, a gram of fat for 9 and a gram of alcohol for 7, the values European food labels use.",
      },
      kilo: {
        title: "Calories in a kilo",
        words:
          "We count about {{kcal}} calories for a kilo of weight. It is a rule of thumb: your body can need more or less.",
      },
      levels: {
        title: "Low, medium and high",
        words:
          "For sugars, fat, saturated fat and salt, they follow the British traffic-light labels, per 100 g. Drinks have lower limits, when we know that a product is one.",
      },
      losing: {
        title: "The pace of a loss",
        words:
          "The British health service, the NHS, advises losing 0.5 to 1 kg a week. We stay at {{rate}} kg or less, and warn you when a pace takes more than a quarter of what you burn. That limit is ours.",
      },
      meals: {
        title: "What each meal should bring",
        words:
          "We split your day between meals: about a fifth for breakfast, a bit more than a quarter each for lunch and dinner, a tenth for a snack.",
      },
      ordinaryDay: {
        title: "An ordinary day",
        words:
          "Without a week of watch data, we multiply your energy at rest by {{factor}}, a common factor for light activity. Some older profiles keep another one, from {{lowest}} to {{highest}}. It is a starting guess, which your weigh-ins then correct.",
      },
      pregnancy: {
        title: "Pregnancy and breastfeeding",
        words: "We plan no weight loss then. {{goal}}",
      },
      processing: {
        title: "Processing",
        words:
          "The group, from 1 to 4, is the NOVA classification. Open Food Facts works it out from the ingredients.",
      },
      protein: {
        title: "Protein",
        words:
          "We aim for {{grams}} g per kilo of your target weight, the top of the range studied for losing weight, where eating enough helps you keep muscle. With no target, we count your own weight, up to a body mass index of {{index}}. Which weight we count is our choice. The usual reference for adults is lower, 0.83 g per kilo.",
      },
      rest: {
        title: "What your body burns at rest",
        words:
          "We estimate it from your sex, age, height and weight, with the Mifflin-St Jeor equation. It was built on adults, and your own figure can differ.",
      },
      review: {
        title: "The review every two weeks",
        words:
          "We compare what you logged with how your weight moved over four weeks, and adjust your goal by {{kcal}} calories at most. The method is ours, and you can undo it.",
      },
      score: {
        title: "The score out of 100",
        words:
          "It is our own reading, not an official one. It counts the Nutri-Score for {{nutrition}} points, additives for {{additives}}, processing for {{processing}} and an organic label for {{organic}}.",
      },
      walking: {
        title: "Walking times",
        words:
          "They assume a moderate pace on flat ground and your weight. They are rounded to five minutes.",
      },
      watch: {
        title: "What a watch adds",
        words:
          "Once your watch has a week of data, your usual day is the average of your last {{days}} days, without those when you did not wear it. A watch can be wrong by a fifth or more on the calories you burn. So we count only half of what you move beyond your usual day, a cautious choice of ours.",
      },
      weekAdvice: {
        title: "The advice on your week",
        words:
          "Fixed rules pick it, not an AI. We compare your own evenings with and without a snack or enough protein, and look at the days you logged and at your daily goal. It is a pattern, not a cause.",
      },
    },
    link: "{{name}}, on {{site}}",
    linkHint: "Opens in your browser",
    notMedical:
      "Gloups gives estimates, not medical advice. Ask a doctor or a dietitian before you change how you eat, above all if you are pregnant, breastfeeding, ill, on a treatment, or have or have had an eating disorder.",
    sections: {
      goal: "Your daily goal",
      keeping: "Keeping food",
      macros: "Protein, fat, carbs and fiber",
      meals: "Meals, coach and tips",
      people: "Who Gloups is not for",
      products: "Products",
      weight: "Your weight",
    },
    title: "Calculations and sources",
  },
  weight: {
    arrival: "{{arrival}}.",
    arrivalRate: "{{arrival}}, at {{rate}} kg a week.",
    milestonePassed: "{{kg}} kg passed on {{day}}.",
    moved: "{{moved}} of {{total}} kg",
    nextStep: "Next step: {{kg}} kg, {{left}} kg to go.",
    path: "The path",
    pathLabel:
      "The path: {{start}} kilos at the start, aiming for {{target}} kilos.",
    pathLabelMoved:
      "The path: {{moved}} kilos from {{start}} kilos at the start, aiming for {{target}} kilos.",
    start: "{{start}} kg at the start",
    target: "Target weight",
    targetHint: "Opens your profile to change it",
    targetLabel: "Target weight {{kg}} kilos",
    title: "Weight",
    weighInPassed: "Your weigh-in passed {{kg}} kg, your average will follow.",
  },
};
