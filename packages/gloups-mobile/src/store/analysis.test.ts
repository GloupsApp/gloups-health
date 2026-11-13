import { asyncStorageQueue } from "@/queue/store";

import { sendOrQueue, useAnalysisStore } from "./analysis";

jest.mock("@/api/client", () => ({
  apiFetch: jest.fn(),
  authHeaders: jest.fn(async () => ({ authorization: "Bearer token" })),
  ensureSession: jest.fn(async () => "token"),
  languageHeaders: () => ({ "accept-language": "fr" }),
  newRequestId: () => "request-under-test",
  sessionRefused: jest.fn(async () => new Error("signed_out")),
  streamPath: (path: string) => `https://api.test${path}`,
}));

jest.mock("@/api/sse", () => ({ streamSse: jest.fn() }));

jest.mock("@/health/sync", () => ({ mirrorMealToHealth: jest.fn() }));

jest.mock("@/store/me", () => ({
  useMeStore: { getState: () => ({ load: jest.fn(async () => {}) }) },
}));

jest.mock("expo-file-system/legacy", () => {
  const files: Record<string, string> = {};

  return {
    EncodingType: { Base64: "base64" },
    deleteAsync: jest.fn(async (uri: string) => {
      delete files[uri];
    }),
    documentDirectory: "file:///docs/",
    makeDirectoryAsync: jest.fn(async () => undefined),
    readAsStringAsync: jest.fn(async (uri: string) => files[uri]),
    writeAsStringAsync: jest.fn(async (uri: string, data: string) => {
      files[uri] = data;
    }),
  };
});

import { apiFetch, sessionRefused } from "@/api/client";
import { streamSse } from "@/api/sse";

const mockedFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;
const mockedStream = streamSse as jest.MockedFunction<typeof streamSse>;

const mockedRefused = sessionRefused as jest.MockedFunction<
  typeof sessionRefused
>;

const meal = {
  carbG: 56,
  eatenAt: "2026-09-10T19:20:00.000Z",
  fatG: 17,
  id: "m1",
  items: [],
  kcalHigh: 628,
  kcalLow: 504,
  mealType: "dinner",
  proteinG: 42,
  source: "text",
  status: "analyzed",
  title: "Poulet curry, riz basmati",
  totalKcal: 566,
};

describe("useAnalysisStore", () => {
  beforeEach(() => {
    useAnalysisStore.setState({ meal: null, phase: "idle", quota: null });
    mockedFetch.mockReset();
  });

  it("lands on the result with the parsed meal", async () => {
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });

    await useAnalysisStore.getState().analyseText("poulet curry", "text");

    const state = useAnalysisStore.getState();
    expect(state.phase).toBe("done");
    expect(state.meal?.totalKcal).toBe(566);
    expect(state.meal?.eatenAt).toBeInstanceOf(Date);
    expect(state.quota?.remaining).toBe(2);
  });

  it("treats a spent quota as a refusal, not as something to retry", async () => {
    mockedFetch.mockRejectedValue(new Error("api_error_403"));
    await useAnalysisStore.getState().analyseText("une pomme", "text");
    expect(useAnalysisStore.getState().phase).toBe("quota");
  });

  it("keeps the meal for later only when the network is actually away", async () => {
    mockedFetch.mockRejectedValue(new Error("network_error"));
    await useAnalysisStore.getState().analyseText("une poire", "text");
    expect(useAnalysisStore.getState().phase).toBe("queued");
  });

  it("replays a lost send under its own name, so the server can recognise it", async () => {
    await asyncStorageQueue.write([]);
    mockedFetch.mockRejectedValue(new Error("network_error"));
    await useAnalysisStore.getState().analyseText("une poire", "text");

    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });
    await useAnalysisStore.getState().flushQueue();

    const body = JSON.parse(String(mockedFetch.mock.calls[0][1]?.body)) as {
      requestId: string;
    };

    expect(body.requestId).toBe("request-under-test");
  });

  it("sends a waiting meal once when two flushes overlap", async () => {
    await asyncStorageQueue.write([]);
    mockedFetch.mockRejectedValue(new Error("network_error"));
    await useAnalysisStore.getState().analyseText("une poire", "text");

    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });

    // The home screen flushes as it mounts and the waiting banner has a button
    // of its own: two runs that read the queue before either writes it back
    // send every entry twice, and a photo costs a full analysis each time.
    await Promise.all([
      useAnalysisStore.getState().flushQueue(),
      useAnalysisStore.getState().flushQueue(),
    ]);

    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  it("tells the screen about a waiting meal the server refused for good", async () => {
    await asyncStorageQueue.write([]);
    useAnalysisStore.setState({ dropped: [] });
    mockedFetch.mockRejectedValue(new Error("network_error"));
    await useAnalysisStore.getState().analyseText("une poire", "text");

    mockedFetch.mockReset();
    mockedFetch.mockRejectedValue(new Error("api_error_422"));
    await useAnalysisStore.getState().flushQueue();

    expect(useAnalysisStore.getState().dropped).toEqual([
      expect.objectContaining({ kind: "text", reason: "refused" }),
    ]);
    expect(useAnalysisStore.getState().pendingCount).toBe(0);
  });

  it("does not queue a meal the server actively rejected", async () => {
    // Retrying a 413 or a 400 would fail exactly the same way.
    mockedFetch.mockRejectedValue(new Error("api_error_413"));
    await useAnalysisStore.getState().analyseText("une pomme", "text");
    expect(useAnalysisStore.getState().phase).toBe("error");
  });
});

