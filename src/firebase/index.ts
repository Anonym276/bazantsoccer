'use client';

import { firebaseConfig } from '@/firebase/config';
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, initializeAuth, indexedDBLocalPersistence, setPersistence, Auth, signInWithCredential, GoogleAuthProvider, OAuthProvider } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, Firestore } from 'firebase/firestore'
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getDatabase, Database } from 'firebase/database';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { Capacitor } from '@capacitor/core';

let firestoreInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let storageInstance: FirebaseStorage | null = null;
let databaseInstance: Database | null = null;

export function initializeFirebase() {
  const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
  return getSdks(app);
}

function getAuthSafe(app: FirebaseApp): Auth {
  if (authInstance) return authInstance;

  // Use initializeAuth with indexedDBLocalPersistence for better Capacitor/iOS stability
  // This avoids accidental gapi/script loading issues by being explicit about persistence
  try {
    authInstance = initializeAuth(app, {
      persistence: indexedDBLocalPersistence,
    });
  } catch (e) {
    authInstance = getAuth(app);
  }
  return authInstance;
}

function getFirestoreSafe(app: FirebaseApp): Firestore {
  if (firestoreInstance) return firestoreInstance;

  try {
    // Try to initialize with custom settings first
    firestoreInstance = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    });
  } catch (e) {
    // If already initialized (e.g. during build or by another call), get existing instance
    firestoreInstance = getFirestore(app);
  }
  return firestoreInstance;
}

// ONLINE PvP (2026-08-24): Realtime Database je od Firestore samostatný produkt v konzoli
// Firebase projektu -- musí ho tam uživatel zvlášť založit (Build -> Realtime Database ->
// Create Database) a doplnit výsledné `databaseURL` do firebase-applet-config.json. Dokud
// se to nestane, getDatabase() tu selže -- ostatní služby (Firestore/Auth/Storage) na tom
// nejsou závislé a běží dál normálně, jen Online PvP zůstane nedostupné (viz pvp-online.ts
// a toast v UI, který na to uživatele upozorní).
function getDatabaseSafe(app: FirebaseApp): Database | null {
  if (databaseInstance) return databaseInstance;
  try {
    databaseInstance = getDatabase(app);
  } catch (e) {
    console.warn('[Firebase] Realtime Database není nakonfigurována -- Online PvP bude nedostupné.', e);
    databaseInstance = null;
  }
  return databaseInstance;
}

/** Rychlá kontrola bez nutnosti volat getDatabase() -- zda config vůbec obsahuje databaseURL. */
export function isRealtimeDbConfigured(): boolean {
  return !!(firebaseConfig as { databaseURL?: string }).databaseURL;
}

export function getSdks(firebaseApp: FirebaseApp) {
  const auth = getAuthSafe(firebaseApp);
  const storage = storageInstance ? storageInstance : (storageInstance = getStorage(firebaseApp));

  // Bridging native authentication state with Firebase Web SDK
  if (Capacitor.isNativePlatform()) {
    FirebaseAuthentication.addListener('authStateChange', async (event) => {
      // If native state changed, we might want to sync, but usually 
      // the plugin handles the persistence sync if configured.
      // For now, we ensure the UI can use the native methods.
    });
  }

  return {
    firebaseApp,
    auth,
    firestore: getFirestoreSafe(firebaseApp),
    storage,
    database: getDatabaseSafe(firebaseApp)
  };
}

/** 
 * Helper to perform native Google Sign-In and sync with Firebase Web SDK
 */
export const signInWithGoogleNative = async (auth: Auth) => {
  const result = await FirebaseAuthentication.signInWithGoogle();
  if (result.credential) {
    const credential = GoogleAuthProvider.credential(result.credential.idToken, result.credential.accessToken);
    return await signInWithCredential(auth, credential);
  }
  throw new Error("Native Google Sign-In failed or was canceled.");
};

/** 
 * Helper to perform native Apple Sign-In and sync with Firebase Web SDK
 */
export const signInWithAppleNative = async (auth: Auth) => {
  const result = await FirebaseAuthentication.signInWithApple();
  if (result.credential) {
    const credential = new OAuthProvider('apple.com').credential({
      idToken: result.credential.idToken,
      accessToken: result.credential.accessToken,
    });
    return await signInWithCredential(auth, credential);
  }
  throw new Error("Native Apple Sign-In failed or was canceled.");
};

export * from './provider';
export * from './client-provider';
export * from './firestore/use-collection';
export * from './firestore/use-doc';
export * from './auth/use-user';
export * from './non-blocking-updates';
export * from './non-blocking-login';
export * from './errors';
export * from './error-emitter';
