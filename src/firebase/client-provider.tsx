'use client';

import React, { useState, type ReactNode, useEffect } from 'react';
import { FirebaseProvider } from '@/firebase/provider';
import { initializeFirebase } from '@/firebase';
import { FirebaseApp } from 'firebase/app';
import { Auth } from 'firebase/auth';
import { Firestore } from 'firebase/firestore';
import { FirebaseStorage } from 'firebase/storage';
import { Database } from 'firebase/database';

interface FirebaseClientProviderProps {
  children: ReactNode;
}

interface FirebaseServices {
  firebaseApp: FirebaseApp;
  auth: Auth;
  firestore: Firestore;
  storage: FirebaseStorage;
  database: Database | null;
}

export function FirebaseClientProvider({ children }: FirebaseClientProviderProps) {
  const [firebaseServices, setFirebaseServices] = useState<FirebaseServices | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    setIsMounted(true);
    // Initialize Firebase on the client side after the component mounts
    // This prevents blocking the initial hydration/render
    try {
      const services = initializeFirebase();
      setFirebaseServices(services);
    } catch (error) {
      // OFFLINE FIX: initializeFirebase() constructs SDK instances locally and
      // does not itself require network, but on some devices IndexedDB access
      // (used for Auth/Firestore persistence) can throw — e.g. private/locked-down
      // browser storage. Previously this left the app stuck on the spinner below
      // forever with no way out. Now we surface a retryable error instead.
      console.error("Firebase initialization failed:", error);
      setInitError(error instanceof Error ? error.message : 'Nepodařilo se inicializovat aplikaci.');
    }
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !isMounted) return;

    if (process.env.NODE_ENV !== 'production') {
      // OFFLINE FIX (2026-08-24): registering the SW in `next dev` causes
      // "ChunkLoadError ... 404" for dynamic import()s (e.g. match3d/engine.ts).
      // The SW's fetch handler is cache-first for same-origin GETs, so a chunk it
      // cached before a dev-server restart/rebuild can outlive that build -- the
      // browser then either serves stale JS forever, or (once nothing in the SW
      // cache matches what's being requested) the dev server 404s on a chunk
      // name/hash that no longer exists in the current compile. The SW is only
      // meant for the offline-capable Capacitor build (`next build` with
      // NODE_ENV=production, see next.config.ts), so never register it in dev --
      // and proactively clean up any stale registration/cache left over from
      // before this fix so a page already stuck like this self-heals on reload.
      navigator.serviceWorker.getRegistrations().then(regs => {
        regs.forEach(reg => reg.unregister());
      });
      if ('caches' in window) {
        caches.keys().then(names => names.forEach(name => caches.delete(name)));
      }
      return;
    }

    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').then(
        function (registration) {
          console.log(
            'ServiceWorker registration successful with scope: ',
            registration.scope
          );
        },
        function (err) {
          console.log('ServiceWorker registration failed: ', err);
        }
      );
    });
  }, [isMounted]);

  if (initError) {
    return (
      <div className="fixed inset-0 bg-black flex flex-col items-center justify-center z-[9999] gap-4 p-8 text-center">
        <p className="text-white font-bold text-lg">Aplikaci se nepodařilo spustit</p>
        <p className="text-white/60 text-sm max-w-sm">{initError}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-2 px-6 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
        >
          Zkusit znovu
        </button>
      </div>
    );
  }

  // During SSR or before Firebase is ready, we don't render children
  // to avoid "useFirebase must be used within a FirebaseProvider" errors.
  if (!isMounted || !firebaseServices) {
    return (
      <div className="fixed inset-0 bg-black flex flex-col items-center justify-center z-[9999]">
         <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mb-4"></div>
         <p className="text-white/60 font-medium animate-pulse">Načítání aplikace...</p>
      </div>
    );
  }

  return (
    <FirebaseProvider
      firebaseApp={firebaseServices.firebaseApp}
      auth={firebaseServices.auth}
      firestore={firebaseServices.firestore}
      storage={firebaseServices.storage}
      database={firebaseServices.database}
    >
      {children}
    </FirebaseProvider>
  );
}
