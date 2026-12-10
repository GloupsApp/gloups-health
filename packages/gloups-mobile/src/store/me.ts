import { DEFAULT_KITCHEN } from "@gloups/contracts";
import type { Kitchen } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { t } from "@/i18n";
import { pause } from "@/lib/pause";

export interface Quota {
  used: number;
  /** null means unlimited. */
  limit: number | null;
  remaining: number | null;
}

export interface Profile {
  sex: "male" | "female";
  birthYear: number;
  heightCm: number;
  weightKg: number;
  activityLevel: "sedentary" | "light" | "moderate" | "active" | "athlete";
  goal: "lose" | "maintain" | "gain";
  rateKgPerWeek: number;
  /** Null when the goal is to maintain: there is nothing to head towards. */
  targetWeightKg: number | null;
  timeZone: string;
  /** Pregnant or breastfeeding: no deficit is ever computed. */
  expecting: boolean;
  /** The meals usually gone without, a fasted morning for one. */
  skippedMoments: ("breakfast" | "lunch" | "dinner")[];
  baseBudgetKcal: number;
  proteinTargetG: number;
  carbTargetG: number;
  fatTargetG: number;
  fiberTargetG: number;
  /** What the profile spends on an ordinary day, before the goal takes its cut. */
  maintenanceKcal: number;
  safeRateKgPerWeek: number;
  /** The watch's ordinary day once Health holds a week of it; the activity level stands in until then. */
  usualMovingKcal: number | null;
  /** The fortnight reviews' correction, already counted in baseBudgetKcal. */
  adjustKcal: number;
}

/** What a person can actually change; everything else is derived on read. */
export type ProfileDraft = Omit<
  Profile,
  | "baseBudgetKcal"
  | "proteinTargetG"
  | "carbTargetG"
  | "fatTargetG"
  | "fiberTargetG"
  | "maintenanceKcal"
  | "safeRateKgPerWeek"
  | "usualMovingKcal"
  | "adjustKcal"
  | "timeZone"
>;

/** The part of a profile the person edits; the server works out the rest. */
export const toProfileDraft = ({
  baseBudgetKcal: _budget,
  proteinTargetG: _protein,
  carbTargetG: _carb,
  fatTargetG: _fat,
  fiberTargetG: _fiber,
  maintenanceKcal: _maintenance,
  safeRateKgPerWeek: _rate,
  usualMovingKcal: _moving,
  adjustKcal: _adjust,
  timeZone: _timeZone,
  ...draft
}: Profile): ProfileDraft => draft;

interface MeStore {
  status: "idle" | "loading" | "ready" | "error";
  tier: "free" | "paid";
  profile: Profile | null;
  analyses: Quota | null;
  coach: Quota | null;
  /** Appliances, table, diet and allergies: every recipe respects them. */
  kitchen: Kitchen;
  /** The version of the health consent on record, null until there is one. */
  healthConsentVersion: number | null;
  /** Joins a read already on its way; a screen showing the profile keeps it while it refreshes. */
  load: () => Promise<void>;
  /** After a purchase, reads until the server has heard from the store; true once paid. */
  waitForPaid: () => Promise<boolean>;
  saveProfile: (input: ProfileDraft) => Promise<number | null>;
  saveKitchen: (change: Partial<Kitchen>) => Promise<void>;
}

interface MePayload {
  tier: "free" | "paid";
  profile: Profile | null;
  analyses: Quota;
  coach: Quota;
  kitchen: Kitchen;
  healthConsent: { version: number; givenAt: string } | null;
}

let loadInFlight: Promise<void> | null = null;

/** Every kitchen choice is sent after the one before it, so they land in order. */
let kitchenChain: Promise<unknown> = Promise.resolve();
let latestKitchen = 0;

/** What the server last accepted, which is where a failed change falls back to. */
let savedKitchen: Kitchen | null = null;

