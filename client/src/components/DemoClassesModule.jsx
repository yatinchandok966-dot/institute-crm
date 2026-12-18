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

  const [demoClasses, setDemoClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState({ type: '', text: '' });

  // Filters
  const [search, setSearch] = useState('');
  const [interestFilter, setInterestFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [admissionFilter, setAdmissionFilter] = useState('All');

  // Schedule Demo Modal (Counsellor / Admin)
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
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
    demoTime: '11:00 AM',
    demoMode: 'Online',
    meetingLocation: '',
    interestLevel: 'Warm',
    nextFollowUpDate: '',
  });

  // Feedback Modal (Trainer + Admin)
  const [feedbackDemo, setFeedbackDemo] = useState(null);
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackForm, setFeedbackForm] = useState({
    interestLevel: 'Warm',
    trainerFeedback: '',
    recommendedCourse: '',
    nextFollowUpDate: '',
    batchTransferRequest: false,
    batchTransferNotes: '',
    demoStatus: 'Completed',
  });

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
    } catch (err) {
      setError(err.message || 'Could not load demo classes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDemoClasses();
  }, []);

  const stats = useMemo(() => {
    const total = demoClasses.length;
    const scheduled = demoClasses.filter((d) => d.demoStatus === 'Scheduled' || d.demoStatus === 'Rescheduled').length;
    const feedbackCount = demoClasses.filter((d) => Boolean(d.trainerFeedback)).length;
    const transferRequests = demoClasses.filter((d) => d.batchTransferRequest).length;
    const converted = demoClasses.filter((d) => d.admissionStatus === 'Converted').length;
    return { total, scheduled, feedbackCount, transferRequests, converted };
  }, [demoClasses]);

  const filteredDemos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return demoClasses.filter((d) => {
      if (interestFilter !== 'All' && d.interestLevel !== interestFilter) return false;
      if (modeFilter !== 'All' && d.demoMode !== modeFilter) return false;
      if (admissionFilter !== 'All' && d.admissionStatus !== admissionFilter) return false;
      if (!q) return true;
      return (
        (d.leadName || '').toLowerCase().includes(q) ||
        (d.interestedCourse || '').toLowerCase().includes(q) ||
        (d.recommendedCourse || '').toLowerCase().includes(q) ||
        (d.trainerName || '').toLowerCase().includes(q) ||
        (d.assignedCounsellor || '').toLowerCase().includes(q)
      );
    });
  }, [demoClasses, search, interestFilter, modeFilter, admissionFilter]);

  const recentFeedbackDemos = useMemo(
    () => demoClasses.filter((d) => Boolean(d.trainerFeedback) && d.admissionStatus === 'Pending').slice(0, 3),
    [demoClasses]
  );

  const openScheduleModal = () => {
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
      demoTime: '11:00 AM',
      demoMode: 'Online',
      meetingLocation: '',
      interestLevel: firstLead?.priority || 'Warm',
      nextFollowUpDate: '',
    });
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

  const handleCreateDemo = async (e) => {
    e.preventDefault();
    if (!scheduleForm.leadName.trim()) {
      showToast('error', 'Please select or enter a Lead Name.');
      return;
    }
    setSavingSchedule(true);
    try {
      const res = await apiFetch('/api/demo-classes', {
        method: 'POST',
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
          demoTime: scheduleForm.demoTime || '11:00 AM',
          demoMode: scheduleForm.demoMode,
          meetingLocation: scheduleForm.meetingLocation,
          interestLevel: scheduleForm.interestLevel,
          nextFollowUpDate: scheduleForm.nextFollowUpDate || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to schedule demo class');
      }
      setIsScheduleOpen(false);
      await loadDemoClasses();
      onRefreshNotifications?.();
      showToast('success', `Demo scheduled for ${data.demoClass.leadName} with ${data.demoClass.trainerName}.`);
    } catch (err) {
      showToast('error', err.message || 'Could not schedule demo class');
    } finally {
      setSavingSchedule(false);
    }
  };

  const openFeedbackModal = (demo) => {
    setFeedbackDemo(demo);
    setFeedbackForm({
      interestLevel: demo.interestLevel || 'Warm',
      trainerFeedback: demo.trainerFeedback || '',
      recommendedCourse: demo.recommendedCourse || demo.interestedCourse || '',
      nextFollowUpDate: demo.nextFollowUpDate || '',
      batchTransferRequest: Boolean(demo.batchTransferRequest),
      batchTransferNotes: demo.batchTransferNotes || '',
      demoStatus: demo.demoStatus === 'Scheduled' ? 'Completed' : demo.demoStatus || 'Completed',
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

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {isTrainer ? 'My Scheduled Demo Classes' : 'Demo Classes & Feedback'}
            </h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              {isTrainer ? 'Trainer Panel' : 'Admin & Counsellor View'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isTrainer
              ? 'View demo sessions assigned to you, submit feedback, recommend courses, and notify the assigned counsellor instantly.'
              : 'Assign demo classes to trainers, track live trainer feedback notifications, batch transfer requests, and admission conversions.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadDemoClasses}
            className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold rounded-lg shadow-2xs transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {canSchedule && (
            <button
              type="button"
              onClick={openScheduleModal}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Schedule Demo Class</span>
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

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Demos', value: stats.total, color: 'text-slate-900', bg: 'bg-indigo-50 text-indigo-600', icon: Presentation },
          { label: 'Scheduled', value: stats.scheduled, color: 'text-indigo-700', bg: 'bg-indigo-50 text-indigo-600', icon: Calendar },
          { label: 'Feedback Submitted', value: stats.feedbackCount, color: 'text-emerald-700', bg: 'bg-emerald-50 text-emerald-600', icon: MessageSquare },
          { label: 'Batch Transfer Req', value: stats.transferRequests, color: 'text-amber-700', bg: 'bg-amber-50 text-amber-600', icon: ArrowRightLeft },
          { label: 'Converted', value: stats.converted, color: 'text-emerald-700', bg: 'bg-emerald-50 text-emerald-600', icon: UserCheck },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{k.label}</p>
                <p className={`text-2xl font-black mt-1 ${k.color}`}>{k.value}</p>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${k.bg}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Counsellor & Admin Feedback Notification Strip */}
      {!isTrainer && recentFeedbackDemos.length > 0 && (
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
            <Bell className="w-4 h-4 text-indigo-600" />
            <span>Counsellor Action Required — Recent Trainer Demo Feedback</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {recentFeedbackDemos.map((d) => (
              <div key={d.id} className="bg-white rounded-lg border border-indigo-100 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 truncate">{d.leadName}</span>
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

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center gap-2.5 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search lead, course, trainer, counsellor..."
            className="w-full h-9 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
          />
        </div>
        <select
          value={interestFilter}
          onChange={(e) => setInterestFilter(e.target.value)}
          className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700"
        >
          <option value="All">All Interest Levels</option>
          <option value="Hot">Hot</option>
          <option value="Warm">Warm</option>
          <option value="Cold">Cold</option>
        </select>
        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700"
        >
          <option value="All">All Modes</option>
          <option value="Online">Online</option>
          <option value="Offline">Offline</option>
        </select>
        <select
          value={admissionFilter}
          onChange={(e) => setAdmissionFilter(e.target.value)}
          className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700"
        >
          <option value="All">All Admission Status</option>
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

      {/* Demo Classes Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Lead &amp; Course</th>
                <th className="px-4 py-3">Schedule &amp; Mode</th>
                <th className="px-4 py-3">Trainer &amp; Counsellor</th>
                <th className="px-4 py-3">Interest &amp; Follow-up</th>
                <th className="px-4 py-3">Trainer Feedback &amp; Rec. Course</th>
                <th className="px-4 py-3">Admission Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading demo classes...
                  </td>
                </tr>
              ) : filteredDemos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    {isTrainer
                      ? 'No demo classes have been assigned to you yet.'
                      : 'No demo classes match your filters. Click "Schedule Demo Class" to assign one.'}
                  </td>
                </tr>
              ) : (
                filteredDemos.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 align-top">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{d.leadName}</div>
                      {d.leadPhone && <div className="text-[11px] text-slate-500">{d.leadPhone}</div>}
                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold text-[10px]">
                        {d.interestedCourse || 'General'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>{d.demoDate}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{d.demoTime}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                          {d.demoMode === 'Online' ? <Video className="w-3 h-3 text-indigo-600" /> : <MapPin className="w-3 h-3 text-amber-600" />}
                          {d.demoMode}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${DEMO_STATUS_BADGES[d.demoStatus] || DEMO_STATUS_BADGES.Scheduled}`}>
                          {d.demoStatus}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-[11px]">
                        <span className="text-slate-400">Trainer:</span>{' '}
                        <strong className="text-slate-900">{d.trainerName}</strong>
                      </div>
                      <div className="text-[11px] mt-0.5">
                        <span className="text-slate-400">Counsellor:</span>{' '}
                        <span className="font-semibold text-slate-700">{d.assignedCounsellor}</span>
                      </div>
                      {d.batchTransferRequest && (
                        <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                          <ArrowRightLeft className="w-3 h-3" />
                          Batch Transfer Req
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${INTEREST_BADGES[d.interestLevel] || INTEREST_BADGES.Warm}`}>
                        {d.interestLevel === 'Hot' && <Flame className="w-3 h-3" />}
                        {d.interestLevel === 'Warm' && <Sun className="w-3 h-3" />}
                        {d.interestLevel === 'Cold' && <Snowflake className="w-3 h-3" />}
                        {d.interestLevel}
                      </span>
                      <div className="text-[11px] text-slate-500 mt-1">
                        Next Follow-up: <span className="font-semibold text-slate-700">{d.nextFollowUpDate || '—'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-[240px]">
                      {d.trainerFeedback ? (
                        <div className="space-y-1">
                          <p className="text-slate-700 whitespace-pre-wrap">{d.trainerFeedback}</p>
                          {d.recommendedCourse && (
                            <p className="text-[10px] text-indigo-700 font-semibold">
                              Recommended: {d.recommendedCourse}
                            </p>
                          )}
                          {d.batchTransferNotes && (
                            <p className="text-[10px] text-amber-700">
                              Transfer Note: {d.batchTransferNotes}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">Awaiting trainer feedback</span>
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
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openFeedbackModal(d)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold"
                        >
                          {d.trainerFeedback ? 'Edit Feedback' : 'Add Feedback'}
                        </button>
                        {isDirector && (
                          <button
                            type="button"
                            onClick={() => handleDeleteDemo(d.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="Delete Demo"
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
      </div>

      {/* Modal 1: Schedule Demo Class (Counsellor / Admin) */}
      {isScheduleOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form
            onSubmit={handleCreateDemo}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-base text-slate-900">Schedule &amp; Assign Demo Class</h3>
                <p className="text-[11px] text-slate-500">Assign a lead to a trainer; the trainer sees this in their Demo Class panel.</p>
              </div>
              <button type="button" onClick={() => setIsScheduleOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Existing Lead</label>
                <select
                  value={scheduleForm.leadId}
                  onChange={(e) => handleLeadSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="">-- Custom / New Lead Name --</option>
                  {(leads || []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.course || 'No Course'} • {l.priority || 'Warm'})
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
                  placeholder="Student / Lead full name"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Interested Course</label>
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
                <label className="block font-bold text-slate-700 mb-1">Assigned Counsellor</label>
                <input
                  type="text"
                  value={scheduleForm.assignedCounsellor}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, assignedCounsellor: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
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
                <label className="block font-bold text-slate-700 mb-1">Demo Time *</label>
                <input
                  type="text"
                  required
                  value={scheduleForm.demoTime}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, demoTime: e.target.value }))}
                  placeholder="e.g. 11:00 AM"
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
                <label className="block font-bold text-slate-700 mb-1">Next Follow-Up Date</label>
                <input
                  type="date"
                  value={scheduleForm.nextFollowUpDate}
                  onChange={(e) => setScheduleForm((p) => ({ ...p, nextFollowUpDate: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setIsScheduleOpen(false)} className="px-4 py-2 font-semibold bg-white border border-slate-200 rounded-lg">
                Cancel
              </button>
              <button type="submit" disabled={savingSchedule} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg">
                {savingSchedule ? 'Scheduling...' : 'Assign Demo Class'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Modal 2: Trainer Feedback Modal */}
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
                  <span>Submit Demo Feedback — {feedbackDemo.leadName}</span>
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
                <label className="block font-bold text-slate-700 mb-1">Demo Status</label>
                <select
                  value={feedbackForm.demoStatus}
                  onChange={(e) => setFeedbackForm((p) => ({ ...p, demoStatus: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Completed">Completed</option>
                  <option value="Rescheduled">Rescheduled</option>
                  <option value="No Show">No Show</option>
                  <option value="Scheduled">Scheduled</option>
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
                  <option value="">Same as interested ({feedbackDemo.interestedCourse || 'General'})</option>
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
              <label className="block font-bold text-slate-700 mb-1">Trainer Feedback *</label>
              <textarea
                rows={4}
                required
                value={feedbackForm.trainerFeedback}
                onChange={(e) => setFeedbackForm((p) => ({ ...p, trainerFeedback: e.target.value }))}
                placeholder="Share how the student performed, questions asked, readiness for admission..."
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
                <span>Batch Transfer Request (Needs batch change / custom timing)</span>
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
    </div>
  );
}
