'use client';

import { useEffect } from 'react';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';

/**
 * An invisible component that listens for globally emitted 'permission-error' events.
 * Logs errors to console — NEVER throws during render to avoid crashing the app in offline mode.
 *
 * OPRAVA OFFLINE CRASH: Původní implementace volala `throw error` přímo v render fázi,
 * což způsobovalo pád aplikace pokaždé, když byl Firestore offline nebo nedostupný.
 * Nyní chyby pouze logujeme — app zůstane funkční i bez připojení.
 */
export function FirebaseErrorListener() {
  useEffect(() => {
    const handleError = (error: FirestorePermissionError) => {
      // Pouze logujeme — nikdy nehazujeme výjimku z render fáze.
      // Reálné permission-denied chyby jsou viditelné v konzoli pro debugging.
      console.warn('[FirebaseErrorListener] Firestore error (possibly offline):', error.message);
    };

    errorEmitter.on('permission-error', handleError);
    return () => {
      errorEmitter.off('permission-error', handleError);
    };
  }, []);

  // Komponenta nic nevykresluje.
  return null;
}
