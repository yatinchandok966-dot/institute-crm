import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  User,
  Mail,
  AtSign,
  BadgeCheck,
  Building2,
  Calendar,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  UserPlus,
  LogOut,
  Lock,
  Info,
  X,
  Send,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function formatRole(role) {
  if (!role) return 'Staff';
  return String(role).charAt(0).toUpperCase() + String(role).slice(1);
}

function formatCreatedDate(dateStr) {
  if (!dateStr) return 'Not available';
  const dt = new Date(dateStr);
  if (isNaN(dt.getTime())) return 'Not available';
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function AccountSettingsModule({ currentUser, onOpenUsersAdmin, onLogout }) {
  const [account, setAccount] = useState(currentUser || null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState('');

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  // Forgot password (email verification + token reset via Brevo)
  const [isForgotMode, setIsForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState(currentUser?.email || '');
  const [resetTokenSent, setResetTokenSent] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetNew, setShowResetNew] = useState(false);
  const [sendingToken, setSendingToken] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadMe = async () => {
      try {
        setLoadingProfile(true);
        setProfileError('');
        const res = await apiFetch('/api/auth/me');
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.user) {
          throw new Error(data?.error || 'Failed to load account details');
        }
        if (active) {
          setAccount(data.user);
          if (data.user.email) setResetEmail(data.user.email);
        }
      } catch (err) {
        if (active) setProfileError(err.message || 'Unable to load account details');
      } finally {
        if (active) setLoadingProfile(false);
      }
    };
    loadMe();
    return () => {
      active = false;
    };
  }, []);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirm password do not match.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setPasswordError(data?.error || 'Failed to update password.');
        return;
      }
      setPasswordSuccess('Your password has been updated securely.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setPasswordError('Network error while updating password. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetToken = async (e) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    const targetEmail = String(resetEmail || account?.email || '').trim();
    if (!targetEmail) {
      setForgotError('Please enter your email address.');
      return;
    }

    try {
      setSendingToken(true);
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setForgotError(data?.error || 'Failed to send reset token.');
        return;
      }
      setResetTokenSent(true);
      setResetToken('');
      setForgotSuccess(`Reset token sent to ${targetEmail} via Brevo email. Check your inbox.`);
    } catch {
      setForgotError('Network error while sending reset token.');
    } finally {
      setSendingToken(false);
    }
  };

  const handleResetPasswordWithToken = async (e) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    if (!resetToken.trim()) {
      setForgotError('Please enter the reset token from your email.');
      return;
    }
    if (resetNewPassword.length < 8) {
      setForgotError('New password must be at least 8 characters long.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setForgotError('New password and confirm password do not match.');
      return;
    }

    try {
      setResettingPassword(true);
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken.trim(), newPassword: resetNewPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setForgotError(data?.error || 'Invalid or expired reset token.');
        return;
      }
      setForgotSuccess('Password reset successfully! You can now use your new password.');
      setResetToken('');
      setResetNewPassword('');
      setResetConfirmPassword('');
    } catch {
      setForgotError('Network error while resetting password.');
    } finally {
      setResettingPassword(false);
    }
  };

  const username = account?.username || (account?.email ? account.email.split('@')[0] : '—');
  const initials =
    (account?.name || 'S')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('') || 'S';
  const roleLabel = formatRole(account?.role);

  const infoItems = [
    { label: 'Full Name', value: account?.name || '—', icon: User },
    { label: 'Email Address', value: account?.email || '—', icon: Mail },
    { label: 'Username', value: username, icon: AtSign },
    { label: 'Role', value: roleLabel, icon: BadgeCheck },
    { label: 'Organization', value: account?.organization || 'EduPulse Academy', icon: Building2 },
    { label: 'Account Creation Date', value: formatCreatedDate(account?.created_at), icon: Calendar },
  ];

  const signOutDialog =
    isSignOutConfirmOpen &&
    typeof document !== 'undefined' &&
    createPortal(
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <LogOut className="w-4 h-4 text-rose-600" />
              Confirm Sign Out
            </h3>
            <button
              type="button"
              onClick={() => setIsSignOutConfirmOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 text-xs text-slate-600 leading-relaxed">
            Are you sure you want to sign out of your EduPulse CRM session? You will need to sign in again to access your workspace.
          </div>
          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsSignOutConfirmOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-200/70 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setIsSignOutConfirmOpen(false);
                if (onLogout) onLogout();
              }}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>,
      document.body
    );

  return (
    <div className="p-6 md:p-8 lg:p-10 space-y-6 w-full max-w-7xl mx-auto">
      {/* Breadcrumb + Top Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium text-slate-400">
            Settings <span className="mx-1">&rsaquo;</span>{' '}
            <span className="text-indigo-600 font-semibold">Privacy &amp; Account</span>
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
            {account?.role === 'director' ? 'Admin profile' : `${roleLabel} profile`}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            View your account details and manage your password.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {onOpenUsersAdmin && (
            <button
              type="button"
              onClick={onOpenUsersAdmin}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 shadow-xs transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add Staff</span>
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={() => setIsSignOutConfirmOpen(true)}
              className="px-4 py-2 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-semibold flex items-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {/* 1. Dark Navy Profile Banner */}
      <section className="relative rounded-2xl bg-gradient-to-r from-[#19235c] via-[#1c2d78] to-[#1d3994] text-white p-6 shadow-sm overflow-hidden">
        {/* Subtle decorative rings on the right */}
        <div className="pointer-events-none absolute -right-12 -top-12 w-56 h-56 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-4 -top-4 w-40 h-40 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute right-6 top-6 w-20 h-20 rounded-full border border-white/10" />

        <div className="relative flex items-center gap-4">
          <div className="w-14 h-14 rounded-xl bg-white/15 border border-white/25 text-white font-bold text-xl flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-bold tracking-tight truncate">
                {account?.name || 'Staff Account'}
              </h2>
              <span className="px-2.5 py-0.5 text-[10px] font-semibold rounded-md bg-white/15 text-white border border-white/20">
                {roleLabel}
              </span>
            </div>
            <p className="text-xs text-indigo-100 mt-0.5 truncate">
              {account?.email || 'Loading email...'}
            </p>
            <p className="text-[11px] text-indigo-200/90 mt-1 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              <span>{account?.organization || 'EduPulse Academy'} &bull; Account &amp; Security</span>
            </p>
          </div>
        </div>
      </section>

      {/* Main Content Stack */}
      <div className="space-y-6">
        {/* 2. Personal Account Information (Read-only) */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Personal Account Information</h3>
                <p className="text-[11px] text-slate-500">
                  Read-only profile details synced from your CRM account
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded-md bg-slate-50 text-slate-600 border border-slate-200 shrink-0">
              <Lock className="w-3 h-3" />
              Read-only
            </span>
          </div>

          <div className="p-6 space-y-5">
            {loadingProfile ? (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                <p className="text-xs mt-2">Loading account information...</p>
              </div>
            ) : profileError ? (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{profileError}</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5">
                  {infoItems.map(({ label, value, icon: Icon }) => (
                    <div key={label} className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center text-indigo-600 shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500">{label}</p>
                        <p className="text-xs font-bold text-slate-900 mt-0.5 break-all">{value}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="px-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] text-slate-500 flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>These details are managed through your CRM account.</span>
                </div>
              </>
            )}
          </div>
        </section>

        {/* 3. Change Password / Forgot Password via Brevo Email */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isForgotMode ? 'Reset Password via Email' : 'Change Password'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isForgotMode
                    ? 'Verify your email via Brevo to receive a reset token'
                    : 'Update your password regularly to keep your account secure'}
                </p>
              </div>
            </div>
          </div>

          {!isForgotMode ? (
            <form onSubmit={handleChangePassword} className="p-6 space-y-4 text-xs">
              {passwordError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              {passwordSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Current Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                  >
                    {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    New Password <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showNew ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showNew ? 'Hide new password' : 'Show new password'}
                    >
                      {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Confirm New Password <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-1 space-y-2.5">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>{submitting ? 'Updating Password...' : 'Update Password'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsForgotMode(true);
                    setForgotError('');
                    setForgotSuccess('');
                    setResetEmail(account?.email || '');
                  }}
                  className="w-full text-center text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 py-1"
                >
                  Forgot current password? Verify email &amp; reset
                </button>
              </div>
            </form>
          ) : (
            <div className="p-6 space-y-4 text-xs">
              {forgotError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{forgotError}</span>
                </div>
              )}

              {forgotSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{forgotSuccess}</span>
                </div>
              )}

              <form onSubmit={handleSendResetToken} className="space-y-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Registered Email <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="your.email@domain.com"
                      className="flex-1 h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={sendingToken}
                      className="px-3.5 h-10 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                    >
                      {sendingToken ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{resetTokenSent ? 'Resend' : 'Send Token'}</span>
                    </button>
                  </div>
                </div>
              </form>

              <form onSubmit={handleResetPasswordWithToken} className="space-y-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Reset Token (from Email) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    name="crm_reset_token"
                    autoComplete="off"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste reset token from email"
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    New Password <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showResetNew ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetNew((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    >
                      {showResetNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Confirm New Password <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={resettingPassword}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {resettingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{resettingPassword ? 'Resetting Password...' : 'Verify Token & Reset Password'}</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setIsForgotMode(false);
                  setForgotError('');
                  setForgotSuccess('');
                }}
                className="w-full flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-700 py-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Change Password
              </button>
            </div>
          )}
        </section>
      </div>

      {signOutDialog}
    </div>
  );
}
