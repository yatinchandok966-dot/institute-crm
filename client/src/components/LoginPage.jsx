import React, { useState } from 'react';
import {
  School,
  Lock,
  Mail,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Eye,
  EyeOff,
  Users,
  GraduationCap,
  ArrowRight,
  TrendingUp,
  CalendarCheck,
  Receipt,
  MessagesSquare,
  ArrowUpRight,
  Sparkles,
} from 'lucide-react';
import { setCsrfToken } from '../utils/api';

export default function LoginPage({ onLoginSuccess }) {
  const initialResetToken =
    typeof window !== 'undefined'
      ? (new URLSearchParams(window.location.search).get('resetToken') ||
         new URLSearchParams(window.location.search).get('token') ||
         '')
      : '';
  const [step, setStep] = useState(initialResetToken ? 'reset_password' : 'credentials'); // 'credentials' | 'mfa_verify' | 'mfa_enroll' | 'recovery_codes' | 'reset_password'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [showForgotNote, setShowForgotNote] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState({ type: '', text: '' });
  const [forgotSending, setForgotSending] = useState(false);
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetSuccessMsg, setResetSuccessMsg] = useState('');
  const [code, setCode] = useState('');
  const [enrollData, setEnrollData] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [pendingSessionData, setPendingSessionData] = useState(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Sign in failed');
        return;
      }

      if (data.mfaRequired) {
        setCode('');
        if (data.purpose === 'enroll') {
          setEnrollData({ otpauthUrl: data.otpauthUrl, manualSecret: data.manualSecret });
          setStep('mfa_enroll');
        } else {
          setStep('mfa_verify');
        }
        return;
      }

      setCsrfToken(data.csrfToken);
      onLoginSuccess(data.user);
    } catch {
      setError('Network error while connecting to server');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Invalid MFA code');
        return;
      }
      setCsrfToken(data.csrfToken);
      onLoginSuccess(data.user);
    } catch {
      setError('Network error while verifying MFA');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaEnroll = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'MFA enrollment failed');
        return;
      }
      setCsrfToken(data.csrfToken);
      setRecoveryCodes(data.recoveryCodes || []);
      setPendingSessionData(data.user);
      setStep('recovery_codes');
    } catch {
      setError('Network error while enrolling MFA');
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (text, setter) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      setTimeout(() => setter(false), 2000);
    } catch {
      // ignore clipboard failures
    }
  };

  const isPasswordRecoveryView = step === 'reset' || step === 'forgot';

  return (
    <div
      className={
        isPasswordRecoveryView
          ? 'min-h-screen w-full bg-slate-50 flex items-center justify-center px-4 py-6 sm:p-6'
          : 'min-h-screen w-full bg-white grid grid-cols-1 lg:grid-cols-2'
      }
    >
      {/* Left 50% — Orbital CRM Showcase (hidden in reset/forgot password view) */}
      {!isPasswordRecoveryView && (
      <div className="relative overflow-hidden bg-[#211955] text-white p-8 sm:p-10 xl:p-12 hidden lg:flex flex-col justify-between min-h-[420px] lg:min-h-screen">
        {/* Layered ambient radial glows */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(99, 70, 215, 0.42) 0%, rgba(45, 33, 118, 0.55) 45%, rgba(22, 16, 63, 0.96) 100%)',
          }}
        />
        <div className="pointer-events-none absolute -top-28 -left-28 w-80 h-80 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -right-28 w-96 h-96 rounded-full bg-indigo-500/20 blur-3xl" />

        {/* Top-left eyebrow */}
        <div className="relative z-10">
          <span className="text-[11px] font-semibold tracking-[0.2em] uppercase text-indigo-200/75">
            Your Connected CRM Workspace
          </span>
        </div>

        {/* Center Orbital Constellation */}
        <div className="relative z-10 flex flex-col items-center justify-center my-8 lg:my-0">
          <div className="relative w-[300px] h-[300px] sm:w-[370px] sm:h-[370px] flex items-center justify-center">
            {/* Outer & inner orbital rings */}
            <div className="absolute inset-3 sm:inset-4 rounded-full border border-white/15" />
            <div className="absolute inset-12 sm:inset-14 rounded-full border border-white/10" />

            {/* Subtle 4-point sparkles on the orbit */}
            <Sparkles className="w-3.5 h-3.5 text-indigo-200/60 absolute top-2 left-1/2 -translate-x-1/2" />
            <Sparkles className="w-3 h-3 text-violet-200/50 absolute bottom-3 left-1/2 -translate-x-1/2" />
            <Sparkles className="w-3 h-3 text-indigo-200/45 absolute left-3 top-1/2 -translate-y-1/2" />
            <Sparkles className="w-3.5 h-3.5 text-violet-200/55 absolute right-3 top-1/2 -translate-y-1/2" />

            {/* 6 Floating 3D Lavender Icon Tiles */}
            {/* Top-left: Leads */}
            <div
              title="Leads & Inquiries"
              className="absolute top-[6%] left-[15%] w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#f3efff] border border-white/80 flex items-center justify-center -rotate-6 shadow-[0_7px_0_0_#c4b5fd,0_18px_30px_-6px_rgba(12,8,40,0.65)] transition-transform duration-300 hover:-translate-y-1"
            >
              <Users className="w-6 h-6 sm:w-7 sm:h-7 text-[#6344e6]" strokeWidth={1.8} />
            </div>

            {/* Top-right: Analytics */}
            <div
              title="Conversion Analytics"
              className="absolute top-[6%] right-[15%] w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#f3efff] border border-white/80 flex items-center justify-center rotate-6 shadow-[0_7px_0_0_#c4b5fd,0_18px_30px_-6px_rgba(12,8,40,0.65)] transition-transform duration-300 hover:-translate-y-1"
            >
              <TrendingUp className="w-6 h-6 sm:w-7 sm:h-7 text-[#6344e6]" strokeWidth={1.8} />
            </div>

            {/* Mid-left: Students */}
            <div
              title="Students & Batches"
              className="absolute top-[41%] left-[1%] w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#f3efff] border border-white/80 flex items-center justify-center -rotate-6 shadow-[0_7px_0_0_#c4b5fd,0_18px_30px_-6px_rgba(12,8,40,0.65)] transition-transform duration-300 hover:-translate-y-1"
            >
              <GraduationCap className="w-6 h-6 sm:w-7 sm:h-7 text-[#6344e6]" strokeWidth={1.8} />
            </div>

            {/* Mid-right: Schedule / Follow-ups */}
            <div
              title="Follow-ups & Schedules"
              className="absolute top-[41%] right-[1%] w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#f3efff] border border-white/80 flex items-center justify-center rotate-6 shadow-[0_7px_0_0_#c4b5fd,0_18px_30px_-6px_rgba(12,8,40,0.65)] transition-transform duration-300 hover:-translate-y-1"
            >
              <CalendarCheck className="w-6 h-6 sm:w-7 sm:h-7 text-[#6344e6]" strokeWidth={1.8} />
            </div>

            {/* Bottom-left: Fee Receipts */}
            <div
              title="Fees & Receipts"
              className="absolute bottom-[6%] left-[17%] w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#f3efff] border border-white/80 flex items-center justify-center rotate-6 shadow-[0_7px_0_0_#c4b5fd,0_18px_30px_-6px_rgba(12,8,40,0.65)] transition-transform duration-300 hover:-translate-y-1"
            >
              <Receipt className="w-6 h-6 sm:w-7 sm:h-7 text-[#6344e6]" strokeWidth={1.8} />
            </div>

            {/* Bottom-right: Communications */}
            <div
              title="Lead Timeline & Messaging"
              className="absolute bottom-[6%] right-[17%] w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#f3efff] border border-white/80 flex items-center justify-center -rotate-6 shadow-[0_7px_0_0_#c4b5fd,0_18px_30px_-6px_rgba(12,8,40,0.65)] transition-transform duration-300 hover:-translate-y-1"
            >
              <MessagesSquare className="w-6 h-6 sm:w-7 sm:h-7 text-[#6344e6]" strokeWidth={1.8} />
            </div>

            {/* Center Brand Hub */}
            <div className="relative z-10 flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#7c5cff] to-[#5a3de0] border border-white/25 flex items-center justify-center shadow-[0_14px_35px_-5px_rgba(99,68,230,0.75)]">
                <School className="w-7 h-7 text-white" strokeWidth={1.9} />
              </div>
              <h1 className="mt-3 text-xl font-bold tracking-tight text-white">EduPulse CRM</h1>
              <p className="text-[11px] font-medium text-indigo-200/80">Institute Management Platform</p>
            </div>
          </div>

          {/* Centered Hero Copy */}
          <div className="mt-6 text-center max-w-md px-4">
            <h2 className="text-2xl sm:text-3xl xl:text-[34px] font-bold leading-[1.18] tracking-tight text-white">
              Good relationships. Great outcomes.
            </h2>
            <p className="mt-2.5 text-sm text-indigo-200/75">
              Your people, pipeline, and progress — connected.
            </p>
          </div>
        </div>

        {/* Bottom-left footer */}
        <div className="relative z-10 flex items-center justify-between text-xs text-indigo-200/65">
          <span>EduPulse Academy</span>
          <span className="hidden sm:inline text-[11px] text-indigo-200/50">Argon2id &bull; RLS Protected</span>
        </div>
      </div>
      )}

      {/* Right 50% — Crisp Minimalist Sign-In Canvas */}
      <div
        className={
          isPasswordRecoveryView
            ? 'w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 flex flex-col justify-between'
            : 'bg-white p-6 sm:p-10 xl:p-12 flex flex-col justify-between min-h-screen'
        }
      >
        {/* Top bar: Mobile CRM Logo & Org Name + Helper link */}
        <div className="flex items-center justify-between gap-3">
          <div className={`${isPasswordRecoveryView ? 'flex' : 'flex lg:hidden'} items-center gap-2.5`}>
            <div className="w-8 h-8 rounded-lg bg-[#6344e6] flex items-center justify-center text-white shadow-sm shrink-0">
              <School className="w-4 h-4" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold text-slate-900">EduPulse CRM</div>
              <div className="text-[11px] text-slate-500">EduPulse Academy</div>
            </div>
          </div>
          <div className="text-xs text-slate-400 flex items-center gap-1.5 ml-auto">
            <span>Need a hand?</span>
            <a
              href="#inquire"
              className="inline-flex items-center gap-0.5 font-semibold text-slate-700 hover:text-[#6344e6] transition-colors"
            >
              Get help <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Centered Form */}
        <div className={isPasswordRecoveryView ? 'w-full mx-auto my-2' : 'w-full max-w-[380px] mx-auto my-8'}>
          {step === 'credentials' && (
            <>
              <div className="mb-7">
                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#f4f1fe] text-[#6344e6] text-[11px] font-semibold">
                  Staff Portal
                </span>
                <h2 className="mt-3.5 text-[26px] sm:text-[28px] font-bold text-slate-900 tracking-tight leading-tight">
                  Sign in to your workspace
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                  Welcome back. Let&apos;s pick where you left off.
                </p>
              </div>

              {error && (
                <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Staff email
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@edupulse.org"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6344e6]/20 focus:border-[#6344e6] transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6344e6]/20 focus:border-[#6344e6] transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-md"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-500 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-[#6344e6] focus:ring-[#6344e6]"
                    />
                    Keep me signed in
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotNote((prev) => !prev);
                      setForgotEmail((prev) => prev || email);
                      setForgotStatus({ type: '', text: '' });
                    }}
                    className="text-xs font-medium text-[#6344e6] hover:text-[#5235cc] transition-colors"
                  >
                    Forgot password?
                  </button>
                </div>

                {showForgotNote && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5 text-xs">
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      We&apos;ll send a verification link via Brevo to your staff email above.
                    </p>
                    <button
                      type="button"
                      disabled={forgotSending || !(email.trim() || forgotEmail.trim())}
                      onClick={async () => {
                        const targetEmail = (email.trim() || forgotEmail.trim());
                        setForgotSending(true);
                        setForgotStatus({ type: '', text: '' });
                        try {
                          const res = await fetch('/api/auth/forgot-password', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email: targetEmail }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            setForgotStatus({ type: 'error', text: data.error || 'Could not send reset email.' });
                          } else {
                            setForgotStatus({
                              type: 'success',
                              text: data.message || 'If an active account matches that email, a reset link has been sent.',
                            });
                          }
                        } catch {
                          setForgotStatus({ type: 'error', text: 'Network error sending reset email.' });
                        } finally {
                          setForgotSending(false);
                        }
                      }}
                      className="w-full py-2 rounded-lg bg-[#6344e6] hover:bg-[#5335d4] disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      {forgotSending ? 'Sending...' : 'Send Email Verification'}
                    </button>
                    {forgotStatus.text && (
                      <p className={`text-[11px] font-medium ${forgotStatus.type === 'error' ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {forgotStatus.text}
                      </p>
                    )}
                  </div>
                )}

                {resetSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                    {resetSuccessMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-1 py-2.5 px-4 bg-[#6344e6] hover:bg-[#5335d4] disabled:opacity-60 text-white font-semibold text-sm rounded-xl shadow-md shadow-[#6344e6]/20 transition-all flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Signing in...
                    </>
                  ) : (
                    <>
                      Sign in
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <p className="mt-4 text-center text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
                <Lock className="w-3 h-3" />
                Secure access for institute staff
              </p>

              <div className="mt-6 px-4 py-3.5 rounded-xl bg-[#faf9fe] border border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">Prospective student?</span>
                <a
                  href="#inquire"
                  className="inline-flex items-center gap-1 font-semibold text-[#6344e6] hover:text-[#5335d4] transition-colors"
                >
                  Open Inquiry Form <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </>
          )}

            {step === 'mfa_verify' && (
              <form onSubmit={handleMfaVerify} className="space-y-4">
                <div className="flex items-center gap-2 text-indigo-700 font-bold text-base">
                  <ShieldCheck className="w-5 h-5" />
                  <span>Two-Factor Authentication</span>
                </div>
                <p className="text-xs text-slate-500">
                  Enter the 6-digit code from your authenticator app or a recovery code.
                </p>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <input
                  type="text"
                  required
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456 or XXXX-XXXX-XXXX"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-center font-mono text-base tracking-widest text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                />

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl shadow-lg shadow-indigo-600/25 transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Verify & Continue
                </button>

                <button
                  type="button"
                  onClick={() => { setStep('credentials'); setError(''); setCode(''); }}
                  className="w-full py-2 text-xs text-slate-500 hover:text-slate-700 flex items-center justify-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to login
                </button>
              </form>
            )}

            {step === 'mfa_enroll' && enrollData && (
              <form onSubmit={handleMfaEnroll} className="space-y-4">
                <div className="flex items-center gap-2 text-indigo-700 font-bold text-base">
                  <KeyRound className="w-5 h-5" />
                  <span>Two-Factor Setup</span>
                </div>
                <p className="text-xs text-slate-500">
                  Scan this QR code with Google Authenticator or Authy, then enter the 6-digit code.
                </p>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="flex flex-col items-center p-4 bg-slate-50 rounded-2xl border border-slate-200">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(enrollData.otpauthUrl)}`}
                    alt="MFA QR Code"
                    className="w-40 h-40 rounded-xl border border-slate-200 bg-white"
                  />
                  <div className="mt-2.5 flex items-center gap-2 text-[11px] font-mono text-slate-600">
                    <span className="truncate max-w-[180px]">{enrollData.manualSecret}</span>
                    <button
                      type="button"
                      onClick={() => copyText(enrollData.manualSecret, setCopiedSecret)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 flex items-center gap-1"
                    >
                      {copiedSecret ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-center font-mono text-base tracking-widest text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                />

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl shadow-lg shadow-indigo-600/25 transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Activate MFA & Sign In
                </button>
              </form>
            )}

            {step === 'recovery_codes' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-emerald-700 font-bold text-base">
                  <ShieldCheck className="w-5 h-5" />
                  <span>Save Your Recovery Codes</span>
                </div>
                <p className="text-xs text-slate-500">
                  Store these one-time recovery codes safely in case you lose access to your authenticator.
                </p>

                <div className="grid grid-cols-2 gap-2 p-3 bg-slate-900 text-emerald-300 rounded-xl font-mono text-xs">
                  {recoveryCodes.map((rc) => (
                    <div key={rc} className="px-2 py-1 bg-slate-800 rounded text-center">{rc}</div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => copyText(recoveryCodes.join('\n'), setCopiedCodes)}
                  className="w-full py-2 px-3 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5"
                >
                  {copiedCodes ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  {copiedCodes ? 'Recovery Codes Copied' : 'Copy All Recovery Codes'}
                </button>

                <button
                  type="button"
                  onClick={() => onLoginSuccess(pendingSessionData)}
                  className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl shadow-lg shadow-indigo-600/25 transition-all"
                >
                  I have saved these codes — Enter CRM
                </button>
              </div>
            )}

            {step === 'reset_password' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setError('');
                  if (newPassword.length < 10) {
                    setError('Password must be at least 10 characters.');
                    return;
                  }
                  if (newPassword !== confirmNewPassword) {
                    setError('Passwords do not match.');
                    return;
                  }
                  setLoading(true);
                  try {
                    const res = await fetch('/api/auth/reset-password', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ token: resetToken, newPassword }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      setError(data.error || 'Could not reset password.');
                      return;
                    }
                    if (typeof window !== 'undefined') {
                      const url = new URL(window.location.href);
                      url.searchParams.delete('resetToken');
                      window.history.replaceState({}, '', url);
                    }
                    setResetToken('');
                    setNewPassword('');
                    setConfirmNewPassword('');
                    setResetSuccessMsg(data.message || 'Password updated. Please sign in.');
                    setStep('credentials');
                  } catch {
                    setError('Unable to reach server.');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="space-y-4"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      const url = new URL(window.location.href);
                      url.searchParams.delete('resetToken');
                      window.history.replaceState({}, '', url);
                    }
                    setError('');
                    setStep('credentials');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Sign In
                </button>

                <div>
                  <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#f4f1fe] text-[#6344e6] text-[11px] font-semibold">
                    Password Reset
                  </span>
                  <h2 className="mt-3 text-2xl font-bold text-slate-900">Set a new password</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Choose a strong password (minimum 10 characters) for your EduPulse CRM account.
                  </p>
                </div>

                {error && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 10 characters"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#6344e6]/20 focus:border-[#6344e6]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#6344e6]/20 focus:border-[#6344e6]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#6344e6] hover:bg-[#5335d4] disabled:opacity-60 text-white font-semibold text-sm rounded-xl shadow-md shadow-[#6344e6]/20 transition-all flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Updating Password...
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      Update Password
                    </>
                  )}
                </button>
              </form>
            )}
        </div>

        {/* Bottom centered production indicator */}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>Production Secure</span>
        </div>
      </div>
    </div>
  );
}
