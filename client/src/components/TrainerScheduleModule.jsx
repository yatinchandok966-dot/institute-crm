import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CalendarDays,
  Clock,
  MapPin,
  Users,
  Layers,
  Presentation,
  Calendar as CalendarIcon,
  List,
  Filter,
  ArrowRight,
  User,
  Flame,
  Sun,
  Snowflake,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  BookOpen,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const VIEW_MODES = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This Week' },
  { id: 'upcoming', label: 'Upcoming' },
];

const EVENT_TYPE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'classes', label: 'Classes' },
  { id: 'demos', label: 'Demo Classes' },
  { id: 'meetings', label: 'Meetings' },
];

const BADGE_STYLES = {
  class: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  demo: 'bg-purple-50 text-purple-700 border-purple-200',
  meeting: 'bg-teal-50 text-teal-700 border-teal-200',
  rescheduled: 'bg-amber-50 text-amber-700 border-amber-200',
};

const INTEREST_BADGE_STYLES = {
  Hot: 'bg-rose-50 text-rose-700 border-rose-200',
  Warm: 'bg-amber-50 text-amber-700 border-amber-200',
  Cold: 'bg-sky-50 text-sky-700 border-sky-200',
};

const STATUS_PILL_STYLES = {
  Scheduled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Confirmed: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Rescheduled: 'bg-amber-50 text-amber-700 border-amber-200',
  Completed: 'bg-slate-100 text-slate-700 border-slate-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
  'No Show': 'bg-slate-100 text-slate-600 border-slate-200',
};

function getTodayLocalYMD() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function addDaysYMD(ymd, delta) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function formatDateHeading(ymd, todayYMD) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const formatted = dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (ymd === todayYMD) return `Today • ${formatted}`;
  if (ymd === addDaysYMD(todayYMD, 1)) return `Tomorrow • ${formatted}`;
  return formatted;
}

function formatModeLocation(mode, location) {
  const cleanMode = String(mode || '').trim();
  const cleanLoc = String(location || '').trim();
  if (!cleanMode && !cleanLoc) return 'Online';
  if (cleanMode.toLowerCase() === 'online' && (!cleanLoc || cleanLoc.toLowerCase() === 'online')) {
    return 'Online';
  }
  if (cleanLoc && cleanMode && cleanLoc.toLowerCase() !== cleanMode.toLowerCase()) {
    return `${cleanMode} - ${cleanLoc}`;
  }
  return cleanLoc || cleanMode;
}

function getInterestIcon(level) {
  const norm = String(level || 'Warm').trim().toLowerCase();
  if (norm === 'hot') return Flame;
  if (norm === 'cold') return Snowflake;
  return Sun;
}

function getMonthDaysGrid(anchorYMD) {
  const [y, m] = (anchorYMD || getTodayLocalYMD()).split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const lastDay = new Date(Date.UTC(y, m, 0));
  const startOffset = (firstDay.getUTCDay() + 6) % 7; // Monday = 0
  const totalDays = lastDay.getUTCDate();

  const cells = [];
  for (let i = -startOffset; i < totalDays + ((7 - ((startOffset + totalDays) % 7)) % 7); i++) {
    const dt = new Date(Date.UTC(y, m - 1, 1 + i));
    const ymd = dt.toISOString().slice(0, 10);
    cells.push({
      ymd,
      dayNumber: dt.getUTCDate(),
      inMonth: dt.getUTCMonth() === m - 1,
    });
  }
  return {
    monthLabel: firstDay.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    cells,
  };
}

