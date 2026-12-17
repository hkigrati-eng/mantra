import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOnlineStatus } from '../hooks/usePWA';

type AuthMode = 'login' | 'register' | 'reset';

interface LoginPageProps {
  onContinueOffline?: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onContinueOffline }) => {
  const isOnline = useOnlineStatus();
  const {
    isSigningIn,
    authError,
    authNotice,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    resetPassword,
    clearAuthMessages,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setLocalError(null);
    clearAuthMessages();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthMessages();

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setLocalError('Masukkan alamat email terlebih dahulu.');
      return;
    }

    if (mode === 'reset') {
      const sent = await resetPassword(cleanEmail);
      if (sent) {
        setMode('login');
      }
      return;
    }

    if (password.length < 6) {
      setLocalError('Kata sandi minimal 6 karakter.');
      return;
    }

    if (mode === 'register') {
      if (password !== confirmPassword) {
        setLocalError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
      await signUpWithEmail(cleanEmail, password, displayName);
      return;
    }

    await signInWithEmail(cleanEmail, password);
  };

  const activeError = localError || authError;

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-slate-50 text-slate-900">
      {/* Left Structural Brand & Engineering Context Panel */}
      <section className="lg:col-span-5 bg-[#0f213d] text-white p-8 sm:p-10 lg:p-12 flex flex-col justify-between gap-10">
        <div className="space-y-8">
          <div className="flex items-center gap-3">
            <svg
              width="38"
              height="38"
              viewBox="0 0 36 36"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="shrink-0"
              aria-hidden="true"
            >
              <rect
                x="1"
                y="1"
                width="34"
                height="34"
                rx="6"
                fill="#163158"
                stroke="#0d9488"
                strokeWidth="1.5"
              />
              <path
                d="M9 25V11L18 19L27 11V25"
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeLinecap="square"
                strokeLinejoin="miter"
              />
              <path
                d="M14 25H22"
                stroke="#14b8a6"
                strokeWidth="2.4"
                strokeLinecap="square"
              />
            </svg>
            <div>
              <div className="text-lg font-bold tracking-tight text-white leading-none">
                MANTRA
              </div>
              <div className="text-xs text-slate-300 mt-1">
                Maintenance Technical Reference Assistant
              </div>
            </div>
          </div>

          <div className="space-y-4 max-w-md">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-snug text-balance">
              Asisten Referensi Teknis Pemeliharaan Pembangkitan
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Masuk untuk mengakses repositori dokumen teknis peralatan Anda, menelusuri parameter pengoperasian, dan menyinkronkan riwayat analisis antar-perangkat.
            </p>
          </div>

          <div className="divide-y divide-slate-700/70 border-t border-b border-slate-700/70 max-w-md text-xs text-slate-300">
            <div className="py-3.5 space-y-1">
              <div className="font-semibold text-white">
                Verifikasi Berbasis Sumber Asli
              </div>
              <p className="leading-relaxed text-slate-300">
                Setiap jawaban ditelusuri langsung dari dokumen PDF, DOCX, dan XLSX yang Anda unggah beserta kutipan dan rujukan halaman.
              </p>
            </div>
            <div className="py-3.5 space-y-1">
              <div className="font-semibold text-white">
                Isolasi Ketat per Equipment ID
              </div>
              <p className="leading-relaxed text-slate-300">
                Referensi dipisahkan per Tag Number peralatan serta dilengkapi deteksi otomatis perbedaan nilai antar-dokumen.
              </p>
            </div>
            <div className="py-3.5 space-y-1">
              <div className="font-semibold text-white">
                Sinkronisasi Cloud &amp; Dukungan Offline
              </div>
              <p className="leading-relaxed text-slate-300">
                Dokumen dan riwayat tersimpan aman per akun di Firestore sekaligus tersalin di perangkat untuk pemakaian tanpa internet.
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed max-w-md">
          Keputusan kelayakan operasi, persetujuan parameter teknis, dan tindakan pemeliharaan tetap menjadi kewenangan personel berwenang.
        </p>
      </section>

      {/* Right Authentication Workspace */}
      <main className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold tracking-tight text-[#0f213d]">
              {mode === 'login'
                ? 'Masuk ke MANTRA'
                : mode === 'register'
                ? 'Buat Akun Baru'
                : 'Reset Kata Sandi'}
            </h2>
            <p className="text-sm text-slate-600">
              {mode === 'login'
                ? 'Gunakan email dan kata sandi yang terdaftar untuk membuka ruang kerja teknis.'
                : mode === 'register'
                ? 'Daftarkan akun baru untuk menyimpan dokumen dan riwayat pencarian Anda.'
                : 'Masukkan email akun Anda untuk menerima tautan pengaturan ulang kata sandi.'}
            </p>
          </div>

          {mode !== 'reset' ? (
            <div
              className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md"
              role="tablist"
              aria-label="Mode autentikasi"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`py-2 px-3 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white text-[#0f213d] border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`py-2 px-3 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white text-[#0f213d] border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daftar Akun
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke halaman masuk</span>
            </button>
          )}

          {!isOnline && (
            <div className="p-3.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2.5">
              <div className="flex items-start gap-2">
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  Perangkat sedang offline. Autentikasi akun memerlukan internet, namun Anda tetap dapat membuka Mode Offline Lokal untuk dokumen yang sudah tersimpan di perangkat.
                </span>
              </div>
              {onContinueOffline && (
                <button
                  type="button"
                  onClick={onContinueOffline}
                  className="w-full py-2 px-3 rounded border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-950 font-medium transition-colors whitespace-nowrap"
                >
                  Lanjutkan Mode Offline Lokal
                </button>
              )}
            </div>
          )}

          {activeError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-900 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span className="break-words">{activeError}</span>
            </div>
          )}

          {authNotice && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span className="break-words">{authNotice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-display-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nama Lengkap (Opsional)
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-display-name"
                    type="text"
                    maxLength={100}
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-slate-700"
              >
                Alamat Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@perusahaan.com"
                  className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Kata Sandi
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800"
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={
                      mode === 'register' ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full pl-9 pr-10 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 absolute right-1.5 top-1/2 -translate-y-1/2 rounded"
                    aria-label={
                      showPassword
                        ? 'Sembunyikan kata sandi'
                        : 'Tampilkan kata sandi'
                    }
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-confirm-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    className="w-full pl-9 pr-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={!isOnline || isSigningIn}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-md bg-[#0f213d] hover:bg-[#163158] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>
                {isSigningIn
                  ? 'Memproses...'
                  : mode === 'login'
                  ? 'Masuk ke Halaman Utama'
                  : mode === 'register'
                  ? 'Daftar & Masuk'
                  : 'Kirim Tautan Reset'}
              </span>
            </button>
          </form>

          {mode !== 'reset' && (
            <>
              <div className="relative flex items-center">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-xs text-slate-400">atau</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={!isOnline || isSigningIn}
                  onClick={() => {
                    clearAuthMessages();
                    setLocalError(null);
                    void signInWithGoogle();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-800 text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <svg
                    className="w-4 h-4 shrink-0"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Masuk dengan Google</span>
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
