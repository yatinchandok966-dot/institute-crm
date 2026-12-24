import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
  X,
  Loader2,
  ArrowLeftRight,
  UserCog,
  RefreshCw,
  Search,
  Award,
  MessageSquareText,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const STATUS_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  'Under Review': 'bg-blue-50 text-blue-700 border-blue-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

function formatDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime())
    ? String(d)
    : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const PROFILE_CHANGE_LABELS = {
  name: 'Name',
  phone: 'Phone',
  alternatePhone: 'Alternate Phone',
  email: 'Email',
  address: 'Address',
  bio: 'Bio',
  skills: 'Expertise',
  photoUrl: 'Profile Photo',
};

function formatProfileChangeValue(field, value) {
  if (field === 'photoUrl') return value ? 'Updated' : 'Removed';
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'Cleared';
  return String(value || 'Cleared');
}

export default function AdminRequestsModule({ currentUser, onRefresh, focusedRecord = null }) {
  const [activeTab, setActiveTab] = useState('transfer'); // transfer | profile
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [transferRequests, setTransferRequests] = useState([]);
  const [profileRequests, setProfileRequests] = useState([]);
  const [certificateRequests, setCertificateRequests] = useState([]);
  const [studentRequests, setStudentRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [viewing, setViewing] = useState(null); // { type, data }
  const [processingId, setProcessingId] = useState(null);
  const [adminNote, setAdminNote] = useState('');
  const [studentNextStatus, setStudentNextStatus] = useState('Under Review');
  const [studentRemarks, setStudentRemarks] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast((p) => (p?.message === message ? null : p)), 3500);
  }, []);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, certRes, stuReqRes] = await Promise.all([
        apiFetch('/api/trainer/admin/requests'),
        apiFetch('/api/admin-certificates/requests').catch(() => null),
        apiFetch('/api/admin-student-requests').catch(() => null),
      ]);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load requests (HTTP ${res.status})`);
      }
      setLeaveRequests(json.leaveRequests || []);
      setTransferRequests(json.transferRequests || []);
      setProfileRequests(json.profileRequests || []);

      if (certRes && certRes.ok) {
        const certJson = await certRes.json().catch(() => null);
        if (certJson?.success) {
          setCertificateRequests(certJson.data || []);
        }
      }
      if (stuReqRes && stuReqRes.ok) {
        const stuJson = await stuReqRes.json().catch(() => null);
        if (stuJson?.success) {
          setStudentRequests(stuJson.data || []);
        }
      }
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
    if (!focusedRecord?.ts) return;
    if (focusedRecord.tab === 'transfer' || focusedRecord.tab === 'profile') {
      setActiveTab(focusedRecord.tab);
    }
    loadRequests();
  }, [focusedRecord, loadRequests]);

  const pendingLeaveCount = useMemo(
    () => leaveRequests.filter((r) => r.status === 'Pending').length,
    [leaveRequests]
  );
  const pendingTransferCount = useMemo(
    () => transferRequests.filter((r) => r.approvalStatus === 'Pending').length,
    [transferRequests]
  );
  const pendingProfileCount = useMemo(
    () => profileRequests.filter((r) => r.status === 'Pending').length,
    [profileRequests]
  );
  const pendingCertificateCount = useMemo(
    () => certificateRequests.filter((r) => r.status === 'Pending').length,
    [certificateRequests]
  );
  const pendingStudentReqCount = useMemo(
    () => studentRequests.filter((r) => ['Pending', 'Under Review'].includes(r.status)).length,
    [studentRequests]
  );

  const filterList = (list, keys) => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) =>
      keys.some((k) => String(item?.[k] || '').toLowerCase().includes(q))
    );
  };

  const handleAction = async (type, id, action) => {
    setProcessingId(`${type}-${id}-${action}`);
    try {
      const endpoint =
        type === 'leave'
          ? `/api/trainer/admin/requests/leave/${id}/${action}`
          : type === 'transfer'
          ? `/api/trainer/admin/requests/batch-transfer/${id}/${action}`
          : type === 'certificate'
          ? `/api/admin-certificates/requests/${id}/${action}`
          : `/api/trainer/admin/requests/profile/${id}/${action}`;

      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ adminNote: adminNote.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Action failed', 'error');
        return;
      }
      if (type === 'transfer' && action === 'approve') {
        const enr = Number(json?.batchUpdate?.enrollmentsUpdated || 0);
        const stu = Number(json?.batchUpdate?.studentsUpdated || 0);
        const adm = Number(json?.batchUpdate?.admissionsUpdated || 0);

        if (enr + stu > 0 && adm > 0) {
          showToast('Batch transfer approved — Student & Admissions batch updated', 'success');
        } else if (enr + stu > 0 && adm === 0) {
          showToast(
            'Student batch updated, but no matching Admissions row was updated. Check student admission link.',
            'error'
          );
        } else {
          showToast('Transfer approved, but student batch was not updated.', 'error');
        }
      } else {
        showToast(
          `${
            type === 'profile'
              ? 'Profile request'
              : type === 'leave'
              ? 'Leave request'
              : type === 'certificate'
              ? 'Certificate request'
              : 'Transfer request'
          } ${action === 'approve' ? 'approved' : 'rejected'}`,
          'success'
        );
      }
      setViewing(null);
      setAdminNote('');
      await loadRequests();
      if (typeof onRefresh === 'function') {
        onRefresh();
      }
    } catch {
      showToast('Network error while updating request', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleStudentRequestStatusUpdate = async (id) => {
    setProcessingId(`student-${id}`);
    try {
      const res = await apiFetch(`/api/admin-student-requests/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: studentNextStatus,
          adminResponse: adminNote.trim(),
          adminRemarks: studentRemarks.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        showToast(json?.error || 'Failed to update student request', 'error');
        return;
      }
      showToast(`Student request updated to ${studentNextStatus}`, 'success');
      setViewing(null);
      setAdminNote('');
      setStudentRemarks('');
      await loadRequests();
      if (typeof onRefresh === 'function') onRefresh();
    } catch {
      showToast('Network error while updating student request', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto relative">
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-600 border-rose-700 text-white'
              : 'bg-emerald-600 border-emerald-700 text-white'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>{toast.message}</span>
          <button onClick={() => setToast(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Requests & Approvals</h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
              Admin
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Review student batch transfer requests, trainer profile update requests, and student panel requests.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRequests}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#4F46E5]" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Pending Batch Transfers</p>
            <p className="text-2xl font-black text-[#4F46E5] mt-1">{pendingTransferCount}</p>
          </div>
          <ArrowLeftRight className="w-6 h-6 text-[#4F46E5]" />
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Pending Profile Updates</p>
            <p className="text-2xl font-black text-indigo-600 mt-1">{pendingProfileCount}</p>
          </div>
          <UserCog className="w-6 h-6 text-indigo-500" />
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Pending Certificates</p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{pendingCertificateCount}</p>
          </div>
          <Award className="w-6 h-6 text-emerald-500" />
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Open Student Requests</p>
            <p className="text-2xl font-black text-blue-600 mt-1">{pendingStudentReqCount}</p>
          </div>
          <MessageSquareText className="w-6 h-6 text-blue-500" />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-2 shadow-2xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {[
            { id: 'transfer', label: `Batch Transfer (${transferRequests.length})` },
            { id: 'profile', label: `Profile Updates (${profileRequests.length})` },
            { id: 'certificate', label: `Certificates (${certificateRequests.length})` },
            { id: 'student', label: `Student Requests (${studentRequests.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2 rounded-lg text-xs font-bold ${
                activeTab === t.id
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search trainer, student..."
            className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading requests...</div>
        ) : activeTab === 'leave' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Trainer</th>
                  <th className="px-4 py-3">Leave Type</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Days</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filterList(leaveRequests, ['trainerName', 'leaveType', 'reason', 'status']).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-900">{r.trainerName || `Trainer #${r.trainerId}`}</td>
                    <td className="px-4 py-3">{r.leaveType}</td>
                    <td className="px-4 py-3">{formatDate(r.startDate)} – {formatDate(r.endDate)}</td>
                    <td className="px-4 py-3 font-bold">{r.totalDays}</td>
                    <td className="px-4 py-3 max-w-[220px] truncate">{r.reason}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_STYLES[r.status] || STATUS_STYLES.Pending}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => { setViewing({ type: 'leave', data: r }); setAdminNote(''); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
                {leaveRequests.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No leave requests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'transfer' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Trainer</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Current Batch</th>
                  <th className="px-4 py-3">Requested Batch</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filterList(transferRequests, ['trainerName', 'studentName', 'currentBatchName', 'requestedBatchName', 'approvalStatus']).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold">{r.trainerName || `Trainer #${r.trainerId}`}</td>
                    <td className="px-4 py-3 font-semibold">{r.studentName}</td>
                    <td className="px-4 py-3">{r.currentBatchName || '—'}</td>
                    <td className="px-4 py-3 text-[#4F46E5] font-semibold">{r.requestedBatchName}</td>
                    <td className="px-4 py-3 max-w-[200px] truncate">{r.reason}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_STYLES[r.approvalStatus] || STATUS_STYLES.Pending}`}>
                        {r.approvalStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => { setViewing({ type: 'transfer', data: r }); setAdminNote(''); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
                {transferRequests.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No batch transfer requests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'certificate' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Course</th>
                  <th className="px-4 py-3">Certificate Type</th>
                  <th className="px-4 py-3">Requested</th>
                  <th className="px-4 py-3">Certificate ID</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filterList(certificateRequests, ['studentName', 'studentCode', 'courseName', 'certificateType', 'certificateCode', 'status']).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {r.studentName}
                      {r.studentCode && <span className="text-slate-400 font-normal ml-1">({r.studentCode})</span>}
                    </td>
                    <td className="px-4 py-3">{r.courseName}</td>
                    <td className="px-4 py-3">{r.certificateType}</td>
                    <td className="px-4 py-3">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-indigo-700">{r.certificateCode || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_STYLES[r.status] || STATUS_STYLES.Pending}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => { setViewing({ type: 'certificate', data: r }); setAdminNote(''); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
                {certificateRequests.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No certificate requests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'student' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Request ID</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filterList(studentRequests, ['requestCode', 'studentName', 'studentCode', 'category', 'subject', 'status']).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-[11px] font-bold text-[#4F46E5]">{r.requestCode}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {r.studentName}
                      {r.studentCode && <span className="text-slate-400 font-normal ml-1">({r.studentCode})</span>}
                    </td>
                    <td className="px-4 py-3">{r.category}</td>
                    <td className="px-4 py-3 max-w-[220px] truncate">{r.subject}</td>
                    <td className="px-4 py-3">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_STYLES[r.status] || STATUS_STYLES.Pending}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          setViewing({ type: 'student', data: r });
                          setStudentNextStatus(r.status === 'Pending' ? 'Under Review' : r.status);
                          setAdminNote(r.adminResponse || '');
                          setStudentRemarks(r.adminRemarks || '');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold"
                      >
                        <Eye className="w-3.5 h-3.5" /> Manage
                      </button>
                    </td>
                  </tr>
                ))}
                {studentRequests.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No student requests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Trainer</th>
                  <th className="px-4 py-3">Requested Fields</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filterList(profileRequests, ['trainerName', 'trainerEmail', 'status']).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold">{r.trainerName} <span className="text-slate-400 font-normal">({r.trainerEmail})</span></td>
                    <td className="px-4 py-3">
                      <div>
                        {Object.keys(r.payload || {})
                          .filter((field) => field !== 'reason')
                          .map((field) => PROFILE_CHANGE_LABELS[field] || field)
                          .join(', ') || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        <span>Reason: </span>
                        <span
                          className="inline-block max-w-[220px] truncate align-bottom"
                          title={r.payload?.reason || 'Not provided'}
                        >
                          {r.payload?.reason || 'Not provided'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_STYLES[r.status] || STATUS_STYLES.Pending}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => { setViewing({ type: 'profile', data: r }); setAdminNote(''); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
                {profileRequests.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No profile update requests.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viewing && createPortal(
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {viewing.type === 'leave'
                  ? 'Leave Request Details'
                  : viewing.type === 'transfer'
                  ? 'Batch Transfer Request Details'
                  : 'Profile Update Request Details'}
              </h3>
              <button onClick={() => setViewing(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              {viewing.type === 'leave' && (
                <>
                  <p><b>Trainer:</b> {viewing.data.trainerName}</p>
                  <p><b>Leave Type:</b> {viewing.data.leaveType}</p>
                  <p><b>Dates:</b> {formatDate(viewing.data.startDate)} – {formatDate(viewing.data.endDate)} ({viewing.data.totalDays} days)</p>
                  <div>
                    <p className="font-bold text-slate-700 mb-1">Affected Batches:</p>
                    {viewing.data.affectedScope === 'Specific' ? (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                        <p className="font-semibold text-slate-800">Particular Batches / Partial</p>
                        {Array.isArray(viewing.data.affectedBatchNames) &&
                          viewing.data.affectedBatchNames.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {viewing.data.affectedBatchNames.map((bn) => (
                              <span
                                key={bn}
                                className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]"
                              >
                                {bn}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-slate-500 italic">No specific batch selected</p>
                        )}
                        {viewing.data.unavailabilityDetails && (
                          <p className="text-slate-700">
                            <b>Partial details:</b> {viewing.data.unavailabilityDetails}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-slate-800 font-semibold">All Batches (Full Day)</p>
                    )}
                  </div>
                  <p><b>Reason:</b> {viewing.data.reason}</p>
                  {viewing.data.coverNote && <p><b>Cover Note:</b> {viewing.data.coverNote}</p>}
                  <p><b>Status:</b> {viewing.data.status}</p>
                </>
              )}
              {viewing.type === 'transfer' && (
                <>
                  <p><b>Trainer:</b> {viewing.data.trainerName}</p>
                  <p><b>Student:</b> {viewing.data.studentName}</p>
                  <p><b>Current Batch:</b> {viewing.data.currentBatchName}</p>
                  <p><b>Requested Batch:</b> {viewing.data.requestedBatchName}</p>
                  <p><b>Reason:</b> {viewing.data.reason}</p>
                  <p><b>Status:</b> {viewing.data.approvalStatus}</p>
                </>
              )}
              {viewing.type === 'profile' && (
                <>
                  <p><b>Trainer:</b> {viewing.data.trainerName} ({viewing.data.trainerEmail})</p>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <p className="font-bold text-amber-900 mb-1">Reason for request</p>
                    <p className="text-amber-900 whitespace-pre-wrap">
                      {viewing.data.payload?.reason || 'No reason provided.'}
                    </p>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                    {Object.entries(viewing.data.payload || {})
                      .filter(([field]) => field !== 'reason')
                      .map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <span className="font-bold text-slate-500">{PROFILE_CHANGE_LABELS[k] || k}</span>
                        <span className="text-slate-800 break-all text-right">
                          {formatProfileChangeValue(k, v)}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {viewing.type === 'certificate' && (
                <>
                  <p><b>Student:</b> {viewing.data.studentName} {viewing.data.studentCode ? `(${viewing.data.studentCode})` : ''}</p>
                  {viewing.data.studentEmail && <p><b>Email:</b> {viewing.data.studentEmail}</p>}
                  <p><b>Course:</b> {viewing.data.courseName}</p>
                  <p><b>Certificate Type:</b> {viewing.data.certificateType}</p>
                  <p><b>Requested On:</b> {formatDate(viewing.data.createdAt)}</p>
                  {viewing.data.remarks && <p><b>Student Remarks:</b> {viewing.data.remarks}</p>}
                  <p><b>Status:</b> {viewing.data.status}</p>
                  {viewing.data.certificateCode && (
                    <p><b>Certificate ID:</b> <span className="font-mono text-indigo-700">{viewing.data.certificateCode}</span></p>
                  )}
                  {viewing.data.adminResponse && (
                    <p><b>Admin Response:</b> {viewing.data.adminResponse}</p>
                  )}
                </>
              )}
              {viewing.type === 'student' && (
                <>
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p><b>Request ID:</b> <span className="font-mono text-[#4F46E5]">{viewing.data.requestCode}</span></p>
                    <p><b>Category:</b> {viewing.data.category}</p>
                    <p><b>Student:</b> {viewing.data.studentName} {viewing.data.studentCode ? `(${viewing.data.studentCode})` : ''}</p>
                    <p><b>Submitted:</b> {formatDate(viewing.data.createdAt)}</p>
                  </div>
                  <p><b>Subject:</b> {viewing.data.subject}</p>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 whitespace-pre-wrap">
                    {viewing.data.description}
                  </div>
                  {Array.isArray(viewing.data.attachments) && viewing.data.attachments.length > 0 && (
                    <div>
                      <p className="font-bold text-slate-700 mb-1">Attachments</p>
                      <div className="flex flex-wrap gap-2">
                        {viewing.data.attachments.map((att, idx) => (
                          <a
                            key={idx}
                            href={att.dataUrl}
                            download={att.name}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 text-[#4F46E5] border border-indigo-200 font-semibold hover:bg-indigo-100"
                          >
                            {att.name}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="pt-2 border-t border-slate-100 space-y-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Update Status</label>
                      <select
                        value={studentNextStatus}
                        onChange={(e) => setStudentNextStatus(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                      >
                        {['Pending', 'Under Review', 'Approved', 'Rejected', 'Resolved'].map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Admin Response (sent to student)</label>
                      <textarea
                        rows={2}
                        value={adminNote}
                        onChange={(e) => setAdminNote(e.target.value)}
                        placeholder="Write your official response to the student..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Remarks (optional)</label>
                      <input
                        value={studentRemarks}
                        onChange={(e) => setStudentRemarks(e.target.value)}
                        placeholder="Additional remarks..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        disabled={Boolean(processingId)}
                        onClick={() => handleStudentRequestStatusUpdate(viewing.data.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white font-bold"
                      >
                        {processingId === `student-${viewing.data.id}` ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        Save Status & Notify Student
                      </button>
                    </div>
                  </div>
                </>
              )}

              {viewing.type !== 'student' && (viewing.data.status === 'Pending' || viewing.data.approvalStatus === 'Pending') && (
                <>
                  <div className="pt-2">
                    <label className="block font-bold text-slate-700 mb-1">Admin Note (optional)</label>
                    <textarea
                      rows={2}
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      placeholder="Optional note sent to trainer..."
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={Boolean(processingId)}
                      onClick={() => handleAction(viewing.type, viewing.data.id, 'reject')}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold"
                    >
                      {processingId === `${viewing.type}-${viewing.data.id}-reject` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(processingId)}
                      onClick={() => handleAction(viewing.type, viewing.data.id, 'approve')}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white font-bold"
                    >
                      {processingId === `${viewing.type}-${viewing.data.id}-approve` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Approve
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}