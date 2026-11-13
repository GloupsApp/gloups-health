/** One request as fetch received it. */
export interface FetchCall {
  readonly url: string;
  readonly init: RequestInit;
}

/** How the stand-in network answers one request. */
export type Respond = (call: FetchCall) => Promise<Response>;

/**
 * For tests: stands in for the network, records every request in order, and
 * answers each with `respond`. Returns the record, which grows as calls come.
 */
export const fakeFetch = (respond: Respond): FetchCall[] => {
  const calls: FetchCall[] = [];

  globalThis.fetch = (input, init = {}) => {
    const call = { init, url: String(input) };

    calls.push(call);

    return respond(call);
  };

  return calls;
};

/** A network that never answers: the request did not reach anyone. */
export const unreachable: Respond = () =>
  Promise.reject(new TypeError("Network request failed"));
