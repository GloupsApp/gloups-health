import type { Metadata } from "next";

import { Wordmark } from "@/components/wordmark";

import { AgentsList } from "./agents-list";

export const metadata: Metadata = { title: "Connected assistants" };

const AgentsPage = () => (
  <>
    <Wordmark />
    <AgentsList />
  </>
);

export default AgentsPage;
