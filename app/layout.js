import "./globals.css";
import "./styles/landing.css";
import "./styles/planner.css";
import "./styles/workspace.css";
import "./styles/business.css";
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
        {/* Marks that scripts run, so scroll reveals can start hidden without a flash. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js-ready')" }} />
      </head>
      <body>{children}<SmoothScroll /><ServiceWorkerRegister /></body>
    </html>
  );
}
