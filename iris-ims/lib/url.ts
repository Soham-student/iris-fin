/** Public address of this site, from APP_URL. Email links and OAuth return here, never to a preview or localhost by accident. */
export function appUrl() {
  const u = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (!u) throw new Error("APP_URL is not set. Set it to the site's public address, for example https://ims.example.org.");
  if (process.env.NODE_ENV === "production" && !u.startsWith("https://")) throw new Error("APP_URL must start with https:// in production.");
  return u;
}
