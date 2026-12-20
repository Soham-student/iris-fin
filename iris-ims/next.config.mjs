const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];
export default {
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Only affects `npm run dev`: lets you open the dev server by a LAN address (e.g. from a phone) without the page
  // scripts being blocked. Set DEV_ORIGINS=192.168.1.20,mypc.local to add yours.
  allowedDevOrigins: (process.env.DEV_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  headers: async () => [{ source: "/:path*", headers: security }],
};
