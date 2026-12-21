import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  UserPlus,
  Shield,
  RefreshCw,
  CheckCircle2,
  Ban,
  AlertCircle,
  Sparkles,
  Eye,
  EyeOff,
  Link2,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function inferAccountRoleFromStaff(staff) {
  if (!staff) return 'counselor';
  const roleStr = String(staff.role || '').toLowerCase();
  const deptStr = String(staff.department || '').toLowerCase();
  if (roleStr.includes('director') || deptStr.includes('director')) return 'director';
  if (roleStr.includes('counsel') || deptStr.includes('counsel')) return 'counselor';
  return 'trainer';
}

function formatStaffRoleLabel(staff) {
  const inferred = inferAccountRoleFromStaff(staff);
  if (inferred === 'director') return 'Director';
  if (inferred === 'counselor') return 'Counselor';
  return 'Trainer';
}

function generateTempPassword(length = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const all = upper + lower + digits + symbols;
  const pick = (pool) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  return chars.sort(() => Math.random() - 0.5).join('');
}

const INITIAL_FORM = {
  staffKey: '',
  name: '',
  email: '',
  password: '',
  role: 'counselor',
  trainer_id: null,
};

export default function UsersAdminModal({ isOpen, onClose, currentUser, trainers = [], onStaffChanged }) {
  const [users, setUsers] = useState([]);
  const [staffDirectory, setStaffDirectory] = useState(() => (Array.isArray(trainers) ? trainers : []));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [form, setForm] = useState(INITIAL_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [unlockEmailInput, setUnlockEmailInput] = useState(false);
  const [unlockPasswordInput, setUnlockPasswordInput] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [usersRes, trainersRes] = await Promise.all([
        apiFetch('/api/admin/users'),
        apiFetch('/api/trainers').catch(() => null),
      ]);

      const usersData = await usersRes.json().catch(() => []);
      if (!usersRes.ok) {
        setError(usersData.error || 'Failed to load staff users');
        return;
      }
      setUsers(Array.isArray(usersData) ? usersData : []);

      if (trainersRes && trainersRes.ok) {
        const trainersData = await trainersRes.json().catch(() => null);
        if (trainersData?.success && Array.isArray(trainersData.data)) {
          setStaffDirectory(trainersData.data);
        }
      }
    } catch {
      setError('Network error loading staff users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (Array.isArray(trainers) && trainers.length > 0 && staffDirectory.length === 0) {
      setStaffDirectory(trainers);
    }
  }, [trainers, staffDirectory.length]);

  useEffect(() => {
    if (isOpen) {
      setSuccessMsg('');
      setForm(INITIAL_FORM);
      setShowPassword(false);
      setUnlockEmailInput(false);
      setUnlockPasswordInput(false);
      loadData();
    }
  }, [isOpen]);

  const staffOptions = useMemo(() => {
    const existingEmails = new Set(users.map((u) => String(u.email || '').trim().toLowerCase()).filter(Boolean));
    const existingTrainerIds = new Set(users.map((u) => Number(u.trainer_id)).filter(Boolean));

    return (staffDirectory || []).map((staff) => {
      const emailLower = String(staff.email || '').trim().toLowerCase();
      const hasAccount =
        (staff.id && existingTrainerIds.has(Number(staff.id))) ||
        (emailLower && existingEmails.has(emailLower));
      const inferredRole = inferAccountRoleFromStaff(staff);
      return {
        ...staff,
        inferredRole,
        roleLabel: formatStaffRoleLabel(staff),
        hasAccount,
      };
    });
  }, [staffDirectory, users]);

  const selectedStaff = useMemo(() => {
    if (!form.staffKey || form.staffKey === '__manual__') return null;
    return staffOptions.find((s) => String(s.id) === String(form.staffKey)) || null;
  }, [form.staffKey, staffOptions]);

  if (!isOpen) return null;

  const handleStaffSelectChange = (value) => {
    setError('');
    setSuccessMsg('');

    if (!value || value === '__manual__') {
      setForm((prev) => ({
        ...prev,
        staffKey: value,
        name: '',
        email: '',
        role: value === '__manual__' ? prev.role : 'director',
        trainer_id: null,
      }));
      return;
    }

    const picked = staffOptions.find((s) => String(s.id) === String(value));
    if (!picked) return;

    const inferredRole = picked.inferredRole || 'trainer';
    setForm((prev) => ({
      ...prev,
      staffKey: String(picked.id),
      name: picked.name || '',
      email: picked.email || '',
      role: inferredRole,
      trainer_id: inferredRole === 'trainer' && picked.id ? Number(picked.id) : null,
    }));
  };

  const handleRoleSelectChange = (newRole) => {
    setForm((prev) => ({
      ...prev,
      role: newRole,
      trainer_id:
        newRole === 'trainer' && selectedStaff?.id
          ? Number(selectedStaff.id)
          : null,
    }));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
        trainer_id: form.role === 'trainer' ? (form.trainer_id || null) : null,
      };
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not create user');
        return;
      }
      setForm(INITIAL_FORM);
      setShowPassword(false);
      setUnlockEmailInput(false);
      setUnlockPasswordInput(false);
      setSuccessMsg(`Account created for ${data.name} (${data.role}).`);
      await loadData();
      if (onStaffChanged) onStaffChanged();
    } catch {
      setError('Network error creating user');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (user) => {
    setError('');
    const res = await apiFetch(`/api/admin/users/${user.id}`, {
      method: 'PUT',
      body: JSON.stringify({ is_active: !user.is_active }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Could not update user status');
      return;
    }
    await loadData();
  };

  const handleRoleChange = async (user, role) => {
    setError('');
    let matchedTrainerId = user.trainer_id ?? null;
    if (role === 'trainer' && !matchedTrainerId) {
      const emailLower = String(user.email || '').trim().toLowerCase();
      const nameLower = String(user.name || '').trim().toLowerCase();
      const match = staffDirectory.find(
        (s) =>
          (emailLower && String(s.email || '').trim().toLowerCase() === emailLower) ||
          (nameLower && String(s.name || '').trim().toLowerCase() === nameLower)
      );
      if (match?.id) matchedTrainerId = Number(match.id);
    }
    const res = await apiFetch(`/api/admin/users/${user.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        role,
        ...(role === 'trainer' && matchedTrainerId ? { trainer_id: matchedTrainerId } : {}),
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Could not update user role');
      return;
    }
    await loadData();
  };

  const handleResetMfa = async (user) => {
    setError('');
    const res = await apiFetch(`/api/admin/users/${user.id}/reset-mfa`, {
      method: 'POST',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Could not reset MFA');
      return;
    }
    await loadData();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Staff Access &amp; Roles</h2>
              <p className="text-xs text-slate-500">Create accounts, assign roles, and manage MFA</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleCreate} autoComplete="off" className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
            {/* Hidden decoy inputs prevent Chrome/Edge from autofilling the Director's saved login */}
            <input type="text" name="prevent_autofill_username" autoComplete="username" tabIndex={-1} aria-hidden="true" className="hidden" />
            <input type="password" name="prevent_autofill_password" autoComplete="current-password" tabIndex={-1} aria-hidden="true" className="hidden" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-indigo-600" />
                Add New Staff Member
              </div>
              {form.role === 'trainer' && form.trainer_id && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  <Link2 className="w-3 h-3" />
                  Linked to Trainer #{form.trainer_id}
                </span>
              )}
            </div>

            {/* Staff Directory Quick-Fill Dropdown */}
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600">
                Select Staff / Faculty from Directory (auto-fills Name, Email &amp; Role)
              </label>
              <select
                value={form.staffKey}
                onChange={(e) => handleStaffSelectChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">-- Choose a Trainer / Counselor to autofill --</option>
                {staffOptions.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name} — {s.roleLabel}
                    {s.employeeId ? ` (${s.employeeId})` : ''}
                    {s.email ? ` • ${s.email}` : ' • No email'}
                    {s.hasAccount ? ' [Account Exists]' : ''}
                  </option>
                ))}
                <option value="__manual__">+ Custom / Manual Entry (e.g. New Director or Staff)</option>
              </select>
              {selectedStaff && selectedStaff.hasAccount && (
                <p className="text-[11px] text-amber-700 font-medium">
                  Note: A CRM login account already exists for {selectedStaff.name}.
                </p>
              )}
              {selectedStaff && !selectedStaff.email && (
                <p className="text-[11px] text-slate-500">
                  No email is stored in the directory for {selectedStaff.name} — please enter an email address below.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Full Name</label>
                <input
                  type="text"
                  name="new-staff-full-name"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  required
                  placeholder="Full Name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Email</label>
                <input
                  type="email"
                  name="new-staff-email-address"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  readOnly={!unlockEmailInput}
                  onFocus={() => setUnlockEmailInput(true)}
                  onPointerDown={() => setUnlockEmailInput(true)}
                  required
                  placeholder="Email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Temporary Password</label>
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="new-staff-temp-password"
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      readOnly={!unlockPasswordInput}
                      onFocus={() => setUnlockPasswordInput(true)}
                      onPointerDown={() => setUnlockPasswordInput(true)}
                      required
                      minLength={10}
                      placeholder="Min 10 characters"
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      className="w-full px-3 py-2 pr-8 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({ ...prev, password: generateTempPassword() }));
                      setShowPassword(true);
                    }}
                    className="px-2.5 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0"
                    title="Generate strong temporary password"
                  >
                    <Sparkles className="w-3 h-3 text-indigo-600" />
                    Generate
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Role</label>
                <div className="flex gap-2">
                  <select
                    value={form.role}
                    onChange={(e) => handleRoleSelectChange(e.target.value)}
                    className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="counselor">Counselor</option>
                    <option value="trainer">Trainer</option>
                    <option value="director">Director</option>
                  </select>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold disabled:opacity-60"
                  >
                    {submitting ? 'Adding...' : 'Add'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">Staff</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">MFA</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-400">Loading staff...</td>
                  </tr>
                ) : (
                  users.map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                            <span>{u.name} {isSelf && '(You)'}</span>
                            {u.role === 'trainer' && u.trainer_id && (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                Trainer #{u.trainer_id}
                              </span>
                            )}
                          </div>
                          <div className="text-slate-500">{u.email}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            disabled={isSelf}
                            value={u.role}
                            onChange={(e) => handleRoleChange(u, e.target.value)}
                            className="px-2 py-1 bg-white border border-slate-300 rounded text-xs disabled:opacity-60"
                          >
                            <option value="director">Director</option>
                            <option value="counselor">Counselor</option>
                            <option value="trainer">Trainer</option>
                          </select>
                        </td>
                        <td className="px-4 py-2.5">
                          {u.is_active ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-600 font-semibold">
                              <Ban className="w-3.5 h-3.5" /> Inactive
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {u.mfa_enabled ? 'Enabled' : 'Not set'}
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-2">
                          {u.mfa_enabled && (
                            <button
                              type="button"
                              onClick={() => handleResetMfa(u)}
                              className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1"
                            >
                              <RefreshCw className="w-3 h-3" /> Reset MFA
                            </button>
                          )}
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-100 text-slate-700"
                            >
                              {u.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
