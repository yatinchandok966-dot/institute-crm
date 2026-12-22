import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X, UserPlus, GraduationCap, CreditCard, AlertTriangle, Layers, BookOpen, Calendar, Award, Megaphone, ClipboardCheck, UserCheck } from 'lucide-react';
import NotificationSidebar from './NotificationSidebar';
import { apiFetch } from '../utils/api';

const TOAST_ICON_CONFIG = {
  lead: { icon: UserPlus, color: 'text-blue-600 bg-blue-50', border: 'border-l-blue-500 ring-blue-500/20', dot: 'bg-blue-600' },
  admission: { icon: GraduationCap, color: 'text-emerald-600 bg-emerald-50', border: 'border-l-emerald-500 ring-emerald-500/20', dot: 'bg-emerald-600' },
  payment: { icon: CreditCard, color: 'text-teal-600 bg-teal-50', border: 'border-l-teal-500 ring-teal-500/20', dot: 'bg-teal-600' },
  overdue: { icon: AlertTriangle, color: 'text-red-600 bg-red-50', border: 'border-l-red-500 ring-red-500/20', dot: 'bg-red-600' },
  batch_assigned: { icon: Layers, color: 'text-violet-600 bg-violet-50', border: 'border-l-violet-500 ring-violet-500/20', dot: 'bg-violet-600' },
  batch_full: { icon: AlertTriangle, color: 'text-orange-600 bg-orange-50', border: 'border-l-orange-500 ring-orange-500/20', dot: 'bg-orange-600' },
  course_assigned: { icon: BookOpen, color: 'text-indigo-600 bg-indigo-50', border: 'border-l-indigo-500 ring-indigo-500/20', dot: 'bg-indigo-600' },
  student_enrolled: { icon: UserPlus, color: 'text-green-600 bg-green-50', border: 'border-l-green-500 ring-green-500/20', dot: 'bg-green-600' },
  student_dropped: { icon: AlertTriangle, color: 'text-rose-600 bg-rose-50', border: 'border-l-rose-500 ring-rose-500/20', dot: 'bg-rose-600' },
  schedule: { icon: Calendar, color: 'text-amber-600 bg-amber-50', border: 'border-l-amber-500 ring-amber-500/20', dot: 'bg-amber-600' },
  certificate_request: { icon: Award, color: 'text-fuchsia-600 bg-fuchsia-50', border: 'border-l-fuchsia-500 ring-fuchsia-500/20', dot: 'bg-fuchsia-600' },
  certificate_status: { icon: Award, color: 'text-fuchsia-600 bg-fuchsia-50', border: 'border-l-fuchsia-500 ring-fuchsia-500/20', dot: 'bg-fuchsia-600' },
  trainer_assigned: { icon: UserCheck, color: 'text-sky-600 bg-sky-50', border: 'border-l-sky-500 ring-sky-500/20', dot: 'bg-sky-600' },
  attendance: { icon: ClipboardCheck, color: 'text-lime-700 bg-lime-50', border: 'border-l-lime-500 ring-lime-500/20', dot: 'bg-lime-600' },
  attendance_warning: { icon: AlertTriangle, color: 'text-orange-600 bg-orange-50', border: 'border-l-orange-500 ring-orange-500/20', dot: 'bg-orange-600' },
  fee_due: { icon: CreditCard, color: 'text-amber-600 bg-amber-50', border: 'border-l-amber-500 ring-amber-500/20', dot: 'bg-amber-600' },
  request_status: { icon: ClipboardCheck, color: 'text-indigo-600 bg-indigo-50', border: 'border-l-indigo-500 ring-indigo-500/20', dot: 'bg-indigo-600' },
  student_request: { icon: ClipboardCheck, color: 'text-indigo-600 bg-indigo-50', border: 'border-l-indigo-500 ring-indigo-500/20', dot: 'bg-indigo-600' },
  announcement: { icon: Megaphone, color: 'text-pink-600 bg-pink-50', border: 'border-l-pink-500 ring-pink-500/20', dot: 'bg-pink-600' },
};

function playNotificationSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [880, 1174.66]; // A5 -> D6 soft chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.3);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore autoplay or AudioContext restrictions
  }
}

