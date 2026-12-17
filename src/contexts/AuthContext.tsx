import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  type User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  auth,
  firebaseConfig,
  googleProvider,
} from '../firebase';

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  isSigningIn: boolean;
  authError: string | null;
  authNotice: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<void>;
  resetPassword: (email: string) => Promise<boolean>;
  sendVerificationEmail: () => Promise<void>;
  reloadUser: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthMessages: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

type AuthMethodContext = 'email' | 'google';

function mapFirebaseAuthError(
  err: unknown,
  method: AuthMethodContext = 'email'
): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const customEmail =
    typeof err === 'object' &&
    err !== null &&
    'customData' in err &&
    typeof (err as { customData?: { email?: unknown } }).customData?.email ===
      'string'
      ? (err as { customData: { email: string } }).customData.email
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/user-disabled':
      return 'Akun ini telah dinonaktifkan. Hubungi administrator.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Email atau kata sandi tidak sesuai.';
    case 'auth/invalid-credential':
      if (method === 'google') {
        return `Login Google gagal memvalidasi kredensial (${code}). Detail: ${rawMessage}`;
      }
      return 'Email atau kata sandi tidak sesuai.';
    case 'auth/internal-error':
    case 'auth/invalid-oauth-provider':
      return `Terjadi kesalahan internal autentikasi (${code}). ${rawMessage}`;
    case 'auth/email-already-in-use':
      return 'Alamat email ini sudah terdaftar. Silakan masuk atau gunakan reset kata sandi.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Tunggu beberapa saat lalu coba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi internet diperlukan untuk autentikasi akun.';
    case 'auth/popup-blocked':
      return 'Popup login diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.';
    case 'auth/account-exists-with-different-credential':
      return `Email${customEmail ? ` (${customEmail})` : ''} sudah terdaftar menggunakan metode masuk lain (misalnya Google atau Email/Password). Masuk menggunakan metode sebelumnya, atau aktifkan "Multiple accounts per email address" pada Authentication > Settings di Firebase Console.`;
    case 'auth/unauthorized-domain':
      return `Domain aplikasi ini (${window.location.hostname}) belum terdaftar pada Authorized Domains di Firebase Console.`;
    case 'auth/operation-not-allowed':
      return `Metode login ${method === 'google' ? 'Google' : 'Email/Password'} belum diaktifkan di Firebase Console (Project: ${firebaseConfig.projectId}).`;
    default:
      return code
        ? `Gagal masuk (${code}): ${rawMessage}`
        : rawMessage || 'Terjadi kesalahan saat proses autentikasi.';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [, setProfileRevision] = useState(0);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setAuthReady(true);
      },
      (err) => {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Gagal memeriksa status autentikasi Firebase.'
        );
        setAuthReady(true);
      }
    );
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthNotice(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error('Google Sign-In Error:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-closed-by-user') {
        setAuthNotice('Jendela login Google ditutup sebelum proses selesai.');
        return;
      }
      setAuthError(mapFirebaseAuthError(err, 'google'));
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      setAuthNotice(null);
      setIsSigningIn(true);
      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } catch (err) {
        setAuthError(mapFirebaseAuthError(err));
      } finally {
        setIsSigningIn(false);
      }
    },
    []
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      setAuthError(null);
      setAuthNotice(null);
      setIsSigningIn(true);
      try {
        const credential = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        const cleanName = displayName?.trim();
        if (cleanName) {
          await updateProfile(credential.user, { displayName: cleanName });
        }
        try {
          await sendEmailVerification(credential.user);
          setAuthNotice(
            `Akun dibuat. Tautan verifikasi email telah dikirim ke ${email.trim()}.`
          );
        } catch {
          // Non-fatal if verification email rate-limited
        }
        await reload(credential.user);
        setUser(auth.currentUser);
        setProfileRevision((v) => v + 1);
      } catch (err) {
        setAuthError(mapFirebaseAuthError(err));
      } finally {
        setIsSigningIn(false);
      }
    },
    []
  );

  const resetPassword = useCallback(async (email: string): Promise<boolean> => {
    setAuthError(null);
    setAuthNotice(null);
    setIsSigningIn(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setAuthNotice(
        `Tautan reset kata sandi telah dikirim ke ${email.trim()} jika email tersebut terdaftar.`
      );
      return true;
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
      return false;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const sendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice(
        `Email verifikasi telah dikirim ulang ke ${auth.currentUser.email || 'alamat email Anda'}.`
      );
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  }, []);

  const reloadUser = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await reload(auth.currentUser);
      await auth.currentUser.getIdToken(true);
      setUser(auth.currentUser);
      setProfileRevision((v) => v + 1);
      if (auth.currentUser?.emailVerified) {
        setAuthNotice('Email berhasil diverifikasi. Sinkronisasi Cloud Firestore aktif.');
      } else {
        setAuthNotice('Email belum terverifikasi. Periksa kotak masuk atau folder spam Anda.');
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOut(auth);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  }, []);

  const clearAuthMessages = useCallback(() => {
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        isSigningIn,
        authError,
        authNotice,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        sendVerificationEmail,
        reloadUser,
        signOutUser,
        clearAuthMessages,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return ctx;
}
