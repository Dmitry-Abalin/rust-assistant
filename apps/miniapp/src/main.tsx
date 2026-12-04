import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './index.css';

const tgWebApp = (
  window as unknown as { Telegram?: { WebApp?: { ready?: () => void; expand?: () => void } } }
).Telegram?.WebApp;
tgWebApp?.ready?.();
tgWebApp?.expand?.();

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