/** Another account signed in: the kitchen the last one saved is no fallback for it. */
export const forgetSavedKitchen = (): void => {
  savedKitchen = null;
};

const PAID_POLLS = 8;
const PAID_POLL_MS = 1500;

/** The same figures keep the same objects, so nothing drawn from them redraws. */
const sameOr = <T>(previous: T, next: T): T =>
  JSON.stringify(previous) === JSON.stringify(next) ? previous : next;

/** Reads the profile again, a moment apart, until it says paid or the polls run out. */
const pollPaid = async (get: () => MeStore, poll = 0): Promise<boolean> => {
  if (poll >= PAID_POLLS) {
    return false;
  }

  // The store tells the server through a webhook, which takes a moment.
  if (poll > 0) {
    await pause(PAID_POLL_MS);
  }

  await get().load();

  if (get().tier === "paid") {
    return true;
  }

  return pollPaid(get, poll + 1);
};

export const useMeStore = create<MeStore>((set, get) => ({
  analyses: null,
  coach: null,
  healthConsentVersion: null,
  kitchen: DEFAULT_KITCHEN,
  load: () => {
    if (loadInFlight !== null) {
      return loadInFlight;
    }

    if (get().status !== "ready") {
      set({ status: "loading" });
    }

    loadInFlight = (async () => {
      try {
        const payload = await apiFetch<MePayload>("/me");
        const state = get();
        savedKitchen = payload.kitchen;
        set({
          analyses: sameOr(state.analyses, payload.analyses),
          coach: sameOr(state.coach, payload.coach),
          healthConsentVersion: payload.healthConsent?.version ?? null,
          // A change still on its way is newer than what this read saw.
          kitchen:
            latestKitchen === 0
              ? sameOr(state.kitchen, payload.kitchen)
              : state.kitchen,
          profile: sameOr(state.profile, payload.profile),
          status: "ready",
          tier: payload.tier,
        });
      } catch {
        // A profile already on screen stays usable; only a first read fails visibly.
        if (get().status !== "ready") {
          set({ status: "error" });
        }
      } finally {
        loadInFlight = null;
      }
    })();

    return loadInFlight;
  },
  profile: null,
  saveKitchen: async (change) => {
    // Shown at once: a choice that waits on the network before lighting up
    // reads as a tap that missed.
    savedKitchen ??= get().kitchen;
    set({ kitchen: { ...get().kitchen, ...change } });
    latestKitchen += 1;
    const mine = latestKitchen;
    const previous = kitchenChain;

    const sent = (async () => {
      await previous;
      const { kitchen } = get();

      try {
        await apiFetch("/kitchen", {
          body: JSON.stringify(kitchen),
          headers: { "content-type": "application/json" },
          method: "PUT",
        });
        savedKitchen = kitchen;
      } catch {
        // Only the latest change decides what is shown: an older failure must
        // not erase a newer choice.
        if (mine === latestKitchen && savedKitchen !== null) {
          set({ kitchen: savedKitchen });
        }
      }

      if (mine === latestKitchen) {
        latestKitchen = 0;
      }
    })();

    kitchenChain = sent;
    await sent;
  },
  saveProfile: async (input) => {
    try {
      const profile = await apiFetch<Profile>("/profile", {
        // The zone travels with the profile: a day has to start at the
        // person's midnight, not at the server's.
        body: JSON.stringify({
          ...input,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });

      set({ profile });

      return profile.baseBudgetKcal;
    } catch {
      return null;
    }
  },
  status: "idle",
  tier: "free",
  waitForPaid: () => pollPaid(get),
}));

export const quotaLabel = (
  quota: Pick<Quota, "remaining"> | null
): string | null => {
  if (!quota || quota.remaining === null) {
    return null;
  }

  if (quota.remaining === 0) {
    return t("home.quota.noneLeft");
  }

  return quota.remaining === 1
    ? t("home.quota.leftOne", { n: quota.remaining })
    : t("home.quota.leftMany", { n: quota.remaining });
};
