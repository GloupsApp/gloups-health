import type { ProductScore } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { lookupOffline } from "@/catalog/offline";
import { sorted } from "@/lib/sorted";

import type { Product } from "./product";

export interface ScannedProduct {
  barcode: string;
  name: string;
  brand: string | null;
  kcalPer100: number;
  imageUrl: string | null;
  score: ProductScore | null;
  nutriscoreGrade: string | null;
}

/**
 * A barcode read again within this window is the same jar still in frame, not
 * a second one off the shelf.
 */
const REPEAT_WINDOW_MS = 4000;

type Outcome = "added" | "repeat" | "unknown" | "failed";

interface ScanSessionStore {
  products: ScannedProduct[];
  /** Set while a barcode is being looked up, so the viewfinder can say so. */
  pending: string | null;
  scan: (barcode: string) => Promise<Outcome>;
  remove: (barcode: string) => void;
  clear: () => void;
}

const lastSeen = new Map<string, number>();

export const useScanSessionStore = create<ScanSessionStore>((set, get) => ({
  clear: () => {
    lastSeen.clear();
    set({ pending: null, products: [] });
  },
  pending: null,
  products: [],
  remove: (barcode) =>
    set((state) => ({
      products: state.products.filter((one) => one.barcode !== barcode),
    })),
  scan: async (barcode) => {
    const now = Date.now();
    const seen = lastSeen.get(barcode);

    if (seen !== undefined && now - seen < REPEAT_WINDOW_MS) {
      return "repeat";
    }

    lastSeen.set(barcode, now);

    if (get().products.some((product) => product.barcode === barcode)) {
      return "repeat";
    }

    if (get().pending === barcode) {
      return "repeat";
    }

    set({ pending: barcode });

    try {
      const product =
        (await lookupOffline(barcode)) ??
        (await apiFetch<Product>(`/catalog/barcode/${barcode}`));

      set((state) => ({
        pending: null,
        // Newest first: the pile reads like a stack of things just picked up.
        products: [
          {
            barcode: product.barcode,
            brand: product.brand,
            imageUrl: product.imageUrl,
            kcalPer100: product.kcalPer100,
            name: product.name,
            nutriscoreGrade: product.nutriscoreGrade,
            score: product.score,
          },
          ...state.products,
        ],
      }));

      return "added";
    } catch (error) {
      set({ pending: null });

      // A code the base has never heard of must not be retried on every frame.
      return error instanceof Error && error.message === "api_error_404"
        ? "unknown"
        : "failed";
    }
  },
}));

/** Worst first: the pile is read to decide what not to buy. */
export const byScore = (products: ScannedProduct[]): ScannedProduct[] =>
  sorted(products, (a, b) => (b.score?.value ?? -1) - (a.score?.value ?? -1));
