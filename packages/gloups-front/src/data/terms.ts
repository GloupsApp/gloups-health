import type { LegalSection } from "./legal";

// Every statement here has to match what the product does. Change this page in
// the same pull request as any change to the plan, the free allowance, or the
// stores Gloups is sold through.
export const terms = {
  sections: [
    {
      before: [
        "These terms are the agreement between you and the publisher of Gloups for the Gloups mobile app, the website at gloups.app, and your account at my.gloups.app. Gloups is published by Maxime Bourmaud, a sole trader (entrepreneur individuel) registered in France under SIREN 991 631 607 and based in La Garnache, France.",
        "By creating an account you accept these terms. If you don't accept them, don't use Gloups.",
      ],
      id: "who",
      title: "Who we are",
    },
    {
      before: [
        "Gloups is a food diary. You log meals with a photo, a sentence, or a barcode, and Gloups estimates their calories and nutrients, keeps your weight and water, plans meals, and lets you ask an AI coach about your own diary.",
        "Gloups is for adults. You must be at least 18 to use it.",
      ],
      id: "service",
      title: "What Gloups is",
    },
    {
      before: [
        "Gloups isn't a medical device and doesn't give medical advice. It doesn't diagnose, treat, or prevent any condition, and it doesn't replace a doctor, a dietitian, or any other health professional.",
        "Meal estimates, calorie targets, and the coach's answers come from automated calculations and an AI model. They can be wrong. Check an estimate before you rely on it, and read the label when an allergy or a medical diet is at stake.",
        "Talk to a health professional before changing how you eat if you're pregnant or breastfeeding, if you have or have had an eating disorder, or if you have a medical condition or take a treatment. If Gloups makes your relationship with food harder, stop using it and ask for help.",
      ],
      id: "health",
      title: "Not medical advice",
    },
    {
      before: [
        "You need an account, which you open with an email address and a password, or with Apple or Google. Keep your sign-in details to yourself, and tell us if you think someone else has used your account.",
        "One account is for one person. The information you give about yourself should be your own.",
      ],
      id: "account",
      title: "Your account",
    },
    {
      after: [
        "The subscription renews every month, at the price shown before you confirm, until you cancel. Cancel at least 24 hours before the end of the current month to stop the next payment. You cancel in your App Store or Google Play account settings; removing the app doesn't cancel a subscription.",
        "The store that sold the subscription takes the payment and handles refunds under its own rules. We never see your payment method. If the price changes, the store tells you beforehand and you can cancel before the new price applies.",
        "If you live in the European Union, the United Kingdom, or Switzerland, you can withdraw from a subscription within 14 days of buying it, without giving a reason. Ask the store that charged you for the refund, or write to us and we'll help you get it.",
      ],
      before: [
        "Gloups is free to use, with a daily allowance of AI estimates. A paid subscription, Gloups Unlimited, removes that allowance. The app shows what each includes before you pay.",
      ],
      id: "subscription",
      table: {
        head: ["", "Free", "Gloups Unlimited"],
        rows: [
          ["Photo analyses", "3 a day", "Unlimited"],
          ["Coach requests", "A weekly allowance", "Unlimited"],
          ["Barcode scanning, manual entry, charts", "Included", "Included"],
          ["Price", "Free", "Monthly, shown in the app in your currency"],
        ],
      },
      title: "Free use and the subscription",
    },
    {
      before: [
        "What you put into Gloups stays yours: your meals, photos, messages, and measurements. You give us permission to store and process it only to provide the service to you, as the Privacy Policy describes.",
        "Don't put anything into Gloups that you have no right to share, that is unlawful, or that shows someone else without their agreement.",
      ],
      id: "content",
      title: "Your content",
    },
    {
      before: [
        "Use Gloups for yourself and as it's meant to be used. Don't try to break or overload it, get around its limits, reach another person's account, or copy its data in bulk. Don't resell it or build another service on top of it without our written agreement.",
        "We can suspend an account that does any of this. Where we can, we warn you first.",
      ],
      id: "rules",
      title: "Acceptable use",
    },
    {
      before: [
        "You can connect an AI assistant of your choice to your account and decide what it may read or change. That assistant works for you, under its own company's terms. We aren't responsible for what it does with the access you gave it. You can disconnect it at any time.",
      ],
      id: "assistants",
      title: "Assistants you connect",
    },
    {
      before: [
        "The Gloups app, its design, its name, and its texts belong to the publisher. You get a personal, non-transferable right to use the app, for as long as you follow these terms. Nutritional data comes in part from public databases, which stay under their own licences.",
      ],
      id: "ownership",
      title: "What belongs to Gloups",
    },
    {
      before: [
        "We work to keep Gloups available and correct, but we don't promise it will never be interrupted or free of errors. We may change or remove a feature. If a change takes away something you paid for, you can cancel and ask us for a refund of the time left.",
      ],
      id: "availability",
      title: "Availability and changes to the service",
    },
    {
      before: [
        "You can stop using Gloups and erase your account at any time, from Settings in the app or as the account deletion page explains. Erasing your account doesn't cancel a subscription: cancel it in the store first.",
        "We can close an account that seriously or repeatedly breaks these terms. If we stop offering Gloups, we'll tell you in advance so you can export your data.",
      ],
      id: "ending",
      title: "Ending your account",
    },
    {
      before: [
        "Nothing in these terms limits the rights the law gives you as a consumer, including the legal guarantee of conformity for digital services, or our liability where the law doesn't allow it to be limited.",
        "Within those limits, we aren't liable for decisions you make from an estimate, a target, or a coach answer, for losses we couldn't reasonably foresee, or for failures caused by events outside our control. Where our liability applies, it's limited to what you paid us in the twelve months before the event.",
      ],
      id: "liability",
      title: "Liability",
    },
    {
      before: [
        "These terms are governed by French law. If you're a consumer living in another country, you keep the protection of that country's mandatory rules, and you can bring a claim in the courts where you live.",
        "Write to us first: most problems are settled with one email. If you live in the European Union and we can't agree, you can also ask a consumer mediation body to help.",
      ],
      id: "law",
      title: "Law and disputes",
    },
    {
      before: [
        "We'll update the date at the top of this page when these terms change. If a change is significant, we'll tell you in the app before it applies. If you don't accept it, you can stop using Gloups and erase your account.",
      ],
      id: "changes",
      title: "Changes to these terms",
    },
  ] satisfies readonly LegalSection[],
  summary: [
    "Gloups is a food diary for adults. It isn't medical advice, and AI estimates can be wrong.",
    "It's free with a daily allowance of AI estimates. Gloups Unlimited is a monthly subscription you can cancel at any time in your store account.",
    "What you log stays yours, and you can export or erase it whenever you want.",
  ],
  updated: "12 November 2026",
} as const;
