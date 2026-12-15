import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  RotateCcw,
  ArrowLeft,
  Search,
  RefreshCw,
  AlertTriangle,
  ShieldAlert,
  Phone,
  Mail,
  Clock,
  User,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

export default function LeadsRecycleBin({ userRole = 'director', onBack, onLeadRestored }) {
  const isDirector = userRole === 'director';
  const [deletedLeads, setDeletedLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionId, setActionId] = useState(null);
  const [confirmPermanentLead, setConfirmPermanentLead] = useState(null);
  const [confirmEmptyAll, setConfirmEmptyAll] = useState(false);

  const fetchRecycleBin = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/leads/recycle-bin');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to load recycle bin');
        return;
      }
      setDeletedLeads(Array.isArray(data.data) ? data.data : []);
    } catch {
      setError('Network error while loading recycle bin');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecycleBin();
  }, []);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return deletedLeads;
    return deletedLeads.filter((l) =>
      [l.name, l.phone, l.email, l.course, l.deletedByName, l.counselor]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [deletedLeads, searchQuery]);

  const handleRestore = async (lead) => {
    setActionId(lead.id);
    setError('');
    try {
      const res = await apiFetch(`/api/leads/${lead.id}/restore`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to restore lead');
        return;
      }
      setDeletedLeads((prev) => prev.filter((item) => item.id !== lead.id));
      if (onLeadRestored && data.lead) {
        onLeadRestored(data.lead);
      }
    } catch {
      setError('Network error while restoring lead');
    } finally {
      setActionId(null);
    }
  };

  const handlePermanentDelete = async () => {
    if (!confirmPermanentLead) return;
    const target = confirmPermanentLead;
    setConfirmPermanentLead(null);
    setActionId(target.id);
    setError('');
    try {
      const res = await apiFetch(`/api/leads/${target.id}/permanent`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to permanently delete lead');
        return;
      }
      setDeletedLeads((prev) => prev.filter((item) => item.id !== target.id));
    } catch {
      setError('Network error while deleting lead permanently');
    } finally {
      setActionId(null);
    }
  };

  const handleEmptyBin = async () => {
    setConfirmEmptyAll(false);
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/leads/recycle-bin/empty', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to empty recycle bin');
        return;
      }
      setDeletedLeads([]);
    } catch {
      setError('Network error while emptying recycle bin');
    } finally {
      setLoading(false);
    }
  };

  const formatDateTime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 p-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
            title="Back to Leads & Inquiries"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Leads Recycle Bin
              </h1>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                {deletedLeads.length} Deleted
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Soft-deleted leads are safely stored here. Restore any lead back to your active pipeline or permanently delete it.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchRecycleBin}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold rounded-lg shadow-2xs transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {isDirector && deletedLeads.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmEmptyAll(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-xs transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Empty Recycle Bin</span>
            </button>
          )}
        </div>
      </div>

      {/* Info Banner */}
      <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
        <span>
          Restored leads immediately return to <strong>Leads &amp; Inquiries</strong> with their notes, call history, and timeline intact.
        </span>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Search */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search deleted leads by name, phone, course..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Lead &amp; Course</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Source &amp; Counselor</th>
                <th className="px-4 py-3">Deleted On</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    Loading deleted leads...
                  </td>
                </tr>
              ) : filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-14 text-center text-slate-400">
                    <Trash2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-600">Recycle Bin is empty</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Any deleted leads will appear here so they can be restored safely.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{lead.name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{lead.course || 'General Inquiry'}</div>
                    </td>
                    <td className="px-4 py-3 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{lead.phone}</span>
                      </div>
                      {lead.email && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Mail className="w-3 h-3 text-slate-400" />
                          <span>{lead.email}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-700">{lead.source || 'Website'}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{lead.counselor || 'Admissions Desk'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                        <Clock className="w-3 h-3 text-amber-500" />
                        <span>{formatDateTime(lead.deletedAt)}</span>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5">
                        <User className="w-3 h-3 text-slate-400" />
                        <span>By {lead.deletedByName || 'Staff'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={actionId === lead.id}
                          onClick={() => handleRestore(lead)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold transition-colors disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                        {isDirector && (
                          <button
                            type="button"
                            disabled={actionId === lead.id}
                            onClick={() => setConfirmPermanentLead(lead)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold transition-colors disabled:opacity-50"
                            title="Delete Permanently"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Permanent Single Delete Modal */}
      {confirmPermanentLead && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2.5 text-rose-600 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>Delete Lead Permanently?</span>
            </div>
            <p className="text-slate-600">
              Are you sure you want to permanently remove{' '}
              <strong className="text-slate-900">{confirmPermanentLead.name}</strong> ({confirmPermanentLead.phone})? This cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmPermanentLead(null)}
                className="px-3.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePermanentDelete}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Empty Recycle Bin Modal */}
      {confirmEmptyAll && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2.5 text-rose-600 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              <span>Empty Entire Recycle Bin?</span>
            </div>
            <p className="text-slate-600">
              This will permanently delete all <strong>{deletedLeads.length}</strong> soft-deleted leads. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmEmptyAll(false)}
                className="px-3.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEmptyBin}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg"
              >
                Empty Bin
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
