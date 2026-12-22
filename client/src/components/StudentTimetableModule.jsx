import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Table as TableIcon,
  Clock,
  MapPin,
  User,
  Bell,
  AlertTriangle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  History,
  Lock,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  BookOpen,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function getTodayYMD() {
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
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function formatDisplayDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function getMonthGrid(anchorYMD) {
  const [y, m] = (anchorYMD || getTodayYMD()).split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const lastDay = new Date(Date.UTC(y, m, 0));
  const startOffset = (firstDay.getUTCDay() + 6) % 7; // Mon=0
  const daysInMonth = lastDay.getUTCDate();
  const cells = [];

  for (let i = 0; i < startOffset; i += 1) {
    cells.push({ date: null, inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const ymd = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    cells.push({ date: ymd, dayNumber: day, inMonth: true, isSunday: dow === 0 });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: null, inMonth: false });
  }
  return cells;
}

function getWeekDates(anchorYMD) {
  const [y, m, d] = (anchorYMD || getTodayYMD()).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const offsetToMon = dow === 0 ? -6 : 1 - dow;
  const monday = addDaysYMD(anchorYMD, offsetToMon);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysYMD(monday, i);
    const [cy, cm, cd] = date.split('-').map(Number);
    const cDow = new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay();
    return {
      date,
      dayNumber: cd,
      isSunday: cDow === 0,
      label: new Date(Date.UTC(cy, cm - 1, cd)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    };
  });
}

