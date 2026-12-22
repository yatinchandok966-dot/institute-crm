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
  Sparkles,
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
  const studentEmail = profile?.email || currentUser?.email || '';
  const initials = studentName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'S';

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
      cardGradient: 'from-white via-white to-violet-50/70',
      iconBg: 'bg-violet-100/80 border-violet-200 text-violet-700',
      accentBar: 'bg-violet-600',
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
      cardGradient: 'from-white via-white to-indigo-50/70',
      iconBg: 'bg-indigo-100/80 border-indigo-200 text-[#4F46E5]',
      accentBar: 'bg-[#4F46E5]',
      tab: 'student-courses',
    },
    {
      label: 'Certification Status',
      value: certStatusLabel,
      meta: `${issuedCerts.length} issued • ${certRequests.length} requested`,
      icon: Award,
      cardGradient: 'from-white via-white to-fuchsia-50/60',
      iconBg: 'bg-fuchsia-100/80 border-fuchsia-200 text-fuchsia-700',
      accentBar: 'bg-fuchsia-600',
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
      cardGradient: 'from-white via-white to-purple-50/60',
      iconBg: 'bg-purple-100/80 border-purple-200 text-purple-700',
      accentBar: 'bg-purple-600',
      tab: 'student-fees',
    },
    {
      label: 'Paid Fees',
      value: formatCurrency(feeSummary.totalPaid),
      meta: `${recentTransactions.length} recent payment${recentTransactions.length === 1 ? '' : 's'}`,
      icon: CheckCircle2,
      cardGradient: 'from-white via-white to-emerald-50/60',
      iconBg: 'bg-emerald-100/80 border-emerald-200 text-emerald-700',
      accentBar: 'bg-emerald-600',
      tab: 'student-fees',
    },
    {
      label: 'Pending Balance',
      value: formatCurrency(feeSummary.pendingBalance),
      meta: Number(feeSummary.pendingBalance || 0) <= 0 ? 'All dues cleared' : 'Payment due',
      icon: CreditCard,
      cardGradient:
        Number(feeSummary.pendingBalance || 0) > 0
          ? 'from-white via-white to-amber-50/70'
          : 'from-white via-white to-emerald-50/60',
      iconBg:
        Number(feeSummary.pendingBalance || 0) > 0
          ? 'bg-amber-100/80 border-amber-200 text-amber-700'
          : 'bg-emerald-100/80 border-emerald-200 text-emerald-700',
      accentBar: Number(feeSummary.pendingBalance || 0) > 0 ? 'bg-amber-500' : 'bg-emerald-600',
      tab: 'student-fees',
    },
  ];

  return (
    <div className="p-5 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Premium Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#312e81] via-[#4F46E5] to-[#6d28d9] p-6 sm:p-7 text-white shadow-md border border-indigo-500/30">
        <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="absolute -left-10 -bottom-14 w-44 h-44 rounded-full bg-purple-300/10 blur-xl pointer-events-none" />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center text-lg font-extrabold tracking-tight shrink-0 shadow-inner">
              {initials}
            </div>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  Welcome back, {studentName}
                </h1>
                {studentCode && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/15 border border-white/25 text-white text-[11px] font-bold font-mono">
                    {studentCode}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-100 border border-emerald-300/30 text-[11px] font-semibold">
                  <ShieldCheck className="w-3 h-3" />
                  Active Student
                </span>
              </div>
              <p className="text-xs sm:text-[13px] text-indigo-100/90 max-w-2xl">
                {studentEmail ? `${studentEmail} • ` : ''}
                Track your batches, class timings, fee status, certifications, and support requests in one place.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadDashboard}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/25 text-xs font-semibold rounded-xl backdrop-blur-xs transition-all disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-timetable')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white text-[#4F46E5] hover:bg-indigo-50 text-xs font-bold rounded-xl shadow-sm transition-all"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>My Timetable</span>
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-rose-500/30 text-white border border-white/25 text-xs font-semibold rounded-xl backdrop-blur-xs transition-all"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2 shadow-2xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary KPI Cards (6 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate && onNavigate(card.tab)}
              className={`relative overflow-hidden text-left bg-gradient-to-br ${card.cardGradient} rounded-2xl border border-slate-200/90 p-5 shadow-xs hover:shadow-md hover:-translate-y-0.5 hover:border-indigo-300 transition-all duration-200 flex flex-col justify-between gap-3.5 group`}
            >
              <span className={`absolute left-0 top-0 bottom-0 w-1 ${card.accentBar} opacity-80 group-hover:opacity-100 transition-opacity`} />
              <div className="flex items-center justify-between w-full pl-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {card.label}
                </span>
                <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shadow-2xs transition-transform duration-200 group-hover:scale-105 ${card.iconBg}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="pl-1">
                {loading ? (
                  <div className="h-6 w-32 bg-slate-200/70 animate-pulse rounded-md" />
                ) : (
                  <div className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight truncate">
                    {card.value}
                  </div>
                )}
                <div className="flex items-center justify-between mt-1.5 gap-2">
                  <span className="text-[11px] font-medium text-slate-500 truncate">{card.meta}</span>
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#4F46E5] opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    Open
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Grid: Batch Overview + Certification */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Batch Overview */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/50 via-white to-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-100/80 text-[#4F46E5] flex items-center justify-center">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Batch Overview</h2>
                <p className="text-[11px] text-slate-500">Assigned batches, trainers, and class timings</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-courses')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] text-xs font-bold transition-colors"
            >
              <span>All Courses &amp; Batches</span>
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
            <div className="p-10 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-400 flex items-center justify-center">
                <Layers className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-700">No batch assigned yet</p>
              <p className="text-xs text-slate-500 max-w-sm">
                Your batch schedule, classroom/link, and trainer details will appear here once assigned.
              </p>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-3">
              {assignedBatches.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/50 hover:bg-white hover:border-indigo-200 hover:shadow-xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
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
                    <p className="text-xs font-semibold text-[#4F46E5]">{item.course?.name}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                        Trainer: <strong className="text-slate-700">{item.batch.trainerName || 'Unassigned'}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                        {item.batch.mode}{item.batch.room ? ` • ${item.batch.room}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0 space-y-1 bg-white sm:bg-transparent p-2.5 sm:p-0 rounded-lg border sm:border-0 border-slate-200">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Clock className="w-3.5 h-3.5 text-[#4F46E5]" />
                      <span>{item.batch.timing || 'TBD'}</span>
                    </div>
                    <p className="text-[11px] font-medium text-slate-500">{item.batch.workingDays || 'Mon-Fri'}</p>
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
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-fuchsia-50/50 via-white to-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-fuchsia-100/80 text-fuchsia-700 flex items-center justify-center">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Certification</h2>
                <p className="text-[11px] text-slate-500">Credentials &amp; request status</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-certifications')}
              className="text-xs font-bold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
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
                  <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200/80">
                    <p className="text-xl font-black text-emerald-700">{issuedCerts.length}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 mt-0.5">Issued</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200/80">
                    <p className="text-xl font-black text-amber-700">
                      {certRequests.filter((r) => r.status === 'Pending').length}
                    </p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 mt-0.5">Pending</p>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50/80 border border-indigo-200/80">
                    <p className="text-xl font-black text-[#4F46E5]">{completedCourses.length}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 mt-0.5">Eligible</p>
                  </div>
                </div>

                {issuedCerts.length > 0 ? (
                  <div className="space-y-2.5">
                    {issuedCerts.slice(0, 2).map((cert) => (
                      <div
                        key={cert.id}
                        className="p-3.5 rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50/40 to-white hover:border-indigo-300 transition-colors"
                      >
                        <p className="text-xs font-bold text-slate-900 truncate">{cert.courseName}</p>
                        <div className="flex items-center justify-between mt-1.5 text-[11px] text-slate-500">
                          <span className="font-mono font-semibold text-[#4F46E5]">{cert.certificateCode}</span>
                          <span>{formatDate(cert.issueDate)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-gradient-to-br from-slate-50 to-indigo-50/40 border border-slate-200/80 text-xs text-slate-600 flex items-start gap-2.5">
                    <Sparkles className="w-4 h-4 text-[#4F46E5] shrink-0 mt-0.5" />
                    <span>
                      {completedCourses.length > 0
                        ? 'You have completed course(s) eligible for certification. Submit a request in Certifications.'
                        : 'Complete an enrolled course to unlock certificate requests and PDF downloads.'}
                    </span>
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
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-emerald-50/50 via-white to-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-100/80 text-emerald-700 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Fees &amp; Payments</h2>
                <p className="text-[11px] text-slate-500">{feePaidPct}% of net tuition paid</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-fees')}
              className="text-xs font-bold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 space-y-3.5 flex-1">
            {!loading && Number(feeSummary.totalFees || 0) > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600">Payment Progress</span>
                  <span className="font-bold text-emerald-700">{feePaidPct}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#4F46E5] to-emerald-500 transition-all duration-500"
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
                      <p className="text-xs font-bold text-slate-900 truncate">{tx.course}</p>
                      <p className="text-[11px] text-slate-500 font-mono truncate">
                        {tx.receiptNo} • {tx.paymentMethod}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-extrabold text-emerald-700">{formatCurrency(tx.amount)}</p>
                    <p className="text-[10px] text-slate-400">{formatDate(tx.paymentDate)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Requests */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50/50 via-white to-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-100/80 text-[#4F46E5] flex items-center justify-center">
                <MessageSquareText className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Requests</h2>
                <p className="text-[11px] text-slate-500">{requests.length} total submitted</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('student-requests')}
              className="text-xs font-bold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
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
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-purple-50/50 via-white to-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-purple-100/80 text-purple-700 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Recent Activity</h2>
                <p className="text-[11px] text-slate-500">Latest student account updates</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('profile')}
              className="text-xs font-bold text-[#4F46E5] hover:text-indigo-700 inline-flex items-center gap-1"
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
              <div className="relative pl-4 border-l-2 border-indigo-100 space-y-4">
                {recentActivity.map((ev, idx) => (
                  <div key={ev.id || idx} className="relative">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#4F46E5] ring-4 ring-indigo-50 absolute -left-[21px] top-1" />
                    <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-indigo-200 transition-colors space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 truncate">{ev.title || ev.type || 'Update'}</p>
                        <span className="text-[10px] text-slate-400 shrink-0">{formatDateTime(ev.timestamp)}</span>
                      </div>
                      {ev.description && (
                        <p className="text-[11px] text-slate-600 line-clamp-2">{ev.description}</p>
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
