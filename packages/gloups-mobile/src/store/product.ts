import type {
  AdditiveRisk,
  Meal,
  NutrientFinding,
  ProductScore,
} from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { lookupOffline } from "@/catalog/offline";

import { sendOrQueue } from "./analysis";

export interface Portion {
  label: string;
  grams: number;
}

export interface AdditiveFacts {
  code: string;
  name: string;
  risk: AdditiveRisk;
  adi: string | null;
  sourceUrl: string | null;
}

export interface Product {
  barcode: string;
  name: string;
  brand: string | null;
  kcalPer100: number;
  proteinPer100: number;
  carbPer100: number;
  fatPer100: number;
  fiberPer100: number;
  alcoholPer100: number;
  sugarsPer100: number | null;
  satFatPer100: number | null;
  saltPer100: number | null;
  nutriscoreGrade: string | null;
  novaGroup: number | null;
  organic: boolean;
  allergens: string[];
  ingredients: string | null;
  imageUrl: string | null;
  portions: Portion[];
  /** Null when Open Food Facts has no Nutri-Score for this product. */
  score: ProductScore | null;
  additiveFacts: AdditiveFacts[];
  nutrients: NutrientFinding[];
}

/** 'error' is a product that could not be read; a failed save keeps the product and sets saveError. */
type Status = "idle" | "loading" | "ready" | "unknown" | "error" | "logged";

interface ProductStore {
  status: Status;
  product: Product | null;
  grams: number;
  /** The meal made; null once logged when it waits in the queue instead. */
  meal: Meal | null;
  /** Logged offline: it leaves with the queue once the network is back. */
  queued: boolean;
  /** Set when the save failed, for the screen to say so beside the product and offer it again. */
  saveError: boolean;
  lookup: (barcode: string) => Promise<void>;
  setGrams: (grams: number) => void;
  log: () => Promise<void>;
  reset: () => void;
}

const GRAM_STEP = 10;

/** Only the last barcode read may write: a slow answer for the one before must not replace it. */
let latestLookup = 0;

export const useProductStore = create<ProductStore>((set, get) => ({
  grams: 100,
  log: async () => {
    const { product, grams } = get();

    if (!product) {
      return;
    }

    set({ saveError: false });

    const result = await sendOrQueue("/catalog/log", {
      barcode: product.barcode,
      eatenAt: new Date().toISOString(),
      grams,
    });

    if (get().product !== product) {
      return;
    }

    if (result.status === "error") {
      set({ saveError: true });
    } else {
      set({
        meal: result.status === "logged" ? result.meal : null,
        queued: result.status === "queued",
        status: "logged",
      });
    }
  },
  lookup: async (barcode) => {
    latestLookup += 1;
    const mine = latestLookup;
    set({
      meal: null,
      product: null,
      queued: false,
      saveError: false,
      status: "loading",
    });

    // Start on the declared serving when there is one: that is what people eat.
    const show = (product: Product) =>
      set({
        grams:
          product.portions.find((portion) => portion.grams !== 100)?.grams ??
          100,
        product,
        status: "ready",
      });

    // The downloaded catalogue answers first: in an aisle the network is the
    // slow part when it is there at all.
    const local = await lookupOffline(barcode);

    if (mine !== latestLookup) {
      return;
    }

    if (local !== null) {
      show(local);

      return;
    }

    try {
      const product = await apiFetch<Product>(`/catalog/barcode/${barcode}`);

      if (mine === latestLookup) {
        show(product);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";

      if (mine === latestLookup) {
        set({ status: message === "api_error_404" ? "unknown" : "error" });
      }
    }
  },
  meal: null,
  product: null,
  queued: false,
  reset: () => {
    latestLookup += 1;
    set({
      grams: 100,
      meal: null,
      product: null,
      queued: false,
      saveError: false,
      status: "idle",
    });
  },
  saveError: false,
  setGrams: (grams) => set({ grams: Math.max(GRAM_STEP, Math.round(grams)) }),
  status: "idle",
}));

/** A number to the tenth; the screen writes it with a French decimal comma. */
export const scaleToGrams = (per100: number, grams: number): number =>
  Math.round(per100 * (grams / 100) * 10) / 10;
