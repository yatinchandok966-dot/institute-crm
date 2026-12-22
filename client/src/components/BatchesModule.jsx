import React, { useState } from 'react';
import { CalendarDays, Plus, Clock, Search, MapPin, User, Edit3, Trash2, CheckCircle2, BookOpen, Users, Calendar } from 'lucide-react';
import { isMatchCourse } from './CoursesModule';

export default function BatchesModule({
  batches = [],
  courses = [],
  admissions = [],
  students = [],
  trainers = [],
  userRole = 'director',
  currentUser = null,
  onOpenNewBatch,
  onEditBatch,
  onDeleteBatch,
  onViewCalendar,
  onManageStudents
}) {
  const isTrainer = String(userRole || '').toLowerCase() === 'trainer';
  const [statusFilter, setStatusFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Scope batches strictly to the logged-in trainer when in Trainer Panel
  const visibleBatches = isTrainer
    ? (() => {
        const userTrainerId = currentUser?.trainer_id != null ? Number(currentUser.trainer_id) : null;
        const userEmail = String(currentUser?.email || '').trim().toLowerCase();
        const userName = String(currentUser?.name || '').trim().toLowerCase();

        const matchedTrainer = (trainers || []).find((t) => {
          if (!t) return false;
          if (userTrainerId && Number(t.id) === userTrainerId) return true;
          if (userEmail && String(t.email || '').trim().toLowerCase() === userEmail) return true;
          if (userName && String(t.name || '').trim().toLowerCase() === userName) return true;
          return false;
        });

        const targetTrainerId = matchedTrainer?.id != null ? Number(matchedTrainer.id) : userTrainerId;
        const targetTrainerName = String(matchedTrainer?.name || currentUser?.name || '').trim().toLowerCase();
        const trainerAssignedCourses = Array.isArray(matchedTrainer?.assignedCourses)
          ? matchedTrainer.assignedCourses.filter(Boolean)
          : [];

        return (batches || []).filter((b) => {
          if (!b) return false;
          const isTrainerBatch =
            (targetTrainerId && b.trainerId != null && Number(b.trainerId) === targetTrainerId) ||
            (targetTrainerName && String(b.instructor || '').trim().toLowerCase() === targetTrainerName);
          if (!isTrainerBatch) return false;

          // If trainer has assigned courses, ensure the batch's course is actually assigned to this trainer
          if (trainerAssignedCourses.length > 0 && b.course) {
            return trainerAssignedCourses.some((ac) => isMatchCourse(ac, { name: b.course }));
          }
          return true;
        });
      })()
    : batches;

  const getBatchEnrolled = (batch) => {
    if (!batch) return 0;
    const bName = (batch.name || '').trim().toLowerCase();
    const hasLoadedRoster = (admissions && admissions.length > 0) || (students && students.length > 0);
    if (!hasLoadedRoster) {
      return batch.enrolled || 0;
    }

    const uniqueKeys = new Set();
    const makeKey = (rec) => {
      const phone10 = String(rec.phone || '').replace(/\D/g, '').slice(-10);
      const course = (rec.course || '').trim().toLowerCase();
      if (phone10) return `p:${phone10}|c:${course}`;
      const admNo = (rec.admissionNo || rec.admission_no || '').trim().toLowerCase();
      if (admNo) return `a:${admNo}`;
      const sid = (rec.studentId || '').trim().toLowerCase();
      if (sid) return `s:${sid}`;
      return `n:${String(rec.studentName || rec.name || rec.id || '').trim().toLowerCase()}`;
    };

    (admissions || []).forEach(a => {
      if (a.student_deleted || a.deleted_at) return;
      const lc = a.lifecycleStatus || 'Active';
      if (['Dropped', 'Completed', 'Transferred'].includes(lc)) return;
      const aBatch = (a.batch || '').trim().toLowerCase();
      if (aBatch && aBatch === bName) {
        uniqueKeys.add(makeKey(a));
      }
    });

    (students || []).forEach(s => {
      const lc = s.lifecycleStatus || 'Active';
      if (['Dropped', 'Completed', 'Transferred'].includes(lc)) return;
      const sBatch = (s.batch || '').trim().toLowerCase();
      if (sBatch && sBatch === bName) {
        uniqueKeys.add(makeKey(s));
      }
    });

    return uniqueKeys.size;
  };

  const filteredBatches = visibleBatches.filter(b => {
    const matchesStatus = statusFilter === 'All' || b.status === statusFilter;
    const query = searchQuery.toLowerCase();
    const matchesSearch = 
      (b.name && b.name.toLowerCase().includes(query)) ||
      (b.course && b.course.toLowerCase().includes(query)) ||
      (b.instructor && b.instructor.toLowerCase().includes(query)) ||
      (b.batchCode && b.batchCode.toLowerCase().includes(query));
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {isTrainer ? 'My Batches' : 'Batches & Cohort Schedules'}
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
              {visibleBatches.length} {isTrainer ? 'Assigned' : 'Total'} Batches
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isTrainer
              ? 'Read-only view of your assigned cohorts, lecture timings, and classroom schedules.'
              : 'Monitor seat filling rates, instructor allocations, lecture timings, and classroom schedules.'}
          </p>
        </div>

        {!isTrainer && (
          <button
            onClick={onOpenNewBatch}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>New Batch</span>
          </button>
        )}
      </div>

      {/* Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search batches by name, course, trainer, code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-1.5">
          {['All', 'Upcoming', 'Ongoing', 'Completed'].map(st => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${statusFilter === st
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Batches Grid */}
      {filteredBatches.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
          <CalendarDays className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-slate-700">No Batches Found</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Try changing the filter or click "New Batch" to schedule a new cohort.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredBatches.map(batch => {
            const currentEnrolled = getBatchEnrolled(batch);
            const fillPercentage = Math.round((currentEnrolled / (batch.capacity || 1)) * 100);
            const seatsLeft = (batch.capacity || 25) - currentEnrolled;

            return (
              <div
                key={batch.id}
                className="bg-white rounded-xl border border-slate-200 shadow-xs hover:shadow-md transition-shadow p-5 flex flex-col justify-between space-y-4 relative group"
              >
                {/* Actions Overlay */}
                <div className="absolute top-3 right-3 flex items-center gap-1">
                  <button
                    onClick={() => onViewCalendar && onViewCalendar(batch)}
                    className="p-1.5 bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 rounded-md transition-colors"
                    title={isTrainer ? 'View Timetable' : 'View Timetable / Reschedule'}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                  </button>
                  {!isTrainer && (
                    <>
                      <button
                        onClick={() => onManageStudents && onManageStudents(batch)}
                        className="p-1.5 bg-slate-100 hover:bg-emerald-50 text-slate-600 hover:text-emerald-600 rounded-md transition-colors"
                        title="Manage Students"
                      >
                        <Users className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onEditBatch && onEditBatch(batch)}
                        className="p-1.5 bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 rounded-md transition-colors"
                        title="Edit Batch"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteBatch && onDeleteBatch(batch)}
                        className="p-1.5 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 rounded-md transition-colors"
                        title="Delete Batch"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>

                <div className="space-y-3 pt-2">
                  {/* Status & Mode & Code */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                      batch.status === 'Ongoing' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 
                      batch.status === 'Completed' ? 'bg-slate-100 text-slate-600 border-slate-300' : 
                      'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      {batch.status || 'Upcoming'}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700">
                      {batch.mode || 'Classroom'}
                    </span>
                    <span className="text-[10px] font-mono text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 ml-auto">
                      {batch.batchCode || `BATCH-${batch.id}`}
                    </span>
                  </div>

                  {/* Batch Name & Course */}
                  <div>
                    <h3 className="font-bold text-slate-900 text-base leading-tight">
                      {batch.name}
                    </h3>
                    <p className="text-xs text-indigo-700 font-semibold mt-1 flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5" />
                      {batch.course}
                    </p>
                  </div>

                  {/* Trainer Info */}
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100 text-xs flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-[10px] shrink-0">
                      {(batch.instructor || 'T').charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 font-bold uppercase block leading-none mb-0.5">Trainer</span>
                      <p className="font-semibold text-slate-800 leading-none">{batch.instructor || 'Not Assigned'}</p>
                    </div>
                  </div>

                  {/* Timing & Days */}
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate" title={batch.timing}>{batch.timing}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CalendarDays className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate" title={batch.workingDays}>{batch.workingDays || 'Mon-Fri'}</span>
                    </div>
                  </div>

                  {/* Dates */}
                  <div className="flex items-center justify-between text-[11px] bg-slate-50/50 p-2 rounded-lg border border-slate-100">
                    <div>
                      <span className="text-slate-400 font-medium block">Start Date</span>
                      <strong className="text-slate-800">{batch.startDate || 'TBD'}</strong>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 font-medium block">End Date</span>
                      <strong className="text-slate-800">{batch.endDate || 'TBD'}</strong>
                    </div>
                  </div>
                </div>

                {/* Seat Capacity Progress */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-500">Seat Capacity:</span>
                    <span className="text-slate-900">
                      {currentEnrolled} / {batch.capacity || 25} ({fillPercentage}%)
                    </span>
                  </div>

                  <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${fillPercentage >= 90 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                      style={{ width: `${Math.min(100, fillPercentage)}%` }}
                    ></div>
                  </div>

                  <div className="flex justify-between items-center text-[11px] text-slate-400">
                    <span>{seatsLeft > 0 ? `${seatsLeft} seats remaining` : 'Batch Full'}</span>
                    <span className="font-medium text-slate-600 flex items-center gap-1">
                       <MapPin className="w-3 h-3" /> {batch.room || 'Room 1'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}