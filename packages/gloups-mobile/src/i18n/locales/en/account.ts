/** Signing in, consent, onboarding, the subscription, and the settings sheets. */
export const account = {
  agents: {
    connectedOn: "connected {{date}}",
    disconnect: "Disconnect",
    disconnectBody: "It loses access to your Gloups right away.",
    disconnectName: "Disconnect {{name}}",
    disconnectTitle: "Disconnect {{name}}?",
    emptyBody:
      "In your assistant, add a connector with this address. It will send you to sign in and choose what it can do.",
    emptyTitle: "No assistants yet",
    failedBody: "{{name}} couldn’t be disconnected. Try again in a moment.",
    failedTitle: "Not disconnected",
    footnote:
      "What you open to an assistant goes to it and to the AI service that runs it, under their own terms. Disconnecting it cuts its access right away.",
    intro:
      "The AI assistants you’ve opened your Gloups to. Each one sees only what you agreed to, and never your email address.",
    loadFailed: "The list couldn’t load.",
    scopes: {
      bodyRead: "Read your weight",
      bodyWrite: "Log a weigh-in",
      mealsRead: "Read your meals",
      mealsWrite: "Log and fix your meals",
      planRead: "Read your menus and groceries",
      planWrite: "Change your menus and groceries",
    },
    title: "Connected assistants",
  },
  consent: {
    accept: "I agree",
    decline: "Decline",
    eraseFailed: {
      body: "The erase stopped partway. Try again in a moment.",
      title: "Couldn’t erase",
    },
    intro: {
      android:
        "To work, Gloups processes health data: your weight, your height, and your meals. It needs your consent.",
      ios: "To work, Gloups processes health data: your weight, your height, your meals, and what you allow in Health. It needs your consent.",
    },
    points: {
      ai: "Your meal photos, the meals and corrections you describe, your messages to the coach, and what you ask of the kitchen (ideas, weeks, batch sessions), with the useful context (meals, weight, goal, allergies), are sent to Gemma, an AI model run by Cloudflare on its global network, which can be outside the European Union. Cloudflare doesn’t use them to train AI models.",
      neverSold: "It’s never sold, or used for advertising.",
      storage: "It’s stored in the European Union.",
      withdraw:
        "You can withdraw your consent at any time by erasing your data in Settings.",
    },
    privacy: "Read the privacy policy",
    refuse: {
      body: "You can erase all your data now.",
      erase: "Erase everything",
      title: "Gloups can’t work without your consent",
    },
    saveFailed: {
      body: "Try again in a moment.",
      title: "Your consent wasn’t saved",
    },
    title: "Your health data",
  },
  dailyGoal: "Your daily goal",
  favorites: {
    edit: "Edit",
    editName: "Edit {{title}}",
    emptyBody: "Tap the star on a meal or a food to keep it here.",
    emptyTitle: "No favorites yet",
    foods: "Foods",
    itemsOne: "{{count}} food",
    itemsOther: "{{count}} foods",
    log: "Log",
    logName: "Log {{title}} today",
    logToday: "Log today",
    meals: "Meals",
    notLoggedBody: "{{title}} couldn’t be logged. Try again in a moment.",
    notLoggedTitle: "Not logged",
    remove: "Remove",
    removeBody: "Meals you’ve already logged stay put.",
    removeName: "Remove {{title}} from favorites",
    removeTitle: "Remove {{title}}?",
    rowHide: "{{title}}, {{kcal}} calories. Hide details",
    rowShow: "{{title}}, {{kcal}} calories. Show details",
    swipeHint: "Swipe a row left to edit or remove it.",
    title: "Favorites",
  },
  forget: {
    network: "No connection, nothing was erased.",
    server: "The server didn’t answer, nothing was erased.",
  },
  google: {
    continue: "Continue with Google",
  },
  health: {
    connect: "Connect",
    intro: "Moving more than usual raises your daily goal.",
    reading: "Reading...",
    reads: "Gloups reads",
    nothing: "Nothing arrived? Check what Gloups may read in the Health app.",
    rows: {
      activity: "Calories burned",
      steps: "Steps and workouts",
      weight: "Weight",
    },
    sources:
      "Garmin, Fitbit, Withings, Oura, and Polar already write to {{store}}. Nothing more to connect.",
    status: {
      daysOne: "{{count}} day synced",
      daysOther: "{{count}} days synced",
      denied: "Access denied, turn it back on in {{store}}",
      failed: "The last read failed",
      notConnected: "Not connected yet",
      unavailable: "{{store}} isn’t available on this device",
      upToDate: "Up to date, nothing new",
    },
    syncNow: "Sync now",
    title: "Health counts for you",
  },
  healthStore: {
    ios: "Health",
    iosFull: "Apple Health",
  },
  kitchen: {
    allergies: {
      footer: "Never in a recipe, sauces included.",
      title: "Allergies and intolerances",
    },
    appliances: {
      footer:
        "Recipes only use these, and make the most of them when it’s faster.",
      title: "Your appliances",
    },
    diet: "What you eat",
    dishes: "Your dishes",
    dislikes: "What you don’t like",
    dislikesPlaceholder: "Cilantro, mushrooms, offal...",
    failed: "Your kitchen wasn’t saved. Check your connection and try again.",
    fewer: "Fewer",
    householdOne: "{{count}} person",
    householdOther: "{{count}} people",
    intro: "Ideas, batch cooking, and the coach respect everything here.",
    more: "More",
    novelty: {
      classics: {
        detail: "Dishes you know, made lighter",
        label: "The classics",
      },
      new: {
        detail: "Now and then, a cuisine from elsewhere",
        label: "Something new",
      },
    },
    pantry: {
      footer: "Never added to the grocery list. Tap to remove it.",
      title: "Always in the pantry",
    },
    table: {
      footer: "Quantities are for everyone, the calories stay yours.",
      title: "At the table",
    },
    time: {
      footer: "Every recipe sticks to it: its time, its steps, its difficulty.",
      title: "The time you want to spend",
    },
    title: "Your kitchen",
  },
  measure: {
    height: "Height",
    weight: "Weight",
  },
  offline: {
    available: "{{products}} products, {{megabytes}} MB",
    catalog: "{{country}} catalog",
    countries: { fr: "France", us: "United States" },
    countryHint:
      "One country at a time. Products keep the names they have on the shelf.",
    countryTitle: "Country",
    countryUnavailable:
      "The {{country}} catalog isn’t ready yet. Try again later.",
    downloading: "Downloading",
    downloadingPercent: "Downloading {{percent}}%",
    failed: "The download didn’t finish. Nothing was kept half-done.",
    installed: "{{products}} products, added {{date}}",
    intro:
      "A country’s catalog fits on your phone. Once it’s there, a barcode reads instantly, even deep in a store with no signal.",
    removeBody: "You’ll need to download it again to scan offline.",
    removeTitle: "Delete the catalog?",
    switchBody:
      "{{megabytes}} MB to download. It replaces the {{country}} catalog.",
    switchConfirm: "Download",
    switchLabel: "{{country}} catalog on this phone",
    switchTitle: "Switch to the {{country}} catalog?",
    title: "Offline scanner",
    unavailable: "Unavailable for now",
    update: "Update · {{date}}",
    wifi: "Download it on Wi-Fi. Offline, you get the values and the score.",
  },
  onboarding: {
    body: {
      hint: "You can change it in Settings.",
      title: "Your body",
    },
    dailyGoalWouldBe: "Your daily goal would be",
    finish: "Finish",
    goal: {
      expecting:
        "During pregnancy or breastfeeding, Gloups doesn’t plan a deficit.",
      hint: "Your daily goal comes from this.",
      kiloLess: "One kilo less",
      kiloMore: "One kilo more",
      nothingToLose:
        "The healthy threshold for your height is {{floor}} kg, so there is no weight to lose. Choose to maintain or to build muscle.",
      pace: "Pace per week",
      rate: "{{rate}} kg",
      targetWeightKilos: "Target weight in kilos",
      title: "Where do you want to go?",
      tooFast:
        "That takes more than a quarter of what you burn. {{rate}} kg a week is gentler.",
      tooFastGain:
        "That is more than {{percent}}% of your weight a week, past what is advised to build muscle. {{rate}} kg a week is enough.",
      underFloor:
        "Below {{floor}} kg, you’d drop under the healthy threshold. Aim for {{floor}} kg at least.",
    },
    goals: {
      gain: {
        detail: "A light surplus, with strength training",
        label: "Build muscle",
      },
      lose: { detail: "A deficit, at the pace you pick", label: "Lose weight" },
      maintain: { detail: "Stay where you are", label: "Maintain" },
    },
    healthCard: {
      body: "You’ll just have to check.",
      connect: "Fill in from Health",
      title: "Gloups can read your height and weight in {{store}}",
    },
    hints: {
      aimHigher: "To build muscle, aim above your {{kg}} kg.",
      aimLower: "To lose weight, aim below your {{kg}} kg.",
      adultsOnly: "Gloups is made for adults, {{age}} and over.",
      height: "Between 100 and 250 cm.",
      weight: "Between 30 and 400 kg.",
      year: "A year from 1920 on.",
    },
    inCentimeters: "{{label}} in centimeters",
    inKilos: "{{label}} in kilos",
    saveFailed:
      "Your profile didn’t go through. Check your connection and try again.",
    stepCount: "{{step}} of {{total}}",
    stepLabel: "Step {{step}} of {{total}}",
    who: {
      birthYear: "Birth year",
      expecting: "Pregnant or breastfeeding",
      hint: "To estimate what your body burns.",
      notExpecting: "Not pregnant",
      title: "Who are you?",
    },
  },
  paywall: {
    alwaysFree:
      "Always free: 3 analyses a day, scanning, manual entry, and your charts.",
    included: {
      coach: "No weekly quota on your coach requests",
      photos: "No daily quota on your analyses",
    },
    legal:
      "Monthly subscription, renewed automatically every month until you cancel. Payment is charged to your {{store}} account when you confirm the purchase. To cancel, go to that account’s settings at least 24 hours before the end of the current month.",
    legalWithPrice:
      "Monthly subscription at {{price}}, renewed automatically every month until you cancel. Payment is charged to your {{store}} account when you confirm the purchase. To cancel, go to that account’s settings at least 24 hours before the end of the current month.",
    links: {
      privacy: "Privacy",
      restore: "Restore purchases",
      terms: "Terms",
    },
    noneFound: "No subscription found on your {{store}} account.",
    offerUnavailable: "The offer isn’t available right now.",
    paid: {
      body: "You have no quota on analyses or on the coach. Manage your subscription in your {{store}} account.",
      manage: "Manage my subscription",
      title: "Gloups Unlimited\nis yours",
    },
    perMonth: "{{price}} / month",
    plan: "Gloups Unlimited",
    purchaseFailed: "The purchase didn’t go through. You weren’t charged.",
    purchasePending:
      "The purchase went through. It takes a moment to reach Gloups: reopen this screen in a minute.",
    reasons: {
      coach: {
        body: "Your requests come back Monday. With a subscription, you can write to it whenever you want.",
        stay: "Wait for Monday",
        title: "Your coach, whenever you want",
      },
      low: {
        body: "With a subscription, you snap as much as you like.",
        stay: "Keep my last analysis",
        title: "One analysis left today",
      },
      quota: {
        body: "They come back tomorrow morning. With a subscription, you snap as much as you like.",
        stay: "Keep going with 3 analyses a day",
        title: "You’ve used your 3 analyses for today",
      },
      settings: {
        body: "Free, 3 analyses a day. With a subscription, you have no quota.",
        stay: "Stay on free",
        title: "Gloups Unlimited",
      },
    },
    restored: "Your subscription is back.",
    shared:
      "The AI has a limited allowance that everybody shares, subscribers included. When it runs out, analyses and the coach come back within a day or so. You can still log by hand.",
    subscribe: "Subscribe",
    unreachable: {
      appStore: "Can’t reach the App Store. Try again in a moment.",
      googlePlay: "Can’t reach Google Play. Try again in a moment.",
    },
  },
  policy: {
    body: "It now says where your journal is kept, which AI reads your meals and who runs it, who handles crash reports, and how long erasing your account takes.",
    read: "Read it",
    title: "Our privacy policy has changed",
  },
  profile: {
    activity: "Your activity",
    atThisPace: "At this pace",
    atYourPace: "At your current pace",
    bodyA11y: {
      female: "{{sex}}, {{kg}} kilos, {{cm}} centimeters, born in {{year}}",
      male: "{{sex}}, {{kg}} kilos, {{cm}} centimeters, born in {{year}}",
    },
    bornIn: {
      female: "Born in",
      male: "Born in",
    },
    breakfast: "Breakfast",
    budget: {
      adjusted: ", adjustment included",
      burn: "Your burn {{kcal}} cal",
      less: "{{kcal}} cal less",
      maintain: "As much as your body burns",
      more: "{{kcal}} cal more",
    },
    discard: {
      body: "What you changed won’t be saved.",
      confirm: "Discard",
      title: "Discard your changes?",
    },
    expecting:
      "During pregnancy or breastfeeding, Gloups doesn’t plan a deficit. Choose to maintain.",
    failed: "Saving didn’t work. Check your values and try again.",
    fix: {
      aim: "Aim for {{kg}} kg",
      maintain: "Choose to maintain",
    },
    floorFact: "Healthy threshold for your height: {{floor}} kg.",
    floorWarning:
      "Below {{floor}} kg, you’d drop under the healthy threshold for your height.",
    goal: "Your goal",
    goals: {
      gain: "Gain",
      lose: "Lose",
      maintain: "Maintain",
    },
    inUnit: "{{label}}, in {{unit}}",
    keepPace: "If you keep this pace",
    linkHealth: "Connect Health",
    maxGain:
      "Gloups suggests {{rate}} kg a week at most. Past about {{percent}}% of your weight a week, more of it may be fat.",
    maxPace:
      "Gloups suggests {{rate}} kg a week at most, to stay under a quarter of what you burn.",
    meals: "Your meals",
    minor: "Gloups calculates for adults, 18 and over.",
    no: "No",
    noDate: "No date at this pace",
    noWatch: "Without a watch, Gloups starts from a typical day.",
    pace: "Your pace",
    perDay: "{{kcal}} cal a day",
    pickTarget: "Pick a target weight",
    pregnancy: "Pregnancy or breastfeeding",
    rates: {
      byDate: "By {{date}}",
      less: "{{kcal}} fewer calories a day",
      lessShare: "{{kcal}} fewer calories a day, {{percent}}% of your burn",
      more: "{{kcal}} more calories a day",
      perWeek: "{{rate}} kg a week",
      tooFast: "Too fast",
    },
    readFromHealth: "Read from Health over 14 days. Nothing to set.",
    stayAround: "Stay around",
    targetWeightKilos: "Target weight, in kilos",
    title: "Your profile",
    typicalDay: "Typical day",
    typicalDayOnly: "Gloups starts from a typical day.",
    uncheckMeal: "Uncheck a meal you usually skip.",
    weighIn: "Your weigh-in",
    weightFollows: "Your weight follows your scale in Health.",
    yes: "Yes",
    you: "You",
  },
  sex: {
    female: "Woman",
    male: "Man",
  },
  signIn: {
    email: "Email address",
    emptyFields: "Enter your email and password.",
    newPassword: "Password, {{min}} characters or more",
    orEmail: "or with your email",
    password: "Password",
    submit: {
      signIn: "Sign in",
      signUp: "Create my account",
    },
    subtitle: {
      signIn: "Pick up your journal right where you left it.",
      signUp:
        "Your journal stays yours, and follows you from one phone to the next.",
    },
    switchMode: {
      signIn: "Create an account",
      signUp: "I already have an account",
    },
    title: {
      signIn: "Good to see you again",
      signUp: "Your account",
    },
    troubles: {
      address_invalid: "This email doesn’t look valid.",
      address_taken: "This email already has an account. Sign in instead.",
      network: "No connection. Try again once you’re online.",
      other_sign_in:
        "This email already has an account with a password. Sign in with it.",
      password_too_long: "Your password is over {{max}} characters.",
      password_too_short: "Choose a password of at least {{min}} characters.",
      refused: "Sign-in didn’t go through. Try again in a moment.",
      too_many_tries: "Too many tries in a row. Wait a minute, then try again.",
      wrong_password: "Wrong email or password.",
    },
  },
  targetWeight: "Target weight",
  welcome: {
    footnote: {
      android:
        "With Google or your email. Your first meal is logged in fifteen seconds.",
      ios: "With Apple, Google, or your email. Your first meal is logged in fifteen seconds.",
    },
    haveAccount: "I already have an account",
    sample: {
      chicken: "Grilled chicken",
      items: "3 foods",
      rice: "Basmati rice",
      sauce: "Coconut sauce",
      title: "Chicken curry",
    },
    sampleLabel:
      "Example: Chicken curry, 566 calories. Basmati rice 240 calories, grilled chicken 198 calories, coconut sauce 128 calories.",
    start: "Get started",
    subtitle: "A photo or a sentence, and it’s in your journal.",
    title: "Snap a photo.\nIt’s counted.",
  },
};
