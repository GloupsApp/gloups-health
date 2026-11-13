import type { Metadata } from "next";
import { Suspense } from "react";

import { Wordmark } from "@/components/wordmark";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

const SignInPage = () => (
  <>
    <Wordmark />
    <Suspense>
      <SignInForm />
    </Suspense>
  </>
);

export default SignInPage;
