import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Festival Growth Center',
  description: 'Attendee-growth command center: funnel analytics, campaign & task management, and an AI growth copilot.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
