import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { searchOffline } from "@/catalog/offline";

import type { Product } from "./product";

type Status = "idle" | "loading" | "ready" | "empty" | "error";

interface ProductSearchState {
  products: Product[];
  status: Status;
  search: (query: string) => Promise<void>;
  reset: () => void;
}

/** Below this many local answers, the server is asked too. */
const ENOUGH = 5;

export const useProductSearchStore = create<ProductSearchState>((set) => {
  // Only the last search may write: typing fast must not let an early answer
  // land on top of a later one.
  let latest = 0;

  return {
    products: [],
    reset: () => {
      latest += 1;
      set({ products: [], status: "idle" });
    },
    search: async (query) => {
      latest += 1;
      const mine = latest;
      set({ status: "loading" });

      // The catalogue on the phone answers first and offline; the server is
      // asked as well when the phone found only a few, which is where a
      // product missing from the download hides.
      const local = await searchOffline(query);

      if (mine !== latest) {
        return;
      }

      if (local.length >= ENOUGH) {
        set({ products: local, status: "ready" });

        return;
      }

      if (local.length > 0) {
        set({ products: local, status: "ready" });
      }

      try {
        const body = await apiFetch<{ products: Product[] }>(
          `/catalog/search?q=${encodeURIComponent(query)}`
        );

        if (mine !== latest) {
          return;
        }

        const known = new Set(local.map((product) => product.barcode));

        const products = [
          ...local,
          ...body.products.filter((product) => !known.has(product.barcode)),
        ];

        set({ products, status: products.length === 0 ? "empty" : "ready" });
      } catch {
        if (mine !== latest) {
          return;
        }

        set(
          local.length > 0
            ? { products: local, status: "ready" }
            : { products: [], status: "error" }
        );
      }
    },
    status: "idle",
  };
});
