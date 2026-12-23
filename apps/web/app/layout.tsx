import type { Metadata, Viewport } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import { ServiceWorker } from '@/components/service-worker';
import { SiteHeader } from '@/components/site-header';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/lib/auth';
import './globals.css';

// Barlow Condensed for the scoreboard and headings (it reads like a ground's scoreboard); Barlow for everything else.
const barlow = Barlow({ variable: '--font-barlow', subsets: ['latin'], weight: ['400', '500', '600'] });
const barlowCondensed = Barlow_Condensed({
  variable: '--font-barlow-condensed',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

export const metadata: Metadata = {
  title: { default: 'Krikbuzz Live', template: '%s · Krikbuzz Live' },
  description: 'Live cricket: ball-by-ball scores, over predictions, fan chat and AI commentary.',
  applicationName: 'Krikbuzz Live',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0d4a33',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-black"
        >
          Skip to content
        </a>
        <AuthProvider>
          <TooltipProvider>
            <SiteHeader />
            {children}
            <Toaster theme="light" position="top-center" />
            <ServiceWorker />
          </TooltipProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
