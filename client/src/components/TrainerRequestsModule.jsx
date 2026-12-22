import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CalendarDays,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Plus,
  Eye,
  X,
  Loader2,
  ArrowLeftRight,
  FileText,
  Users,
  Layers,
  Search,
  Trash2,
  Calendar,
  BookOpen,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const LEAVE_TYPES = ['Casual', 'Sick', 'Paid', 'Emergency'];

const STATUS_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function calculateDays(start, end) {
  if (!start || !end) return 0;
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
  const diff = Math.floor((e - s) / (1000 * 60 * 60 * 24)) + 1;
  return diff;
}

export default function TrainerRequestsModule({ currentUser }) {
  const [activeTab, setActiveTab] = useState('leave'); // 'leave' | 'transfer'
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Data
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [transferRequests, setTransferRequests] = useState([]);
  const [leaveBalance, setLeaveBalance] = useState(12);

  // Trainer context (own batches & students)
  const [myBatches, setMyBatches] = useState([]);
  const [myStudents, setMyStudents] = useState([]);
  const [availableBatches, setAvailableBatches] = useState([]);

  // Modals
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [viewingItem, setViewingItem] = useState(null); // { type: 'leave' | 'transfer', data }

  // Toast
  const [toast, setToast] = useState(null);

  // Leave Form
  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'Casual',
    startDate: todayISO(),
    endDate: todayISO(),
    reason: '',
    affectedScope: 'All', // 'All' | 'Specific'
    affectedBatchIds: [],
    unavailabilityDetails: '',
    coverNote: '',
  });
  const [leaveError, setLeaveError] = useState('');
  const [submittingLeave, setSubmittingLeave] = useState(false);

  // Transfer Form
  const [transferForm, setTransferForm] = useState({
    studentId: '',
    currentBatchId: '',
    requestedBatchId: '',
    reason: '',
    requestedDate: todayISO(),
  });
  const [studentSearch, setStudentSearch] = useState('');
  const [transferError, setTransferError] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch('/api/trainer/requests');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load requests (HTTP ${res.status})`);
      }
      setLeaveRequests(Array.isArray(json.leaveRequests) ? json.leaveRequests : []);
      setTransferRequests(Array.isArray(json.transferRequests) ? json.transferRequests : []);
      setLeaveBalance(typeof json.leaveBalance === 'number' ? json.leaveBalance : 12);
      setMyBatches(Array.isArray(json.myBatches) ? json.myBatches : []);
      setMyStudents(Array.isArray(json.myStudents) ? json.myStudents : []);
      setAvailableBatches(Array.isArray(json.availableBatches) ? json.availableBatches : []);
    } catch (err) {
      setLoadError(err.message || 'Unable to load requests right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Summary counts
  const pendingLeaves = useMemo(
    () => leaveRequests.filter((r) => r.status === 'Pending').length,
    [leaveRequests]
  );
  const pendingTransfers = useMemo(
    () => transferRequests.filter((r) => r.approvalStatus === 'Pending').length,
    [transferRequests]
  );
  const approvedThisYear = useMemo(() => {
    const year = new Date().getFullYear();
    return (
      leaveRequests.filter(
        (r) =>
          r.status === 'Approved' &&
          new Date(r.appliedOn || r.createdAt || Date.now()).getFullYear() === year
      ).length +
      transferRequests.filter(
        (r) =>
          r.approvalStatus === 'Approved' &&
          new Date(r.requestedDate || r.createdAt || Date.now()).getFullYear() === year
      ).length
    );
  }, [leaveRequests, transferRequests]);

  const totalPending = pendingLeaves + pendingTransfers;

  // Auto-calculated days for leave
  const totalLeaveDays = useMemo(
    () => calculateDays(leaveForm.startDate, leaveForm.endDate),
    [leaveForm.startDate, leaveForm.endDate]
  );

  // Selected student auto-fill current batch
  const selectedStudent = useMemo(
    () => myStudents.find((s) => String(s.id) === String(transferForm.studentId)),
    [myStudents, transferForm.studentId]
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return myStudents;
    return myStudents.filter(
      (s) =>
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.batchName || s.currentBatch || '').toLowerCase().includes(q)
    );
  }, [myStudents, studentSearch]);

  // Handlers: Leave
  const handleOpenLeaveModal = () => {
    setLeaveForm({
      leaveType: 'Casual',
      startDate: todayISO(),
      endDate: todayISO(),
      reason: '',
      affectedScope: 'All',
      affectedBatchIds: [],
      unavailabilityDetails: '',
      coverNote: '',
    });
    setLeaveError('');
    setShowLeaveModal(true);
  };

  const handleSubmitLeave = async (e) => {
    e.preventDefault();
    setLeaveError('');

    if (!leaveForm.startDate || !leaveForm.endDate) {
      setLeaveError('Please select both start and end dates.');
      return;
    }
    if (totalLeaveDays <= 0) {
      setLeaveError('End date must be on or after start date.');
      return;
    }
    if (!leaveForm.reason.trim()) {
      setLeaveError('Reason is required.');
      return;
    }
    if (totalLeaveDays > leaveBalance) {
      setLeaveError(`Requested days (${totalLeaveDays}) exceed available balance (${leaveBalance}).`);
      return;
    }

    if (leaveForm.affectedScope === 'Specific') {
      const hasBatches = Array.isArray(leaveForm.affectedBatchIds) && leaveForm.affectedBatchIds.length > 0;
      const hasDetails = Boolean(leaveForm.unavailabilityDetails.trim());
      if (!hasBatches && !hasDetails) {
        setLeaveError('Select at least one affected batch or enter partial unavailability details.');
        return;
      }
    }

    setSubmittingLeave(true);
    try {
      const selectedBatchNames = myBatches
        .filter((b) => leaveForm.affectedBatchIds.includes(Number(b.id)))
        .map((b) => b.name);

      const res = await apiFetch('/api/trainer/requests/leave', {
        method: 'POST',
        body: JSON.stringify({
          leaveType: leaveForm.leaveType,
          startDate: leaveForm.startDate,
          endDate: leaveForm.endDate,
          totalDays: totalLeaveDays,
          reason: leaveForm.reason.trim(),
          affectedScope: leaveForm.affectedScope,
          affectedBatchIds: leaveForm.affectedScope === 'Specific' ? leaveForm.affectedBatchIds : [],
          affectedBatchNames: leaveForm.affectedScope === 'Specific' ? selectedBatchNames : [],
          unavailabilityDetails:
            leaveForm.affectedScope === 'Specific' ? leaveForm.unavailabilityDetails.trim() : '',
          coverNote: leaveForm.coverNote.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setLeaveError(json?.error || 'Failed to submit leave request.');
        return;
      }

      const created = json.request || json.leaveRequest;
      if (created) {
        setLeaveRequests((prev) => [created, ...prev]);
      } else {
        await loadAll();
      }
      setShowLeaveModal(false);
      showToast('Leave request submitted (Pending Admin approval)', 'success');
    } catch {
      setLeaveError('Network error while submitting leave request.');
    } finally {
      setSubmittingLeave(false);
    }
  };

  // Handlers: Batch Transfer
  const handleOpenTransferModal = () => {
    setTransferForm({
      studentId: '',
      currentBatchId: '',
      requestedBatchId: '',
      reason: '',
      requestedDate: todayISO(),
    });
    setStudentSearch('');
    setTransferError('');
    setShowTransferModal(true);
  };

  const handleStudentSelect = (studentId) => {
    const stu = myStudents.find((s) => String(s.id) === String(studentId));
    setTransferForm((prev) => ({
      ...prev,
      studentId,
      currentBatchId: stu?.batchId || stu?.currentBatchId || '',
    }));
  };

  const handleSubmitTransfer = async (e) => {
    e.preventDefault();
    setTransferError('');

    if (!transferForm.studentId) {
      setTransferError('Please select a student.');
      return;
    }
    if (!transferForm.currentBatchId) {
      setTransferError('Current batch could not be determined for this student.');
      return;
    }
    if (!transferForm.requestedBatchId) {
      setTransferError('Please select a requested batch.');
      return;
    }
    if (String(transferForm.requestedBatchId) === String(transferForm.currentBatchId)) {
      setTransferError('Requested batch must be different from the current batch.');
      return;
    }
    if (!transferForm.reason.trim()) {
      setTransferError('Reason is required.');
      return;
    }

    setSubmittingTransfer(true);
    try {
      const res = await apiFetch('/api/trainer/requests/batch-transfer', {
        method: 'POST',
        body: JSON.stringify({
          studentId: transferForm.studentId,
          currentBatchId: transferForm.currentBatchId,
          requestedBatchId: transferForm.requestedBatchId,
          reason: transferForm.reason.trim(),
          requestedDate: transferForm.requestedDate || todayISO(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setTransferError(json?.error || 'Failed to submit batch transfer request.');
        return;
      }

      const created = json.request || json.transferRequest;
      if (created) {
        setTransferRequests((prev) => [created, ...prev]);
      } else {
        await loadAll();
      }
      setShowTransferModal(false);
      showToast('Batch transfer request submitted to Admin/Coordinator', 'success');
    } catch {
      setTransferError('Network error while submitting transfer request.');
    } finally {
      setSubmittingTransfer(false);
    }
  };

  // Cancel Request (only if Pending)
  const handleCancelLeave = async (id) => {
    if (!window.confirm('Cancel this pending leave request?')) return;
    try {
      const res = await apiFetch(`/api/trainer/requests/leave/${id}/cancel`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not cancel leave request.', 'error');
        return;
      }
      setLeaveRequests((prev) =>
        prev.map((r) => (String(r.id) === String(id) ? { ...r, status: 'Cancelled' } : r))
      );
      showToast('Leave request cancelled', 'success');
    } catch {
      showToast('Network error while cancelling request.', 'error');
    }
  };

  const handleCancelTransfer = async (id) => {
    if (!window.confirm('Cancel this pending batch transfer request?')) return;
    try {
      const res = await apiFetch(`/api/trainer/requests/batch-transfer/${id}/cancel`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Could not cancel transfer request.', 'error');
        return;
      }
      setTransferRequests((prev) =>
        prev.map((r) =>
          String(r.id) === String(id) ? { ...r, approvalStatus: 'Cancelled' } : r
        )
      );
      showToast('Batch transfer request cancelled', 'success');
    } catch {
      showToast('Network error while cancelling request.', 'error');
    }
  };

  const currentBatchLabel =
    myBatches.find((b) => String(b.id) === String(transferForm.currentBatchId))?.name ||
    selectedStudent?.batchName ||
    selectedStudent?.currentBatch ||
    '';

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto relative">
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-2.5 ${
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
          <button type="button" onClick={() => setToast(null)} className="ml-1 opacity-80 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Requests
            </h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
              Faculty
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Apply for leave and raise batch transfer requests for your assigned students.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleOpenLeaveModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold shadow-2xs transition-colors"
          >
            <Plus className="w-4 h-4 text-[#4F46E5]" />
            <span>Apply for Leave</span>
          </button>
          <button
            type="button"
            onClick={handleOpenTransferModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Batch Transfer Request</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Top Summary Cards (4) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Leave Balance
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              {leaveBalance} <span className="text-xs font-bold text-slate-500">Days Available</span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 text-[#4F46E5] flex items-center justify-center">
            <CalendarDays className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Pending Requests
            </p>
            <p className="text-2xl font-black text-amber-600 mt-1">{totalPending}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Approved This Year
            </p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{approvedThisYear}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Batch Transfer Requests
            </p>
            <p className="text-2xl font-black text-[#4F46E5] mt-1">
              {pendingTransfers}{' '}
              <span className="text-xs font-bold text-slate-500">Pending</span>
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 text-[#4F46E5] flex items-center justify-center">
            <ArrowLeftRight className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-1.5 shadow-2xs flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('leave')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            activeTab === 'leave'
              ? 'bg-[#4F46E5] text-white shadow-2xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <CalendarDays className="w-3.5 h-3.5" />
          <span>Leave Requests ({leaveRequests.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('transfer')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            activeTab === 'transfer'
              ? 'bg-[#4F46E5] text-white shadow-2xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
          <span>Batch Transfer Requests ({transferRequests.length})</span>
        </button>
      </div>

      {/* TAB 1: Leave Requests */}
      {activeTab === 'leave' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">My Leave Requests</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pending requests notify Admin/Director. Approved leaves trigger an email confirmation.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading leave requests...</div>
          ) : leaveRequests.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CalendarDays className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No leave requests yet</p>
              <p className="text-xs text-slate-400">
                Click “Apply for Leave” to submit a request for Admin approval.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="px-4 py-3 font-bold">Leave Type</th>
                    <th className="px-4 py-3 font-bold">From – To Date</th>
                    <th className="px-4 py-3 font-bold">Total Days</th>
                    <th className="px-4 py-3 font-bold">Reason</th>
                    <th className="px-4 py-3 font-bold">Applied On</th>
                    <th className="px-4 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leaveRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-slate-900">{req.leaveType}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {formatDate(req.startDate)} – {formatDate(req.endDate)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{req.totalDays}</td>
                      <td className="px-4 py-3 text-slate-600 max-w-[220px] truncate" title={req.reason}>
                        {req.reason}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{formatDate(req.appliedOn)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            STATUS_STYLES[req.status] || STATUS_STYLES.Pending
                          }`}
                        >
                          {req.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingItem({ type: 'leave', data: req })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          {req.status === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => handleCancelLeave(req.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Cancel</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Batch Transfer Requests */}
      {activeTab === 'transfer' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Batch Transfer Requests</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Trainers cannot directly move students between batches. Requests are reviewed by Admin / Academic Coordinator.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading transfer requests...</div>
          ) : transferRequests.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <ArrowLeftRight className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No batch transfer requests yet</p>
              <p className="text-xs text-slate-400">
                Click “New Batch Transfer Request” to request a student batch change.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="px-4 py-3 font-bold">Student Name</th>
                    <th className="px-4 py-3 font-bold">Current Batch</th>
                    <th className="px-4 py-3 font-bold">Requested Batch</th>
                    <th className="px-4 py-3 font-bold">Reason</th>
                    <th className="px-4 py-3 font-bold">Requested Date</th>
                    <th className="px-4 py-3 font-bold">Approval Status</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transferRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-slate-900">{req.studentName}</td>
                      <td className="px-4 py-3 text-slate-700">{req.currentBatchName}</td>
                      <td className="px-4 py-3 font-semibold text-[#4F46E5]">
                        {req.requestedBatchName}
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-[200px] truncate" title={req.reason}>
                        {req.reason}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{formatDate(req.requestedDate)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            STATUS_STYLES[req.approvalStatus] || STATUS_STYLES.Pending
                          }`}
                        >
                          {req.approvalStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingItem({ type: 'transfer', data: req })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          {req.approvalStatus === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => handleCancelTransfer(req.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Cancel</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL: Apply for Leave */}
      {showLeaveModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Apply for Leave</h3>
                <p className="text-xs text-slate-500">
                  Submits a Pending request to Admin/Director for approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitLeave} className="p-6 space-y-4 text-xs">
              {leaveError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{leaveError}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Leave Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={leaveForm.leaveType}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {LEAVE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Start Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveForm.startDate}
                    onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    End Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    min={leaveForm.startDate}
                    value={leaveForm.endDate}
                    onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between">
                <span className="font-bold text-indigo-900">Auto-Calculated Total Days</span>
                <span className="text-sm font-black text-[#4F46E5]">
                  {totalLeaveDays} {totalLeaveDays === 1 ? 'Day' : 'Days'}
                </span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Reason <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  placeholder="Briefly explain the reason for leave..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-2">
                <label className="block font-semibold text-slate-700">
                  Which batches are affected? <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setLeaveForm({
                        ...leaveForm,
                        affectedScope: 'All',
                        affectedBatchIds: [],
                        unavailabilityDetails: '',
                      })
                    }
                    className={`text-left px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                      leaveForm.affectedScope === 'All'
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-800 ring-2 ring-indigo-500/15'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-[#4F46E5]" />
                      <span>All Batches (Full Day)</span>
                    </div>
                    <p className="text-[11px] font-normal text-slate-500 mt-1">
                      All your assigned batches are affected for the full selected dates.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLeaveForm({ ...leaveForm, affectedScope: 'Specific' })}
                    className={`text-left px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                      leaveForm.affectedScope === 'Specific'
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-800 ring-2 ring-indigo-500/15'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-[#4F46E5]" />
                      <span>Particular Batches / Partial</span>
                    </div>
                    <p className="text-[11px] font-normal text-slate-500 mt-1">
                      Select only specific batches or partial days/time slots affected.
                    </p>
                  </button>
                </div>
              </div>

              {leaveForm.affectedScope === 'Specific' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Select affected batch(es)
                    </label>
                    {myBatches.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic">No batches assigned to you.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {myBatches.map((b) => {
                          const bid = Number(b.id);
                          const checked = leaveForm.affectedBatchIds.includes(bid);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                setLeaveForm((prev) => ({
                                  ...prev,
                                  affectedBatchIds: checked
                                    ? prev.affectedBatchIds.filter((id) => id !== bid)
                                    : [...prev.affectedBatchIds, bid],
                                }));
                              }}
                              className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-colors ${
                                checked
                                  ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {b.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Unavailable days / time slots details
                    </label>
                    <input
                      type="text"
                      value={leaveForm.unavailabilityDetails}
                      onChange={(e) =>
                        setLeaveForm({ ...leaveForm, unavailabilityDetails: e.target.value })
                      }
                      placeholder="e.g. Unavailable 2:00 PM–5:00 PM on 22 Dec, or only FSWD Morning Batch on first day"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Optional if batches selected, but helpful when partial day/time unavailability applies.
                    </p>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Cover Note (Optional)
                </label>
                <input
                  type="text"
                  value={leaveForm.coverNote}
                  onChange={(e) => setLeaveForm({ ...leaveForm, coverNote: e.target.value })}
                  placeholder="e.g. Substitute faculty arranged"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLeaveModal(false)}
                  disabled={submittingLeave}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingLeave}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white font-bold shadow-xs disabled:opacity-60"
                >
                  {submittingLeave ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{submittingLeave ? 'Submitting...' : 'Submit Leave Request'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: New Batch Transfer Request */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">New Batch Transfer Request</h3>
                <p className="text-xs text-slate-500">
                  Notifies Admin / Academic Coordinator for approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitTransfer} className="p-6 space-y-4 text-xs">
              {transferError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{transferError}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Student Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search assigned students..."
                    className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                  />
                </div>
                <select
                  required
                  value={transferForm.studentId}
                  onChange={(e) => handleStudentSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Select student...</option>
                  {filteredStudents.map((stu) => (
                    <option key={stu.id} value={stu.id}>
                      {stu.name} ({stu.batchName || stu.currentBatch || 'No Batch'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Current Batch (Auto-filled)
                </label>
                <input
                  type="text"
                  readOnly
                  value={currentBatchLabel || 'Select a student first'}
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-600 font-semibold cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Requested Batch <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={transferForm.requestedBatchId}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, requestedBatchId: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Select available active batch...</option>
                  {availableBatches
                    .filter((b) => String(b.id) !== String(transferForm.currentBatchId))
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.course ? `— ${b.course}` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Reason <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={transferForm.reason}
                  onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })}
                  placeholder="Explain why this student needs a batch transfer..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Requested Date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={transferForm.requestedDate}
                  onChange={(e) =>
                    setTransferForm({ ...transferForm, requestedDate: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  disabled={submittingTransfer}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTransfer}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white font-bold shadow-xs disabled:opacity-60"
                >
                  {submittingTransfer ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ArrowLeftRight className="w-4 h-4" />
                  )}
                  <span>{submittingTransfer ? 'Submitting...' : 'Submit Transfer Request'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: View Request Details */}
      {viewingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {viewingItem.type === 'leave' ? 'Leave Request Details' : 'Batch Transfer Request Details'}
              </h3>
              <button
                type="button"
                onClick={() => setViewingItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              {viewingItem.type === 'leave' ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Leave Type</span>
                    <span className="font-bold text-slate-900">{viewingItem.data.leaveType}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Dates</span>
                    <span className="font-semibold text-slate-800">
                      {formatDate(viewingItem.data.startDate)} – {formatDate(viewingItem.data.endDate)} ({viewingItem.data.totalDays} days)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Applied On</span>
                    <span className="text-slate-700">{formatDate(viewingItem.data.appliedOn)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400 font-bold uppercase">Status</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        STATUS_STYLES[viewingItem.data.status] || STATUS_STYLES.Pending
                      }`}
                    >
                      {viewingItem.data.status}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <span className="text-slate-400 font-bold uppercase block mb-1">Reason</span>
                    <p className="text-slate-800 leading-relaxed">{viewingItem.data.reason}</p>
                  </div>
                                    <div className="pt-2 border-t border-slate-100">
                    <span className="text-slate-400 font-bold uppercase block mb-1">
                      Affected Batches
                    </span>
                    {viewingItem.data.affectedScope === 'Specific' ? (
                      <div className="space-y-1.5">
                        <p className="font-semibold text-slate-800">Particular Batches / Partial</p>
                        {Array.isArray(viewingItem.data.affectedBatchNames) &&
                          viewingItem.data.affectedBatchNames.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {viewingItem.data.affectedBatchNames.map((bn) => (
                                <span
                                  key={bn}
                                  className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]"
                                >
                                  {bn}
                                </span>
                              ))}
                            </div>
                          )}
                        {viewingItem.data.unavailabilityDetails && (
                          <p className="text-slate-700">
                            {viewingItem.data.unavailabilityDetails}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-slate-700 font-semibold">All Batches (Full Day)</p>
                    )}
                  </div>
                  {viewingItem.data.coverNote && (
                    <div>
                      <span className="text-slate-400 font-bold uppercase block mb-1">Cover Note</span>
                      <p className="text-slate-700">{viewingItem.data.coverNote}</p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Student</span>
                    <span className="font-bold text-slate-900">{viewingItem.data.studentName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Current Batch</span>
                    <span className="text-slate-700">{viewingItem.data.currentBatchName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Requested Batch</span>
                    <span className="font-bold text-[#4F46E5]">{viewingItem.data.requestedBatchName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-bold uppercase">Requested Date</span>
                    <span className="text-slate-700">{formatDate(viewingItem.data.requestedDate)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400 font-bold uppercase">Approval Status</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        STATUS_STYLES[viewingItem.data.approvalStatus] || STATUS_STYLES.Pending
                      }`}
                    >
                      {viewingItem.data.approvalStatus}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <span className="text-slate-400 font-bold uppercase block mb-1">Reason</span>
                    <p className="text-slate-800 leading-relaxed">{viewingItem.data.reason}</p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}