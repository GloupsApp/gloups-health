import { setHealthBridge } from "@/health/bridge";

import { useCoachStore } from "./coach";
import { fakeServer, settled } from "./testing/fake-server";
import type { StreamCall } from "./testing/fake-server";

const { api: apiFetch, stream: mockedStream } = fakeServer();

/** The next streams send these events, then end. */
const streams = (script: (emit: StreamCall["emit"]) => void): void => {
  mockedStream.mockImplementation((call) => {
    script(call.emit);

    return Promise.resolve();
  });
};

/** Answers the way the server does: the pieces, then the finished turn. */
const answers = <Done>(deltas: string[], done: Done): void => {
  streams((emit) => {
    for (const text of deltas) {
      emit({ data: JSON.stringify({ text }), event: "delta" });
    }

    emit({ data: JSON.stringify(done), event: "done" });
  });
};

beforeAll(() => setHealthBridge(null));

// Every test, in either describe, starts from an empty thread and a server
// that answers nothing until the test says what.
beforeEach(() => {
  useCoachStore.setState({
    lever: null,
    messages: [],
    remaining: null,
    status: "idle",
    step: null,
    writing: "",
  });
  apiFetch.mockReset();
  mockedStream.mockReset();
});

describe("useCoachStore", () => {
  it("shows the answer being written, then the answer", async () => {
    const seen: string[] = [];
    streams((emit) => {
      emit({
        data: JSON.stringify({ text: "Il te reste " }),
        event: "delta",
      });
      seen.push(useCoachStore.getState().writing);
      emit({
        data: JSON.stringify({ text: "950 kcal." }),
        event: "delta",
      });
      seen.push(useCoachStore.getState().writing);
      emit({
        data: JSON.stringify({
          meals: [],
          quota: { remaining: 9 },
          text: "Il te reste 950 kcal.",
        }),
        event: "done",
      });
    });

    await useCoachStore.getState().ask("j ai quoi comme marge ?");

    expect(seen).toEqual(["Il te reste ", "Il te reste 950 kcal."]);
    const state = useCoachStore.getState();
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1].content).toBe("Il te reste 950 kcal.");
    expect(state.writing).toBe("");
    expect(state.remaining).toBe(9);
  });

  it("drops what was said on the way to a tool, and keeps every meal the turn touched", async () => {
    const seen: string[] = [];
    streams((emit) => {
      emit({
        data: JSON.stringify({ text: "Je regarde ça. " }),
        event: "delta",
      });
      emit({ data: "{}", event: "reset" });
      seen.push(useCoachStore.getState().writing);
      emit({
        data: JSON.stringify({ text: "C'est noté." }),
        event: "delta",
      });
      seen.push(useCoachStore.getState().writing);
      emit({
        data: JSON.stringify({
          meals: [
            {
              action: "logged",
              id: "m1",
              title: "Café au lait",
              totalKcal: 90,
            },
            { action: "logged", id: "m2", title: "Croissant", totalKcal: 230 },
          ],
          quota: { remaining: 8 },
          text: "C'est noté.",
        }),
        event: "done",
      });
    });

    await useCoachStore
      .getState()
      .ask("note-moi un café au lait et un croissant");
    const last = useCoachStore.getState().messages.at(-1);

    expect(seen).toEqual(["", "C'est noté."]);
    expect(last?.content).toBe("C'est noté.");
    expect(last?.meals.map((meal) => meal.id)).toEqual(["m1", "m2"]);
  });

  it("takes back one meal of a turn and leaves the other", async () => {
    apiFetch.mockResolvedValueOnce(undefined);
    useCoachStore.setState({
      messages: [
        {
          content: "Notés.",
          createdAt: "2026-10-03T08:00:00.000Z",
          meals: [
            {
              action: "logged",
              id: "m1",
              title: "Café au lait",
              totalKcal: 90,
            },
            { action: "logged", id: "m2", title: "Croissant", totalKcal: 230 },
          ],
          role: "assistant",
        },
      ],
    });

    expect(await useCoachStore.getState().undo("m2")).toBe(true);
    const [{ meals }] = useCoachStore.getState().messages;
    expect(meals[0].undone).toBeUndefined();
    expect(meals[1].undone).toBe(true);
  });

  it("picks up the lever a turn chose, and keeps it when the next turn chooses none", async () => {
    const lever = {
      kind: "protein",
      target: 90,
      title: "90 g de protéines",
      weekOf: "2026-09-28",
    };

    answers(["Va pour 90 g."], {
      lever,
      meals: [],
      quota: { remaining: 7 },
      text: "Va pour 90 g.",
    });
    await useCoachStore.getState().ask("ok pour les protéines");
    expect(useCoachStore.getState().lever).toEqual(lever);

    answers(["Merci."], {
      lever: null,
      meals: [],
      quota: { remaining: 6 },
      text: "Merci.",
    });
    await useCoachStore.getState().ask("merci");
    expect(useCoachStore.getState().lever).toEqual(lever);
  });

  it("notes the plate of an answer and shows it noted", async () => {
    apiFetch.mockResolvedValueOnce({
      meal: {
        action: "logged",
        id: "m9",
        title: "Patate douce",
        totalKcal: 515,
      },
    });

    const plate = {
      items: [{ name: "patate douce", quantity: "250 g" }],
      proteinG: 40,
      title: "Ton dîner",
      totalKcal: 520,
    };

    useCoachStore.setState({
      messages: [
        {
          content: "Une assiette.",
          createdAt: "2026-10-03T08:00:00.000Z",
          id: "a1",
          meals: [],
          plate,
          role: "assistant",
        },
      ],
    });

    expect(await useCoachStore.getState().notePlate("a1")).toBe("noted");
    expect(apiFetch).toHaveBeenCalledWith(
      "/coach/messages/a1/plate",
      expect.objectContaining({ method: "POST" })
    );
    const [message] = useCoachStore.getState().messages;
    expect(message.plate?.mealId).toBe("m9");
    expect(message.meals.map((meal) => meal.id)).toEqual(["m9"]);
  });

  it("says when the plate cannot be noted for want of analyses", async () => {
    apiFetch.mockRejectedValueOnce(new Error("api_error_403"));
    expect(await useCoachStore.getState().notePlate("a1")).toBe("quota");
  });

  it("names the step the coach is on while it works, and forgets it once answered", async () => {
    const seen: (string | null)[] = [];
    streams((emit) => {
      seen.push(useCoachStore.getState().step);
      emit({
        data: JSON.stringify({ tool: "show_plate" }),
        event: "status",
      });
      seen.push(useCoachStore.getState().step);
      emit({
        data: JSON.stringify({
          lever: null,
          meals: [],
          messageId: "a2",
          plate: null,
          quota: { remaining: 5 },
          text: "Voilà.",
        }),
        event: "done",
      });
    });

    await useCoachStore.getState().ask("les quantités ?");

    expect(seen).toEqual([null, "show_plate"]);
    expect(useCoachStore.getState().step).toBeNull();
  });

  it("takes the unanswered question back on failure", async () => {
    mockedStream.mockRejectedValue(new Error("api_error_403"));

    await useCoachStore.getState().ask("encore une");

    expect(useCoachStore.getState().status).toBe("quota");
    expect(useCoachStore.getState().messages).toHaveLength(0);
    // The words typed are handed back rather than lost with the bubble.
    expect(useCoachStore.getState().failed).toBe("encore une");
  });

  it("treats a stream that stops before the end as a failure", async () => {
    streams((emit) => {
      emit({
        data: JSON.stringify({ text: "Il te" }),
        event: "delta",
      });
    });

    await useCoachStore.getState().ask("et ce soir ?");

    const state = useCoachStore.getState();
    expect(state.status).toBe("error");
    expect(state.messages).toHaveLength(0);
    expect(state.writing).toBe("");
  });
});

