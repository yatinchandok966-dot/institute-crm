import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  RotateCcw,
  ArrowLeft,
  Search,
  RefreshCw,
  AlertTriangle,
  Phone,
  Mail,
  Clock,
  User,
  BookOpen,
  ArchiveRestore,
  CalendarClock,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

export default function LeadsRecycleBin({ userRole = 'director', onBack, onLeadRestored, onLeadPermanentlyDeleted }) {
  const isDirector = userRole === 'director';
  const [deletedLeads, setDeletedLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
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

  const uniqueCourses = useMemo(() => {
    const set = new Set(deletedLeads.map((l) => l.course).filter(Boolean));
    return ['All', ...Array.from(set)];
  }, [deletedLeads]);

  const uniqueSources = useMemo(() => {
    const set = new Set(deletedLeads.map((l) => l.source).filter(Boolean));
    return ['All', ...Array.from(set)];
  }, [deletedLeads]);

  const deletedThisWeekCount = useMemo(() => {
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return deletedLeads.filter((l) => {
      if (!l.deletedAt) return false;
      const ms = new Date(l.deletedAt).getTime();
      return !isNaN(ms) && ms >= weekAgo;
    }).length;
  }, [deletedLeads]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deletedLeads.filter((l) => {
      const matchesCourse = courseFilter === 'All' || l.course === courseFilter;
      const matchesSource = sourceFilter === 'All' || l.source === sourceFilter;
      const matchesSearch =
        !q ||
        [l.name, l.phone, l.email, l.course, l.deletedByName, l.counselor]
          .some((v) => String(v || '').toLowerCase().includes(q));
      return matchesCourse && matchesSource && matchesSearch;
    });
  }, [deletedLeads, searchQuery, courseFilter, sourceFilter]);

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
      if (onLeadPermanentlyDeleted) {
        onLeadPermanentlyDeleted(target);
      }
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

  const getInitials = (name = '') =>
    String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'L';

    // Auto-purge countdown: 30 days from deletedAt
  const getDaysRemaining = (deletedAt) => {
    if (!deletedAt) return null;
    const ms = new Date(deletedAt).getTime();
    if (isNaN(ms)) return null;
    const elapsedDays = Math.floor((Date.now() - ms) / (24 * 60 * 60 * 1000));
    return Math.max(0, 30 - elapsedDays);
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* 1. Header Toolbar (Matches LeadsModule) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Leads Recycle Bin
            </h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
              {deletedLeads.length} Archived Leads
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Soft-deleted inquiries are preserved safely with full notes, call history, and timeline data until restored or removed.
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBack}
            className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 hover:border-slate-400 text-xs font-bold rounded-lg shadow-2xs transition-all whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-slate-600" />
            <span>Back to Leads</span>
          </button>

          <button
            type="button"
            onClick={fetchRecycleBin}
            disabled={loading}
            className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 hover:border-slate-400 text-xs font-bold rounded-lg shadow-2xs transition-all whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {isDirector && deletedLeads.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmEmptyAll(true)}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 hover:border-rose-300 text-xs font-bold rounded-lg shadow-2xs transition-all whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Empty Bin</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Summary Cards (Matches LeadsModule 3-Card Row) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center">
              <ArchiveRestore className="w-5 h-5 text-indigo-600" />
            </div>
            <span className="text-2xl font-black text-slate-900">{deletedLeads.length}</span>
          </div>
          <div className="mt-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Total in Recycle Bin
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Soft-deleted leads awaiting action</p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center">
              <CalendarClock className="w-5 h-5 text-amber-600" />
            </div>
            <span className="text-2xl font-black text-slate-900">{deletedThisWeekCount}</span>
          </div>
          <div className="mt-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Deleted Last 7 Days
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Recently removed inquiries</p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
            </div>
            <span className="text-2xl font-black text-emerald-600">{deletedLeads.length}</span>
          </div>
          <div className="mt-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              100% Restorable
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Notes &amp; call history preserved</p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* 3. Filter & Search Card (Search on left, Filters on right) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs text-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search deleted leads by name, phone, email, course..."
              className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by Lead Source"
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
            >
              {uniqueSources.map((src) => (
                <option key={src} value={src}>
                  {src === 'All' ? `All Sources (${deletedLeads.length})` : src}
                </option>
              ))}
            </select>

            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              aria-label="Filter by Interested Course"
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
            >
              {uniqueCourses.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? `All Courses (${Math.max(0, uniqueCourses.length - 1)})` : c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4. Leads Table (Matches LeadsModule Table Design) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Lead Information</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Interested Course</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Deleted On</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-slate-200/80 animate-pulse shrink-0" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-24 bg-slate-200/80 animate-pulse rounded" />
                          <div className="h-3 w-16 bg-slate-200/80 animate-pulse rounded" />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 space-y-1.5">
                      <div className="h-3.5 w-28 bg-slate-200/80 animate-pulse rounded" />
                      <div className="h-3 w-32 bg-slate-200/80 animate-pulse rounded" />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="h-6 w-24 bg-slate-200/80 animate-pulse rounded-md" />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="h-6 w-20 bg-slate-200/80 animate-pulse rounded-md" />
                    </td>
                    <td className="px-4 py-3.5 space-y-1.5">
                      <div className="h-3.5 w-28 bg-slate-200/80 animate-pulse rounded" />
                      <div className="h-3 w-16 bg-slate-200/80 animate-pulse rounded" />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <div className="h-7 w-20 bg-slate-200/80 animate-pulse rounded-lg" />
                        <div className="h-7 w-7 bg-slate-200/80 animate-pulse rounded-lg" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 text-center text-slate-400">
                    <Trash2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-600">Recycle Bin is empty</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Soft-deleted leads will appear here so you can restore them anytime.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-indigo-50 border border-indigo-200/70 text-indigo-700 font-bold text-xs flex items-center justify-center shrink-0">
                          {getInitials(lead.name)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 text-xs">{lead.name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {lead.counselor || 'Admissions Desk'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
                        <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{lead.phone}</span>
                      </div>
                      {lead.email && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{lead.email}</span>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50/80 text-indigo-700 border border-indigo-200/70 text-[11px] font-semibold">
                        <BookOpen className="w-3 h-3 shrink-0" />
                        <span>{lead.course || 'General Inquiry'}</span>
                      </span>
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 border border-slate-200/70 text-[11px] font-semibold">
                        {lead.source || 'Website'}
                      </span>
                    </td>

                    <td className="px-4 py-3.5">
  <div className="flex items-center gap-1.5 text-slate-700 font-semibold">
    <Clock className="w-3 h-3 text-slate-400 shrink-0" />
    <span>{formatDateTime(lead.deletedAt)}</span>
  </div>
  <div className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5">
    <User className="w-3 h-3 text-slate-400 shrink-0" />
    <span>By {lead.deletedByName || 'Staff'}</span>
  </div>
  {/* NEW: auto-delete countdown */}
    {/* Auto-delete countdown */}
  {(() => {
    const days = getDaysRemaining(lead.deletedAt);
    if (days === null) return null;
    return (
      <div
        className={`mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
          days <= 3
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : days <= 7
            ? 'bg-amber-50 text-amber-700 border-amber-200'
            : 'bg-slate-50 text-slate-600 border-slate-200'
        }`}
      >
        {days === 0 ? 'Auto-deletes today' : `Auto-deletes in ${days}d`}
      </div>
    );
  })()}
</td>

                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={actionId === lead.id}
                          onClick={() => handleRestore(lead)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition-colors shadow-2xs disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                        {isDirector && (
                          <button
                            type="button"
                            disabled={actionId === lead.id}
                            onClick={() => setConfirmPermanentLead(lead)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors disabled:opacity-50"
                            title="Delete Permanently"
                            aria-label="Delete Permanently"
                          >
                            <Trash2 className="w-4 h-4" />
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
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900">Delete Lead Permanently?</h3>
                <p className="text-[11px] text-slate-500">This action cannot be undone</p>
              </div>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Are you sure you want to permanently remove{' '}
              <strong className="text-slate-900">{confirmPermanentLead.name}</strong> ({confirmPermanentLead.phone})?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmPermanentLead(null)}
                className="px-3.5 py-2 font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePermanentDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg transition-colors shadow-xs"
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
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900">Empty Entire Recycle Bin?</h3>
                <p className="text-[11px] text-slate-500">Permanent deletion &bull; Cannot be undone</p>
              </div>
            </div>
            <p className="text-slate-600 leading-relaxed">
              This will permanently delete all <strong>{deletedLeads.length}</strong> soft-deleted leads.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmEmptyAll(false)}
                className="px-3.5 py-2 font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEmptyBin}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg transition-colors shadow-xs"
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
