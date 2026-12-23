import { Array as Arr, Function, pipe } from "effect";
import type { Html } from "effect/ui/html";

export type ButtonVariant =
  | "default"
  | "destructive"
  | "ghost"
  | "link"
  | "outline";

export type ButtonSize = "default" | "inline" | "sm";

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 cursor-pointer";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
  destructive:
    "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  link: "text-primary underline-offset-4 hover:underline",
  outline:
    "border border-border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  default: "h-10 px-4 py-2",
  inline: "min-h-6",
  sm: "h-8 rounded-lg px-3 text-xs",
};

/** The classes that are there: an empty or missing one adds nothing. */
const isClass = (value: string | undefined): value is string =>
  value !== undefined && value !== "";

/**
 * Every argument is optional, and the first two are strings like the last, so
 * no pipeable form could tell them apart: they come as one rest parameter.
 */
export const buttonClass = (
  ...[variant = "default", size = "default", extra]: [
    variant?: ButtonVariant,
    size?: ButtonSize,
    extra?: string,
  ]
) =>
  pipe(
    [BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], extra],
    Arr.filter(isClass),
    Arr.join(" ")
  );

export const Wordmark = <M>(h: Html.H<M>) =>
  h.p
    .class("mb-6 text-center font-serif text-3xl tracking-tight lowercase")
    .children("Gloups");

export const Card = <M>(h: Html.H<M>) =>
  h.section.class(
    "bg-card text-card-foreground border-border flex flex-col gap-6 rounded-3xl border py-6 shadow-sm"
  );

export const CardHeader = <M>(h: Html.H<M>) =>
  h.header.class("grid gap-1.5 px-6");

export const CardTitle = <M>(h: Html.H<M>) =>
  h.h1.class("font-semibold leading-none tracking-tight text-lg");

export const CardDescription = <M>(h: Html.H<M>) =>
  h.p.class("text-muted-foreground text-sm");

export const CardContent = <M>(h: Html.H<M>) => h.div.class("px-6");

export const CardFooter = <M>(h: Html.H<M>) =>
  h.footer.class("flex items-center gap-2 px-6");

const separator = <M>(h: Html.H<M>, extra?: string) =>
  h.hr.class(
    pipe(
      ["bg-border h-px w-full border-0", extra],
      Arr.filter(isClass),
      Arr.join(" ")
    )
  );

/** A rule between two parts, `Separator(h)`, or `Separator(extra)(h)` in a pipe. */
export const Separator: {
  (extra?: string): <M>(h: Html.H<M>) => ReturnType<typeof separator<M>>;
  <M>(h: Html.H<M>, extra?: string): ReturnType<typeof separator<M>>;
} = Function.dual(
  (args) => args[0] !== undefined && typeof args[0] !== "string",
  separator
);

export const InputClass =
  "border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-10 w-full rounded-xl border px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50";

export const PencilIcon = <M>(h: Html.H<M>) =>
  h.svg
    .class("text-muted-foreground size-3.5 shrink-0")
    .attrs({
      "aria-hidden": "true",
      fill: "none",
      stroke: "currentColor",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "stroke-width": "2",
      viewBox: "0 0 24 24",
    })
    .children(
      h.path.attr(
        "d",
        "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
      ),
      h.path.attr("d", "m15 5 4 4")
    );

export const EyeIcon = <M>(h: Html.H<M>) =>
  h.svg
    .class("text-muted-foreground size-3.5 shrink-0")
    .attrs({
      "aria-hidden": "true",
      fill: "none",
      stroke: "currentColor",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "stroke-width": "2",
      viewBox: "0 0 24 24",
    })
    .children(
      h.path.attr(
        "d",
        "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
      ),
      h.circle.attrs({ cx: "12", cy: "12", r: "3" })
    );

export const SparklesIcon = <M>(h: Html.H<M>) =>
  h.svg
    .class("text-muted-foreground size-4 shrink-0")
    .attrs({
      "aria-hidden": "true",
      fill: "none",
      stroke: "currentColor",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "stroke-width": "2",
      viewBox: "0 0 24 24",
    })
    .children(
      h.path.attr(
        "d",
        "M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"
      ),
      h.path.attr("d", "M20 3v4"),
      h.path.attr("d", "M22 5h-4"),
      h.path.attr("d", "M4 17v2"),
      h.path.attr("d", "M5 18H3")
    );

/** Why something failed. It is announced as it appears. */
export const ErrorText = <M>(h: Html.H<M>) =>
  h.p.class("text-destructive text-sm").attr("role", "alert");
