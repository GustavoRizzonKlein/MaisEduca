import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Documento HTML base da versão web (só roda no build/servidor, nunca no app nativo).
 * Aqui ficam o manifest do PWA, as meta tags de instalação e o registro do service worker.
 */
export default function Root({ children }: PropsWithChildren) {
  const isProduction = process.env.NODE_ENV === 'production';

  return (
    <html lang="pt-BR">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"
        />
        <meta
          name="description"
          content="Chamada, comunicados, ocorrências e acompanhamento escolar para direção, professores e famílias."
        />

        {/* PWA */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#F8FAFC" />
        <meta name="application-name" content="MaisEduca" />
        <meta name="mobile-web-app-capable" content="yes" />
        <link rel="icon" type="image/svg+xml" href="/icons/icon.svg" />
        <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />

        {/* iPhone / iPad */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="MaisEduca" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />

        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: baseStyle }} />
        {isProduction ? <script dangerouslySetInnerHTML={{ __html: registerServiceWorker }} /> : null}
      </head>
      <body>{children}</body>
    </html>
  );
}

// Fundo igual ao do app enquanto o JS carrega (evita o flash branco ao abrir o PWA).
const baseStyle = `
body { background-color: #F8FAFC; }
`;

// Registra o service worker só no build de produção, para não atrapalhar o hot reload do `expo start`.
const registerServiceWorker = `
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function (error) {
      console.warn('Service worker não registrado:', error);
    });
  });
}
`;
