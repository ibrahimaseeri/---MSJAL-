import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { RecorderSettings, RecordingItem, StudioPolicy } from './types/audio';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ROOT_ADMIN_EMAIL = 'alaseeri07@gmail.com';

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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutGoogle() {
  return signOut(auth);
}

export async function syncUserPrivateProfile(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const path = `users/${user.uid}/private/profile`;
  try {
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email: user.email.slice(0, 254),
      displayName: (user.displayName || user.email.split('@')[0] || 'مستخدم').slice(0, 120),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      payload.photoURL = user.photoURL.slice(0, 500);
    }
    await setDoc(doc(db, 'users', user.uid, 'private', 'profile'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserStudioPreferences(
  uid: string
): Promise<Partial<RecorderSettings> | null> {
  const path = `users/${uid}/preferences/studio`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'studio'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      bitrate: data.bitrate,
      defaultExportFormat: data.defaultExportFormat,
      countdownSeconds: data.countdownSeconds,
      autoNamingMode: data.autoNamingMode,
      clipWarningEnabled: data.clipWarningEnabled,
      noiseSuppression: data.noiseSuppression,
      echoCancellation: data.echoCancellation,
      autoGainControl: data.autoGainControl,
      voiceMode: data.voiceMode,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserStudioPreferences(
  uid: string,
  settings: RecorderSettings
): Promise<void> {
  const path = `users/${uid}/preferences/studio`;
  try {
    await setDoc(doc(db, 'users', uid, 'preferences', 'studio'), {
      uid,
      bitrate: settings.bitrate,
      defaultExportFormat: settings.defaultExportFormat,
      countdownSeconds: settings.countdownSeconds,
      autoNamingMode: settings.autoNamingMode,
      clipWarningEnabled: settings.clipWarningEnabled,
      noiseSuppression: settings.noiseSuppression,
      echoCancellation: settings.echoCancellation,
      autoGainControl: settings.autoGainControl,
      voiceMode: settings.voiceMode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncRecordingMetadata(
  uid: string,
  rec: RecordingItem,
  isNew: boolean
): Promise<void> {
  const safeId = rec.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${uid}/recordings/${safeId}`;
  try {
    const docRef = doc(db, 'users', uid, 'recordings', safeId);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      title: (rec.title || 'تسجيل صوتي').slice(0, 200),
      durationMs: Math.max(0, Math.min(86400000, Math.round(rec.durationMs))),
      mimeType: (rec.mimeType || 'audio/webm').slice(0, 80),
      sizeBytes: Math.max(0, Math.round(rec.sizeBytes)),
      sampleRate: Math.max(8000, Math.min(192000, Math.round(rec.sampleRate))),
      favorite: Boolean(rec.favorite),
      notes: (rec.notes || '').slice(0, 2000),
      markerCount: Math.max(0, Math.min(1000, rec.markers.length)),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      payload.createdAt = serverTimestamp();
      await setDoc(docRef, payload);
    } else {
      const existing = await getDoc(docRef);
      if (existing.exists()) {
        await setDoc(
          docRef,
          { ...payload, createdAt: existing.data().createdAt },
          { merge: true }
        );
      } else {
        payload.createdAt = serverTimestamp();
        await setDoc(docRef, payload);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRecordingMetadata(
  uid: string,
  recordingId: string
): Promise<void> {
  const safeId = recordingId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${uid}/recordings/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'recordings', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadFirestoreStudioConfig(): Promise<StudioPolicy | null> {
  const path = 'studio_config/global';
  try {
    const snap = await getDoc(doc(db, 'studio_config', 'global'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      maxRecordingMinutes: Number(data.maxRecordingMinutes) || 60,
      allowImport: Boolean(data.allowImport),
      defaultBitrate:
        data.defaultBitrate === 96000 ||
        data.defaultBitrate === 192000 ||
        data.defaultBitrate === 320000
          ? data.defaultBitrate
          : 192000,
      announcement: typeof data.announcement === 'string' ? data.announcement : '',
      updatedAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveFirestoreStudioConfig(
  uid: string,
  policy: Omit<StudioPolicy, 'updatedAt'>
): Promise<void> {
  const path = 'studio_config/global';
  try {
    await setDoc(doc(db, 'studio_config', 'global'), {
      maxRecordingMinutes: Math.max(1, Math.min(240, Math.round(policy.maxRecordingMinutes))),
      allowImport: Boolean(policy.allowImport),
      defaultBitrate: policy.defaultBitrate,
      announcement: policy.announcement.slice(0, 300),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
