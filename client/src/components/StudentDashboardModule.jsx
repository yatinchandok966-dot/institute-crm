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
  LogOut,
  ShieldCheck,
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
  'Under Review': 'bg-blue-50 text-blue-700 border-blue-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function StudentDashboardModule({ currentUser, onNavigate, onLogout }) {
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
  const studentCode = profile?.studentId || '';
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

  const issuedCerts = certsData?.certificates || [];
  const certRequests = certsData?.requests || [];
  const completedCourses = certsData?.completedCourses || [];
  const certStatusLabel =
    issuedCerts.length > 0
      ? `${issuedCerts.length} Issued`
      : certRequests.some((r) => r.status === 'Pending')
      ? 'Request Pending'
      : completedCourses.length > 0
      ? 'Eligible'
      : 'In Progress';

  const recentRequests = requests.slice(0, 4);
  const recentActivity = (profile?.timeline || []).slice(0, 5);

  const summaryCards = [
    {
      label: 'Current Batch',
      value: primaryCourse?.batch?.name || profile?.batch || 'Not Assigned',
      meta:
        assignedBatches.length > 1
          ? `+${assignedBatches.length - 1} more batch${assignedBatches.length - 1 > 1 ? 'es' : ''}`
          : primaryCourse?.batch?.batchCode || 'Academic Cohort',
      icon: Layers,
      iconBg: 'bg-violet-50 border-violet-200 text-violet-600',
      tab: 'student-courses',
    },
    {
      label: 'Course',
      value: primaryCourse?.course?.name || profile?.course || 'Not Enrolled',
      meta:
        activeCourses.length > 1
          ? `${activeCourses.length} active enrollments`
          : primaryCourse?.status || 'Active',
      icon: BookOpen,
      iconBg: 'bg-indigo-50 border-indigo-200 text-indigo-600',
      tab: 'student-courses',
    },
    {
      label: 'Certification Status',
      value: certStatusLabel,
      meta: `${issuedCerts.length} issued • ${certRequests.length} requested`,
      icon: Award,
      iconBg: 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-600',
      tab: 'student-certifications',
    },
    {
      label: 'Total Fees',
      value: formatCurrency(feeSummary.totalFees),
      meta:
        Number(feeSummary.totalDiscount || 0) > 0
          ? `Discount: ${formatCurrency(feeSummary.totalDiscount)}`
          : 'Tuition fee total',
      icon: Wallet,
      iconBg: 'bg-slate-50 border-slate-200 text-slate-700',
      tab: 'student-fees',
    },
    {
      label: 'Paid Fees',
      value: formatCurrency(feeSummary.totalPaid),
      meta: `${recentTransactions.length} recent payment${recentTransactions.length === 1 ? '' : 's'}`,
      icon: CheckCircle2,
      iconBg: 'bg-emerald-50 border-emerald-200 text-emerald-600',
      tab: 'student-fees',
    },
    {
      label: 'Pending Balance',
      value: formatCurrency(feeSummary.pendingBalance),
      meta: Number(feeSummary.pendingBalance || 0) <= 0 ? 'All dues cleared' : 'Payment due',
      icon: CreditCard,
      iconBg:
        Number(feeSummary.pendingBalance || 0) > 0
          ? 'bg-amber-50 border-amber-200 text-amber-600'
          : 'bg-emerald-50 border-emerald-200 text-emerald-600',
      tab: 'student-fees',
    },
  ];

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Welcome, {studentName}
            </h1>
            {studentCode && (
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200 text-[11px] font-bold font-mono">
                {studentCode}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
              <ShieldCheck className="w-3 h-3" />
              Student Portal
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Structured overview of your batches, fees, certifications, requests, and recent activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold rounded-xl shadow-2xs disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#4F46E5] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('student-timetable')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>My Timetable</span>
          </button>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold rounded-xl shadow-2xs"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary Cards (6 KPIs) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate && onNavigate(card.tab)}
              className="text-left bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs hover:border-indigo-300 hover:shadow-sm transition-all flex flex-col justify-between gap-3 group"
            >
              <div className="flex items-center justify-between w-full">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {card.label}
                </span>
                <div className={`w-9 h-9 rounded-xl border flex items-center justify-center ${card.iconBg}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div>
                {loading ? (
                  <div className="h-6 w-28 bg-slate-100 animate-pulse rounded" />
                ) : (
                  <div className="text-lg font-bold text-slate-900 tracking-tight truncate">
                    {card.value}
                  </div>
                )}
                <div className="flex items-center justify-between mt-1">
                  <span className="text-[11px] font-medium text-slate-500 truncate">{card.meta}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#4F46E5] transition-colors shrink-0" />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Grid: Batch Overview + Certification + Fees & Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Batch Overview */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Batch Overview</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-courses')}
              className="text-xs font-semibold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>All Courses &amp; Batches</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading assigned batches...</div>
          ) : assignedBatches.length === 0 ? (
            <div className="p-8 text-center space-y-1">
              <p className="text-sm font-semibold text-slate-700">No batch assigned yet</p>
              <p className="text-xs text-slate-500">
                Your batch schedule and trainer details will appear here once assigned.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {assignedBatches.map((item) => (
                <div key={item.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{item.batch.name}</span>
                      {item.batch.batchCode && (
                        <span className="px-2 py-0.5 text-[10px] font-bold font-mono rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
                          {item.batch.batchCode}
                        </span>
                      )}
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {item.batch.status || 'Active'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-600">{item.course?.name}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                        Trainer: <strong className="text-slate-700">{item.batch.trainerName || 'Unassigned'}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                        {item.batch.mode}{item.batch.room ? ` • ${item.batch.room}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Clock className="w-3.5 h-3.5 text-[#4F46E5]" />
                      <span>{item.batch.timing || 'TBD'}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">{item.batch.workingDays || 'Mon-Fri'}</p>
                    <p className="text-[10px] text-slate-400">
                      {item.batch.startDate ? `${formatDate(item.batch.startDate)} – ${item.batch.endDate ? formatDate(item.batch.endDate) : 'TBD'}` : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Certification Progress & Status */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Certification</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-certifications')}
              className="text-xs font-semibold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-4 flex-1">
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading certifications...</div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <p className="text-lg font-black text-emerald-700">{issuedCerts.length}</p>
                    <p className="text-[10px] font-bold uppercase text-emerald-600">Issued</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                    <p className="text-lg font-black text-amber-700">
                      {certRequests.filter((r) => r.status === 'Pending').length}
                    </p>
                    <p className="text-[10px] font-bold uppercase text-amber-600">Pending</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
                    <p className="text-lg font-black text-[#4F46E5]">{completedCourses.length}</p>
                    <p className="text-[10px] font-bold uppercase text-indigo-600">Eligible</p>
                  </div>
                </div>

                {issuedCerts.length > 0 ? (
                  <div className="space-y-2">
                    {issuedCerts.slice(0, 2).map((cert) => (
                      <div key={cert.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                        <p className="text-xs font-bold text-slate-900 truncate">{cert.courseName}</p>
                        <div className="flex items-center justify-between mt-1 text-[11px] text-slate-500">
                          <span className="font-mono text-[#4F46E5]">{cert.certificateCode}</span>
                          <span>{formatDate(cert.issueDate)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    {completedCourses.length > 0
                      ? 'You have completed course(s) eligible for certification. Submit a request in Certifications.'
                      : 'Complete an enrolled course to unlock certificate requests and downloads.'}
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
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Fees &amp; Payments</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-fees')}
              className="text-xs font-semibold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-3 flex-1">
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading payment history...</div>
            ) : recentTransactions.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">No payment transactions recorded yet.</div>
            ) : (
              recentTransactions.map((tx) => (
                <div
                  key={tx.id || tx.receiptNo}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{tx.course}</p>
                    <p className="text-[11px] text-slate-500 font-mono truncate">
                      {tx.receiptNo} • {tx.paymentMethod}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-emerald-700">{formatCurrency(tx.amount)}</p>
                    <p className="text-[10px] text-slate-400">{formatDate(tx.paymentDate)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Requests */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Requests</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-requests')}
              className="text-xs font-semibold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-3 flex-1">
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading requests...</div>
            ) : recentRequests.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No requests submitted yet.
              </div>
            ) : (
              recentRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-[#4F46E5]">
                      {reqItem.requestCode}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        REQUEST_STATUS_STYLES[reqItem.status] || REQUEST_STATUS_STYLES.Pending
                      }`}
                    >
                      {['Approved', 'Resolved'].includes(reqItem.status) && <CheckCircle2 className="w-2.5 h-2.5" />}
                      {reqItem.status === 'Rejected' && <XCircle className="w-2.5 h-2.5" />}
                      {['Pending', 'Under Review'].includes(reqItem.status) && <Clock className="w-2.5 h-2.5" />}
                      {reqItem.status}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 truncate">{reqItem.subject}</p>
                  <p className="text-[10px] text-slate-500">
                    {reqItem.category} • {formatDate(reqItem.createdAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Recent Activity</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('profile')}
              className="text-xs font-semibold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>Full Timeline</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-3 flex-1">
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading recent activity...</div>
            ) : recentActivity.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">No recent activity recorded.</div>
            ) : (
              recentActivity.map((ev, idx) => (
                <div
                  key={ev.id || idx}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 truncate">{ev.title || ev.type || 'Update'}</p>
                    <span className="text-[10px] text-slate-400 shrink-0">{formatDateTime(ev.timestamp)}</span>
                  </div>
                  {ev.description && (
                    <p className="text-[11px] text-slate-600 line-clamp-2">{ev.description}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
