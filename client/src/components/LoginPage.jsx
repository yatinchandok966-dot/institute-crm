import React, { useState } from 'react';
import { School, Lock, Mail, ShieldCheck, KeyRound, Copy, Check, AlertCircle, Loader2, ArrowLeft } from 'lucide-react';
import { setCsrfToken } from '../utils/api';

export default function LoginPage({ onLoginSuccess }) {
  const [step, setStep] = useState('credentials'); // 'credentials' | 'mfa_verify' | 'mfa_enroll' | 'recovery_codes'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-indigo-600 to-indigo-800 px-6 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
              <School className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">EduPulse CRM</h1>
              <p className="text-xs text-indigo-100">Secure Institute Management Portal</p>
            </div>
          </div>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'credentials' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Staff Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="director@edupulse.org"
                    className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Sign In
              </button>
            </form>
          )}

          {step === 'mfa_verify' && (
            <form onSubmit={handleMfaVerify} className="space-y-4">
              <div className="flex items-center gap-2 text-indigo-700 font-semibold text-sm">
                <ShieldCheck className="w-5 h-5" />
                <span>Two-Factor Authentication</span>
              </div>
              <p className="text-xs text-slate-600">
                Enter the 6-digit code from your authenticator app or a one-time recovery code.
              </p>

              <input
                type="text"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456 or XXXX-XXXX-XXXX"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-center font-mono text-base tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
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
              <div className="flex items-center gap-2 text-indigo-700 font-semibold text-sm">
                <KeyRound className="w-5 h-5" />
                <span>Mandatory MFA Setup (Director)</span>
              </div>
              <p className="text-xs text-slate-600">
                Scan this QR code with Google Authenticator, Authy, or 1Password, then enter the 6-digit code below.
              </p>

              <div className="flex flex-col items-center p-3 bg-slate-50 rounded-xl border border-slate-200">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(enrollData.otpauthUrl)}`}
                  alt="MFA QR Code"
                  className="w-40 h-40 rounded-lg border border-slate-200 bg-white"
                />
                <div className="mt-2 flex items-center gap-2 text-[11px] font-mono text-slate-600">
                  <span className="truncate max-w-[200px]">{enrollData.manualSecret}</span>
                  <button
                    type="button"
                    onClick={() => copyText(enrollData.manualSecret, setCopiedSecret)}
                    className="px-2 py-1 rounded bg-white border border-slate-300 hover:bg-slate-100 flex items-center gap-1"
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
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-center font-mono text-base tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Activate MFA & Sign In
              </button>
            </form>
          )}

          {step === 'recovery_codes' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 font-semibold text-sm">
                <ShieldCheck className="w-5 h-5" />
                <span>Save Your Recovery Codes</span>
              </div>
              <p className="text-xs text-slate-600">
                Store these one-time recovery codes in a safe place. Each code can only be used once if you lose access to your authenticator app.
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
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl transition-colors"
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
