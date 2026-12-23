import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import LeadsModule from './components/LeadsModule';
import LeadsRecycleBin from './components/LeadsRecycleBin';
import LeadTimelinePage from './components/LeadTimelinePage';
import AdmissionsModule from './components/AdmissionsModule';
import CoursesModule from './components/CoursesModule';
import BatchesModule from './components/BatchesModule';
import StudentsModule from './components/StudentsModule';
import StudentProfile from './components/Students/StudentProfile';
import FeesModule from './components/FeesModule';
import TrainersModule from './components/TrainersModule';
import CollegesModule from './components/CollegesModule';
import EmailCampaignsModule from './components/EmailCampaignsModule';
import DemoClassesModule from './components/DemoClassesModule';
import AccountSettingsModule from './components/AccountSettingsModule';
import TrainerScheduleModule from './components/TrainerScheduleModule';
import TrainerProfileModule from './components/TrainerProfileModule';
import AssignStudentsModal from './components/AssignStudentsModal';
import BatchCalendarModal from './components/BatchCalendarModal';
import BatchAlerts from './components/BatchAlerts';
import TrainerRequestsModule from './components/TrainerRequestsModule';
import AdminRequestsModule from './components/AdminRequestsModule';

// Modals
import NewLeadModal from "./components/NewLeadModal";
import AdmissionModal from "./components/AdmissionModal";
import AdmissionConfirmationModal from "./components/AdmissionConfirmationModal";
import RecordPaymentModal from "./components/RecordPaymentModal";
import NewBatchModal from "./components/NewBatchModal";
import NewCourseModal from "./components/NewCourseModal";
import ReceiptModal from "./components/ReceiptModal";
import StudentIDModal from "./components/StudentIDModal";
import ShareQRModal from "./components/ShareQRModal";
import PublicInquiryForm from "./components/PublicInquiryForm";
import LoginPage from "./components/LoginPage";
import ActivateAccountPage from "./components/ActivateAccountPage";
import StudentPortalModule from "./components/StudentPortalModule";
import UsersAdminModal from "./components/UsersAdminModal";
import { DashboardSkeleton, ModuleTableSkeleton, ModuleGridSkeleton } from "./components/SkeletonLoader";
import { apiFetch, setCsrfToken, clearCsrfToken, setOnUnauthorized } from "./utils/api";

// Deepak : Change mock data to original data
import { initialInstituteData, isConvertedLeadStatus, isLostLeadStatus } from "./data/constants";
import { isFollowUpDue, getAutoFollowUpDateTime } from "./utils/followUp";

const TAB_STORAGE_KEY = 'edupulse_crm_active_tab';
const SESSION_USER_STORAGE_KEY = 'edupulse_crm_session_user';

const getCachedSessionUser = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id && parsed.role ? parsed : null;
  } catch {
    return null;
  }
};

