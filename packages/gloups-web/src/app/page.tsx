import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Wordmark } from "@/components/wordmark";

export default function Home() {
  return (
    <>
      <Wordmark />
      <Card>
        <CardHeader>
          <CardTitle>Your Gloups, anywhere</CardTitle>
          <CardDescription>
            Connect Gloups to the assistant you already use. Add it as a
            connector, and it will send you here to sign in and choose what it
            may do.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" className="w-full">
            <Link href="/agents">See your connected assistants</Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
