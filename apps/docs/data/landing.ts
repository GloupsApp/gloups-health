export interface ProductChapter {
  alt: string;
  backdrop: string;
  description: string;
  detail: string;
  id: string;
  image: string;
  label: string;
  sample: string;
  summary: string;
  title: string;
}

export type ProductChapters = readonly [ProductChapter, ...ProductChapter[]];

export interface Question {
  answer: string;
  question: string;
}

export const productChapters: ProductChapters = [
  {
    alt: "Nutrition summary and sample meal entries from the Gloups app",
    backdrop: "meadow.jpg",
    description:
      "Take a photo, scan a barcode, or add a meal by hand. Review it in your own time.",
    detail: "Today’s food log",
    id: "meals",
    image: "app-home.png",
    label: "Meals",
    sample: "Lunch, remembered.",
    summary:
      "Keep your meals and nutrition together in a diary that fits your day.",
    title: "Record your meals.",
  },
  {
    alt: "Gloups water entry sheet showing a sample amount of 250 millilitres",
    backdrop: "water.jpg",
    description:
      "Record the glasses and refills that add up throughout the day.",
    detail: "Water entry",
    id: "water",
    image: "app-water.png",
    label: "Water",
    sample: "250 mL",
    summary:
      "From the first glass to the last refill, see how much water you’ve logged.",
    title: "Keep water in view.",
  },
  {
    alt: "Example questions on the Gloups chat welcome screen",
    backdrop: "hero-water-poster.jpg",
    description:
      "Ask a question and come back to the conversation when you have a moment.",
    detail: "Suggested question",
    id: "gloop",
    image: "app-gloop.png",
    label: "Gloop",
    sample: "What could I eat for a balanced lunch?",
    summary:
      "Talk through a question with Gloop and pick up your conversation later.",
    title: "Start a conversation.",
  },
];

export const questions: readonly Question[] = [
  {
    answer:
      "Gloups is a health coach in development, starting with the everyday: recording meals, keeping track of water, and chatting with Gloop. We're building a calmer way to pay attention to your daily habits.",
    question: "What is Gloups?",
  },
  {
    answer:
      "The development app includes meal photos, barcode scanning, manual food entry and review, nutrition goals, water logging, and saved text conversations with Gloop. The screens on this page are real development captures with sample data.",
    question: "What can I do in the app?",
  },
  {
    answer:
      "We're preparing an iPhone beta. Public access isn't open yet. Email contact@gloups.app to express interest, or follow the public roadmap for progress and availability updates.",
    question: "Can I try Gloups yet?",
  },
  {
    answer:
      "Not yet. Gloop currently supports text conversations. Coaching informed by your diary is a planned next step; it doesn't currently read your food log or take actions for you.",
    question: "Does Gloop know about my meals?",
  },
  {
    answer:
      "Yes, please. Our public roadmap is where you can share a request, vote on an idea, and follow what we're working on. We'd especially love to hear what makes recording meals and water feel like a chore.",
    question: "Can I help shape what's next?",
  },
];
