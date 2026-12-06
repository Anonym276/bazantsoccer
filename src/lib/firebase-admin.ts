import * as admin from 'firebase-admin';
import firebaseConfig from '../../firebase-applet-config.json';

let adminApp: admin.app.App | null = null;

export function getAdminApp() {
  if (!adminApp) {
    if (!admin.apps.length) {
      // In Cloud Run, applicationDefault() will work if the service account has permissions.
      // If we are local and have GOOGLE_APPLICATION_CREDENTIALS set, it also works.
      try {
        adminApp = admin.initializeApp({
          credential: admin.credential.applicationDefault(),
          databaseURL: `https://${firebaseConfig.projectId}.firebaseio.com`,
        });
      } catch (e) {
        console.warn('Failed to initialize with applicationDefault, falling back to basic cert (may fail if private key missing)', e);
        adminApp = admin.initializeApp({
          credential: admin.credential.cert({
            projectId: firebaseConfig.projectId,
          } as any),
          databaseURL: `https://${firebaseConfig.projectId}.firebaseio.com`,
        });
      }
    } else {
      adminApp = admin.apps[0]!;
    }
  }
  return adminApp;
}

export const getAdminDb = () => getAdminApp().firestore();
export const getAdminAuth = () => getAdminApp().auth();
