import React from 'react';
import {
  LayoutDashboard,
  UserPlus,
  UserCheck,
  BookOpen,
  Layers,
  GraduationCap,
  CreditCard,
  School,
  ShieldCheck,
  Users,
  Building2,
  Mail,
  MessageSquareText,
  CalendarDays,
  Presentation,
  CalendarClock,
  ClipboardList,
  User,
  Award,
  Bell
} from 'lucide-react';

export default function Sidebar({ activeTab, setActiveTab, currentUser, onLogout, onOpenUsersAdmin }) {
  const role = String(currentUser?.role || 'counselor').toLowerCase();
  const isTrainer = role === 'trainer';
  const isStudent = role === 'student';
  const sections = isStudent
    ? [
        {
          title: 'STUDENT PORTAL',
          items: [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'profile', label: 'My Profile', icon: User },
            { id: 'student-courses', label: 'Enrolled Courses / Batches', icon: BookOpen },
            { id: 'student-fees', label: 'Fees & Payments', icon: CreditCard },
            { id: 'student-requests', label: 'Requests & Responses', icon: ClipboardList },
            { id: 'student-timetable', label: 'My Timetable', icon: CalendarDays },
            { id: 'student-certifications', label: 'Certifications', icon: Award },
            { id: 'student-notifications', label: 'Notifications', icon: Bell },
          ],
        },
      ]
    : isTrainer
    ? [
        {
          title: 'TRAINER PANEL',
          items: [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'batches', label: 'My Batches', icon: Layers },
            { id: 'students', label: 'My Students', icon: GraduationCap },
            { id: 'schedule', label: 'My Schedule', icon: CalendarDays },
            { id: 'demo-classes', label: 'Demo Classes', icon: Presentation },
            { id: 'leave-management', label: 'Leave & Requests', icon: CalendarClock },
          ],
        },
      ]
    : [
        {
          title: 'RECRUITMENT & ADMISSIONS',
          items: [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['director', 'superadmin', 'counselor', 'trainer'] },
            { id: 'leads', label: 'Leads & Inquiries', icon: UserPlus, roles: ['director', 'superadmin', 'counselor'] },
            { id: 'demo-classes', label: 'Demo Classes', icon: Presentation, roles: ['director', 'superadmin', 'counselor'] },
            { id: 'admissions', label: 'Admissions Pipeline', icon: UserCheck, roles: ['director', 'superadmin', 'counselor'] },
            { id: 'email-campaigns', label: 'Email Campaigns', icon: Mail, roles: ['director', 'superadmin', 'counselor'] }
          ]
        },
        {
          title: 'EDUCATION & ADMISSIONS MANAGEMENT',
          items: [
            { id: 'courses', label: 'Courses', icon: BookOpen, roles: ['director', 'superadmin', 'counselor'] },
            { id: 'colleges', label: 'Colleges & Visits', icon: Building2, roles: ['director', 'superadmin', 'counselor'] }
          ]
        },
        {
          title: 'ACADEMIC OPERATIONS',
          items: [
            { id: 'batches', label: 'Batches & Cohorts', icon: Layers, roles: ['director', 'superadmin', 'counselor', 'trainer'] },
            { id: 'trainers', label: 'Trainers / Faculty', icon: Users, roles: ['director', 'superadmin', 'counselor'] },
            { id: 'students', label: 'Students Directory', icon: GraduationCap, roles: ['director', 'superadmin', 'counselor', 'trainer'] },
            { id: 'requests', label: 'Requests & Approvals', icon: ClipboardList, roles: ['director', 'superadmin', 'admin', 'counselor'] }
          ]
        },
        {
          title: 'FINANCE & BILLING',
          items: [
            { id: 'fees', label: 'Fees & Invoicing', icon: CreditCard, roles: ['director', 'superadmin', 'counselor'] }
          ]
        },
        {
          title: 'COMMUNICATION & WORKFLOWS',
          items: [
            { id: 'whatsapp', label: 'Automation', icon: MessageSquareText, roles: ['director', 'superadmin', 'counselor'] }
          ]
        }
      ];

  const initials = (currentUser?.name || 'Staff')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('') || 'ST';
  const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);

  return (
    <aside className="w-64 bg-white text-slate-700 flex flex-col h-screen border-r border-slate-200 sticky top-0 select-none z-20 shrink-0">
      {/* Brand Header */}
      <div className="h-16 px-5 border-b border-slate-200 flex items-center bg-white">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-sm shadow-indigo-200">
            <School className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-bold text-slate-900 text-base tracking-tight leading-none">EduPulse CRM</h1>
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-[11px] text-slate-400 font-medium mt-0.5">Institute Management</p>
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {sections
          .map((section) => ({
            ...section,
            items: section.items.filter((item) => !item.roles || item.roles.includes(role)),
          }))
          .filter((section) => section.items.length > 0)
          .map((section, idx) => (
          <div key={idx}>
            <div className="px-3 mb-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              {section.title}
            </div>
            <nav className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center px-3 py-2.5 rounded-lg text-xs font-semibold transition-all ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/80 shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${isActive ? 'text-indigo-600' : 'text-slate-400'}`} />
                      <span>{item.label}</span>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>
        ))}
      </div>

      {/* Profile Footer */}
      <div className="p-3 border-t border-slate-200 bg-slate-50/60">
        <button
          type="button"
          onClick={() => setActiveTab((isTrainer || isStudent) ? 'profile' : 'account-settings')}
          title={(isTrainer || isStudent) ? 'Open My Profile' : 'Open Account Settings'}
          className={`w-full text-left flex items-center justify-between p-2.5 rounded-xl bg-white border shadow-2xs transition-all cursor-pointer ${
            activeTab === 'account-settings' || ((isTrainer || isStudent) && activeTab === 'profile')
              ? 'border-indigo-300 ring-2 ring-indigo-500/15'
              : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50/60'
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-xs text-white shadow-xs shrink-0">
              {initials}
            </div>
            <div className="overflow-hidden">
              <p className="text-xs font-bold text-slate-900 truncate">{currentUser?.name || 'Staff User'}</p>
              <p className="text-[10px] text-slate-400 truncate">{currentUser?.email || ''}</p>
            </div>
          </div>
          <span className="text-[9px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 font-bold shrink-0">
            {roleLabel}
          </span>
        </button>
      </div>
    </aside>
  );
}