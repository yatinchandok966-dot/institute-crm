import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  User,
  Mail,
  Phone,
  MapPin,
  Calendar,
  GraduationCap,
  Building2,
  BookOpen,
  Layers,
  Wallet,
  CreditCard,
  Clock,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Loader2,
  Pencil,
  Save,
  X,
  Send,
  ArrowLeft,
  Info,
  ClipboardList,
  ShieldCheck,
  Award,
Download,
Share2,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import { downloadCertificatePdf } from './StudentCertificationsModule';

function formatDisplayDate(val) {
  if (!val) return 'Not available';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).split('T')[0] || 'Not available';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

function showVal(val) {
  return val !== undefined && val !== null && String(val).trim() !== '' ? val : 'Not added';
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function openOngoingLetter(course, student) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    alert('Please allow pop-ups to open the ongoing letter.');
    return;
  }
  const name = escapeHtml(student?.name || 'Student');
  const code = escapeHtml(student?.studentCode || '');
  const courseName = escapeHtml(course?.courseName || 'Course');
  const batchName = escapeHtml(course?.batchName || '—');
  const today = escapeHtml(
    new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  );
  win.document.write(`
    <!doctype html><html><head><meta charset="utf-8" />
    <title>Ongoing Course Letter</title>
    <style>
      @page { size: A4; margin: 18mm; }
      body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; padding: 24px; }
      .head { text-align: center; border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 24px; }
      .brand { font-size: 12px; font-weight: 800; letter-spacing: 3px; text-transform: uppercase; color: #4f46e5; }
      .title { font-size: 22px; font-weight: 800; margin-top: 6px; }
      .meta { font-size: 12px; color: #64748b; margin-top: 4px; }
      .body { font-size: 14px; line-height: 1.8; }
      .sig { margin-top: 60px; text-align: right; }
      .sig-line { width: 200px; border-top: 1.5px solid #334155; margin-left: auto; margin-bottom: 6px; }
      @media print { body { padding: 0; } }
    </style></head><body>
      <div class="head">
        <div class="brand">EduPulse Academy</div>
        <div class="title">Course Ongoing / Bonafide Certificate</div>
        <div class="meta">Date: ${today}</div>
      </div>
      <div class="body">
        <p>This is to certify that <strong>${name}</strong>${code ? ` (Student ID: ${code})` : ''} is currently enrolled and actively pursuing the course <strong>${courseName}</strong>${batchName !== '—' ? ` in batch <strong>${batchName}</strong>` : ''} at EduPulse Academy.</p>
        <p>The course is currently ongoing as on ${today}. This letter is issued upon request for bonafide / ongoing-course purposes.</p>
      </div>
      <div class="sig">
        <div class="sig-line"></div>
        <div style="font-weight:700;font-size:13px;">Authorized Signatory</div>
        <div style="font-size:11px;color:#64748b;">EduPulse Administration</div>
      </div>
      <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
    </body></html>
  `);
  win.document.close();
}

function shareCertificateDetails(cert, student) {
  const text =
    `Certificate: ${cert.certificateType || 'Course Completion'}\n` +
    `Course: ${cert.courseName || ''}\n` +
    `Student: ${student?.name || ''}\n` +
    `Certificate ID: ${cert.certificateCode || ''}\n` +
    `Issued: ${cert.issueDate || ''}`;
  if (typeof navigator !== 'undefined' && navigator.share) {
    navigator.share({ title: 'EduPulse Certificate', text }).catch(() => {});
  } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
    navigator.clipboard.writeText(text).then(
      () => alert('Certificate details copied to clipboard.'),
      () => alert(text)
    );
  } else {
    alert(text);
  }
}

