import type { Metadata } from "next";
import { Suspense } from "react";

import { Wordmark } from "@/components/wordmark";

import { ConsentForm } from "./consent-form";

export const metadata: Metadata = { title: "Connect an assistant" };

const ConsentPage = () => (
  <>
    <Wordmark />
    <Suspense>
      <ConsentForm />
    </Suspense>
  </>
);

export default ConsentPage;
