import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";

import Header from "@/components/Header"
import { Toaster } from "@/components/ui/sonner"
import { ethereal, kanit, libreBaskerville } from "@/lib/fonts"

export const metadata: Metadata = {
  title: "the-voting-dapp",
  description: "A decentralised way of voting",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${ethereal.variable} ${kanit.variable} ${libreBaskerville.variable} h-full antialiased`}
    >
      {/* Le Header est FIXE en bas : il sort du flux, d'où la réserve de
          hauteur en bas du body pour que le dernier contenu ne passe jamais
          dessous. */}
      <body className="flex min-h-full flex-col pb-24">
        <Providers>
          {children}
          <Header />
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