export default function StudentProfileModule({ currentUser, onLogout }) {
  const [profile, setProfile] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState('');

  // Edit Personal / Educational state
  const [isEditingPersonal, setIsEditingPersonal] = useState(false);
  const [isEditingEducation, setIsEditingEducation] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [editSuccess, setEditSuccess] = useState('');
  const [formData, setFormData] = useState({
    phone: '',
    dob: '',
    gender: '',
    address: '',
    guardian: '',
    guardianPhone: '',
    qualification: '',
    college: '',
    passingYear: '',
  });

  // Change password state (matches AccountSettingsModule)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  // Forgot / Reset password state (matches AccountSettingsModule)
  const urlResetToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('resetToken') ||
        new URLSearchParams(window.location.search).get('token') ||
        ''
      : '';
  const [isForgotMode, setIsForgotMode] = useState(Boolean(urlResetToken));
  const [resetEmail, setResetEmail] = useState(currentUser?.email || '');
  const [resetTokenSent, setResetTokenSent] = useState(false);
  const [resetToken, setResetToken] = useState(urlResetToken);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [activeTab, setActiveTab] = useState(urlResetToken ? 'security' : 'personal');
  const [showResetNew, setShowResetNew] = useState(false);
  const [sendingToken, setSendingToken] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);

  const [certData, setCertData] = useState({
  student: null,
  certificates: [],
  requests: [],
  enrolledCourses: [],
  eligibleCourses: [],
});
const [certLoading, setCertLoading] = useState(false);
const [certError, setCertError] = useState('');
const [certFeedback, setCertFeedback] = useState(null);
const [generatingCertFor, setGeneratingCertFor] = useState(null);

  const syncFormFromProfile = (data) => {
    setFormData({
      phone: data?.phone || '',
      dob: data?.dob ? String(data.dob).split('T')[0] : '',
      gender: data?.gender || '',
      address: data?.address || '',
      guardian: data?.guardian || '',
      guardianPhone: data?.guardianPhone || '',
      qualification: data?.qualification || '',
      college: data?.college || '',
      passingYear: data?.passingYear || '',
    });
  };

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      try {
        setLoadingProfile(true);
        setProfileError('');
        const res = await apiFetch('/api/student/profile');
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success || !json?.data) {
          throw new Error(json?.error || 'Failed to load student profile');
        }
        if (active) {
          setProfile(json.data);
          syncFormFromProfile(json.data);
          if (json.data.email) setResetEmail(json.data.email);
        }
      } catch (err) {
        if (active) setProfileError(err.message || 'Unable to load student profile');
      } finally {
        if (active) setLoadingProfile(false);
      }
    };
    loadProfile();
    return () => {
      active = false;
    };
  }, []);

  const fetchCertData = async () => {
  try {
    setCertLoading(true);
    setCertError('');
    const res = await apiFetch('/api/student/certifications');
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.error || 'Failed to load certificates');
    }
    setCertData({
      student: json.data?.student || null,
      certificates: json.data?.certificates || [],
      requests: json.data?.requests || [],
      enrolledCourses: json.data?.enrolledCourses || [],
      eligibleCourses: json.data?.eligibleCourses || [],
    });
  } catch (err) {
    setCertError(err.message || 'Unable to load certificates');
  } finally {
    setCertLoading(false);
  }
};

