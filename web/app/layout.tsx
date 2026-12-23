import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import type { ReactNode } from 'react';

import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' });

export const metadata: Metadata = {
  title: 'Privity — borrow against tokenized stock, position encrypted',
  description:
    'Deposit tokenized stock and borrow dollars on BNB Smart Chain. Collateral, debt and liquidation price stay encrypted with the Zama Protocol; the market checks a loan without reading it.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <head>
        {/* Clash Display, served by Fontshare with CORS headers (needed under cross-origin isolation). */}
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=clash-display@1&display=swap"
          crossOrigin="anonymous"
        />
      </head>
      <body className="bg-bg text-ink">{children}</body>
    </html>
  );
}