describe("photo analysis", () => {
  beforeEach(() => {
    useAnalysisStore.setState({ meal: null, phase: "idle", quota: null });
    mockedStream.mockReset();
    mockedRefused.mockClear();
  });

  it("treats a session refused before the stream as signed out, and does not send the photo again", async () => {
    mockedStream.mockRejectedValueOnce(new Error("api_error_401"));

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");

    expect(mockedRefused).toHaveBeenCalledWith("token");
    expect(mockedStream).toHaveBeenCalledTimes(1);
    expect(useAnalysisStore.getState().phase).toBe("error");
  });

  it("asks for ways to lighten the plate once it is shown, and applies one on a tap", async () => {
    const tip = {
      action: { itemId: "i2", kind: "resize", quantity: 60 },
      deltaKcal: -180,
      deltaProteinG: -6,
      text: "Moitié de sauce.",
    };

    mockedFetch.mockReset();
    mockedFetch.mockResolvedValueOnce({
      tips: [tip, { ...tip, action: { itemId: "i2", kind: "remove" } }],
    });
    mockedStream.mockImplementationOnce(async ({ onMessage }) => {
      onMessage({
        data: JSON.stringify({ meal, quota: { remaining: 2, limit: 3 } }),
        event: "done",
      });
    });

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(mockedFetch).toHaveBeenCalledWith("/meals/m1/tips", {
      method: "POST",
    });
    expect(useAnalysisStore.getState().tips).toHaveLength(2);

    mockedFetch.mockResolvedValueOnce({ ...meal, totalKcal: 386 });
    await useAnalysisStore
      .getState()
      .applyTip(useAnalysisStore.getState().tips[0]);

    expect(JSON.parse(String(mockedFetch.mock.calls[1][1]?.body))).toEqual(
      tip.action
    );
    expect(useAnalysisStore.getState().meal?.totalKcal).toBe(386);
    expect(useAnalysisStore.getState().tips).toEqual([]);
  });

  it("keeps the photo of a screen closed mid-analysis, and writes nothing to the next one", async () => {
    await asyncStorageQueue.write([]);
    let late = (): void => undefined;
    mockedStream.mockImplementationOnce(
      ({ onMessage, signal }) =>
        new Promise<void>((resolve) => {
          signal?.onAbort(() => resolve());
          late = () =>
            onMessage({
              data: JSON.stringify({ item: { name: "riz" } }),
              event: "item",
            });
        })
    );

    const analysis = useAnalysisStore.getState().analysePhoto("aGVsbG8=");
    await new Promise<void>((resolve) => setImmediate(resolve));
    useAnalysisStore.getState().reset();
    late();
    await analysis;

    expect(useAnalysisStore.getState().phase).toBe("idle");
    expect(useAnalysisStore.getState().streamedItems).toEqual([]);
    const [entry] = await asyncStorageQueue.read();
    expect(entry.id).toBe("request-under-test");
    // The photo waits in a file, the list only names it.
    expect(entry.payload.startsWith("file:")).toBe(true);
  });

  it("retries the same photo under the same name after an error", async () => {
    mockedStream
      .mockRejectedValueOnce(new Error("api_error_500"))
      .mockImplementationOnce(async ({ onMessage }) => {
        onMessage({
          data: JSON.stringify({ meal, quota: { remaining: 2, limit: 3 } }),
          event: "done",
        });
      });

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");
    expect(useAnalysisStore.getState().phase).toBe("error");

    await useAnalysisStore.getState().retry();

    expect(useAnalysisStore.getState().phase).toBe("done");

    const [first, second] = mockedStream.mock.calls.map(
      ([options]) => options.body as { requestId: string; image: string }
    );

    expect(second).toMatchObject({
      image: "aGVsbG8=",
      requestId: first.requestId,
    });
  });

  it("sends the photo with the language the app speaks", async () => {
    mockedStream.mockImplementationOnce(async ({ onMessage }) => {
      onMessage({
        data: JSON.stringify({ meal, quota: { remaining: 2, limit: 3 } }),
        event: "done",
      });
    });

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");

    expect(mockedStream.mock.calls.at(-1)?.[0].headers).toEqual({
      "accept-language": "fr",
      authorization: "Bearer token",
    });
  });

  it("queues a photo whose stream broke off under the name it was sent with", async () => {
    await asyncStorageQueue.write([]);
    mockedStream.mockResolvedValueOnce(undefined);

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");

    expect(useAnalysisStore.getState().phase).toBe("queued");
    expect((await asyncStorageQueue.read()).map((entry) => entry.id)).toEqual([
      "request-under-test",
    ]);
  });
});

