import {
  shoppingItemSchema,
  shoppingListSchema,
  parse,
} from "@gloups/contracts";
import type { ShoppingItem } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";

interface ShoppingState {
  items: ShoppingItem[];
  load: () => Promise<void>;
  add: (name: string, quantity: string | null) => Promise<void>;
  /** Everything a planned meal needs, minus what is already waiting. */
  addFromPlanned: (plannedMealId: string) => Promise<void>;
  check: (id: string, checked: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: (onlyChecked: boolean) => Promise<void>;
}

export const useShoppingStore = create<ShoppingState>((set, get) => ({
  add: async (name, quantity) => {
    try {
      const body = await apiFetch("/shopping", {
        body: JSON.stringify({ name, quantity }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      set((state) => ({
        items: [...state.items, parse(shoppingItemSchema, body)],
      }));
    } catch {
      // Nothing added, nothing to undo.
    }
  },

  addFromPlanned: async (plannedMealId) => {
    try {
      const body = await apiFetch(`/shopping/planned/${plannedMealId}`, {
        method: "POST",
      });

      set({ items: parse(shoppingListSchema, body).items });
    } catch {
      // The list stays as it was.
    }
  },

  check: async (id, checked) => {
    // Ticking in a shop has to answer under the thumb, network or not.
    set((state) => ({
      items: state.items.map((item) =>
        item.id === id ? { ...item, checked } : item
      ),
    }));

    try {
      await apiFetch(`/shopping/${id}`, {
        body: JSON.stringify({ checked }),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      });
    } catch {
      await get().load();
    }
  },

  clear: async (onlyChecked) => {
    set((state) => ({
      items: onlyChecked ? state.items.filter((item) => !item.checked) : [],
    }));

    try {
      await apiFetch(onlyChecked ? "/shopping?only=checked" : "/shopping", {
        method: "DELETE",
      });
    } catch {
      await get().load();
    }
  },

  items: [],

  load: async () => {
    try {
      const body = await apiFetch("/shopping");
      const { items } = parse(shoppingListSchema, body);

      // The same list keeps the same array, so nothing drawn from it redraws.
      if (JSON.stringify(items) !== JSON.stringify(get().items)) {
        set({ items });
      }
    } catch {
      // The list on screen stays as it was.
    }
  },

  remove: async (id) => {
    set((state) => ({ items: state.items.filter((item) => item.id !== id) }));

    try {
      await apiFetch(`/shopping/${id}`, { method: "DELETE" });
    } catch {
      await get().load();
    }
  },
}));
