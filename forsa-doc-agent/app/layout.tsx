import type { Metadata } from "next";
import { Cairo, Geist_Mono, Poppins } from "next/font/google";
import { InlineScript } from "@/components/inline-script";
import { AGENT } from "@/lib/agent/identity";
import "./globals.css";

// Poppins is the typeface of forsaegypt.com.
const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
// Poppins has no Arabic letters; Cairo covers them (the browser picks it per character).
const cairo = Cairo({ variable: "--font-arabic", subsets: ["arabic"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: `${AGENT.name} · ${AGENT.owner}`,
  description: `${AGENT.name}, the assistant that ${AGENT.purpose}.`,
};

/** Applies the saved theme and language before the page paints, so there's no flash of the wrong one. */
const themeScript = `try{var d=document.documentElement,t=localStorage.getItem("theme");if(t==="light"||t==="dark")d.dataset.theme=t;if(localStorage.getItem("lang")==="ar"){d.lang="ar";d.dir="rtl"}}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" dir="ltr" className={`${poppins.variable} ${cairo.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <InlineScript html={themeScript} />
      </head>
      <body className="flex h-dvh flex-col">
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
