import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Presentation,
  Plus,
  Search,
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
import { isMatchCourse } from './CoursesModule';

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

  const [subTab, setSubTab] = useState('list'); // 'list' | 'calendar' | 'feedbacks'
  const [liveLeads, setLiveLeads] = useState([]);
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

  const availableLeads = useMemo(
    () => (liveLeads.length > 0 ? liveLeads : leads || []),
    [liveLeads, leads]
  );

  const loadDemoClasses = async () => {
    setLoading(true);
    setError('');
    try {
      const [res, leadsRes] = await Promise.all([
        apiFetch('/api/demo-classes'),
        !isTrainer ? apiFetch('/api/leads').catch(() => null) : Promise.resolve(null),
      ]);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to load demo classes (HTTP ${res.status})`);
      }
      setDemoClasses(Array.isArray(data.demoClasses) ? data.demoClasses : []);
      setActivityLogs(Array.isArray(data.activityLogs) ? data.activityLogs : []);
      if (leadsRes?.ok) {
        const lJson = await leadsRes.json().catch(() => ({}));
        if (Array.isArray(lJson.data)) setLiveLeads(lJson.data);
      }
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

  const feedbackDemos = useMemo(
    () => demoClasses.filter((d) => Boolean(d.trainerFeedback)),
    [demoClasses]
  );

  const rescheduleRequestDemos = useMemo(
    () => demoClasses.filter((d) => Boolean(d.rescheduleRequested)),
    [demoClasses]
  );

  const [selectedStudents, setSelectedStudents] = useState([]);

  const openScheduleModal = (existing = null) => {
    setFormConflictError('');
    if (existing) {
      setEditingDemo(existing);
      setSelectedStudents([]);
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
      setSelectedStudents([]);
      setScheduleForm({
        leadId: '',
        leadName: '',
        leadPhone: '',
        leadEmail: '',
        interestedCourse: '',
        assignedCounsellor: currentUser?.name || 'Admissions Desk',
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
    }
    setIsScheduleOpen(true);
  };

  const findTrainerForCourse = (courseName) => {
    const cleanCourse = String(courseName || '').trim();
    if (!cleanCourse) return null;

    const courseObj = (courses || []).find(
      (c) => c && isMatchCourse(cleanCourse, c)
    ) || { name: cleanCourse };

    const byAssigned = (trainers || []).find((t) => {
      const assigned = Array.isArray(t?.assignedCourses) ? t.assignedCourses : [];
      return assigned.some((ac) => isMatchCourse(ac, courseObj));
    });
    if (byAssigned) return byAssigned;

    if (courseObj.trainerId) {
      const byId = (trainers || []).find((t) => String(t.id) === String(courseObj.trainerId));
      if (byId) return byId;
    }
    if (courseObj.trainerName && courseObj.trainerName !== 'Unassigned') {
      const byName = (trainers || []).find(
        (t) => String(t.name || '').trim().toLowerCase() === String(courseObj.trainerName).trim().toLowerCase()
      );
      if (byName) return byName;
    }
    return null;
  };

  const handleCourseSelect = (courseName) => {
    const matchedTrainer = findTrainerForCourse(courseName);
    setScheduleForm((prev) => ({
      ...prev,
      interestedCourse: courseName,
      trainerId: matchedTrainer?.id ? String(matchedTrainer.id) : prev.trainerId,
      trainerName: matchedTrainer?.name || prev.trainerName,
    }));
  };

  const handleLeadSelect = (leadIdStr) => {
    const matched = availableLeads.find((l) => String(l.id) === String(leadIdStr));
    if (matched) {
      if (!editingDemo) {
        setSelectedStudents((prev) => {
          const exists = prev.some((s) => String(s.leadId) === String(matched.id));
          const next = exists
            ? prev
            : [
                ...prev,
                {
                  leadId: String(matched.id),
                  leadName: matched.name || '',
                  leadPhone: matched.phone || '',
                  leadEmail: matched.email || '',
                },
              ];
          setScheduleForm((formPrev) => {
            const nextCourse = formPrev.interestedCourse || matched.course || '';
            const autoTrainer = !formPrev.trainerId && nextCourse ? findTrainerForCourse(nextCourse) : null;
            return {
              ...formPrev,
              leadId: String(matched.id),
              leadName: matched.name || '',
              leadPhone: matched.phone || '',
              leadEmail: matched.email || '',
              interestedCourse: nextCourse,
              trainerId: autoTrainer?.id ? String(autoTrainer.id) : formPrev.trainerId,
              trainerName: autoTrainer?.name || formPrev.trainerName,
              assignedCounsellor:
                matched.counselor && matched.counselor !== 'Unassigned'
                  ? matched.counselor
                  : formPrev.assignedCounsellor || currentUser?.name || 'Admissions Desk',
              interestLevel: ['Hot', 'Warm', 'Cold'].includes(matched.priority) ? matched.priority : formPrev.interestLevel,
              sessionType: next.length > 1 ? 'Group' : formPrev.sessionType,
              capacity: next.length > 1 ? Math.max(Number(formPrev.capacity) || 1, next.length) : formPrev.capacity,
            };
          });
          return next;
        });
      } else {
        const nextCourse = matched.course || '';
        const autoTrainer = nextCourse ? findTrainerForCourse(nextCourse) : null;
        setScheduleForm((prev) => ({
          ...prev,
          leadId: String(matched.id),
          leadName: matched.name || '',
          leadPhone: matched.phone || '',
          leadEmail: matched.email || '',
          interestedCourse: nextCourse,
          trainerId: autoTrainer?.id ? String(autoTrainer.id) : prev.trainerId,
          trainerName: autoTrainer?.name || prev.trainerName,
          assignedCounsellor:
            matched.counselor && matched.counselor !== 'Unassigned'
              ? matched.counselor
              : currentUser?.name || 'Admissions Desk',
          interestLevel: ['Hot', 'Warm', 'Cold'].includes(matched.priority) ? matched.priority : 'Warm',
        }));
      }
    } else if (editingDemo) {
      setScheduleForm((prev) => ({
        ...prev,
        leadId: '',
        leadName: '',
        leadPhone: '',
        leadEmail: '',
      }));
    }
  };

  const handleRemoveStudent = (leadIdToRemove) => {
    setSelectedStudents((prev) => {
      const next = prev.filter((s) => String(s.leadId) !== String(leadIdToRemove));
      const last = next[next.length - 1] || null;
      setScheduleForm((formPrev) => ({
        ...formPrev,
        leadId: last ? last.leadId : '',
        leadName: last ? last.leadName : '',
        leadPhone: last ? last.leadPhone : '',
        leadEmail: last ? last.leadEmail : '',
        sessionType: next.length > 1 ? 'Group' : 'Individual',
      }));
      return next;
    });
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
    const studentsPayload = !editingDemo && selectedStudents.length > 0
      ? selectedStudents.map((s) => ({
          leadId: s.leadId ? Number(s.leadId) : null,
          leadName: s.leadName,
          leadPhone: s.leadPhone || '',
          leadEmail: s.leadEmail || '',
        }))
      : null;

    if (!studentsPayload && !scheduleForm.leadName.trim()) {
      setFormConflictError('Please select or add at least one Lead / Student.');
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
          ...(studentsPayload ? { students: studentsPayload } : {}),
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
        throw new Error(data?.error || `Failed to save demo class (HTTP ${res.status})`);
      }
      setIsScheduleOpen(false);
      await loadDemoClasses();
      if (subTab === 'calendar') loadAvailability(calendarDate);
      onRefreshNotifications?.();
      const createdCount = Array.isArray(data.demoClasses) ? data.demoClasses.length : 1;
      showToast(
        'success',
        editingDemo
          ? `Demo ${data.demoClass.demoCode} updated.`
          : createdCount > 1
            ? `Scheduled demo class for ${createdCount} students.`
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

  const handleMarkDemoDone = async (demo) => {
    try {
      const res = await apiFetch(`/api/demo-classes/${demo.id}/complete`, { method: 'PUT' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to mark demo as done (HTTP ${res.status})`);
      }
      setDemoClasses((prev) => prev.map((d) => (d.id === demo.id ? data.demoClass : d)));
      onRefreshNotifications?.();
      showToast('success', `Demo ${data.demoClass.demoCode} marked as Done!`);
    } catch (err) {
      showToast('error', err.message || 'Could not mark demo as done');
    }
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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'My Assigned', value: stats.total, color: 'text-slate-900', bg: 'bg-indigo-50 text-indigo-600', icon: Presentation },
            { label: 'Upcoming', value: stats.upcoming, color: 'text-indigo-700', bg: 'bg-indigo-50 text-indigo-600', icon: Calendar },
            { label: 'Completed', value: stats.completed, color: 'text-emerald-700', bg: 'bg-emerald-50 text-emerald-600', icon: CheckCircle2 },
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
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        {[
          { id: 'list', label: `Demo Schedule (${filteredDemos.length})`, icon: Presentation },
          { id: 'calendar', label: 'Demo Calendar & Trainer Availability', icon: Calendar },
          { id: 'feedbacks', label: `Feedbacks (${feedbackDemos.length})`, icon: MessageSquare },
          ...(!isTrainer
            ? [{ id: 'reschedules', label: `Reschedule Requests (${rescheduleRequestDemos.length})`, icon: Clock }]
            : []),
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
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Demo ID &amp; Lead</th>
                    <th className="px-4 py-3">Schedule &amp; Mode</th>
                    <th className="px-4 py-3">Trainer</th>
                    <th className="px-4 py-3">Feedback &amp; Follow-Up</th>
                    <th className="px-4 py-3">Admission</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">Loading demo classes...</td>
                    </tr>
                  ) : paginatedDemos.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        {isTrainer
                          ? 'No demo classes assigned to you yet.'
                          : 'No demo classes match your filters.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedDemos.map((d) => {
                      const leadInitial = (d.leadName || 'S').trim().charAt(0).toUpperCase();
                      const trainerInitial = (d.trainerName || 'T').trim().charAt(0).toUpperCase();
                      const formattedDate = (() => {
                        if (!d.demoDate) return 'TBD';
                        const dt = new Date(`${d.demoDate}T00:00:00`);
                        if (isNaN(dt.getTime())) return d.demoDate;
                        return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                      })();
                      return (
                      <tr key={d.id} className="hover:bg-indigo-50/25 align-top transition-colors">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200/80">
                              {d.demoCode}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${DEMO_STATUS_BADGES[d.demoStatus] || DEMO_STATUS_BADGES.Scheduled}`}>
                              {d.demoStatus}
                            </span>
                            {d.interestLevel && (
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${INTEREST_BADGES[d.interestLevel] || INTEREST_BADGES.Warm}`}>
                                {d.interestLevel}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 mt-2">
                            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center shrink-0">
                              {leadInitial}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 text-xs truncate">{d.leadName}</div>
                              {d.leadPhone && <div className="text-[11px] text-slate-500 font-mono">{d.leadPhone}</div>}
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/80">
                              {d.interestedCourse || 'General'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="inline-flex flex-col gap-1.5 p-2 rounded-lg bg-slate-50/80 border border-slate-200/80 min-w-[140px]">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900">
                              <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              <span>{formattedDate}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-600 font-medium">
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{d.demoTime || `${d.startTime || '11:00'} - ${d.endTime || '12:00'}`}</span>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                d.demoMode === 'Offline'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-sky-50 text-sky-700 border-sky-200'
                              }`}>
                                {d.demoMode === 'Offline' ? <MapPin className="w-3 h-3" /> : <Video className="w-3 h-3" />}
                                <span>{d.demoMode || 'Online'}</span>
                              </span>
                              {(d.classroom || d.meetingLocation) && (
                                <span className="text-[10px] text-slate-500 truncate max-w-[110px]" title={d.classroom || d.meetingLocation}>
                                  {d.classroom || d.meetingLocation}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold text-[11px] flex items-center justify-center shrink-0">
                              {trainerInitial}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-slate-900 truncate">
                                {d.trainerName || 'Unassigned'}
                              </div>
                              {d.sessionType === 'Group' && (
                                <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-bold">
                                  <Users className="w-2.5 h-2.5" />
                                  Group
                                </span>
                              )}
                            </div>
                          </div>
                          {d.rescheduleRequested && (
                            <div className="mt-1.5 text-[10px] text-rose-700 font-semibold bg-rose-50 px-2 py-1 rounded-md border border-rose-200">
                              Reschedule Req: {d.rescheduleRequestedDate} {d.rescheduleRequestedTime}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 max-w-[230px]">
                          {d.trainerFeedback ? (
                            <div className="p-2 rounded-lg bg-emerald-50/50 border border-emerald-200/70 space-y-1">
                              <p className="text-slate-800 text-[11px] font-medium line-clamp-2">{d.trainerFeedback}</p>
                              <div className="flex items-center gap-2 flex-wrap text-[10px] text-slate-600">
                                <span>Level: <strong>{d.knowledgeLevel || 'Beginner'}</strong></span>
                                {d.recommendedCourse && (
                                  <span className="text-indigo-700 font-semibold">• Rec: {d.recommendedCourse}</span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] text-slate-400 italic inline-block">
                              Pending trainer feedback
                            </div>
                          )}
                          {d.nextFollowUpDate && (
                            <div className="text-[10px] text-slate-500 mt-1.5">
                              Follow-up: <strong className="text-slate-700">{d.nextFollowUpDate}</strong>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {canSchedule ? (
                            <select
                              value={d.admissionStatus}
                              onChange={(e) => handleAdmissionStatusChange(d.id, e.target.value)}
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer shadow-2xs ${ADMISSION_BADGES[d.admissionStatus] || ADMISSION_BADGES.Pending}`}
                            >
                              <option value="Pending">Pending</option>
                              <option value="Converted">Converted</option>
                              <option value="Follow-Up Required">Follow-Up Required</option>
                              <option value="Lost Lead">Lost Lead</option>
                            </select>
                          ) : (
                            <span className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-bold ${ADMISSION_BADGES[d.admissionStatus] || ADMISSION_BADGES.Pending}`}>
                              {d.admissionStatus}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {isTrainer && d.demoStatus === 'Completed' ? (
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Completed</span>
                              </span>
                            ) : (
                              isTrainer &&
                              d.demoStatus !== 'Cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkDemoDone(d)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 shadow-2xs"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Mark Done</span>
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => openFeedbackModal(d)}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold transition-colors"
                            >
                              {d.trainerFeedback ? 'Feedback' : 'Add Feedback'}
                            </button>
                            {isTrainer && d.demoStatus !== 'Completed' && d.demoStatus !== 'Cancelled' && (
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
                                className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition-colors"
                              >
                                Req Reschedule
                              </button>
                            )}
                            {canSchedule && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openScheduleModal(d)}
                                  className="p-1.5 rounded-lg bg-white text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-200 transition-colors shadow-2xs"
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
                                    className="p-1.5 rounded-lg bg-white text-slate-600 hover:text-amber-600 hover:bg-amber-50 border border-slate-200 transition-colors shadow-2xs"
                                    title="Cancel Demo"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                            {isDirector && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDemo(d.id)}
                                className="p-1.5 rounded-lg bg-white text-rose-500 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 transition-colors shadow-2xs"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })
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
            {(isTrainer
              ? availabilityData.filter(
                  (t) =>
                    (currentUser?.trainerId && Number(t.id) === Number(currentUser.trainerId)) ||
                    String(t.name || '').trim().toLowerCase() === String(currentUser?.name || '').trim().toLowerCase()
                )
              : availabilityData
            ).map((t) => (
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
                          {slot.demoStatus || 'Scheduled'}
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

      {/* SUB-TAB 3: FEEDBACKS */}
      {subTab === 'feedbacks' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-indigo-600" />
            <span>Trainer Feedbacks ({feedbackDemos.length})</span>
          </div>
          {feedbackDemos.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">
              No trainer feedback submitted yet. Feedback submitted on demo classes will appear here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Demo ID &amp; Lead</th>
                    <th className="px-4 py-3">Trainer &amp; Counsellor</th>
                    <th className="px-4 py-3">Interest &amp; Knowledge</th>
                    <th className="px-4 py-3">Recommended &amp; Follow-Up</th>
                    <th className="px-4 py-3">Trainer Feedback</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {feedbackDemos.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {d.demoCode}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${DEMO_STATUS_BADGES[d.demoStatus] || DEMO_STATUS_BADGES.Scheduled}`}>
                            {d.demoStatus}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900 mt-1">{d.leadName}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{d.interestedCourse || 'General'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-[11px]">
                          <span className="text-slate-400">Trainer:</span> <strong className="text-slate-900">{d.trainerName}</strong>
                        </div>
                        <div className="text-[11px] mt-0.5">
                          <span className="text-slate-400">Counsellor:</span> <span className="font-semibold text-slate-700">{d.assignedCounsellor}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <div>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${INTEREST_BADGES[d.interestLevel] || INTEREST_BADGES.Warm}`}>
                            {d.interestLevel}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-600">
                          Knowledge: <strong>{d.knowledgeLevel || 'Beginner'}</strong>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-[11px] text-indigo-700 font-semibold">
                          {d.recommendedCourse || d.interestedCourse || '—'}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Follow-up: <strong>{d.nextFollowUpDate || 'Not set'}</strong>
                        </div>
                      </td>
                      <td className="px-4 py-3 max-w-[280px]">
                        <p className="text-slate-700 whitespace-pre-wrap">{d.trainerFeedback}</p>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openFeedbackModal(d)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold"
                        >
                          Edit Feedback
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 4: RESCHEDULE REQUESTS (Admin & Counsellor) */}
      {subTab === 'reschedules' && !isTrainer && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600" />
            <span>Trainer Reschedule Requests ({rescheduleRequestDemos.length})</span>
          </div>
          {rescheduleRequestDemos.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">
              No pending trainer reschedule requests.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Demo ID &amp; Lead</th>
                    <th className="px-4 py-3">Trainer &amp; Counsellor</th>
                    <th className="px-4 py-3">Current Schedule</th>
                    <th className="px-4 py-3">Requested New Schedule</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rescheduleRequestDemos.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {d.demoCode}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${DEMO_STATUS_BADGES[d.demoStatus] || DEMO_STATUS_BADGES.Scheduled}`}>
                            {d.demoStatus}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900 mt-1">{d.leadName}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{d.interestedCourse || 'General'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-[11px]">
                          <span className="text-slate-400">Trainer:</span> <strong className="text-slate-900">{d.trainerName}</strong>
                        </div>
                        <div className="text-[11px] mt-0.5">
                          <span className="text-slate-400">Counsellor:</span> <span className="font-semibold text-slate-700">{d.assignedCounsellor}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{d.demoDate || '—'}</div>
                        <div className="text-[10px] text-slate-500">{d.startTime || '—'} – {d.endTime || '—'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[11px]">
                          {d.rescheduleRequestedDate || '—'} {d.rescheduleRequestedTime || ''}
                        </span>
                      </td>
                      <td className="px-4 py-3 max-w-[260px]">
                        <p className="text-slate-700 whitespace-pre-wrap">{d.rescheduleRequestReason || '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openScheduleModal({
                            ...d,
                            demoDate: d.rescheduleRequestedDate || d.demoDate,
                            startTime: d.rescheduleRequestedTime || d.startTime,
                            demoStatus: 'Rescheduled',
                          })}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold"
                        >
                          Reschedule
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
                <label className="block font-bold text-slate-700 mb-1">
                  {editingDemo ? 'Lead Name *' : 'Add Lead / Student(s) *'}
                </label>
                <select
                  required={Boolean(editingDemo) || selectedStudents.length === 0}
                  value={editingDemo ? scheduleForm.leadId : ''}
                  onChange={(e) => handleLeadSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-900"
                >
                  <option value="">{editingDemo ? 'Select Lead...' : '+ Add Lead / Student...'}</option>
                  {editingDemo &&
                    !availableLeads.some((l) => String(l.id) === String(scheduleForm.leadId)) &&
                    scheduleForm.leadName && (
                      <option value={scheduleForm.leadId || ''}>{scheduleForm.leadName}</option>
                    )}
                  {availableLeads
                    .filter((l) => editingDemo || !selectedStudents.some((s) => String(s.leadId) === String(l.id)))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Student Phone</label>
                <input
                  type="text"
                  value={scheduleForm.leadPhone}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, leadPhone: e.target.value }))}
                  placeholder="Auto-filled on select"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Student Email (for Brevo)</label>
                <input
                  type="email"
                  value={scheduleForm.leadEmail}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, leadEmail: e.target.value }))}
                  placeholder="Auto-filled on select"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              {!editingDemo && selectedStudents.length > 0 && (
                <div className="sm:col-span-3 flex flex-wrap items-center gap-1.5 p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                  <span className="text-[11px] font-bold text-indigo-800 mr-1">
                    Selected ({selectedStudents.length}):
                  </span>
                  {selectedStudents.map((s) => (
                    <span
                      key={s.leadId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-indigo-200 text-xs font-semibold text-slate-800 shadow-2xs"
                    >
                      <span>{s.leadName}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveStudent(s.leadId)}
                        className="text-slate-400 hover:text-rose-600 font-bold leading-none"
                        title="Remove student"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Interested Course</label>
                <select
                  value={scheduleForm.interestedCourse}
                  onChange={(e) => handleCourseSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="">Select Course...</option>
                  {scheduleForm.interestedCourse &&
                    !(courses || []).some(
                      (c) => String(c.name).toLowerCase() === String(scheduleForm.interestedCourse).toLowerCase()
                    ) && (
                      <option value={scheduleForm.interestedCourse}>{scheduleForm.interestedCourse}</option>
                    )}
                  {(courses || []).map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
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
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Start *</label>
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
                    className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">End</label>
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

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setFeedbackDemo(null)} className="px-4 py-2 font-semibold bg-white border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button type="submit" disabled={savingFeedback} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg">
                {savingFeedback ? 'Submitting...' : 'Submit Feedback'}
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

    </div>
  );
}
