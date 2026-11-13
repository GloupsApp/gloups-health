import type { en } from "../en";
import type { Messages } from "../types";
import { account } from "./account";
import { common } from "./common";
import { details } from "./details";
import { home } from "./home";
import { logging } from "./logging";
import { planning } from "./planning";

export const fr: Messages<typeof en> = {
  common,
  home,
  logging,
  planning,
  account,
  details,
};
