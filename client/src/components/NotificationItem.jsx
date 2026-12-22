import React, { useEffect, useRef } from 'react';
import { Check, Trash2, UserPlus, GraduationCap, CreditCard, AlertTriangle, CalendarDays, Presentation, Layers, Users, BookOpen, ArrowRight, Award, Megaphone, ClipboardCheck, UserCheck } from 'lucide-react';

const TYPE_CONFIG = {
  lead: {
    icon: UserPlus,
    color: 'text-blue-600 bg-blue-50',
    chip: 'bg-blue-100 text-blue-700',
    label: 'Lead',
  },
  admission: {
    icon: GraduationCap,
    color: 'text-emerald-600 bg-emerald-50',
    chip: 'bg-emerald-100 text-emerald-700',
    label: 'Admission',
  },
  payment: {
    icon: CreditCard,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Payment',
  },
  overdue: {
    icon: AlertTriangle,
    color: 'text-red-600 bg-red-50',
    chip: 'bg-red-100 text-red-700',
    label: 'Overdue',
  },
  demo: {
    icon: Presentation,
    color: 'text-purple-600 bg-purple-50',
    chip: 'bg-purple-100 text-purple-700',
    label: 'Demo Class',
  },
  batch: {
    icon: Layers,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Batch',
  },
  batch_full: {
    icon: AlertTriangle,
    color: 'text-amber-600 bg-amber-50',
    chip: 'bg-amber-100 text-amber-800',
    label: 'Seats Full',
  },
  course_assigned: {
    icon: BookOpen,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Course',
  },
  student_enrolled: {
    icon: UserPlus,
    color: 'text-emerald-600 bg-emerald-50',
    chip: 'bg-emerald-100 text-emerald-700',
    label: 'Student',
  },
  student_dropped: {
    icon: AlertTriangle,
    color: 'text-red-600 bg-red-50',
    chip: 'bg-red-100 text-red-700',
    label: 'Dropout',
  },
  schedule: {
    icon: CalendarDays,
    color: 'text-amber-600 bg-amber-50',
    chip: 'bg-amber-100 text-amber-700',
    label: 'Schedule',
  },
  meeting: {
    icon: Users,
    color: 'text-teal-600 bg-teal-50',
    chip: 'bg-teal-100 text-teal-700',
    label: 'Meeting',
  },
  certificate_request: {
    icon: Award,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Certificate',
  },
  certificate_status: {
    icon: Award,
    color: 'text-emerald-600 bg-emerald-50',
    chip: 'bg-emerald-100 text-emerald-700',
    label: 'Certificate',
  },
  trainer_assigned: {
    icon: UserCheck,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Trainer',
  },
  batch_assigned: {
    icon: Layers,
    color: 'text-violet-600 bg-violet-50',
    chip: 'bg-violet-100 text-violet-700',
    label: 'Batch',
  },
  attendance: {
    icon: ClipboardCheck,
    color: 'text-emerald-600 bg-emerald-50',
    chip: 'bg-emerald-100 text-emerald-700',
    label: 'Attendance',
  },
  attendance_warning: {
    icon: AlertTriangle,
    color: 'text-amber-600 bg-amber-50',
    chip: 'bg-amber-100 text-amber-800',
    label: 'Attendance Alert',
  },
  fee_due: {
    icon: CreditCard,
    color: 'text-amber-600 bg-amber-50',
    chip: 'bg-amber-100 text-amber-800',
    label: 'Fee Due',
  },
  request_status: {
    icon: ClipboardCheck,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Request',
  },
  student_request: {
    icon: ClipboardCheck,
    color: 'text-indigo-600 bg-indigo-50',
    chip: 'bg-indigo-100 text-indigo-700',
    label: 'Student Request',
  },
  announcement: {
    icon: Megaphone,
    color: 'text-violet-600 bg-violet-50',
    chip: 'bg-violet-100 text-violet-700',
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
        isHighlighted
          ? 'ring-2 ring-inset ring-indigo-500 bg-indigo-50/90'
          : isUnread
          ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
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
          <span className="block w-2 h-2 rounded-full bg-indigo-600" />
        </div>
      )}
    </div>
  );
}
