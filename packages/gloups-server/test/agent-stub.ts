import type { Estimation } from '@mioum/contracts';

/**
 * Stands in for Claude Code in the end to end runs: the same three methods,
 * answering from a script rather than from a subprocess.
 */
export class AgentStub {
  calls = 0;
  failNext = false;
  lastPrompt = '';
  lastImage: { base64: string; mediaType: string } | undefined = undefined;
  /** What the next estimation should return; the coach reads its own script. */
  next: Estimation | null = null;
  readonly model = 'claude-opus-5-5';

  /** What the coach should answer, and which of its tools to run on the way. */
  reply = 'Rien à ajouter.';
  toolCalls: { name: string; input: Record<string, unknown> }[] = [];
  seen: string[] = [];
  /** What each tool handed back, in call order. */
  results: unknown[] = [];

  available(): boolean {
    return true;
  }

  async run<T>(request: {
    text: string;
    image?: { base64: string; mediaType: string };
  }): Promise<{ parsed: T | null; model: string }> {
    this.calls += 1;
    this.lastPrompt = request.text;
    this.lastImage = request.image;

    if (this.failNext) {
      this.failNext = false;
      throw new Error('model_unavailable');
    }

    return { parsed: this.next as T, model: this.model };
  }

  async *stream<T>(request: { text: string }): AsyncGenerator<string, { parsed: T | null; model: string }> {
    this.calls += 1;
    this.lastPrompt = request.text;

    if (this.failNext) {
      this.failNext = false;
      throw new Error('model_unavailable');
    }

    const json = JSON.stringify(this.next);
    for (let at = 0; at < json.length; at += 24) {
      yield json.slice(at, at + 24);
    }
    return { parsed: this.next as T, model: this.model };
  }

  /**
   * The real SDK owns the tool loop, so the stub runs whichever tools the
   * test asked for and then answers, which is the shape the coach sees.
   */
  async *converse(request: {
    text: string;
    tools: { name: string; handler: (input: unknown, extra: unknown) => Promise<unknown> }[];
  }): AsyncGenerator<string | { tool: string }, { text: string; model: string }> {
    this.calls += 1;
    this.lastPrompt = request.text;

    for (const call of this.toolCalls) {
      const tool = request.tools.find((candidate) => candidate.name === call.name);
      if (tool === undefined) continue;
      yield { tool: call.name };
      this.seen.push(call.name);
      this.results.push(await tool.handler(call.input, undefined));
    }

    // Written in pieces, like the real one, so the caller is exercised as it
    // will run.
    for (let at = 0; at < this.reply.length; at += 12) {
      yield this.reply.slice(at, at + 12);
    }

    return { text: this.reply, model: this.model };
  }
}
