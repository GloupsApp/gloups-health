interface Observation {
  readonly calendarDate: string;
  readonly observedAt: Date;
  readonly timeZone: string;
}

export class CheckInObservationTime {
  readonly #observedAt: string;
  readonly calendarDate: string;
  readonly timeZone: string;

  private constructor({ calendarDate, observedAt, timeZone }: Observation) {
    this.calendarDate = calendarDate;
    this.#observedAt = observedAt.toISOString();
    this.timeZone = timeZone;
  }

  get observedAt(): string {
    return this.#observedAt;
  }

  static create(input: Observation): CheckInObservationTime | null {
    if (/^[+-]/u.test(input.timeZone)) {
      return null;
    }

    try {
      const calendarDate = new Intl.DateTimeFormat("en-CA", {
        day: "2-digit",
        month: "2-digit",
        timeZone: input.timeZone,
        year: "numeric",
      }).format(input.observedAt);

      return calendarDate === input.calendarDate
        ? new CheckInObservationTime(input)
        : null;
    } catch {
      return null;
    }
  }

  static fromStored(input: Observation): CheckInObservationTime {
    return new CheckInObservationTime(input);
  }
}