export default function NotificationBell({ onOpenNotificationRecord, currentUser }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [highlightedId, setHighlightedId] = useState(null);

  const initializedRef = useRef(false);
  const seenUnreadIdsRef = useRef(new Set());
  const toastTimersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const enqueueToast = useCallback(
    (notification) => {
      setToasts((prev) => {
        if (prev.some((t) => t.id === notification.id)) return prev;
        return [...prev.slice(-2), notification];
      });
      const timer = setTimeout(() => {
        dismissToast(notification.id);
      }, 6000);
      toastTimersRef.current.set(notification.id, timer);
    },
    [dismissToast]
  );

  const fetchUnread = useCallback(async () => {
    try {
      const res = await apiFetch('/api/notifications?unread=true');
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        const unreadItems = data.data;
        setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : unreadItems.length);

        if (!initializedRef.current) {
          unreadItems.forEach((n) => seenUnreadIdsRef.current.add(n.id));
          initializedRef.current = true;
        } else {
          const freshItems = unreadItems.filter((n) => !seenUnreadIdsRef.current.has(n.id));
          if (freshItems.length > 0) {
            playNotificationSound();
            freshItems
              .slice()
              .reverse()
              .forEach((n) => {
                seenUnreadIdsRef.current.add(n.id);
                enqueueToast(n);
              });
            window.dispatchEvent(new CustomEvent('crm:notifications-updated'));
          }
        }
      }
    } catch (e) {
      console.warn('Notifications fetch skipped', e);
    }
  }, [enqueueToast]);

  useEffect(() => {
    fetchUnread();
    const interval = setInterval(fetchUnread, 15000);
    const handleRefreshEvent = () => fetchUnread();
    window.addEventListener('crm:notifications-refresh', handleRefreshEvent);
    return () => {
      clearInterval(interval);
      window.removeEventListener('crm:notifications-refresh', handleRefreshEvent);
      toastTimersRef.current.forEach((timer) => clearTimeout(timer));
      toastTimersRef.current.clear();
    };
  }, [fetchUnread]);

  const handleToastClick = (toast) => {
    dismissToast(toast.id);
    setHighlightedId(toast.id);
    setOpen(true);
  };

  const toastPortal =
    toasts.length > 0 && typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed bottom-6 right-6 z-[60] flex flex-col gap-3 w-[410px] max-w-[calc(100vw-2rem)] pointer-events-none">
            {toasts.map((toast) => {
              const cfg = TOAST_ICON_CONFIG[toast.type] || TOAST_ICON_CONFIG.lead;
              const Icon = cfg.icon;
              return (
                <div
                  key={toast.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleToastClick(toast)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToastClick(toast);
                    }
                  }}
                  className={`pointer-events-auto bg-white border border-slate-200 border-l-4 ${
                    cfg.border || 'border-l-indigo-600 ring-indigo-500/20'
                  } shadow-2xl ring-1 rounded-xl p-4 flex items-start gap-3.5 cursor-pointer transition-all`}
                >
                  <div className={`mt-0.5 flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${cfg.color}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-0.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot || 'bg-indigo-600'} animate-pulse`} />
                      New Notification
                    </span>
                    <p className="text-sm font-bold text-slate-900 leading-snug line-clamp-1">{toast.title}</p>
                    {toast.description && (
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed line-clamp-2">{toast.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(toast.id);
                    }}
                    className="flex-shrink-0 p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {/* Bell button — always visible */}
      <button
        type="button"
        onClick={() => {
          setHighlightedId(null);
          setOpen(true);
        }}
        className="relative flex items-center p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors border border-slate-200"
        title="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold leading-none text-white bg-red-600 rounded-full">
            {unreadCount}
          </span>
        )}
      </button>

      {toastPortal}

      {/* Sidebar drawer */}
      {open && (
        <NotificationSidebar
          onClose={() => {
            setOpen(false);
            setHighlightedId(null);
          }}
          refreshUnread={fetchUnread}
          onUnreadCountChange={setUnreadCount}
          onOpenNotificationRecord={onOpenNotificationRecord}
          highlightedId={highlightedId}
          onClearHighlight={() => setHighlightedId(null)}
          currentUser={currentUser}
        />
      )}
    </>
  );
}
