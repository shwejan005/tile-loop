export default function manifest() {
  return {
    name: "TileLoop field planner",
    short_name: "TileLoop",
    description: "Plan tile layouts, cuts and quantities on site, with or without a connection.",
    start_url: "/field",
    scope: "/",
    display: "standalone",
    background_color: "#F2F4F0",
    theme_color: "#0C2426",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
