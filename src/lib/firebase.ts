import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

googleAuthProvider.setCustomParameters({
  prompt: 'select_account',
});

export async function checkFirestoreOnlineStatus(): Promise<{
  reachable: boolean;
  databaseId: string;
  error?: string;
}> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true, databaseId: FIRESTORE_DATABASE_ID };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Permission denied means Cloud Firestore server responded and security rules are enforced
    if (/permission[-_ ]denied|missing or insufficient permissions/i.test(message)) {
      return { reachable: true, databaseId: FIRESTORE_DATABASE_ID };
    }
    if (message.includes('the client is offline')) {
      return {
        reachable: false,
        databaseId: FIRESTORE_DATABASE_ID,
        error: 'Koneksi Cloud Firestore sedang offline.',
      };
    }
    return {
      reachable: false,
      databaseId: FIRESTORE_DATABASE_ID,
      error: message,
    };
  }
}

void checkFirestoreOnlineStatus();
