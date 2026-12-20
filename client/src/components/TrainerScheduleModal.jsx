import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Calendar,
  Clock,
  MapPin,
  Trash2,
  Layers,
  BookOpen,
} from 'lucide-react';
import { deriveScheduleSlotsFromBatches, parseTimeRangeMinutes } from '../utils/batchSchedule';

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function TrainerScheduleModal({
  isOpen,
  onClose,
  trainer,
  batches = [],
  onUpdateTrainerSchedule,
}) {
  const [customSlots, setCustomSlots] = useState(() => trainer?.schedule || []);
  const [selectedDay, setSelectedDay] = useState('All');

  React.useEffect(() => {
    if (trainer) {
      setCustomSlots(trainer.schedule || []);
    }
  }, [trainer]);

  const assignedBatchObjects = useMemo(() => {
    if (!trainer) return [];
    const nameSet = new Set((trainer.assignedBatches || []).map((b) => String(b).trim().toLowerCase()));
    return (batches || []).filter(
      (b) =>
        (b.trainerId != null && trainer.id != null && Number(b.trainerId) === Number(trainer.id)) ||
        (b.name && nameSet.has(String(b.name).trim().toLowerCase()))
    );
  }, [trainer, batches]);

  const derivedBatchSlots = useMemo(
    () => deriveScheduleSlotsFromBatches(assignedBatchObjects),
    [assignedBatchObjects]
  );

  // Use live batch-derived schedule when batches are linked; fall back to stored custom slots only for legacy unlinked slots
  const effectiveSlots = useMemo(() => {
    if (derivedBatchSlots.length > 0) {
      const batchSlotKeys = new Set(derivedBatchSlots.map((s) => `${s.day}|${s.batch}`));
      const extraLegacy = (customSlots || []).filter(
        (s) => s.batch && !batchSlotKeys.has(`${s.day}|${s.batch}`)
      );
      return [...derivedBatchSlots, ...extraLegacy];
    }
    return customSlots || [];
  }, [derivedBatchSlots, customSlots]);

  if (!isOpen || !trainer) return null;

  const handleRemoveLegacySlot = (slotId) => {
    const updated = customSlots.filter((s) => s.id !== slotId);
    setCustomSlots(updated);
    if (onUpdateTrainerSchedule) {
      onUpdateTrainerSchedule(trainer.id, updated);
    }
  };

  const filteredSlots =
    selectedDay === 'All'
      ? effectiveSlots
      : effectiveSlots.filter((s) => s.day === selectedDay);

  const modalContent = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full my-auto overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center font-bold text-sm shadow-2xs">
              {(trainer.name || 'T').charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-900 text-base">{trainer.name}&rsquo;s Class Schedule</h3>
                <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                  {trainer.employeeId}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {trainer.role} • Auto-synced from {assignedBatchObjects.length} assigned {assignedBatchObjects.length === 1 ? 'batch' : 'batches'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Day Tabs */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto select-none">
          <button
            type="button"
            onClick={() => setSelectedDay('All')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              selectedDay === 'All'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            All Days ({effectiveSlots.length})
          </button>
          {DAYS_OF_WEEK.map((day) => {
            const count = effectiveSlots.filter((s) => s.day === day).length;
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

        {/* Schedule List */}
        <div className="p-6 overflow-y-auto space-y-3">
          {assignedBatchObjects.length > 0 && (
            <div className="flex items-center justify-between text-[11px] bg-indigo-50/70 border border-indigo-200 rounded-xl px-3.5 py-2 text-indigo-800 font-medium">
              <span>Schedules are automatically pulled from the trainer&rsquo;s assigned batches.</span>
              <span className="font-bold">{assignedBatchObjects.length} Active</span>
            </div>
          )}

          {filteredSlots.length === 0 ? (
            <div className="py-10 text-center text-slate-400 space-y-2">
              <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-semibold text-slate-600 text-xs">No class sessions scheduled for this day</p>
              <p className="text-[11px] text-slate-400">
                Assign a batch to this trainer in Edit Profile or Batches to populate their timetable automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredSlots.map((slot) => {
                const isBatchDerived = Boolean(slot.batchId);
                const displayTime = parseTimeRangeMinutes(slot.time)?.displayTime || slot.time;
                return (
                  <div
                    key={slot.id}
                    className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                          {slot.day}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                          <Clock className="w-3.5 h-3.5 text-indigo-600" />
                          {displayTime}
                        </span>
                        {slot.batchCode && (
                          <span className="text-[10px] font-mono font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                            {slot.batchCode}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <Layers className="w-3.5 h-3.5 text-slate-400" />
                          {slot.batch || 'Batch Session'}
                        </span>
                        {slot.course && (
                          <span className="inline-flex items-center gap-1 text-[11px]">
                            <BookOpen className="w-3 h-3 text-slate-400" />
                            {slot.course}
                          </span>
                        )}
                        {(slot.mode || slot.room) && (
                          <span className="inline-flex items-center gap-1 text-[11px]">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {[slot.mode, slot.room].filter(Boolean).join(' - ')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isBatchDerived ? (
                        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Batch Synced
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRemoveLegacySlot(slot.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors border border-transparent hover:border-rose-200"
                          title="Remove Legacy Slot"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500 font-medium">
            Total weekly sessions: <strong className="text-slate-800">{effectiveSlots.length} sessions/week</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
}
