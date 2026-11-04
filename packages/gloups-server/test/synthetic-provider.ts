import { createLocalJWKSet, exportJWK, generateKeyPair } from "jose";

const { privateKey, publicKey } = await generateKeyPair("RS256");

export const jwks = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: "army" }],
});

export const authorizations = new Map<
  string,
  { challenge: string; token: string }
>();

export const issuer = (provider: string) =>
  provider === "apple"
    ? "https://appleid.apple.com"
    : "https://accounts.google.com";

export const audience = (provider: string) => `army-${provider}`;

export { privateKey };
