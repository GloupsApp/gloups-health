import type { LegalSection } from "./legal";
import { publishedOn } from "./legal";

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
            "Sex, height, weight, birth year, activity level, goal, target weight, time zone, meals you usually skip, and whether you're pregnant or breastfeeding",
            "When you set up the app or edit your profile",
          ],
          [
            "Food preferences",
            "Diet, allergies, dislikes, household size, kitchen equipment, time you like to spend cooking",
            "When you tell the app or the coach",
          ],
          [
            "Meals",
            "Text or photo of a meal, foods recognised, quantities, nutritional values, barcodes scanned, your corrections, meals you say you skipped, and how hungry you were",
            "When you log a meal",
          ],
          [
            "Plans",
            "Planned meals, batch cooking sessions, shopping list, favorites",
            "When you plan, shop, or save a favorite",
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
            "Which subscription you have, whether it is active, and until when. We never see your payment method",
            "If you subscribe through the App Store or Google Play",
          ],
          [
            "Technical data",
            "IP address, request logs, anonymous app events, crash reports",
            "Automatically, when you use the app",
          ],
          [
            "AI usage",
            "Which feature called the AI model, when, how much text it handled, and what it cost, without the text itself",
            "When you use an AI feature",
          ],
        ],
      },
      title: "What we collect",
    },
    {
      before: [
        "Your account, diary, conversations, and meal photos are stored by Cloudflare, in databases and file storage we restrict to the European Union. Cloudflare may log the technical identifiers of that storage elsewhere, but not what it holds. If the app crashes, it sends a report to Sentry, in the European Union.",
        "The app also keeps on your phone what it last showed you, so you can open it without a network, and what you logged that hasn't reached the server yet. It drops both after 7 days, the next time it runs, and removes them when you sign out.",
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
            "Runs our server, hosts gloups.app and my.gloups.app, stores your account, diary, conversations, and photos, resizes photos, counts anonymous app events, and runs the AI model behind meal estimates, meal tips, meal planning, and the coach",
            "Everything Gloups keeps about you, network traffic (including your IP address), the AI inputs described in section 6, and anonymous app events",
            "Global network, with storage restricted to the EU. The AI model can run outside the EU",
          ],
          [
            "Neon",
            "Hosted our database until we moved it to Cloudflare, and holds the old copy until we're sure of the move",
            "Your account, diary, and conversations as they were on the day of the move. Nothing new is sent",
            "European Union (Frankfurt, Germany)",
          ],
          [
            "Axiom",
            "Stores operational server traces, logs, and metrics",
            "Allowlisted technical fields only (route template, operation name, status code, timing, error kind). Account IDs, prompts, and error messages are stripped before export",
            "United States",
          ],
          [
            "Sentry (Functional Software, Inc.)",
            "Collects crash reports from the app",
            "The type and code of the error, where in the code it happened, the time, and the app's version. No error message, account, device name, or screen content. Your IP address carries the report, and we set Sentry not to store it",
            "European Union",
          ],
          [
            "RevenueCat",
            "Manages subscriptions",
            "Your account's random ID, never your email address, purchase details, and technical details of the app and your phone, such as their versions",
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
        "We currently use one model for all of this: Gemma 4, an open model made by Google, which Cloudflare hosts and runs for us on its service Workers AI. Workers AI runs on Cloudflare's global network, and Cloudflare doesn't offer its regional processing controls for it, so your request can be processed outside the EU. The outside companies Cloudflare lists for Workers AI are in the United States and England. Cloudflare says it keeps what we send and what the model answers only as long as it needs to answer, and doesn't use either to train AI models. It may analyze or keep some of it where its legal obligations or commitments require it. Its data processing addendum, with the EU standard contractual clauses, applies. These are the provider's commitments. This choice may change, and if the provider or its terms change, we'll update this page and ask for your consent again.",
        "Nutritional data comes from two public databases. We keep a copy of ANSES-CIQUAL on our server. Our server asks Open Food Facts about products, and sends nothing about you.",
        "AI can be wrong. Check estimates before you rely on them. Gloups and its coach don't give medical advice and don't replace a health professional. If you have an eating disorder, are pregnant, or have a medical condition or treatment, talk to a professional.",
      ],
      before: [
        "Meal estimates, meal tips, meal planning, and the coach use a third-party AI model. Only what the feature needs is sent, never your email address. Gloups doesn't keep your name, so it can't send it.",
        "Each request from the app says which language the app is set to, English or French. Our server tells the AI model that language so its answers come back in it. The language stays with the request it came with, in your history.",
      ],
      id: "ai",
      table: {
        head: ["Feature", "What's sent to the AI model"],
        rows: [
          [
            "Meal estimate",
            "Your meal photo or description, the meal's local date and time, the distance to the plate if your phone measures it, and what helps read it: your recent corrections, usual portions, and habits",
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
            "The meals to plan and their calorie and macro targets, recent meal names, household size, kitchen equipment, cooking time, whether you like new dishes, diet, allergies, and dislikes",
          ],
          [
            "Coach",
            "Your message, your conversation, and your context: goal, targets, the week's challenge, recent and planned meals, calories, meals you skip, how hungry you were, weigh-ins and weight trend, an estimate of the energy you use each day (which can come from Apple Health), habits, corrections, cooking time, whether you like new dishes, diet, allergies, dislikes, and whether you're pregnant or breastfeeding. It can also look up older days and weigh-ins to answer you",
          ],
          [
            "Scanned product with an incomplete label",
            "The product's name, brand, ingredients, and known values. Nothing about you",
          ],
        ],
      },
      title: "AI features",
    },
    {
      after: [
        "An assistant you connect isn't one of our providers. It works for you, and its company handles what it receives under its own terms and privacy policy, which may include using another AI model and processing outside the EU. Only connect assistants you trust.",
        "For now, an assistant can read a day of meals, log a meal, and record a weigh-in. With “Read your plans”, the day also shows what you planned for it, and with “Read your weight”, how your weight moved when Gloups last reviewed your target. An assistant can't correct a meal, see your shopping list, or change your plans yet, and no permission shows it your activity, how hungry you were, or the meals you skipped.",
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
          ["Read your weight", "Your weigh-ins and how they trend"],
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
          [
            "Delete a meal and its photo",
            "From the meal, in your diary. Section 9 explains what stays in your history",
          ],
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
        "Erasing your data from Settings empties the phone and starts the erasure on our server. Your account, email address, and sign-in sessions go first. Your profile, meals, photos, weight, plans, and conversations follow in the background, and the server then looks again, ten minutes apart, until it finds nothing left. What remains is a random ID and the dates it had entries on, with nothing left on our server to say whose they were. Cloudflare can restore its databases to an earlier moment for 30 days, so erased data leaves those backups after that.",
        "When you delete a single meal or weigh-in, Gloups stops showing it and removes the meal's photos. The history of changes to your diary still holds it until you erase your data.",
        "Removing the app from your phone doesn't erase what's on the server, so use Settings first.",
        "Traffic is encrypted in transit, your sign-in session is kept in your phone's secure storage, passwords are stored only as hashes, and Cloudflare encrypts what it stores for us. No system is perfectly secure. If a breach puts your data at risk, we'll tell you and the authorities as the law requires.",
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
          ["Profile, diary, and plans", "Until you erase your data"],
          ["Coach conversations", "Until you erase them or your data"],
          ["Record of your consent", "Until you erase your data"],
          [
            "Connected assistants",
            "Until you disconnect them or erase your data. An assistant's access token lasts an hour, and its renewal token at most 60 days. The name and website it registered with may stay, linked to no one",
          ],
          ["Meal photos", "Until you delete the meal"],
          ["Backups of our databases", "30 days"],
          [
            "Copy in our old database at Neon",
            "Until we delete that database, once we're sure of the move to Cloudflare. If you erase your data before then, it stays in this copy until that day",
          ],
          [
            "What the app keeps on your phone",
            "7 days after it was saved, or until you sign out. The list of meals it wrote to Apple Health, with their time, calories, and macros, stays until you sign out",
          ],
          [
            "Estimates of meals you type",
            "Kept, so that the same sentence gets the same estimate. Each is filed under a one-way code, with nothing that says who typed it, so it stays after you erase your data",
          ],
          [
            "AI usage",
            "Kept to follow our costs. When you erase your data, your account's ID is removed from it",
          ],
          [
            "Anonymous app events",
            "Three months. They hold the screen, timing, outcome, platform, and version, with no ID or health data",
          ],
          [
            "Crash reports",
            "30 days. They hold the error type, error code, code location, time, and app version, with no error message, screen content, account, or health data",
          ],
          ["Server logs and traces", "Up to 7 days"],
          [
            "IP addresses for rate limits",
            "Counted a minute at a time by Cloudflare. For stricter limits, such as sign-in attempts, we also store a count under a code made from the address, erased after about a minute",
          ],
        ],
      },
      title: "Security and retention",
    },
    {
      before: [
        "This website sets no cookies and runs no analytics or advertising. Your account at my.gloups.app sets one cookie to keep you signed in, and another that lasts five minutes while you sign in with Apple or Google. It runs no analytics or advertising either. Its fonts and images come from gloups.app itself. The early access form opens your own email app, so we only receive what you choose to send. Cloudflare processes requests to deliver the site.",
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
        "We'll update the date at the top of this page when this policy changes. If a change is significant, the app tells you the next time you open it.",
      ],
      id: "changes",
      title: "Changes to this policy",
    },
  ] satisfies readonly LegalSection[],
  summary: [
    "You sign in with an email address, Apple, or Google. Gloups keeps your address, never your name or picture.",
    "Your data is stored in the European Union, by Cloudflare.",
    "Your data is never sold, and health data is never used for advertising.",
    "AI features send your meal, planning, or coach context to an AI model that Cloudflare runs for us. This can happen outside the EU.",
    "If you connect an AI assistant, it reaches only what you allow, never your email, and you can disconnect it at any time.",
    "You can erase everything yourself from Settings, at any time. It finishes in the background.",
  ],
  updated: publishedOn,
} as const;