function getStatusBadge(status) {
  const s = String(status || 'Scheduled').toLowerCase();
  if (s === 'cancelled') {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (s === 'rescheduled') {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (s === 'completed') {
    return 'bg-slate-100 text-slate-700 border-slate-200';
  }
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

export default function StudentTimetableModule() {
  const [viewMode, setViewMode] = useState('calendar'); // 'calendar' | 'table'
  const [calendarScale, setCalendarScale] = useState('monthly'); // 'monthly' | 'weekly'
  const [anchorDate, setAnchorDate] = useState(() => getTodayYMD());
  const [selectedDay, setSelectedDay] = useState(() => getTodayYMD());
  const [tableScope, setTableScope] = useState('upcoming'); // 'upcoming' | 'history' | 'all'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState({
    today: getTodayYMD(),
    batches: [],
    sessions: [],
    reminders: [],
    changes: [],
    history: [],
  });

  const loadTimetable = async (monthStr) => {
    try {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      if (monthStr) params.set('month', monthStr);
      const res = await apiFetch(`/api/student/timetable?${params.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || 'Failed to load timetable');
      }
      setData(json.data);
    } catch (err) {
      setError(err.message || 'Unable to load timetable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTimetable(anchorDate.slice(0, 7));
  }, [anchorDate]);

  const todayYmd = data.today || getTodayYMD();

  const sessionsByDate = useMemo(() => {
    const map = new Map();
    (data.sessions || []).forEach((s) => {
      if (!map.has(s.date)) map.set(s.date, []);
      map.get(s.date).push(s);
    });
    return map;
  }, [data.sessions]);

  const monthGrid = useMemo(() => getMonthGrid(anchorDate), [anchorDate]);
  const weekDates = useMemo(() => getWeekDates(anchorDate), [anchorDate]);
  const selectedDaySessions = useMemo(() => sessionsByDate.get(selectedDay) || [], [sessionsByDate, selectedDay]);

  const tableRows = useMemo(() => {
    if (tableScope === 'history') return data.history || [];
    if (tableScope === 'upcoming') {
      return (data.sessions || []).filter((s) => s.date >= todayYmd);
    }
    return data.sessions || [];
  }, [data.sessions, data.history, tableScope, todayYmd]);

  const shiftPeriod = (delta) => {
    if (calendarScale === 'weekly') {
      const next = addDaysYMD(anchorDate, delta * 7);
      setAnchorDate(next);
      setSelectedDay(next);
    } else {
      const [y, m] = anchorDate.split('-').map(Number);
      const next = new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 10);
      setAnchorDate(next);
    }
  };

  const periodTitle = useMemo(() => {
    if (calendarScale === 'weekly') {
      const first = weekDates[0]?.date;
      const last = weekDates[6]?.date;
      return `${formatDisplayDate(first)} — ${formatDisplayDate(last)}`;
    }
    const [y, m] = anchorDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [calendarScale, anchorDate, weekDates]);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto bg-slate-50/50 min-h-screen">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">My Timetable</h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold">
              <Lock className="w-3 h-3" />
              Read Only
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            View your batch schedule, upcoming class reminders, holidays, and any rescheduled or cancelled sessions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                viewMode === 'calendar' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Calendar View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                viewMode === 'table' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>Tabular View</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadTimetable(anchorDate.slice(0, 7))}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 rounded-xl border border-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Reminders & Timetable Change/Cancellation Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Upcoming Class Reminders</h2>
            </div>
            <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
              Next 7 Days: {(data.reminders || []).length}
            </span>
          </div>
          {(data.reminders || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-2">No upcoming classes scheduled in the next 7 days.</p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {(data.reminders || []).slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      {r.course} &bull; {r.batchName}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {r.date === todayYmd ? 'Today' : formatDisplayDate(r.date)} &bull; {r.timeSlot}
                    </p>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">
                    {r.locationOrLink}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h2 className="text-sm font-bold text-slate-900">Timetable Changes &amp; Cancellations</h2>
            </div>
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
              {(data.changes || []).length} Updates
            </span>
          </div>
          {(data.changes || []).length === 0 ? (
            <p className="text-xs text-slate-400 py-2">No rescheduled or cancelled classes at this time.</p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {(data.changes || []).slice(0, 4).map((chg) => (
                <div
                  key={chg.id}
                  className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                    chg.isCancelled ? 'bg-rose-50/60 border-rose-200' : 'bg-amber-50/60 border-amber-200'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      {formatDisplayDate(chg.date)} &bull; {chg.course}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">{chg.rescheduleNote}</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${getStatusBadge(chg.status)}`}>
                    {chg.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-center gap-2 text-xs text-rose-700 font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-14 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <p className="text-xs mt-2">Loading your batch timetable...</p>
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Calendar Grid */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftPeriod(-1)}
                  className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600"
                  aria-label="Previous"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold text-slate-900 min-w-[160px] text-center">{periodTitle}</span>
                <button
                  type="button"
                  onClick={() => shiftPeriod(1)}
                  className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600"
                  aria-label="Next"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                {['monthly', 'weekly'].map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => setCalendarScale(scale)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold capitalize ${
                      calendarScale === scale ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {scale}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4">
              <div className="grid grid-cols-7 gap-1.5 mb-2 text-center text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>

              {calendarScale === 'monthly' ? (
                <div className="grid grid-cols-7 gap-1.5">
                  {monthGrid.map((cell, idx) => {
                    if (!cell.inMonth) {
                      return <div key={`empty-${idx}`} className="h-20 rounded-xl bg-slate-50/60" />;
                    }
                    const dayItems = sessionsByDate.get(cell.date) || [];
                    const isSelected = selectedDay === cell.date;
                    const isToday = todayYmd === cell.date;
                    const isHoliday = cell.isSunday && dayItems.length === 0;

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        onClick={() => setSelectedDay(cell.date)}
                        className={`h-20 p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/40'
                            : isHoliday
                              ? 'border-slate-200 bg-slate-50/80 hover:border-slate-300'
                              : 'border-slate-200 bg-white hover:border-indigo-300'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`text-xs font-bold ${
                              isToday
                                ? 'px-1.5 py-0.5 rounded-md bg-indigo-600 text-white'
                                : 'text-slate-800'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                          {isHoliday && (
                            <span className="text-[9px] font-bold text-slate-400 uppercase">Holiday</span>
                          )}
                        </div>

                        <div className="space-y-0.5 w-full overflow-hidden">
                          {dayItems.slice(0, 2).map((s) => (
                            <div
                              key={s.id}
                              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold truncate border ${getStatusBadge(s.status)}`}
                            >
                              {s.startTime} {s.course}
                            </div>
                          ))}
                          {dayItems.length > 2 && (
                            <div className="text-[9px] font-bold text-indigo-600 px-1">
                              +{dayItems.length - 2} more
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
                  {weekDates.map((wd) => {
                    const dayItems = sessionsByDate.get(wd.date) || [];
                    const isSelected = selectedDay === wd.date;
                    const isHoliday = wd.isSunday && dayItems.length === 0;
                    return (
                      <button
                        key={wd.date}
                        type="button"
                        onClick={() => setSelectedDay(wd.date)}
                        className={`min-h-[150px] p-2.5 rounded-xl border text-left flex flex-col gap-2 transition-all ${
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/30'
                            : 'border-slate-200 bg-white hover:border-indigo-300'
                        }`}
                      >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                          <span className="text-[11px] font-bold text-slate-500">{wd.label}</span>
                          <span className={`text-xs font-bold ${wd.date === todayYmd ? 'text-indigo-600' : 'text-slate-900'}`}>
                            {wd.dayNumber}
                          </span>
                        </div>
                        {isHoliday ? (
                          <span className="text-[10px] font-semibold text-slate-400">Holiday / Off Day</span>
                        ) : dayItems.length === 0 ? (
                          <span className="text-[10px] text-slate-400">No classes</span>
                        ) : (
                          <div className="space-y-1.5">
                            {dayItems.map((s) => (
                              <div key={s.id} className={`p-1.5 rounded-lg border text-[10px] ${getStatusBadge(s.status)}`}>
                                <p className="font-bold truncate">{s.course}</p>
                                <p className="opacity-80">{s.startTime}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Legend */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Scheduled / Completed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Rescheduled
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Cancelled
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300" /> Holiday / Off Day
                </span>
              </div>
            </div>
          </div>

          {/* Selected Day Details Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 flex flex-col gap-4 h-fit">
            <div className="border-b border-slate-100 pb-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">Selected Date</p>
              <h3 className="text-base font-bold text-slate-900 mt-0.5">{formatDisplayDate(selectedDay)}</h3>
            </div>

            {selectedDaySessions.length === 0 ? (
              <div className="py-10 text-center">
                <CalendarDays className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-600">No classes scheduled</p>
                <p className="text-[11px] text-slate-400 mt-1">Select another date to inspect class details.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDaySessions.map((s) => (
                  <div key={s.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{s.course}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadge(s.status)}`}>
                        {s.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-indigo-700 font-semibold">{s.batchName} ({s.batchCode})</p>
                    <div className="space-y-1 text-[11px] text-slate-600 pt-1">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span className={s.isCancelled ? 'line-through text-slate-400' : ''}>{s.timeSlot}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>Trainer: {s.trainerName}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{s.mode} &bull; {s.locationOrLink}</span>
                      </div>
                    </div>
                    {s.rescheduleNote && (
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                        {s.rescheduleNote}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Tabular View */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Class Timetable &amp; History</h2>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {[
                { id: 'upcoming', label: 'Upcoming Classes' },
                { id: 'history', label: 'Previous Class History' },
                { id: 'all', label: 'All Sessions' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTableScope(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    tableScope === tab.id ? 'bg-white text-indigo-700 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Class Date</th>
                  <th className="px-5 py-3">Course / Subject</th>
                  <th className="px-5 py-3">Trainer</th>
                  <th className="px-5 py-3">Start Time</th>
                  <th className="px-5 py-3">End Time</th>
                  <th className="px-5 py-3">Classroom / Meeting Link</th>
                  <th className="px-5 py-3">Class Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {tableRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-600">No classes found in this view</p>
                    </td>
                  </tr>
                ) : (
                  tableRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-5 py-3.5 text-slate-800 font-semibold whitespace-nowrap">
                        {formatDisplayDate(row.date)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-bold text-slate-900">{row.course}</div>
                        <div className="text-[11px] text-slate-500">{row.batchName}</div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">{row.trainerName}</td>
                      <td className="px-5 py-3.5 font-mono text-slate-800 whitespace-nowrap">{row.startTime}</td>
                      <td className="px-5 py-3.5 font-mono text-slate-800 whitespace-nowrap">{row.endTime}</td>
                      <td className="px-5 py-3.5 text-slate-600">
                        <div>{row.locationOrLink}</div>
                        <div className="text-[10px] text-slate-400">{row.mode}</div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadge(row.status)}`}>
                          {row.status}
                        </span>
                        {row.rescheduleNote && (
                          <p className="text-[10px] text-amber-700 mt-1 max-w-[200px] truncate" title={row.rescheduleNote}>
                            {row.rescheduleNote}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
