import React, { useEffect, useRef } from 'react';
import { Check, Trash2, UserPlus, GraduationCap, CreditCard, AlertTriangle, CalendarDays, Presentation, Layers, Users, BookOpen, ArrowRight, Award, Megaphone, ClipboardCheck, UserCheck } from 'lucide-react';

const TYPE_CONFIG = {
  lead: {
    icon: UserPlus,
    color: 'text-blue-600 bg-blue-50',
    chip: 'bg-blue-100 text-blue-700',
    cardBorder: 'border-l-[3px] border-l-blue-500',
    cardUnreadBg: 'bg-blue-50/45 hover:bg-blue-50/75',
    highlightRing: 'ring-2 ring-inset ring-blue-500 bg-blue-50/90',
    dot: 'bg-blue-600',
    label: 'Lead',
  },
  admission: {
    icon: GraduationCap,
    color: 'text-emerald-600 bg-emerald-50',
    chip: 'bg-emerald-100 text-emerald-700',
    cardBorder: 'border-l-[3px] border-l-emerald-500',
    cardUnreadBg: 'bg-emerald-50/45 hover:bg-emerald-50/75',
    highlightRing: 'ring-2 ring-inset ring-emerald-500 bg-emerald-50/90',
    dot: 'bg-emerald-600',
    label: 'Admission',
  },
  payment: {
    icon: CreditCard,
    color: 'text-teal-600 bg-teal-50',
    chip: 'bg-teal-100 text-teal-700',
    cardBorder: 'border-l-[3px] border-l-teal-500',
    cardUnreadBg: 'bg-teal-50/45 hover:bg-teal-50/75',
    highlightRing: 'ring-2 ring-inset ring-teal-500 bg-teal-50/90',
    dot: 'bg-teal-600',
    label: 'Payment',
  },
  overdue: {
    icon: AlertTriangle,
    color: 'text-red-600 bg-red-50',
    chip: 'bg-red-100 text-red-700',
    cardBorder: 'border-l-[3px] border-l-red-500',
    cardUnreadBg: 'bg-red-50/50 hover:bg-red-50/80',
    highlightRing: 'ring-2 ring-inset ring-red-500 bg-red-50/90',
    dot: 'bg-red-600',
    label: 'Overdue',
  },
  demo: {
    icon: Presentation,
    color: 'text-purple-600 bg-purple-50',
    chip: 'bg-purple-100 text-purple-700',
    cardBorder: 'border-l-[3px] border-l-purple-500',
    cardUnreadBg: 'bg-purple-50/45 hover:bg-purple-50/75',
    highlightRing: 'ring-2 ring-inset ring-purple-500 bg-purple-50/90',
    dot: 'bg-purple-600',
    label: 'Demo Class',
  },
  batch: {
    icon: Layers,
    color: 'text-violet-600 bg-violet-50',
    chip: 'bg-violet-100 text-violet-700',
    cardBorder: 'border-l-[3px] border-l-violet-500',
    cardUnreadBg: 'bg-violet-50/45 hover:bg-violet-50/75',
    highlightRing: 'ring-2 ring-inset ring-violet-500 bg-violet-50/90',
    dot: 'bg-violet-600',
    label: 'Batch',
  },
  batch_full: {
    icon: AlertTriangle,
    color: 'text-orange-600 bg-orange-50',
    chip: 'bg-orange-100 text-orange-800',
    cardBorder: 'border-l-[3px] border-l-orange-500',
    cardUnreadBg: 'bg-orange-50/50 hover:bg-orange-50/80',
    highlightRing: 'ring-2 ring-inset ring-orange-500 bg-orange-50/90',
    dot: 'bg-orange-600',
    label: 'Seats Full',
  },
  course_assigned: {
    icon: BookOpen,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    cardBorder: 'border-l-[3px] border-l-indigo-500',
    cardUnreadBg: 'bg-indigo-50/45 hover:bg-indigo-50/75',
    highlightRing: 'ring-2 ring-inset ring-indigo-500 bg-indigo-50/90',
    dot: 'bg-indigo-600',
    label: 'Course',
  },
  student_enrolled: {
    icon: UserPlus,
    color: 'text-green-600 bg-green-50',
    chip: 'bg-green-100 text-green-700',
    cardBorder: 'border-l-[3px] border-l-green-500',
    cardUnreadBg: 'bg-green-50/45 hover:bg-green-50/75',
    highlightRing: 'ring-2 ring-inset ring-green-500 bg-green-50/90',
    dot: 'bg-green-600',
    label: 'Student',
  },
  student_dropped: {
    icon: AlertTriangle,
    color: 'text-rose-600 bg-rose-50',
    chip: 'bg-rose-100 text-rose-700',
    cardBorder: 'border-l-[3px] border-l-rose-500',
    cardUnreadBg: 'bg-rose-50/50 hover:bg-rose-50/80',
    highlightRing: 'ring-2 ring-inset ring-rose-500 bg-rose-50/90',
    dot: 'bg-rose-600',
    label: 'Dropout',
  },
  schedule: {
    icon: CalendarDays,
    color: 'text-amber-600 bg-amber-50',
    chip: 'bg-amber-100 text-amber-800',
    cardBorder: 'border-l-[3px] border-l-amber-500',
    cardUnreadBg: 'bg-amber-50/45 hover:bg-amber-50/75',
    highlightRing: 'ring-2 ring-inset ring-amber-500 bg-amber-50/90',
    dot: 'bg-amber-600',
    label: 'Schedule',
  },
  meeting: {
    icon: Users,
    color: 'text-cyan-600 bg-cyan-50',
    chip: 'bg-cyan-100 text-cyan-700',
    cardBorder: 'border-l-[3px] border-l-cyan-500',
    cardUnreadBg: 'bg-cyan-50/45 hover:bg-cyan-50/75',
    highlightRing: 'ring-2 ring-inset ring-cyan-500 bg-cyan-50/90',
    dot: 'bg-cyan-600',
    label: 'Meeting',
  },
  certificate_request: {
    icon: Award,
    color: 'text-fuchsia-600 bg-fuchsia-50',
    chip: 'bg-fuchsia-100 text-fuchsia-700',
    cardBorder: 'border-l-[3px] border-l-fuchsia-500',
    cardUnreadBg: 'bg-fuchsia-50/45 hover:bg-fuchsia-50/75',
    highlightRing: 'ring-2 ring-inset ring-fuchsia-500 bg-fuchsia-50/90',
    dot: 'bg-fuchsia-600',
    label: 'Certificate',
  },
  certificate_status: {
    icon: Award,
    color: 'text-fuchsia-600 bg-fuchsia-50',
    chip: 'bg-fuchsia-100 text-fuchsia-700',
    cardBorder: 'border-l-[3px] border-l-fuchsia-500',
    cardUnreadBg: 'bg-fuchsia-50/45 hover:bg-fuchsia-50/75',
    highlightRing: 'ring-2 ring-inset ring-fuchsia-500 bg-fuchsia-50/90',
    dot: 'bg-fuchsia-600',
    label: 'Certificate',
  },
  trainer_assigned: {
    icon: UserCheck,
    color: 'text-sky-600 bg-sky-50',
    chip: 'bg-sky-100 text-sky-700',
    cardBorder: 'border-l-[3px] border-l-sky-500',
    cardUnreadBg: 'bg-sky-50/45 hover:bg-sky-50/75',
    highlightRing: 'ring-2 ring-inset ring-sky-500 bg-sky-50/90',
    dot: 'bg-sky-600',
    label: 'Trainer',
  },
  batch_assigned: {
    icon: Layers,
    color: 'text-violet-600 bg-violet-50',
    chip: 'bg-violet-100 text-violet-700',
    cardBorder: 'border-l-[3px] border-l-violet-500',
    cardUnreadBg: 'bg-violet-50/45 hover:bg-violet-50/75',
    highlightRing: 'ring-2 ring-inset ring-violet-500 bg-violet-50/90',
    dot: 'bg-violet-600',
    label: 'Batch',
  },
  attendance: {
    icon: ClipboardCheck,
    color: 'text-lime-700 bg-lime-50',
    chip: 'bg-lime-100 text-lime-800',
    cardBorder: 'border-l-[3px] border-l-lime-500',
    cardUnreadBg: 'bg-lime-50/45 hover:bg-lime-50/75',
    highlightRing: 'ring-2 ring-inset ring-lime-500 bg-lime-50/90',
    dot: 'bg-lime-600',
    label: 'Attendance',
  },
  attendance_warning: {
    icon: AlertTriangle,
    color: 'text-orange-600 bg-orange-50',
    chip: 'bg-orange-100 text-orange-800',
    cardBorder: 'border-l-[3px] border-l-orange-500',
    cardUnreadBg: 'bg-orange-50/50 hover:bg-orange-50/80',
    highlightRing: 'ring-2 ring-inset ring-orange-500 bg-orange-50/90',
    dot: 'bg-orange-600',
    label: 'Attendance Alert',
  },
  fee_due: {
    icon: CreditCard,
    color: 'text-amber-600 bg-amber-50',
    chip: 'bg-amber-100 text-amber-800',
    cardBorder: 'border-l-[3px] border-l-amber-500',
    cardUnreadBg: 'bg-amber-50/45 hover:bg-amber-50/75',
    highlightRing: 'ring-2 ring-inset ring-amber-500 bg-amber-50/90',
    dot: 'bg-amber-600',
    label: 'Fee Due',
  },
  request_status: {
    icon: ClipboardCheck,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    cardBorder: 'border-l-[3px] border-l-indigo-500',
    cardUnreadBg: 'bg-indigo-50/45 hover:bg-indigo-50/75',
    highlightRing: 'ring-2 ring-inset ring-indigo-500 bg-indigo-50/90',
    dot: 'bg-indigo-600',
    label: 'Request',
  },
  student_request: {
    icon: ClipboardCheck,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    cardBorder: 'border-l-[3px] border-l-indigo-500',
    cardUnreadBg: 'bg-indigo-50/45 hover:bg-indigo-50/75',
    highlightRing: 'ring-2 ring-inset ring-indigo-500 bg-indigo-50/90',
    dot: 'bg-indigo-600',
    label: 'Student Request',
  },
  announcement: {
    icon: Megaphone,
    color: 'text-pink-600 bg-pink-50',
    chip: 'bg-pink-100 text-pink-700',
    cardBorder: 'border-l-[3px] border-l-pink-500',
    cardUnreadBg: 'bg-pink-50/45 hover:bg-pink-50/75',
    highlightRing: 'ring-2 ring-inset ring-pink-500 bg-pink-50/90',
    dot: 'bg-pink-600',
    label: 'Announcement',
  },
};

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export default function NotificationItem({
  notification,
  onMarkRead,
  onSelect,
  onDelete,
  showDelete = false,
  isHighlighted = false,
}) {
  const { id, title, description, created_at, type, read_at } = notification;
  const isUnread = !read_at;
  const config = TYPE_CONFIG[type] || TYPE_CONFIG.lead;
  const Icon = config.icon;
  const itemRef = useRef(null);

  useEffect(() => {
    if (isHighlighted && itemRef.current) {
      itemRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isHighlighted]);

  return (
    <div
      ref={itemRef}
      role="button"
      tabIndex={0}
      onClick={() => onSelect && onSelect(notification)}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && onSelect) {
          e.preventDefault();
          onSelect(notification);
        }
      }}
      className={`flex items-start gap-3 px-5 py-3.5 transition-colors cursor-pointer ${
        config.cardBorder || 'border-l-[3px] border-l-slate-300'
      } ${
        isHighlighted
          ? config.highlightRing || 'ring-2 ring-inset ring-indigo-500 bg-indigo-50/90'
          : isUnread
          ? config.cardUnreadBg || 'bg-indigo-50/40 hover:bg-indigo-50/70'
          : 'hover:bg-slate-50'
      }`}
    >
      {/* Type icon */}
      <div className={`mt-0.5 flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${config.color}`}>
        <Icon className="w-4 h-4" />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <h4 className={`text-[13px] leading-tight ${isUnread ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'}`}>
            {title}
          </h4>
          <span className="flex-shrink-0 text-[10px] text-slate-400 mt-0.5">{timeAgo(created_at)}</span>
        </div>
        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{description}</p>
        <div className="flex items-center justify-between gap-2 mt-1.5">
          <div className="flex items-center gap-2">
            <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded ${config.chip}`}>
              {config.label}
            </span>
            {(type === 'batch_assigned' || type === 'batch_full' || type === 'course_assigned' || type === 'student_enrolled' || type === 'student_dropped' || type === 'schedule') && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect && onSelect(notification);
                }}
                className="flex items-center gap-0.5 text-[10px] text-violet-700 hover:text-violet-900 font-semibold transition-colors"
              >
                <span>
                  {type === 'course_assigned'
                    ? 'View Course'
                    : type === 'student_enrolled' || type === 'student_dropped'
                    ? 'View Student'
                    : type === 'schedule'
                    ? 'View Schedule'
                    : 'View Batch'}
                </span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
            {isUnread && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMarkRead && onMarkRead(id);
                }}
                className="flex items-center gap-0.5 text-[10px] text-indigo-600 hover:text-indigo-800 font-medium transition-colors"
              >
                <Check className="w-3 h-3" />
                Mark read
              </button>
            )}
          </div>
          {showDelete && !isUnread && onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(id);
              }}
              className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
              title="Delete notification"
              aria-label="Delete notification"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Unread indicator dot */}
      {isUnread && (
        <div className="flex-shrink-0 mt-2">
          <span className={`block w-2 h-2 rounded-full ${config.dot || 'bg-indigo-600'}`} />
        </div>
      )}
    </div>
  );
}
