'use client';

import React from 'react';
import { translate, getSavedLang } from '@/lib/i18n-context';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

/**
 * Poslední záchranná síť proti pádu aplikace na klientovi.
 *
 * DŮVOD: Next.js standardně při jakékoliv neošetřené výjimce v client komponentě
 * (např. přístup k `null`/`undefined` při offline startu, chyba při čtení
 * LocalStorage, chybějící síťový zdroj) zobrazí prázdnou/černou obrazovku s hláškou
 * "Application error: a client-side exception has occurred". Tento Error Boundary
 * takové výjimky odchytí a místo pádu zobrazí uživateli přívětivou obrazovku
 * s možností zkusit to znovu — aplikace tak zůstane použitelná i bez internetu.
 *
 * POZOR: Error Boundary v Reactu odchytává chyby vzniklé BĚHEM RENDEROVÁNÍ potomků.
 * Nezachytí chyby v event handlerech (onClick apod.) ani v asynchronních callbacích
 * mimo render (ty je nutné ošetřit try/catch přímo v místě vzniku).
 */
export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: null };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message = error instanceof Error ? error.message : translate(getSavedLang(), 'errorBoundary.unknownError');
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown, errorInfo: React.ErrorInfo) {
    // Pouze logujeme pro debugging — nikdy dál neházet.
    console.error('[AppErrorBoundary] Zachycena neošetřená chyba:', error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: null });
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1rem',
            padding: '2rem',
            textAlign: 'center',
            background: '#0b1220',
            color: '#f1f5f9',
            fontFamily: 'system-ui, -apple-system, "Segoe UI", Tahoma, Geneva, Verdana, sans-serif',
            zIndex: 99999,
          }}
        >
          <h2 style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0 }}>
            {translate(getSavedLang(), 'errorBoundary.title')}
          </h2>
          <p style={{ maxWidth: 420, opacity: 0.8, margin: 0 }}>
            {translate(getSavedLang(), 'errorBoundary.description')}
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
            <button
              onClick={this.handleRetry}
              style={{
                padding: '0.6rem 1.4rem',
                borderRadius: '0.5rem',
                border: 'none',
                background: '#0ea5e9',
                color: '#0b1220',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {translate(getSavedLang(), 'common.tryAgain')}
            </button>
            <button
              onClick={this.handleReload}
              style={{
                padding: '0.6rem 1.4rem',
                borderRadius: '0.5rem',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'transparent',
                color: '#f1f5f9',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {translate(getSavedLang(), 'errorBoundary.restart')}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default AppErrorBoundary;