const saveCachedSessionUser = (user) => {
  if (typeof window === 'undefined') return;
  try {
    if (user && user.id) {
      window.localStorage.setItem(SESSION_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(SESSION_USER_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
};
const VALID_TABS = ['dashboard', 'leads', 'admissions', 'email-campaigns', 'courses', 'colleges', 'batches', 'trainers', 'students', 'fees', 'account-settings', 'schedule', 'demo-classes', 'leave-management', 'profile', 'requests', 'student-courses', 'student-fees', 'student-requests', 'student-timetable', 'student-certifications', 'student-notifications'];
const PATH_TABS = new Set(['courses', 'colleges']);
const STUDENT_ALLOWED_TABS = ['dashboard', 'profile', 'student-courses', 'student-fees', 'student-requests', 'student-timetable', 'student-certifications', 'student-notifications'];
const STUDENT_TAB_PATHS = {
  dashboard: '/student/dashboard',
  profile: '/student/profile',
  'student-courses': '/student/courses',
  'student-fees': '/student/fees',
  'student-requests': '/student/requests',
  'student-timetable': '/student/timetable',
  'student-certifications': '/student/certifications',
  'student-notifications': '/student/notifications',
};
const STUDENT_PATH_TO_TAB = {
  '/student': 'dashboard',
  '/student/dashboard': 'dashboard',
  '/student/profile': 'profile',
  '/student/courses': 'student-courses',
  '/student/fees': 'student-fees',
  '/student/requests': 'student-requests',
  '/student/timetable': 'student-timetable',
  '/student/certifications': 'student-certifications',
  '/student/notifications': 'student-notifications',
};
const TRAINER_ALLOWED_TABS = ['dashboard', 'batches', 'students', 'schedule', 'demo-classes', 'leave-management', 'profile', 'account-settings'];
const TRAINER_TAB_PATHS = {
  dashboard: '/trainer/dashboard',
  batches: '/trainer/batches',
  students: '/trainer/students',
  schedule: '/trainer/schedule',
  'demo-classes': '/trainer/demo-classes',
  'leave-management': '/trainer/requests',
  profile: '/trainer/profile',
  'account-settings': '/trainer/profile',
};
const TRAINER_PATH_TO_TAB = {
  '/trainer': 'dashboard',
  '/trainer/dashboard': 'dashboard',
  '/trainer/batches': 'batches',
  '/trainer/students': 'students',
  '/trainer/schedule': 'schedule',
  '/trainer/demo-classes': 'demo-classes',
  '/trainer/requests': 'leave-management',
  '/trainer/leave-management': 'leave-management',
  '/trainer/profile': 'profile',
};

const getInitialTab = () => {
  if (typeof window === 'undefined') return 'dashboard';
  try {
    const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (normalizedPath === '/leads/recycle-bin') {
      return 'leads';
    }
    if (TRAINER_PATH_TO_TAB[normalizedPath]) {
      return TRAINER_PATH_TO_TAB[normalizedPath];
    }
    if (STUDENT_PATH_TO_TAB[normalizedPath]) {
      return STUDENT_PATH_TO_TAB[normalizedPath];
    }
    const params = new URLSearchParams(window.location.search);
    const paramTab = params.get('tab');
    if (paramTab && VALID_TABS.includes(paramTab)) {
      return paramTab;
    }
    const pathTab = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
    if (pathTab && VALID_TABS.includes(pathTab)) {
      return pathTab;
    }
    const hash = window.location.hash.replace(/^#/, '');
    if (hash && hash !== 'inquire' && VALID_TABS.includes(hash)) {
      return hash;
    }
    const saved = localStorage.getItem(TAB_STORAGE_KEY);
    if (saved && VALID_TABS.includes(saved)) {
      return saved;
    }
  } catch (err) {
    console.warn('Could not read saved tab:', err);
  }
  return 'dashboard';
};

export default function App() {
  const [activeTab, setActiveTab] = useState(getInitialTab);
  const [authState, setAuthState] = useState(() => {
    const cachedUser = getCachedSessionUser();
    return { checked: Boolean(cachedUser), user: cachedUser };
  });
  const [isUsersAdminOpen, setIsUsersAdminOpen] = useState(false);

  // Server-authoritative institute state (never persisted in localStorage)
  const [instituteData, setInstituteData] = useState(() => ({
    ...initialInstituteData,
    recentLeads: [],
    trainers: [],
    admissions: [],
    students: [],
    courses: [],
    deletedCourseIds: [],
    batches: [],
    feeTransactions: [],
    financialAdjustments: [],
    revenueTimeline: [],
  }));

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [dbStatus, setDbStatus] = useState({
    connected: false,
    engine: "PostgreSQL",
  });
  const [currentHash, setCurrentHash] = useState(
    typeof window !== "undefined" ? window.location.hash : "",
  );

  // Deepak : student data -->
  const [students, setStudents] = useState([]);

  const fetchStudents = async () => {
    try {
      const response = await apiFetch("/api/students");
      if (!response.ok) return;
      const result = await response.json();

      if (result.success && Array.isArray(result.data)) {
        setStudents(result.data);
        setInstituteData(prev => ({
          ...prev,
          students: result.data
        }));
      }
    } catch (error) {
      console.error("Error fetching students:", error);
    }
  };

  useEffect(() => {
    setOnUnauthorized(() => {
      clearCsrfToken();
      saveCachedSessionUser(null);
      setAuthState({ checked: true, user: null });
      if (
        typeof window !== 'undefined' &&
        window.location.hash !== '#inquire' &&
        window.location.pathname !== '/reset-password' &&
        window.location.pathname !== '/activate-account'
      ) {
        window.history.replaceState({}, '', '/login');
      }
    });

    if (typeof window !== 'undefined' && window.location.hash === '#inquire') {
      setAuthState((prev) => ({ ...prev, checked: true }));
      return;
    }

    let cancelled = false;
    const checkSession = async (attempt = 0) => {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
        if (res.status === 401) {
          if (cancelled) return;
          clearCsrfToken();
          saveCachedSessionUser(null);
          setAuthState({ checked: true, user: null });
          return;
        }
        if (res.status >= 500 && attempt < 1) {
          await new Promise((r) => setTimeout(r, 700));
          if (!cancelled) return checkSession(attempt + 1);
          return;
        }
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (cancelled) return;
        if (data?.user) {
          setCsrfToken(data.csrfToken);
          saveCachedSessionUser(data.user);
          setAuthState({ checked: true, user: data.user });
        } else {
          setAuthState((prev) => ({ checked: true, user: prev.user }));
        }
      } catch {
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, 700));
          if (!cancelled) return checkSession(attempt + 1);
          return;
        }
        if (!cancelled) {
          setAuthState((prev) => ({ checked: true, user: prev.user }));
        }
      }
    };
    checkSession(0);

    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically persist active tab to localStorage and sync with URL path / query (only when authenticated)
  useEffect(() => {
    try {
      if (typeof window === 'undefined' || window.location.hash === '#inquire') {
        return;
      }

      if (!authState.user) {
        const isPublicAuthRoute =
          window.location.pathname === '/reset-password' ||
          window.location.pathname === '/activate-account';
        if (authState.checked && !isPublicAuthRoute && (window.location.pathname !== '/login' || window.location.search !== '')) {
          window.history.replaceState({}, '', '/login');
        }
        return;
      }

      if (
        authState.user.role === 'trainer' &&
        !TRAINER_ALLOWED_TABS.includes(activeTab)
      ) {
        setActiveTab('dashboard');
        return;
      }

      if (
        authState.user.role === 'student' &&
        !STUDENT_ALLOWED_TABS.includes(activeTab)
      ) {
        setActiveTab('dashboard');
        return;
      }

      if (VALID_TABS.includes(activeTab)) {
        localStorage.setItem(TAB_STORAGE_KEY, activeTab);
        const normalizedPath = window.location.pathname.replace(/\/+$/, '');
        const currentParams = new URLSearchParams(window.location.search);
        if (
          normalizedPath === '/leads/recycle-bin' ||
          normalizedPath === '/reset-password' ||
          currentParams.has('token') ||
          currentParams.has('resetToken')
        ) {
          return;
        }
        const url = new URL(window.location.href);
        if (authState.user.role === 'student' && STUDENT_TAB_PATHS[activeTab]) {
          const expectedPath = STUDENT_TAB_PATHS[activeTab];
          if (url.pathname !== expectedPath || url.searchParams.has('tab')) {
            url.pathname = expectedPath;
            url.searchParams.delete('tab');
            window.history.replaceState({}, '', url);
          }
        } else if (authState.user.role === 'trainer' && TRAINER_TAB_PATHS[activeTab]) {
          const expectedPath = TRAINER_TAB_PATHS[activeTab];
          if (url.pathname !== expectedPath || url.searchParams.has('tab')) {
            url.pathname = expectedPath;
            url.searchParams.delete('tab');
            window.history.replaceState({}, '', url);
          }
        } else if (PATH_TABS.has(activeTab)) {
          const expectedPath = `/${activeTab}`;
          if (url.pathname !== expectedPath || url.searchParams.has('tab')) {
            url.pathname = expectedPath;
            url.searchParams.delete('tab');
            window.history.replaceState({}, '', url);
          }
        } else if (url.pathname !== '/' || url.searchParams.get('tab') !== activeTab) {
          url.pathname = '/';
          url.searchParams.set('tab', activeTab);
          window.history.replaceState({}, '', url);
        }
      }
    } catch (err) {
      console.warn('Could not persist active tab:', err);
    }
  }, [activeTab, authState.checked, authState.user]);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const paramTab = params.get('tab');
      const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      const pathTab = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      const timelineId = params.get('timeline');
      const targetTab = TRAINER_PATH_TO_TAB[normalizedPath]
        ? TRAINER_PATH_TO_TAB[normalizedPath]
        : (paramTab && VALID_TABS.includes(paramTab))
        ? paramTab
        : (pathTab && VALID_TABS.includes(pathTab))
        ? pathTab
        : 'dashboard';
      setSelectedStudentForProfile(null);
      setSelectedLeadForTimelineId(timelineId ? String(timelineId) : null);
      setSelectedLeadForTimeline(null);
      setActiveTab(targetTab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Modal states
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [isShareQROpen, setIsShareQROpen] = useState(false);
  const [isAdmissionModalOpen, setIsAdmissionModalOpen] = useState(false);
  const [leadForConversion, setLeadForConversion] = useState(null);
  const [confirmedAdmissionLetter, setConfirmedAdmissionLetter] =
    useState(null);

  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchToEdit, setBatchToEdit] = useState(null);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [batchToAssign, setBatchToAssign] = useState(null);
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [batchForCalendar, setBatchForCalendar] = useState(null);
  const [isCourseModalOpen, setIsCourseModalOpen] = useState(false);
  const [courseForEdit, setCourseForEdit] = useState(null);
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  const [selectedStudentID, setSelectedStudentID] = useState(null);
  const [selectedStudentForProfile, setSelectedStudentForProfile] = useState(null);
  const [selectedLeadForTimeline, setSelectedLeadForTimeline] = useState(null);
  const [isLeadsRecycleBin, setIsLeadsRecycleBin] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/leads/recycle-bin';
  });

  const openLeadsRecycleBin = () => {
    setSelectedLeadForTimeline(null);
    setSelectedLeadForTimelineId(null);
    setIsLeadsRecycleBin(true);
    setActiveTab('leads');
    if (typeof window !== 'undefined' && window.location.hash !== '#inquire') {
      window.history.pushState({ tab: 'leads', recycleBin: true }, '', '/leads/recycle-bin');
    }
  };

  const closeLeadsRecycleBin = () => {
    setIsLeadsRecycleBin(false);
    setActiveTab('leads');
    if (typeof window !== 'undefined' && window.location.hash !== '#inquire') {
      window.history.pushState({ tab: 'leads' }, '', '/?tab=leads');
    }
  };

  const handleLeadRestored = (restoredLead) => {
    if (!restoredLead) return;
    setInstituteData((prev) => {
      const exists = (prev.recentLeads || []).some((l) => String(l.id) === String(restoredLead.id));
      const updatedLeads = exists
        ? prev.recentLeads
        : [restoredLead, ...(prev.recentLeads || [])];
      return {
        ...prev,
        recentLeads: updatedLeads,
        stats: {
          ...prev.stats,
          newLeadsThisMonth: updatedLeads.length,
        },
      };
    });
  };
  const [selectedLeadForTimelineId, setSelectedLeadForTimelineId] = useState(() => {
    if (typeof window === 'undefined') return null;
    try {
      const t = new URLSearchParams(window.location.search).get('timeline');
      return t ? String(t) : null;
    } catch {
      return null;
    }
  });

  const openLeadTimeline = (lead) => {
    if (!lead) return;
    setSelectedLeadForTimeline(lead);
    setSelectedLeadForTimelineId(String(lead.id));
    if (typeof window !== 'undefined' && window.location.hash !== '#inquire') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'leads');
      url.searchParams.set('timeline', String(lead.id));
      window.history.pushState({ tab: 'leads', timeline: String(lead.id) }, '', url);
    }
  };

  const closeLeadTimeline = () => {
    setSelectedLeadForTimeline(null);
    setSelectedLeadForTimelineId(null);
    if (typeof window !== 'undefined' && window.location.hash !== '#inquire') {
      const url = new URL(window.location.href);
      url.searchParams.delete('timeline');
      window.history.replaceState({ tab: 'leads' }, '', url);
    }
  };

  const [focusedLeadRecord, setFocusedLeadRecord] = useState(null);
  const [focusedAdmissionRecord, setFocusedAdmissionRecord] = useState(null);
  const [focusedFeeRecord, setFocusedFeeRecord] = useState(null);

  const triggerNotificationsRefresh = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('crm:notifications-refresh'));
    }
  };

  // Changes By Deepak -->
  const [selectedStudentProfile, setSelectedStudentProfile] = useState(null);

  // Force pure light theme & listen to URL hash for QR public form
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    localStorage.removeItem("theme");

    const handleHashChange = () => setCurrentHash(window.location.hash);
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  // Fetch initial dashboard stats & DB status from Express backend
  const fetchDashboardData = async () => {
    if (authState.user?.role === 'student') {
      setIsRefreshing(false);
      setHasLoadedOnce(true);
      return true;
    }
    setIsRefreshing(true);
    try {
      const ts = Date.now();
      let statsRes = await apiFetch(`/api/dashboard/stats?t=${ts}`, { cache: "no-store" }).catch(() => null);

      // Retry once if cold start caused a transient failure
      if (!statsRes || !statsRes.ok) {
        await new Promise((r) => setTimeout(r, 400));
        statsRes = await apiFetch(`/api/dashboard/stats?t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
      }

      if (statsRes && statsRes.ok) {
        setDbStatus({ engine: 'PostgreSQL', connected: true, mode: 'PostgreSQL Live' });
        const result = await statsRes.json();
        if (result.success) {
          setInstituteData(prev => {
            const serverLeads = Array.isArray(result.recentLeads) ? result.recentLeads : [];
            const leadMap = new Map();
            serverLeads.forEach(l => {
              if (!l) return;
              const cleanPhone = String(l.phone || '').replace(/\D/g, '').slice(-10);
              const key = cleanPhone ? `phone_${cleanPhone}` : `id_${l.id}`;
              if (!leadMap.has(key)) {
                const normalizedStatus = isLostLeadStatus(l.status) ? 'Lost' : l.status;
                const normalizedPriority = isConvertedLeadStatus(normalizedStatus) ? 'Admitted' : l.priority;
                const autoFollowUpRequired =
                  !isConvertedLeadStatus(normalizedStatus) &&
                  !isLostLeadStatus(normalizedStatus) &&
                  isFollowUpDue(l.nextFollowUpDate);
                leadMap.set(key, {
                  ...l,
                  status: autoFollowUpRequired ? 'Follow-up Required' : normalizedStatus,
                  priority: normalizedPriority,
                });
              }
            });
            const mergedLeads = Array.from(leadMap.values()).map(l => {
              if (l && (l.name === 'Riya' || l.id === 1795421032576) && (!l.source || l.source === 'Website')) {
                return { ...l, source: 'QR Code (Campus Reception)' };
              }
              return l;
            });

            const mergedTrainers = Array.isArray(result.trainers) ? result.trainers : [];

            const serverCourses = Array.isArray(result.courses) ? result.courses : [];
            const deletedSet = new Set((prev.deletedCourseIds || []).map(s => String(s).trim().toLowerCase()));
            const isDeleted = (c) => {
              if (!c) return true;
              const cId = String(c.id || '').trim().toLowerCase();
              const cCode = String(c.code || '').trim().toLowerCase();
              const cName = String(c.name || c.title || '').trim().toLowerCase();
              return (
                (cId && deletedSet.has(cId)) ||
                (cCode && deletedSet.has(cCode)) ||
                (cName && deletedSet.has(cName))
              );
            };
            const mergedCourses = serverCourses.filter(c => c && !isDeleted(c));

            const mergedBatches = Array.isArray(result.batches) ? result.batches : [];
            const mergedAdmissions = Array.isArray(result.admissions) ? result.admissions : [];
            const mergedStudents = Array.isArray(result.students) ? result.students : [];
            const mergedFees = Array.isArray(result.feeTransactions) ? result.feeTransactions : [];

            const totalRev = mergedStudents.reduce((acc, s) => acc + Number(s.feePaid || 0), 0);
            const totalPend = mergedStudents
              .filter(s => !['Dropped', 'Completed'].includes(s.lifecycleStatus || 'Active'))
              .reduce((acc, s) => acc + Number(s.feeDue || 0), 0);
            const totalStuds = mergedStudents.length;
            const totalAdms = mergedAdmissions.length;
            const totalLds = mergedLeads.length;
            const unconvertedLds = mergedLeads.filter(l => !isConvertedLeadStatus(l?.status)).length;
            const convRate = (unconvertedLds + totalAdms) > 0 ? `${Math.round((totalAdms / (unconvertedLds + totalAdms)) * 100)}%` : '0%';
            const collRate = (totalRev + totalPend > 0)
              ? `${Math.round((totalRev / (totalRev + totalPend)) * 100)}%`
              : '100%';

            const mergedStats = {
              totalStudents: totalStuds,
              activeStudentsGrowth: totalStuds > 0 ? `+${totalStuds}` : '0%',
              newLeadsThisMonth: totalLds,
              leadConversionRate: convRate,
              confirmedAdmissions: totalAdms,
              activeCourses: mergedCourses.length,
              activeBatches: mergedBatches.length,
              monthlyRevenue: totalRev,
              revenueGrowth: totalRev > 0 ? '+100%' : '0%',
              pendingFees: totalPend,
              attendanceAverage: '100%',
              feeCollectionRate: collRate
            };

            return {
              ...prev,
              stats: mergedStats,
              courses: mergedCourses,
              batches: mergedBatches,
              recentLeads: mergedLeads,
              trainers: mergedTrainers,
              admissions: mergedAdmissions,
              students: mergedStudents,
              demos: Array.isArray(result.demos) ? result.demos : [],
              meetings: Array.isArray(result.meetings) ? result.meetings : [],
              currentTrainerId: result.currentTrainerId || null,
              feeTransactions: mergedFees,
              financialAdjustments: Array.isArray(result.financialAdjustments) ? result.financialAdjustments : (prev.financialAdjustments || []),
              revenueTimeline: result.revenueTimeline && result.revenueTimeline.length > 0 ? result.revenueTimeline : prev.revenueTimeline,
            };
          });
        }
      }
    } catch (err) {
      console.warn("Backend running in local fallback mode:", err);
      return false;
    } finally {
      setIsRefreshing(false);
      setHasLoadedOnce(true);
    }
    return true;
  };

  useEffect(() => {
    if (authState.user) {
      fetchDashboardData();
    }
  }, [authState.user]);

  // Handlers for Leads (WhatsApp welcome is sent automatically by backend server.js)
  const handleLeadCreated = async (newLead) => {
    const res = await apiFetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newLead)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || data?.message || 'Failed to save lead. Please try again.');
    }
    const rawLeadToAdd = data.lead || newLead;
    const leadToAdd =
      !isConvertedLeadStatus(rawLeadToAdd.status) &&
      !isLostLeadStatus(rawLeadToAdd.status) &&
      isFollowUpDue(rawLeadToAdd.nextFollowUpDate)
        ? { ...rawLeadToAdd, status: 'Follow-up Required' }
        : rawLeadToAdd;

    setInstituteData((prev) => {
      const cleanNewPhone = String(leadToAdd.phone || '').replace(/\D/g, '').slice(-10);
      const filtered = (prev.recentLeads || []).filter(l => {
        if (l.id === leadToAdd.id) return false;
        if (cleanNewPhone && String(l.phone || '').replace(/\D/g, '').slice(-10) === cleanNewPhone) return false;
        return true;
      });
      const updatedLeads = [leadToAdd, ...filtered];
      return {
        ...prev,
        recentLeads: updatedLeads,
        stats: {
          ...prev.stats,
          newLeadsThisMonth: updatedLeads.length,
        },
      };
    });
    triggerNotificationsRefresh();
  };

  const handleLeadUpdated = (updatedLead) => {
    const existingLead = (instituteData.recentLeads || []).find(l => l.id === updatedLead.id);
    const wasConverted = existingLead && isConvertedLeadStatus(existingLead.status);
    const safeUpdatedLead = wasConverted
      ? { ...updatedLead, status: existingLead.status, priority: 'Admitted', nextFollowUpDate: '' }
      : (!isConvertedLeadStatus(updatedLead.status) && !isLostLeadStatus(updatedLead.status) && isFollowUpDue(updatedLead.nextFollowUpDate)
          ? { ...updatedLead, status: 'Follow-up Required' }
          : updatedLead);

    setInstituteData(prev => ({
      ...prev,
      recentLeads: prev.recentLeads.map(l => (l.id === safeUpdatedLead.id ? safeUpdatedLead : l))
    }));
    apiFetch(`/api/leads/${safeUpdatedLead.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(safeUpdatedLead)
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => null);
  };

  const handleLeadDeleted = (leadId) => {
    setInstituteData(prev => {
      const updatedLeads = prev.recentLeads.filter(l => String(l.id) !== String(leadId));
      return {
        ...prev,
        recentLeads: updatedLeads,
        stats: {
          ...prev.stats,
          newLeadsThisMonth: updatedLeads.length
        }
      };
    });
    apiFetch(`/api/leads/${leadId}`, {
      method: 'DELETE'
    }).catch(() => null);
  };

  const handleLeadPermanentlyDeleted = (deletedLead) => {
    if (!deletedLead) return;
    const delPhone = String(deletedLead.phone || '').replace(/\D/g, '').slice(-10);
    setInstituteData(prev => {
      const updatedLeads = (prev.recentLeads || []).filter(l => {
        if (!l) return false;
        if (String(l.id) === String(deletedLead.id)) return false;
        const lPhone = String(l.phone || '').replace(/\D/g, '').slice(-10);
        if (delPhone && lPhone && lPhone === delPhone) return false;
        return true;
      });
      return {
        ...prev,
        recentLeads: updatedLeads,
        stats: {
          ...prev.stats,
          newLeadsThisMonth: updatedLeads.length
        }
      };
    });
  };

  const handleBatchLeadsImported = async (newLeads) => {
    if (!newLeads || newLeads.length === 0) return { success: false, error: 'No leads to import' };
    try {
      const res = await apiFetch('/api/leads/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads: newLeads })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || data?.message || 'Failed to save imported leads to database');
      }
      const savedLeads = Array.isArray(data.leads) && data.leads.length > 0 ? data.leads : newLeads;
      setInstituteData(prev => {
        const existingIds = new Set(prev.recentLeads.map(l => String(l.id)));
        const uniqueSaved = savedLeads.filter(l => !existingIds.has(String(l.id)));
        const updatedLeads = [...uniqueSaved, ...prev.recentLeads];
        return {
          ...prev,
          recentLeads: updatedLeads,
          stats: {
            ...prev.stats,
            newLeadsThisMonth: updatedLeads.length
          }
        };
      });
      triggerNotificationsRefresh();
      return { success: true, count: savedLeads.length };
    } catch (err) {
      console.error('Bulk import DB error:', err);
      throw err;
    }
  };

  const handleUpdateLeadStatus = (leadId, newStatus) => {
    const targetLead = (instituteData.recentLeads || []).find(l => l.id === leadId);
    if (targetLead && isConvertedLeadStatus(targetLead.status)) {
      return;
    }
    const clearFollowUp = isConvertedLeadStatus(newStatus);
    setInstituteData((prev) => ({
      ...prev,
      recentLeads: prev.recentLeads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              status: newStatus,
              ...(clearFollowUp ? { nextFollowUpDate: '' } : {}),
            }
          : l,
      ),
    }));
    apiFetch(`/api/leads/${leadId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => null);
  };

  const handleAssignCounsellor = (leadId, counselor) => {
    setInstituteData(prev => ({
      ...prev,
      recentLeads: prev.recentLeads.map(l => (l.id === leadId ? { ...l, counselor } : l))
    }));
    apiFetch(`/api/leads/${leadId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ counselor })
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => null);
  };

  const handleUpdateLeadPriority = (leadId, newPriority, nextFollowUpDate) => {
    setInstituteData((prev) => ({
      ...prev,
      recentLeads: (prev.recentLeads || []).map((l) =>
        l.id === leadId
          ? {
              ...l,
              priority: newPriority,
              ...(nextFollowUpDate ? { nextFollowUpDate } : {}),
            }
          : l
      ),
    }));

    apiFetch(`/api/leads/${leadId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        priority: newPriority,
        ...(nextFollowUpDate ? { nextFollowUpDate } : {}),
      }),
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => null);
  };

  const handleAddLeadNote = (leadId, note) => {
    setInstituteData(prev => ({
      ...prev,
      recentLeads: prev.recentLeads.map(l => {
        if (l.id === leadId) {
          const notesList = [note, ...(l.notesList || [])];
          return { ...l, notesList, notes: note.text };
        }
        return l;
      })
    }));
    apiFetch(`/api/leads/${leadId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note)
    }).catch(() => null);
  };

  const handleLogLeadCall = (leadId, call, nextFollowUp) => {
    const nextIsDue = Boolean(nextFollowUp && isFollowUpDue(nextFollowUp));
    setInstituteData(prev => ({
      ...prev,
      recentLeads: prev.recentLeads.map(l => {
        if (l.id === leadId) {
          const callHistory = [call, ...(l.callHistory || [])];
          const canAutoChangeStatus = !isConvertedLeadStatus(l.status) && !isLostLeadStatus(l.status);
          const shouldPromoteToContacted = !l.status || l.status === 'New' || l.status === 'New Inquiry';
          const nextStatus = canAutoChangeStatus
            ? (nextIsDue ? 'Follow-up Required' : (shouldPromoteToContacted ? 'Contacted' : l.status))
            : l.status;
          return {
            ...l,
            callHistory,
            status: nextStatus,
            ...(nextFollowUp ? { nextFollowUpDate: nextFollowUp } : {})
          };
        }
        return l;
      })
    }));
    apiFetch(`/api/leads/${leadId}/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...call, nextFollowUpDate: nextFollowUp })
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => null);
  };

  const handleLeadTimelineSaved = (leadId, updates) => {
    setInstituteData(prev => ({
      ...prev,
      recentLeads: (prev.recentLeads || []).map(l => {
        if (String(l.id) !== String(leadId)) return l;
        const nextComms = updates.newCommunication
          ? [updates.newCommunication, ...(l.communications || [])]
          : (l.communications || []);
        return {
          ...l,
          name: updates.name || l.name,
          status: updates.status || l.status,
          priority: updates.priority || l.priority,
          urgency: updates.urgency || l.urgency,
          category: updates.category || l.category,
          communicationChannel: updates.communicationChannel || l.communicationChannel,
          nextFollowUpDate: updates.nextFollowUpDate || l.nextFollowUpDate,
          communications: nextComms
        };
      })
    }));
    setSelectedLeadForTimeline(prev => {
      if (!prev || String(prev.id) !== String(leadId)) return prev;
      const nextComms = updates.newCommunication
        ? [updates.newCommunication, ...(prev.communications || [])]
        : (prev.communications || []);
      return {
        ...prev,
        name: updates.name || prev.name,
        status: updates.status || prev.status,
        priority: updates.priority || prev.priority,
        urgency: updates.urgency || prev.urgency,
        category: updates.category || prev.category,
        communicationChannel: updates.communicationChannel || prev.communicationChannel,
        nextFollowUpDate: updates.nextFollowUpDate || prev.nextFollowUpDate,
        communications: nextComms
      };
    });
  };

  // Convert Lead to Admission trigger
  const handleConvertToAdmission = (lead) => {
    setLeadForConversion(lead);
    setIsAdmissionModalOpen(true);
  };

  // On Admission Created (Sends ONLY Admission Confirmation from Admissions Pipeline)
  const handleAdmissionCreated = (newAdmission, newStudent) => {
    if (!newAdmission) return;
    const safeStudentName = newAdmission.studentName || newAdmission.student_name || newAdmission.name || 'Student';
    const safeAdmNo = newAdmission.admissionNo || newAdmission.admission_no || `ADM-2026-${Date.now().toString().slice(-4)}`;
    const safeAppNo = newAdmission.applicationNo || newAdmission.application_no || `APP-2026-${Date.now().toString().slice(-4)}`;
    const safePaid = Number(newAdmission.admissionFeePaid ?? newAdmission.admission_fee_paid ?? 0);
    const safeDue = Number(newAdmission.feeDue ?? newAdmission.fee_due ?? 0);
    const safeTotal = Number(newAdmission.totalCourseFee ?? newAdmission.total_course_fee ?? (safePaid + safeDue));

    const safeAdmission = {
      ...newAdmission,
      studentName: safeStudentName,
      student_name: safeStudentName,
      admissionNo: safeAdmNo,
      admission_no: safeAdmNo,
      applicationNo: safeAppNo,
      application_no: safeAppNo,
      admissionFeePaid: safePaid,
      admission_fee_paid: safePaid,
      feeDue: safeDue,
      fee_due: safeDue,
      totalCourseFee: safeTotal,
      total_course_fee: safeTotal,
      course: newAdmission.course || 'Full Stack Web Development (MERN)',
      batch: newAdmission.batch || 'General Cohort',
      status: newAdmission.status || 'Admission Confirmed',
      admissionDate: newAdmission.admissionDate || newAdmission.admission_date || new Date().toISOString().split('T')[0]
    };

    const finalStudent = newStudent || {
      id: Date.now(),
      studentId: `STU-${String(safeAdmission.admissionNo || Date.now()).replace(/\D/g, '') || 'NEW'}`,
      name: safeAdmission.studentName,
      phone: safeAdmission.phone,
      email: safeAdmission.email,
      guardian: safeAdmission.guardianName,
      guardianPhone: safeAdmission.guardianPhone,
      course: safeAdmission.course,
      batch: safeAdmission.batch,
      date: safeAdmission.admissionDate || safeAdmission.admission_date || new Date().toISOString().split('T')[0],
      feeTotal: safeTotal,
      feePaid: safePaid,
      feeDue: safeDue,
      paymentPlan: safeAdmission.paymentPlan || '',
      feeStatus: safeDue === 0 ? 'Paid' : 'Partial',
      attendance: 100,
      status: 'Active'
    };

    setInstituteData((prev) => {
      const leadPhone = String(safeAdmission.phone || '').replace(/\D/g, '').slice(-10);
      const targetLeadId = safeAdmission.leadId || leadForConversion?.id;
      const targetLeadName = (safeAdmission.studentName || leadForConversion?.name || '').trim().toLowerCase();

      const updatedLeads = (prev.recentLeads || []).map((l) => {
        if (!l) return l;
        const lCleanPhone = String(l.phone || '').replace(/\D/g, '').slice(-10);
        const isMatched = Boolean(
          (targetLeadId && String(l.id) === String(targetLeadId)) ||
          (leadForConversion?.id && String(l.id) === String(leadForConversion.id)) ||
          (leadPhone && lCleanPhone && leadPhone === lCleanPhone) ||
          (!targetLeadId && !leadPhone && l.name && targetLeadName && l.name.trim().toLowerCase() === targetLeadName)
        );
        return isMatched
          ? { ...l, status: 'Lead Confirmed (Admitted)', priority: 'Admitted', nextFollowUpDate: '' }
          : l;
      });

      const existingStudents = prev.students || [];
      const updatedStudents = !existingStudents.some(s =>
        (finalStudent.studentId && s.studentId === finalStudent.studentId) ||
        (finalStudent.admissionNo && s.admissionNo === finalStudent.admissionNo)
      )
        ? [finalStudent, ...existingStudents]
        : existingStudents;

      const existingAdmissions = prev.admissions || [];
      const updatedAdmissions = !existingAdmissions.some(a =>
        (safeAdmission.id && a.id === safeAdmission.id) ||
        (safeAdmission.admissionNo && (a.admissionNo === safeAdmission.admissionNo || a.admission_no === safeAdmission.admissionNo))
      )
        ? [safeAdmission, ...existingAdmissions]
        : existingAdmissions;

      const updatedFees = [...(prev.feeTransactions || [])];
      const paidAmount = safePaid;
      if (paidAmount > 0) {
        const rcpSeq = String(updatedFees.length + 1).padStart(4, "0");
        updatedFees.unshift({
          receiptNo: `RCP-2026-${rcpSeq}`,
          studentName: safeAdmission.studentName,
          studentId: finalStudent?.studentId || "STU-NEW",
          course: safeAdmission.course,
          amount: paidAmount,
          mode: "Admission Registration (UPI / Bank)",
          date: new Date().toISOString().replace("T", " ").substring(0, 16),
          collectedBy: safeAdmission.counselor || "Admissions Desk",
          status: "Success",
        });
      }

      const totalRevenue = updatedStudents.reduce(
        (acc, s) => acc + Number(s.feePaid || 0),
        0,
      );
      const totalPending = updatedStudents.reduce(
        (acc, s) => acc + Number(s.feeDue || 0),
        0,
      );

      return {
        ...prev,
        admissions: updatedAdmissions,
        recentLeads: updatedLeads,
        students: updatedStudents,
        feeTransactions: updatedFees,
        stats: {
          ...prev.stats,
          confirmedAdmissions: updatedAdmissions.length,
          totalStudents: updatedStudents.length,
          monthlyRevenue: totalRevenue,
          pendingFees: totalPending,
          leadConversionRate: (() => {
            const unconvertedCount = updatedLeads.filter(l => !isConvertedLeadStatus(l?.status)).length;
            return unconvertedCount + updatedAdmissions.length > 0
              ? `${Math.round((updatedAdmissions.length / (unconvertedCount + updatedAdmissions.length)) * 100)}%`
              : "0%";
          })(),
        },
      };
    });

    const targetLeadId = safeAdmission.leadId || leadForConversion?.id;
    if (!safeAdmission._persisted && targetLeadId) {
      apiFetch(`/api/leads/${targetLeadId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Lead Confirmed (Admitted)' })
      }).catch(() => null);
    }

    setLeadForConversion(null);
    setIsAdmissionModalOpen(false);
    handleTabChange('admissions');

    // Send ONLY Admission Confirmation WhatsApp from Admissions Pipeline
    if (safeAdmission.phone) {
      const admMsg =
        `Admission Confirmed! 🎉\n\n` +
        `Dear *${safeAdmission.studentName}*,\n` +
        `Welcome to *Progressive Careers*! Your admission is confirmed:\n` +
        `• Admission ID: *${safeAdmission.admissionNo}*\n` +
        `• Course: *${safeAdmission.course}*\n` +
        `• Batch: *${safeAdmission.batch}*\n\n` +
        `We wish you a great learning journey ahead!`;

      apiFetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: safeAdmission.phone, message: admMsg })
      }).catch(() => null);
    }

    // Notify backend to persist admission
    apiFetch('/api/admissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...safeAdmission,
        studentId: finalStudent?.studentId,
        totalFee: safeTotal,
        paidFee: safePaid,
        dueFee: safeDue,
        admissionFeePaid: safePaid
      })
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => null);
  };

  const handleUpdateAdmissionStatus = (admId, newStatus) => {
    setInstituteData((prev) => ({
      ...prev,
      admissions: prev.admissions.map((a) =>
        a.id === admId ? { ...a, status: newStatus } : a,
      ),
    }));
    apiFetch(`/api/admissions/${admId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    }).catch(() => null);
  };

  const handleDeleteAdmission = (admissionId) => {
    if (!admissionId) return;

    const coldFollowUpDate = getAutoFollowUpDateTime('Cold');

    setInstituteData((prev) => {
      const targetAdm = (prev.admissions || []).find(
        (a) =>
          String(a.id) === String(admissionId) ||
          String(a.admissionNo) === String(admissionId) ||
          String(a.admission_no) === String(admissionId)
      );
      const targetAdmNo = targetAdm?.admissionNo || targetAdm?.admission_no || String(admissionId);
      const targetPhone = targetAdm?.phone
        ? String(targetAdm.phone).replace(/\D/g, '').slice(-10)
        : '';
      const targetName = (targetAdm?.studentName || targetAdm?.student_name || '').trim().toLowerCase();

      const updatedLeads = (prev.recentLeads || []).map((l) => {
        if (!l || !isConvertedLeadStatus(l.status)) return l;
        const lPhone = l.phone ? String(l.phone).replace(/\D/g, '').slice(-10) : '';
        const lName = (l.name || '').trim().toLowerCase();
        const matchesAdm = Boolean(
          (targetAdm?.leadId && String(l.id) === String(targetAdm.leadId)) ||
          (targetPhone && lPhone && lPhone === targetPhone) ||
          (!targetPhone && targetName && lName && lName === targetName)
        );
        return matchesAdm
          ? {
              ...l,
              status: 'Lost',
              priority: 'Cold',
              urgency: 'Low',
              nextFollowUpDate: coldFollowUpDate,
            }
          : l;
      });

      const updatedAdmissions = (prev.admissions || []).filter(
        (a) =>
          String(a.id) !== String(admissionId) &&
          String(a.admissionNo) !== String(admissionId) &&
          String(a.admission_no) !== String(admissionId)
      );

      const updatedStudents = (prev.students || []).filter((s) => {
        const sAdmNo = s.admissionNo || s.admission_no;
        if (sAdmNo && targetAdmNo && String(sAdmNo) === String(targetAdmNo)) {
          return false;
        }
        const sPhone = s.phone ? String(s.phone).replace(/\D/g, '').slice(-10) : '';
        if (!sAdmNo && targetPhone && sPhone && sPhone === targetPhone) {
          return false;
        }
        return true;
      });

      const totalRevenue = updatedStudents.reduce(
        (acc, s) => acc + (Number(s.feePaid) || 0),
        0
      );
      const totalPending = updatedStudents.reduce(
        (acc, s) => acc + (Number(s.feeDue) || 0),
        0
      );

      return {
        ...prev,
        admissions: updatedAdmissions,
        recentLeads: updatedLeads,
        students: updatedStudents,
        stats: {
          ...prev.stats,
          confirmedAdmissions: updatedAdmissions.length,
          totalRevenue,
          pendingFees: totalPending,
          conversionRate: (() => {
            const unconvertedCount = updatedLeads.filter(l => !isConvertedLeadStatus(l?.status)).length;
            return unconvertedCount + updatedAdmissions.length > 0
              ? `${Math.round((updatedAdmissions.length / (unconvertedCount + updatedAdmissions.length)) * 100)}%`
              : "0%";
          })(),
          collectionRate:
            totalRevenue + totalPending > 0
              ? `${Math.round((totalRevenue / (totalRevenue + totalPending)) * 100)}%`
              : "100%",
        },
      };
    });

    apiFetch(`/api/admissions/${admissionId}`, {
      method: "DELETE",
    })
      .then(() => triggerNotificationsRefresh())
      .catch((err) => console.warn("Failed to delete admission from server:", err));
  };

  const handleDeleteStudent = async (student) => {
    if (!student) return;
    const targetId = student.studentId || student.id || student.admissionNo;
    if (!targetId) return;

    const cleanTargetPhone = student.phone
      ? String(student.phone).replace(/\D/g, '').slice(-10)
      : '';

    setInstituteData((prev) => {
      const updatedStudents = (prev.students || []).filter((s) => {
        const cleanSPhone = s.phone ? String(s.phone).replace(/\D/g, '').slice(-10) : '';
        const matches =
          (student.id != null && s.id != null && String(s.id) === String(student.id)) ||
          (student.studentId && s.studentId && s.studentId === student.studentId) ||
          (student.admissionNo && s.admissionNo && s.admissionNo === student.admissionNo) ||
          (cleanTargetPhone && cleanSPhone && cleanSPhone === cleanTargetPhone);
        return !matches;
      });

      const totalRevenue = updatedStudents.reduce(
        (acc, s) => acc + (Number(s.feePaid) || 0),
        0
      );
      const totalPending = updatedStudents.reduce(
        (acc, s) => acc + (Number(s.feeDue) || 0),
        0
      );
      const collRate =
        totalRevenue + totalPending > 0
          ? `${Math.round((totalRevenue / (totalRevenue + totalPending)) * 100)}%`
          : "100%";

      return {
        ...prev,
        students: updatedStudents,
        stats: {
          ...prev.stats,
          totalStudents: updatedStudents.length,
          monthlyRevenue: totalRevenue,
          pendingFees: totalPending,
          feeCollectionRate: collRate,
          pendingFeesAmount: totalPending,
          collectionRate: collRate,
        },
      };
    });

    setSelectedStudentForProfile((prev) => {
      if (!prev) return null;
      const isMatch =
        (student.id != null && prev.id != null && String(prev.id) === String(student.id)) ||
        (student.studentId && prev.studentId && prev.studentId === student.studentId);
      return isMatch ? null : prev;
    });

    try {
      const res = await apiFetch(`/api/students/${encodeURIComponent(targetId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        console.warn("Failed to delete student from server:", errData.error || res.status);
        fetchDashboardData();
      }
    } catch (err) {
      console.warn("Failed to delete student from server:", err);
      fetchDashboardData();
    }
  };

  // Fees Module: Sends Pending Fee Reminder WITH Monthly Installment breakdown when balance is due
  const handlePaymentRecorded = (newReceipt) => {
    const rName = (newReceipt.studentName || newReceipt.student_name || newReceipt.name || '').trim();
    const rStuId = newReceipt.studentId || newReceipt.student_id || '';
    const paidNow = Number(newReceipt.amount || 0);

    // Find student in students OR admissions list to get exact phone, fee & payment plan
    const matchedStu = (instituteData.students || []).find(
      (s) =>
        (rStuId && (s.studentId === rStuId || s.admissionNo === rStuId)) ||
        (s.name && rName && s.name.trim().toLowerCase() === rName.toLowerCase())
    );
    const matchedAdm = (instituteData.admissions || []).find(
      (a) =>
        (rStuId && (a.admissionNo === rStuId || a.admission_no === rStuId)) ||
        ((a.studentName || a.student_name) && rName && (a.studentName || a.student_name).trim().toLowerCase() === rName.toLowerCase())
    );

    const receiptPhone = newReceipt.phone || matchedStu?.phone || matchedAdm?.phone || '';
    const courseName = newReceipt.course || matchedStu?.course || matchedAdm?.course || '';
    const paymentPlan = matchedAdm?.paymentPlan || matchedStu?.paymentPlan || newReceipt.paymentPlan || '';

    const totalFee = Number(
      matchedStu?.totalFee ?? matchedStu?.feeTotal ?? matchedAdm?.totalFee ?? matchedAdm?.totalCourseFee ?? 0
    );
    const prevPaid = Number(
      matchedStu?.feePaid ?? matchedAdm?.paidFee ?? matchedAdm?.admissionFeePaid ?? 0
    );
    const newPaidTotal = prevPaid + paidNow;
    const updatedDue = totalFee > 0
      ? Math.max(0, totalFee - newPaidTotal)
      : Math.max(0, Number(matchedStu?.feeDue ?? matchedAdm?.dueFee ?? matchedAdm?.feeDue ?? 0) - paidNow);

    setInstituteData((prev) => {
      let updatedStudentTotal = 0;
      let updatedStudentPaid = Number(newReceipt.amount || 0);
      let updatedStudentDue = 0;

      const updatedStudents = prev.students.map((s) => {
        const matchesId = newReceipt.studentId && s.studentId && s.studentId === newReceipt.studentId;
        const matchesName = !newReceipt.studentId && s.name && newReceipt.studentName && s.name.toLowerCase() === newReceipt.studentName.toLowerCase();
        if (matchesId || matchesName) {
          const newPaid = Number(s.feePaid || 0) + Number(newReceipt.amount || 0);
          const total = Number(s.feeTotal || 0);
          const newDue = Math.max(0, total - newPaid);
          updatedStudentTotal = total;
          updatedStudentPaid = newPaid;
          updatedStudentDue = newDue;
          return {
            ...s,
            totalFee: total,
            feeTotal: total,
            feePaid: newPaid,
            feeDue: newDue,
            feeStatus: newDue === 0 ? "Paid" : "Partial",
          };
        }
        return s;
      });

      const consolidatedTx = {
        ...newReceipt,
        amount: updatedStudentPaid,
        feesPaid: updatedStudentPaid,
        totalFees: updatedStudentTotal,
        remainingFees: updatedStudentDue,
      };

      const existingIdx = (prev.feeTransactions || []).findIndex((tx) =>
        (newReceipt.studentId && tx.studentId && tx.studentId.toLowerCase() === newReceipt.studentId.toLowerCase()) ||
        (!newReceipt.studentId && newReceipt.studentName && tx.studentName && tx.studentName.toLowerCase() === newReceipt.studentName.toLowerCase())
      );

      const updatedFees = existingIdx >= 0
        ? prev.feeTransactions.map((tx, idx) => (idx === existingIdx ? { ...tx, ...consolidatedTx } : tx))
        : [consolidatedTx, ...prev.feeTransactions];
      const totalRevenue = updatedStudents.reduce(
        (acc, s) => acc + Number(s.feePaid || 0),
        0,
      );
      const totalPending = updatedStudents.reduce(
        (acc, s) => acc + Number(s.feeDue || 0),
        0,
      );

      return {
        ...prev,
        feeTransactions: updatedFees,
        students: updatedStudents,
        stats: {
          ...prev.stats,
          monthlyRevenue: totalRevenue,
          pendingFees: totalPending,
          feeCollectionRate:
            totalRevenue + totalPending > 0 ?
              `${Math.round((totalRevenue / (totalRevenue + totalPending)) * 100)}%`
            : "100%",
        },
      };
    });

    // Send Pending Fee Reminder with Monthly Installment breakdown via backend route
    if (receiptPhone && updatedDue > 0) {
      apiFetch('/api/whatsapp/remind-fee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: receiptPhone,
          studentName: rName || 'Student',
          course: courseName,
          dueFee: updatedDue,
          totalFee,
          paidFee: newPaidTotal,
          paymentPlan
        })
      }).catch(() => null);
    }

    apiFetch('/api/fees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newReceipt, studentName: rName, phone: receiptPhone })
    })
      .then(() => {
        fetchDashboardData();
        triggerNotificationsRefresh();
      })
      .catch(() => triggerNotificationsRefresh());
  };

  const handleRescheduleClass = async (batchId, originalDate, newTime, newRoom, isCancelled) => {
    const updateBatchState = (b) => {
      if (b.id === batchId) {
        const sessions = Array.isArray(b.rescheduledSessions) ? b.rescheduledSessions : [];
        const idx = sessions.findIndex(s => s.originalDate === originalDate);
        const newSession = { originalDate, newTime, newRoom, isCancelled };
        const newSessions = [...sessions];
        if (idx > -1) newSessions[idx] = newSession;
        else newSessions.push(newSession);
        return { ...b, rescheduledSessions: newSessions };
      }
      return b;
    };

    setInstituteData(prev => ({
      ...prev,
      batches: prev.batches.map(updateBatchState)
    }));
    setBatchForCalendar(prev => prev ? updateBatchState(prev) : null);

    apiFetch(`/api/batches/${batchId}/reschedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ originalDate, newTime, newRoom, isCancelled })
    }).catch(console.warn);
  };

  const handleBatchCreated = async (batchData, isEdit = false) => {
    setInstituteData((prev) => {
      const updatedBatches = isEdit
        ? prev.batches.map(b => b.id === batchData.id ? batchData : b)
        : [batchData, ...prev.batches];
      return {
        ...prev,
        batches: updatedBatches,
        stats: {
          ...prev.stats,
          activeBatches: updatedBatches.length,
        },
      };
    });

    const method = isEdit ? 'PUT' : 'POST';
    const url = isEdit ? `/api/batches/${batchData.id}` : '/api/batches';

    try {
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batchData)
      });
      const json = await res.json().catch(() => null);
      if (!isEdit && json?.success && json?.batch) {
        setInstituteData((prev) => ({
          ...prev,
          batches: prev.batches.map(b => (b.id === batchData.id ? json.batch : b)),
        }));
      }
    } catch (err) {
      console.warn('Batch save error:', err);
    }

    setBatchToEdit(null);
  };

  const handleDeleteBatch = (batch) => {
    if (!window.confirm(`Are you sure you want to delete batch "${batch.name}"?`)) return;

    setInstituteData(prev => ({
      ...prev,
      batches: prev.batches.filter(b => b.id !== batch.id)
    }));

    apiFetch(`/api/batches/${batch.id}`, { method: 'DELETE' }).catch(() => null);
  };

  const handleAssignStudents = async (batchId, studentIds) => {
    setInstituteData(prev => {
      const batch = prev.batches.find(b => b.id === batchId);
      const batchName = batch ? batch.name : '';
      const updatedStudents = prev.students.map(s =>
        studentIds.includes(s.id) ? { ...s, batch: batchName } : s
      );
      return { ...prev, students: updatedStudents };
    });

    apiFetch(`/api/batches/${batchId}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentIds })
    }).then(() => fetchDashboardData()).catch(console.warn);
  };

  const handleTransferStudent = async (studentId, newBatchId) => {
    setInstituteData(prev => {
      const batch = prev.batches.find(b => b.id === newBatchId);
      const batchName = batch ? batch.name : '';
      const updatedStudents = prev.students.map(s =>
        s.id === studentId ? { ...s, batch: batchName } : s
      );
      return { ...prev, students: updatedStudents };
    });

    apiFetch('/api/batches/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId, newBatchId })
    }).then(() => fetchDashboardData()).catch(console.warn);
  };

  const handleCourseCreated = (courseData, isEdit) => {
    setInstituteData(prev => {
      const updatedCourses = isEdit
        ? prev.courses.map(c => (c.id === courseData.id ? courseData : c))
        : [courseData, ...prev.courses];

      return {
        ...prev,
        courses: updatedCourses,
        stats: {
          ...prev.stats,
          activeCourses: updatedCourses.length,
        },
      };
    });

    if (isEdit) {
      apiFetch(`/api/courses/${courseData.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(courseData)
      })
        .then(() => fetchDashboardData())
        .catch(() => null);
    } else {
      apiFetch('/api/courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(courseData)
      })
        .then(() => fetchDashboardData())
        .catch(() => null);
    }
  };

  const handleDeleteCourse = (courseParam) => {
    const courseObj = typeof courseParam === 'object' && courseParam !== null
      ? courseParam
      : (instituteData.courses || []).find(c =>
          String(c.id) === String(courseParam) ||
          String(c.code) === String(courseParam) ||
          String(c.name) === String(courseParam)
        ) || { id: courseParam };

    const cId = courseObj.id ? String(courseObj.id).trim() : '';
    const cCode = courseObj.code ? String(courseObj.code).trim() : '';
    const cName = (courseObj.name || courseObj.title) ? String(courseObj.name || courseObj.title).trim() : '';

    const identifiersToAdd = [
      cId,
      cCode,
      cName,
      cId.toLowerCase(),
      cCode.toLowerCase(),
      cName.toLowerCase()
    ].filter(Boolean);

    setInstituteData(prev => {
      const currentDeleted = prev.deletedCourseIds || [];
      const newDeleted = Array.from(new Set([...currentDeleted, ...identifiersToAdd]));
      const newDeletedSet = new Set(newDeleted.map(s => String(s).trim().toLowerCase()));

      const updatedCourses = (prev.courses || []).filter(c => {
        const itemCId = String(c.id || '').trim().toLowerCase();
        const itemCCode = String(c.code || '').trim().toLowerCase();
        const itemCName = String(c.name || c.title || '').trim().toLowerCase();
        return (
          (!itemCId || !newDeletedSet.has(itemCId)) &&
          (!itemCCode || !newDeletedSet.has(itemCCode)) &&
          (!itemCName || !newDeletedSet.has(itemCName))
        );
      });

      return {
        ...prev,
        courses: updatedCourses,
        deletedCourseIds: newDeleted,
        stats: {
          ...prev.stats,
          activeCourses: updatedCourses.length
        }
      };
    });

    const paramId = courseObj.id || courseObj.code || courseParam;
    const qName = encodeURIComponent(courseObj.name || courseObj.title || '');
    const qCode = encodeURIComponent(courseObj.code || '');

    apiFetch(`/api/courses/${encodeURIComponent(paramId)}?name=${qName}&code=${qCode}`, {
      method: 'DELETE'
    }).catch(() => null);
  };

  // Handlers for Trainers / Employees
  const handleTrainerCreated = (newTrainer) => {
    setInstituteData(prev => ({
      ...prev,
      trainers: [newTrainer, ...(prev.trainers || [])]
    }));
    apiFetch('/api/trainers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newTrainer)
    })
      .then(() => fetchDashboardData())
      .catch(() => null);
  };

  const handleTrainerUpdated = (updatedTrainer) => {
    setInstituteData(prev => {
      const updatedTrainers = (prev.trainers || []).map(t => {
        const isMatch =
          (t.id != null && updatedTrainer.id != null && String(t.id) === String(updatedTrainer.id)) ||
          (t.employeeId && updatedTrainer.employeeId && t.employeeId === updatedTrainer.employeeId) ||
          (t.name && updatedTrainer.name && t.name.toLowerCase() === updatedTrainer.name.toLowerCase());
        return isMatch ? { ...t, ...updatedTrainer } : t;
      });
      return {
        ...prev,
        trainers: updatedTrainers
      };
    });

    const trainerKey = updatedTrainer.id || updatedTrainer.employeeId;
    apiFetch(`/api/trainers/${trainerKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedTrainer)
    })
      .then(() => fetchDashboardData())
      .catch(err => console.warn('Failed to update trainer on server:', err));
  };

  const handleTrainerDeleted = (trainerId) => {
    setInstituteData(prev => ({
      ...prev,
      trainers: (prev.trainers || []).filter(t => t.id !== trainerId)
    }));
    apiFetch(`/api/trainers/${trainerId}`, {
      method: 'DELETE'
    }).catch(() => null);
  };

  const handleStudentUpdated = async (updatedStudent) => {
    setInstituteData(prev => {
      const updatedStudents = (prev.students || []).map(s => {
        const isMatch =
          (s.id != null && updatedStudent.id != null && String(s.id) === String(updatedStudent.id)) ||
          (s.studentId && updatedStudent.studentId && s.studentId === updatedStudent.studentId) ||
          (s.admissionNo && updatedStudent.admissionNo && s.admissionNo === updatedStudent.admissionNo) ||
          (s.phone && updatedStudent.phone && String(s.phone).replace(/\D/g, '').slice(-10) === String(updatedStudent.phone).replace(/\D/g, '').slice(-10));
        return isMatch ? { ...s, ...updatedStudent } : s;
      });

      const updatedAdmissions = (prev.admissions || []).map(a => {
        const isMatch =
          (updatedStudent.admissionNo && a.admissionNo === updatedStudent.admissionNo) ||
          (updatedStudent.phone && a.phone && String(a.phone).replace(/\D/g, '').slice(-10) === String(updatedStudent.phone).replace(/\D/g, '').slice(-10)) ||
          (a.studentName && updatedStudent.name && a.studentName.toLowerCase() === updatedStudent.name.toLowerCase());
        if (isMatch) {
          return {
            ...a,
            studentName: updatedStudent.name || a.studentName,
            phone: updatedStudent.phone || a.phone,
            email: updatedStudent.email || a.email,
            guardianName: updatedStudent.guardian || a.guardianName,
            guardianPhone: updatedStudent.guardianPhone || a.guardianPhone,
            address: updatedStudent.address || a.address,
            course: updatedStudent.course || a.course,
            batch: updatedStudent.batch || a.batch,
            status: updatedStudent.status || a.status
          };
        }
        return a;
      });

      return {
        ...prev,
        students: updatedStudents,
        admissions: updatedAdmissions
      };
    });

    setStudents(prev =>
      (prev || []).map(s => {
        const isMatch =
          (s.id != null && updatedStudent.id != null && String(s.id) === String(updatedStudent.id)) ||
          (s.studentId && updatedStudent.studentId && s.studentId === updatedStudent.studentId) ||
          (s.admissionNo && updatedStudent.admissionNo && s.admissionNo === updatedStudent.admissionNo);
        return isMatch ? { ...s, ...updatedStudent } : s;
      })
    );

    setSelectedStudentForProfile(prev => ({ ...(prev || {}), ...updatedStudent }));

    try {
      const studentId = updatedStudent.id || updatedStudent.studentId || updatedStudent.admissionNo;
      const res = await apiFetch(`/api/students/${studentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedStudent)
      });

      const contentType = res.headers.get('content-type') || '';
      let result;
      if (contentType.includes('application/json')) {
        result = await res.json();
      } else {
        const text = await res.text();
        throw new Error(
          res.ok
            ? 'Unexpected response from server'
            : (text && text.length < 200 && !text.includes('<!DOCTYPE') && !text.includes('<html')
                ? text
                : 'Server is currently offline or unreachable. Please start the backend server.')
        );
      }

      if (result && result.success && result.student) {
        setInstituteData(prev => {
          const freshStudents = (prev.students || []).map(s => {
            const isMatch =
              (s.id != null && result.student.id != null && String(s.id) === String(result.student.id)) ||
              (s.studentId && result.student.studentId && s.studentId === result.student.studentId) ||
              (s.admissionNo && result.student.admissionNo && s.admissionNo === result.student.admissionNo) ||
              (s.phone && result.student.phone && String(s.phone).replace(/\D/g, '').slice(-10) === String(result.student.phone).replace(/\D/g, '').slice(-10));
            return isMatch ? { ...s, ...result.student } : s;
          });
          return {
            ...prev,
            students: freshStudents
          };
        });
        setStudents(prev =>
          (prev || []).map(s => {
            const isMatch =
              (s.id != null && result.student.id != null && String(s.id) === String(result.student.id)) ||
              (s.studentId && result.student.studentId && s.studentId === result.student.studentId) ||
              (s.admissionNo && result.student.admissionNo && s.admissionNo === result.student.admissionNo) ||
              (s.phone && result.student.phone && String(s.phone).replace(/\D/g, '').slice(-10) === String(result.student.phone).replace(/\D/g, '').slice(-10));
            return isMatch ? { ...s, ...result.student } : s;
          })
        );
        setSelectedStudentForProfile(prev => ({ ...(prev || {}), ...result.student }));
        fetchDashboardData();
      } else if (result && !result.success) {
        throw new Error(result.error || 'Server validation failed');
      }
    } catch (err) {
      console.warn('Backend update error, persisted in local state:', err);
      throw err;
    }
  };

  const handleOpenStudentProfile = (studentOrAdmission) => {
    if (!studentOrAdmission) return;
    const cleanP = (studentOrAdmission.phone || '').replace(/\D/g, '').slice(-10);
    const match = (instituteData.students || []).find(s => {
      const matchId = studentOrAdmission.id != null && s.id != null && String(s.id) === String(studentOrAdmission.id);
      const matchCode = studentOrAdmission.studentId && s.studentId === studentOrAdmission.studentId;
      const matchAdm = studentOrAdmission.admissionNo && (s.admissionNo === studentOrAdmission.admissionNo || s.studentId === studentOrAdmission.admissionNo);
      const matchPhone = cleanP && s.phone && String(s.phone).replace(/\D/g, '').slice(-10) === cleanP;
      const matchName = (studentOrAdmission.studentName || studentOrAdmission.name) && s.name && s.name.toLowerCase() === (studentOrAdmission.studentName || studentOrAdmission.name).toLowerCase();
      return matchId || matchCode || matchAdm || matchPhone || matchName;
    });

    const target = match || {
      id: studentOrAdmission.id,
      studentId: studentOrAdmission.studentId || `STU-${String(studentOrAdmission.admissionNo || '').replace(/\D/g, '') || 'NEW'}`,
      admissionNo: studentOrAdmission.admissionNo,
      name: studentOrAdmission.studentName || studentOrAdmission.name,
      phone: studentOrAdmission.phone,
      email: studentOrAdmission.email,
      guardian: studentOrAdmission.guardianName || studentOrAdmission.guardian,
      guardianPhone: studentOrAdmission.guardianPhone,
      address: studentOrAdmission.address,
      course: studentOrAdmission.course,
      batch: studentOrAdmission.batch,
      feeTotal: studentOrAdmission.totalCourseFee || studentOrAdmission.feeTotal || 0,
      feePaid: studentOrAdmission.admissionFeePaid || studentOrAdmission.feePaid || 0,
      feeDue: studentOrAdmission.feeDue || 0,
      status: studentOrAdmission.status || 'Active'
    };

    setSelectedStudentForProfile(target);
    setActiveTab('students');
  };

  const handleOpenNotificationRecord = (notification) => {
    if (!notification) return;
    const meta = (notification.metadata && typeof notification.metadata === 'object') ? notification.metadata : {};
    const titleStr = String(notification.title || '');
    const nType = String(notification.type || '').toLowerCase();
    const entityType = String(notification.entity_type || '').toLowerCase();
    const isStudentUser = String(authState.user?.role || '').toLowerCase() === 'student';

    if (isStudentUser) {
      if (entityType === 'certificate_request' || nType === 'certificate_status') {
        handleTabChange('student-certifications');
        return;
      }
      if (entityType === 'fee' || ['payment', 'overdue', 'fee_due'].includes(nType)) {
        handleTabChange('student-fees');
        return;
      }
      if (entityType === 'schedule' || nType === 'schedule') {
        handleTabChange('student-timetable');
        return;
      }
      if (entityType === 'student_request' || nType === 'request_status') {
        handleTabChange('student-requests');
        return;
      }
      if (
        entityType === 'batch' ||
        entityType === 'course' ||
        entityType === 'admission' ||
        ['admission', 'course_assigned', 'batch_assigned', 'trainer_assigned'].includes(nType)
      ) {
        handleTabChange('student-courses');
        return;
      }
      if (['attendance', 'attendance_warning', 'announcement'].includes(nType) || entityType === 'attendance' || entityType === 'announcement') {
        handleTabChange('dashboard');
        return;
      }
      handleTabChange('dashboard');
      return;
    }

    const extractNameFromTitle = (t) => {
      if (!t) return '';
      const fromMatch = t.match(/\bfrom\s+(.+)$/i);
      if (fromMatch) return fromMatch[1].trim();
      const forMatch = t.match(/^Payment failed for\s+(.+)$/i);
      if (forMatch) return forMatch[1].trim();
      const colonIdx = t.indexOf(':');
      if (colonIdx !== -1) return t.slice(colonIdx + 1).trim();
      return '';
    };

    const inferredName = (meta.studentName || meta.leadName || extractNameFromTitle(titleStr) || '').trim();
    const cleanPhone = String(meta.phone || '').replace(/\D/g, '').slice(-10);

    if (entityType === 'certificate_request' || nType === 'certificate_request' || nType === 'certificate_status') {
      const isStudentUser = String(authState.user?.role || '').toLowerCase() === 'student';
      handleTabChange(isStudentUser ? 'student-certifications' : 'requests');
      return;
    }

    if (entityType === 'student_request' || nType === 'student_request') {
      handleTabChange('requests');
      return;
    }

    if (entityType === 'course' || nType === 'course_assigned') {
      const isTrainerUser = String(authState.user?.role || '').toLowerCase() === 'trainer';
      handleTabChange(isTrainerUser ? 'batches' : 'courses');
      if (meta.courseName || meta.courseCode) {
        setGlobalSearch(meta.courseName || meta.courseCode);
      }
      return;
    }

    if (entityType === 'batch' || nType === 'batch_assigned' || nType === 'batch_full' || nType === 'batch') {
      handleTabChange('batches');
      if (meta.batchName || meta.batchCode) {
        setGlobalSearch(meta.batchName || meta.batchCode);
      }
      return;
    }

    if (entityType === 'student' || nType === 'student_enrolled' || nType === 'student_dropped') {
      const matchedStu = (instituteData.students || []).find((s) => {
        if (!s) return false;
        if ((meta.studentId || notification.related_id) && String(s.id) === String(meta.studentId || notification.related_id)) return true;
        if (meta.studentIdCode && s.studentId && s.studentId.toLowerCase() === String(meta.studentIdCode).toLowerCase()) return true;
        if (meta.admissionNo && s.admissionNo && s.admissionNo.toLowerCase() === String(meta.admissionNo).toLowerCase()) return true;
        if (inferredName && s.name && s.name.trim().toLowerCase() === inferredName.toLowerCase()) return true;
        return false;
      });
      if (matchedStu) {
        handleOpenStudentProfile(matchedStu);
        handleTabChange('students');
      } else {
        setSelectedStudentForProfile(null);
        handleTabChange('students');
        if (meta.studentName || meta.studentIdCode || inferredName) {
          setGlobalSearch(meta.studentName || meta.studentIdCode || inferredName);
        }
      }
      return;
    }

    if (entityType === 'schedule' || nType === 'schedule' || nType === 'meeting') {
      const isTrainerUser = String(authState.user?.role || '').toLowerCase() === 'trainer';
      handleTabChange(isTrainerUser ? 'schedule' : 'trainers');
      return;
    }

    if (entityType === 'demo' || ['demo', 'class', 'session'].includes(nType)) {
      handleTabChange('demo-classes');
      return;
    }

    if (entityType === 'lead' || nType === 'lead') {
      const matchedLead = (instituteData.recentLeads || []).find((l) => {
        if (!l) return false;
        if ((notification.related_id || meta.leadId) && String(l.id) === String(meta.leadId || notification.related_id)) return true;
        const lp = String(l.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone && lp && cleanPhone === lp) return true;
        if (inferredName && (l.name || '').trim().toLowerCase() === inferredName.toLowerCase()) return true;
        return false;
      });

      if (matchedLead) {
        handleTabChange('leads');
        setFocusedLeadRecord({
          query: matchedLead.name || matchedLead.phone || '',
          lead: matchedLead,
          openNotes: titleStr.toLowerCase().includes('follow-up'),
          ts: Date.now()
        });
        return;
      }

      const convertedAdm = (instituteData.admissions || []).find((a) => {
        const ap = String(a.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone && ap && cleanPhone === ap) return true;
        if (inferredName && (a.studentName || a.student_name || '').trim().toLowerCase() === inferredName.toLowerCase()) return true;
        return false;
      });

      if (convertedAdm) {
        handleTabChange('admissions');
        setFocusedAdmissionRecord({
          query: convertedAdm.admissionNo || convertedAdm.studentName || '',
          ts: Date.now()
        });
        setConfirmedAdmissionLetter(convertedAdm);
        return;
      }

      handleTabChange('leads');
      setFocusedLeadRecord({
        query: inferredName || meta.phone || '',
        lead: null,
        openNotes: false,
        ts: Date.now()
      });
      return;
    }

    if (entityType === 'admission' || nType === 'admission') {
      const matchedAdm = (instituteData.admissions || []).find((a) => {
        if (!a) return false;
        if (meta.admissionNo && (a.admissionNo === meta.admissionNo || a.admission_no === meta.admissionNo)) return true;
        if ((meta.admissionId || notification.related_id) && String(a.id) === String(meta.admissionId || notification.related_id)) return true;
        const ap = String(a.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone && ap && cleanPhone === ap) return true;
        if (inferredName && (a.studentName || a.student_name || '').trim().toLowerCase() === inferredName.toLowerCase()) return true;
        return false;
      });

      if (matchedAdm) {
        handleTabChange('admissions');
        setFocusedAdmissionRecord({
          query: matchedAdm.admissionNo || matchedAdm.studentName || '',
          ts: Date.now()
        });
        setConfirmedAdmissionLetter(matchedAdm);
        return;
      }

      handleTabChange('admissions');
      setFocusedAdmissionRecord({
        query: meta.admissionNo || inferredName || '',
        ts: Date.now()
      });
      return;
    }

    const matchedStudent = (instituteData.students || []).find((s) => {
      if (!s) return false;
      if ((meta.studentId || notification.related_id) && String(s.id) === String(meta.studentId || notification.related_id)) return true;
      if (meta.studentIdCode && s.studentId && s.studentId.toLowerCase() === String(meta.studentIdCode).toLowerCase()) return true;
      if (meta.admissionNo && s.admissionNo && s.admissionNo.toLowerCase() === String(meta.admissionNo).toLowerCase()) return true;
      if (inferredName && s.name && s.name.trim().toLowerCase() === inferredName.toLowerCase()) return true;
      return false;
    });

    handleTabChange('fees');
    setFocusedFeeRecord({
      query: matchedStudent?.studentId || matchedStudent?.name || meta.studentIdCode || inferredName || '',
      ts: Date.now()
    });

    if (matchedStudent) {
      const payments = (instituteData.feeTransactions || []).filter((tx) =>
        (matchedStudent.studentId && tx.studentId && matchedStudent.studentId.toLowerCase() === tx.studentId.toLowerCase()) ||
        (matchedStudent.name && tx.studentName && matchedStudent.name.toLowerCase() === tx.studentName.toLowerCase())
      );
      setSelectedReceipt({ student: matchedStudent, transactions: payments });
    }
  };

  // Render Module Content
  const renderContent = () => {
    if (authState.user?.role === 'student') {
      return (
        <StudentPortalModule
          activeTab={activeTab}
          currentUser={authState.user}
          onNavigate={handleTabChange}
          onLogout={handleLogout}
        />
      );
    }

    if (!hasLoadedOnce && isRefreshing) {
      if (activeTab === 'dashboard') return <DashboardSkeleton />;
      if (['courses', 'batches', 'trainers'].includes(activeTab)) return <ModuleGridSkeleton />;
      return <ModuleTableSkeleton showCards={activeTab === 'leads' || activeTab === 'fees'} />;
    }

    switch (activeTab) {
      case "dashboard":
        return (
          <Dashboard
            data={instituteData}
            userRole={authState.user?.role}
            onOpenNewLead={() => setIsLeadModalOpen(true)}
            onOpenNewAdmission={() => {
              setLeadForConversion(null);
              setIsAdmissionModalOpen(true);
            }}
            onOpenPayment={() => setIsPaymentModalOpen(true)}
            onOpenConfirmationLetter={(adm) => setConfirmedAdmissionLetter(adm)}
            onNavigate={handleTabChange}
            onConvertToAdmission={handleConvertToAdmission}
            onOpenStudentProfile={handleOpenStudentProfile}
          />
        );
      case "leads": {
        if (isLeadsRecycleBin) {
          return (
            <LeadsRecycleBin
              userRole={authState.user?.role}
              onBack={closeLeadsRecycleBin}
              onLeadRestored={handleLeadRestored}
              onLeadPermanentlyDeleted={handleLeadPermanentlyDeleted}
            />
          );
        }

        const targetTimelineId = selectedLeadForTimeline?.id ?? selectedLeadForTimelineId;
        const activeTimelineLead = targetTimelineId
          ? (instituteData.recentLeads || []).find(l => String(l.id) === String(targetTimelineId)) || selectedLeadForTimeline
          : null;

        if (activeTimelineLead) {
          return (
            <LeadTimelinePage
              lead={activeTimelineLead}
              trainers={instituteData.trainers}
              onBack={closeLeadTimeline}
              onConvertToAdmission={handleConvertToAdmission}
              onUpdateLeadStatus={handleUpdateLeadStatus}
              onLeadTimelineSaved={handleLeadTimelineSaved}
            />
          );
        }

        return (
          <LeadsModule
            leads={instituteData.recentLeads}
            admissions={instituteData.admissions}
            courses={instituteData.courses}
            trainers={instituteData.trainers}
            onOpenShareQR={() => setIsShareQROpen(true)}
            onUpdateLeadStatus={handleUpdateLeadStatus}
            onConvertToAdmission={handleConvertToAdmission}
            onLeadCreated={handleLeadCreated}
            onLeadUpdated={handleLeadUpdated}
            onLeadDeleted={handleLeadDeleted}
            onBatchLeadsImported={handleBatchLeadsImported}
            onAssignCounsellor={handleAssignCounsellor}
            onUpdateLeadPriority={handleUpdateLeadPriority}
            onAddLeadNote={handleAddLeadNote}
            onLogLeadCall={handleLogLeadCall}
            onOpenLeadTimeline={openLeadTimeline}
            onOpenRecycleBin={openLeadsRecycleBin}
            focusedRecord={focusedLeadRecord}
          />
        );
      }
      case "admissions":
        return (
          <AdmissionsModule
            admissions={instituteData.admissions}
            courses={instituteData.courses}
            batches={instituteData.batches}
            trainers={instituteData.trainers}
            onOpenNewAdmission={() => { setLeadForConversion(null); setIsAdmissionModalOpen(true); }}
            onOpenConfirmationLetter={(adm) => setConfirmedAdmissionLetter(adm)}
            onUpdateAdmissionStatus={handleUpdateAdmissionStatus}
            onOpenStudentProfile={handleOpenStudentProfile}
            onDeleteAdmission={handleDeleteAdmission}
            onWithdrawalSuccess={fetchDashboardData}
            currentUser={authState.user}
            focusedRecord={focusedAdmissionRecord}
          />
        );
      case "courses":
        return (
          <CoursesModule
            courses={instituteData.courses}
            admissions={instituteData.admissions}
            students={instituteData.students}
            trainers={instituteData.trainers}
            onOpenNewCourse={() => {
              setCourseForEdit(null);
              setIsCourseModalOpen(true);
            }}
            onEditCourse={(course) => {
              setCourseForEdit(course);
              setIsCourseModalOpen(true);
            }}
            onDeleteCourse={handleDeleteCourse}
          />
        );
      case "colleges":
        return (
          <CollegesModule
            courses={instituteData.courses}
            trainers={instituteData.trainers}
          />
        );
      case "email-campaigns":
        return (
          <EmailCampaignsModule
            leads={instituteData.recentLeads}
            students={instituteData.students}
            trainers={instituteData.trainers}
            courses={instituteData.courses}
            userRole={authState.user?.role}
          />
        );
      case "batches":
        return (
          <BatchesModule
            batches={instituteData.batches}
            courses={instituteData.courses}
            admissions={instituteData.admissions}
            students={instituteData.students}
            trainers={instituteData.trainers}
            userRole={authState.user?.role}
            currentUser={authState.user}
            onOpenNewBatch={() => {
              setBatchToEdit(null);
              setIsBatchModalOpen(true);
            }}
            onEditBatch={(batch) => {
              setBatchToEdit(batch);
              setIsBatchModalOpen(true);
            }}
            onDeleteBatch={handleDeleteBatch}
            onViewCalendar={(batch) => {
              setBatchForCalendar(batch);
              setIsCalendarModalOpen(true);
            }}
            onManageStudents={(batch) => {
              setBatchToAssign(batch);
              setIsAssignModalOpen(true);
            }}
          />
        );
      case 'trainers':
        return (
          <TrainersModule
            trainers={instituteData.trainers || []}
            courses={instituteData.courses}
            batches={instituteData.batches}
            onTrainerCreated={handleTrainerCreated}
            onTrainerUpdated={handleTrainerUpdated}
            onTrainerDeleted={handleTrainerDeleted}
          />
        );
      case 'students': {
        const activeStudent = selectedStudentForProfile ? (
          (instituteData.students || []).find(s => {
            const cleanP = (selectedStudentForProfile.phone || '').replace(/\D/g, '').slice(-10);
            return (
              (s.id != null && selectedStudentForProfile.id != null && String(s.id) === String(selectedStudentForProfile.id)) ||
              (s.studentId && selectedStudentForProfile.studentId && s.studentId === selectedStudentForProfile.studentId) ||
              (s.admissionNo && selectedStudentForProfile.admissionNo && s.admissionNo === selectedStudentForProfile.admissionNo) ||
              (cleanP && s.phone && String(s.phone).replace(/\D/g, '').slice(-10) === cleanP)
            );
          }) || selectedStudentForProfile
        ) : null;

        if (activeStudent) {
          return (
            <StudentProfile
              student={activeStudent}
              onBack={() => setSelectedStudentForProfile(null)}
              onOpenPayment={() => setIsPaymentModalOpen(true)}
              onUpdateStudent={handleStudentUpdated}
              onReEnrollStudent={(stu) => {
                setLeadForConversion({
                  name: stu.name,
                  phone: stu.phone,
                  email: stu.email,
                  guardianName: stu.guardian,
                  guardianPhone: stu.guardianPhone,
                  address: stu.address,
                });
                setIsAdmissionModalOpen(true);
              }}
              onWithdrawalSuccess={fetchDashboardData}
              currentUser={authState.user}
              feeTransactions={instituteData.feeTransactions}
              financialAdjustments={instituteData.financialAdjustments || []}
              courses={instituteData.courses}
              batches={instituteData.batches}
            />
          );
        }
        return (
          <StudentsModule
            students={instituteData.students}
            courses={instituteData.courses}
            admissions={instituteData.admissions}
            userRole={authState.user?.role}
            onOpenStudentID={(student) => setSelectedStudentID(student)}
            onOpenPayment={() => setIsPaymentModalOpen(true)}
            onOpenStudentProfile={handleOpenStudentProfile}
            onEditStudent={handleOpenStudentProfile}
            onDeleteStudent={handleDeleteStudent}
            onRefresh={fetchDashboardData}
          />
        );
      }
      case 'fees':
        return (
          <FeesModule
            feeTransactions={instituteData.feeTransactions}
            financialAdjustments={instituteData.financialAdjustments || []}
            stats={instituteData.stats}
            students={instituteData.students}
            currentUser={authState.user}
            onOpenPayment={() => setIsPaymentModalOpen(true)}
            onOpenReceipt={(receipt) => setSelectedReceipt(receipt)}
            focusedRecord={focusedFeeRecord}
          />
        );
      case 'account-settings':
      case 'profile':
        if (authState.user?.role === 'trainer') {
          return (
            <TrainerProfileModule
              currentUser={authState.user}
              onNavigate={handleTabChange}
              onLogout={handleLogout}
              onProfileUpdated={(updated) => {
                setAuthState((prev) => ({
                  ...prev,
                  user: prev.user ? { ...prev.user, ...updated } : prev.user,
                }));
                fetchDashboardData();
              }}
            />
          );
        }
        return (
          <AccountSettingsModule
            currentUser={authState.user}
            onOpenUsersAdmin={() => setIsUsersAdminOpen(true)}
            onLogout={handleLogout}
          />
        );
      case 'schedule':
        return (
          <TrainerScheduleModule
            currentUser={authState.user}
            batches={instituteData.batches}
            onNavigate={handleTabChange}
          />
        );
      case 'demo-classes':
        return (
          <DemoClassesModule
            leads={instituteData.recentLeads}
            courses={instituteData.courses}
            trainers={instituteData.trainers}
            currentUser={authState.user}
            onRefreshNotifications={fetchDashboardData}
          />
        );

      case 'leave-management':
        return <TrainerRequestsModule currentUser={authState.user} />;

      case 'requests':
        return (
          <AdminRequestsModule
            currentUser={authState.user}
            onRefresh={fetchDashboardData}
          />
        );
      
      default:
        return (
          <Dashboard
            data={instituteData}
            userRole={authState.user?.role}
            onOpenNewLead={() => setIsLeadModalOpen(true)}
            onOpenNewAdmission={() => {
              setLeadForConversion(null);
              setIsAdmissionModalOpen(true);
            }}
            onOpenPayment={() => setIsPaymentModalOpen(true)}
            onOpenConfirmationLetter={(adm) => setConfirmedAdmissionLetter(adm)}
            onNavigate={handleTabChange}
            onConvertToAdmission={handleConvertToAdmission}
            onOpenStudentProfile={handleOpenStudentProfile}
          />
        );
    }
  };

  // If browser navigated to or scanned QR code (#inquire), show clean public inquiry form
  if (currentHash === "#inquire") {
    return (
      <PublicInquiryForm
        courses={instituteData.courses}
        onLeadSubmitted={(newLead) => {
          const leadPayload = {
            ...newLead,
            source: newLead?.source || 'QR Code (Campus Reception)'
          };
          apiFetch('/api/leads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(leadPayload)
          }).catch(() => null);

          setInstituteData((prev) => {
            const cleanNewPhone = String(leadPayload?.phone || '').replace(/\D/g, '').slice(-10);
            const filtered = (prev.recentLeads || []).filter(l => {
              if (l.id === leadPayload.id) return false;
              if (cleanNewPhone && String(l.phone || '').replace(/\D/g, '').slice(-10) === cleanNewPhone) return false;
              return true;
            });
            const updatedLeads = [leadPayload, ...filtered];
            return {
              ...prev,
              recentLeads: updatedLeads,
              stats: {
                ...prev.stats,
                newLeadsThisMonth: updatedLeads.length,
              },
            };
          });
        }}
        onBackToCRM={() => {
          window.location.hash = "";
          setCurrentHash("");
        }}
      />
    );
  }

  if (!authState.checked && (typeof window === 'undefined' || (window.location.pathname !== '/login' && window.location.pathname !== '/activate-account' && window.location.pathname !== '/reset-password'))) {
    return null;
  }

  const isPasswordResetRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname.replace(/\/+$/, '') === '/reset-password' ||
      new URLSearchParams(window.location.search).has('token') ||
      new URLSearchParams(window.location.search).has('resetToken'));

  if (!authState.user || isPasswordResetRoute) {
    if (!authState.user && typeof window !== 'undefined' && window.location.pathname === '/activate-account') {
      return (
        <ActivateAccountPage
          onBackToLogin={(activated) => {
            const target = activated ? '/login?activated=1' : '/login';
            window.history.replaceState({}, '', target);
            window.location.reload();
          }}
        />
      );
    }
    return (
      <LoginPage
        onLoginSuccess={(user) => {
          saveCachedSessionUser(user);
          setAuthState({ checked: true, user });
        }}
      />
    );
  }

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    clearCsrfToken();
    saveCachedSessionUser(null);
    setHasLoadedOnce(false);
    setAuthState({ checked: true, user: null });
    if (typeof window !== 'undefined' && window.location.hash !== '#inquire') {
      window.history.replaceState({}, '', '/login');
    }
  };

  const handleTabChange = (tab) => {
    if (!VALID_TABS.includes(tab)) return;
    setIsLeadsRecycleBin(false);
    if (typeof window !== 'undefined' && window.location.hash !== '#inquire') {
      const url = new URL(window.location.href);
      if (authState.user?.role === 'student' && STUDENT_TAB_PATHS[tab]) {
        url.pathname = STUDENT_TAB_PATHS[tab];
        url.searchParams.delete('tab');
      } else if (authState.user?.role === 'trainer' && TRAINER_TAB_PATHS[tab]) {
        url.pathname = TRAINER_TAB_PATHS[tab];
        url.searchParams.delete('tab');
      } else if (PATH_TABS.has(tab)) {
        url.pathname = `/${tab}`;
        url.searchParams.delete('tab');
      } else {
        url.pathname = '/';
        url.searchParams.set('tab', tab);
      }
      url.searchParams.delete('timeline');
      if (tab !== activeTab) {
        window.history.pushState({ tab }, '', url);
      } else {
        window.history.replaceState({ tab }, '', url);
      }
    }
    setSelectedStudentForProfile(null);
    setSelectedLeadForTimeline(null);
    setSelectedLeadForTimelineId(null);
    setActiveTab(tab);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        data={instituteData}
        currentUser={authState.user}
        onLogout={handleLogout}
        onOpenUsersAdmin={() => setIsUsersAdminOpen(true)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Header
          onOpenNewLead={() => setIsLeadModalOpen(true)}
          onOpenNewAdmission={() => {
            setLeadForConversion(null);
            setIsAdmissionModalOpen(true);
          }}
          onOpenPayment={() => setIsPaymentModalOpen(true)}
          onRefresh={fetchDashboardData}
          isRefreshing={isRefreshing}
          dbStatus={dbStatus}
          data={instituteData}
          onNavigate={handleTabChange}
          onOpenNotificationRecord={handleOpenNotificationRecord}
          currentUser={authState.user}
        />

        <BatchAlerts
          batches={instituteData.batches}
          onNavigateToBatches={() => handleTabChange('batches')}
        />

        <main className="flex-1 overflow-y-auto">{renderContent()}</main>
      </div>

      {/* Modals */}
      <NewLeadModal
        isOpen={isLeadModalOpen}
        onClose={() => setIsLeadModalOpen(false)}
        onLeadCreated={handleLeadCreated}
        courses={instituteData.courses}
        trainers={instituteData.trainers}
        existingLeads={instituteData.recentLeads}
      />

      {/* Admissions Conversion & New Admission Modal */}
      <AdmissionModal
        isOpen={isAdmissionModalOpen}
        onClose={() => {
          setIsAdmissionModalOpen(false);
          setLeadForConversion(null);
        }}
        leadToConvert={leadForConversion}
        courses={instituteData.courses}
        batches={instituteData.batches}
        trainers={instituteData.trainers}
        onAdmissionCreated={handleAdmissionCreated}
      />

      {/* Admission Confirmation Slip & Letter Modal */}
      <AdmissionConfirmationModal
        admission={confirmedAdmissionLetter}
        onClose={() => setConfirmedAdmissionLetter(null)}
      />

      <RecordPaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onPaymentRecorded={handlePaymentRecorded}
        students={instituteData.students}
        courses={instituteData.courses}
      />

      <NewBatchModal
        isOpen={isBatchModalOpen}
        onClose={() => {
          setIsBatchModalOpen(false);
          setBatchToEdit(null);
        }}
        onBatchCreated={handleBatchCreated}
        courses={instituteData.courses}
        trainers={instituteData.trainers}
        batchToEdit={batchToEdit}
      />

      <BatchCalendarModal
        isOpen={isCalendarModalOpen}
        onClose={() => {
          setIsCalendarModalOpen(false);
          setBatchForCalendar(null);
        }}
        batch={batchForCalendar}
        onReschedule={handleRescheduleClass}
        readOnly={authState.user?.role === 'trainer'}
      />

      <AssignStudentsModal
        isOpen={isAssignModalOpen}
        onClose={() => {
          setIsAssignModalOpen(false);
          setBatchToAssign(null);
        }}
        batch={batchToAssign}
        allStudents={instituteData.students}
        onAssign={handleAssignStudents}
        onTransfer={handleTransferStudent}
      />

      <NewCourseModal
        isOpen={isCourseModalOpen}
        onClose={() => {
          setIsCourseModalOpen(false);
          setCourseForEdit(null);
        }}
        onCourseCreated={handleCourseCreated}
        courseToEdit={courseForEdit}
        trainers={instituteData.trainers || []}
      />

      <ReceiptModal
        receipt={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
      />

      <StudentIDModal
        student={selectedStudentID}
        onClose={() => setSelectedStudentID(null)}
      />

      {/* Share QR Code & Front-Desk Standee Modal */}
      <ShareQRModal
        isOpen={isShareQROpen}
        onClose={() => setIsShareQROpen(false)}
        courses={instituteData.courses}
      />

      <UsersAdminModal
        isOpen={isUsersAdminOpen}
        onClose={() => setIsUsersAdminOpen(false)}
        currentUser={authState.user}
        trainers={instituteData.trainers}
        onStaffChanged={fetchDashboardData}
      />
    </div>
  );
}