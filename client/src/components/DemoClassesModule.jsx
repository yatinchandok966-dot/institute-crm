import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Presentation,
  Plus,
  Search,
  RefreshCw,
  Calendar,
  Clock,
  Video,
  MapPin,
  Flame,
  Sun,
  Snowflake,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Bell,
  ArrowRightLeft,
  Trash2,
  X,
  UserCheck,
  Sparkles,
  Download,
  Pencil,
  Ban,
  History,
  Users,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const INTEREST_BADGES = {
  Hot: 'bg-rose-50 text-rose-700 border-rose-200',
  Warm: 'bg-amber-50 text-amber-700 border-amber-200',
  Cold: 'bg-sky-50 text-sky-700 border-sky-200',
};

const ADMISSION_BADGES = {
  Pending: 'bg-slate-100 text-slate-700 border-slate-200',
  Converted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Follow-Up Required': 'bg-amber-50 text-amber-700 border-amber-200',
  'Lost Lead': 'bg-rose-50 text-rose-700 border-rose-200',
};

const DEMO_STATUS_BADGES = {
  Scheduled: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rescheduled: 'bg-amber-50 text-amber-700 border-amber-200',
  'No Show': 'bg-rose-50 text-rose-700 border-rose-200',
  Cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const ATTENDANCE_BADGES = {
  Pending: 'bg-slate-100 text-slate-600 border-slate-200',
  Present: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Absent: 'bg-rose-50 text-rose-700 border-rose-200',
  Late: 'bg-amber-50 text-amber-700 border-amber-200',
};

function calcDurationMins(startHHMM, endHHMM) {
  if (!startHHMM || !endHHMM) return 60;
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return 60;
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : 60;
}

function addMinutesToHHMM(startHHMM, mins) {
  if (!startHHMM) return '12:00';
  const [sh, sm] = startHHMM.split(':').map(Number);
  if (Number.isNaN(sh) || Number.isNaN(sm)) return '12:00';
  const total = Math.min(23 * 60 + 59, Math.max(0, sh * 60 + sm + (Number(mins) || 60)));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export default function DemoClassesModule({
  leads = [],
  courses = [],
  trainers = [],
  currentUser = null,
  onRefreshNotifications,
}) {
  const userRole = currentUser?.role || 'counselor';
  const isTrainer = userRole === 'trainer';
  const isDirector = userRole === 'director' || userRole === 'superadmin';
  const canSchedule = ['director', 'superadmin', 'counselor'].includes(userRole);

  const [subTab, setSubTab] = useState('list'); // 'list' | 'calendar' | 'activity'
  const [demoClasses, setDemoClasses] = useState([]);
  const [activityLogs, setActivityLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState({ type: '', text: '' });

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [interestFilter, setInterestFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [sessionTypeFilter, setSessionTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [admissionFilter, setAdmissionFilter] = useState('All');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  // Trainer Availability / Calendar
  const [calendarDate, setCalendarDate] = useState(new Date().toISOString().slice(0, 10));
  const [availabilityData, setAvailabilityData] = useState([]);
  const [loadingAvail, setLoadingAvail] = useState(false);

  // Schedule / Edit / Reschedule / Reassign Modal
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [editingDemo, setEditingDemo] = useState(null);
  const [formConflictError, setFormConflictError] = useState('');
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({
    leadId: '',
    leadName: '',
    leadPhone: '',
    leadEmail: '',
    interestedCourse: '',
    assignedCounsellor: 'Admissions Desk',
    trainerId: '',
    trainerName: '',
    demoDate: new Date().toISOString().slice(0, 10),
    startTime: '11:00',
    endTime: '12:00',
    durationMinutes: 60,
    demoMode: 'Online',
    sessionType: 'Individual',
    meetingLocation: '',
    classroom: '',
    branch: '',
    capacity: 1,
    demoTopic: '',
    instructions: '',
    remarks: '',
    demoStatus: 'Scheduled',
    interestLevel: 'Warm',
    nextFollowUpDate: '',
  });

  // Feedback Modal (Trainer + Admin)
  const [feedbackDemo, setFeedbackDemo] = useState(null);
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackForm, setFeedbackForm] = useState({
    interestLevel: 'Warm',
    knowledgeLevel: 'Beginner',
    trainerFeedback: '',
    recommendedCourse: '',
    nextFollowUpDate: '',
    batchTransferRequest: false,
    batchTransferNotes: '',
    demoStatus: 'Completed',
    attendanceStatus: 'Present',
  });

  // Reschedule Request Modal (Trainer)
  const [reschedDemo, setReschedDemo] = useState(null);
  const [reschedForm, setReschedForm] = useState({
    requestedDate: new Date().toISOString().slice(0, 10),
    requestedTime: '11:00',
    reason: '',
  });
  const [savingResched, setSavingResched] = useState(false);

  // Cancel Demo Modal (Admin)
  const [cancelDemoTarget, setCancelDemoTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  // Activity Drawer/Modal for single demo
  const [selectedActivityDemo, setSelectedActivityDemo] = useState(null);
  const [selectedDemoActivities, setSelectedDemoActivities] = useState([]);

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast({ type: '', text: '' }), 4500);
  };

  const loadDemoClasses = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/demo-classes');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load demo classes');
      }
      setDemoClasses(Array.isArray(data.demoClasses) ? data.demoClasses : []);
      setActivityLogs(Array.isArray(data.activityLogs) ? data.activityLogs : []);
    } catch (err) {
      setError(err.message || 'Could not load demo classes');
    } finally {
      setLoading(false);
    }
  };

  const loadAvailability = async (dateStr) => {
    setLoadingAvail(true);
    try {
      const res = await apiFetch(`/api/demo-classes/availability?date=${encodeURIComponent(dateStr)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setAvailabilityData(Array.isArray(data.trainers) ? data.trainers : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingAvail(false);
    }
  };

  useEffect(() => {
    loadDemoClasses();
  }, []);

  useEffect(() => {
    if (subTab === 'calendar') {
      loadAvailability(calendarDate);
    }
  }, [subTab, calendarDate]);

  useEffect(() => {
    setPage(1);
  }, [search, interestFilter, modeFilter, sessionTypeFilter, statusFilter, admissionFilter]);

  const stats = useMemo(() => {
    const total = demoClasses.length;
    const upcoming = demoClasses.filter((d) => d.demoStatus === 'Scheduled' || d.demoStatus === 'Rescheduled').length;
    const completed = demoClasses.filter((d) => d.demoStatus === 'Completed').length;
    const cancelled = demoClasses.filter((d) => d.demoStatus === 'Cancelled').length;
    const rescheduled = demoClasses.filter((d) => d.demoStatus === 'Rescheduled').length;
    const pendingFeedback = demoClasses.filter((d) => d.demoStatus !== 'Cancelled' && !d.trainerFeedback).length;
    const converted = demoClasses.filter((d) => d.admissionStatus === 'Converted').length;
    const conversionRate = total > 0 ? Math.round((converted / total) * 100) : 0;
    const presentCount = demoClasses.filter((d) => d.attendanceStatus === 'Present' || d.attendanceStatus === 'Late').length;
    const markedAttendance = demoClasses.filter((d) => d.attendanceStatus && d.attendanceStatus !== 'Pending').length;
    const attendanceRate = markedAttendance > 0 ? Math.round((presentCount / markedAttendance) * 100) : 100;
    const hotCount = demoClasses.filter((d) => d.interestLevel === 'Hot').length;
    return {
      total,
      upcoming,
      completed,
      cancelled,
      rescheduled,
      pendingFeedback,
      converted,
      conversionRate,
      attendanceRate,
      hotCount,
    };
  }, [demoClasses]);

  const filteredDemos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return demoClasses.filter((d) => {
      if (interestFilter !== 'All' && d.interestLevel !== interestFilter) return false;
      if (modeFilter !== 'All' && d.demoMode !== modeFilter) return false;
      if (sessionTypeFilter !== 'All' && d.sessionType !== sessionTypeFilter) return false;
      if (statusFilter !== 'All' && d.demoStatus !== statusFilter) return false;
      if (admissionFilter !== 'All' && d.admissionStatus !== admissionFilter) return false;
      if (!q) return true;
      return (
        (d.demoCode || '').toLowerCase().includes(q) ||
        (d.leadName || '').toLowerCase().includes(q) ||
        (d.leadPhone || '').toLowerCase().includes(q) ||
        (d.interestedCourse || '').toLowerCase().includes(q) ||
        (d.recommendedCourse || '').toLowerCase().includes(q) ||
        (d.trainerName || '').toLowerCase().includes(q) ||
        (d.assignedCounsellor || '').toLowerCase().includes(q) ||
        (d.demoTopic || '').toLowerCase().includes(q)
      );
    });
  }, [demoClasses, search, interestFilter, modeFilter, sessionTypeFilter, statusFilter, admissionFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredDemos.length / PAGE_SIZE));
  const paginatedDemos = useMemo(
    () => filteredDemos.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredDemos, page]
  );

  const recentFeedbackDemos = useMemo(
    () => demoClasses.filter((d) => Boolean(d.trainerFeedback) && d.admissionStatus === 'Pending').slice(0, 3),
    [demoClasses]
  );

  const openScheduleModal = (existing = null) => {
    setFormConflictError('');
    if (existing) {
      setEditingDemo(existing);
      setScheduleForm({
        leadId: existing.leadId ? String(existing.leadId) : '',
        leadName: existing.leadName || '',
        leadPhone: existing.leadPhone || '',
        leadEmail: existing.leadEmail || '',
        interestedCourse: existing.interestedCourse || '',
        assignedCounsellor: existing.assignedCounsellor || 'Admissions Desk',
        trainerId: existing.trainerId ? String(existing.trainerId) : '',
        trainerName: existing.trainerName || '',
        demoDate: existing.demoDate || new Date().toISOString().slice(0, 10),
        startTime: existing.startTime || '11:00',
        endTime: existing.endTime || '12:00',
        durationMinutes: existing.durationMinutes || 60,
        demoMode: existing.demoMode || 'Online',
        sessionType: existing.sessionType || 'Individual',
        meetingLocation: existing.meetingLocation || '',
        classroom: existing.classroom || '',
        branch: existing.branch || '',
        capacity: existing.capacity || 1,
        demoTopic: existing.demoTopic || '',
        instructions: existing.instructions || '',
        remarks: existing.remarks || '',
        demoStatus: existing.demoStatus || 'Scheduled',
        interestLevel: existing.interestLevel || 'Warm',
        nextFollowUpDate: existing.nextFollowUpDate || '',
      });
    } else {
      setEditingDemo(null);
      const firstLead = leads?.[0] || null;
      const firstTrainer = trainers?.[0] || null;
      setScheduleForm({
        leadId: firstLead?.id ? String(firstLead.id) : '',
        leadName: firstLead?.name || '',
        leadPhone: firstLead?.phone || '',
        leadEmail: firstLead?.email || '',
        interestedCourse: firstLead?.course || courses?.[0]?.name || '',
        assignedCounsellor:
          firstLead?.counselor && firstLead.counselor !== 'Unassigned'
            ? firstLead.counselor
            : currentUser?.name || 'Admissions Desk',
        trainerId: firstTrainer?.id ? String(firstTrainer.id) : '',
        trainerName: firstTrainer?.name || '',
        demoDate: new Date().toISOString().slice(0, 10),
        startTime: '11:00',
        endTime: '12:00',
        durationMinutes: 60,
        demoMode: 'Online',
        sessionType: 'Individual',
        meetingLocation: '',
        classroom: '',
        branch: '',
        capacity: 1,
        demoTopic: '',
        instructions: '',
        remarks: '',
        demoStatus: 'Scheduled',
        interestLevel: firstLead?.priority || 'Warm',
        nextFollowUpDate: '',
      });
    }
    setIsScheduleOpen(true);
  };

  const handleLeadSelect = (leadIdStr) => {
    const matched = (leads || []).find((l) => String(l.id) === String(leadIdStr));
    if (matched) {
      setScheduleForm((prev) => ({
        ...prev,
        leadId: String(matched.id),
        leadName: matched.name || '',
        leadPhone: matched.phone || '',
        leadEmail: matched.email || '',
        interestedCourse: matched.course || prev.interestedCourse,
        assignedCounsellor:
          matched.counselor && matched.counselor !== 'Unassigned'
            ? matched.counselor
            : currentUser?.name || 'Admissions Desk',
        interestLevel: ['Hot', 'Warm', 'Cold'].includes(matched.priority) ? matched.priority : 'Warm',
      }));
    } else {
      setScheduleForm((prev) => ({ ...prev, leadId: '' }));
    }
  };

  const handleTrainerSelect = (trainerIdStr) => {
    const matched = (trainers || []).find((t) => String(t.id) === String(trainerIdStr));
    setScheduleForm((prev) => ({
      ...prev,
      trainerId: trainerIdStr,
      trainerName: matched?.name || prev.trainerName,
    }));
  };

  const handleSaveDemo = async (e) => {
    e.preventDefault();
    setFormConflictError('');
    if (!scheduleForm.leadName.trim()) {
      setFormConflictError('Please select or enter a Lead Name.');
      return;
    }
    setSavingSchedule(true);
    try {
      const url = editingDemo ? `/api/demo-classes/${editingDemo.id}` : '/api/demo-classes';
      const method = editingDemo ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: scheduleForm.leadId ? Number(scheduleForm.leadId) : null,
          leadName: scheduleForm.leadName.trim(),
          leadPhone: scheduleForm.leadPhone,
          leadEmail: scheduleForm.leadEmail,
          interestedCourse: scheduleForm.interestedCourse,
          assignedCounsellor: scheduleForm.assignedCounsellor || 'Admissions Desk',
          trainerId: scheduleForm.trainerId ? Number(scheduleForm.trainerId) : null,
          trainerName: scheduleForm.trainerName || 'Unassigned',
          demoDate: scheduleForm.demoDate,
          startTime: scheduleForm.startTime,
          endTime: scheduleForm.endTime,
          durationMinutes: Number(scheduleForm.durationMinutes) || 60,
          demoMode: scheduleForm.demoMode,
          sessionType: scheduleForm.sessionType,
          meetingLocation: scheduleForm.meetingLocation,
          classroom: scheduleForm.classroom,
          branch: scheduleForm.branch,
          capacity: Number(scheduleForm.capacity) || 1,
          demoTopic: scheduleForm.demoTopic,
          instructions: scheduleForm.instructions,
          remarks: scheduleForm.remarks,
          ...(editingDemo ? { demoStatus: scheduleForm.demoStatus } : {}),
          interestLevel: scheduleForm.interestLevel,
          nextFollowUpDate: scheduleForm.nextFollowUpDate || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        if (res.status === 409) {
          setFormConflictError(data?.error || 'Scheduling conflict detected.');
          return;
        }
        throw new Error(data?.error || 'Failed to save demo class');
      }
      setIsScheduleOpen(false);
      await loadDemoClasses();
      if (subTab === 'calendar') loadAvailability(calendarDate);
      onRefreshNotifications?.();
      showToast(
        'success',
        editingDemo
          ? `Demo ${data.demoClass.demoCode} updated.`
          : `Demo ${data.demoClass.demoCode} scheduled for ${data.demoClass.leadName}.`
      );
    } catch (err) {
      setFormConflictError(err.message || 'Could not save demo class');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleMarkAttendance = async (demoId, attendanceStatus) => {
    try {
      const res = await apiFetch(`/api/demo-classes/${demoId}/attendance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attendanceStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to mark attendance');
      }
      setDemoClasses((prev) => prev.map((d) => (d.id === demoId ? data.demoClass : d)));
      showToast('success', `Attendance marked as ${attendanceStatus}.`);
    } catch (err) {
      showToast('error', err.message || 'Could not mark attendance');
    }
  };

  const openFeedbackModal = (demo) => {
    setFeedbackDemo(demo);
    setFeedbackForm({
      interestLevel: demo.interestLevel || 'Warm',
      knowledgeLevel: demo.knowledgeLevel || 'Beginner',
      trainerFeedback: demo.trainerFeedback || '',
      recommendedCourse: demo.recommendedCourse || demo.interestedCourse || '',
      nextFollowUpDate: demo.nextFollowUpDate || '',
      batchTransferRequest: Boolean(demo.batchTransferRequest),
      batchTransferNotes: demo.batchTransferNotes || '',
      demoStatus: demo.demoStatus === 'Scheduled' ? 'Completed' : demo.demoStatus || 'Completed',
      attendanceStatus: demo.attendanceStatus === 'Pending' ? 'Present' : demo.attendanceStatus || 'Present',
    });
  };

  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    if (!feedbackDemo || !feedbackForm.trainerFeedback.trim()) return;
    setSavingFeedback(true);
    try {
      const res = await apiFetch(`/api/demo-classes/${feedbackDemo.id}/feedback`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...feedbackForm,
          nextFollowUpDate: feedbackForm.nextFollowUpDate || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to submit feedback');
      }
      setFeedbackDemo(null);
      await loadDemoClasses();
      onRefreshNotifications?.();
      showToast(
        'success',
        `Feedback saved! Assigned counsellor (${data.demoClass.assignedCounsellor}) has been notified.`
      );
    } catch (err) {
      showToast('error', err.message || 'Could not submit feedback');
    } finally {
      setSavingFeedback(false);
    }
  };

  const handleSubmitRescheduleRequest = async (e) => {
    e.preventDefault();
    if (!reschedDemo) return;
    setSavingResched(true);
    try {
      const res = await apiFetch(`/api/demo-classes/${reschedDemo.id}/reschedule-request`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reschedForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to submit reschedule request');
      }
      setReschedDemo(null);
      await loadDemoClasses();
      onRefreshNotifications?.();
      showToast('success', 'Reschedule request sent to Admin & Counsellor.');
    } catch (err) {
      showToast('error', err.message || 'Could not submit reschedule request');
    } finally {
      setSavingResched(false);
    }
  };

  const handleCancelDemo = async (e) => {
    e.preventDefault();
    if (!cancelDemoTarget) return;
    try {
      const res = await apiFetch(`/api/demo-classes/${cancelDemoTarget.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          demoStatus: 'Cancelled',
          cancellationReason: cancelReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to cancel demo');
      }
      setCancelDemoTarget(null);
      setCancelReason('');
      await loadDemoClasses();
      showToast('success', `Demo ${data.demoClass.demoCode} cancelled & student notified.`);
    } catch (err) {
      showToast('error', err.message || 'Could not cancel demo');
    }
  };

  const handleAdmissionStatusChange = async (demoId, admissionStatus) => {
    try {
      const res = await apiFetch(`/api/demo-classes/${demoId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ admissionStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update admission status');
      }
      setDemoClasses((prev) => prev.map((d) => (d.id === demoId ? data.demoClass : d)));
      showToast('success', `Admission status updated to ${admissionStatus}.`);
    } catch (err) {
      showToast('error', err.message || 'Could not update admission status');
    }
  };

  const handleDeleteDemo = async (demoId) => {
    if (!window.confirm('Delete this demo class record?')) return;
    try {
      const res = await apiFetch(`/api/demo-classes/${demoId}`, { method: 'DELETE' });
      if (res.ok) {
        setDemoClasses((prev) => prev.filter((d) => d.id !== demoId));
        showToast('success', 'Demo class removed.');
      }
    } catch {
      showToast('error', 'Failed to delete demo class');
    }
  };

  const openActivityModal = async (demo) => {
    setSelectedActivityDemo(demo);
    setSelectedDemoActivities([]);
    try {
      const res = await apiFetch(`/api/demo-classes/${demo.id}/activity`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setSelectedDemoActivities(Array.isArray(data.activities) ? data.activities : []);
      }
    } catch {
      // ignore
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Demo ID',
      'Lead Name',
      'Phone',
      'Email',
      'Course',
      'Topic',
      'Trainer',
      'Counsellor',
      'Date',
      'Start Time',
      'End Time',
      'Mode',
      'Type',
      'Classroom/Link',
      'Branch',
      'Demo Status',
      'Attendance',
      'Interest Level',
      'Knowledge Level',
      'Recommended Course',
      'Next Follow-Up',
      'Batch Transfer Req',
      'Admission Status',
      'Trainer Feedback',
    ];
    const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredDemos.map((d) =>
      [
        d.demoCode,
        d.leadName,
        d.leadPhone,
        d.leadEmail,
        d.interestedCourse,
        d.demoTopic,
        d.trainerName,
        d.assignedCounsellor,
        d.demoDate,
        d.startTime,
        d.endTime,
        d.demoMode,
        d.sessionType,
        d.demoMode === 'Online' ? d.meetingLocation : d.classroom,
        d.branch,
        d.demoStatus,
        d.attendanceStatus,
        d.interestLevel,
        d.knowledgeLevel,
        d.recommendedCourse,
        d.nextFollowUpDate,
        d.batchTransferRequest ? 'Yes' : 'No',
        d.admissionStatus,
        d.trainerFeedback,
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `demo-classes-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {isTrainer ? 'My Assigned Demo Classes' : 'Demo Classes Management'}
            </h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              {isTrainer ? 'Trainer Panel' : 'Admin & Counsellor Panel'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isTrainer
              ? 'View assigned demos, mark attendance, submit student feedback, request reschedules, and track personal performance.'
              : 'Schedule demos with conflict checks, check trainer availability, track attendance, feedback notifications, and conversion rates.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadDemoClasses}
            className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold rounded-lg shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {!isTrainer && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold rounded-lg shadow-2xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          )}

          {canSchedule && (
            <button
              type="button"
              onClick={() => openScheduleModal(null)}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Schedule Demo</span>
            </button>
          )}
        </div>
      </div>

      {/* Toast */}
      {toast.text && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Dashboard KPI Cards */}
      {isTrainer ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'My Assigned', value: stats.total, color: 'text-slate-900', bg: 'bg-indigo-50 text-indigo-600', icon: Presentation },
            { label: 'Upcoming', value: stats.upcoming, color: 'text-indigo-700', bg: 'bg-indigo-50 text-indigo-600', icon: Calendar },
            { label: 'Completed', value: stats.completed, color: 'text-emerald-700', bg: 'bg-emerald-50 text-emerald-600', icon: CheckCircle2 },
            { label: 'Attendance Rate', value: `${stats.attendanceRate}%`, color: 'text-sky-700', bg: 'bg-sky-50 text-sky-600', icon: Users },
            { label: 'Converted', value: `${stats.converted} (${stats.conversionRate}%)`, color: 'text-emerald-700', bg: 'bg-emerald-50 text-emerald-600', icon: UserCheck },
          ].map((k) => {
            const Icon = k.icon;
            return (
              <div key={k.label} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{k.label}</p>
                  <p className={`text-xl font-black mt-1 ${k.color}`}>{k.value}</p>
                </div>
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${k.bg}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: 'Total Demos', value: stats.total, color: 'text-slate-900' },
            { label: 'Upcoming', value: stats.upcoming, color: 'text-indigo-700' },
            { label: 'Completed', value: stats.completed, color: 'text-emerald-700' },
            { label: 'Rescheduled', value: stats.rescheduled, color: 'text-amber-700' },
            { label: 'Cancelled', value: stats.cancelled, color: 'text-rose-700' },
            { label: 'Pending Feedback', value: stats.pendingFeedback, color: 'text-amber-700' },
            { label: 'Conversion Rate', value: `${stats.conversionRate}%`, color: 'text-emerald-700' },
          ].map((k) => (
            <div key={k.label} className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{k.label}</p>
              <p className={`text-xl font-black mt-1 ${k.color}`}>{k.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        {[
          { id: 'list', label: `Demo Schedule (${filteredDemos.length})`, icon: Presentation },
          { id: 'calendar', label: 'Demo Calendar & Trainer Availability', icon: Calendar },
          { id: 'activity', label: `Activity History (${activityLogs.length})`, icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
                active ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Counsellor & Admin Feedback Notification Strip */}
      {!isTrainer && subTab === 'list' && recentFeedbackDemos.length > 0 && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
            <Bell className="w-4 h-4 text-indigo-600" />
            <span>Counsellor Action Required — Recent Trainer Feedback</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {recentFeedbackDemos.map((d) => (
              <div key={d.id} className="bg-white rounded-lg border border-indigo-100 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 truncate">{d.demoCode} • {d.leadName}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${INTEREST_BADGES[d.interestLevel] || INTEREST_BADGES.Warm}`}>
                    {d.interestLevel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 line-clamp-2">{d.trainerFeedback}</p>
                <p className="text-[10px] text-slate-500">
                  Trainer: <strong>{d.trainerName}</strong> &rarr; Counsellor: <strong>{d.assignedCounsellor}</strong>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 1: DEMO LIST */}
      {subTab === 'list' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Demo ID, lead, course, trainer..."
                className="w-full h-9 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700">
              <option value="All">All Demo Status</option>
              <option value="Scheduled">Scheduled</option>
              <option value="Completed">Completed</option>
              <option value="Rescheduled">Rescheduled</option>
              <option value="No Show">No Show</option>
              <option value="Cancelled">Cancelled</option>
            </select>
            <select value={interestFilter} onChange={(e) => setInterestFilter(e.target.value)} className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700">
              <option value="All">All Interest</option>
              <option value="Hot">Hot</option>
              <option value="Warm">Warm</option>
              <option value="Cold">Cold</option>
            </select>
            <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700">
              <option value="All">All Modes</option>
              <option value="Online">Online</option>
              <option value="Offline">Offline</option>
            </select>
            <select value={admissionFilter} onChange={(e) => setAdmissionFilter(e.target.value)} className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700">
              <option value="All">All Admission</option>
              <option value="Pending">Pending</option>
              <option value="Converted">Converted</option>
              <option value="Follow-Up Required">Follow-Up Required</option>
              <option value="Lost Lead">Lost Lead</option>
            </select>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Demo ID &amp; Lead</th>
                    <th className="px-4 py-3">Schedule &amp; Venue</th>
                    <th className="px-4 py-3">Trainer &amp; Counsellor</th>
                    <th className="px-4 py-3">Attendance &amp; Interest</th>
                    <th className="px-4 py-3">Feedback &amp; Follow-Up</th>
                    <th className="px-4 py-3">Admission</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">Loading demo classes...</td>
                    </tr>
                  ) : paginatedDemos.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">
                        {isTrainer
                          ? 'No demo classes assigned to you yet.'
                          : 'No demo classes match your filters.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedDemos.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50/70 align-top">
                        <td className="px-4 py-3">
                          <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {d.demoCode}
                          </span>
                          <div className="font-bold text-slate-900 mt-1">{d.leadName}</div>
                          {d.leadPhone && <div className="text-[11px] text-slate-500">{d.leadPhone}</div>}
                          <div className="mt-1 flex flex-wrap gap-1">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                              {d.interestedCourse || 'General'}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-700 font-semibold text-[10px]">
                              {d.sessionType} ({d.capacity})
                            </span>
                          </div>
                          {d.demoTopic && <div className="text-[10px] text-slate-500 mt-1">Topic: {d.demoTopic}</div>}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>{d.demoDate}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>{d.startTime}–{d.endTime} ({d.durationMinutes}m)</span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                              {d.demoMode === 'Online' ? <Video className="w-3 h-3 text-indigo-600" /> : <MapPin className="w-3 h-3 text-amber-600" />}
                              {d.demoMode}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${DEMO_STATUS_BADGES[d.demoStatus] || DEMO_STATUS_BADGES.Scheduled}`}>
                              {d.demoStatus}
                            </span>
                          </div>
                          {(d.classroom || d.branch || d.meetingLocation) && (
                            <div className="text-[10px] text-slate-500 mt-1 max-w-[180px] truncate">
                              {d.demoMode === 'Online'
                                ? d.meetingLocation
                                : [d.classroom, d.branch].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[11px]">
                            <span className="text-slate-400">Trainer:</span> <strong className="text-slate-900">{d.trainerName}</strong>
                          </div>
                          <div className="text-[11px] mt-0.5">
                            <span className="text-slate-400">Counsellor:</span> <span className="font-semibold text-slate-700">{d.assignedCounsellor}</span>
                          </div>
                          {d.batchTransferRequest && (
                            <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                              <ArrowRightLeft className="w-3 h-3" />
                              Batch Transfer
                            </span>
                          )}
                          {d.rescheduleRequested && (
                            <div className="mt-1 text-[10px] text-rose-700 font-semibold bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                              Reschedule Req: {d.rescheduleRequestedDate} {d.rescheduleRequestedTime}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 space-y-1.5">
                          <div>
                            <select
                              value={d.attendanceStatus || 'Pending'}
                              onChange={(e) => handleMarkAttendance(d.id, e.target.value)}
                              className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${ATTENDANCE_BADGES[d.attendanceStatus] || ATTENDANCE_BADGES.Pending}`}
                            >
                              <option value="Pending">Attendance: Pending</option>
                              <option value="Present">Present</option>
                              <option value="Absent">Absent</option>
                              <option value="Late">Late</option>
                            </select>
                          </div>
                          <div>
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${INTEREST_BADGES[d.interestLevel] || INTEREST_BADGES.Warm}`}>
                              {d.interestLevel === 'Hot' && <Flame className="w-3 h-3" />}
                              {d.interestLevel === 'Warm' && <Sun className="w-3 h-3" />}
                              {d.interestLevel === 'Cold' && <Snowflake className="w-3 h-3" />}
                              {d.interestLevel}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 max-w-[220px]">
                          {d.trainerFeedback ? (
                            <div className="space-y-1">
                              <p className="text-slate-700 line-clamp-3">{d.trainerFeedback}</p>
                              <div className="text-[10px] text-slate-500">
                                Knowledge: <strong>{d.knowledgeLevel || 'Beginner'}</strong>
                              </div>
                              {d.recommendedCourse && (
                                <div className="text-[10px] text-indigo-700 font-semibold">Rec: {d.recommendedCourse}</div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 italic">Pending trainer feedback</span>
                          )}
                          {d.nextFollowUpDate && (
                            <div className="text-[10px] text-slate-500 mt-1">
                              Follow-up: <strong>{d.nextFollowUpDate}</strong>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {canSchedule ? (
                            <select
                              value={d.admissionStatus}
                              onChange={(e) => handleAdmissionStatusChange(d.id, e.target.value)}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${ADMISSION_BADGES[d.admissionStatus] || ADMISSION_BADGES.Pending}`}
                            >
                              <option value="Pending">Pending</option>
                              <option value="Converted">Converted</option>
                              <option value="Follow-Up Required">Follow-Up Required</option>
                              <option value="Lost Lead">Lost Lead</option>
                            </select>
                          ) : (
                            <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${ADMISSION_BADGES[d.admissionStatus] || ADMISSION_BADGES.Pending}`}>
                              {d.admissionStatus}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openFeedbackModal(d)}
                              className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold"
                            >
                              {d.trainerFeedback ? 'Feedback' : 'Add Feedback'}
                            </button>
                            {isTrainer && d.demoStatus !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReschedDemo(d);
                                  setReschedForm({
                                    requestedDate: d.demoDate || new Date().toISOString().slice(0, 10),
                                    requestedTime: d.startTime || '11:00',
                                    reason: '',
                                  });
                                }}
                                className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold"
                              >
                                Req Reschedule
                              </button>
                            )}
                            {canSchedule && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openScheduleModal(d)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                                  title="Edit / Reschedule / Reassign"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {d.demoStatus !== 'Cancelled' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCancelDemoTarget(d);
                                      setCancelReason('');
                                    }}
                                    className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50"
                                    title="Cancel Demo"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openActivityModal(d)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                              title="Activity History"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            {isDirector && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDemo(d.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {filteredDemos.length > PAGE_SIZE && (
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredDemos.length)} of {filteredDemos.length} demos
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-50 font-semibold flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <span className="px-2 font-bold text-slate-700">Page {page} / {totalPages}</span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-50 font-semibold flex items-center gap-1"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DEMO CALENDAR & TRAINER AVAILABILITY */}
      {subTab === 'calendar' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              <span className="font-bold text-slate-800">Select Date to View Trainer Availability:</span>
              <input
                type="date"
                value={calendarDate}
                onChange={(e) => setCalendarDate(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
              />
            </div>
            <button
              type="button"
              onClick={() => loadAvailability(calendarDate)}
              className="px-3 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-bold"
            >
              {loadingAvail ? 'Checking...' : 'Check Availability'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {availabilityData.map((t) => (
              <div key={t.id} className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">{t.name}</h3>
                    <p className="text-[11px] text-slate-500">{t.department}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      t.bookedSlots.length === 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    {t.bookedSlots.length === 0 ? 'Free All Day' : `${t.bookedSlots.length} Booked`}
                  </span>
                </div>
                {t.bookedSlots.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    {t.bookedSlots.map((slot) => (
                      <div key={slot.id} className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-800">{slot.startTime} – {slot.endTime}</div>
                          <div className="text-[10px] text-slate-500">{slot.demoCode} • {slot.leadName}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                          {slot.demoMode}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: ACTIVITY HISTORY */}
      {subTab === 'activity' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800">
            Demo Activity Audit Log ({activityLogs.length})
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {activityLogs.length === 0 ? (
              <p className="p-8 text-center text-slate-400">No activity recorded yet.</p>
            ) : (
              activityLogs.map((a) => (
                <div key={a.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 mr-2">
                      {a.demoCode}
                    </span>
                    <span className="font-bold text-slate-900">{a.leadName}</span>
                    <span className="text-slate-500 mx-1.5">•</span>
                    <span className="text-slate-700">{a.details}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {a.actorName} ({a.actorRole}) • {a.createdAt ? new Date(a.createdAt).toLocaleString() : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: Schedule / Edit / Reschedule / Reassign Demo */}
      {isScheduleOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveDemo}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {editingDemo ? `Edit / Reschedule Demo (${editingDemo.demoCode})` : 'Schedule New Demo Class'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Auto-validates Trainer, Student, and Classroom conflicts &amp; sends Brevo confirmation/reschedule emails.
                </p>
              </div>
              <button type="button" onClick={() => setIsScheduleOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            {formConflictError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{formConflictError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Demo ID</label>
                <input
                  type="text"
                  readOnly
                  value={editingDemo ? editingDemo.demoCode : 'Auto-generated (DEMO-YYYY-XXXX)'}
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-600 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Existing Lead</label>
                <select
                  value={scheduleForm.leadId}
                  onChange={(e) => handleLeadSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="">-- Custom Lead --</option>
                  {(leads || []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.course || 'No Course'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Lead Name *</label>
                <input
                  type="text"
                  required
                  value={scheduleForm.leadName}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, leadName: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Student Phone</label>
                <input
                  type="text"
                  value={scheduleForm.leadPhone}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, leadPhone: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Student Email (for Brevo)</label>
                <input
                  type="email"
                  value={scheduleForm.leadEmail}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, leadEmail: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Course</label>
                <select
                  value={scheduleForm.interestedCourse}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, interestedCourse: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="">Select Course...</option>
                  {(courses || []).map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Assign Trainer *</label>
                <select
                  required
                  value={scheduleForm.trainerId}
                  onChange={(e) => handleTrainerSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="">Select Trainer...</option>
                  {(trainers || []).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Assigned Counsellor</label>
                <input
                  type="text"
                  value={scheduleForm.assignedCounsellor}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, assignedCounsellor: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Interest Level</label>
                <select
                  value={scheduleForm.interestLevel}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, interestLevel: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Hot">Hot</option>
                  <option value="Warm">Warm</option>
                  <option value="Cold">Cold</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Demo Date *</label>
                <input
                  type="date"
                  required
                  value={scheduleForm.demoDate}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, demoDate: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Start Time *</label>
                <input
                  type="time"
                  required
                  value={scheduleForm.startTime}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setScheduleForm((p) => ({
                      ...p,
                      startTime: nextStart,
                      endTime: addMinutesToHHMM(nextStart, p.durationMinutes),
                    }));
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">End Time</label>
                  <input
                    type="time"
                    value={scheduleForm.endTime}
                    onChange={(e) => {
                      const nextEnd = e.target.value;
                      setScheduleForm((p) => ({
                        ...p,
                        endTime: nextEnd,
                        durationMinutes: calcDurationMins(p.startTime, nextEnd),
                      }));
                    }}
                    className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mins</label>
                  <input
                    type="number"
                    min="15"
                    max="480"
                    value={scheduleForm.durationMinutes}
                    onChange={(e) => {
                      const mins = Number(e.target.value) || 60;
                      setScheduleForm((p) => ({
                        ...p,
                        durationMinutes: mins,
                        endTime: addMinutesToHHMM(p.startTime, mins),
                      }));
                    }}
                    className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Demo Mode</label>
                <select
                  value={scheduleForm.demoMode}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, demoMode: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Online">Online</option>
                  <option value="Offline">Offline</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Session Type</label>
                <select
                  value={scheduleForm.sessionType}
                  onChange={(e) => {
                    const st = e.target.value;
                    setScheduleForm((p) => ({
                      ...p,
                      sessionType: st,
                      capacity: st === 'Individual' ? 1 : Math.max(2, Number(p.capacity) || 10),
                    }));
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Individual">Individual (1-on-1)</option>
                  <option value="Group">Group</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Capacity</label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={scheduleForm.capacity}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, capacity: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              {scheduleForm.demoMode === 'Online' ? (
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Meeting Link</label>
                  <input
                    type="text"
                    value={scheduleForm.meetingLocation}
                    onChange={(e) => setScheduleForm((p) => ({ ...p, meetingLocation: e.target.value }))}
                    placeholder="https://meet.google.com/..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Classroom</label>
                    <input
                      type="text"
                      value={scheduleForm.classroom}
                      onChange={(e) => setScheduleForm((p) => ({ ...p, classroom: e.target.value }))}
                      placeholder="e.g. Lab 2"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Branch</label>
                    <input
                      type="text"
                      value={scheduleForm.branch}
                      onChange={(e) => setScheduleForm((p) => ({ ...p, branch: e.target.value }))}
                      placeholder="e.g. Main Campus"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Next Follow-Up Date</label>
                <input
                  type="date"
                  value={scheduleForm.nextFollowUpDate}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, nextFollowUpDate: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block font-bold text-slate-700 mb-1">Demo Topic</label>
                <input
                  type="text"
                  value={scheduleForm.demoTopic}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, demoTopic: e.target.value }))}
                  placeholder="e.g. React Hooks & Live Project Walkthrough"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Instructions</label>
                <input
                  type="text"
                  value={scheduleForm.instructions}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, instructions: e.target.value }))}
                  placeholder="e.g. Join 5 mins early with laptop"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={scheduleForm.remarks}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, remarks: e.target.value }))}
                  placeholder="Internal remarks"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setIsScheduleOpen(false)} className="px-4 py-2 font-semibold bg-white border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button type="submit" disabled={savingSchedule} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg">
                {savingSchedule ? 'Saving...' : editingDemo ? 'Save & Update Demo' : 'Schedule Demo'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL 2: Trainer Feedback Modal */}
      {feedbackDemo && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitFeedback}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-base text-slate-900 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  <span>Demo Feedback — {feedbackDemo.demoCode} ({feedbackDemo.leadName})</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Submitting immediately notifies assigned counsellor: <strong>{feedbackDemo.assignedCounsellor}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setFeedbackDemo(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Student Attendance</label>
                <select
                  value={feedbackForm.attendanceStatus}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, attendanceStatus: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Present">Present</option>
                  <option value="Late">Late</option>
                  <option value="Absent">Absent</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Demo Status</label>
                <select
                  value={feedbackForm.demoStatus}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, demoStatus: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Completed">Completed</option>
                  <option value="No Show">No Show</option>
                  <option value="Rescheduled">Rescheduled</option>
                  <option value="Scheduled">Scheduled</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Knowledge Level</label>
                <select
                  value={feedbackForm.knowledgeLevel}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, knowledgeLevel: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Interest Level *</label>
                <select
                  value={feedbackForm.interestLevel}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, interestLevel: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Hot">Hot</option>
                  <option value="Warm">Warm</option>
                  <option value="Cold">Cold</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Recommended Course</label>
                <select
                  value={feedbackForm.recommendedCourse}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, recommendedCourse: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="">Same ({feedbackDemo.interestedCourse || 'General'})</option>
                  {(courses || []).map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Next Follow-Up Date</label>
                <input
                  type="date"
                  value={feedbackForm.nextFollowUpDate}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, nextFollowUpDate: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Trainer Feedback &amp; Remarks *</label>
              <textarea
                rows={4}
                required
                value={feedbackForm.trainerFeedback}
                onChange={(e) => setFeedbackForm((p) => ({ ...p, trainerFeedback: e.target.value }))}
                placeholder="Share performance, readiness, and remarks..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
              <label className="flex items-center gap-2 font-bold text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={feedbackForm.batchTransferRequest}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, batchTransferRequest: e.target.checked }))}
                  className="rounded border-amber-300 text-amber-600"
                />
                <span>Batch Transfer Request</span>
              </label>
              {feedbackForm.batchTransferRequest && (
                <input
                  type="text"
                  value={feedbackForm.batchTransferNotes}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, batchTransferNotes: e.target.value }))}
                  placeholder="Preferred batch / timing details..."
                  className="w-full px-3 py-1.5 bg-white border border-amber-200 rounded-lg"
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setFeedbackDemo(null)} className="px-4 py-2 font-semibold bg-white border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button type="submit" disabled={savingFeedback} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg">
                {savingFeedback ? 'Submitting...' : 'Submit Feedback & Notify Counsellor'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL 3: Trainer Reschedule Request */}
      {reschedDemo && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form onSubmit={handleSubmitRescheduleRequest} className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-900">Request Reschedule — {reschedDemo.demoCode}</h3>
              <button type="button" onClick={() => setReschedDemo(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Proposed Date *</label>
                <input type="date" required value={reschedForm.requestedDate} onChange={(e) => setReschedForm((p) => ({ ...p, requestedDate: e.target.value }))} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Proposed Time *</label>
                <input type="time" required value={reschedForm.requestedTime} onChange={(e) => setReschedForm((p) => ({ ...p, requestedTime: e.target.value }))} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Reason *</label>
              <textarea rows={3} required value={reschedForm.reason} onChange={(e) => setReschedForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Reason for reschedule..." className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReschedDemo(null)} className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold">Cancel</button>
              <button type="submit" disabled={savingResched} className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg">
                {savingResched ? 'Sending...' : 'Send Reschedule Request'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL 4: Cancel Demo */}
      {cancelDemoTarget && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form onSubmit={handleCancelDemo} className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-900">Cancel Demo — {cancelDemoTarget.demoCode}</h3>
              <button type="button" onClick={() => setCancelDemoTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Cancellation Reason</label>
              <textarea rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Optional reason (sent to student via Brevo)..." className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelDemoTarget(null)} className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold">Keep Demo</button>
              <button type="submit" className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg">Confirm Cancel &amp; Email Student</button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* MODAL 5: Single Demo Activity History */}
      {selectedActivityDemo && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[80vh] flex flex-col overflow-hidden text-xs">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Activity History — {selectedActivityDemo.demoCode}</h3>
              <button type="button" onClick={() => setSelectedActivityDemo(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="p-5 overflow-y-auto divide-y divide-slate-100">
              {selectedDemoActivities.length === 0 ? (
                <p className="text-center text-slate-400 py-6">No activity logs found for this demo.</p>
              ) : (
                selectedDemoActivities.map((a) => (
                  <div key={a.id} className="py-2.5 space-y-0.5">
                    <div className="font-bold text-slate-800">{a.details}</div>
                    <div className="text-[11px] text-slate-400">{a.actorName} ({a.actorRole}) • {a.createdAt ? new Date(a.createdAt).toLocaleString() : ''}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
