import React, { useState } from 'react';
import {
  GraduationCap,
  Calendar,
  Clock,
  Presentation,
  TrendingUp,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Phone,
  Users,
  Sparkles
} from 'lucide-react';

// Crisp angular sparkline component
const Sparkline = ({ color = '#3b82f6' }) => {
  const gradId = `trainer-grad-${color.replace('#', '')}`;
  return (
    <svg viewBox="0 0 100 25" className="w-full h-10 mt-auto" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M0,21 L18,17 L36,19 L54,11 L74,15 L100,8 L100,25 L0,25 Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M0,21 L18,17 L36,19 L54,11 L74,15 L100,8"
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
};

// Helper: Check today's session status (running, cancelled, rescheduled, or off)
const getTodaySessionStatus = (batch, todayDate) => {
  const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const todayIdx = todayDate.getDay();
  const todayShort = dayNames[todayIdx];
  const todayIso = todayDate.toISOString().split('T')[0];

  const rescheduled = Array.isArray(batch.rescheduledSessions) ? batch.rescheduledSessions : [];
  const todayOverride = rescheduled.find((s) => s.originalDate === todayIso || s.newDate === todayIso);

  if (todayOverride?.isCancelled && todayOverride.originalDate === todayIso) {
    return { status: 'cancelled', label: 'Cancelled Today' };
  }
  if (todayOverride && todayOverride.newDate === todayIso) {
    return { status: 'rescheduled', label: `Rescheduled${todayOverride.newTime ? ` (${todayOverride.newTime})` : ''}` };
  }

  const batchStatus = String(batch.status || '').toLowerCase();
  if (['completed', 'cancelled', 'closed'].includes(batchStatus)) {
    return { status: 'closed', label: batch.status || 'Closed' };
  }

  const wd = String(batch.workingDays || 'Mon-Fri').toLowerCase();
  const runsByDay =
    wd.includes('daily') || wd.includes('all')
      ? true
      : wd.includes('mon-fri') || wd.includes('weekday')
      ? todayIdx >= 1 && todayIdx <= 5
      : wd.includes('mon-sat')
      ? todayIdx >= 1 && todayIdx <= 6
      : wd.includes('weekend') || wd.includes('sat-sun')
      ? todayIdx === 0 || todayIdx === 6
      : wd.includes(todayShort);

  return runsByDay
    ? { status: 'running', label: 'Today' }
    : { status: 'off', label: 'No Class Today' };
};

// Helper: Calculate completion % for a single batch
const getBatchCompletionPct = (batch, coursesList, todayDate) => {
  if (batch.completionPct != null) return Math.min(100, Math.max(0, Number(batch.completionPct)));
  if (String(batch.status || '').toLowerCase() === 'completed') return 100;

  const startRaw = batch.startDate || batch.start_date;
  if (!startRaw) return 0;

  const start = new Date(startRaw);
  if (isNaN(start.getTime())) return 0;

  let end = batch.endDate || batch.end_date ? new Date(batch.endDate || batch.end_date) : null;

  if (!end || isNaN(end.getTime())) {
    const matchedCourse = coursesList.find(
      (c) => String(c.name || '').trim().toLowerCase() === String(batch.course || '').trim().toLowerCase()
    );
    const weeks = Number(matchedCourse?.durationWeeks || 12);
    end = new Date(start.getTime() + weeks * 7 * 24 * 60 * 60 * 1000);
  }

  const totalMs = end.getTime() - start.getTime();
  if (totalMs <= 0) return 0;

  const elapsedMs = todayDate.getTime() - start.getTime();
  if (elapsedMs <= 0) return 0;

  return Math.min(100, Math.round((elapsedMs / totalMs) * 100));
};

export default function TrainerDashboard({
  data = {},
  currentUser = null,
  onNavigate
}) {
  const [batchFilter, setBatchFilter] = useState('active'); // 'active' | 'today' | 'all'

  const safeData = data || {};
  const allBatches = Array.isArray(safeData.batches) ? safeData.batches : [];
  const allStudents = Array.isArray(safeData.students) ? safeData.students : [];
  const allCourses = Array.isArray(safeData.courses) ? safeData.courses : [];
  const allTrainers = Array.isArray(safeData.trainers) ? safeData.trainers : [];
  const allLeads = Array.isArray(safeData.recentLeads) ? safeData.recentLeads : [];

  const today = new Date();
  const todayIso = today.toISOString().split('T')[0];

  // Match logged-in trainer record (by email or name)
  const userEmail = String(currentUser?.email || '').trim().toLowerCase();
  const userName = String(currentUser?.name || '').trim().toLowerCase();

  const matchedTrainer = allTrainers.find(
    (t) =>
      (userEmail && String(t.email || '').trim().toLowerCase() === userEmail) ||
      (userName && String(t.name || '').trim().toLowerCase() === userName)
  );

  // Filter batches belonging to this trainer
  const trainerBatches = allBatches.filter((b) => {
    if (matchedTrainer?.id != null && b.trainerId != null && String(b.trainerId) === String(matchedTrainer.id)) {
      return true;
    }
    const instName = String(b.instructor || '').trim().toLowerCase();
    if (userName && instName && (instName === userName || instName.includes(userName) || userName.includes(instName))) {
      return true;
    }
    if (Array.isArray(matchedTrainer?.assignedBatches)) {
      return matchedTrainer.assignedBatches.some(
        (ab) => String(ab).trim().toLowerCase() === String(b.name || '').trim().toLowerCase()
      );
    }
    return false;
  });

  // Fallback: if trainer name didn't match any batch yet, show all batches safely
  const myBatches = trainerBatches.length > 0 ? trainerBatches : allBatches;
  const myBatchNames = new Set(myBatches.map((b) => String(b.name || '').trim().toLowerCase()));

  // Active Students Map (count per batch)
  const batchStudentCounts = new Map();
  const myStudents = allStudents.filter((s) => {
    const isDropped = String(s.status || s.lifecycleStatus || 'Active').toLowerCase() === 'dropped';
    if (isDropped) return false;
    const stuBatch = String(s.batch || '').trim().toLowerCase();
    const belongs = trainerBatches.length > 0 ? myBatchNames.has(stuBatch) : true;
    if (belongs && stuBatch) {
      batchStudentCounts.set(stuBatch, (batchStudentCounts.get(stuBatch) || 0) + 1);
    }
    return belongs;
  });
  const totalAssignedStudents = myStudents.length;

  // 1. Active Batches Count
  const activeBatchesList = myBatches.filter(
    (b) => !['completed', 'cancelled', 'closed'].includes(String(b.status || '').toLowerCase())
  );
  const activeBatchesCount = activeBatchesList.length;

  // 2. Today's Classes
  const todaysClasses = activeBatchesList.filter((b) => {
    const st = getTodaySessionStatus(b, today).status;
    return st === 'running' || st === 'rescheduled';
  });
  const todaysClassesCount = todaysClasses.length;

  // 3. Today's / Pending Demo Leads
  const todaysDemoLeads = allLeads.filter((l) => {
    const statusLower = String(l.status || '').toLowerCase();
    const notesLower = String(l.notes || '').toLowerCase();
    const followUp = String(l.nextFollowUpDate || '').split('T')[0];
    const isDemo = statusLower.includes('demo') || notesLower.includes('demo');
    return isDemo && (followUp === todayIso || !followUp);
  });
  const todaysDemoCount = todaysDemoLeads.length;

  // 4. Average Course Completion %
  const completionPct =
    myBatches.length > 0
      ? Math.round(
          myBatches.reduce((sum, b) => sum + getBatchCompletionPct(b, allCourses, today), 0) /
            myBatches.length
        )
      : 0;

  // Filtered batch list for main card
  const displayedBatches =
    batchFilter === 'today'
      ? todaysClasses
      : batchFilter === 'active'
      ? activeBatchesList
      : myBatches;

  // Enrolled Students by Program (for right panel)
  const programMap = new Map();
  myStudents.forEach((s) => {
    const cName = s.course || 'General Program';
    programMap.set(cName, (programMap.get(cName) || 0) + 1);
  });
  const programStats = Array.from(programMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const displayName = matchedTrainer?.name || currentUser?.name || 'Trainer';
  const todayLabel = today.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto bg-slate-50/50 min-h-screen">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Welcome back, {displayName}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {todayLabel} • Live overview of your students, batches, classes, and demo queue.
          </p>
        </div>

        {/* Quick Actions Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('students')}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 transition-colors shadow-sm"
          >
            <GraduationCap className="w-3.5 h-3.5 text-slate-600" />
            <span>My Students</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('leads')}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 transition-colors shadow-sm"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Demos ({todaysDemoCount})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('courses')}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 transition-colors shadow-sm"
          >
            <BookOpen className="w-3.5 h-3.5 text-purple-600" />
            <span>Syllabus</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('batches')}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>View Batches</span>
          </button>
        </div>
      </div>

      {/* 5 Real-Time Trainer KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Card 1: Total Assigned Students */}
        <div
          onClick={() => onNavigate && onNavigate('students')}
          className="bg-gradient-to-br from-white via-white to-blue-50/50 p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col min-h-[160px] relative overflow-hidden cursor-pointer"
        >
          <div className="flex justify-between items-center mb-2 z-10">
            <h3 className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">Assigned Students</h3>
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-sm">
              <GraduationCap className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 z-10">
            <span className="text-3xl font-black text-slate-900">{totalAssignedStudents}</span>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-1 z-10">Active in your batches</p>
          <div className="absolute bottom-0 left-0 right-0 opacity-90">
            <Sparkline color="#2563eb" />
          </div>
        </div>

        {/* Card 2: Active Batches */}
        <div
          onClick={() => setBatchFilter('active')}
          className="bg-gradient-to-br from-white via-white to-emerald-50/50 p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col min-h-[160px] relative overflow-hidden cursor-pointer"
        >
          <div className="flex justify-between items-center mb-2 z-10">
            <h3 className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">Active Batches</h3>
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center shadow-sm">
              <Calendar className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 z-10">
            <span className="text-3xl font-black text-slate-900">{activeBatchesCount}</span>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-1 z-10">Ongoing cohorts</p>
          <div className="absolute bottom-0 left-0 right-0 opacity-90">
            <Sparkline color="#059669" />
          </div>
        </div>

        {/* Card 3: Today's Classes */}
        <div
          onClick={() => setBatchFilter('today')}
          className="bg-gradient-to-br from-white via-white to-indigo-50/50 p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col min-h-[160px] relative overflow-hidden cursor-pointer"
        >
          <div className="flex justify-between items-center mb-2 z-10">
            <h3 className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">Today&apos;s Classes</h3>
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-sm">
              <Clock className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 z-10">
            <span className="text-3xl font-black text-slate-900">{todaysClassesCount}</span>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-1 z-10">Click to filter today</p>
          <div className="absolute bottom-0 left-0 right-0 opacity-90">
            <Sparkline color="#4f46e5" />
          </div>
        </div>

        {/* Card 4: Today's Demo Classes */}
        <div
          onClick={() => onNavigate && onNavigate('leads')}
          className="bg-gradient-to-br from-white via-white to-amber-50/50 p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col min-h-[160px] relative overflow-hidden cursor-pointer"
        >
          <div className="flex justify-between items-center mb-2 z-10">
            <h3 className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">Today&apos;s Demos</h3>
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center shadow-sm">
              <Presentation className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 z-10">
            <span className="text-3xl font-black text-slate-900">{todaysDemoCount}</span>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-1 z-10">Demo sessions queued</p>
          <div className="absolute bottom-0 left-0 right-0 opacity-90">
            <Sparkline color="#d97706" />
          </div>
        </div>

        {/* Card 5: Course Completion */}
        <div className="bg-gradient-to-br from-white via-white to-purple-50/50 p-5 rounded-2xl border border-slate-200/80 shadow-sm hover:shadow-md transition-all flex flex-col min-h-[160px] relative overflow-hidden">
          <div className="flex justify-between items-center mb-2 z-10">
            <h3 className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">Completion</h3>
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-purple-600 to-fuchsia-500 flex items-center justify-center shadow-sm">
              <TrendingUp className="w-4 h-4 text-white" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 z-10">
            <span className="text-3xl font-black text-slate-900">{completionPct}%</span>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-1 z-10">Avg syllabus progress</p>
          <div className="absolute bottom-0 left-0 right-0 opacity-90">
            <Sparkline color="#9333ea" />
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Today's Schedule & Active Batches */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center shadow-sm">
                  <Calendar className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">My Batches &amp; Class Schedule</h3>
                  <p className="text-[11px] text-slate-500">Cohorts assigned to {displayName}</p>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold">
                {[
                  { id: 'active', label: `Active (${activeBatchesCount})` },
                  { id: 'today', label: `Today (${todaysClassesCount})` },
                  { id: 'all', label: `All (${myBatches.length})` }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setBatchFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md transition-all ${
                      batchFilter === tab.id
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {displayedBatches.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">
                  {batchFilter === 'today'
                    ? 'No classes scheduled for today.'
                    : 'No batches match this filter.'}
                </p>
              ) : (
                displayedBatches.map((b) => {
                  const pct = getBatchCompletionPct(b, allCourses, today);
                  const session = getTodaySessionStatus(b, today);
                  const stuCount =
                    batchStudentCounts.get(String(b.name || '').trim().toLowerCase()) ||
                    Number(b.enrolledCount || 0);

                  return (
                    <div
                      key={b.id || b.name}
                      className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/70 space-y-2.5 text-xs hover:border-indigo-200 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-slate-900 text-sm">{b.name}</p>
                            {session.status === 'running' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" /> {session.label}
                              </span>
                            )}
                            {session.status === 'rescheduled' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                <Clock className="w-3 h-3" /> {session.label}
                              </span>
                            )}
                            {session.status === 'cancelled' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                <AlertCircle className="w-3 h-3" /> {session.label}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {b.course || 'Program'}
                            {b.timing ? ` • ${b.timing}` : ''}
                            {b.room ? ` • ${b.room}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white text-slate-700 border border-slate-200 text-[11px] font-semibold">
                            <Users className="w-3 h-3 text-slate-500" /> {stuCount}
                          </span>
                          <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/70 text-[11px] font-semibold">
                            {b.workingDays || 'Mon-Fri'}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                          <span>Course Completion</span>
                          <span className="text-slate-900 font-bold">{pct}%</span>
                        </div>
                        <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-indigo-600 h-full rounded-full transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="pt-3 mt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing <strong className="text-slate-900">{displayedBatches.length}</strong> of{' '}
              <strong className="text-slate-900">{myBatches.length}</strong> cohorts
            </span>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('batches')}
              className="font-bold text-indigo-600 hover:text-indigo-800"
            >
              Manage Batches →
            </button>
          </div>
        </div>

        {/* Right Column: Demo Leads Queue + Students by Program */}
        <div className="space-y-6">
          {/* Today's Demo Sessions Queue */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Presentation className="w-4 h-4 text-amber-600" />
                <h3 className="font-bold text-slate-900 text-sm">Upcoming Demo Queue</h3>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                {todaysDemoCount}
              </span>
            </div>

            <div className="mt-3 space-y-2.5">
              {todaysDemoLeads.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No demo sessions queued for today.</p>
              ) : (
                todaysDemoLeads.slice(0, 4).map((lead) => (
                  <div
                    key={lead.id || lead.phone || lead.name}
                    className="p-3 rounded-lg bg-amber-50/50 border border-amber-100 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{lead.name || 'Prospect'}</p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {lead.course || 'Course Inquiry'}
                      </p>
                    </div>
                    {lead.phone && (
                      <a
                        href={`tel:${lead.phone}`}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition-colors"
                      >
                        <Phone className="w-3 h-3" /> Call
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('leads')}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-lg transition-colors text-center mt-4"
            >
              View All Leads &amp; Demos →
            </button>
          </div>

          {/* Enrolled Students by Program */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-col justify-between">
            <div>
              <div className="pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-purple-600" />
                  <h3 className="font-bold text-slate-900 text-sm">My Students by Program</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Distribution across your assigned batches</p>
              </div>
              <div className="mt-4 space-y-3">
                {programStats.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">No enrolled students yet.</p>
                ) : (
                  programStats.map((item) => {
                    const pct =
                      totalAssignedStudents > 0
                        ? Math.round((item.count / totalAssignedStudents) * 100)
                        : 0;
                    return (
                      <div key={item.name} className="space-y-1 text-xs">
                        <div className="flex justify-between font-semibold text-slate-800">
                          <span className="truncate max-w-[170px]">{item.name}</span>
                          <span className="font-bold text-slate-900">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-purple-600 h-full rounded-full transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('students')}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-lg transition-colors text-center mt-4"
            >
              Open Students Directory →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}