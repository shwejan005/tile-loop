import "./globals.css";
import { League_Spartan } from "next/font/google";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister.jsx";
import SmoothScroll from "../components/SmoothScroll.jsx";

const leagueSpartan = League_Spartan({
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
  variable: "--font-league-spartan",
});

export const metadata = {
  title: {
    default: "TileLoop — tile cut planner",
    template: "%s | TileLoop",
  },
  description: "Create private tile projects, inspect kerf-aware cut estimates, and retain a versioned calculation history for on-site review.",
  applicationName: "TileLoop",
  appleWebApp: { capable: true, title: "TileLoop", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport = {
  themeColor: "#172124",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={leagueSpartan.variable} data-scroll-behavior="smooth">
      <body>{children}<SmoothScroll /><ServiceWorkerRegister /></body>
    </html>
  );
}
