import type * as React from "react";

import { cn } from "@/lib/utils";

const Card = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="card"
    className={cn(
      "border-card-border bg-card text-card-foreground flex flex-col gap-6 rounded-3xl border py-7 shadow-[0_24px_60px_var(--card-shadow)]",
      className
    )}
    {...props}
  />
);

const CardHeader = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="card-header"
    className={cn("grid gap-2 px-7", className)}
    {...props}
  />
);

const CardTitle = ({
  children,
  className,
  ...props
}: React.ComponentProps<"h1">) => (
  <h1
    data-slot="card-title"
    className={cn("font-serif text-2xl leading-tight", className)}
    {...props}
  >
    {children}
  </h1>
);

const CardDescription = ({
  className,
  ...props
}: React.ComponentProps<"p">) => (
  <p
    data-slot="card-description"
    className={cn("text-muted-foreground text-sm", className)}
    {...props}
  />
);

const CardContent = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div data-slot="card-content" className={cn("px-7", className)} {...props} />
);

const CardFooter = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="card-footer"
    className={cn("flex items-center gap-3 px-7", className)}
    {...props}
  />
);

export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
};
