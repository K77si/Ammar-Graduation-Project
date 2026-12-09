import type { Metadata } from "next";
import { Geist, Geist_Mono, IBM_Plex_Sans_Arabic } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const plex = IBM_Plex_Sans_Arabic({
  variable: "--font-plex",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "سند | منصة الدعم الفني",
  description: "منصة الدعم الفني سند",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`${geistSans.variable} ${geistMono.variable} ${plex.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className={`${plex.className} min-h-full flex flex-col`}>
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('sanad-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}" }} />
        {children}
      </body>
    </html>
  );
}
