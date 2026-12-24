import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  User,
  Phone,
  Mail,
  MapPin,
  GraduationCap,
  Briefcase,
  BookOpen,
  Layers,
  CalendarDays,
  Clock,
  Shield,
  KeyRound,
  Eye,
  EyeOff,
  Pencil,
  Check,
  X,
  Plus,
  Camera,
  Lock,
  CheckCircle2,
  AlertCircle,
  Users,
  ArrowRight,
  Loader2,
  LogOut,
  Trash2,
  Send,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function formatPhoneNumber(phone) {
  if (!phone) return 'Not added';
  const digits = String(phone).replace(/\D/g, '').slice(-10);
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone;
}

function getInitials(name = '') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'F';
  return parts[0].charAt(0).toUpperCase();
}

function compressImageToDataUrl(file, maxSize = 256, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const STATUS_BADGE_STYLES = {
  Ongoing: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Upcoming: 'bg-amber-50 text-amber-700 border-amber-200',
  Completed: 'bg-slate-100 text-slate-600 border-slate-200',
};

export default function TrainerProfileModule({
  currentUser,
  onNavigate,
  onProfileUpdated,
  onLogout,
}) {
  const urlResetToken =
    typeof window !== 'undefined'
      ? (new URLSearchParams(window.location.search).get('resetToken') ||
         new URLSearchParams(window.location.search).get('token') ||
         '')
      : '';
  const [activeTab, setActiveTab] = useState(urlResetToken ? 'security' : 'personal'); // 'personal' | 'academics' | 'security'
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pendingProfileRequest, setPendingProfileRequest] = useState(null);

  // Edit mode state
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    alternatePhone: '',
    email: '',
    address: '',
    bio: '',
    skills: [],
    photoUrl: '',
  });
  const [newTag, setNewTag] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [profileRequestReason, setProfileRequestReason] = useState('');
  const [photoError, setPhotoError] = useState('');
  const fileInputRef = useRef(null);

  // Toast feedback
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: string }

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  // Forgot password (email verification + reset link via Brevo)
  const [isForgotMode, setIsForgotMode] = useState(Boolean(urlResetToken));
  const [resetEmail, setResetEmail] = useState(currentUser?.email || '');
  const [resetTokenSent, setResetTokenSent] = useState(false);
  const [resetToken, setResetToken] = useState(urlResetToken);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetNew, setShowResetNew] = useState(false);
  const [sendingToken, setSendingToken] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const populateFormFromProfile = useCallback((p) => {
    if (!p) return;
    setForm({
      name: p.name || '',
      phone: String(p.phone || '').replace(/\D/g, '').slice(-10),
      alternatePhone: String(p.alternatePhone || '').replace(/\D/g, '').slice(-10),
      email: p.email || '',
      address: p.address || '',
      bio: p.bio || '',
      skills: Array.isArray(p.skills) ? p.skills : [],
      photoUrl: p.photoUrl || '',
    });
  }, []);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch('/api/trainer/profile');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.profile) {
        throw new Error(json?.error || `Failed to load profile (HTTP ${res.status})`);
      }
      setProfile(json.profile);
      populateFormFromProfile(json.profile);
      if (json.profile.email) setResetEmail(json.profile.email);
      setPendingProfileRequest(json.pendingProfileRequest || null);
    } catch (err) {
      setLoadError(err.message || 'Unable to load your profile right now.');
    } finally {
      setLoading(false);
    }
  }, [populateFormFromProfile]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleOpenEdit = () => {
    if (pendingProfileRequest) {
      showToast('A profile update request is already pending Admin approval.', 'error');
      return;
    }
    if (profile) populateFormFromProfile(profile);
    setFieldErrors({});
    setProfileRequestReason('');
    setPhotoError('');
    setActiveTab('personal');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (profile) populateFormFromProfile(profile);
    setFieldErrors({});
    setProfileRequestReason('');
    setPhotoError('');
    setNewTag('');
    setIsEditing(false);
  };

  const handleAddTag = () => {
    const cleaned = newTag.trim();
    if (!cleaned) return;
    if (form.skills.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setNewTag('');
      return;
    }
    if (form.skills.length >= 30) {
      setFieldErrors((prev) => ({ ...prev, skills: 'Maximum 30 expertise tags allowed.' }));
      return;
    }
    setForm((prev) => ({ ...prev, skills: [...prev.skills, cleaned] }));
    setNewTag('');
  };

  const handleRemoveTag = (tagToRemove) => {
    setForm((prev) => ({
      ...prev,
      skills: prev.skills.filter((t) => t !== tagToRemove),
    }));
  };

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');

    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      setPhotoError('Please choose a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('Please choose an image smaller than 5 MB.');
      return;
    }

    try {
      let dataUrl = await compressImageToDataUrl(file, 256, 0.82);
      if (dataUrl.length > 85000) {
        dataUrl = await compressImageToDataUrl(file, 180, 0.72);
      }
      if (dataUrl.length > 94000) {
        setPhotoError('Image is still too large after compression. Try a simpler image.');
        return;
      }
      setForm((prev) => ({ ...prev, photoUrl: dataUrl }));
    } catch (err) {
      setPhotoError(err.message || 'Could not process image.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const validateForm = () => {
    const errs = {};
    if (!form.name.trim() || form.name.trim().length < 2) {
      errs.name = 'Full name must be at least 2 characters.';
    }
    const cleanPhone = form.phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      errs.phone = 'Phone number must be exactly 10 digits.';
    }
    const cleanAlt = form.alternatePhone.replace(/\D/g, '');
    if (cleanAlt && cleanAlt.length !== 10) {
      errs.alternatePhone = 'Alternate phone must be 10 digits or left empty.';
    }
    const cleanEmail = form.email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errs.email = 'Please enter a valid email address.';
    }
    if (profileRequestReason.trim().length < 3) {
      errs.requestReason = 'Please explain why you are requesting these profile changes.';
    }
    if (form.address.length > 500) {
      errs.address = 'Address must be 500 characters or fewer.';
    }
    if (form.bio.length > 1500) {
      errs.bio = 'Bio must be 1500 characters or fewer.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        phone: form.phone.replace(/\D/g, ''),
        alternatePhone: form.alternatePhone.replace(/\D/g, ''),
        email: form.email.trim().toLowerCase(),
        address: form.address.trim(),
        bio: form.bio.trim(),
        skills: form.skills,
        photoUrl: form.photoUrl || '',
        reason: profileRequestReason.trim(),
      };

      const res = await apiFetch('/api/trainer/profile-request', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Failed to submit profile update request.', 'error');
        return;
      }

      setPendingProfileRequest(
        json.pendingProfileRequest ||
          json.request || {
            createdAt: new Date().toISOString(),
            payload,
          }
      );
      setIsEditing(false);
      showToast('Profile update request sent to Admin for approval', 'success');
      await loadProfile();
    } catch {
      showToast('Network error while saving profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');

    if (!currentPassword) {
      setPwError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword === currentPassword) {
      setPwError('New password must be different from your current password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirm password do not match.');
      return;
    }

    setPwSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setPwError(data?.error || 'Failed to update password.');
        return;
      }
      setPwSuccess('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password updated successfully', 'success');
    } catch {
      setPwError('Network error while updating password.');
    } finally {
      setPwSubmitting(false);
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
      showToast('Password reset successfully', 'success');
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('resetToken');
        url.searchParams.delete('token');
        window.history.replaceState({}, '', url);
      }
    } catch {
      setForgotError('Network error while resetting password.');
    } finally {
      setResettingPassword(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
        <div className="bg-white rounded-xl border border-slate-200 p-6 animate-pulse space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-slate-200" />
            <div className="space-y-2 flex-1">
              <div className="h-5 w-48 bg-slate-200 rounded" />
              <div className="h-4 w-72 bg-slate-100 rounded" />
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-6 animate-pulse h-64" />
      </div>
    );
  }

  const displayName = profile?.name || currentUser?.name || 'Faculty Member';
  const assignedCourses = Array.isArray(profile?.assignedCourses) ? profile.assignedCourses : [];
  const assignedBatches = Array.isArray(profile?.assignedBatches) ? profile.assignedBatches : [];
  const employmentStatus = profile?.status || 'Full Time';
  const avatarPhoto = isEditing ? form.photoUrl : profile?.photoUrl;
  const isLinkedToTrainer = Boolean(profile?.id);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto relative">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-4 duration-200 ${
            toast.type === 'error'
              ? 'bg-rose-600 border-rose-700 text-white'
              : 'bg-emerald-600 border-emerald-700 text-white'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 opacity-80 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">My Profile</h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
              Faculty
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Manage your personal details, assigned courses, and contact information.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('schedule')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold shadow-2xs transition-colors"
          >
            <CalendarDays className="w-4 h-4 text-[#4F46E5]" />
            <span>View Schedule</span>
          </button>
          {isLinkedToTrainer && !isEditing && !pendingProfileRequest && (
            <button
              type="button"
              onClick={handleOpenEdit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {pendingProfileRequest && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              You have a profile update request pending Admin approval
              {pendingProfileRequest.createdAt
                ? ` (submitted ${new Date(pendingProfileRequest.createdAt).toLocaleDateString()})`
                : ''}
              .
            </span>
          </div>
        </div>
      )}

      {/* Profile Header Card (matches Faculty card UI) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-5 md:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4">
            <div className="relative shrink-0">
              {avatarPhoto ? (
                <img
                  src={avatarPhoto}
                  alt={displayName}
                  className="w-16 h-16 rounded-2xl object-cover border border-indigo-200 shadow-2xs"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-50 to-indigo-100 border border-indigo-200 text-[#4F46E5] text-2xl font-black flex items-center justify-center shadow-2xs">
                  {getInitials(displayName)}
                </div>
              )}
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900 leading-tight">{displayName}</h2>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {employmentStatus}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 text-[11px]">
                  {profile?.employeeId || 'EMP'}
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-semibold text-[11px]">
                  {profile?.role || 'Technical Trainer'}
                </span>
                {profile?.department && (
                  <span className="text-slate-500 font-medium text-[11px]">{profile.department}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-0.5">
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                  <span>{profile?.qualification || 'Not added'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                  <span>{profile?.experience || 'Not added'}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Contact Block */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs lg:min-w-[260px]">
            <div className="flex items-center gap-2 text-slate-800 font-mono font-semibold">
              <Phone className="w-3.5 h-3.5 text-[#4F46E5] shrink-0" />
              <span>{formatPhoneNumber(profile?.phone)}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-600 font-medium truncate">
              <Mail className="w-3.5 h-3.5 text-[#4F46E5] shrink-0" />
              <span className="truncate">{profile?.email || currentUser?.email || 'Not added'}</span>
            </div>
          </div>
        </div>

        {/* Assigned Courses Pills & Assigned Batches Count */}
        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">
              Assigned Courses:
            </span>
            {assignedCourses.length === 0 ? (
              <span className="text-xs text-slate-400 italic">No courses assigned yet</span>
            ) : (
              assignedCourses.map((course) => (
                <span
                  key={course}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"
                >
                  <BookOpen className="w-3 h-3" />
                  {course}
                </span>
              ))
            )}
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200 shrink-0 self-start sm:self-center">
            <Layers className="w-3.5 h-3.5 text-[#4F46E5]" />
            <span>Assigned Batches: {assignedBatches.length}</span>
          </span>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-1.5 shadow-2xs flex flex-wrap items-center gap-1">
        {[
          { id: 'personal', label: 'Personal Information', icon: User },
          { id: 'academics', label: 'Academic Assignments', icon: BookOpen },
          { id: 'security', label: 'Security', icon: Shield },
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

      {/* TAB 1: Personal Information */}
      {activeTab === 'personal' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 mb-5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Personal Information</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isEditing
                  ? 'Update your contact details, bio, expertise tags, and profile photo.'
                  : 'Your personal contact details, address, and faculty bio.'}
              </p>
            </div>
            {isLinkedToTrainer && !isEditing && !pendingProfileRequest && (
              <button
                type="button"
                onClick={handleOpenEdit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] border border-indigo-200 text-xs font-bold transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
          </div>

          {!isEditing ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Full Name</span>
                  <p className="text-sm font-semibold text-slate-900 mt-1">{profile?.name || 'Not added'}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Email Address</span>
                  <p className="text-sm font-semibold text-slate-900 mt-1">{profile?.email || 'Not added'}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Phone Number</span>
                  <p className="text-sm font-semibold text-slate-900 mt-1 font-mono">{formatPhoneNumber(profile?.phone)}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Alternate Phone</span>
                  <p className="text-sm font-semibold text-slate-900 mt-1 font-mono">
                    {profile?.alternatePhone ? formatPhoneNumber(profile.alternatePhone) : 'Not added'}
                  </p>
                </div>
                <div className="md:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Address</span>
                  <p className="text-sm font-semibold text-slate-900 mt-1 flex items-start gap-1.5">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>{profile?.address || 'Not added'}</span>
                  </p>
                </div>
                <div className="md:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Bio</span>
                  <p className="text-sm text-slate-700 mt-1 leading-relaxed">
                    {profile?.bio || 'No bio added yet. Click Edit Profile to add a short introduction.'}
                  </p>
                </div>
                <div className="md:col-span-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                    Expertise Tags
                  </span>
                  {Array.isArray(profile?.skills) && profile.skills.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {profile.skills.map((tag) => (
                        <span
                          key={tag}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">No expertise tags added yet.</p>
                  )}
                </div>
              </div>

              {/* Admin-Controlled Read-Only Metadata */}
              <div className="pt-5 border-t border-slate-100">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-3">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Official Faculty Details (Admin Only)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: 'Employee ID', value: profile?.employeeId || '—' },
                    { label: 'Role / Designation', value: profile?.role || 'Technical Trainer' },
                    { label: 'Qualification', value: profile?.qualification || 'Not added' },
                    { label: 'Experience', value: profile?.experience || 'Not added' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                    >
                      <span className="text-[10px] font-bold uppercase text-slate-400">{item.label}</span>
                      <p className="font-semibold text-slate-800 mt-1">{item.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-5 text-xs">
              {/* Profile Photo Upload */}
              <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                {form.photoUrl ? (
                  <img
                    src={form.photoUrl}
                    alt={form.name || 'Preview'}
                    className="w-16 h-16 rounded-2xl object-cover border border-indigo-200"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-indigo-100 border border-indigo-200 text-[#4F46E5] text-2xl font-black flex items-center justify-center">
                    {getInitials(form.name || displayName)}
                  </div>
                )}
                <div className="space-y-1.5">
                  <p className="font-bold text-slate-800">Profile Photo</p>
                  <p className="text-[11px] text-slate-500">PNG, JPG, or WebP. Automatically resized for fast loading.</p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/jpg,image/webp"
                      onChange={handlePhotoChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-semibold transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#4F46E5]" />
                      <span>Upload Photo</span>
                    </button>
                    {form.photoUrl && (
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, photoUrl: '' }))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 font-semibold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  {photoError && <p className="text-[11px] text-rose-600 font-semibold">{photoError}</p>}
                </div>
              </div>

              {/* Editable Contact Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className={`w-full px-3 py-2 bg-white border rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      fieldErrors.name ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.name && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.name}</p>}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Email Address <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value.toLowerCase() })}
                    className={`w-full px-3 py-2 bg-white border rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      fieldErrors.email ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.email && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.email}</p>}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Phone Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    maxLength={10}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                    placeholder="10-digit phone number"
                    className={`w-full px-3 py-2 bg-white border rounded-lg font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      fieldErrors.phone ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.phone && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.phone}</p>}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Alternate Phone</label>
                  <input
                    type="tel"
                    maxLength={10}
                    value={form.alternatePhone}
                    onChange={(e) => setForm({ ...form, alternatePhone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                    placeholder="Optional 10-digit number"
                    className={`w-full px-3 py-2 bg-white border rounded-lg font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      fieldErrors.alternatePhone ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.alternatePhone && (
                    <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.alternatePhone}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="House / Street, City, State, PIN"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {fieldErrors.address && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.address}</p>}
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Bio</label>
                  <textarea
                    rows={3}
                    value={form.bio}
                    onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    placeholder="Brief introduction about your teaching focus and industry background..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {fieldErrors.bio && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.bio}</p>}
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Reason for Profile Change Request <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    required
                    value={profileRequestReason}
                    onChange={(e) => setProfileRequestReason(e.target.value)}
                    placeholder="Explain what you changed and why you are requesting this update."
                    className={`w-full px-3 py-2 bg-white border rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                      fieldErrors.requestReason ? 'border-rose-400' : 'border-slate-300'
                    }`}
                  />
                  {fieldErrors.requestReason && (
                    <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.requestReason}</p>
                  )}
                  <p className="text-[11px] text-slate-500 mt-1">
                    Admin will see this reason along with the requested profile changes.
                  </p>
                </div>

                {/* Expertise Tags */}
                <div className="sm:col-span-2 space-y-2">
                  <label className="block font-semibold text-slate-700">Expertise Tags</label>
                  <div className="flex flex-wrap gap-1.5 min-h-[38px] p-2 bg-slate-50 border border-slate-200 rounded-xl">
                    {form.skills.length === 0 ? (
                      <span className="text-[11px] text-slate-400 italic">No tags yet. Add skills below.</span>
                    ) : (
                      form.skills.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(tag)}
                            className="hover:text-rose-600"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag();
                        }
                      }}
                      placeholder="Add expertise tag (e.g. React.js, Node.js)..."
                      className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddTag}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Disabled Read-Only Fields */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Read-Only Fields (change via Admin only)</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Employee ID</label>
                    <input
                      type="text"
                      disabled
                      value={profile?.employeeId || ''}
                      className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-500 font-mono cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Role / Designation</label>
                    <input
                      type="text"
                      disabled
                      value={profile?.role || ''}
                      className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-500 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Qualification</label>
                    <input
                      type="text"
                      disabled
                      value={profile?.qualification || ''}
                      className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-500 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Experience</label>
                    <input
                      type="text"
                      disabled
                      value={profile?.experience || ''}
                      className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-500 cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white font-bold shadow-xs transition-colors disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB 2: Academic Assignments (strictly read-only) */}
      {activeTab === 'academics' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Assigned Courses</h3>
                <p className="text-xs text-slate-500 mt-0.5">Read-only list of courses mapped to your profile by Admin.</p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                <Lock className="w-3 h-3" /> Read-Only
              </span>
            </div>

            {assignedCourses.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center italic">
                No courses assigned yet. Contact your administrator to update course mappings.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2.5">
                {assignedCourses.map((course) => (
                  <div
                    key={course}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-800 text-xs font-bold"
                  >
                    <BookOpen className="w-4 h-4 text-[#4F46E5]" />
                    <span>{course}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Assigned Batches ({assignedBatches.length})</h3>
                <p className="text-xs text-slate-500 mt-0.5">Your active and upcoming teaching cohorts.</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('schedule')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#4F46E5] hover:underline"
              >
                <span>Open Schedule</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {assignedBatches.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center italic">
                No batches assigned yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {assignedBatches.map((batch) => (
                  <div
                    key={batch.id}
                    className="p-4 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                        {batch.batchCode}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                          STATUS_BADGE_STYLES[batch.status] || STATUS_BADGE_STYLES.Ongoing
                        }`}
                      >
                        {batch.status}
                      </span>
                    </div>

                    <div>
                      <h4 className="font-bold text-sm text-slate-900">{batch.name}</h4>
                      <p className="text-xs text-indigo-700 font-semibold mt-0.5">{batch.course}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 pt-1 border-t border-slate-200/70">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {batch.timing}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                        {batch.workingDays}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {[batch.mode, batch.room].filter(Boolean).join(' - ')}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <Users className="w-3.5 h-3.5 text-[#4F46E5]" />
                        {batch.studentCount} Students
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Security (Change Password / Forgot Password) */}
      {activeTab === 'security' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-6 w-full space-y-5">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-[#4F46E5] flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {isForgotMode ? 'Reset Password via Email' : 'Change Password'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isForgotMode
                    ? 'Verify your email via Brevo to receive a reset token'
                    : 'Keep your EduPulse Trainer account secure.'}
                </p>
              </div>
            </div>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>

          {!isForgotMode ? (
            <form onSubmit={handleChangePassword} className="space-y-4 text-xs">
              {pwError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{pwError}</span>
                </div>
              )}

              {pwSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{pwSuccess}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  Current Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showCurrentPw ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                  >
                    {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                      type={showNewPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                    >
                      {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Confirm New Password <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full h-10 pl-3 pr-10 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                      aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-1 space-y-2.5">
                <button
                  type="submit"
                  disabled={pwSubmitting}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {pwSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                  <span>{pwSubmitting ? 'Updating Password...' : 'Update Password'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsForgotMode(true);
                    setForgotError('');
                    setForgotSuccess('');
                    setResetEmail(profile?.email || currentUser?.email || '');
                  }}
                  className="w-full text-center text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 py-1"
                >
                  Forgot current password? Verify email &amp; reset
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4 text-xs">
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
                  We&apos;ll send an email via Brevo. Click <strong>&ldquo;Yes, it&apos;s me — Reset Password&rdquo;</strong> in your inbox to set a new password.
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
        </div>
      )}
    </div>
  );
}
