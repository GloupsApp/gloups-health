import type { LegalSection } from "./legal";

// Every statement here has to match what the product does. Change this page in
// the same pull request as any new provider, data type, or retention period.
export const privacy = {
  sections: [
    {
      before: [
        "This policy explains how Gloups handles your information when you use the Gloups mobile app, the website at gloups.app, and your account at my.gloups.app. Gloups is published by Maxime Bourmaud, a sole trader (entrepreneur individuel) registered in France under SIREN 991 631 607 and based in La Garnache, who is the data controller.",
        "You use Gloups with an account, which you open with an email address and a password, or with Apple or Google. Gloups keeps your email address and nothing else about who you are: not your name, and not your picture, even when Apple or Google offer them. A password is kept only as a one-way hash. The app asks for your explicit consent to health data processing before you set it up, and we record the date and version of that consent so we can show it was given.",
      ],
      id: "who",
      title: "Who we are",
    },
    {
      id: "collect",
      table: {
        head: ["Information", "Examples", "When"],
        rows: [
          [
            "Account",
            "Email address, a hashed password if you choose one, the identifier Apple or Google give you if you sign in with them, and when each sign-in session ends",
            "When you create your account or sign in",
          ],
          [
            "Profile",
            "Sex, height, weight, birth year, activity level, goal, target weight, and whether you're pregnant or breastfeeding",
            "When you set up the app or edit your profile",
          ],
          [
            "Food preferences",
            "Diet, allergies, dislikes, usual portions",
            "When you tell the app or the coach",
          ],
          [
            "Meals",
            "Text or photo of a meal, foods recognised, quantities, nutritional values, barcodes scanned",
            "When you log a meal",
          ],
          ["Weight", "Weigh-ins and their dates", "When you log them"],
          [
            "Apple Health data",
            "Read: active calories, steps, weight, height, sex, date of birth. Written: meal calories, protein, carbohydrates, fat, and weigh-ins",
            "On iPhone, only for the types you allow in Apple Health",
          ],
          [
            "Coach conversations",
            "Your messages and the coach's replies",
            "When you talk to the coach",
          ],
          [
            "Connected assistants",
            "The name and website an assistant gives itself, the permissions you allowed it, when you connected it, and its access tokens, kept only as one-way hashes",
            "When you connect an AI assistant to your account",
          ],
          [
            "Subscription status",
            "Whether a subscription is active. We never see your payment method",
            "If you subscribe through the App Store or Google Play",
          ],
          [
            "Technical data",
            "IP address, request logs, anonymous app events, crash reports",
            "Automatically, when the app reaches the server",
          ],
        ],
      },
      title: "What we collect",
    },
    {
      before: [
        "Your information is stored in the European Union: your account, diary, and preferences live in a PostgreSQL database hosted by Neon in Frankfurt (Germany), and your meal photos live in Cloudflare R2 storage restricted to the European Union. The app also keeps some information on your phone so it can work smoothly. Crash reports from release builds go to a crash reporting server we run ourselves in the European Union.",
        "Some processing happens outside the EU. Section 5 lists who is involved, and section 13 explains the transfers.",
      ],
      id: "where",
      title: "Where your information is stored",
    },
    {
      after: [
        "Health data is never used for advertising or marketing. Gloups doesn't sell or rent your information, and it doesn't share it with advertisers.",
      ],
      id: "use",
      table: {
        head: ["Purpose", "Information used", "Legal basis (GDPR)"],
        rows: [
          [
            "Signing you in and keeping your account",
            "Account information",
            "Contract, Art. 6(1)(b)",
          ],
          [
            "Providing your diary, targets, and progress",
            "Profile, food preferences, meals, weight",
            "Contract, Art. 6(1)(b)",
          ],
          [
            "Processing health data, including Apple Health data",
            "Health-related information in your profile and logs",
            "Explicit consent, Art. 9(2)(a)",
          ],
          [
            "Estimating meals, suggesting and planning meals, and running the AI coach",
            "See section 6",
            "Contract, Art. 6(1)(b), and explicit consent, Art. 9(2)(a)",
          ],
          [
            "Letting an assistant you connect read or change your data",
            "What you allowed it, see section 7",
            "Explicit consent, Art. 9(2)(a), given on the connection screen",
          ],
          [
            "Keeping the service working and secure",
            "Technical data, backups",
            "Legitimate interests, Art. 6(1)(f)",
          ],
          [
            "Managing a subscription",
            "Subscription status",
            "Contract, Art. 6(1)(b)",
          ],
          [
            "Meeting a legal duty",
            "What the law requires",
            "Legal obligation, Art. 6(1)(c)",
          ],
        ],
      },
      title: "How we use your information",
    },
    {
      after: [
        "We may also disclose information when the law requires it, or to protect the safety of people or the service. If this list changes, this page changes with it.",
      ],
      before: [
        "These providers help run Gloups. Each one receives only what's listed here.",
      ],
      id: "share",
      table: {
        head: ["Provider", "What it does", "What it receives", "Location"],
        rows: [
          [
            "Cloudflare",
            "Runs the API, hosts gloups.app and my.gloups.app, stores meal photos in EU R2 storage, resizes photo thumbnails, counts anonymous app events, and runs the AI model behind meal estimates, meal tips, meal planning, and the coach",
            "Network traffic (including your IP address), meal photos, the AI inputs described in section 6, and closed-list anonymous app events",
            "Global network, with meal photos and catalog storage restricted to the EU. The AI model can run outside the EU",
          ],
          [
            "Neon",
            "Hosts the PostgreSQL database behind Gloups",
            "Your account, profile, food preferences, meals, weight, plans, connected assistant records, and coach conversations",
            "European Union (Frankfurt, Germany)",
          ],
          [
            "Axiom",
            "Stores operational server traces, logs, and metrics",
            "Allowlisted technical fields only (route template, status code, timing, error kind). Personal data, prompts, SQL text, and error messages are stripped before export",
            "United States",
          ],
          [
            "RevenueCat",
            "Manages subscriptions",
            "Your account's random ID, never your email address, and purchase details",
            "United States",
          ],
          [
            "Apple",
            "Runs the App Store, payments, Apple Health, and Sign in with Apple",
            "Payment details go directly to Apple. If you sign in with Apple, Apple confirms your email address to us, which can be a private relay address. Apple's own privacy policy applies",
            "Worldwide",
          ],
          [
            "Google",
            "Runs Sign in with Google if you choose it and, on Android, Google Play and its payments",
            "If you sign in with Google, Google confirms your email address to us. On Android, payment details go directly to Google. Google's own privacy policy applies",
            "Worldwide",
          ],
        ],
      },
      title: "Who we share it with",
    },
    {
      after: [
        "We currently use one model for all of this: Gemma 4, an open model made by Google, which Cloudflare hosts and runs for us on its service Workers AI. Workers AI runs on Cloudflare's global network, and Cloudflare doesn't offer its regional processing controls for it, so your request can be processed outside the EU. The outside companies Cloudflare lists for Workers AI are in the United States and England. Cloudflare says it keeps what we send and what the model answers only as long as it needs to answer, and doesn't use either to train AI models. It may analyze or keep some of it where its legal obligations or commitments require it. Its data processing addendum, with the EU standard contractual clauses, applies. These are the provider's commitments. This choice may change, and if the provider or its terms change, we'll update this page and tell you in the app.",
        "Your nutritional data comes from ANSES-CIQUAL and Open Food Facts, which are public databases. Our server queries them directly, so nothing personal is sent to them.",
        "AI can be wrong. Check estimates before you rely on them. Gloups and its coach don't give medical advice and don't replace a health professional. If you have an eating disorder, are pregnant, or have a medical condition or treatment, talk to a professional.",
      ],
      before: [
        "Meal estimates, meal tips, meal planning, and the coach use a third-party AI model. Only what the feature needs is sent, never your email address. Gloups doesn't keep your name, so it can't send it.",
        "Each request from the app says which language the app is set to, English or French. Our server tells the AI model that language so its answers come back in it. The language isn't saved with your account.",
      ],
      id: "ai",
      table: {
        head: ["Feature", "What's sent to the AI model"],
        rows: [
          [
            "Meal estimate",
            "Your meal photo or description, the meal's time, and what helps read it: your recent corrections, usual portions and habits, and your time zone",
          ],
          [
            "Meal correction",
            "The earlier estimate, your correction, the meal's time, and the photo when there is one",
          ],
          [
            "Meal tips",
            "The meal and its foods, your goal, and the day's calories and macros",
          ],
          [
            "Meal ideas, week plans, and batch cooking",
            "The meals to plan and their calorie and macro targets, recent meal names, household size, kitchen equipment, cooking time, diet, and allergies",
          ],
          [
            "Coach",
            "Your message, your conversation, and your context: goal, targets, recent meals and calories, weight trend, habits, diet, allergies, and dislikes",
          ],
        ],
      },
      title: "AI features",
    },
    {
      after: [
        "An assistant you connect isn't one of our providers. It works for you, and its company handles what it receives under its own terms and privacy policy, which may include using another AI model and processing outside the EU. Only connect assistants you trust.",
        "An assistant never receives your email address or your password. It gets a token that opens only what you allowed, which expires after an hour and is renewed until you disconnect it. Disconnecting it ends its access at once.",
      ],
      before: [
        "You can connect an AI assistant of your choice, such as Claude or ChatGPT, to your Gloups account. When it asks, you sign in at my.gloups.app and choose what it may do. It can then reach only that, and only while it stays connected.",
      ],
      id: "assistants",
      table: {
        head: ["Permission", "What the assistant can read or do"],
        rows: [
          [
            "Read your meals",
            "Your meals, with their calories and macros, and your day's totals and targets",
          ],
          ["Log and change meals", "Add meals for you and correct them"],
          ["Read your weight", "Your weigh-ins"],
          ["Record weigh-ins", "Add a weigh-in"],
          ["Read your plans", "Your planned meals and shopping list"],
          ["Change your plans", "Plan meals and edit your shopping list"],
        ],
      },
      title: "Assistants you connect",
    },
    {
      id: "choices",
      table: {
        head: ["Choice", "How"],
        rows: [
          ["Edit your profile", "In Settings, at any time"],
          [
            "Stop sharing Apple Health data",
            "In Apple Health, under data access for Gloups",
          ],
          ["Delete a meal and its photo", "From the meal, in your diary"],
          ["Erase coach conversations", "From the coach screen"],
          [
            "Disconnect an assistant",
            "In Settings, under connected assistants, or at my.gloups.app/agents. Its access ends at once",
          ],
          [
            "Sign out",
            "In Settings. Your account and your data stay on the server until you erase them",
          ],
          [
            "Erase everything",
            "In Settings, with “Delete all my data”. Without the app, see gloups.app/delete-account",
          ],
          ["Withdraw consent", "Erase everything from Settings, or email us"],
        ],
      },
      title: "Your choices",
    },
    {
      after: [
        "Erasing your data from Settings removes your account, email address, profile, meals, photos, weight, and conversations from the phone and the server immediately. Removing the app from your phone doesn't erase what's on the server, so use Settings first.",
        "Traffic is encrypted in transit, your sign-in session is kept in your phone's secure storage, passwords are stored only as hashes, and backups are encrypted. No system is perfectly secure. If a breach puts your data at risk, we'll tell you and the authorities as the law requires.",
      ],
      id: "retention",
      table: {
        head: ["Information", "Kept for"],
        rows: [
          ["Account and email address", "Until you erase your data"],
          [
            "Sign-in sessions",
            "Until you sign out, or 60 days after the app was last used",
          ],
          ["Profile, logs, and conversations", "Until you erase them"],
          ["Record of your consent", "Until you erase your data"],
          [
            "Connected assistants",
            "Until you disconnect them or erase your data. An assistant's access token lasts an hour, and its renewal token at most 60 days",
          ],
          ["Meal photos", "Until you delete the meal"],
          ["Backups", "Up to 90 days, then erased"],
          [
            "Anonymous app events",
            "90 days. They hold the screen, timing, error type, platform, and version, with no ID or health data",
          ],
          [
            "Crash reports",
            "14 days. They hold the error type, error code, and code location, with no error message, screen content, ID, or health data",
          ],
          ["Server logs and traces", "Up to 7 days"],
          [
            "IP addresses for rate limits",
            "Briefly, in memory. For stricter limits, such as sign-in attempts, we also store a count under a code made from the address, erased after about a minute",
          ],
        ],
      },
      title: "Security and retention",
    },
    {
      before: [
        "This website sets no cookies and runs no analytics or advertising. Your account at my.gloups.app sets one cookie, only to keep you signed in there, and runs no analytics or advertising either. Its fonts and images come from gloups.app itself. The early access form opens your own email app, so we only receive what you choose to send. Cloudflare processes requests to deliver the site.",
        "Our roadmap at gloups.canny.io is run by Canny, under its own privacy policy. Other sites we link to are also responsible for their own practices.",
      ],
      id: "website",
      title: "This website and other sites",
    },
    {
      before: [
        "Gloups is for adults. The app doesn't accept a birth year under 18, and we don't knowingly collect information from anyone younger. If you think a minor has used Gloups, email us and we'll erase it.",
      ],
      id: "minors",
      title: "Minors",
    },
    {
      after: [
        "We reply within one month, and may extend this by two months for complex requests. We may ask you to confirm the request comes from the email address on your account.",
        "You can complain to your local data protection authority. In France, that's the CNIL at cnil.fr.",
      ],
      before: [
        "If you're in the European Economic Area, the UK, or Switzerland, data protection law gives you these rights. We apply them to everyone who uses Gloups.",
      ],
      id: "rights",
      table: {
        head: ["Right", "What it means"],
        rows: [
          ["Access", "Get a copy of your information"],
          ["Rectification", "Correct what's wrong"],
          ["Erasure", "Have your information deleted"],
          ["Restriction", "Limit how we use your information"],
          ["Portability", "Receive your information in a reusable format"],
          ["Objection", "Object to processing based on legitimate interests"],
          ["Withdraw consent", "Withdrawing doesn't affect earlier processing"],
        ],
      },
      title: "Your rights",
    },
    {
      before: [
        "Subscription data and sign-in with Apple or Google are handled outside the EU, and AI requests can be, as listed in sections 5 and 6, including in the United States and possibly in other countries. Those countries may not offer the same protection as EU law. These transfers are needed to provide the features you choose to use. You can avoid AI transfers by not using meal estimates, meal tips, meal planning, or the coach. An assistant you connect may also handle your data outside the EU, under its own terms, as section 7 explains.",
      ],
      id: "transfers",
      title: "International transfers",
    },
    {
      before: [
        "Gloups calculates your calorie target and generates estimates and coaching automatically. These help you follow your own habits and have no legal or similarly significant effect on you.",
      ],
      id: "automated",
      title: "Automated processing",
    },
    {
      before: [
        "We'll update the date at the top of this page when this policy changes. If a change is significant, we'll tell you in the app before it applies.",
      ],
      id: "changes",
      title: "Changes to this policy",
    },
  ] satisfies readonly LegalSection[],
  summary: [
    "You sign in with an email address, Apple, or Google. Gloups keeps your address, never your name or picture.",
    "Your data is stored in the European Union (Neon PostgreSQL in Frankfurt and Cloudflare R2 EU).",
    "Your data is never sold, and health data is never used for advertising.",
    "AI features send your meal, planning, or coach context to an AI model that Cloudflare runs for us. This can happen outside the EU.",
    "If you connect an AI assistant, it reaches only what you allow, never your email, and you can disconnect it at any time.",
    "You can erase everything yourself from Settings, at any time.",
  ],
  updated: "24 December 2026",
} as const;
