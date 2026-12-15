import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  CalendarDays,
  Plus,
  Search,
  MapPin,
  Phone,
  Mail,
  UserCheck,
  CheckCircle2,
  Clock,
  Edit,
  Trash2,
  X,
  RefreshCw,
  AlertCircle,
  Globe,
  Users,
  CalendarPlus,
  TrendingUp,
  FileCheck2
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const EMPTY_COLLEGE_FORM = {
  name: '',
  code: '',
  collegeType: 'Engineering',
  city: '',
  state: '',
  address: '',
  contactPerson: '',
  contactDesignation: 'Placement Officer',
  contactPhone: '',
  contactEmail: '',
  website: '',
  partnershipStatus: 'Active',
  mouSignedDate: '',
  studentStrength: '',
  assignedCoordinator: 'Admissions Desk',
  notes: '',
};

const EMPTY_VISIT_FORM = {
  collegeId: '',
  visitTitle: '',
  visitType: 'Seminar / Workshop',
  visitDate: new Date().toISOString().slice(0, 10),
  visitTime: '10:30 AM',
  visitorName: 'Admissions Desk',
  targetCourse: '',
  status: 'Scheduled',
  expectedStudents: '',
  leadsGenerated: '0',
  outcomeNotes: '',
  nextFollowUpDate: '',
};

