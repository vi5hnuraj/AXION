import './globals.css';
import { Metadata } from 'next';

export const metadata: Metadata = {
  title: { default: 'Axion402: spending controls for AI agents', template: '%s · Axion402' },
  description:
    'Prepaid cards for AI agents on QDay Aevum testnet: tUSD8 payments, on-chain caps, refunds. Built for Aevum Builder Challenge #1.',
  icons: { icon: { url: '/axion402-symbol.png', type: 'image/png', sizes: '512x512' } },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
