import React, { useMemo, useState } from 'react';
import { CalendarDays, Clock, MapPin, BookOpen, Layers, Lock } from 'lucide-react';

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function TrainerScheduleModule({ trainers = [], currentUser }) {
  const [selectedDay, setSelectedDay] = useState('All');

  const trainerProfile = useMemo(() => {
    if (!currentUser || !Array.isArray(trainers)) return null;
    const tid = currentUser.trainer_id ?? currentUser.trainerId ?? null;
    const userEmail = String(currentUser.email || '').trim().toLowerCase();
    const userName = String(currentUser.name || '').trim().toLowerCase();

    if (tid != null) {
      const byId = trainers.find((t) => String(t.id) === String(tid));
      if (byId) return byId;
    }
    if (userEmail) {
      const byEmail = trainers.find((t) => String(t.email || '').trim().toLowerCase() === userEmail);
      if (byEmail) return byEmail;
    }
    if (userName) {
      const byName = trainers.find((t) => String(t.name || '').trim().toLowerCase() === userName);
      if (byName) return byName;
    }
    return null;
  }, [trainers, currentUser]);

  const scheduleSlots = useMemo(() => {
    const raw = Array.isArray(trainerProfile?.schedule) ? trainerProfile.schedule : [];
    return [...raw].sort((a, b) => {
      const dayDiff = DAYS_OF_WEEK.indexOf(a.day) - DAYS_OF_WEEK.indexOf(b.day);
      if (dayDiff !== 0) return dayDiff;
      return String(a.time || '').localeCompare(String(b.time || ''));
    });
  }, [trainerProfile]);

  const filteredSlots = useMemo(() => {
    if (selectedDay === 'All') return scheduleSlots;
    return scheduleSlots.filter((s) => s.day === selectedDay);
  }, [scheduleSlots, selectedDay]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-slate-900">My Class Schedule</h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                <Lock className="w-3 h-3" />
                Read Only
              </span>
              {trainerProfile?.employeeId && (
                <span className="text-[11px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                  {trainerProfile.employeeId}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {trainerProfile
                ? `${trainerProfile.name} • ${trainerProfile.role || 'Trainer'} • ${scheduleSlots.length} ${
                    scheduleSlots.length === 1 ? 'session' : 'sessions'
                  }/week`
                : 'Weekly assigned timetable and class slots'}
            </p>
          </div>
        </div>
      </div>

      {/* Day Filter Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSelectedDay('All')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              selectedDay === 'All'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            All Days ({scheduleSlots.length})
          </button>
          {DAYS_OF_WEEK.map((day) => {
            const count = scheduleSlots.filter((s) => s.day === day).length;
            const isSelected = selectedDay === day;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{day.slice(0, 3)}</span>
                {count > 0 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      isSelected ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Schedule Content */}
        <div className="p-5">
          {filteredSlots.length === 0 ? (
            <div className="py-14 text-center">
              <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <CalendarDays className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-700">
                {selectedDay === 'All' ? 'No schedule sessions assigned yet' : `No classes scheduled for ${selectedDay}`}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Your weekly class timetable will appear here once updated by administration.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredSlots.map((slot, idx) => (
                <div
                  key={slot.id || `${slot.day}-${slot.time}-${idx}`}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white transition-colors space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 text-[11px] font-bold rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {slot.day || 'Unscheduled Day'}
                    </span>
                    {slot.mode && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 text-slate-600">
                        {slot.mode}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Clock className="w-4 h-4 text-indigo-500 shrink-0" />
                    <span>{slot.time || 'Time not set'}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate font-medium">
                        {slot.batch || slot.course || 'Batch / Course not specified'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{slot.room || 'Room / Lab not specified'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
