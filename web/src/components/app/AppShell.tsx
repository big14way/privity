'use client';

import dynamic from 'next/dynamic';

// The app talks to wallets, browser storage and Zama's encryption worker, none of which exist on the
// server, so it is rendered in the browser only.
const App = dynamic(() => import('./App'), {
  ssr: false,
  loading: () => <div className="grid min-h-screen place-items-center text-[14px] text-muted">Loading the app…</div>,
});

export function AppShell() {
  return <App />;
}
