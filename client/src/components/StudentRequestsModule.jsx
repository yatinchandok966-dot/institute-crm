import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquareText,
  Send,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  XCircle,
  Paperclip,
  Eye,
  X,
  Search,
  Loader2,
  FileText,
  Trash2,
  Download,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const CATEGORIES = [
  'Batch Change',
  'Course Change',
  'Dropout',
  'Timetable Rescheduling',
  'Profile Correction',
  'Fee-related Query',
  'General Query',
];

const STATUS_BADGES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  'Under Review': 'bg-blue-50 text-blue-700 border-blue-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

function formatDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime())
    ? String(d)
    : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime())
    ? String(d)
    : dt.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size || 0,
        dataUrl: String(reader.result || ''),
      });
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export default function StudentRequestsModule({ initialDraft = null, onClearDraft }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [category, setCategory] = useState('General Query');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [selectedRequest, setSelectedRequest] = useState(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/student/requests');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load requests (HTTP ${res.status})`);
      }
      setRequests(json.data?.requests || []);
    } catch (err) {
      setError(err.message || 'Unable to load requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!initialDraft) return;
    const mappedCategory =
      initialDraft.requestType === 'Course Change'
        ? 'Course Change'
        : initialDraft.requestType === 'Batch Change'
        ? 'Batch Change'
        : 'General Query';
    setCategory(mappedCategory);
    const contextPart = [initialDraft.courseName, initialDraft.batchName].filter(Boolean).join(' • ');
    setSubject(`${mappedCategory}${contextPart ? ` — ${contextPart}` : ''}`);
    if (onClearDraft) onClearDraft();
  }, [initialDraft, onClearDraft]);

  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    if (attachments.length + files.length > 3) {
      setFeedback({ type: 'error', message: 'You can attach at most 3 files per request.' });
      return;
    }
    const oversized = files.find((f) => f.size > 1.5 * 1024 * 1024);
    if (oversized) {
      setFeedback({ type: 'error', message: `"${oversized.name}" exceeds the 1.5 MB file limit.` });
      return;
    }
    try {
      const encoded = await Promise.all(files.map(readFileAsDataUrl));
      setAttachments((prev) => [...prev, ...encoded].slice(0, 3));
      setFeedback(null);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    }
    e.target.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/student/requests', {
        method: 'POST',
        body: JSON.stringify({
          category,
          subject: subject.trim(),
          description: description.trim(),
          attachments,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to submit request');
      }
      setFeedback({
        type: 'success',
        message: `Request ${json.data?.requestCode || ''} submitted successfully! Administration has been notified.`,
      });
      setSubject('');
      setDescription('');
      setAttachments([]);
      await loadRequests();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to submit request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (!q) return true;
      return [r.requestCode, r.category, r.subject, r.status, r.adminResponse]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [requests, search, statusFilter]);

  const activeCount = requests.filter((r) => ['Pending', 'Under Review'].includes(r.status)).length;
  const resolvedCount = requests.filter((r) => ['Approved', 'Resolved'].includes(r.status)).length;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Requests & Responses</h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
              Student Support
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Submit academic, timetable, fee, or profile requests and track administration responses in real time.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRequests}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#4F46E5] ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Total Requests</p>
            <p className="text-2xl font-black text-slate-900 mt-1">{requests.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#4F46E5] flex items-center justify-center">
            <MessageSquareText className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">In Progress</p>
            <p className="text-2xl font-black text-amber-600 mt-1">{activeCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Approved / Resolved</p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{resolvedCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Submission Form + History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Submit New Request */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-[#4F46E5]" />
            <h2 className="text-sm font-bold text-slate-900">Submit New Request</h2>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your request..."
                minLength={3}
                maxLength={255}
                required
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Provide complete details, preferred batch/timing, or reason..."
                minLength={10}
                maxLength={4000}
                required
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Attachments <span className="text-slate-400 font-normal">(optional, max 3 files, 1.5 MB each)</span>
              </label>
              <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-600">
                <Paperclip className="w-3.5 h-3.5 text-[#4F46E5]" />
                <span>Attach supporting document or screenshot</span>
                <input
                  type="file"
                  multiple
                  onChange={handleFileChange}
                  className="hidden"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt"
                />
              </label>
              {attachments.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {attachments.map((att, idx) => (
                    <div
                      key={`${att.name}-${idx}`}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-indigo-50/60 border border-indigo-100 text-[11px]"
                    >
                      <span className="truncate font-semibold text-slate-700">{att.name}</span>
                      <button
                        type="button"
                        onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-600 hover:text-rose-800 ml-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </form>
        </div>

        {/* Request History */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Request History</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                {['All', 'Pending', 'Under Review', 'Approved', 'Rejected', 'Resolved'].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ID, category..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Request ID</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Resolution Date</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRequests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-[11px] font-bold text-[#4F46E5]">
                      {r.requestCode}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700">{r.category}</td>
                    <td className="px-4 py-3 max-w-[200px] truncate text-slate-900">{r.subject}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          STATUS_BADGES[r.status] || STATUS_BADGES.Pending
                        }`}
                      >
                        {['Approved', 'Resolved'].includes(r.status) && <CheckCircle2 className="w-3 h-3" />}
                        {r.status === 'Rejected' && <XCircle className="w-3 h-3" />}
                        {['Pending', 'Under Review'].includes(r.status) && <Clock className="w-3 h-3" />}
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {r.resolvedAt ? formatDate(r.resolvedAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedRequest(r)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Track
                      </button>
                    </td>
                  </tr>
                ))}
                {!loading && filteredRequests.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No requests found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Request Tracking Detail Modal */}
      {selectedRequest && createPortal(
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
              <div>
                <p className="text-[11px] font-mono font-bold text-[#4F46E5]">{selectedRequest.requestCode}</p>
                <h3 className="text-base font-bold text-slate-900">{selectedRequest.subject}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Category</span>
                  <p className="font-bold text-slate-900 mt-0.5">{selectedRequest.category}</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Current Status</span>
                  <div className="mt-0.5">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                        STATUS_BADGES[selectedRequest.status] || STATUS_BADGES.Pending
                      }`}
                    >
                      {selectedRequest.status}
                    </span>
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Submitted On</span>
                  <p className="font-semibold text-slate-700 mt-0.5">{formatDateTime(selectedRequest.createdAt)}</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Resolution Date</span>
                  <p className="font-semibold text-slate-700 mt-0.5">
                    {selectedRequest.resolvedAt ? formatDateTime(selectedRequest.resolvedAt) : 'Pending resolution'}
                  </p>
                </div>
              </div>

              <div>
                <p className="font-bold text-slate-700 mb-1">Request Description</p>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 whitespace-pre-wrap">
                  {selectedRequest.description}
                </div>
              </div>

              {Array.isArray(selectedRequest.attachments) && selectedRequest.attachments.length > 0 && (
                <div>
                  <p className="font-bold text-slate-700 mb-1">Attachments</p>
                  <div className="flex flex-wrap gap-2">
                    {selectedRequest.attachments.map((att, idx) => (
                      <a
                        key={idx}
                        href={att.dataUrl}
                        download={att.name}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-[#4F46E5] border border-indigo-200 font-semibold hover:bg-indigo-100"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {att.name}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {(selectedRequest.adminResponse || selectedRequest.adminRemarks) && (
                <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-1.5">
                  <p className="font-bold text-[#4F46E5]">Administration Response</p>
                  {selectedRequest.adminResponse && (
                    <p className="text-slate-800 whitespace-pre-wrap">{selectedRequest.adminResponse}</p>
                  )}
                  {selectedRequest.adminRemarks && (
                    <p className="text-slate-600">
                      <b>Remarks:</b> {selectedRequest.adminRemarks}
                    </p>
                  )}
                  {selectedRequest.reviewedByName && (
                    <p className="text-[11px] text-slate-500">
                      Updated by {selectedRequest.reviewedByName} • {formatDateTime(selectedRequest.reviewedAt)}
                    </p>
                  )}
                </div>
              )}

              <div>
                <p className="font-bold text-slate-700 mb-2">Status Tracking Timeline</p>
                <div className="space-y-2.5 border-l-2 border-indigo-200 pl-3.5 ml-1">
                  {(selectedRequest.statusHistory || []).map((step, idx) => (
                    <div key={idx} className="relative">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#4F46E5] absolute -left-[19px] top-1 ring-2 ring-white" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{step.status}</span>
                        <span className="text-[11px] text-slate-400">{formatDateTime(step.timestamp)}</span>
                      </div>
                      {step.note && <p className="text-slate-600 mt-0.5">{step.note}</p>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
