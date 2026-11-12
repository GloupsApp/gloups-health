import type { LegalSection } from "./legal";

// The stores link to both pages. Keep the button names in step with the app's
// English strings, and the steps in step with what Settings actually does.
export const support = {
  sections: [
    {
      before: [
        "Write to hello@gloups.app, in English or French. We answer within two working days. Say which phone you use and what you were doing, and attach a screenshot if you can. Don't send health details we don't need.",
      ],
      id: "contact",
      title: "Contact us",
    },
    {
      id: "common",
      table: {
        head: ["Question", "Answer"],
        rows: [
          [
            "An estimate looks wrong",
            "Open the meal and correct the food or the quantity. AI estimates can be wrong, so check them before you rely on them.",
          ],
          [
            "I can't sign in",
            "Use the same way you signed up with: Apple, Google, or your email address and password. If you used Apple's private relay address, sign in with Apple again.",
          ],
          [
            "I paid but the app still shows the free plan",
            "In Settings, choose “Restore purchases”. Make sure the phone is signed in to the store account that bought the subscription.",
          ],
          [
            "How do I cancel my subscription?",
            "In your App Store or Google Play account settings, under subscriptions. Removing the app doesn't cancel it.",
          ],
          [
            "How do I get a refund?",
            "The store that charged you handles refunds. Ask it directly, or write to us and we'll point you to the right page.",
          ],
          [
            "How do I get a copy of my data?",
            "In Settings, choose “Export my data”. You get one file with everything on your account.",
          ],
          [
            "How do I delete my account?",
            "In Settings, choose “Delete all my data”. The account deletion page at gloups.app/delete-account explains what is erased and how to ask without the app.",
          ],
        ],
      },
      title: "Common questions",
    },
    {
      before: [
        "Gloups doesn't give medical advice. For a question about your health, your weight, or a diet, ask a health professional.",
      ],
      id: "health",
      title: "Health questions",
    },
  ] satisfies readonly LegalSection[],
  updated: "12 November 2026",
} as const;

export const deletion = {
  sections: [
    {
      before: [
        "Open Gloups, go to Settings, and choose “Delete all my data”, then confirm. Your account and everything on it are erased from the phone and from our server at once.",
      ],
      id: "in-app",
      title: "Delete your account in the app",
    },
    {
      before: [
        "If you no longer have the app, write to hello@gloups.app from the email address on your account, with the subject “Delete my account”. We may ask you to confirm from that address. We erase the account within 30 days and tell you when it's done.",
        "If you signed in with Apple's private relay address, send the request from an address you can receive mail on and tell us you used Sign in with Apple, so we can find the account with you.",
      ],
      id: "by-email",
      title: "Delete your account without the app",
    },
    {
      after: [
        "Erasing your account doesn't cancel a subscription. Cancel it in your App Store or Google Play account settings first.",
        "To delete only part of your data and keep your account, delete a meal from your diary, a weigh-in from your weight history, or your coach conversations from the coach screen.",
      ],
      id: "what",
      table: {
        head: ["Information", "What happens"],
        rows: [
          ["Account, email address, sign-in sessions", "Erased at once"],
          [
            "Profile, meals, photos, water, weight, plans, coach conversations",
            "Erased at once",
          ],
          [
            "Connected assistants and their access",
            "Erased at once, and their access ends",
          ],
          ["Record of your consent", "Erased at once"],
          [
            "Meals Gloups wrote to Apple Health",
            "Removed from Apple Health when you erase from the app",
          ],
          [
            "Encrypted backups",
            "Kept up to 90 days, then erased. They aren't used for anything else",
          ],
          [
            "Server logs, anonymous app events, crash reports",
            "Kept 7 to 90 days as the Privacy Policy lists. They hold no account ID or health data",
          ],
          [
            "Subscription records",
            "Kept by the store and by our subscription provider under a random ID, as the law on accounting requires",
          ],
        ],
      },
      title: "What is erased and what is kept",
    },
  ] satisfies readonly LegalSection[],
  updated: "12 November 2026",
} as const;
