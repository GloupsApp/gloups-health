import { llmsFullText } from "../data/seo";

export const GET = (): Response => new Response(llmsFullText);
