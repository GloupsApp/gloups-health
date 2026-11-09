"use client";

import { RegistryProvider } from "@effect/atom-react";
import type { ReactNode } from "react";

export const Providers = ({ children }: { children: ReactNode }) => (
  <RegistryProvider>{children}</RegistryProvider>
);