describe("starting over", () => {
  it("empties the thread before the request has left", async () => {
    answers(["ok"], { meals: [], quota: { remaining: 4 }, text: "ok" });
    await useCoachStore.getState().ask("et le pain ?");
    expect(useCoachStore.getState().messages).toHaveLength(2);

    apiFetch.mockResolvedValue(undefined);
    await useCoachStore.getState().clear();

    expect(useCoachStore.getState().messages).toHaveLength(0);
    expect(apiFetch).toHaveBeenCalledWith(
      "/coach/messages",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("drops the answer still being written", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    mockedStream.mockImplementation(async (call) => {
      call.emit({ data: JSON.stringify({ text: "Il te" }), event: "delta" });
      await held;
      call.emit({
        data: JSON.stringify({
          meals: [],
          quota: { remaining: 3 },
          text: "ok",
        }),
        event: "done",
      });
    });
    apiFetch.mockResolvedValue(undefined);

    const asking = useCoachStore.getState().ask("et ce soir ?");
    await settled();
    expect(useCoachStore.getState().writing).toBe("Il te");

    await useCoachStore.getState().clear();
    release(undefined);
    await asking;

    expect(useCoachStore.getState()).toMatchObject({
      failed: null,
      messages: [],
      status: "ready",
      writing: "",
    });
  });
});