useEffect(() => {
  if (activeTab === 'certificates') {
    fetchCertData();
  }
}, [activeTab]);


  const handleSaveProfileSection = async (e) => {
    e.preventDefault();
    setEditError('');
    setEditSuccess('');
    try {
      setSavingEdit(true);
      const res = await apiFetch('/api/student/profile', {
        method: 'PUT',
        body: JSON.stringify(formData),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setEditError(json?.error || 'Could not update profile.');
        return;
      }
      setProfile(json.data);
      syncFormFromProfile(json.data);
      setIsEditingPersonal(false);
      setIsEditingEducation(false);
      setEditSuccess('Your profile details have been updated.');
    } catch {
      setEditError('Network error while saving profile.');
    } finally {
      setSavingEdit(false);
    }
  };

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

    const targetEmail = String(resetEmail || profile?.email || currentUser?.email || '').trim();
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
      setForgotSuccess(`Reset link sent to ${targetEmail} via Brevo email. Check your inbox.`);
    } catch {
      setForgotError('Network error while sending reset link.');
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
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('resetToken');
        window.history.replaceState({}, '', url);
      }
    } catch {
      setForgotError('Network error while resetting password.');
    } finally {
      setResettingPassword(false);
    }
  };

  const handleGenerateCertificate = async (course) => {
  setCertFeedback(null);
  if (!course?.enrollmentId) {
    setCertFeedback({ type: 'error', message: 'Enrollment record not found for this course.' });
    return;
  }
  try {
    setGeneratingCertFor(course.enrollmentId);
    const res = await apiFetch('/api/student/certifications/requests', {
      method: 'POST',
      body: JSON.stringify({
        enrollmentId: course.enrollmentId,
        courseId: course.courseId,
        courseName: course.courseName,
        certificateType: 'Course Completion',
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      throw new Error(json?.error || 'Failed to submit certificate request');
    }
    setCertFeedback({
      type: 'success',
      message: 'Certificate request submitted. Administration will review it.',
    });
    await fetchCertData();
  } catch (err) {
    setCertFeedback({ type: 'error', message: err.message || 'Request failed' });
  } finally {
    setGeneratingCertFor(null);
  }
};

  const displayName = profile?.name || currentUser?.name || 'Student';
  const displayEmail = profile?.email || currentUser?.email || '';
  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('') || 'S';

  const totalFee = Number(profile?.feeTotal || 0);
  const paidFee = Number(profile?.feePaid || 0);
  const pendingFee = Number(profile?.feeDue ?? Math.max(0, totalFee - paidFee));
  const paymentPct = totalFee > 0 ? Math.min(100, Math.round((paidFee / totalFee) * 100)) : 0;

  const enrolments = Array.isArray(profile?.enrollments) && profile.enrollments.length > 0
    ? profile.enrollments
    : profile?.course
      ? [
          {
            id: 'primary',
            course_name: profile.course,
            batch_name: profile.batch,
            enrollment_date: profile.date,
            lifecycle_status: profile.status || 'Active',
          },
        ]
      : [];

  const payments = Array.isArray(profile?.payments) ? profile.payments : [];
  const timeline = Array.isArray(profile?.timeline) ? profile.timeline : [];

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
            Are you sure you want to sign out of your EduPulse CRM session? You will need to sign in again to access your student portal.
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
      {/* Breadcrumb + Top Title & Sign Out */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium text-slate-400">
            Student Portal <span className="mx-1">&rsaquo;</span>{' '}
            <span className="text-indigo-600 font-semibold">Privacy &amp; Account</span>
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
            Student profile
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            View your personal, educational, financial, and activity details and manage your account security.
          </p>
        </div>

        {onLogout && (
          <button
            type="button"
            onClick={() => setIsSignOutConfirmOpen(true)}
            className="px-4 py-2 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-semibold flex items-center gap-2 transition-colors self-start sm:self-auto"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      {/* 1. Dark Navy Profile Banner */}
      <section className="relative rounded-2xl bg-gradient-to-r from-[#19235c] via-[#1c2d78] to-[#1d3994] text-white p-6 shadow-sm overflow-hidden">
        <div className="pointer-events-none absolute -right-12 -top-12 w-56 h-56 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-4 -top-4 w-40 h-40 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute right-6 top-6 w-20 h-20 rounded-full border border-white/10" />

        <div className="relative flex items-center gap-4">
          <div className="w-14 h-14 rounded-xl bg-white/15 border border-white/25 text-white font-bold text-xl flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-bold tracking-tight truncate">{displayName}</h2>
              <span className="px-2.5 py-0.5 text-[10px] font-semibold rounded-md bg-white/15 text-white border border-white/20">
                Student
              </span>
              {profile?.studentId && (
                <span className="px-2.5 py-0.5 text-[10px] font-mono font-semibold rounded-md bg-indigo-500/30 text-indigo-100 border border-white/20">
                  {profile.studentId}
                </span>
              )}
            </div>
            <p className="text-xs text-indigo-100 mt-0.5 truncate">{displayEmail || 'Loading email...'}</p>
            <p className="text-[11px] text-indigo-200/90 mt-1 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              <span>EduPulse Academy &bull; {profile?.admissionNo ? `Admission ${profile.admissionNo}` : 'Student Portal'}</span>
            </p>
          </div>
        </div>
      </section>

      {editError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2 font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{editError}</span>
        </div>
      )}
      {editSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{editSuccess}</span>
        </div>
      )}

      {loadingProfile ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <p className="text-xs mt-2">Loading student profile...</p>
        </div>
      ) : profileError ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-6 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{profileError}</span>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Section Tabs (matching Trainer Profile) */}
          <div className="bg-white rounded-xl border border-slate-200 p-1.5 shadow-2xs flex flex-wrap items-center gap-1">
            {[
              { id: 'personal', label: 'Personal Information', icon: User },
              { id: 'education', label: 'Educational & Academic', icon: GraduationCap },
              { id: 'financial', label: 'Financial', icon: Wallet },
              { id: 'activity', label: 'Activity', icon: Clock },
              { id: 'security', label: 'Security', icon: ShieldCheck },
              { id: 'certificates', label: 'Certificates', icon: Award },
            ].map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#4F46E5] text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* 2. Personal Information */}
          {activeTab === 'personal' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <User className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Personal Information</h3>
                  <p className="text-[11px] text-slate-500">
                    Identity fields are read-only; contact &amp; guardian details can be updated
                  </p>
                </div>
              </div>

              {!isEditingPersonal ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditError('');
                    setEditSuccess('');
                    syncFormFromProfile(profile);
                    setIsEditingPersonal(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingPersonal(false);
                    syncFormFromProfile(profile);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            {isEditingPersonal ? (
              <form onSubmit={handleSaveProfileSection} className="p-6 space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Phone Number</label>
                    <input
                      type="text"
                      value={formData.phone}
                      onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="10-digit mobile number"
                      className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Date of Birth</label>
                    <input
                      type="date"
                      value={formData.dob}
                      onChange={(e) => setFormData((p) => ({ ...p, dob: e.target.value }))}
                      className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Gender</label>
                    <select
                      value={formData.gender}
                      onChange={(e) => setFormData((p) => ({ ...p, gender: e.target.value }))}
                      className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">Select gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Guardian Name</label>
                    <input
                      type="text"
                      value={formData.guardian}
                      onChange={(e) => setFormData((p) => ({ ...p, guardian: e.target.value }))}
                      placeholder="Parent / guardian name"
                      className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Guardian Phone</label>
                    <input
                      type="text"
                      value={formData.guardianPhone}
                      onChange={(e) => setFormData((p) => ({ ...p, guardianPhone: e.target.value }))}
                      placeholder="10-digit guardian phone"
                      className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Address</label>
                    <input
                      type="text"
                      value={formData.address}
                      onChange={(e) => setFormData((p) => ({ ...p, address: e.target.value }))}
                      placeholder="Residential address"
                      className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{savingEdit ? 'Saving...' : 'Save Personal Details'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5">
                  {[
                    { label: 'Full Name', value: showVal(profile?.name), icon: User },
                    { label: 'Student ID', value: showVal(profile?.studentId), icon: ShieldCheck },
                    { label: 'Admission #', value: showVal(profile?.admissionNo), icon: ClipboardList },
                    { label: 'Email Address', value: showVal(profile?.email), icon: Mail },
                    { label: 'Phone Number', value: showVal(profile?.phone), icon: Phone },
                    { label: 'Date of Birth', value: profile?.dob ? formatDisplayDate(profile.dob) : 'Not added', icon: Calendar },
                    { label: 'Gender', value: showVal(profile?.gender), icon: User },
                    { label: 'Guardian Name', value: showVal(profile?.guardian), icon: User },
                    { label: 'Guardian Phone', value: showVal(profile?.guardianPhone), icon: Phone },
                    { label: 'Address', value: showVal(profile?.address), icon: MapPin },
                  ].map(({ label, value, icon: Icon }) => (
                    <div key={label} className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center text-indigo-600 shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500">{label}</p>
                        <p className="text-xs font-bold text-slate-900 mt-0.5 break-words">{value}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
          )}

          {/* 3. Educational & Academic Information */}
          {activeTab === 'education' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Educational &amp; Academic Information</h3>
                  <p className="text-[11px] text-slate-500">
                    Qualification details and read-only course &amp; batch enrolments
                  </p>
                </div>
              </div>

              {!isEditingEducation ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditError('');
                    setEditSuccess('');
                    syncFormFromProfile(profile);
                    setIsEditingEducation(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingEducation(false);
                    syncFormFromProfile(profile);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            <div className="p-6 space-y-5">
              {isEditingEducation ? (
                <form onSubmit={handleSaveProfileSection} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">Qualification</label>
                      <input
                        type="text"
                        value={formData.qualification}
                        onChange={(e) => setFormData((p) => ({ ...p, qualification: e.target.value }))}
                        placeholder="e.g. B.Tech / BCA"
                        className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">College / Institution</label>
                      <input
                        type="text"
                        value={formData.college}
                        onChange={(e) => setFormData((p) => ({ ...p, college: e.target.value }))}
                        placeholder="College or university name"
                        className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1.5">Passing Year</label>
                      <input
                        type="text"
                        value={formData.passingYear}
                        onChange={(e) => setFormData((p) => ({ ...p, passingYear: e.target.value }))}
                        placeholder="e.g. 2026"
                        className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{savingEdit ? 'Saving...' : 'Save Education Details'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5">
                  {[
                    { label: 'Qualification', value: showVal(profile?.qualification), icon: GraduationCap },
                    { label: 'College / Institution', value: showVal(profile?.college), icon: Building2 },
                    { label: 'Passing Year', value: showVal(profile?.passingYear), icon: Calendar },
                    { label: 'Enrolled Course', value: showVal(profile?.course), icon: BookOpen },
                    { label: 'Allotted Batch', value: showVal(profile?.batch), icon: Layers },
                    { label: 'Admission Date', value: profile?.date ? formatDisplayDate(profile.date) : 'Not added', icon: Clock },
                  ].map(({ label, value, icon: Icon }) => (
                    <div key={label} className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center text-indigo-600 shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-slate-500">{label}</p>
                        <p className="text-xs font-bold text-slate-900 mt-0.5 break-words">{value}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {enrolments.length > 0 && (
                <div className="pt-4 border-t border-slate-100 space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Active &amp; Past Enrolments (Read-Only)
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {enrolments.map((enr, idx) => (
                      <div
                        key={enr.id || idx}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {showVal(enr.course_name || enr.course)}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            Batch: {showVal(enr.batch_name || enr.batch)}
                          </p>
                        </div>
                        <span className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                          {showVal(enr.lifecycle_status || enr.status || 'Active')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
          )}

          {/* 4. Financial Information (Read-Only) */}
          {activeTab === 'financial' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Financial Information</h3>
                  <p className="text-[11px] text-slate-500">
                    Read-only tuition fee summary and payment receipts
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                {profile?.feeStatus || 'Active'}
              </span>
            </div>

            <div className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                  <p className="text-[11px] font-semibold text-slate-500">Total Fees</p>
                  <p className="text-lg font-bold text-slate-900 mt-1">{formatCurrency(totalFee)}</p>
                </div>
                <div className="p-4 rounded-xl border border-emerald-200/70 bg-emerald-50/40">
                  <p className="text-[11px] font-semibold text-emerald-700">Paid Amount</p>
                  <p className="text-lg font-bold text-emerald-700 mt-1">{formatCurrency(paidFee)}</p>
                </div>
                <div className="p-4 rounded-xl border border-amber-200/70 bg-amber-50/40">
                  <p className="text-[11px] font-semibold text-amber-700">Pending Due</p>
                  <p className="text-lg font-bold text-amber-700 mt-1">{formatCurrency(pendingFee)}</p>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold mb-1.5">
                  <span className="text-slate-600">Fee Payment Progress</span>
                  <span className="text-indigo-700">{paymentPct}%</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${paymentPct}%` }} />
                </div>
              </div>

              {payments.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Recent Payment Receipts
                  </p>
                  {payments.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CreditCard className="w-4 h-4 text-indigo-500 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 font-mono truncate">{tx.receipt_no}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {tx.payment_mode || 'UPI / Bank'} &bull; {tx.course_snapshot || profile?.course || 'Course Fee'}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-bold text-emerald-700">{formatCurrency(tx.fees_paid)}</p>
                        <p className="text-[10px] text-slate-400">{formatDisplayDate(tx.payment_date)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
          )}

          {/* 5. Activity Information (Read-Only) */}
          {activeTab === 'activity' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Activity &amp; Account History</h3>
                  <p className="text-[11px] text-slate-500">
                    Read-only admission, enrollment, payment, and account activation timeline
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                {profile?.accountStatus || 'Active'}
              </span>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-[11px] text-slate-500 font-medium">Account Status</p>
                  <p className="font-bold text-slate-900 mt-0.5">{profile?.accountStatus || 'Active'}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-[11px] text-slate-500 font-medium">Account Activated</p>
                  <p className="font-bold text-slate-900 mt-0.5">{formatDisplayDate(profile?.activationDate)}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-[11px] text-slate-500 font-medium">Account Created</p>
                  <p className="font-bold text-slate-900 mt-0.5">{formatDisplayDate(profile?.createdAt)}</p>
                </div>
              </div>

              {timeline.length === 0 ? (
                <div className="px-4 py-3 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] text-slate-500 flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>No additional enrollment activity events recorded yet.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {timeline.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">{ev.title}</p>
                        {ev.description && (
                          <p className="text-[11px] text-slate-600 mt-0.5 break-words">{ev.description}</p>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {ev.timestamp
                          ? new Date(ev.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
                          : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
          )}

          {/* 6. Security Section (Change / Reset / Forgot Password + Sign Out) */}
          {activeTab === 'security' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {isForgotMode ? 'Security • Reset Password via Email' : 'Security • Change Password'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isForgotMode
                      ? 'Verify your email via Brevo to receive a password reset link'
                      : 'Update your password regularly or sign out of your student session'}
                  </p>
                </div>
              </div>

              {onLogout && (
                <button
                  type="button"
                  onClick={() => setIsSignOutConfirmOpen(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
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
                      setResetEmail(displayEmail);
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
                    <input
                      type="email"
                      required
                      readOnly
                      value={resetEmail}
                      placeholder="your.email@domain.com"
                      className="w-full h-10 px-3 bg-slate-100 border border-slate-300 rounded-lg text-slate-600 cursor-not-allowed focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sendingToken}
                    className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {sendingToken ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>{resetTokenSent ? 'Resend Verification Email' : 'Send Verification Email'}</span>
                  </button>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    We&apos;ll send an email via Brevo. Click the reset link in your inbox to set a new password.
                  </p>
                </form>

                {resetToken && (
                  <form onSubmit={handleResetPasswordWithToken} className="space-y-3 pt-3 border-t border-slate-100">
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
                      <span>{resettingPassword ? 'Resetting Password...' : 'Set New Password'}</span>
                    </button>
                  </form>
                )}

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
          )}
          
              {activeTab === 'certificates' && (
  <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
    <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
          <Award className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-slate-900">Certificates</h3>
          <p className="text-[11px] text-slate-500">
            Generate completion certificates, open/share issued certificates, and download ongoing letters.
          </p>
        </div>
      </div>
    </div>

    <div className="p-6 space-y-4">
      {certError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {certError}
        </div>
      )}
      {certFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            certFeedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          {certFeedback.message}
        </div>
      )}

      {certLoading ? (
        <div className="p-8 text-center text-xs text-slate-400">Loading certificates...</div>
      ) : certData.enrolledCourses.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          No enrolled courses found.
        </div>
      ) : (
        <div className="space-y-3">
          {certData.enrolledCourses.map((course) => {
            const cert =
              course.issuedCertificate ||
              certData.certificates.find(
                (c) =>
                  String(c.enrollmentId) === String(course.enrollmentId) &&
                  c.status === 'Issued'
              );

            const pending =
              course.hasPendingRequest ||
              certData.requests.some(
                (r) =>
                  String(r.enrollmentId) === String(course.enrollmentId) &&
                  r.status === 'Pending'
              );

            const canGenerate =
              course.canRequestCompletion && !cert && !pending;

            return (
              <div
                key={course.enrollmentId || course.courseId}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {course.courseName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    Batch: {course.batchName || 'Not assigned'} • Status: {course.enrollmentStatus}
                  </p>
                  {cert && (
                    <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                      Certificate: {cert.certificateCode} • Issued {formatDisplayDate(cert.issueDate)}
                    </p>
                  )}
                  {!cert && !pending && !canGenerate && course.requestOpensAt && (
                    <p className="text-[11px] text-amber-700 mt-1">
                      Completion certificate request opens on {course.requestOpensAt} (1 week before completion).
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {cert && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          downloadCertificatePdf(
                            cert,
                            certData.student || {
                              name: profile?.name,
                              studentCode: profile?.studentId,
                            }
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          shareCertificateDetails(
                            cert,
                            certData.student || { name: profile?.name }
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Share
                      </button>
                    </>
                  )}

                  {!cert && pending && (
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      Pending Approval
                    </span>
                  )}

                  {!cert && !pending && canGenerate && (
                    <button
                      type="button"
                      onClick={() => handleGenerateCertificate(course)}
                      disabled={generatingCertFor === course.enrollmentId}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
                    >
                      {generatingCertFor === course.enrollmentId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Award className="w-3.5 h-3.5" />
                      )}
                      Generate Certificate
                    </button>
                  )}

                  {!course.isCompleted && (
                    <button
                      type="button"
                      onClick={() =>
                        openOngoingLetter(
                          course,
                          certData.student || {
                            name: profile?.name,
                            studentCode: profile?.studentId,
                          }
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Ongoing Letter
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  </section>
)}

        </div>
      )}

      {signOutDialog}
    </div>
  );
}
