import React, { useEffect, useState, useCallback } from 'react';
import { X, Bell, BellOff, CheckCheck, Users, CreditCard, Trash2, BookOpen, Layers } from 'lucide-react';
import NotificationItem from './NotificationItem';
import { apiFetch } from '../utils/api';

const ADMIN_FILTERS = [
  { key: 'unread', label: 'Unread', icon: Bell },
  { key: 'read', label: 'Read', icon: CheckCheck },
  { key: 'leads_admissions', label: 'Leads & Admissions', icon: Users },
  { key: 'fees_payment', label: 'Fees & Payment', icon: CreditCard },
];

const TRAINER_FILTERS = [
  { key: 'unread', label: 'Unread', icon: Bell },
  { key: 'read', label: 'Read', icon: CheckCheck },
  { key: 'classes', label: 'Classes/Students', icon: BookOpen },
  { key: 'batches', label: 'Batches/Courses', icon: Layers },
];

const STUDENT_FILTERS = [
  { key: 'unread', label: 'Unread', icon: Bell },
  { key: 'read', label: 'Read', icon: CheckCheck },
  { key: 'academics', label: 'Academics', icon: BookOpen },
  { key: 'fees', label: 'Fees & Certs', icon: CreditCard },
];

export default function NotificationSidebar({
  onClose,
  refreshUnread,
  onUnreadCountChange,
  onOpenNotificationRecord,
  highlightedId = null,
  onClearHighlight,
  currentUser,
}) {
  const roleLower = String(currentUser?.role || '').toLowerCase();
  const isTrainer = roleLower === 'trainer';
  const isStudent = roleLower === 'student';
  const FILTERS = isTrainer ? TRAINER_FILTERS : isStudent ? STUDENT_FILTERS : ADMIN_FILTERS;
  const [notifications, setNotifications] = useState([]);
  const [filter, setFilter] = useState('unread');
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true);
        const res = await apiFetch('/api/notifications');
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          setNotifications(data.data);
          if (onUnreadCountChange) {
            onUnreadCountChange(data.data.filter((n) => !n.read_at).length);
          }
        }
      } catch (e) {
        console.error('Failed to load notifications', e);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onUnreadCountChange]
  );

  useEffect(() => {
    fetchNotifications(false);
    const handleLiveUpdate = () => fetchNotifications(true);
    window.addEventListener('crm:notifications-refresh', handleLiveUpdate);
    window.addEventListener('crm:notifications-updated', handleLiveUpdate);
    return () => {
      window.removeEventListener('crm:notifications-refresh', handleLiveUpdate);
      window.removeEventListener('crm:notifications-updated', handleLiveUpdate);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!highlightedId) return;
    const target = notifications.find((n) => n.id === highlightedId);
    setFilter(target?.read_at ? 'read' : 'unread');
    const timer = setTimeout(() => {
      if (onClearHighlight) onClearHighlight();
    }, 3500);
    return () => clearTimeout(timer);
  }, [highlightedId, notifications, onClearHighlight]);

  const handleMarkRead = async (id) => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: nowIso } : n));
      if (onUnreadCountChange) {
        onUnreadCountChange(next.filter((n) => !n.read_at).length);
      }
      return next;
    });

    try {
      const res = await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      if (!res.ok) {
        await fetchNotifications(true);
      }
      if (refreshUnread) refreshUnread();
    } catch (e) {
      console.error('Mark read error', e);
      await fetchNotifications(true);
    }
  };

  const handleSelectNotification = (notification) => {
    if (!notification) return;
    if (onClose) onClose();
    if (onOpenNotificationRecord) onOpenNotificationRecord(notification);
  };

  const handleMarkAllRead = async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso })));
    if (onUnreadCountChange) onUnreadCountChange(0);

    try {
      const res = await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
      if (!res.ok) {
        await fetchNotifications(true);
      }
      if (refreshUnread) refreshUnread();
    } catch (e) {
      console.error('Mark all read error', e);
      await fetchNotifications(true);
    }
  };

  const handleDeleteNotification = async (id) => {
    setNotifications((prev) => {
      const next = prev.filter((n) => n.id !== id);
      if (onUnreadCountChange) {
        onUnreadCountChange(next.filter((n) => !n.read_at).length);
      }
      return next;
    });

    try {
      const res = await apiFetch(`/api/notifications/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        await fetchNotifications(true);
      }
      if (refreshUnread) refreshUnread();
    } catch (e) {
      console.error('Delete notification error', e);
      await fetchNotifications(true);
    }
  };

  const handleClearAllRead = async () => {
    const confirmed = window.confirm('Are you sure you want to delete all read notifications?');
    if (!confirmed) return;

    setNotifications((prev) => prev.filter((n) => !n.read_at));

    try {
      const res = await apiFetch('/api/notifications/read', { method: 'DELETE' });
      if (!res.ok) {
        await fetchNotifications(true);
      }
      if (refreshUnread) refreshUnread();
    } catch (e) {
      console.error('Clear all read error', e);
      await fetchNotifications(true);
    }
  };

  const filtered = notifications.filter((n) => {
    if (filter === 'unread') return !n.read_at;
    if (filter === 'read') return Boolean(n.read_at);
    if (filter === 'leads_admissions') return !n.read_at && ['lead', 'admission'].includes(n.type);
    if (filter === 'fees_payment') return !n.read_at && ['payment', 'overdue'].includes(n.type);
    if (filter === 'academics') {
      const t = String(n.type || '').toLowerCase();
      const e = String(n.entity_type || '').toLowerCase();
      const c = String(n.category || '').toLowerCase();
      const titleLower = String(n.title || '').toLowerCase();
      return (
        !n.read_at &&
        ([
          'admission',
          'course',
          'course_assigned',
          'batch',
          'batch_assigned',
          'batch_transfer_status',
          'trainer_assigned',
          'schedule',
          'attendance',
          'attendance_warning',
          'announcement',
          'request_status',
          'student_request',
          'certificate_status',
        ].includes(t) ||
          t.startsWith('batch') ||
          t.startsWith('course') ||
          e === 'batch' ||
          e === 'course' ||
          e === 'student_request' ||
          e === 'certificate_request' ||
          ['academics', 'batches', 'courses', 'requests', 'certificate'].includes(c) ||
          titleLower.includes('batch') ||
          titleLower.includes('course') ||
          titleLower.includes('request'))
      );
    }
    if (filter === 'fees') {
      const t = String(n.type || '').toLowerCase();
      return !n.read_at && ['payment', 'overdue', 'fee_due', 'certificate_status', 'request_status'].includes(t);
    }
    if (filter === 'classes') {
      const t = String(n.type || '').toLowerCase();
      const c = String(n.category || '').toLowerCase();
      const e = String(n.entity_type || '').toLowerCase();
      return (
        !n.read_at &&
        (['demo', 'class', 'session', 'schedule', 'student_enrolled', 'student_dropped', 'student'].includes(t) ||
          e === 'student' ||
          c === 'classes' ||
          c === 'classes/students')
      );
    }
    if (filter === 'batches') {
      const t = String(n.type || '').toLowerCase();
      const e = String(n.entity_type || '').toLowerCase();
      const c = String(n.category || '').toLowerCase();
      const titleLower = String(n.title || '').toLowerCase();
      return (
        !n.read_at &&
        (t === 'batch' ||
          t === 'course' ||
          t.startsWith('batch') ||
          t.startsWith('course') ||
          e === 'batch' ||
          e === 'course' ||
          c === 'batches' ||
          c === 'courses' ||
          titleLower.includes('batch') ||
          titleLower.includes('course'))
      );
    }
    return true;
  });

  const unreadCount = notifications.filter((n) => !n.read_at).length;
  const readCount = notifications.filter((n) => Boolean(n.read_at)).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop overlay */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      {/* Slide-out panel */}
      <aside className="relative w-[440px] sm:w-[460px] max-w-full bg-white shadow-2xl flex flex-col animate-slide-in-right">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-indigo-600 to-indigo-700">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-white" />
            <h2 className="text-base font-semibold text-white">Notifications</h2>
            {unreadCount > 0 && (
              <span className="ml-1 px-2 py-0.5 text-[10px] font-bold bg-red-500 text-white rounded-full">
                {unreadCount} new
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                onClick={handleMarkAllRead}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-100 hover:text-white hover:bg-indigo-500/40 rounded transition-colors"
                title="Mark all as read"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark All Read
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 text-indigo-200 hover:text-white hover:bg-indigo-500/40 rounded transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex border-b border-slate-200 bg-slate-50">
          {FILTERS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-2.5 text-[11px] font-semibold transition-colors border-b-2 whitespace-nowrap ${
                filter === key
                  ? 'text-indigo-700 border-indigo-600 bg-white'
                  : 'text-slate-500 border-transparent hover:text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Read Tab Action Bar */}
        {filter === 'read' && readCount > 0 && (
          <div className="flex items-center justify-between px-5 py-2 bg-slate-50 border-b border-slate-200">
            <span className="text-[11px] font-medium text-slate-500">
              {readCount} read {readCount === 1 ? 'notification' : 'notifications'}
            </span>
            <button
              type="button"
              onClick={handleClearAllRead}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All Read
            </button>
          </div>
        )}

        {/* Notification List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-full py-16">
              <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
              <p className="mt-3 text-xs text-slate-400">Loading notifications...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full py-16 px-6">
              <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center mb-4">
                <BellOff className="w-7 h-7 text-slate-300" />
              </div>
              <p className="text-sm font-medium text-slate-500">
                {filter === 'unread'
                  ? 'No unread notifications'
                  : filter === 'read'
                  ? 'No read notifications'
                  : 'No notifications yet'}
              </p>
              <p className="text-xs text-slate-400 mt-1 text-center">
                {filter === 'unread'
                  ? 'You\'re all caught up! New leads, admissions, and payment alerts will appear here.'
                  : filter === 'read'
                  ? 'Notifications you mark as read will appear here.'
                  : filter === 'leads_admissions'
                  ? 'No lead or admission notifications to show right now.'
                  : filter === 'classes'
                  ? 'No class or student notifications to show right now.'
                  : filter === 'batches'
                  ? 'No batch or course notifications to show right now.'
                  : 'No fee or payment notifications to show right now.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((n) => (
                <NotificationItem
                  key={n.id}
                  notification={n}
                  onMarkRead={handleMarkRead}
                  onSelect={handleSelectNotification}
                  onDelete={handleDeleteNotification}
                  showDelete={filter === 'read'}
                  isHighlighted={highlightedId === n.id}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 text-center">
          <span className="text-[11px] text-slate-400">
            {notifications.length} total · {unreadCount} unread · {readCount} read
          </span>
        </div>
      </aside>
    </div>
  );
}