export default function CollegesModule({ courses = [], trainers = [] }) {
  const [colleges, setColleges] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeSubTab, setActiveSubTab] = useState('colleges'); // 'colleges' | 'visits'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [visitStatusFilter, setVisitStatusFilter] = useState('All');
  const [selectedCollegeFilterId, setSelectedCollegeFilterId] = useState('');

  const [toast, setToast] = useState({ type: '', text: '' });

  // College Modal
  const [isCollegeModalOpen, setIsCollegeModalOpen] = useState(false);
  const [editingCollegeId, setEditingCollegeId] = useState(null);
  const [collegeForm, setCollegeForm] = useState(EMPTY_COLLEGE_FORM);
  const [savingCollege, setSavingCollege] = useState(false);

  // Visit Modal
  const [isVisitModalOpen, setIsVisitModalOpen] = useState(false);
  const [editingVisitId, setEditingVisitId] = useState(null);
  const [visitForm, setVisitForm] = useState(EMPTY_VISIT_FORM);
  const [savingVisit, setSavingVisit] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'college' | 'visit', id, label }

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast(prev => (prev.text === text ? { type: '', text: '' } : prev));
    }, 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/colleges');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load colleges & visits');
      }
      setColleges(Array.isArray(data.colleges) ? data.colleges : []);
      setVisits(Array.isArray(data.visits) ? data.visits : []);
    } catch (err) {
      showToast('error', err.message || 'Could not load partner colleges');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const staffOptions = useMemo(() => {
    const names = new Set(['Admissions Desk']);
    for (const t of trainers || []) {
      if (t?.name) names.add(t.name);
    }
    return Array.from(names);
  }, [trainers]);

  const stats = useMemo(() => {
    const totalColleges = colleges.length;
    const mouOrActive = colleges.filter(c => c.partnershipStatus === 'Active' || c.partnershipStatus === 'MoU Signed').length;
    const scheduledVisits = visits.filter(v => v.status === 'Scheduled' || v.status === 'Rescheduled').length;
    const completedVisits = visits.filter(v => v.status === 'Completed').length;
    const totalLeadsGenerated = visits.reduce((sum, v) => sum + Number(v.leadsGenerated || 0), 0);
    return { totalColleges, mouOrActive, scheduledVisits, completedVisits, totalLeadsGenerated };
  }, [colleges, visits]);

  const filteredColleges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return colleges.filter((c) => {
      const matchesStatus = statusFilter === 'All' || c.partnershipStatus === statusFilter;
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.code || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (c.contactPerson || '').toLowerCase().includes(q) ||
        (c.collegeType || '').toLowerCase().includes(q)
      );
    });
  }, [colleges, searchQuery, statusFilter]);

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visits.filter((v) => {
      const matchesStatus = visitStatusFilter === 'All' || v.status === visitStatusFilter;
      const matchesCollege = !selectedCollegeFilterId || String(v.collegeId) === String(selectedCollegeFilterId);
      if (!matchesStatus || !matchesCollege) return false;
      if (!q) return true;
      return (
        (v.visitTitle || '').toLowerCase().includes(q) ||
        (v.collegeName || '').toLowerCase().includes(q) ||
        (v.collegeCity || '').toLowerCase().includes(q) ||
        (v.visitorName || '').toLowerCase().includes(q) ||
        (v.targetCourse || '').toLowerCase().includes(q)
      );
    });
  }, [visits, searchQuery, visitStatusFilter, selectedCollegeFilterId]);

  const openNewCollegeModal = () => {
    setEditingCollegeId(null);
    setCollegeForm(EMPTY_COLLEGE_FORM);
    setIsCollegeModalOpen(true);
  };

  const openEditCollegeModal = (college) => {
    setEditingCollegeId(college.id);
    setCollegeForm({
      name: college.name || '',
      code: college.code || '',
      collegeType: college.collegeType || 'Engineering',
      city: college.city || '',
      state: college.state || '',
      address: college.address || '',
      contactPerson: college.contactPerson || '',
      contactDesignation: college.contactDesignation || 'Placement Officer',
      contactPhone: college.contactPhone || '',
      contactEmail: college.contactEmail || '',
      website: college.website || '',
      partnershipStatus: college.partnershipStatus || 'Active',
      mouSignedDate: college.mouSignedDate || '',
      studentStrength: college.studentStrength ? String(college.studentStrength) : '',
      assignedCoordinator: college.assignedCoordinator || 'Admissions Desk',
      notes: college.notes || '',
    });
    setIsCollegeModalOpen(true);
  };

  const openScheduleVisitModal = (collegeId = '', existingVisit = null) => {
    if (existingVisit) {
      setEditingVisitId(existingVisit.id);
      setVisitForm({
        collegeId: String(existingVisit.collegeId || ''),
        visitTitle: existingVisit.visitTitle || '',
        visitType: existingVisit.visitType || 'Seminar / Workshop',
        visitDate: existingVisit.visitDate || new Date().toISOString().slice(0, 10),
        visitTime: existingVisit.visitTime || '',
        visitorName: existingVisit.visitorName || 'Admissions Desk',
        targetCourse: existingVisit.targetCourse || '',
        status: existingVisit.status || 'Scheduled',
        expectedStudents: existingVisit.expectedStudents ? String(existingVisit.expectedStudents) : '',
        leadsGenerated: String(existingVisit.leadsGenerated ?? 0),
        outcomeNotes: existingVisit.outcomeNotes || '',
        nextFollowUpDate: existingVisit.nextFollowUpDate || '',
      });
    } else {
      setEditingVisitId(null);
      setVisitForm({
        ...EMPTY_VISIT_FORM,
        collegeId: collegeId ? String(collegeId) : (colleges[0]?.id ? String(colleges[0].id) : ''),
        visitDate: new Date().toISOString().slice(0, 10),
      });
    }
    setIsVisitModalOpen(true);
  };

  const handleSaveCollege = async (e) => {
    e.preventDefault();
    if (!collegeForm.name.trim()) return;
    setSavingCollege(true);
    try {
      const url = editingCollegeId ? `/api/colleges/${editingCollegeId}` : '/api/colleges';
      const method = editingCollegeId ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify({
          ...collegeForm,
          studentStrength: collegeForm.studentStrength ? Number(collegeForm.studentStrength) : 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save partner college');
      }
      setIsCollegeModalOpen(false);
      await loadData();
      showToast('success', editingCollegeId ? 'Partner college updated.' : 'Partner college added to database.');
    } catch (err) {
      showToast('error', err.message || 'Could not save college');
    } finally {
      setSavingCollege(false);
    }
  };

  const handleSaveVisit = async (e) => {
    e.preventDefault();
    if (!visitForm.collegeId || !visitForm.visitTitle.trim() || !visitForm.visitDate) return;
    setSavingVisit(true);
    try {
      const url = editingVisitId ? `/api/colleges/visits/${editingVisitId}` : '/api/colleges/visits';
      const method = editingVisitId ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify({
          ...visitForm,
          collegeId: Number(visitForm.collegeId),
          expectedStudents: visitForm.expectedStudents ? Number(visitForm.expectedStudents) : 0,
          leadsGenerated: visitForm.leadsGenerated ? Number(visitForm.leadsGenerated) : 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save college visit');
      }
      setIsVisitModalOpen(false);
      await loadData();
      showToast('success', editingVisitId ? 'College visit updated.' : 'College visit scheduled & saved.');
    } catch (err) {
      showToast('error', err.message || 'Could not save college visit');
    } finally {
      setSavingVisit(false);
    }
  };

  const handleMarkCompletedQuick = (visit) => {
    openScheduleVisitModal(visit.collegeId, {
      ...visit,
      status: 'Completed',
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const url =
        deleteTarget.type === 'college'
          ? `/api/colleges/${deleteTarget.id}`
          : `/api/colleges/visits/${deleteTarget.id}`;
      const res = await apiFetch(url, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Delete failed');
      }
      setDeleteTarget(null);
      await loadData();
      showToast('success', `${deleteTarget.type === 'college' ? 'Partner college' : 'College visit'} removed.`);
    } catch (err) {
      showToast('error', err.message || 'Could not delete record');
    }
  };

  const partnershipBadge = (status) => {
    switch (status) {
      case 'MoU Signed':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Active':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'Prospective':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  const visitStatusBadge = (status) => {
    switch (status) {
      case 'Completed':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'Scheduled':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'Rescheduled':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-rose-50 text-rose-700 border-rose-200';
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Building2 className="w-4 h-4" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Colleges &amp; Visits
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {stats.totalColleges} Partner Colleges
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            Manage partner colleges, placement cell contacts, MoU agreements, and schedule or track campus outreach visits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-2xs disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => openScheduleVisitModal()}
            disabled={colleges.length === 0}
            title={colleges.length === 0 ? 'Add a partner college first' : 'Schedule a campus visit'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Schedule Visit
          </button>

          <button
            type="button"
            onClick={openNewCollegeModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Partner College
          </button>
        </div>
      </div>

      {/* Toast Feedback */}
      {toast.text && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Partner Colleges</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats.totalColleges}</p>
            <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">{stats.mouOrActive} Active / MoU</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Upcoming Visits</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats.scheduledVisits}</p>
            <p className="text-[11px] text-indigo-600 font-semibold mt-0.5">Scheduled &amp; Rescheduled</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <CalendarDays className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Completed Visits</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats.completedVisits}</p>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">Outreach sessions finished</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Campus Leads</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats.totalLeadsGenerated}</p>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">Leads generated from visits</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Sub-Tabs & Filters Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('colleges')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
              activeSubTab === 'colleges'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Partner Colleges ({colleges.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('visits')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
              activeSubTab === 'visits'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Visit Schedule &amp; Tracker ({visits.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeSubTab === 'colleges' ? 'Search colleges, city, TPO...' : 'Search visits, college, visitor...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {activeSubTab === 'colleges' ? (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="All">All Statuses</option>
              <option value="MoU Signed">MoU Signed</option>
              <option value="Active">Active</option>
              <option value="Prospective">Prospective</option>
              <option value="Inactive">Inactive</option>
            </select>
          ) : (
            <>
              <select
                value={selectedCollegeFilterId}
                onChange={(e) => setSelectedCollegeFilterId(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[200px]"
              >
                <option value="">All Partner Colleges</option>
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>

              <select
                value={visitStatusFilter}
                onChange={(e) => setVisitStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="All">All Visit Statuses</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Completed">Completed</option>
                <option value="Rescheduled">Rescheduled</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* Content Area */}
      {activeSubTab === 'colleges' ? (
        filteredColleges.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
              <Building2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">No Partner Colleges Found</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add your partner colleges, placement cell contacts, and MoU status to start scheduling campus outreach visits and workshops.
            </p>
            <button
              type="button"
              onClick={openNewCollegeModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Add First Partner College
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredColleges.map((college) => (
              <div
                key={college.id}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900 leading-snug">{college.name}</h3>
                        {college.code && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                            {college.code}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        {[college.city, college.state].filter(Boolean).join(', ') || 'Location not specified'} • {college.collegeType}
                      </p>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${partnershipBadge(college.partnershipStatus)}`}>
                      {college.partnershipStatus}
                    </span>
                  </div>

                  {/* Contact Info */}
                  <div className="bg-slate-50 rounded-lg border border-slate-200/80 p-3 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                        {college.contactPerson || 'No primary contact'}
                      </span>
                      {college.contactDesignation && (
                        <span className="text-[10px] text-slate-500">{college.contactDesignation}</span>
                      )}
                    </div>
                    {college.contactPhone && (
                      <p className="text-slate-600 flex items-center gap-1.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        {college.contactPhone}
                      </p>
                    )}
                    {college.contactEmail && (
                      <p className="text-slate-600 flex items-center gap-1.5 truncate">
                        <Mail className="w-3 h-3 text-slate-400" />
                        {college.contactEmail}
                      </p>
                    )}
                    {college.website && (
                      <p className="text-slate-600 flex items-center gap-1.5 truncate">
                        <Globe className="w-3 h-3 text-slate-400" />
                        {college.website}
                      </p>
                    )}
                  </div>

                  {/* Stats Pill Row */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-[10px] text-slate-400 font-semibold">Visits</p>
                      <p className="text-xs font-bold text-slate-900">{college.totalVisits || 0}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-indigo-50/60 border border-indigo-100">
                      <p className="text-[10px] text-indigo-500 font-semibold">Upcoming</p>
                      <p className="text-xs font-bold text-indigo-700">{college.upcomingVisitsCount || 0}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100">
                      <p className="text-[10px] text-emerald-600 font-semibold">Leads</p>
                      <p className="text-xs font-bold text-emerald-700">{college.totalLeadsGenerated || 0}</p>
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openScheduleVisitModal(college.id)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 inline-flex items-center gap-1"
                    >
                      <CalendarPlus className="w-3 h-3" />
                      Schedule Visit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCollegeFilterId(String(college.id));
                        setActiveSubTab('visits');
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                    >
                      Visits
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditCollegeModal(college)}
                      title="Edit College"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ type: 'college', id: college.id, label: college.name })}
                      title="Delete College"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Visit Schedule & Tracker Tab */
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          {filteredVisits.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <CalendarDays className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">No College Visits Scheduled</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Schedule campus seminars, counseling desks, or placement meetings with your partner colleges and track leads generated.
              </p>
              {colleges.length > 0 && (
                <button
                  type="button"
                  onClick={() => openScheduleVisitModal(selectedCollegeFilterId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Schedule Campus Visit
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Partner College</th>
                    <th className="py-3 px-4">Visit Details</th>
                    <th className="py-3 px-4">Visitor / Course</th>
                    <th className="py-3 px-4">Reach &amp; Leads</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredVisits.map((visit) => (
                    <tr key={visit.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{visit.visitDate}</div>
                        {visit.visitTime && (
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            {visit.visitTime}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{visit.collegeName}</div>
                        {visit.collegeCity && (
                          <div className="text-[11px] text-slate-500">{visit.collegeCity}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="font-semibold text-slate-800">{visit.visitTitle}</div>
                        <span className="inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {visit.visitType}
                        </span>
                        {visit.outcomeNotes && (
                          <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{visit.outcomeNotes}</p>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{visit.visitorName}</div>
                        {visit.targetCourse && (
                          <div className="text-[11px] text-indigo-600 font-medium mt-0.5">{visit.targetCourse}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="text-[11px] text-slate-600 flex items-center gap-1">
                          <Users className="w-3 h-3 text-slate-400" />
                          Expected: <span className="font-bold text-slate-900">{visit.expectedStudents || 0}</span>
                        </div>
                        <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                          Leads: {visit.leadsGenerated || 0}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${visitStatusBadge(visit.status)}`}>
                          {visit.status}
                        </span>
                        {visit.nextFollowUpDate && (
                          <div className="text-[10px] text-slate-400 mt-1">
                            Follow-up: {visit.nextFollowUpDate}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {visit.status !== 'Completed' && (
                            <button
                              type="button"
                              onClick={() => handleMarkCompletedQuick(visit)}
                              title="Mark Completed & Record Leads"
                              className="px-2 py-1 rounded-md text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100"
                            >
                              Complete
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openScheduleVisitModal(visit.collegeId, visit)}
                            title="Edit Visit"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ type: 'visit', id: visit.id, label: visit.visitTitle })}
                            title="Delete Visit"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Partner College Modal */}
      {isCollegeModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {editingCollegeId ? 'Edit Partner College' : 'Add Partner College'}
                    </h2>
                    <p className="text-[11px] text-slate-500">Save partner institution and placement officer details</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCollegeModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveCollege} className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">College Name *</label>
                    <input
                      type="text"
                      required
                      value={collegeForm.name}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="e.g., St. Xavier Institute of Engineering"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">College Code</label>
                    <input
                      type="text"
                      value={collegeForm.code}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, code: e.target.value }))}
                      placeholder="e.g., SXIE-MUM"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">College Type</label>
                    <select
                      value={collegeForm.collegeType}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, collegeType: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Engineering">Engineering</option>
                      <option value="Degree / Arts & Science">Degree / Arts &amp; Science</option>
                      <option value="Polytechnic / Diploma">Polytechnic / Diploma</option>
                      <option value="Management / MBA">Management / MBA</option>
                      <option value="University">University</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Partnership Status</label>
                    <select
                      value={collegeForm.partnershipStatus}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, partnershipStatus: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Active">Active</option>
                      <option value="MoU Signed">MoU Signed</option>
                      <option value="Prospective">Prospective</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">MoU Signed Date</label>
                    <input
                      type="date"
                      value={collegeForm.mouSignedDate}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, mouSignedDate: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                    <input
                      type="text"
                      value={collegeForm.city}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, city: e.target.value }))}
                      placeholder="e.g., Pune"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                    <input
                      type="text"
                      value={collegeForm.state}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, state: e.target.value }))}
                      placeholder="e.g., Maharashtra"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Approx. Student Strength</label>
                    <input
                      type="number"
                      min="0"
                      value={collegeForm.studentStrength}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, studentStrength: e.target.value }))}
                      placeholder="e.g., 1200"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Contact Person</label>
                    <input
                      type="text"
                      value={collegeForm.contactPerson}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, contactPerson: e.target.value }))}
                      placeholder="e.g., Dr. Rajesh Kulkarni"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
                    <input
                      type="text"
                      value={collegeForm.contactDesignation}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, contactDesignation: e.target.value }))}
                      placeholder="e.g., Placement Officer / HOD"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Phone</label>
                    <input
                      type="text"
                      value={collegeForm.contactPhone}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, contactPhone: e.target.value }))}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Email</label>
                    <input
                      type="email"
                      value={collegeForm.contactEmail}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, contactEmail: e.target.value }))}
                      placeholder="tpo@college.edu"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Website</label>
                    <input
                      type="text"
                      value={collegeForm.website}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, website: e.target.value }))}
                      placeholder="https://college.edu"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned CRM Coordinator</label>
                    <select
                      value={collegeForm.assignedCoordinator}
                      onChange={(e) => setCollegeForm(prev => ({ ...prev, assignedCoordinator: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {staffOptions.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Partnership Notes &amp; Remarks</label>
                  <textarea
                    rows={2}
                    value={collegeForm.notes}
                    onChange={(e) => setCollegeForm(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Department interests, seminar permissions, batch windows..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsCollegeModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingCollege}
                    className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-60"
                  >
                    {savingCollege ? 'Saving...' : editingCollegeId ? 'Update College' : 'Save Partner College'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Schedule / Edit Visit Modal */}
      {isVisitModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                    <FileCheck2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {editingVisitId ? 'Update College Visit' : 'Schedule College Visit'}
                    </h2>
                    <p className="text-[11px] text-slate-500">Track campus seminars, meetings, and leads captured</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsVisitModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveVisit} className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Partner College *</label>
                  <select
                    required
                    value={visitForm.collegeId}
                    onChange={(e) => setVisitForm(prev => ({ ...prev, collegeId: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">Select partner college...</option>
                    {colleges.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}{c.city ? ` (${c.city})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Visit Title *</label>
                    <input
                      type="text"
                      required
                      value={visitForm.visitTitle}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, visitTitle: e.target.value }))}
                      placeholder="e.g., Full Stack Career Workshop"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Visit Type</label>
                    <select
                      value={visitForm.visitType}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, visitType: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Seminar / Workshop">Seminar / Workshop</option>
                      <option value="Counseling Desk">Counseling Desk</option>
                      <option value="MoU / Partnership Meeting">MoU / Partnership Meeting</option>
                      <option value="Placement Drive">Placement Drive</option>
                      <option value="Follow-up Visit">Follow-up Visit</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Visit Date *</label>
                    <input
                      type="date"
                      required
                      value={visitForm.visitDate}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, visitDate: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Time Slot</label>
                    <input
                      type="text"
                      value={visitForm.visitTime}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, visitTime: e.target.value }))}
                      placeholder="e.g., 10:30 AM"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                    <select
                      value={visitForm.status}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, status: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Scheduled">Scheduled</option>
                      <option value="Completed">Completed</option>
                      <option value="Rescheduled">Rescheduled</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Visiting Staff / Faculty</label>
                    <select
                      value={visitForm.visitorName}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, visitorName: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {staffOptions.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Target Program / Course</label>
                    <select
                      value={visitForm.targetCourse}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, targetCourse: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">General Programs</option>
                      {courses.map((c) => (
                        <option key={c.id || c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Expected Students</label>
                    <input
                      type="number"
                      min="0"
                      value={visitForm.expectedStudents}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, expectedStudents: e.target.value }))}
                      placeholder="e.g., 120"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Leads Generated</label>
                    <input
                      type="number"
                      min="0"
                      value={visitForm.leadsGenerated}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, leadsGenerated: e.target.value }))}
                      placeholder="0"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Next Follow-up Date</label>
                    <input
                      type="date"
                      value={visitForm.nextFollowUpDate}
                      onChange={(e) => setVisitForm(prev => ({ ...prev, nextFollowUpDate: e.target.value }))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Visit Outcome / Notes</label>
                  <textarea
                    rows={2}
                    value={visitForm.outcomeNotes}
                    onChange={(e) => setVisitForm(prev => ({ ...prev, outcomeNotes: e.target.value }))}
                    placeholder="Key discussions, student interest, seminar feedback..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  />
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsVisitModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingVisit}
                    className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-60"
                  >
                    {savingVisit ? 'Saving...' : editingVisitId ? 'Update Visit' : 'Schedule Visit'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Confirmation Modal */}
      {deleteTarget &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-sm p-6 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">
                Confirm Delete {deleteTarget.type === 'college' ? 'Partner College' : 'Visit'}
              </h3>
              <p className="text-xs text-slate-600">
                Are you sure you want to delete <span className="font-bold text-slate-900">{deleteTarget.label}</span>?
                {deleteTarget.type === 'college' && ' All scheduled visits linked to this college will also be removed.'}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
