export type DaySelection = Readonly<{ date: string; timeZone: string }>;

export const localDay = (
  now = new Date(),
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
): DaySelection => ({
  date: new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).format(now),
  timeZone,
});

export const moveDay = (
  selection: DaySelection,
  offset: -1 | 1
): DaySelection => {
  const day = new Date(`${selection.date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + offset);

  return { ...selection, date: day.toISOString().slice(0, 10) };
};

export const sameDay = (left: DaySelection, right: DaySelection) =>
  left.date === right.date && left.timeZone === right.timeZone;

export const dayLabel = (selection: DaySelection) =>
  new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    weekday: "long",
    year: "numeric",
  }).format(new Date(`${selection.date}T12:00:00Z`));
