
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@/App';
import '@/index.css';
import { AuthProvider } from '@/contexts/SupabaseAuthContext.jsx';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import { EditingStateProvider } from '@/contexts/EditingStateContext';
import { Toaster } from '@/components/ui/toaster';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

if (import.meta.env.PROD && import.meta.env.VITE_ENABLE_DEBUG_LOGS !== 'true') {
  // Keep error/warn visible, but suppress verbose operational logs in production.
  console.log = () => {};
  console.debug = () => {};
  console.info = () => {};
}

function AccountApp() {
  const [client] = React.useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: false,
        retry: 1,
      },
    },
  }));
  React.useEffect(() => () => client.clear(), [client]);

  return (
    <QueryClientProvider client={client}>
      <EditingStateProvider>
        <App />
      </EditingStateProvider>
    </QueryClientProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <ThemeProvider storageKey="rarebits-theme">
      <AuthProvider>
        <AccountApp />
      </AuthProvider>
      <Toaster />
    </ThemeProvider>
  </BrowserRouter>
);
