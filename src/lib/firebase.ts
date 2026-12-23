import { getApp, getApps, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId || '';
export const FIRESTORE_DATABASE_ID =
  import.meta.env.VITE_FIREBASE_DATABASE_ID || '(default)';

const CONSOLE_DB_SEGMENT =
  FIRESTORE_DATABASE_ID === '(default)' ? '-default-' : FIRESTORE_DATABASE_ID;

export const FIRESTORE_CONSOLE_RULES_URL = FIREBASE_PROJECT_ID
  ? `https://console.firebase.google.com/project/${encodeURIComponent(FIREBASE_PROJECT_ID)}/firestore/databases/${encodeURIComponent(CONSOLE_DB_SEGMENT)}/rules`
  : 'https://console.firebase.google.com/';

export const FIRESTORE_QUOTA_UPGRADE_URL = FIREBASE_PROJECT_ID
  ? `https://console.firebase.google.com/project/${encodeURIComponent(FIREBASE_PROJECT_ID)}/firestore/databases/${encodeURIComponent(CONSOLE_DB_SEGMENT)}/data?openUpgradeDialog=true`
  : 'https://console.firebase.google.com/';

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error(
    '[Firebase] Environment variable VITE_FIREBASE_* belum terisi lengkap. Pastikan .env.local atau Secrets CI sudah dikonfigurasi.'
  );
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreInstance(databaseId?: string): Firestore {
  const normalizedDbId =
    databaseId && databaseId !== '(default)' ? databaseId : undefined;
  try {
    return normalizedDbId
      ? initializeFirestore(
          app,
          {
            experimentalAutoDetectLongPolling: true,
            localCache: persistentLocalCache({
              tabManager: persistentMultipleTabManager(),
            }),
          },
          normalizedDbId
        )
      : initializeFirestore(app, {
          experimentalAutoDetectLongPolling: true,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        });
  } catch {
    try {
      return normalizedDbId
        ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, normalizedDbId)
        : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
    } catch {
      return normalizedDbId ? getFirestore(app, normalizedDbId) : getFirestore(app);
    }
  }
}

export const db = createFirestoreInstance(FIRESTORE_DATABASE_ID);

let cachedLegacyDefaultDb: Firestore | null | undefined;
export function getLegacyDefaultDb(): Firestore | null {
  if (FIRESTORE_DATABASE_ID === '(default)' || FIRESTORE_DATABASE_ID === 'default') return null;
  if (cachedLegacyDefaultDb === undefined) {
    cachedLegacyDefaultDb = createFirestoreInstance('(default)');
  }
  return cachedLegacyDefaultDb;
}

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Quota exceeded') ||
    msg.includes('Quota limit exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('Free daily read units per project')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  if (isQuotaExceededError(error)) {
    console.warn('Firestore Quota Notice: ', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

const CONN_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

export async function testConnection(force = false): Promise<void> {
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) return;
  const cacheKey = `wh_fb_conn_checked_${FIREBASE_PROJECT_ID}_${FIRESTORE_DATABASE_ID}`;
  if (!force && typeof window !== 'undefined') {
    try {
      const lastChecked = Number(window.localStorage.getItem(cacheKey) || '0');
      if (lastChecked > 0 && Date.now() - lastChecked < CONN_CHECK_TTL_MS) {
        return;
      }
    } catch {
      // Ignore localStorage unavailability
    }
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(cacheKey, String(Date.now()));
      } catch {
        // ignore
      }
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.warn(
        `[Firebase] Firestore (${FIREBASE_PROJECT_ID} / ${FIRESTORE_DATABASE_ID}) belum dapat dijangkau. Pastikan database Firestore "${FIRESTORE_DATABASE_ID}" sudah dibuat di Firebase Console dan koneksi internet aktif.`
      );
    } else if (typeof window !== 'undefined') {
      // Any server response (including expected permission-denied on test/connection) proves online reachability
      try {
        window.localStorage.setItem(cacheKey, String(Date.now()));
      } catch {
        // ignore
      }
    }
  }
}

void testConnection();
