"use client";

import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";

import { API_URL } from "./config";

/**
 * Sign-in against the API, which keeps the web's session in a cookie shared
 * with this site. On a page an agent sent the person to, every request also
 * carries the signed query, so the API can take them back to the agent.
 */
export const authClient = createAuthClient({
  baseURL: `${API_URL}/api/auth`,
  fetchOptions: { credentials: "include" },
  plugins: [oauthProviderClient()],
});
