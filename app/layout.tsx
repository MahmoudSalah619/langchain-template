import type { Metadata } from "next";
import { Cairo, Geist, Geist_Mono } from "next/font/google";
import { InlineScript } from "@/components/inline-script";
import { AGENT } from "@/lib/agent/identity";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
// Geist has no Arabic letters; Cairo covers them (the browser picks it per character).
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
    <html lang="en" dir="ltr" className={`${geistSans.variable} ${cairo.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <InlineScript html={themeScript} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
