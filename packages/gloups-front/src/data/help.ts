import type { LegalSection } from "./legal";
import { publishedOn } from "./legal";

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
            "In Settings, choose “Export my data”. You get your profile, meals, weigh-ins, activity, planned meals, favorites, and coach conversations, as a file on iPhone and as text to share on Android. If the export fails, or you want your photos too, write to us.",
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
  updated: publishedOn,
} as const;

export const deletion = {
  sections: [
    {
      before: [
        "Open Gloups, go to Settings, and choose “Delete all my data”, then confirm. The phone is emptied, you are signed out, and our server erases your account first, then everything on it, in the background. You don't need to keep the app open.",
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
        "To delete only part of your data and keep your account, delete a meal from your diary, a weigh-in from your weight history, or your coach conversations from the coach screen. The history of changes to your diary still holds a deleted meal or weigh-in until you erase your account.",
      ],
      id: "what",
      table: {
        head: ["Information", "What happens"],
        rows: [
          ["Account, email address, sign-in sessions", "Erased first"],
          [
            "Profile, meals, photos, weight, plans, coach conversations",
            "Erased next, in the background. Only a random ID and the dates it had entries on remain, with nothing on our server to say whose they were",
          ],
          [
            "Connected assistants and their access",
            "Erased with your account, and their access ends",
          ],
          ["Record of your consent", "Erased in the background"],
          [
            "Meals Gloups wrote to Apple Health",
            "Removed from Apple Health when you erase from the app. Weigh-ins stay there: delete them in the Health app",
          ],
          ["Backups of our databases", "Kept 30 days, then gone"],
          [
            "Copy in our old database",
            "We moved our databases to Cloudflare, and keep the old copy until we're sure of the move. What you erase before we delete it stays in it until then",
          ],
          [
            "Estimates of meals you typed, and AI usage records",
            "Kept with nothing that says they were yours",
          ],
          [
            "Server logs, anonymous app events, crash reports",
            "Kept 7 days to three months as the Privacy Policy lists. They hold no account ID or health data",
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
  updated: publishedOn,
} as const;
