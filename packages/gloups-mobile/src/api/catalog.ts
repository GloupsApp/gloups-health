import { apiFetch } from "./client";

export interface Alternative {
  barcode: string;
  name: string;
  brand: string | null;
  nutriscoreGrade: string;
  novaGroup: number | null;
  kcalPer100: number;
  imageUrl: string | null;
}

/** Never throws: a fiche without suggestions is still a fiche. */
export async function fetchAlternatives(
  barcode: string
): Promise<Alternative[]> {
  try {
    return await apiFetch<Alternative[]>(
      `/catalog/barcode/${barcode}/alternatives`
    );
  } catch {
    return [];
  }
}
