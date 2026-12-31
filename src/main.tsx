// Arranque del cliente independiente (app Android y web, la misma
// www/). Sin sesión se ve la pantalla de acceso; con sesión, la app.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AuthLoading, AuthProvider, AuthScreen, SessionUnreachable, useAuth } from "./auth";
import { OtaBanner } from "./ota-native";
import "./theme.css";
import { getLang, onLangChange, t } from "./i18n";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // El servidor gratuito se duerme: reintentar un par de veces
      // ayuda a que la primera carga tras despertar salga sola.
      retry: 2,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      staleTime: 30_000,
    },
  },
});

function Gate() {
  const { status } = useAuth();
  // Al cambiar de idioma se repinta todo el árbol (sin remontar:
  // el estado de pantallas y formularios se conserva) y cada t()
  // lee ya el idioma nuevo.
  const [, setLangTick] = useState(getLang());
  useEffect(() => onLangChange(() => setLangTick(getLang())), []);
  if (status === "loading") return <AuthLoading />;
  if (status === "unreachable") return <SessionUnreachable />;
  if (status === "out") return <AuthScreen />;
  return <App />;
}

const rootEl = document.querySelector<HTMLElement>("[data-app-root]");
if (!rootEl) {
  throw new Error(t("Falta el elemento raíz de la app"));
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Gate />
        <OtaBanner />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
