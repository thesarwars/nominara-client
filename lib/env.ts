/**
 * One switch for where data comes from, read identically on server and client.
 * NEXT_PUBLIC_NOMINARA_DATA = "demo" | "api". Unset: demo in development, the real API in a
 * production build — so a production deployment can never fall back to demo data by accident.
 */
const raw = process.env.NEXT_PUBLIC_NOMINARA_DATA;
export const DATA_SOURCE: "demo" | "api" = raw === "api" ? "api" : raw === "demo" ? "demo" : process.env.NODE_ENV === "production" ? "api" : "demo";
export const IS_DEMO = DATA_SOURCE === "demo";
