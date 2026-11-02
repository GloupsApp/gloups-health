export class CompanionError extends Error {
  readonly code: "COMMAND_CONFLICT" | "REVISION_CONFLICT" | "NOT_FOUND";

  constructor(code: CompanionError["code"]) {
    super(code);
    this.name = "CompanionError";
    this.code = code;
  }
}
