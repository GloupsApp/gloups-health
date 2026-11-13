import { scaleToGrams, useProductStore } from "./product";

jest.mock("@/api/client", () => ({ apiFetch: jest.fn() }));

jest.mock("./analysis", () => ({ sendOrQueue: jest.fn() }));

import { apiFetch } from "@/api/client";

import { sendOrQueue } from "./analysis";

const mockedFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;
const mockedSend = sendOrQueue as jest.MockedFunction<typeof sendOrQueue>;

const product = {
  barcode: "3033710065967",
  brand: "Danone",
  carbPer100: 4,
  fatPer100: 0.2,
  kcalPer100: 64,
  name: "Skyr nature",
  portions: [
    { label: "100 g", grams: 100 },
    { label: "150 g", grams: 150 },
  ],
  proteinPer100: 11,
};

describe("scaleToGrams", () => {
  it("scales a per-100 value to the eaten amount", () => {
    expect(scaleToGrams(64, 150)).toBe(96);
    expect(scaleToGrams(11, 150)).toBe(16.5);
  });
});

describe("useProductStore", () => {
  beforeEach(() => {
    useProductStore.getState().reset();
    mockedFetch.mockReset();
  });

  it("opens on the declared serving rather than on 100 g", async () => {
    mockedFetch.mockResolvedValue(product);
    await useProductStore.getState().lookup("3033710065967");

    expect(useProductStore.getState().status).toBe("ready");
    expect(useProductStore.getState().grams).toBe(150);
  });

  it("falls back to 100 g when the packaging declares nothing", async () => {
    mockedFetch.mockResolvedValue({
      ...product,
      portions: [{ grams: 100, label: "100 g" }],
    });
    await useProductStore.getState().lookup("1");

    expect(useProductStore.getState().grams).toBe(100);
  });

  it("separates an unknown barcode from a broken call", async () => {
    mockedFetch.mockRejectedValue(new Error("api_error_404"));
    await useProductStore.getState().lookup("1");
    expect(useProductStore.getState().status).toBe("unknown");

    mockedFetch.mockRejectedValue(new Error("api_error_500"));
    await useProductStore.getState().lookup("1");
    expect(useProductStore.getState().status).toBe("error");
  });

  it("never lets the amount fall to zero", () => {
    useProductStore.getState().setGrams(-40);
    expect(useProductStore.getState().grams).toBe(10);
  });

  it("shows the last barcode read, whichever answer comes back last", async () => {
    let answerFirst: (value: unknown) => void = () => {};
    const firstAnswer = new Promise((resolve) => (answerFirst = resolve));
    mockedFetch
      .mockImplementationOnce(() => firstAnswer as never)
      .mockResolvedValueOnce({ ...product, barcode: "2" });

    const first = useProductStore.getState().lookup("1");

    // The first one is at the network, past the catalogue on the phone.
    while (mockedFetch.mock.calls.length === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    await useProductStore.getState().lookup("2");
    answerFirst({ ...product, barcode: "1" });
    await first;

    expect(useProductStore.getState().product?.barcode).toBe("2");
  });

  it("keeps the product on screen when the save fails, and says so beside it", async () => {
    mockedFetch.mockResolvedValue(product);
    await useProductStore.getState().lookup("3033710065967");
    mockedSend.mockResolvedValueOnce({ status: "error" });

    await useProductStore.getState().log();

    expect(useProductStore.getState()).toMatchObject({
      saveError: true,
      status: "ready",
    });
    expect(useProductStore.getState().product?.barcode).toBe("3033710065967");
  });

  it("counts a save kept for later as done", async () => {
    mockedFetch.mockResolvedValue(product);
    await useProductStore.getState().lookup("3033710065967");
    mockedSend.mockResolvedValueOnce({ status: "queued" });

    await useProductStore.getState().log();

    expect(useProductStore.getState()).toMatchObject({
      meal: null,
      queued: true,
      status: "logged",
    });
  });
});
