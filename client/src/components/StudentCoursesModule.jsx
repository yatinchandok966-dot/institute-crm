import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Layers,
  Clock,
  Calendar,
  CalendarDays,
  User,
  MapPin,
  Search,
  Eye,
  X,
  CheckCircle2,
  FileText,
  ArrowRightLeft,
  Loader2,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function formatDate(val) {
  if (!val) return 'TBD';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).split('T')[0] || 'TBD';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getStatusPillClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'active' || s === 'ongoing' || s === 'enrolled') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'completed') {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  if (s === 'on hold' || s === 'upcoming') {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (s === 'dropped' || s === 'cancelled') {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export default function StudentCoursesModule({ onRequestChange }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [selectedItem, setSelectedItem] = useState(null);

  useEffect(() => {
    let active = true;
    const loadCourses = async () => {
      try {
        setLoading(true);
        setError('');
        const res = await apiFetch('/api/student/courses');
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || 'Failed to load enrolled courses and batches');
        }
        if (active) {
          setItems(Array.isArray(json.data) ? json.data : []);
        }
      } catch (err) {
        if (active) setError(err.message || 'Unable to load enrolled courses and batches.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadCourses();
    return () => {
      active = false;
    };
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchesStatus =
        statusFilter === 'All' ||
        String(item.status || '').toLowerCase() === statusFilter.toLowerCase();
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        String(item.course?.name || '').toLowerCase().includes(q) ||
        String(item.course?.code || '').toLowerCase().includes(q) ||
        String(item.course?.trainerName || '').toLowerCase().includes(q) ||
        String(item.batch?.name || '').toLowerCase().includes(q) ||
        String(item.batch?.batchCode || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, statusFilter]);

  const detailsModal =
    selectedItem &&
    typeof document !== 'undefined' &&
    createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full my-auto overflow-hidden flex flex-col max-h-[90vh]">
          {/* Modal Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100">
                  {selectedItem.course?.category || 'Course'}
                </span>
                <span className="text-[11px] font-mono font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                  {selectedItem.course?.code}
                </span>
                <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${getStatusPillClass(selectedItem.status)}`}>
                  {selectedItem.status}
                </span>
              </div>
              <h3 className="text-lg font-bold text-slate-900 mt-1.5 truncate">
                {selectedItem.course?.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Close details"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Modal Body */}
          <div className="p-6 overflow-y-auto space-y-6">
            {/* Course Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Duration</p>
                <p className="text-sm font-bold text-slate-900 mt-1">
                  {selectedItem.course?.durationWeeks ? `${selectedItem.course.durationWeeks} Weeks` : 'TBD'}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Enrolled On</p>
                <p className="text-sm font-bold text-slate-900 mt-1">
                  {formatDate(selectedItem.enrollmentDate)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Completion</p>
                <p className="text-sm font-bold text-indigo-700 mt-1">
                  {selectedItem.completionPercentage ?? 0}%
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Course Trainer</p>
                <p className="text-xs font-bold text-slate-900 mt-1 truncate">
                  {selectedItem.course?.trainerName || 'Unassigned'}
                </p>
              </div>
            </div>

            {/* Completion Bar */}
            <div>
              <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
                <span className="text-slate-600">Course Completion Progress</span>
                <span className="text-indigo-700">{selectedItem.completionPercentage ?? 0}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all"
                  style={{ width: `${selectedItem.completionPercentage ?? 0}%` }}
                />
              </div>
            </div>

            {/* Batch Details Section */}
            <div className="space-y-2.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-indigo-600" />
                <span>Assigned Batch Details</span>
              </h4>

              {selectedItem.batch ? (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{selectedItem.batch.name}</p>
                      <span className="inline-block mt-1 text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                        {selectedItem.batch.batchCode}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-white border border-slate-200 text-slate-700">
                        {selectedItem.batch.mode}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${getStatusPillClass(selectedItem.batch.status)}`}>
                        {selectedItem.batch.status}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-200/70">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Start Date</span>
                      <strong className="text-slate-800">{formatDate(selectedItem.batch.startDate)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">End Date</span>
                      <strong className="text-slate-800">{formatDate(selectedItem.batch.endDate)}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Batch Trainer</span>
                      <strong className="text-slate-800">{selectedItem.batch.trainerName}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Timings</span>
                      <strong className="text-slate-800">{selectedItem.batch.timing}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Class Days</span>
                      <strong className="text-slate-800">{selectedItem.batch.workingDays}</strong>
                    </div>
                    {selectedItem.batch.room && (
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Room / Lab</span>
                        <strong className="text-slate-800">{selectedItem.batch.room}</strong>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
                  No batch has been allotted for this course enrollment yet.
                </div>
              )}
            </div>

            {/* Syllabus, Covered Topics & Learning Materials */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                <h5 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Syllabus</span>
                </h5>
                {selectedItem.course?.syllabus?.length > 0 ? (
                  <ul className="space-y-1.5 text-[11px] text-slate-600">
                    {selectedItem.course.syllabus.map((topic, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-indigo-600 font-bold">{idx + 1}.</span>
                        <span>{topic}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-slate-400">Syllabus outline will be shared by your trainer.</p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                <h5 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Covered Topics</span>
                </h5>
                {selectedItem.course?.coveredTopics?.length > 0 ? (
                  <ul className="space-y-1.5 text-[11px] text-slate-600">
                    {selectedItem.course.coveredTopics.map((topic, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500 mt-0.5 shrink-0" />
                        <span>{topic}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-slate-400">No covered topics logged yet for this batch.</p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                <h5 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-violet-600" />
                  <span>Learning Materials</span>
                </h5>
                {selectedItem.course?.learningMaterials?.length > 0 ? (
                  <ul className="space-y-1.5 text-[11px] text-slate-600">
                    {selectedItem.course.learningMaterials.map((mat, idx) => (
                      <li key={idx} className="truncate font-medium text-indigo-600">
                        {mat.title || mat}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-slate-400">No study materials uploaded yet.</p>
                )}
              </div>
            </div>
          </div>

          {/* Modal Footer with Request Shortcuts */}
          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Lock className="w-3 h-3" />
              Read-only academic record
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setSelectedItem(null);
                  if (onRequestChange) onRequestChange('Course Change', selectedItem);
                }}
                className="px-3.5 py-2 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Request Course Change</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedItem(null);
                  if (onRequestChange) onRequestChange('Batch Change', selectedItem);
                }}
                className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Request Batch Change</span>
              </button>
            </div>
          </div>
        </div>
      </div>,
      document.body
    );

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto bg-slate-50/50 min-h-screen">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Enrolled Courses &amp; Batches
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {items.length} Assigned
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Read-only overview of your enrolled courses, allotted batches, trainers, and progress.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onRequestChange && onRequestChange('Course Change', null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold rounded-lg shadow-2xs transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Course Change Request</span>
          </button>
          <button
            type="button"
            onClick={() => onRequestChange && onRequestChange('Batch Change', null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Batch Change Request</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by course, batch, code, or trainer..."
            className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 placeholder-slate-400"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {['All', 'Active', 'Completed', 'On Hold', 'Dropped'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === st
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-14 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <p className="text-xs mt-2">Loading your enrolled courses and batches...</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-6 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center shadow-2xs">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-800">
            {items.length === 0 ? 'No Courses Enrolled Yet' : 'No Matching Courses Found'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {items.length === 0
              ? 'Your assigned courses and batches will appear here once finalized by admissions.'
              : 'Try adjusting your search or status filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredItems.map((item) => {
            const c = item.course || {};
            const b = item.batch || null;

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between overflow-hidden"
              >
                <div className="p-5 space-y-4">
                  {/* Course Top Row */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100">
                      {c.category || 'Course'}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono font-bold text-slate-600 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                        {c.code}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getStatusPillClass(item.status)}`}>
                        {item.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 transition-colors"
                        title="View Course & Batch Details"
                        aria-label="View Course & Batch Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Course Title & Trainer */}
                  <div>
                    <h3 className="text-base font-bold text-slate-900 leading-snug">{c.name}</h3>
                    <p className="text-xs text-indigo-600 font-semibold mt-1 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>Trainer: {c.trainerName || 'Unassigned'}</span>
                    </p>
                  </div>

                  {/* Course Quick Summary */}
                  <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Duration</span>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {c.durationWeeks ? `${c.durationWeeks} Weeks` : 'TBD'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Enrolled</span>
                      <p className="font-bold text-slate-900 mt-0.5">{formatDate(item.enrollmentDate)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Completion</span>
                      <p className="font-bold text-indigo-700 mt-0.5">{item.completionPercentage ?? 0}%</p>
                    </div>
                  </div>

                  {/* Completion Progress Bar */}
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full transition-all"
                      style={{ width: `${item.completionPercentage ?? 0}%` }}
                    />
                  </div>

                  {/* Allotted Batch Box */}
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-slate-800 min-w-0">
                        <Layers className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span className="truncate">{b ? b.name : 'Batch Not Assigned'}</span>
                      </div>
                      {b && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-mono font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                            {b.batchCode}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${getStatusPillClass(b.status)}`}>
                            {b.status}
                          </span>
                        </div>
                      )}
                    </div>

                    {b ? (
                      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                        <div className="flex items-center gap-1.5 truncate">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{b.timing}</span>
                        </div>
                        <div className="flex items-center gap-1.5 truncate">
                          <CalendarDays className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{b.workingDays}</span>
                        </div>
                        <div className="flex items-center gap-1.5 truncate">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">
                            {formatDate(b.startDate)} – {formatDate(b.endDate)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 truncate">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{b.room ? `${b.mode} • ${b.room}` : b.mode}</span>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        Batch details will appear once assigned by administration.
                      </p>
                    )}
                  </div>
                </div>

                {/* Card Footer: Detail & Change Request Shortcuts */}
                <div className="px-5 py-3.5 bg-slate-50/80 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Syllabus &amp; Details</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRequestChange && onRequestChange('Course Change', item)}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 text-[11px] font-semibold transition-colors"
                    >
                      Course Change
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestChange && onRequestChange('Batch Change', item)}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 text-[11px] font-semibold transition-colors"
                    >
                      Batch Change
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detailsModal}
    </div>
  );
}
