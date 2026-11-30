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
  CreditCard,
  ArrowRight,
} from 'lucide-react';
import { setCsrfToken } from '../utils/api';

export default function LoginPage({ onLoginSuccess }) {
  const [step, setStep] = useState('credentials'); // 'credentials' | 'mfa_verify' | 'mfa_enroll' | 'recovery_codes'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  return (
    <div className="min-h-screen w-full bg-white grid grid-cols-1 lg:grid-cols-12">
      {/* Left Full-Height Brand Hero Panel */}
      <div className="lg:col-span-7 bg-gradient-to-br from-indigo-600 via-indigo-800 to-slate-950 p-8 sm:p-12 xl:p-16 text-white flex flex-col justify-between relative overflow-hidden">
        {/* Subtle decorative grid & ambient glows */}
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.35) 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="pointer-events-none absolute -right-24 -top-24 w-96 h-96 rounded-full bg-indigo-400/25 blur-3xl" />
        <div className="pointer-events-none absolute -left-24 -bottom-24 w-96 h-96 rounded-full bg-violet-500/20 blur-3xl" />

        <div className="relative flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 flex items-center justify-center shadow-xl">
              <School className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">EduPulse CRM</h1>
              <p className="text-xs text-indigo-200 font-medium">Institute Management Platform</p>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-indigo-100 backdrop-blur-xs">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Production Secure
          </span>
        </div>

        <div className="relative my-10 lg:my-0 max-w-xl">
          <h2 className="text-3xl sm:text-4xl xl:text-[42px] font-extrabold leading-[1.15] tracking-tight">
            Manage admissions, batches, and fees{' '}
            <span className="text-indigo-200">in one unified workspace.</span>
          </h2>
          <p className="mt-4 text-sm sm:text-base text-indigo-100/80 leading-relaxed">
            Built for directors, counselors, and faculty to track every inquiry from first call to graduation.
          </p>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="bg-white/10 border border-white/15 rounded-2xl p-4 backdrop-blur-sm">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/40 flex items-center justify-center mb-3">
                <Users className="w-4 h-4 text-white" />
              </div>
              <p className="text-xs font-bold">Leads Pipeline</p>
              <p className="text-[11px] text-indigo-100/75 mt-1">QR capture & follow-up tracking</p>
            </div>

            <div className="bg-white/10 border border-white/15 rounded-2xl p-4 backdrop-blur-sm">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/40 flex items-center justify-center mb-3">
                <GraduationCap className="w-4 h-4 text-white" />
              </div>
              <p className="text-xs font-bold">Students & Batches</p>
              <p className="text-[11px] text-indigo-100/75 mt-1">Role-scoped academic records</p>
            </div>

            <div className="bg-white/10 border border-white/15 rounded-2xl p-4 backdrop-blur-sm">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/40 flex items-center justify-center mb-3">
                <CreditCard className="w-4 h-4 text-white" />
              </div>
              <p className="text-xs font-bold">Fee & Receipts</p>
              <p className="text-[11px] text-indigo-100/75 mt-1">Immutable ledger & audit trail</p>
            </div>
          </div>
        </div>

        <div className="relative pt-6 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-200/80">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>Protected by Argon2id Auth, CSRF & Row-Level Security</span>
          </div>
          <span className="text-[11px] text-indigo-200/60">EduPulse Academy</span>
        </div>
      </div>

      {/* Right Full-Height Sign-In Panel */}
      <div className="lg:col-span-5 p-8 sm:p-12 xl:p-16 flex flex-col justify-center bg-slate-50/40">
        <div className="max-w-md w-full mx-auto bg-white p-7 sm:p-9 rounded-3xl border border-slate-200/80 shadow-xl shadow-slate-200/50">
          {step === 'credentials' && (
            <>
              <div className="mb-7">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-semibold border border-indigo-100 mb-3">
                  <Lock className="w-3 h-3" /> Staff Portal
                </span>
                <h2 className="text-2xl sm:text-[28px] font-bold text-slate-900 tracking-tight">Welcome back</h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1.5">
                  Sign in with your staff email and password to continue.
                </p>
              </div>

              {error && (
                <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Staff Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@edupulse.org"
                      className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all"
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

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 disabled:opacity-60 text-white font-semibold text-sm rounded-xl shadow-lg shadow-indigo-600/25 transition-all flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Signing in...
                    </>
                  ) : (
                    <>
                      Sign In
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-7 pt-5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Prospective student?</span>
                <a
                  href="#inquire"
                  className="font-semibold text-indigo-600 hover:text-indigo-700 transition-colors"
                >
                  Open Inquiry Form →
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
          </div>
        </div>
      </div>
  );
}
