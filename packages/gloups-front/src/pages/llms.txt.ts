import { llmsText } from "../data/seo";

export const GET = (): Response => new Response(llmsText);
