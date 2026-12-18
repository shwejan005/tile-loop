import "./globals.css";
import "./styles/landing.css";
import "./styles/planner.css";
import "./styles/workspace.css";
import "./styles/business.css";
import "./styles/lite.css";
import { Geist, Instrument_Serif } from "next/font/google";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister.jsx";
import SmoothScroll from "../components/SmoothScroll.jsx";

// Two faces: Instrument Serif for display type and large figures,
// Geist for interface text, labels and numbers in tables.
const geist = Geist({
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
  variable: "--font-geist",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-instrument-serif",
});

// Runs before first paint. Adds `js-ready` (scripts run, so scroll reveals can
// start hidden) and `perf-lite` on phones and weaker devices, where the CSS drops
// the costly effects: blurs, blend-mode grain, per-tile and scroll-driven motion.
// The weak-device half of the test matches sceneTier() in lib/device-tier.js.
const DEVICE_SCRIPT = `(function(d){var c=d.documentElement.classList;c.add('js-ready');try{var n=navigator,m=function(q){return matchMedia(q).matches},lite=(n.connection&&n.connection.saveData)||(n.deviceMemory&&n.deviceMemory<=4)||(n.hardwareConcurrency&&n.hardwareConcurrency<=4)||(m('(pointer: coarse)')&&m('(max-width: 900px)'));if(lite)c.add('perf-lite')}catch(e){}})(document)`;

export const metadata = {
  title: {
    default: "TileLoop — tile cut planner",
    template: "%s | TileLoop",
  },
  description: "An early-stage planner for tile installers: room outline, tile and pattern in; numbered pieces, cut list and possible offcuts out.",
  applicationName: "TileLoop",
  appleWebApp: { capable: true, title: "TileLoop", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport = {
  themeColor: "#0C2426",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${geist.variable} ${instrumentSerif.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DEVICE_SCRIPT }} />
      </head>
      <body>{children}<SmoothScroll /><ServiceWorkerRegister /></body>
    </html>
  );
}
