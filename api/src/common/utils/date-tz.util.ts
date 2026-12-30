/**
 * Utilidades centralizadas de calendario y rangos de fecha en zona horaria consistente.
 * Por defecto usa America/Argentina/Buenos_Aires (UTC-3, sin horario de verano).
 */

const DEFAULT_TZ_OFFSET_MINUTES = -180; // UTC-3

function getTimezoneOffsetMinutes(): number {
  const raw = process.env.APP_TIMEZONE_OFFSET_MINUTES;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= -720 && parsed <= 840) {
      return Math.trunc(parsed);
    }
  }
  return DEFAULT_TZ_OFFSET_MINUTES;
}

function getTimezoneOffsetSuffix(): string {
  const offset = getTimezoneOffsetMinutes();
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

export function getTzYearMonthDay(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  const shifted = new Date(
    date.getTime() + getTimezoneOffsetMinutes() * 60 * 1000,
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function getTzMonthKey(date: Date = new Date()): string {
  const { year, month } = getTzYearMonthDay(date);
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatDateKeyInTz(date: Date): string {
  const { year, month, day } = getTzYearMonthDay(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getMonthRangeInTz(
  year: number,
  month: number,
): { start: Date; end: Date } {
  const suffix = getTimezoneOffsetSuffix();
  const paddedMonth = String(month).padStart(2, '0');
  const start = new Date(`${year}-${paddedMonth}-01T00:00:00.000${suffix}`);

  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const paddedNextMonth = String(nextMonth).padStart(2, '0');
  const end = new Date(
    `${nextYear}-${paddedNextMonth}-01T00:00:00.000${suffix}`,
  );

  return { start, end };
}

export function getYearRangeInTz(year: number): { start: Date; end: Date } {
  const suffix = getTimezoneOffsetSuffix();
  return {
    start: new Date(`${year}-01-01T00:00:00.000${suffix}`),
    end: new Date(`${year + 1}-01-01T00:00:00.000${suffix}`),
  };
}

export function getDayStartInTz(dateKey: string): Date {
  const suffix = getTimezoneOffsetSuffix();
  return new Date(`${dateKey}T00:00:00.000${suffix}`);
}

export function getDayEndExclusiveInTz(dateKey: string): Date {
  const start = getDayStartInTz(dateKey);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000);
}
