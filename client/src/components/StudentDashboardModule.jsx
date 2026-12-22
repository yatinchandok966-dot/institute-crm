import React, { useState, useEffect, useCallback } from 'react';
import {
  BookOpen,
  Layers,
  Award,
  Wallet,
  CreditCard,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ArrowRight,
  CalendarDays,
  RefreshCw,
  UserCheck,
  MapPin,
  MessageSquareText,
  Activity,
  Receipt,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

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
        hour: '2-digit',
        minute: '2-digit',
      });
}

const REQUEST_STATUS_STYLES = {
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  'Under Review': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function StudentDashboardModule({ currentUser, onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState(null);
  const [courses, setCourses] = useState([]);
  const [feesData, setFeesData] = useState(null);
  const [certsData, setCertsData] = useState(null);
  const [requests, setRequests] = useState([]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profRes, coursesRes, feesRes, certsRes, reqRes] = await Promise.all([
        apiFetch('/api/student/profile').catch(() => null),
        apiFetch('/api/student/courses').catch(() => null),
        apiFetch('/api/student/fees').catch(() => null),
        apiFetch('/api/student/certifications').catch(() => null),
        apiFetch('/api/student/requests').catch(() => null),
      ]);

      const [profJson, coursesJson, feesJson, certsJson, reqJson] = await Promise.all([
        profRes?.ok ? profRes.json().catch(() => null) : null,
        coursesRes?.ok ? coursesRes.json().catch(() => null) : null,
        feesRes?.ok ? feesRes.json().catch(() => null) : null,
        certsRes?.ok ? certsRes.json().catch(() => null) : null,
        reqRes?.ok ? reqRes.json().catch(() => null) : null,
      ]);

      if (!profJson?.success && !coursesJson?.success && !feesJson?.success) {
        throw new Error('Unable to load student dashboard data.');
      }

      if (profJson?.success) setProfile(profJson.data || null);
      if (coursesJson?.success) setCourses(Array.isArray(coursesJson.data) ? coursesJson.data : []);
      if (feesJson?.success) setFeesData(feesJson.data || null);
      if (certsJson?.success) setCertsData(certsJson.data || null);
      if (reqJson?.success) setRequests(reqJson.data?.requests || []);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const studentName = profile?.name || currentUser?.name || 'Student';
  const activeCourses = courses.filter((c) => String(c.status || '').toLowerCase() !== 'dropped');
  const primaryCourse = activeCourses[0] || courses[0] || null;
  const assignedBatches = activeCourses.filter((c) => c.batch);

  const feeSummary = feesData?.summary || {
    totalFees: profile?.feeTotal || 0,
    totalPaid: profile?.feePaid || 0,
    pendingBalance: profile?.feeDue || 0,
    feeStatus: Number(profile?.feeDue || 0) <= 0 ? 'Paid' : 'Pending',
  };
  const recentTransactions = (feesData?.transactions || []).slice(0, 4);
  const netFeeDenominator = Math.max(1, Number(feeSummary.netFees ?? feeSummary.totalFees ?? 0));
  const feePaidPct =
    Number(feeSummary.totalFees || 0) > 0
      ? Math.min(100, Math.round((Number(feeSummary.totalPaid || 0) / netFeeDenominator) * 100))
      : 0;

  const issuedCerts = certsData?.certificates || [];
  const certRequests = certsData?.requests || [];
  const completedCourses = certsData?.completedCourses || [];
  const certStatusLabel =
    issuedCerts.length > 0
      ? `${issuedCerts.length} Issued`
      : certRequests.some((r) => r.status === 'Pending')
      ? 'Pending'
      : completedCourses.length > 0
      ? 'Eligible'
      : 'In Progress';

  const recentRequests = requests.slice(0, 4);
  const recentActivity = (profile?.timeline || []).slice(0, 5);
  const hasDue = Number(feeSummary.pendingBalance || 0) > 0;

  const summaryCards = [
    {
      label: 'Current Batch',
      value: primaryCourse?.batch?.name || profile?.batch || 'Not Assigned',
      badge: primaryCourse?.batch?.batchCode || 'Cohort',
      badgeClass: 'bg-indigo-50 text-indigo-700',
      meta:
        assignedBatches.length > 1
          ? `+${assignedBatches.length - 1} more active batch${assignedBatches.length - 1 > 1 ? 'es' : ''}`
          : primaryCourse?.batch?.workingDays || 'Assigned cohort schedule',
      icon: Layers,
      iconBg: 'bg-[#4F46E5] text-white',
      waveColor: '#4F46E5',
      tab: 'student-courses',
    },
    {
      label: 'Course',
      value: primaryCourse?.course?.name || profile?.course || 'Not Enrolled',
      badge: activeCourses.length > 1 ? `${activeCourses.length} Enrolled` : primaryCourse?.status || 'Active',
      badgeClass: 'bg-purple-50 text-purple-700',
      meta: 'Enrolled academic program',
      icon: BookOpen,
      iconBg: 'bg-purple-600 text-white',
      waveColor: '#9333EA',
      tab: 'student-courses',
    },
    {
      label: 'Certification Status',
      value: certStatusLabel,
      badge: `${issuedCerts.length} Issued`,
      badgeClass: 'bg-fuchsia-50 text-fuchsia-700',
      meta: `${certRequests.length} request${certRequests.length === 1 ? '' : 's'} submitted`,
      icon: Award,
      iconBg: 'bg-fuchsia-600 text-white',
      waveColor: '#C026D3',
      tab: 'student-certifications',
    },
    {
      label: 'Total Fees',
      value: formatCurrency(feeSummary.totalFees),
      badge: Number(feeSummary.totalDiscount || 0) > 0 ? 'Discounted' : 'Tuition',
      badgeClass: 'bg-violet-50 text-violet-700',
      meta:
        Number(feeSummary.totalDiscount || 0) > 0
          ? `Scholarship / waiver: ${formatCurrency(feeSummary.totalDiscount)}`
          : 'Total course tuition fee',
      icon: Wallet,
      iconBg: 'bg-violet-600 text-white',
      waveColor: '#7C3AED',
      tab: 'student-fees',
    },
    {
      label: 'Paid Fees',
      value: formatCurrency(feeSummary.totalPaid),
      badge: `${feePaidPct}% Paid`,
      badgeClass: 'bg-emerald-50 text-emerald-700',
      meta: `${recentTransactions.length} verified payment${recentTransactions.length === 1 ? '' : 's'}`,
      icon: CheckCircle2,
      iconBg: 'bg-emerald-600 text-white',
      waveColor: '#059669',
      tab: 'student-fees',
    },
    {
      label: 'Pending Balance',
      value: formatCurrency(feeSummary.pendingBalance),
      badge: hasDue ? 'Due' : 'Cleared',
      badgeClass: hasDue ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700',
      meta: hasDue ? 'Click to view installment details' : 'All tuition dues cleared',
      icon: CreditCard,
      iconBg: hasDue ? 'bg-amber-500 text-white' : 'bg-teal-600 text-white',
      waveColor: hasDue ? '#F59E0B' : '#0D9488',
      tab: 'student-fees',
    },
  ];

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Clean Reference Header (matching Trainer Dashboard) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Dashboard</h1>
          <p className="text-xs text-slate-500 mt-1">
            Welcome back, <span className="text-slate-600 font-medium">{studentName}</span> — overview of your batches, fees, certifications, and requests.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-medium rounded-xl shadow-2xs transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#4F46E5] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('student-timetable')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl shadow-xs transition-colors"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>My Timetable</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary KPI Cards (Trainer Dashboard Style with bottom accent wave) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate && onNavigate(card.tab)}
              className="relative overflow-hidden text-left bg-white rounded-2xl border border-slate-200/90 p-5 pb-7 shadow-2xs hover:shadow-md hover:border-indigo-200 transition-all duration-200 flex flex-col justify-between gap-3 group"
            >
              <div className="flex items-start justify-between w-full gap-3">
                <div className="min-w-0 space-y-2">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {card.label}
                  </span>
                  {loading ? (
                    <div className="h-6 w-28 bg-slate-100 animate-pulse rounded" />
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-semibold text-slate-900 tracking-tight truncate max-w-[200px]">
                        {card.value}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${card.badgeClass}`}>
                        {card.badge}
                      </span>
                    </div>
                  )}
                </div>

                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs transition-transform duration-200 group-hover:scale-105 ${card.iconBg}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 truncate">{card.meta}</p>

              {/* Subtle bottom sparkline wave matching Trainer Dashboard */}
              <svg
                viewBox="0 0 240 24"
                preserveAspectRatio="none"
                className="absolute bottom-0 left-0 right-0 w-full h-5 pointer-events-none opacity-85"
              >
                <path
                  d="M0,20 L55,14 L110,18 L165,10 L210,15 L240,7 L240,24 L0,24 Z"
                  fill={card.waveColor}
                  fillOpacity="0.10"
                />
                <path
                  d="M0,20 L55,14 L110,18 L165,10 L210,15 L240,7"
                  fill="none"
                  stroke={card.waveColor}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          );
        })}
      </div>

      {/* Main Grid: Batch Overview + Certification */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Batch Overview */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-[#4F46E5] flex items-center justify-center">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Batch Overview</h2>
                <p className="text-[11px] text-slate-500">Assigned batches, trainers, and class timings</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-courses')}
              className="text-xs font-medium text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>Open Batches</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : assignedBatches.length === 0 ? (
            <div className="p-10 text-center space-y-1.5 flex-1 flex flex-col items-center justify-center">
              <p className="text-sm font-medium text-slate-700">No batch assigned yet</p>
              <p className="text-xs text-slate-500">
                Your batch schedule and trainer details will appear here once assigned.
              </p>
            </div>
          ) : (
            <div className="p-5 space-y-3 flex-1">
              {assignedBatches.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-indigo-200 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{item.batch.name}</span>
                      {item.batch.batchCode && (
                        <span className="px-2 py-0.5 text-[10px] font-medium font-mono rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
                          {item.batch.batchCode}
                        </span>
                      )}
                      <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {item.batch.status || 'Active'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{item.course?.name}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                        Trainer: <span className="font-medium text-slate-700">{item.batch.trainerName || 'Unassigned'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                        {item.batch.mode}{item.batch.room ? ` • ${item.batch.room}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                      <Clock className="w-3.5 h-3.5 text-[#4F46E5]" />
                      <span>{item.batch.timing || 'TBD'}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">{item.batch.workingDays || 'Mon-Fri'}</p>
                    {item.batch.startDate && (
                      <p className="text-[10px] text-slate-400">
                        {formatDate(item.batch.startDate)} – {item.batch.endDate ? formatDate(item.batch.endDate) : 'TBD'}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Certification Progress & Status */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-fuchsia-50 border border-fuchsia-100 text-fuchsia-600 flex items-center justify-center">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Certification</h2>
                <p className="text-[11px] text-slate-500">Progress &amp; status</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-certifications')}
              className="text-xs font-medium text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
            {loading ? (
              <div className="space-y-3">
                <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/70">
                    <p className="text-lg font-semibold text-emerald-700">{issuedCerts.length}</p>
                    <p className="text-[10px] font-medium uppercase tracking-wider text-emerald-600 mt-0.5">Issued</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/70">
                    <p className="text-lg font-semibold text-amber-700">
                      {certRequests.filter((r) => r.status === 'Pending').length}
                    </p>
                    <p className="text-[10px] font-medium uppercase tracking-wider text-amber-600 mt-0.5">Pending</p>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/70">
                    <p className="text-lg font-semibold text-[#4F46E5]">{completedCourses.length}</p>
                    <p className="text-[10px] font-medium uppercase tracking-wider text-indigo-600 mt-0.5">Eligible</p>
                  </div>
                </div>

                {issuedCerts.length > 0 ? (
                  <div className="space-y-2">
                    {issuedCerts.slice(0, 2).map((cert) => (
                      <div
                        key={cert.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/60"
                      >
                        <p className="text-xs font-semibold text-slate-900 truncate">{cert.courseName}</p>
                        <div className="flex items-center justify-between mt-1 text-[11px] text-slate-500">
                          <span className="font-mono text-[#4F46E5]">{cert.certificateCode}</span>
                          <span>{formatDate(cert.issueDate)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600">
                    {completedCourses.length > 0
                      ? 'You have completed course(s) eligible for certification. Submit a request in Certifications.'
                      : 'Complete an enrolled course to unlock certificate requests and PDF downloads.'}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Grid: Fees & Payments + Requests + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Fees & Payments */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Fees &amp; Payments</h2>
                <p className="text-[11px] text-slate-500">{feePaidPct}% of net tuition paid</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-fees')}
              className="text-xs font-medium text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-3 flex-1">
            {!loading && Number(feeSummary.totalFees || 0) > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Payment Progress</span>
                  <span className="font-medium text-emerald-700">{feePaidPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#4F46E5] transition-all duration-500"
                    style={{ width: `${feePaidPct}%` }}
                  />
                </div>
              </div>
            )}

            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : recentTransactions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No payment transactions recorded yet.</div>
            ) : (
              recentTransactions.map((tx) => (
                <div
                  key={tx.id || tx.receiptNo}
                  className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-indigo-200 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 text-emerald-600 flex items-center justify-center shrink-0">
                      <Receipt className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 truncate">{tx.course}</p>
                      <p className="text-[11px] text-slate-500 font-mono truncate">
                        {tx.receiptNo} • {tx.paymentMethod}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-semibold text-emerald-700">{formatCurrency(tx.amount)}</p>
                    <p className="text-[10px] text-slate-400">{formatDate(tx.paymentDate)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Requests */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-[#4F46E5] flex items-center justify-center">
                <MessageSquareText className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Requests</h2>
                <p className="text-[11px] text-slate-500">{requests.length} total submitted</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-requests')}
              className="text-xs font-medium text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-3 flex-1">
            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : recentRequests.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No requests submitted yet.
              </div>
            ) : (
              recentRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-indigo-200 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-medium text-[#4F46E5]">
                      {reqItem.requestCode}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                        REQUEST_STATUS_STYLES[reqItem.status] || REQUEST_STATUS_STYLES.Pending
                      }`}
                    >
                      {['Approved', 'Resolved'].includes(reqItem.status) && <CheckCircle2 className="w-2.5 h-2.5" />}
                      {reqItem.status === 'Rejected' && <XCircle className="w-2.5 h-2.5" />}
                      {['Pending', 'Under Review'].includes(reqItem.status) && <Clock className="w-2.5 h-2.5" />}
                      {reqItem.status}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-900 truncate">{reqItem.subject}</p>
                  <p className="text-[10px] text-slate-500">
                    {reqItem.category} • {formatDate(reqItem.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-purple-50 border border-purple-100 text-purple-600 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Recent Activity</h2>
                <p className="text-[11px] text-slate-500">Latest student account updates</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('profile')}
              className="text-xs font-medium text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>Full Timeline</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 flex-1">
            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : recentActivity.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No recent activity recorded.</div>
            ) : (
              <div className="relative pl-4 border-l-2 border-indigo-100 space-y-3.5">
                {recentActivity.map((ev, idx) => (
                  <div key={ev.id || idx} className="relative">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#4F46E5] ring-4 ring-indigo-50 absolute -left-[21px] top-1" />
                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-indigo-200 transition-colors space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-slate-900 truncate">{ev.title || ev.type || 'Update'}</p>
                        <span className="text-[10px] text-slate-400 shrink-0">{formatDateTime(ev.timestamp)}</span>
                      </div>
                      {ev.description && (
                        <p className="text-[11px] text-slate-500 line-clamp-2">{ev.description}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
