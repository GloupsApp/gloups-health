export interface CommandRequest<Payload> {
  readonly requestId: string;
  readonly payload: Payload;
}

export interface CommandFingerprint {
  readonly requestId: string;
  readonly digest: string;
}
