import React, { useState } from 'react';
import StudentProfileModule from './StudentProfileModule';
import StudentCoursesModule from './StudentCoursesModule';
import StudentFeesModule from './StudentFeesModule';
import StudentTimetableModule from './StudentTimetableModule';
import StudentCertificationsModule from './StudentCertificationsModule';
import StudentRequestsModule from './StudentRequestsModule';
import StudentDashboardModule from './StudentDashboardModule';
import {
  LayoutDashboard,
  User,
  BookOpen,
  CreditCard,
  MessageSquareText,
  CalendarDays,
  Award,
  Bell,
  Clock,
  CheckCircle2,
  ArrowRight,
  GraduationCap,
  Layers,
  LogOut,
} from 'lucide-react';

const BLANK_MODULES = {
  profile: {
    title: 'My Profile',
    subtitle: 'View and manage your student profile, contact details, and account settings.',
    icon: User,
    badge: 'Student Profile',
  },
  'student-courses': {
    title: 'Enrolled Courses / Batches',
    subtitle: 'Explore your active courses, allotted batches, trainers, and syllabus progress.',
    icon: BookOpen,
    badge: 'Academics',
  },
  'student-fees': {
    title: 'Fees & Payments',
    subtitle: 'Review your tuition fee breakdown, payment history, pending dues, and receipts.',
    icon: CreditCard,
    badge: 'Finance',
  },
  'student-requests': {
    title: 'Requests & Responses',
    subtitle: 'Submit academic, batch transfer, or support requests and track responses.',
    icon: MessageSquareText,
    badge: 'Support',
  },
  'student-timetable': {
    title: 'My Timetable',
    subtitle: 'Check your weekly class schedule, session timings, and classroom / meeting links.',
    icon: CalendarDays,
    badge: 'Schedule',
  },
  'student-certifications': {
    title: 'Certifications',
    subtitle: 'Access earned course completion certificates and verification credentials.',
    icon: Award,
    badge: 'Credentials',
  },
  'student-notifications': {
    title: 'Notifications',
    subtitle: 'Stay updated with class alerts, fee reminders, and institute announcements.',
    icon: Bell,
    badge: 'Alerts',
  },
};

const PLACEHOLDER_STATS = [
  {
    label: 'Enrolled Courses',
    value: '2',
    meta: 'Active Programs',
    icon: BookOpen,
    iconBg: 'bg-indigo-50 text-indigo-600 border-indigo-100',
    targetTab: 'student-courses',
  },
  {
    label: 'Weekly Classes',
    value: '5',
    meta: 'Scheduled Sessions',
    icon: CalendarDays,
    iconBg: 'bg-blue-50 text-blue-600 border-blue-100',
    targetTab: 'student-timetable',
  },
  {
    label: 'Fee Status',
    value: 'Active',
    meta: 'Account Standing',
    icon: CreditCard,
    iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    targetTab: 'student-fees',
  },
  {
    label: 'Certifications',
    value: '0',
    meta: 'In Progress',
    icon: Award,
    iconBg: 'bg-violet-50 text-violet-600 border-violet-100',
    targetTab: 'student-certifications',
  },
];

const PLACEHOLDER_UPCOMING_CLASSES = [
  {
    id: 'cls-1',
    course: 'Full Stack Web Development (MERN)',
    batch: 'FSWD Morning Batch (M26)',
    day: 'Monday',
    time: '10:00 AM - 12:30 PM',
    mode: 'Classroom • Lab 1',
  },
  {
    id: 'cls-2',
    course: 'Cyber Security & Ethical Hacking',
    batch: 'Security Cohort 2027',
    day: 'Wednesday',
    time: '02:00 PM - 04:30 PM',
    mode: 'Hybrid • Lab 2',
  },
];

const PLACEHOLDER_NOTIFICATIONS = [
  {
    id: 'notif-1',
    title: 'Welcome to EduPulse Student Portal',
    description: 'Your student account is active. Explore your courses, timetable, and fee summary.',
    time: 'Today',
  },
  {
    id: 'notif-2',
    title: 'Weekly Timetable Available',
    description: 'View your upcoming batch sessions under My Timetable.',
    time: 'Recent',
  },
];

export default function StudentPortalModule({
  activeTab = 'dashboard',
  currentUser,
  onNavigate,
  onLogout,
}) {
  const [pendingRequestDraft, setPendingRequestDraft] = useState(null);

  const handleRequestChange = (requestType, courseItem) => {
    setPendingRequestDraft({
      requestType,
      courseName: courseItem?.course?.name || '',
      batchName: courseItem?.batch?.name || '',
    });
    if (onNavigate) onNavigate('student-requests');
  };

  if (activeTab === 'profile') {
    return <StudentProfileModule currentUser={currentUser} onLogout={onLogout} />;
  }

  if (activeTab === 'student-courses') {
    return <StudentCoursesModule onRequestChange={handleRequestChange} />;
  }

  if (activeTab === 'student-fees') {
    return <StudentFeesModule />;
  }

  if (activeTab === 'student-timetable') {
    return <StudentTimetableModule />;
  }

  if (activeTab === 'student-certifications') {
    return <StudentCertificationsModule />;
  }

  if (activeTab === 'student-requests') {
    return (
      <StudentRequestsModule
        initialDraft={pendingRequestDraft}
        onClearDraft={() => setPendingRequestDraft(null)}
      />
    );
  }

  if (activeTab !== 'dashboard') {
    const meta = BLANK_MODULES[activeTab] || BLANK_MODULES.profile;
    const Icon = meta.icon;

    return (
      <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto bg-slate-50/50 min-h-screen">
        {/* Module Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{meta.title}</h1>
                <span className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {meta.badge}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate && onNavigate('dashboard')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold rounded-lg shadow-2xs transition-colors self-start sm:self-auto"
          >
            <LayoutDashboard className="w-3.5 h-3.5 text-slate-500" />
            <span>Back to Dashboard</span>
          </button>
        </div>

        {/* Blank Module Placeholder */}
        <div className="bg-white rounded-2xl border border-slate-200 p-12 shadow-2xs flex flex-col items-center justify-center text-center min-h-[380px]">
          <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mb-4">
            <Icon className="w-7 h-7" />
          </div>
          <h2 className="text-base font-bold text-slate-800">{meta.title}</h2>
          <p className="text-xs text-slate-500 mt-1.5 max-w-md">
            This module is ready for upcoming student portal features and live data integration.
          </p>
        </div>
      </div>
    );
  }

  return (
    <StudentDashboardModule
      currentUser={currentUser}
      onNavigate={onNavigate}
      onLogout={onLogout}
    />
  );
}
