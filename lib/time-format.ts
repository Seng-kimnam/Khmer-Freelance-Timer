const CAMBODIA_TIME_ZONE = "Asia/Phnom_Penh";

export function formatTimerDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600)
    .toString()
    .padStart(2, "0");
  const minutes = Math.floor((seconds % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

export function formatCambodiaDateTime(value: string | Date) {
  return new Intl.DateTimeFormat("en-KH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZone: CAMBODIA_TIME_ZONE,
    timeZoneName: "short",
  }).format(new Date(value));
}

export function formatCambodiaTime(value: string | Date) {
  return new Intl.DateTimeFormat("en-KH", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: CAMBODIA_TIME_ZONE,
    timeZoneName: "short",
  }).format(new Date(value));
}

export function getCambodiaDateKey(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: CAMBODIA_TIME_ZONE,
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";

  return `${part("year")}-${part("month")}-${part("day")}`;
}
