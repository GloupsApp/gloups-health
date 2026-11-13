import {
  favoriteSchema,
  foodSuggestionSchema,
  parse,
  list,
} from "@gloups/contracts";
import type { Favorite, FavoriteLine, FoodSuggestion } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";

interface FavoritesStore {
  favorites: Favorite[];
  load: () => Promise<void>;
  /** Pins a whole meal, or one of its foods. Returns false if it did not take. */
  pin: (mealId: string, itemId?: string) => Promise<boolean>;
  unpin: (id: string) => Promise<void>;
  /** Renames it, or changes its lines; the snapshot is the person's to edit. */
  retouch: (
    id: string,
    patch: { title?: string; items?: FavoriteLine[] }
  ) => Promise<boolean>;
  used: (id: string) => Promise<void>;
  /** What can be added without the model: pinned foods, then recent ones. */
  search: (query: string) => Promise<FoodSuggestion[]>;
}

export const useFavoritesStore = create<FavoritesStore>((set, get) => ({
  favorites: [],

  load: async () => {
    try {
      const rows = await apiFetch<unknown[]>("/favorites");
      set({ favorites: parse(list(favoriteSchema), rows) });
    } catch {
      // A missing list is not worth a message: the rest of the screen works.
    }
  },

  pin: async (mealId, itemId) => {
    try {
      const created = parse(
        favoriteSchema,
        await apiFetch<unknown>("/favorites", {
          body: JSON.stringify({ itemId, mealId }),
          headers: { "content-type": "application/json" },
          method: "POST",
        })
      );

      set({ favorites: [created, ...get().favorites] });

      return true;
    } catch {
      return false;
    }
  },

  retouch: async (id, patch) => {
    try {
      const updated = parse(
        favoriteSchema,
        await apiFetch<unknown>(`/favorites/${id}`, {
          body: JSON.stringify(patch),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        })
      );

      set({
        favorites: get().favorites.map((one) =>
          one.id === id ? updated : one
        ),
      });

      return true;
    } catch {
      return false;
    }
  },

  search: async (query) => {
    try {
      const path =
        query.trim().length < 2
          ? "/foods"
          : `/foods?q=${encodeURIComponent(query.trim())}`;

      return parse(list(foodSuggestionSchema), await apiFetch<unknown[]>(path));
    } catch {
      return [];
    }
  },

  unpin: async (id) => {
    const kept = get().favorites.filter((favorite) => favorite.id !== id);
    set({ favorites: kept });

    try {
      await apiFetch<unknown>(`/favorites/${id}`, { method: "DELETE" });
    } catch {
      void get().load();
    }
  },

  used: async (id) => {
    try {
      await apiFetch<unknown>(`/favorites/${id}/used`, { method: "POST" });
    } catch {
      // The count is a sort order, not data worth a retry.
    }
  },
}));
