import { create } from 'zustand';
import {
  shoppingItemSchema,
  shoppingListSchema,
  type ShoppingItem,
  parse,
} from '@gloups/contracts';
import { apiFetch } from '@/api/client';

interface ShoppingState {
  items: ShoppingItem[];
  loading: boolean;
  load: () => Promise<void>;
  add: (name: string, quantity: string | null) => Promise<void>;
  /** Everything a planned meal needs, minus what is already waiting. */
  addFromPlanned: (plannedMealId: string) => Promise<void>;
  check: (id: string, checked: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  clear: (onlyChecked: boolean) => Promise<void>;
}

export const useShoppingStore = create<ShoppingState>((set, get) => ({
  items: [],
  loading: false,

  load: async () => {
    set({ loading: true });
    try {
      const body = await apiFetch('/shopping');
      set({ items: parse(shoppingListSchema, body).items, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  add: async (name, quantity) => {
    try {
      const body = await apiFetch('/shopping', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, quantity }),
      });
      set((state) => ({ items: [...state.items, parse(shoppingItemSchema, body)] }));
    } catch {
      // Nothing added, nothing to undo.
    }
  },

  addFromPlanned: async (plannedMealId) => {
    try {
      const body = await apiFetch(`/shopping/planned/${plannedMealId}`, { method: 'POST' });
      set({ items: parse(shoppingListSchema, body).items });
    } catch {
      // The list stays as it was.
    }
  },

  check: async (id, checked) => {
    // Ticking in a shop has to answer under the thumb, network or not.
    set((state) => ({
      items: state.items.map((item) => (item.id === id ? { ...item, checked } : item)),
    }));
    try {
      await apiFetch(`/shopping/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ checked }),
      });
    } catch {
      await get().load();
    }
  },

  remove: async (id) => {
    set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
    try {
      await apiFetch(`/shopping/${id}`, { method: 'DELETE' });
    } catch {
      await get().load();
    }
  },

  clear: async (onlyChecked) => {
    set((state) => ({ items: onlyChecked ? state.items.filter((item) => !item.checked) : [] }));
    try {
      await apiFetch(onlyChecked ? '/shopping?only=checked' : '/shopping', { method: 'DELETE' });
    } catch {
      await get().load();
    }
  },
}));
