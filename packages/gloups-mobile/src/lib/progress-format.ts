const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const SHORT_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const SHORT_WEEKDAYS = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];

const at = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

/** Kilos the French way, one decimal and a comma; `signed` writes the + or the minus. */
export function formatKg(value: number, signed = false): string {
  const text = Math.abs(value).toFixed(1).replace('.', ',');
  if (!signed) return value < 0 ? `−${text}` : text;
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;
}

/** A target as it was chosen: "75", "72,5". */
export function formatTargetKg(value: number): string {
  return formatKg(value).replace(/,0$/, '');
}

/** When a weigh-in was taken, on the phone's clock: "Lun. 6 oct.", or "lundi 6 octobre" in full. */
export function formatReadingDay(measuredAt: string, full = false): string {
  const day = new Date(measuredAt);
  return full
    ? `${WEEKDAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}`
    : `${SHORT_WEEKDAYS[day.getDay()]} ${day.getDate()} ${SHORT_MONTHS[day.getMonth()]}`;
}

/** "12 janvier". */
export function formatDay(iso: string): string {
  return `${at(iso).getUTCDate()} ${MONTHS[at(iso).getUTCMonth()]}`;
}

/** "12 sept.", where room is short. */
export function formatShortDay(iso: string): string {
  return `${at(iso).getUTCDate()} ${SHORT_MONTHS[at(iso).getUTCMonth()]}`;
}

/**
 * The date a target is reached, said as honestly as the trend allows: a range
 * while it is uncertain, one day once it is not, an open end when the slow
 * side never arrives.
 */
export function formatArrival(projection: { onDate: string; earliest: string; latest: string | null }): string {
  const { earliest, latest } = projection;
  if (latest === null) return `à partir du ${formatDay(earliest)}`;
  if (earliest === latest) return `vers le ${formatDay(earliest)}`;

  const sameMonth = at(earliest).getUTCMonth() === at(latest).getUTCMonth();
  return sameMonth
    ? `entre le ${at(earliest).getUTCDate()} et le ${formatDay(latest)}`
    : `entre le ${formatDay(earliest)} et le ${formatDay(latest)}`;
}
