import React, { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import NotificationSidebar from './NotificationSidebar';
import { apiFetch } from '../utils/api';

export default function NotificationBell({ onOpenNotificationRecord }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);

  const fetchUnread = async () => {
    try {
      const res = await apiFetch('/api/notifications?unread=true');
      const data = await res.json();
      if (data.success) setUnreadCount(data.data.length);
    } catch (e) {
      // API may not be ready yet — bell stays visible with 0 count
      console.warn('Notifications fetch skipped', e);
    }
  };

  useEffect(() => {
    fetchUnread();
    const interval = setInterval(fetchUnread, 30000);
    const handleRefreshEvent = () => fetchUnread();
    window.addEventListener('crm:notifications-refresh', handleRefreshEvent);
    return () => {
      clearInterval(interval);
      window.removeEventListener('crm:notifications-refresh', handleRefreshEvent);
    };
  }, []);

  return (
    <>
      {/* Bell button — always visible */}
      <button
        type="button"
        onClick={() => setOpen(true)}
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

      {/* Sidebar drawer */}
      {open && (
        <NotificationSidebar
          onClose={() => setOpen(false)}
          refreshUnread={fetchUnread}
          onOpenNotificationRecord={onOpenNotificationRecord}
        />
      )}
    </>
  );
}
