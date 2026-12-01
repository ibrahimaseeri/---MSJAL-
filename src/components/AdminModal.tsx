import React, { useEffect, useState } from 'react';
import { Lock, LogOut, ShieldCheck, Trash2, X } from 'lucide-react';
import { auth, ROOT_ADMIN_EMAIL, signInWithGoogle } from '../firebase';
import { AdminStatus, AudioBitrate, StudioPolicy } from '../types/audio';
import { formatFileSize } from '../utils/audioExport';

interface AdminModalProps {
  isOpen: boolean;
  adminToken: string | null;
  policy: StudioPolicy;
  recordingsCount: number;
  totalBytes: number;
  userEmail: string | null;
  isGoogleAdmin: boolean;
  onClose: () => void;
  onAdminTokenChange: (token: string | null) => void;
  onPolicyUpdated: (policy: StudioPolicy) => void;
  onSyncFirestorePolicy: (policy: Omit<StudioPolicy, 'updatedAt'>) => Promise<void>;
  onClearAllLocalRecordings: () => Promise<void>;
}

export const AdminModal: React.FC<AdminModalProps> = ({
  isOpen,
  adminToken,
  policy,
  recordingsCount,
  totalBytes,
  userEmail,
  isGoogleAdmin,
  onClose,
  onAdminTokenChange,
  onPolicyUpdated,
  onSyncFirestorePolicy,
  onClearAllLocalRecordings,
}) => {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [maxMinutes, setMaxMinutes] = useState(policy.maxRecordingMinutes);
  const [allowImport, setAllowImport] = useState(policy.allowImport);
  const [defaultBitrate, setDefaultBitrate] = useState<AudioBitrate>(policy.defaultBitrate);
  const [announcement, setAnnouncement] = useState(policy.announcement);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    setMaxMinutes(policy.maxRecordingMinutes);
    setAllowImport(policy.allowImport);
    setDefaultBitrate(policy.defaultBitrate);
    setAnnouncement(policy.announcement);
  }, [policy]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessMsg(null);
    setConfirmClearAll(false);

    const headers: HeadersInit = {};
    if (adminToken) {
      headers.Authorization = `Bearer ${adminToken}`;
    }

    fetch('/api/admin/status', { headers })
      .then((res) => res.json())
      .then((data: AdminStatus) => {
        setStatus(data);
        if (adminToken && !data.authenticated) {
          onAdminTokenChange(null);
        }
      })
      .catch(() => {
        setError('تعذر الاتصال بخادم الإدارة.');
      });
  }, [isOpen, adminToken, onAdminTokenChange]);

  if (!isOpen) return null;

  const needsInitialClaim = status !== null && !status.configured && !status.claimed;
  const isUnlocked = Boolean(adminToken && status?.authenticated);

  const handleGoogleAdminLogin = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser || currentUser.email?.toLowerCase() !== ROOT_ADMIN_EMAIL) {
        const cred = await signInWithGoogle();
        currentUser = cred.user;
      }

      if (!currentUser.emailVerified || currentUser.email?.toLowerCase() !== ROOT_ADMIN_EMAIL) {
        setError(`حساب الإدارة المخوّل هو ${ROOT_ADMIN_EMAIL} فقط.`);
        return;
      }

      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/admin/verify-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'تعذر التحقق من حساب الإداري.');
        return;
      }
      onAdminTokenChange(data.token);
      setStatus((prev) =>
        prev
          ? { ...prev, authenticated: true }
          : { configured: false, claimed: false, authenticated: true }
      );
    } catch {
      setError('تعذر إتمام تسجيل دخول الإداري عبر Google.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passcodeInput.trim().length < 6) {
      setError('يجب أن يتكون رمز الإدارة من 6 أحرف على الأقل.');
      return;
    }
    if (passcodeInput.trim() !== confirmPasscodeInput.trim()) {
      setError('رمز الدخول وتأكيده غير متطابقين.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/admin/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'تعذر تعيين رمز الإدارة.');
        return;
      }
      onAdminTokenChange(data.token);
      setStatus({ configured: false, claimed: true, authenticated: true });
      setPasscodeInput('');
      setConfirmPasscodeInput('');
    } catch {
      setError('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!passcodeInput.trim()) {
      setError('يرجى إدخال رمز الدخول.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'رمز الدخول غير صحيح.');
        return;
      }
      onAdminTokenChange(data.token);
      setStatus((prev) =>
        prev
          ? { ...prev, authenticated: true }
          : { configured: true, claimed: true, authenticated: true }
      );
      setPasscodeInput('');
    } catch {
      setError('حدث خطأ أثناء التحقق من رمز الدخول.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setError(null);
    setSuccessMsg(null);
    setIsSubmitting(true);

    try {
      const payload = {
        maxRecordingMinutes: Number(maxMinutes),
        allowImport,
        defaultBitrate,
        announcement: announcement.trim(),
      };

      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          onAdminTokenChange(null);
        }
        setError(data.error || 'تعذر حفظ إعدادات الإدارة.');
        return;
      }

      onPolicyUpdated(data);
      if (isGoogleAdmin) {
        await onSyncFirestorePolicy(payload);
      }
      setSuccessMsg('تم تحديث سياسات الاستوديو بنجاح.');
    } catch {
      setError('تعذر حفظ التغييرات.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdminLogout = async () => {
    if (adminToken) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => undefined);
    }
    onAdminTokenChange(null);
    setStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-[#191614] border border-[#EFE7DF]/[0.12] p-6 flex flex-col gap-5 shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#EFE7DF]/[0.08]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck
              className={`w-4 h-4 ${isUnlocked ? 'text-emerald-400' : 'text-[#E58A4B]'}`}
            />
            <h2 id="admin-modal-title" className="text-base font-semibold text-[#F5EFEA]">
              إدارة الاستوديو
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A89F96] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            aria-label="إغلاق لوحة الإدارة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        {successMsg && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200">
            {successMsg}
          </div>
        )}

        {!status ? (
          <div className="py-8 text-center text-xs text-[#A89F96]">
            جارٍ التحقق من حالة الإدارة...
          </div>
        ) : !isUnlocked ? (
          <div className="flex flex-col gap-5">
            {/* Google Admin Direct Sign-In for alaseeri07@gmail.com */}
            <div className="p-4 rounded-xl bg-[#110F0E] border border-[#D97736]/30 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-[#F5EFEA]">
                  دخول الإداري المعتمد عبر Google
                </span>
                <span dir="ltr" className="text-[11px] font-mono-tabular text-[#A89F96] w-fit">
                  {ROOT_ADMIN_EMAIL}
                </span>
              </div>
              <button
                type="button"
                onClick={handleGoogleAdminLogin}
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 rounded-xl bg-[#F5EFEA] hover:bg-white text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.14 7.21 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.03 14.02c-.25-.73-.39-1.51-.39-2.32s.14-1.59.39-2.32V6.24H1.04C.38 7.56 0 9.04 0 10.6s.38 3.04 1.04 4.36l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.86 1.04 6.84l3.99 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
                  />
                </svg>
                <span>
                  {isGoogleAdmin
                    ? `دخول مباشر كإداري (${ROOT_ADMIN_EMAIL})`
                    : `تسجيل دخول الإداري عبر Google`}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-[#7A7169]">
              <div className="flex-1 h-px bg-[#EFE7DF]/[0.08]" />
              <span>أو الدخول برمز الإدارة</span>
              <div className="flex-1 h-px bg-[#EFE7DF]/[0.08]" />
            </div>

            {needsInitialClaim ? (
              <form onSubmit={handleClaim} className="flex flex-col gap-4">
                <div className="p-3 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.08] text-xs text-[#D6CEC5] leading-relaxed">
                  لم يتم ضبط رمز الإدارة في متغيرات البيئة بعد. يمكنك تعيين رمز الدخول الآن لتأمين لوحة الإدارة.
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="claim-passcode" className="text-xs font-medium text-[#D6CEC5]">
                    رمز الدخول الجديد
                  </label>
                  <input
                    id="claim-passcode"
                    type="password"
                    dir="ltr"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="أدخل رمز الدخول..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-sm text-[#F5EFEA] focus:outline-none focus:border-[#D97736]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="claim-passcode-confirm" className="text-xs font-medium text-[#D6CEC5]">
                    تأكيد رمز الدخول
                  </label>
                  <input
                    id="claim-passcode-confirm"
                    type="password"
                    dir="ltr"
                    value={confirmPasscodeInput}
                    onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                    placeholder="أعد إدخال الرمز..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-sm text-[#F5EFEA] focus:outline-none focus:border-[#D97736]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'جارٍ الحفظ...' : 'حفظ الرمز وفتح الإدارة'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerify} className="flex flex-col gap-4">
                <div className="flex items-center gap-2 text-xs text-[#A89F96]">
                  <Lock className="w-3.5 h-3.5 text-[#8C8278]" />
                  <span>أدخل رمز الدخول الخاص بالإدارة للمتابعة.</span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-passcode" className="text-xs font-medium text-[#D6CEC5]">
                    رمز الدخول
                  </label>
                  <input
                    id="admin-passcode"
                    type="password"
                    dir="ltr"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-sm text-[#F5EFEA] focus:outline-none focus:border-[#D97736]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'جارٍ التحقق...' : 'فتح لوحة الإدارة'}
                </button>
              </form>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#110F0E] border border-[#EFE7DF]/[0.07] text-xs">
              <div className="flex flex-col gap-1">
                <span className="text-[#8C8278]">التسجيلات المحلية</span>
                <span className="font-mono-tabular text-[#F5EFEA] font-semibold">
                  {recordingsCount} مقطع ({formatFileSize(totalBytes)})
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[#8C8278]">حساب Google المتصل</span>
                <span className="text-[#F5EFEA] truncate" dir="ltr">
                  {userEmail || 'غير متصل'}
                </span>
              </div>
            </div>

            <form onSubmit={handleSavePolicy} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-max-min" className="text-xs font-medium text-[#D6CEC5]">
                    الحد الأقصى للتسجيل (بالدقائق)
                  </label>
                  <input
                    id="admin-max-min"
                    type="number"
                    min={1}
                    max={240}
                    dir="ltr"
                    value={maxMinutes}
                    onChange={(e) => setMaxMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-xs font-mono-tabular text-[#F5EFEA] focus:outline-none focus:border-[#D97736]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-bitrate" className="text-xs font-medium text-[#D6CEC5]">
                    معدل البت الافتراضي
                  </label>
                  <select
                    id="admin-bitrate"
                    dir="ltr"
                    value={defaultBitrate}
                    onChange={(e) =>
                      setDefaultBitrate(Number(e.target.value) as AudioBitrate)
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-xs font-mono-tabular text-[#F5EFEA] focus:outline-none focus:border-[#D97736]"
                  >
                    <option value={96000}>96 kbps</option>
                    <option value={192000}>192 kbps</option>
                    <option value={320000}>320 kbps</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAllowImport((prev) => !prev)}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.08] text-xs font-medium text-[#F5EFEA] cursor-pointer"
              >
                <span>السماح باستيراد الملفات الصوتية الخارجية</span>
                <span className={allowImport ? 'text-emerald-400' : 'text-red-400'}>
                  {allowImport ? 'مسموح' : 'معطّل'}
                </span>
              </button>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="admin-announcement" className="text-xs font-medium text-[#D6CEC5]">
                  رسالة تنبيه أعلى الاستوديو (اختياري)
                </label>
                <input
                  id="admin-announcement"
                  type="text"
                  maxLength={300}
                  value={announcement}
                  onChange={(e) => setAnnouncement(e.target.value)}
                  placeholder="مثال: تأكد من توصيل الميكروفون قبل بدء الجلسة..."
                  className="w-full px-3.5 py-2 rounded-lg bg-[#110F0E] border border-[#EFE7DF]/[0.1] text-xs text-[#F5EFEA] placeholder:text-[#6B625B] focus:outline-none focus:border-[#D97736]"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 rounded-xl bg-[#D97736] hover:bg-[#E58A4B] text-[#110F0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'جارٍ الحفظ...' : 'حفظ سياسات الإدارة'}
              </button>
            </form>

            <div className="pt-3 border-t border-[#EFE7DF]/[0.07] flex flex-wrap items-center justify-between gap-3">
              {!confirmClearAll ? (
                <button
                  type="button"
                  disabled={recordingsCount === 0}
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح جميع التسجيلات المحلية</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearAllLocalRecordings();
                      setConfirmClearAll(false);
                      setSuccessMsg('تم مسح جميع التسجيلات المحلية.');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#E04F3E] hover:bg-[#EA5D4D] text-xs font-medium text-white cursor-pointer"
                  >
                    تأكيد المسح النهائي
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] text-xs text-[#D6CEC5] cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleAdminLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-[#F5EFEA] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>قفل الإدارة</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
