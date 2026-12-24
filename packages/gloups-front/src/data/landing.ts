interface SampleRow {
  label: string;
  value: string;
}

export interface ProductChapter {
  action: string;
  alt: string;
  backdrop: string;
  description: string;
  detail: string;
  howTitle: string;
  id: string;
  image: string;
  label: string;
  rows: readonly SampleRow[];
  sample: string;
  step: string;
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
    action: "Add to diary",
    alt: "Nutrition summary and sample meal entries from the Gloups app",
    backdrop: "salad.jpg",
    description:
      "Take a photo, scan a barcode, or add a meal by hand. Review it in your own time.",
    detail: "Food log",
    howTitle: "Log it your way",
    id: "meals",
    image: "app-home.png",
    label: "Meals",
    rows: [
      { label: "Breakfast", value: "420 kcal" },
      { label: "Lunch", value: "610 kcal" },
      { label: "Snack", value: "180 kcal" },
    ],
    sample: "Lunch logged",
    step: "Lunch photo",
    summary:
      "Keep your meals and nutrition together in a diary that fits your day.",
    title: "Record your meals",
  },
  {
    action: "Ask Gloups",
    alt: "Example questions on the Gloups chat welcome screen",
    backdrop: "meadow.jpg",
    description:
      "Ask a question and come back to the conversation when you have a moment.",
    detail: "Suggested question",
    howTitle: "Ask when you’re curious",
    id: "coach",
    image: "app-coach.png",
    label: "Coach",
    rows: [
      { label: "Protein so far", value: "62 g" },
      { label: "Left for dinner", value: "640 kcal" },
    ],
    sample: "What could I eat for a balanced lunch?",
    step: "New conversation",
    summary:
      "Talk through a question with Gloups and pick up your conversation later.",
    title: "Talk it through with Gloups",
  },
];

export const questions: readonly Question[] = [
  {
    answer:
      "Gloups is a mobile health app for keeping a food diary and talking things through with its AI coach. It's still in development.",
    question: "What is Gloups?",
  },
  {
    answer:
      "You can keep a food diary, set nutrition goals, and chat with Gloups, its AI coach. The screens on this page are real development captures with sample data.",
    question: "What can I do in the app?",
  },
  {
    answer:
      "Not quite. We're preparing an iPhone beta. Leave your email to hear when it opens, or follow progress on the public roadmap.",
    question: "Can I try Gloups yet?",
  },
  {
    answer:
      "Take a meal photo, scan a barcode, or enter what you ate by hand. You can review the entry before adding it to your diary.",
    question: "How do I record a meal?",
  },
  {
    answer:
      "Yes. Gloups reads your diary and your goals, so its answers fit the day you're actually having.",
    question: "Does Gloups know about my meals?",
  },
  {
    answer:
      "From public food databases: ANSES-CIQUAL and Open Food Facts. For a meal photo or description, AI names the foods and their quantities.",
    question: "Where does the nutrition data come from?",
  },
  {
    answer:
      "No. Gloups isn't a doctor. For an eating disorder, a pregnancy, a treatment, or a medical condition, it says so plainly and points you to a professional.",
    question: "Does Gloups give medical advice?",
  },
  {
    answer:
      "Your data is stored in the EU, in a database in Frankfurt and photo storage restricted to the EU, and is never sold or shared with advertisers. Meal photos, coach messages, and the context the AI features need, such as your recent meals and weight trend, go to an AI model run by Cloudflare, which can process them outside the EU. You can erase everything from Settings at any time.",
    question: "What happens to my health data?",
  },
  {
    answer:
      "Yes. Your conversations are saved, so you can pick one up where you left off.",
    question: "Can I revisit a conversation?",
  },
  {
    answer:
      "Yes, please. Share a request or vote on an idea on our public roadmap. We'd especially love to hear what makes logging feel like a chore.",
    question: "Can I help shape what's next?",
  },
];
