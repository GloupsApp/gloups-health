/** Signing in, consent, onboarding, the subscription, and the settings sheets. */
export const account = {
  sex: {
    male: "Man",
    female: "Woman",
  },
  measure: {
    height: "Height",
    weight: "Weight",
  },
  dailyGoal: "Your daily goal",
  targetWeight: "Target weight",
  healthStore: {
    ios: "Health",
    iosFull: "Apple Health",
  },
  google: {
    continue: "Continue with Google",
  },
  forget: {
    network: "No connection, nothing was erased.",
    server: "The server didn’t answer, nothing was erased.",
  },
  welcome: {
    title: "Snap a photo.\nIt’s counted.",
    subtitle: "A photo or a sentence, and it’s in your journal.",
    sampleLabel:
      "Example: Chicken curry, 566 calories. Basmati rice 240 calories, grilled chicken 198 calories, coconut sauce 128 calories.",
    sample: {
      title: "Chicken curry",
      items: "3 foods",
      rice: "Basmati rice",
      chicken: "Grilled chicken",
      sauce: "Coconut sauce",
    },
    start: "Get started",
    haveAccount: "I already have an account",
    footnote:
      "With Apple, Google, or your email. Your first meal is logged in fifteen seconds.",
  },
  signIn: {
    troubles: {
      wrong_password: "Wrong email or password.",
      address_taken: "This email already has an account. Sign in instead.",
      address_invalid: "This email doesn’t look valid.",
      password_too_short: "Choose a password of at least {{min}} characters.",
      password_too_long: "Your password is over {{max}} characters.",
      other_sign_in:
        "This email already has an account with a password. Sign in with it.",
      too_many_tries: "Too many tries in a row. Wait a minute, then try again.",
      refused: "Sign-in didn’t go through. Try again in a moment.",
      network: "No connection. Try again once you’re online.",
    },
    emptyFields: "Enter your email and password.",
    title: {
      signUp: "Your account",
      signIn: "Good to see you again",
    },
    subtitle: {
      signUp:
        "Your journal stays yours, and follows you from one phone to the next.",
      signIn: "Pick up your journal right where you left it.",
    },
    orEmail: "or with your email",
    email: "Email address",
    password: "Password",
    newPassword: "Password, {{min}} characters or more",
    submit: {
      signUp: "Create my account",
      signIn: "Sign in",
    },
    switchMode: {
      signUp: "I already have an account",
      signIn: "Create an account",
    },
  },
  consent: {
    points: {
      storage: "It’s stored on a private server in France.",
      ai: "Your meal photos and your messages to the coach, with the useful context (meals, weight, goal, allergies), are sent to Claude, an AI model run by Anthropic in the United States. Anthropic doesn’t use them to train its models.",
      neverSold: "It’s never sold, or used for advertising.",
      withdraw:
        "You can withdraw your consent at any time by erasing your data in Settings.",
    },
    saveFailed: {
      title: "Your consent wasn’t saved",
      body: "Try again in a moment.",
    },
    refuse: {
      title: "Gloups can’t work without your consent",
      body: "You can erase all your data now.",
      erase: "Erase everything",
    },
    eraseFailed: {
      title: "Couldn’t erase",
      body: "The erase stopped partway. Try again in a moment.",
    },
    title: "Your health data",
    intro:
      "To work, Gloups processes health data: your weight, your height, your meals, and what you allow in Health. It needs your consent.",
    accept: "I agree",
    privacy: "Read the privacy policy",
    decline: "Decline",
  },
  onboarding: {
    goals: {
      lose: { label: "Lose weight", detail: "About 0.5 kg a week" },
      maintain: { label: "Maintain", detail: "Stay where you are" },
      gain: { label: "Build muscle", detail: "A light surplus, more protein" },
    },
    hints: {
      year: "A year from 1920 on.",
      adultsOnly: "Gloups is made for adults, {{age}} and over.",
      height: "Between 100 and 250 cm.",
      weight: "Between 30 and 400 kg.",
    },
    stepLabel: "Step {{step}} of {{total}}",
    stepCount: "{{step}} of {{total}}",
    who: {
      title: "Who are you?",
      hint: "To estimate what your body burns.",
      notExpecting: "Not pregnant",
      expecting: "Pregnant or breastfeeding",
      birthYear: "Birth year",
    },
    healthCard: {
      title: "Gloups can read your height and weight in {{store}}",
      body: "You’ll just have to check.",
      connect: "Connect",
    },
    body: {
      title: "Your body",
      hint: "You can change it in Settings.",
    },
    goal: {
      title: "Where do you want to go?",
      hint: "Your daily goal comes from this.",
      expecting:
        "During pregnancy or breastfeeding, Gloups doesn’t plan a deficit.",
      targetWeightKilos: "Target weight in kilos",
      kiloLess: "One kilo less",
      kiloMore: "One kilo more",
      pace: "Pace per week",
      rate: "{{rate}} kg",
      tooFast: "Too fast to keep up. {{rate}} kg a week would hold better.",
      underFloor:
        "Below {{floor}} kg, you’d drop under the healthy threshold. Aim for {{floor}} kg at least.",
    },
    saveFailed:
      "Your profile didn’t go through. Check your connection and try again.",
    dailyGoalWouldBe: "Your daily goal would be",
    finish: "Finish",
    inCentimeters: "{{label}} in centimeters",
    inKilos: "{{label}} in kilos",
  },
  paywall: {
    included: {
      photos: "Unlimited photo analyses",
      coach: "Unlimited coach requests",
    },
    reasons: {
      quota: {
        title: "You’ve used your 3 analyses for today",
        body: "They come back tomorrow morning. With a subscription, you snap as much as you like.",
        closed: "They come back tomorrow morning. Unlimited is coming soon.",
        stay: "Keep going with 3 analyses a day",
      },
      low: {
        title: "One analysis left today",
        body: "With a subscription, you snap as much as you like.",
        closed:
          "Your 3 analyses come back tomorrow morning. Unlimited is coming soon.",
        stay: "Keep my last analysis",
      },
      settings: {
        title: "Gloups Unlimited",
        body: "Free, 3 analyses a day. With a subscription, everything is unlimited.",
        closed: "Free, 3 analyses a day. Unlimited is coming soon.",
        stay: "Stay on free",
      },
      coach: {
        title: "Your coach, whenever you want",
        body: "Your requests come back Monday. With a subscription, you can write to it whenever you want.",
        closed: "Your requests come back Monday. Unlimited is coming soon.",
        stay: "Wait for Monday",
      },
    },
    notAvailable: "Subscriptions aren’t available in this version yet.",
    restored: "Your subscription is back.",
    noneFound: "No subscription found on your {{store}} account.",
    unreachable: {
      googlePlay: "Can’t reach Google Play. Try again in a moment.",
      appStore: "Can’t reach the App Store. Try again in a moment.",
    },
    purchasePending:
      "The purchase went through. It takes a moment to reach Gloups: reopen this screen in a minute.",
    offerUnavailable: "The offer isn’t available right now.",
    purchaseFailed: "The purchase didn’t go through. You weren’t charged.",
    paid: {
      title: "Gloups Unlimited\nis yours",
      body: "Unlimited analyses and coach. Manage your subscription in your {{store}} account.",
      manage: "Manage my subscription",
    },
    plan: "Gloups Unlimited",
    soon: "Soon",
    perMonth: "{{price}} / month",
    alwaysFree:
      "Always free: 3 analyses a day, scanning, manual entry, and your charts.",
    subscribe: "Subscribe",
    legal:
      "Monthly subscription, renewed automatically every month until you cancel. Payment is charged to your {{store}} account when you confirm the purchase. To cancel, go to that account’s settings at least 24 hours before the end of the current month.",
    legalWithPrice:
      "Monthly subscription at {{price}}, renewed automatically every month until you cancel. Payment is charged to your {{store}} account when you confirm the purchase. To cancel, go to that account’s settings at least 24 hours before the end of the current month.",
    links: {
      terms: "Terms",
      privacy: "Privacy",
      restore: "Restore purchases",
    },
  },
  agents: {
    scopes: {
      mealsRead: "Read your meals",
      mealsWrite: "Log and fix your meals",
      bodyRead: "Read your weight",
      bodyWrite: "Log a weigh-in",
      planRead: "Read your menus and groceries",
      planWrite: "Change your menus and groceries",
    },
    disconnectTitle: "Disconnect {{name}}?",
    disconnectBody: "It loses access to your Gloups right away.",
    disconnect: "Disconnect",
    disconnectName: "Disconnect {{name}}",
    failedTitle: "Not disconnected",
    failedBody: "{{name}} couldn’t be disconnected. Try again in a moment.",
    title: "Connected assistants",
    intro:
      "The AI assistants you’ve opened your Gloups to. Each one sees only what you agreed to, and never your email address.",
    loadFailed: "The list couldn’t load.",
    emptyTitle: "No assistants yet",
    emptyBody:
      "In your assistant, add a connector with this address. It will send you to sign in and choose what it can do.",
    connectedOn: "connected {{date}}",
    footnote:
      "What you open to an assistant goes to it and to the AI service that runs it, under their own terms. Disconnecting it cuts its access right away.",
  },
  offline: {
    removeTitle: "Delete the catalog?",
    removeBody: "You’ll need to download it again to scan offline.",
    title: "Offline scanner",
    intro:
      "A country’s catalog fits on your phone. Once it’s there, a barcode reads instantly, even deep in a store with no signal.",
    catalog: "{{country}} catalog",
    downloading: "Downloading",
    downloadingPercent: "Downloading {{percent}}%",
    installed: "{{products}} products, added {{date}}",
    unavailable: "Unavailable for now",
    available: "{{products}} products, {{megabytes}} MB",
    switchLabel: "{{country}} catalog on this phone",
    update: "Update · {{date}}",
    failed: "The download didn’t finish. Nothing was kept half-done.",
    wifi: "Download it on Wi-Fi. Offline, you get the values and the score.",
    countries: { fr: "France", us: "United States" },
    countryTitle: "Country",
    countryHint:
      "One country at a time. Products keep the names they have on the shelf.",
    countryUnavailable:
      "The {{country}} catalog isn’t ready yet. Try again later.",
    switchTitle: "Switch to the {{country}} catalog?",
    switchBody:
      "{{megabytes}} MB to download. It replaces the {{country}} catalog.",
    switchConfirm: "Download",
  },
  health: {
    rows: {
      activity: "Calories burned",
      weight: "Weight",
      steps: "Steps and workouts",
    },
    title: "Health counts for you",
    intro: "Moving more than usual raises your daily goal.",
    reading: "Reading...",
    syncNow: "Sync now",
    connect: "Connect",
    reads: "Gloups reads",
    sources:
      "Garmin, Fitbit, Withings, Oura, and Polar already write to {{store}}. Nothing more to connect.",
    status: {
      notConnected: "Not connected yet",
      upToDate: "Up to date, nothing new",
      daysOne: "{{count}} day synced",
      daysOther: "{{count}} days synced",
      denied: "Access denied, turn it back on in {{store}}",
      unavailable: "{{store}} isn’t available on this device",
      failed: "The last read failed",
    },
  },
  favorites: {
    edit: "Edit",
    remove: "Remove",
    editName: "Edit {{title}}",
    removeName: "Remove {{title}} from favorites",
    rowShow: "{{title}}, {{kcal}} calories. Show details",
    rowHide: "{{title}}, {{kcal}} calories. Hide details",
    logName: "Log {{title}} today",
    log: "Log",
    logToday: "Log today",
    removeTitle: "Remove {{title}}?",
    removeBody: "Meals you’ve already logged stay put.",
    notLoggedTitle: "Not logged",
    notLoggedBody: "{{title}} couldn’t be logged. Try again in a moment.",
    title: "Favorites",
    emptyTitle: "No favorites yet",
    emptyBody: "Tap the star on a meal or a food to keep it here.",
    meals: "Meals",
    foods: "Foods",
    itemsOne: "{{count}} food",
    itemsOther: "{{count}} foods",
    swipeHint: "Swipe a row left to edit or remove it.",
  },
  kitchen: {
    novelty: {
      classics: {
        label: "The classics",
        detail: "Dishes you know, made lighter",
      },
      new: {
        label: "Something new",
        detail: "Now and then, a cuisine from elsewhere",
      },
    },
    dislikes: "What you don’t like",
    dislikesPlaceholder: "Cilantro, mushrooms, offal...",
    title: "Your kitchen",
    intro: "Ideas, batch cooking, and the coach respect everything here.",
    table: {
      title: "At the table",
      footer: "Quantities are for everyone, the calories stay yours.",
    },
    householdOne: "{{count}} person",
    householdOther: "{{count}} people",
    fewer: "Fewer",
    more: "More",
    time: {
      title: "The time you want to spend",
      footer: "Every recipe sticks to it: its time, its steps, its difficulty.",
    },
    dishes: "Your dishes",
    diet: "What you eat",
    allergies: {
      title: "Allergies and intolerances",
      footer: "Never in a recipe, sauces included.",
    },
    pantry: {
      title: "Always in the pantry",
      footer: "Never added to the grocery list. Tap to remove it.",
    },
    appliances: {
      title: "Your appliances",
      footer:
        "Recipes only use these, and make the most of them when it’s faster.",
    },
  },
  profile: {
    breakfast: "Breakfast",
    failed: "Saving didn’t work. Check your values and try again.",
    goals: {
      lose: "Lose",
      maintain: "Maintain",
      gain: "Gain",
    },
    discard: {
      title: "Discard your changes?",
      body: "What you changed won’t be saved.",
      confirm: "Discard",
    },
    rates: {
      perWeek: "{{rate}} kg a week",
      byDate: "By {{date}}",
      less: "{{kcal}} fewer calories a day",
      lessShare: "{{kcal}} fewer calories a day, {{percent}}% of your burn",
      more: "{{kcal}} more calories a day",
      tooFast: "Too fast",
    },
    fix: {
      maintain: "Choose to maintain",
      aim: "Aim for {{kg}} kg",
    },
    title: "Your profile",
    goal: "Your goal",
    expecting:
      "During pregnancy or breastfeeding, Gloups doesn’t plan a deficit. Choose to maintain.",
    stayAround: "Stay around",
    weighIn: "Your weigh-in",
    targetWeightKilos: "Target weight, in kilos",
    atThisPace: "At this pace",
    atYourPace: "At your current pace",
    pickTarget: "Pick a target weight",
    noDate: "No date at this pace",
    floorWarning:
      "Below {{floor}} kg, you’d drop under the healthy threshold for your height.",
    floorFact: "Healthy threshold for your height: {{floor}} kg.",
    pace: "Your pace",
    keepPace: "If you keep this pace",
    maxPace:
      "Sustainable max: {{rate}} kg a week. Past that, the weight comes back fast.",
    you: "You",
    bodyA11y: {
      female: "{{sex}}, {{kg}} kilos, {{cm}} centimeters, born in {{year}}",
      male: "{{sex}}, {{kg}} kilos, {{cm}} centimeters, born in {{year}}",
    },
    pregnancy: "Pregnancy or breastfeeding",
    no: "No",
    yes: "Yes",
    bornIn: {
      female: "Born in",
      male: "Born in",
    },
    weightFollows: "Your weight follows your scale in Health.",
    activity: "Your activity",
    typicalDay: "Typical day",
    perDay: "{{kcal}} cal a day",
    readFromHealth: "Read from Health over 14 days. Nothing to set.",
    noWatch: "Without a watch, Gloups starts from a typical day.",
    typicalDayOnly: "Gloups starts from a typical day.",
    linkHealth: "Connect Health",
    meals: "Your meals",
    uncheckMeal: "Uncheck a meal you usually skip.",
    minor: "Gloups calculates for adults, 18 and over.",
    budget: {
      maintain: "As much as your body burns",
      burn: "Your burn {{kcal}} cal",
      less: "{{kcal}} cal less",
      more: "{{kcal}} cal more",
      adjusted: ", adjustment included",
    },
    inUnit: "{{label}}, in {{unit}}",
  },
};
