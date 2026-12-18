import React, { useState, useEffect } from 'react';
import { X, UserPlus, Shield, RefreshCw, CheckCircle2, Ban, AlertCircle } from 'lucide-react';
import { apiFetch } from '../utils/api';

export default function UsersAdminModal({ isOpen, onClose, currentUser }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'counselor' });
  const [submitting, setSubmitting] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/users');
      const data = await res.json().catch(() => []);
      if (!res.ok) {
        setError(data.error || 'Failed to load staff users');
        return;
      }
      setUsers(Array.isArray(data) ? data : []);
    } catch {
      setError('Network error loading staff users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setForm({ name: '', email: '', password: '', role: 'counselor' });
      loadUsers();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not create user');
        return;
      }
      setForm({ name: '', email: '', password: '', role: 'counselor' });
      await loadUsers();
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
    await loadUsers();
  };

  const handleRoleChange = async (user, role) => {
    setError('');
    const res = await apiFetch(`/api/admin/users/${user.id}`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Could not update user role');
      return;
    }
    await loadUsers();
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
    await loadUsers();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Staff Access & Roles</h2>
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

          <form onSubmit={handleCreate} autoComplete="off" className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
            <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-indigo-600" />
              Add New Staff Member
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                name="staff_full_name_new"
                autoComplete="off"
                required
                placeholder="Full Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
              />
              <input
                type="email"
                name="staff_email_new"
                autoComplete="off"
                readOnly
                onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
                required
                placeholder="Email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
              />
              <input
                type="password"
                name="staff_password_new"
                autoComplete="new-password"
                readOnly
                onFocus={(e) => e.currentTarget.removeAttribute('readonly')}
                required
                minLength={10}
                placeholder="Temporary Password (min 10 chars)"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
              />
              <div className="flex gap-2">
                <select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}
                  className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                >
                  <option value="counselor">Counselor</option>
                  <option value="trainer">Trainer</option>
                  <option value="director">Director</option>
                </select>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold"
                >
                  {submitting ? 'Adding...' : 'Add'}
                </button>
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
                          <div className="font-semibold text-slate-800">{u.name} {isSelf && '(You)'}</div>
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
