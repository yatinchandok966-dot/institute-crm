import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X, UserPlus, GraduationCap, CreditCard, AlertTriangle } from 'lucide-react';
import NotificationSidebar from './NotificationSidebar';
import { apiFetch } from '../utils/api';

const TOAST_ICON_CONFIG = {
  lead: { icon: UserPlus, color: 'text-blue-600 bg-blue-50' },
  admission: { icon: GraduationCap, color: 'text-emerald-600 bg-emerald-50' },
  payment: { icon: CreditCard, color: 'text-indigo-600 bg-indigo-50' },
  overdue: { icon: AlertTriangle, color: 'text-red-600 bg-red-50' },
};

export default function NotificationBell({ onOpenNotificationRecord }) {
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
        setUnreadCount(unreadItems.length);

        if (!initializedRef.current) {
          unreadItems.forEach((n) => seenUnreadIdsRef.current.add(n.id));
          initializedRef.current = true;
        } else {
          const freshItems = unreadItems.filter((n) => !seenUnreadIdsRef.current.has(n.id));
          if (freshItems.length > 0) {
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
          <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none">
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
                  className="pointer-events-auto bg-white border border-slate-200 hover:border-indigo-300 shadow-xl rounded-xl p-3.5 flex items-start gap-3 cursor-pointer transition-all"
                >
                  <div className={`mt-0.5 flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${cfg.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-slate-900 line-clamp-1">{toast.title}</p>
                    {toast.description && (
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{toast.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(toast.id);
                    }}
                    className="flex-shrink-0 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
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
        />
      )}
    </>
  );
}