export default function TrainerScheduleModule({
  currentUser,
  batches = [],
  onNavigate,
}) {
  const [timeframe, setTimeframe] = useState('today'); // 'today' | 'week' | 'upcoming'
  const [layoutMode, setLayoutMode] = useState('list'); // 'list' | 'calendar'
  const [selectedDate, setSelectedDate] = useState('');
  const [batchFilter, setBatchFilter] = useState('all');
  const [eventTypeFilter, setEventTypeFilter] = useState('all');

  const [scheduleData, setScheduleData] = useState({
    today: getTodayLocalYMD(),
    trainer: null,
    summary: {
      todaysClasses: 0,
      todaysDemos: 0,
      upcomingMeetingsAndReschedules: 0,
    },
    batches: [],
    items: [],
  });
  const [calendarMonthAnchor, setCalendarMonthAnchor] = useState(() => getTodayLocalYMD());
  const [activeCalendarDay, setActiveCalendarDay] = useState(() => getTodayLocalYMD());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchSchedule = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (layoutMode === 'calendar' && !selectedDate) {
        params.set('month', String(calendarMonthAnchor || todayYMD).slice(0, 7));
      } else {
        params.set('view', timeframe);
      }
      if (selectedDate) params.set('date', selectedDate);
      if (batchFilter !== 'all') params.set('batchId', batchFilter);
      if (eventTypeFilter !== 'all') params.set('eventType', eventTypeFilter);

      const res = await apiFetch(`/api/trainer/schedule?${params.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load trainer schedule (HTTP ${res.status})`);
      }

      setScheduleData({
        today: json.today || getTodayLocalYMD(),
        trainer: json.trainer || null,
        summary: json.summary || {
          todaysClasses: 0,
          todaysDemos: 0,
          upcomingMeetingsAndReschedules: 0,
        },
        batches: Array.isArray(json.batches) ? json.batches : [],
        items: Array.isArray(json.items) ? json.items : [],
      });
    } catch (err) {
      setError(err.message || 'Unable to load schedule right now.');
    } finally {
      setLoading(false);
    }
  }, [timeframe, layoutMode, calendarMonthAnchor, selectedDate, batchFilter, eventTypeFilter]);

  useEffect(() => {
    fetchSchedule();
  }, [fetchSchedule]);

  const todayYMD = scheduleData.today || getTodayLocalYMD();
  const trainerDisplayName = scheduleData.trainer?.name || currentUser?.name || 'Trainer';
  const availableBatches = scheduleData.batches.length > 0
    ? scheduleData.batches
    : (Array.isArray(batches) ? batches : []);

  const groupedByDate = useMemo(() => {
    const groups = [];
    const byDate = new Map();
    (scheduleData.items || []).forEach((item) => {
      const dateKey = item.date || todayYMD;
      if (!byDate.has(dateKey)) {
        const list = [];
        byDate.set(dateKey, list);
        groups.push({ date: dateKey, items: list });
      }
      byDate.get(dateKey).push(item);
    });
    return groups;
  }, [scheduleData.items, todayYMD]);

  const itemsByDateMap = useMemo(() => {
    const map = new Map();
    (scheduleData.items || []).forEach((item) => {
      const key = item.date || todayYMD;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    });
    return map;
  }, [scheduleData.items, todayYMD]);

  const calendarGrid = useMemo(() => getMonthDaysGrid(calendarMonthAnchor), [calendarMonthAnchor]);

  const activeDayItems = useMemo(() => {
    return itemsByDateMap.get(activeCalendarDay) || [];
  }, [itemsByDateMap, activeCalendarDay]);

  const hasActiveFilters = Boolean(selectedDate || batchFilter !== 'all' || eventTypeFilter !== 'all');

  const handleResetFilters = () => {
    setSelectedDate('');
    setBatchFilter('all');
    setEventTypeFilter('all');
  };

  const shiftCalendarMonth = (monthsDelta) => {
    const [y, m] = calendarMonthAnchor.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1 + monthsDelta, 1));
    setCalendarMonthAnchor(next.toISOString().slice(0, 10));
  };

  const renderScheduleRow = (item) => {
    const badgeClass = BADGE_STYLES[item.eventType] || BADGE_STYLES.class;
    const modeLocation = formatModeLocation(item.mode || item.demoMode, item.location);
    const statusPillClass = STATUS_PILL_STYLES[item.status] || STATUS_PILL_STYLES.Scheduled;

    return (
      <div
        key={item.id}
        className={`bg-white rounded-xl border p-4 sm:p-5 shadow-2xs hover:shadow-sm transition-all ${
          item.eventType === 'rescheduled'
            ? 'border-amber-200 bg-amber-50/20'
            : 'border-slate-200'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left: Time, Type Badge, Title, Course, Location */}
          <div className="space-y-2.5 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold border border-slate-200">
                <Clock className="w-3.5 h-3.5 text-indigo-600" />
                {item.timeSlot}
              </span>

              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badgeClass}`}>
                {item.badgeLabel}
              </span>

              {item.course && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                  <BookOpen className="w-3 h-3 text-slate-500" />
                  {item.course}
                </span>
              )}

              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                {modeLocation}
              </span>
            </div>

            <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {item.title}
            </h3>

            {/* Class Row Details (Regular Class or Rescheduled Batch Class) */}
            {item.sourceType === 'batch' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-indigo-500" />
                  Trainer: <strong className="text-slate-800">{item.trainerName || trainerDisplayName}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                  Batch Code:
                  <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 text-[11px]">
                    {item.batchCode}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  Students: <strong className="text-slate-800">{item.studentCount ?? 0}</strong>
                </span>
                {item.isRescheduled && (
                  <>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusPillClass}`}>
                      {item.status || 'Rescheduled'}
                    </span>
                    {item.rescheduleNote && (
                      <span className="text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md text-[11px] font-medium">
                        Note: {item.rescheduleNote}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Demo Class Row Details */}
            {item.sourceType === 'demo' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span>
                  Lead: <strong className="text-slate-900">{item.leadName}</strong>
                </span>
                <span>
                  Course: <strong className="text-slate-800">{item.interestedCourse || 'General Program'}</strong>
                </span>
                <span>
                  Counsellor: <strong className="text-slate-800">{item.assignedCounsellor || 'Admissions Desk'}</strong>
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 font-semibold text-[11px]">
                  Demo Mode: {item.demoMode || 'Online'}
                </span>
                {(() => {
                  const InterestIcon = getInterestIcon(item.interestLevel);
                  const interestClass = INTEREST_BADGE_STYLES[item.interestLevel] || INTEREST_BADGE_STYLES.Warm;
                  return (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${interestClass}`}>
                      <InterestIcon className="w-3 h-3" />
                      {item.interestLevel || 'Warm'}
                    </span>
                  );
                })()}
              </div>
            )}

            {/* Meeting / Rescheduled Meeting Row Details */}
            {item.sourceType === 'meeting' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-teal-600" />
                  Attendees: <strong className="text-slate-800">{item.attendeesCount ?? 1}</strong>
                </span>
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusPillClass}`}>
                  {item.status || 'Scheduled'}
                </span>
                {item.rescheduleNote && (
                  <span className="text-slate-700 bg-slate-50 border border-slate-200 px-2.5 py-0.5 rounded-md text-[11px] font-medium">
                    Note: {item.rescheduleNote}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right: Row Action Button */}
          <div className="flex items-center gap-2 shrink-0">
            {item.sourceType === 'batch' && (
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('batches')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-2xs transition-colors"
              >
                <span>View Batch</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {item.sourceType === 'demo' && (
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('demo-classes')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-2xs transition-colors"
              >
                <span>Open Demo Classes</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">My Schedule</h1>
          <p className="text-xs text-slate-500 mt-1">
            Upcoming classes, demo classes, and academic meetings.
          </p>
        </div>

        {/* View Toggle (Today | This Week | Upcoming) + List / Calendar Switch */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-2xs">
            {VIEW_MODES.map((mode) => {
              const active = timeframe === mode.id && !selectedDate;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setSelectedDate('');
                    setTimeframe(mode.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#4F46E5] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                layoutMode === 'list'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                layoutMode === 'calendar'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>Calendar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Top Summary Cards (3) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Today&apos;s Classes</p>
            <p className="text-3xl font-black text-slate-900 mt-1">{scheduleData.summary.todaysClasses}</p>
            <p className="text-[11px] text-slate-500 mt-1">Assigned batch sessions today</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Today&apos;s Demo Classes</p>
            <p className="text-3xl font-black text-slate-900 mt-1">{scheduleData.summary.todaysDemos}</p>
            <p className="text-[11px] text-slate-500 mt-1">Lead demos scheduled today</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-purple-50 border border-purple-100 text-purple-600 flex items-center justify-center shrink-0">
            <Presentation className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Upcoming Meetings / Reschedules</p>
            <p className="text-3xl font-black text-slate-900 mt-1">
              {scheduleData.summary.upcomingMeetingsAndReschedules}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Academic reviews &amp; time updates</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-100 text-teal-600 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
            <Filter className="w-3.5 h-3.5 text-indigo-600" />
            <span>Filters:</span>
          </div>

          {/* Date Picker */}
          <div className="relative flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Filter by date"
              value={selectedDate}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedDate(val);
                if (val) {
                  setActiveCalendarDay(val);
                  setCalendarMonthAnchor(val);
                }
              }}
              className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {selectedDate && (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
                title="Clear date filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Batch Filter */}
          <select
            aria-label="Filter by batch"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Batches</option>
            {availableBatches.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.name} {b.batchCode ? `(${b.batchCode})` : ''}
              </option>
            ))}
          </select>

          {/* Event Type Filter */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            {EVENT_TYPE_FILTERS.map((et) => (
              <button
                key={et.id}
                type="button"
                onClick={() => setEventTypeFilter(et.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  eventTypeFilter === et.id
                    ? 'bg-white text-indigo-700 shadow-2xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {et.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors"
            >
              Reset Filters
            </button>
          )}
          <button
            type="button"
            onClick={fetchSchedule}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 rounded-lg border border-slate-200 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-center gap-2.5 text-xs text-rose-700 font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Content: List View OR Calendar View */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="bg-white rounded-xl border border-slate-200 p-5 animate-pulse space-y-3">
              <div className="flex items-center gap-2">
                <div className="h-6 w-32 bg-slate-200 rounded-lg" />
                <div className="h-5 w-20 bg-slate-200 rounded-full" />
              </div>
              <div className="h-5 w-64 bg-slate-200 rounded" />
              <div className="h-4 w-96 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : layoutMode === 'list' ? (
        groupedByDate.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center shadow-2xs">
            <CalendarDays className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-slate-800">
              No classes or meetings scheduled for this period.
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Switch to &ldquo;This Week&rdquo; or &ldquo;Upcoming&rdquo;, or adjust your date and event filters to inspect other sessions.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-colors"
              >
                Clear Active Filters
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {groupedByDate.map((group) => (
              <section key={group.date} className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#4F46E5]" />
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                      {formatDateHeading(group.date, todayYMD)}
                    </h2>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {group.items.length} {group.items.length === 1 ? 'session' : 'sessions'}
                  </span>
                </div>
                <div className="space-y-3">
                  {group.items.map((item) => renderScheduleRow(item))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : (
        /* Calendar View */
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-bold text-slate-900">{calendarGrid.monthLabel}</h2>
                <button
                  type="button"
                  onClick={() => {
                    setCalendarMonthAnchor(todayYMD);
                    setActiveCalendarDay(todayYMD);
                  }}
                  className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md border border-indigo-200 transition-colors"
                >
                  Today
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(-1)}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(1)}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-500 uppercase tracking-wider text-center">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <div key={d} className="py-2.5">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
              {calendarGrid.cells.map((cell) => {
                const dayEvents = itemsByDateMap.get(cell.ymd) || [];
                const isToday = cell.ymd === todayYMD;
                const isSelected = cell.ymd === activeCalendarDay;
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    onClick={() => setActiveCalendarDay(cell.ymd)}
                    className={`min-h-[104px] p-2 text-left flex flex-col gap-1 transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/60 ring-2 ring-inset ring-indigo-500'
                        : cell.inMonth
                          ? 'bg-white hover:bg-slate-50'
                          : 'bg-slate-50/50 text-slate-400 hover:bg-slate-100/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                          isToday
                            ? 'bg-[#4F46E5] text-white'
                            : cell.inMonth
                              ? 'text-slate-800'
                              : 'text-slate-400'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>
                      {dayEvents.length > 0 && (
                        <span className="text-[10px] font-bold text-slate-500">
                          {dayEvents.length}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 mt-0.5 overflow-hidden">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <div
                          key={ev.id}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border truncate ${
                            BADGE_STYLES[ev.eventType] || BADGE_STYLES.class
                          }`}
                          title={`${ev.timeSlot} — ${ev.title}`}
                        >
                          {ev.timeSlot.split('-')[0].trim()} {ev.title}
                        </div>
                      ))}
                      {dayEvents.length > 3 && (
                        <div className="text-[10px] font-bold text-indigo-600 px-1">
                          +{dayEvents.length - 3} more
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Details Below Calendar */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Schedule for {formatDateHeading(activeCalendarDay, todayYMD)}
              </h3>
              <span className="text-[11px] font-semibold text-slate-500">
                {activeDayItems.length} {activeDayItems.length === 1 ? 'session' : 'sessions'}
              </span>
            </div>

            {activeDayItems.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
                <p className="text-sm font-bold text-slate-700">
                  No classes or meetings scheduled for this period.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeDayItems.map((item) => renderScheduleRow(item))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
