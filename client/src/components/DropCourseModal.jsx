import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  AlertTriangle,
  UserMinus,
  ShieldAlert,
  Calendar,
  Wallet,
  BookOpen,
  Layers,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const WITHDRAWAL_REASONS = [
  'Financial Constraints',
  'Schedule / Timing Conflict',
  'Relocation / Personal Reasons',
  'Health / Medical Emergency',
  'Course Content Mismatch',
  'Job / Placement Secured',
  'Other',
];

const formatINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

export default function DropCourseModal({
  isOpen,
  onClose,
  record,
  currentUser,
  mode = 'drop', // 'drop' | 'history'
  onSuccess,
}) {
  const isDirector = (currentUser?.role || '').toLowerCase() === 'director';
  const enrollmentId = record?.enrollmentId || record?.id;
  const studentName = record?.studentName || record?.name || 'Student';
  const courseName = record?.course || record?.course_name || 'Course';
  const batchName = record?.batch || record?.batch_name || 'Unassigned';
  const totalFee = Number(record?.netFee ?? record?.totalCourseFee ?? record?.feeTotal ?? record?.total_fee ?? 0);
  const paidFee = Number(record?.admissionFeePaid ?? record?.feePaid ?? record?.paid_fee ?? 0);
  const currentDue = Number(record?.feeDue ?? record?.due_fee ?? Math.max(0, totalFee - paidFee));
  const lifecycleStatus = record?.lifecycleStatus || record?.lifecycle_status || 'Active';

  const [withdrawalDate, setWithdrawalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [withdrawalReason, setWithdrawalReason] = useState(WITHDRAWAL_REASONS[0]);
  const [withdrawalRemarks, setWithdrawalRemarks] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [adjustments, setAdjustments] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (!isOpen || !record) return;
    setWithdrawalDate(record.withdrawalDate || record.withdrawal_date || new Date().toISOString().slice(0, 10));
    setWithdrawalReason(record.withdrawalReason || record.withdrawal_reason || WITHDRAWAL_REASONS[0]);
    setWithdrawalRemarks(record.withdrawalRemarks || record.withdrawal_remarks || '');
    setConfirming(false);
    setError(null);

    if (enrollmentId && (mode === 'history' || lifecycleStatus === 'Dropped')) {
      setLoadingHistory(true);
      apiFetch(`/api/enrollments/${enrollmentId}/financial-adjustments`)
        .then((r) => r.json())
        .then((d) => {
          if (d?.success && Array.isArray(d.data)) setAdjustments(d.data);
        })
        .catch(() => null)
        .finally(() => setLoadingHistory(false));
    }
  }, [isOpen, record, enrollmentId, mode, lifecycleStatus]);

  if (!isOpen || !record || !isDirector) return null;

  const isHistoryOnly = mode === 'history' || lifecycleStatus === 'Dropped';

  const handleConfirmDrop = async () => {
    if (!enrollmentId) {
      setError('No enrollment record linked to this admission.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/enrollments/${enrollmentId}/withdraw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          withdrawalDate,
          withdrawalReason,
          withdrawalRemarks,
          idempotencyKey: `dropout-${enrollmentId}-${Date.now()}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to drop course.');
      }
      if (onSuccess) await onSuccess(data.data);
      onClose();
    } catch (err) {
      setError(err?.message || 'Unable to drop course.');
      setConfirming(false);
    } finally {
      setLoading(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-xl my-auto overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
              isHistoryOnly
                ? 'bg-slate-50 text-slate-700 border-slate-200'
                : 'bg-rose-50 text-rose-600 border-rose-200'
            }`}>
              <UserMinus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900">
                {isHistoryOnly ? 'Course Dropout History' : 'Drop Course'}
              </h3>
              <p className="text-xs text-slate-500">
                {studentName} • Enrollment #{enrollmentId || 'N/A'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 p-1.5 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg font-medium flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Course & Batch Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Course</span>
              <p className="font-semibold text-slate-900 flex items-center gap-1 mt-0.5 truncate" title={courseName}>
                <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="truncate">{courseName}</span>
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Batch</span>
              <p className="font-semibold text-slate-900 flex items-center gap-1 mt-0.5 truncate" title={batchName}>
                <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">{batchName}</span>
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Enrollment Status</span>
              <div className="mt-0.5">
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  lifecycleStatus === 'Dropped'
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}>
                  {lifecycleStatus}
                </span>
              </div>
            </div>
          </div>

          {/* Financial Snapshot */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-lg border border-slate-200 bg-white">
              <span className="text-[10px] font-bold uppercase text-slate-400">Original Course Fee</span>
              <p className="text-sm font-bold text-slate-900 mt-0.5">{formatINR(totalFee)}</p>
            </div>
            <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/40">
              <span className="text-[10px] font-bold uppercase text-emerald-700">Paid (Retained)</span>
              <p className="text-sm font-bold text-emerald-700 mt-0.5">{formatINR(paidFee)}</p>
            </div>
            <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/40">
              <span className="text-[10px] font-bold uppercase text-amber-700">
                {isHistoryOnly ? 'Collectible Due' : 'Due (Will Cancel)'}
              </span>
              <p className="text-sm font-bold text-amber-700 mt-0.5">
                {isHistoryOnly ? formatINR(0) : formatINR(currentDue)}
              </p>
            </div>
          </div>

          {!isHistoryOnly && (
            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-lg text-indigo-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed">
                Dropping this course will mark the enrollment as <strong>Dropped</strong>, retain all <strong>{formatINR(paidFee)}</strong> paid receipts, cancel the remaining <strong>{formatINR(currentDue)}</strong> due to ₹0, stop future fee reminders, and release the batch seat.
              </p>
            </div>
          )}

          {/* Withdrawal Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Withdrawal Date</label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="date"
                  disabled={isHistoryOnly}
                  value={withdrawalDate}
                  onChange={(e) => setWithdrawalDate(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 disabled:opacity-70"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Withdrawal Reason</label>
              <select
                disabled={isHistoryOnly}
                value={withdrawalReason}
                onChange={(e) => setWithdrawalReason(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 disabled:opacity-70"
              >
                {WITHDRAWAL_REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Additional Remarks</label>
            <textarea
              rows={2}
              disabled={isHistoryOnly}
              value={withdrawalRemarks}
              onChange={(e) => setWithdrawalRemarks(e.target.value)}
              placeholder="Document remarks for audit history..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 disabled:opacity-70"
            />
          </div>

          {/* Cancelled Dues Audit History */}
          {isHistoryOnly && (
            <div className="pt-2 border-t border-slate-200 space-y-2">
              <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-indigo-600" />
                Cancelled Balance Audit Log
              </h4>
              {loadingHistory ? (
                <p className="text-slate-400">Loading adjustment history...</p>
              ) : adjustments.length === 0 ? (
                <p className="text-slate-400 italic">No cancelled due adjustment recorded (balance was already ₹0).</p>
              ) : (
                <div className="space-y-1.5">
                  {adjustments.map((a) => (
                    <div key={a.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-900">CANCELLED DUE</span>
                        <span className="text-slate-500 ml-2">{a.reference_no}</span>
                        {a.reason && <p className="text-[11px] text-slate-500">{a.reason}</p>}
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-slate-900">{formatINR(a.amount)}</p>
                        <p className="text-[10px] text-slate-400">New Due: {formatINR(a.adjusted_due)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {confirming && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 space-y-1">
              <p className="font-bold">Confirm Course Dropout?</p>
              <p className="text-[11px] text-rose-800">
                This will mark <strong>{studentName}</strong> as <strong>Dropped</strong> from <strong>{courseName}</strong>, retain {formatINR(paidFee)} paid, cancel {formatINR(currentDue)} remaining due, and free their batch seat.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors"
          >
            Close
          </button>

          {!isHistoryOnly && (
            confirming ? (
              <button
                type="button"
                disabled={loading}
                onClick={handleConfirmDrop}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-sm disabled:opacity-50"
              >
                {loading ? 'Processing...' : 'Confirm Dropout'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-sm"
              >
                Drop Course
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
