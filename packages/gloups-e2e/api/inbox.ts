import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Server } from "node:net";
import { json } from "node:stream/consumers";

import { emailMessageSchema } from "@authentication/email-message.contract";
import type { EmailMessage } from "@authentication/email-message.contract";
import { z } from "zod";

const tcpAddress = z.object({ port: z.number().int().min(1).max(65_535) });

export const serverPort = (server: Server) =>
  tcpAddress.parse(server.address()).port;

export const startInbox = async (token: string) => {
  const messages: EmailMessage[] = [];
  let accepting = true;

  const server = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401).end();

      return;
    }

    if (!accepting) {
      response.writeHead(503).end();

      return;
    }

    try {
      const size = Number(request.headers["content-length"]);
      assert.ok(request.method === "POST" && size > 0 && size <= 16_384);
      const message = emailMessageSchema.parse(await json(request));
      assert.ok(message.recipient.endsWith("@example.test"));
      messages.push(message);
      response
        .writeHead(200, { "content-type": "application/json" })
        .end('{"accepted":true}');
    } catch {
      response.writeHead(400).end();
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    close: () => server[Symbol.asyncDispose](),
    messages,
    setAccepting: (value: boolean) => {
      accepting = value;
    },
    url: `http://127.0.0.1:${serverPort(server)}`,
  };
};