describe("sendOrQueue", () => {
  beforeEach(() => mockedFetch.mockReset());

  it("keeps a scanned product for later when offline, and replays it under the same name", async () => {
    await asyncStorageQueue.write([]);
    mockedFetch.mockRejectedValueOnce(new Error("network_error"));

    const result = await sendOrQueue("/catalog/log", {
      barcode: "3017620422003",
      grams: 15,
    });

    expect(result).toEqual({ status: "queued" });
    expect(useAnalysisStore.getState().pendingCount).toBe(1);

    mockedFetch.mockResolvedValueOnce({ meal });
    expect(await useAnalysisStore.getState().flushQueue()).toBe(1);
    const [path, init] = mockedFetch.mock.calls[1];
    expect(path).toBe("/catalog/log");
    expect(JSON.parse(String(init?.body))).toEqual({
      barcode: "3017620422003",
      grams: 15,
      requestId: "request-under-test",
    });
  });

  it("says so when the server refused it", async () => {
    mockedFetch.mockRejectedValueOnce(new Error("api_error_400"));
    expect(await sendOrQueue("/meals", { items: [] })).toEqual({
      status: "error",
    });
  });

  it("keeps a scanned product for later when the catalogue is out of service", async () => {
    await asyncStorageQueue.write([]);
    mockedFetch.mockRejectedValueOnce(new Error("api_error_503"));

    expect(
      await sendOrQueue("/catalog/log", { barcode: "3017620422003", grams: 15 })
    ).toEqual({ status: "queued" });
    expect(useAnalysisStore.getState().pendingCount).toBe(1);
  });
});

describe("correction", () => {
  beforeEach(() => {
    useAnalysisStore.setState({ meal: null, phase: "idle", quota: null });
    mockedFetch.mockReset();
  });

  it("replaces the meal with the corrected one", async () => {
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });
    await useAnalysisStore.getState().analyseText("poulet curry", "text");

    mockedFetch.mockResolvedValue({
      meal: { ...meal, items: [], totalKcal: 360 },
      quota: { limit: 3, remaining: 1 },
    });
    await useAnalysisStore.getState().correct("sans la sauce");

    const state = useAnalysisStore.getState();
    expect(state.phase).toBe("done");
    expect(state.meal?.totalKcal).toBe(360);
    expect(state.quota?.remaining).toBe(1);
  });

  it("does nothing when there is no meal to correct", async () => {
    useAnalysisStore.setState({ meal: null, phase: "idle" });
    await useAnalysisStore.getState().correct("plus gros");
    expect(mockedFetch).not.toHaveBeenCalled();
    expect(useAnalysisStore.getState().phase).toBe("idle");
  });
});

describe("after a correction", () => {
  beforeEach(() => {
    useAnalysisStore.setState({ meal: null, phase: "idle", quota: null });
    mockedFetch.mockReset();
  });

  it("lands back on a result that can be confirmed", async () => {
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });
    await useAnalysisStore.getState().analyseText("poulet curry", "text");

    mockedFetch.mockResolvedValue({
      meal: { ...meal, totalKcal: 320 },
      quota: { limit: 3, remaining: 1 },
    });
    await useAnalysisStore.getState().correct("bien plus petit");

    const state = useAnalysisStore.getState();
    expect(state.phase).toBe("done");
    // The confirm button reads eatenAt as a date; a string here would throw and
    // leave the sheet open with nothing happening.
    expect(state.meal?.eatenAt).toBeInstanceOf(Date);
  });

  it("clears everything on reset so the next capture starts clean", async () => {
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });
    await useAnalysisStore.getState().analyseText("poulet curry", "text");

    useAnalysisStore.getState().reset();

    const state = useAnalysisStore.getState();
    expect(state.phase).toBe("idle");
    expect(state.meal).toBeNull();
    expect(state.streamedItems).toEqual([]);
  });
});
