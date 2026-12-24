import React, { useEffect, useState } from 'react';
import {
  Wallet,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileText,
  Tag,
  Calendar,
  AlertCircle,
  Loader2,
  Lock,
  BookOpen,
  Layers,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function formatCurrency(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN')}`;
}

function formatDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).split('T')[0] || '—';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openPrintableDocument(title, bodyHtml) {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=860,height=720');
  if (!win) return;
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 32px; font-size: 12px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-size: 20px; font-weight: 800; color: #4338ca; }
    .sub { font-size: 11px; color: #64748b; margin-top: 4px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #eef2ff; color: #4338ca; font-weight: 700; font-size: 10px; text-transform: uppercase; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 18px; display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #fff; }
    .kpi-label { font-size: 10px; color: #64748b; text-transform: uppercase; font-weight: 700; }
    .kpi-val { font-size: 16px; font-weight: 800; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; color: #475569; }
    .footer { margin-top: 28px; padding-top: 14px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
    @media print { body { margin: 16px; } }
  </style>
</head>
<body>
  ${bodyHtml}
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export default function StudentFeesModule() {
  const [feeData, setFeeData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadFees = async () => {
      try {
        setLoading(true);
        setError('');
        const res = await apiFetch('/api/student/fees');
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success || !json?.data) {
          throw new Error(json?.error || 'Failed to load fee details');
        }
        if (active) setFeeData(json.data);
      } catch (err) {
        if (active) setError(err.message || 'Unable to load fees and payments.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadFees();
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadReceipt = (tx) => {
    if (!feeData || !tx) return;
    const stu = feeData.student || {};
    const html = `
      <div class="header">
        <div>
          <div class="brand">EduPulse Academy</div>
          <div class="sub">Official Student Payment Receipt</div>
        </div>
        <div style="text-align:right">
          <span class="badge">${escapeHtml(tx.verificationStatus)}</span>
          <div class="sub">Receipt #: <strong>${escapeHtml(tx.receiptNo)}</strong></div>
          <div class="sub">Date: ${escapeHtml(formatDate(tx.paymentDate))}</div>
        </div>
      </div>
      <div class="box">
        <div><strong>Student Name:</strong><br/>${escapeHtml(stu.name)}</div>
        <div><strong>Student ID / Admission #:</strong><br/>${escapeHtml(stu.studentId || 'N/A')} ${stu.admissionNo ? `(${escapeHtml(stu.admissionNo)})` : ''}</div>
        <div><strong>Course:</strong><br/>${escapeHtml(tx.course)}</div>
        <div><strong>Payment Method:</strong><br/>${escapeHtml(tx.paymentMethod)}</div>
      </div>
      <table>
        <thead>
          <tr><th>Description</th><th>Transaction ID</th><th>Amount</th><th>Status</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>Tuition Fee Payment — ${escapeHtml(tx.course)}</td>
            <td>${escapeHtml(tx.transactionId)}</td>
            <td><strong>${escapeHtml(formatCurrency(tx.amount))}</strong></td>
            <td>${escapeHtml(tx.verificationStatus)}</td>
          </tr>
        </tbody>
      </table>
      <div class="footer">
        <div>Received By: <strong>${escapeHtml(tx.receivedBy || 'Finance Desk')}</strong></div>
        <div>Computer generated receipt &bull; EduPulse CRM</div>
      </div>
    `;
    openPrintableDocument(`Receipt-${tx.receiptNo}`, html);
  };

  const handleDownloadFeeStatement = () => {
    if (!feeData) return;
    const stu = feeData.student || {};
    const sum = feeData.summary || {};
    const breakdown = feeData.courseBreakdown || [];
    const txs = feeData.transactions || [];
    const breakdownHtml = breakdown.length
      ? `
      <h3 style="margin:12px 0 6px;">Course-wise Fee Breakdown</h3>
      <table>
        <thead>
          <tr><th>Course</th><th>Batch</th><th>Total Fee</th><th>Discount</th><th>Paid</th><th>Remaining</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${breakdown
            .map(
              (c) => `
            <tr>
              <td><strong>${escapeHtml(c.course)}</strong></td>
              <td>${escapeHtml(c.batch || '—')}</td>
              <td>${escapeHtml(formatCurrency(c.totalFee))}</td>
              <td>${escapeHtml(formatCurrency(c.discount))}</td>
              <td style="color:#047857">${escapeHtml(formatCurrency(c.paidAmount))}</td>
              <td style="color:${c.remainingBalance > 0 ? '#b45309' : '#047857'}"><strong>${escapeHtml(formatCurrency(c.remainingBalance))}</strong></td>
              <td>${escapeHtml(c.feeStatus)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
      : '';
    const rowsHtml = txs.length
      ? txs
          .map(
            (tx) => `
        <tr>
          <td>${escapeHtml(tx.transactionId)}</td>
          <td>${escapeHtml(formatDate(tx.paymentDate))}</td>
          <td>${escapeHtml(tx.course)}</td>
          <td>${escapeHtml(tx.paymentMethod)}</td>
          <td><strong>${escapeHtml(formatCurrency(tx.amount))}</strong></td>
          <td>${escapeHtml(tx.verificationStatus)}</td>
        </tr>`
          )
          .join('')
      : '<tr><td colspan="6" style="text-align:center;color:#64748b;">No payments recorded yet</td></tr>';

    const html = `
      <div class="header">
        <div>
          <div class="brand">EduPulse Academy</div>
          <div class="sub">Complete Student Fee Statement</div>
        </div>
        <div style="text-align:right">
          <span class="badge">FEE LEDGER</span>
          <div class="sub">Generated: ${escapeHtml(formatDate(new Date().toISOString()))}</div>
        </div>
      </div>
      <div class="box">
        <div><strong>Student Name:</strong> ${escapeHtml(stu.name)}</div>
        <div><strong>Student ID:</strong> ${escapeHtml(stu.studentId || 'N/A')}</div>
        <div><strong>Email:</strong> ${escapeHtml(stu.email || 'N/A')}</div>
        <div><strong>Course / Batch:</strong> ${escapeHtml(stu.course || 'N/A')} ${stu.batch ? `• ${escapeHtml(stu.batch)}` : ''}</div>
      </div>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">Total Course Fee</div><div class="kpi-val">${escapeHtml(formatCurrency(sum.totalFees))}</div></div>
        <div class="kpi"><div class="kpi-label">Scholarship / Discount</div><div class="kpi-val">${escapeHtml(formatCurrency(sum.totalDiscount))}</div></div>
        <div class="kpi"><div class="kpi-label">Total Paid</div><div class="kpi-val" style="color:#047857">${escapeHtml(formatCurrency(sum.totalPaid))}</div></div>
        <div class="kpi"><div class="kpi-label">Pending Balance</div><div class="kpi-val" style="color:#b45309">${escapeHtml(formatCurrency(sum.pendingBalance))}</div></div>
      </div>
      ${breakdownHtml}
      <h3 style="margin:12px 0 6px;">Payment Transaction History</h3>
      <table>
        <thead>
          <tr><th>Transaction ID</th><th>Date</th><th>Course</th><th>Method</th><th>Amount</th><th>Status</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="footer">
        <div>Fee Status: <strong>${escapeHtml(sum.feeStatus || 'Active')}</strong></div>
        <div>Computer generated fee statement &bull; EduPulse CRM</div>
      </div>
    `;
    openPrintableDocument(`Fee-Statement-${stu.studentId || 'Student'}`, html);
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200 p-14 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <p className="text-xs mt-2">Loading your fee summary and payment history...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-rose-200 p-6 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      </div>
    );
  }

  const summary = feeData?.summary || {};
  const courseBreakdown = feeData?.courseBreakdown || [];
  const installments = feeData?.installments || [];
  const discounts = feeData?.discounts || [];
  const transactions = feeData?.transactions || [];
  const paymentPct = summary.netFees > 0 ? Math.min(100, Math.round((summary.totalPaid / summary.netFees) * 100)) : 0;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto bg-slate-50/50 min-h-screen">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Fees &amp; Payments
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold">
              <Lock className="w-3 h-3" />
              Read Only
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            View your tuition fee summary, upcoming installments, scholarships, and downloadable payment receipts.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadFeeStatement}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download Fee Statement (PDF)</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Total Course Fees</span>
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-3 tabular-nums">{formatCurrency(summary.totalFees)}</p>
          <p className="text-[11px] text-slate-400 mt-1">
            {courseBreakdown.length} enrolled {courseBreakdown.length === 1 ? 'course' : 'courses'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Paid Amount</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-3 tabular-nums">{formatCurrency(summary.totalPaid)}</p>
          <p className="text-[11px] text-slate-400 mt-1">{paymentPct}% of tuition cleared</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Pending Balance</span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-amber-700 mt-3">{formatCurrency(summary.pendingBalance)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Status: {summary.feeStatus || 'Active'}</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Scholarship / Discount</span>
            <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-bold text-violet-700 mt-3">{formatCurrency(summary.totalDiscount)}</p>
          <p className="text-[11px] text-slate-400 mt-1">
            {discounts.length > 0 ? `${discounts.length} applied` : 'No discount applied'}
          </p>
        </div>
      </div>

      {/* Course-wise Fee Breakdown */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-white to-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Course-wise Fee Breakdown</h2>
              <p className="text-[11px] text-slate-500">
                Fee structure, paid progress, and remaining balance per enrolled course &amp; batch.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">
              {courseBreakdown.length} {courseBreakdown.length === 1 ? 'Course' : 'Courses'}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold tabular-nums">
              {paymentPct}% Paid
            </span>
          </div>
        </div>

        {courseBreakdown.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No course fee records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-slate-50/90 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3">Course &amp; Batch</th>
                  <th className="px-4 py-3 text-right">Total Fee</th>
                  <th className="px-4 py-3 text-right">Discount</th>
                  <th className="px-4 py-3 text-right">Paid Amount</th>
                  <th className="px-4 py-3 text-right">Remaining Balance</th>
                  <th className="px-6 py-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courseBreakdown.map((item) => {
                  const denom = item.netFee > 0 ? item.netFee : item.totalFee;
                  const pct = denom > 0 ? Math.min(100, Math.round((item.paidAmount / denom) * 100)) : 0;
                  const statusBadge =
                    item.feeStatus === 'Paid'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : item.feeStatus === 'Partial'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : item.feeStatus === 'Dropped'
                          ? 'bg-slate-100 text-slate-500 border-slate-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-[13px]">{item.course}</span>
                          {item.courseCode && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                              {item.courseCode}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                          {item.batch ? (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                              <Layers className="w-3 h-3 text-indigo-500" />
                              {item.batch}
                            </span>
                          ) : (
                            <span>Batch not assigned</span>
                          )}
                          <span>&bull;</span>
                          <span>{item.paymentPlan}</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-slate-800 tabular-nums">
                        {formatCurrency(item.totalFee)}
                      </td>
                      <td className="px-4 py-4 text-right text-violet-700 font-medium tabular-nums">
                        {item.discount > 0 ? `-${formatCurrency(item.discount)}` : '₹0'}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums">
                        <div className="font-bold text-emerald-700">{formatCurrency(item.paidAmount)}</div>
                        <div className="flex items-center justify-end gap-1.5 mt-1.5">
                          <div className="w-20 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-medium text-slate-500">{pct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold ${
                            item.remainingBalance > 0
                              ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          }`}
                        >
                          {formatCurrency(item.remainingBalance)}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge}`}
                        >
                          {item.feeStatus}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {courseBreakdown.length > 1 && (
                <tfoot className="bg-slate-50/90 border-t border-slate-200 text-xs font-bold text-slate-900">
                  <tr>
                    <td className="px-6 py-3.5 text-slate-600 uppercase tracking-wider text-[10px]">
                      Total Across {courseBreakdown.length} Courses
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {formatCurrency(summary.totalFees)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-violet-700 tabular-nums">
                      {summary.totalDiscount > 0 ? `-${formatCurrency(summary.totalDiscount)}` : '₹0'}
                    </td>
                    <td className="px-4 py-3.5 text-right text-emerald-700 tabular-nums">
                      {formatCurrency(summary.totalPaid)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-amber-700 tabular-nums">
                      {formatCurrency(summary.pendingBalance)}
                    </td>
                    <td className="px-6 py-3.5 text-center">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/70 text-slate-700">
                        {summary.feeStatus || 'Active'}
                      </span>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {/* Upcoming Installments & Scholarship Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upcoming Installments */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Upcoming Installments &amp; Due Dates</h2>
            </div>
          </div>
          <div className="p-5">
            {installments.length === 0 ? (
              <div className="py-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">No Pending Installments</p>
                <p className="text-[11px] text-slate-400 mt-0.5">All scheduled fee dues are cleared.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {installments.map((inst) => (
                  <div
                    key={inst.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 truncate">{inst.course}</span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                          Installment {inst.installmentNumber}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Due Date: <strong className="text-slate-800">{formatDate(inst.dueDate)}</strong> &bull; {inst.paymentPlan}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold text-slate-900">{formatCurrency(inst.amount)}</p>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          inst.status === 'Overdue'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : inst.status === 'Due Today'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                        }`}
                      >
                        {inst.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Scholarship & Discount Details */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-violet-600" />
              <h2 className="text-sm font-bold text-slate-900">Scholarship &amp; Discount Details</h2>
            </div>
          </div>
          <div className="p-5">
            {discounts.length === 0 ? (
              <div className="py-8 text-center">
                <Tag className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">No Scholarships or Discounts</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Standard course tuition fee applies.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {discounts.map((d) => (
                  <div
                    key={d.id}
                    className="p-4 rounded-xl border border-violet-200/70 bg-violet-50/40 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{d.course}</p>
                      <p className="text-[11px] text-slate-600 mt-0.5">{d.reason}</p>
                      <p className="text-[10px] text-slate-400 mt-1">Net Fee: {formatCurrency(d.netFee)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-bold text-violet-700">-{formatCurrency(d.amount)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Complete Payment History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">Complete Payment History</h2>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            {transactions.length} {transactions.length === 1 ? 'transaction' : 'transactions'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-5 py-3">Transaction / Receipt ID</th>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Course</th>
                <th className="px-5 py-3">Payment Method</th>
                <th className="px-5 py-3">Amount</th>
                <th className="px-5 py-3">Verification</th>
                <th className="px-5 py-3 text-right">PDF Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-600">No payments recorded yet</p>
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3.5 font-mono font-bold text-indigo-700 whitespace-nowrap">
                      {tx.transactionId}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                      {formatDate(tx.paymentDate)}
                    </td>
                    <td className="px-5 py-3.5 text-slate-900 font-semibold">
                      {tx.course}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600 whitespace-nowrap">
                      {tx.paymentMethod}
                    </td>
                    <td className="px-5 py-3.5 font-bold text-slate-900 whitespace-nowrap">
                      {formatCurrency(tx.amount)}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          tx.verificationStatus === 'Verified'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {tx.verificationStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDownloadReceipt(tx)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-semibold transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download PDF</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
