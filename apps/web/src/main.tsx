import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './web.css';

const queryClient = new QueryClient();

flushSync(() => {
  createRoot(document.body).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
});

const loadScript = (src: string) =>
  new Promise<void>((resolve) => {
    const s = document.createElement('script');
    s.type = 'module';
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => resolve();
    document.head.appendChild(s);
  });

void (async () => {
  await loadScript('/assets/system.js');
  await loadScript('/assets/motion/motion.js');
  await loadScript('/assets/layout/layout.js');
})();
