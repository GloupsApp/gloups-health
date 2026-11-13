import { readSession } from "@/api/session";
import { setHealthBridge } from "@/health/bridge";
import { asyncStorageQueue, setPhotoFiles } from "@/queue/store";

import { memoryFiles } from "../../test/fakes/file-system";
import { sendOrQueue, useAnalysisStore } from "./analysis";
import { fakeServer, settled } from "./testing/fake-server";
import type { StreamCall } from "./testing/fake-server";

// The phone's files stay in memory, for the whole file as they would on the phone.
setPhotoFiles(memoryFiles());

const { api: mockedFetch, stream: mockedStream } = fakeServer();

/** The request id a call sent, read from its body. */
const requestIdOf = (body: BodyInit | null | undefined): string =>
  JSON.parse(String(body)).requestId;

beforeAll(() => setHealthBridge(null));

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

/** A photo stream that answers with the plate at once. */
const plateStream = ({ emit }: StreamCall): Promise<void> => {
  emit({
    data: JSON.stringify({ meal, quota: { limit: 3, remaining: 2 } }),
    event: "done",
  });

  return Promise.resolve();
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
    const sent = requestIdOf(mockedFetch.mock.calls[0][1].body);

    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({
      cached: false,
      meal,
      quota: { limit: 3, remaining: 2 },
    });
    await useAnalysisStore.getState().flushQueue();

    expect(requestIdOf(mockedFetch.mock.calls[0][1].body)).toBe(sent);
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
  });

  it("treats a session refused before the stream as signed out, and does not send the photo again", async () => {
    mockedStream.mockRejectedValueOnce(new Error("api_error_401"));

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");

    expect(await readSession()).toBeNull();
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
    mockedStream.mockImplementationOnce(plateStream);

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");
    await settled();
    expect(mockedFetch).toHaveBeenCalledWith(
      "/meals/m1/tips",
      expect.objectContaining({ method: "POST" })
    );
    expect(useAnalysisStore.getState().tips).toHaveLength(2);

    mockedFetch.mockResolvedValueOnce({ ...meal, totalKcal: 386 });
    await useAnalysisStore
      .getState()
      .applyTip(useAnalysisStore.getState().tips[0]);

    const applied = mockedFetch.mock.calls.find(
      ([path]) => path === "/meals/m1/tips/apply"
    );

    expect(JSON.parse(String(applied?.[1].body))).toEqual(tip.action);
    expect(useAnalysisStore.getState().meal?.totalKcal).toBe(386);
    expect(useAnalysisStore.getState().tips).toEqual([]);
  });

  it("keeps the photo of a screen closed mid-analysis, and writes nothing to the next one", async () => {
    await asyncStorageQueue.write([]);
    const opened = Promise.withResolvers<StreamCall>();
    // The stream stays open until the screen closes and cuts it.
    mockedStream.mockImplementationOnce((call) => {
      opened.resolve(call);

      return Promise.withResolvers<undefined>().promise;
    });

    const analysis = useAnalysisStore.getState().analysePhoto("aGVsbG8=");
    const late = await opened.promise;
    useAnalysisStore.getState().reset();
    late.emit({
      data: JSON.stringify({ item: { name: "riz" } }),
      event: "item",
    });
    await analysis;

    expect(useAnalysisStore.getState().phase).toBe("idle");
    expect(useAnalysisStore.getState().streamedItems).toEqual([]);
    const [entry] = await asyncStorageQueue.read();
    expect(entry.id).toBe(requestIdOf(mockedStream.mock.calls[0][0].body));
    // The photo waits in a file, the list only names it.
    expect(entry.payload.startsWith("file:")).toBe(true);
  });

  it("retries the same photo under the same name after an error", async () => {
    mockedStream
      .mockRejectedValueOnce(new Error("api_error_500"))
      .mockImplementationOnce(plateStream);

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");
    expect(useAnalysisStore.getState().phase).toBe("error");

    await useAnalysisStore.getState().retry();

    expect(useAnalysisStore.getState().phase).toBe("done");

    const [first, second] = mockedStream.mock.calls.map(([call]) =>
      JSON.parse(call.body)
    );

    expect(second).toMatchObject({
      image: "aGVsbG8=",
      requestId: first.requestId,
    });
  });

  it("sends the photo with the language the app speaks", async () => {
    mockedStream.mockImplementationOnce(plateStream);

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");

    expect(mockedStream.mock.calls.at(-1)?.[0].headers).toMatchObject({
      "accept-language": "fr",
      authorization: "Bearer token",
    });
  });

  it("queues a photo whose stream broke off under the name it was sent with", async () => {
    await asyncStorageQueue.write([]);
    mockedStream.mockResolvedValueOnce(undefined);

    await useAnalysisStore.getState().analysePhoto("aGVsbG8=");

    expect(useAnalysisStore.getState().phase).toBe("queued");
    const entries = await asyncStorageQueue.read();
    expect(entries.map((entry) => entry.id)).toEqual([
      requestIdOf(mockedStream.mock.calls[0][0].body),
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
    const [[, sent], [path, init]] = mockedFetch.mock.calls;
    expect(path).toBe("/catalog/log");
    expect(JSON.parse(String(init.body))).toEqual({
      barcode: "3017620422003",
      grams: 15,
      requestId: requestIdOf(sent.body),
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
