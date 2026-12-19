export const PRODUCTION_APP_URL = "https://freelance-timerkh.online";

export function getAppUrl(requestOrigin?: string | null) {
  if (process.env.NODE_ENV === "production") return PRODUCTION_APP_URL;
  return process.env.NEXT_PUBLIC_APP_URL?.trim() || requestOrigin || PRODUCTION_APP_URL;
}
