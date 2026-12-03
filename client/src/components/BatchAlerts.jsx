import React, { useState, useEffect } from 'react';
import { Bell, AlertTriangle, Clock, X, ArrowRight } from 'lucide-react';

export default function BatchAlerts({ batches = [], onNavigateToBatches }) {
  const [alerts, setAlerts] = useState([]);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    if (!batches || batches.length === 0) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const newAlerts = [];

    batches.forEach(batch => {
      if (batch.status === 'Completed') return;

      // 1. Check for Upcoming Batches (Starting in next 7 days)
      if (batch.startDate && batch.status === 'Upcoming') {
        const startDate = new Date(batch.startDate);
        const diffTime = startDate - today;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays >= 0 && diffDays <= 7) {
          newAlerts.push({
            id: `start-${batch.id}`,
            type: 'upcoming',
            title: 'Batch Starting Soon!',
            message: `"${batch.name}" (${batch.course}) is starting in ${diffDays === 0 ? 'Today' : diffDays + ' days'}.`,
            date: batch.startDate
          });
        }
      }

      // 2. Check for Almost Full Batches (Capacity >= 90%)
      if (batch.capacity && batch.enrolled !== undefined) {
        const fillRate = (batch.enrolled / batch.capacity) * 100;
        if (fillRate >= 90 && fillRate < 100 && batch.status !== 'Completed') {
          newAlerts.push({
            id: `full-${batch.id}`,
            type: 'capacity',
            title: 'Almost Full!',
            message: `"${batch.name}" is ${Math.round(fillRate)}% full. Only ${batch.capacity - batch.enrolled} seats left.`,
          });
        }
      }
    });

    // Sort alerts so upcoming ones appear first
    newAlerts.sort((a, b) => a.type === 'upcoming' ? -1 : 1);
    setAlerts(newAlerts);
  }, [batches]);

  if (alerts.length === 0 || isDismissed) return null;

  return (
    <div className="bg-indigo-50 border-b border-indigo-100 px-4 py-2 flex items-center justify-between gap-4 animate-in slide-in-from-top-2">
      <div className="flex items-center gap-3 overflow-hidden">
        <div className="w-6 h-6 rounded-full bg-indigo-100 flex items-center justify-center shrink-0">
          <Bell className="w-3.5 h-3.5 text-indigo-600 animate-pulse" />
        </div>
        
        {/* Marquee-style rolling alerts */}
        <div className="flex items-center gap-6 overflow-x-auto no-scrollbar whitespace-nowrap">
          {alerts.map((alert) => (
            <div key={alert.id} className="flex items-center gap-2 text-xs">
              {alert.type === 'upcoming' ? (
                <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              )}
              <span className="font-bold text-slate-800">{alert.title}</span>
              <span className="text-slate-600">{alert.message}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button 
          onClick={onNavigateToBatches}
          className="text-[11px] font-bold text-indigo-700 hover:text-indigo-800 flex items-center gap-1 bg-white px-2.5 py-1 rounded-md border border-indigo-200 shadow-2xs transition-colors"
        >
          View Batches <ArrowRight className="w-3 h-3" />
        </button>
        <button 
          onClick={() => setIsDismissed(true)}
          className="p-1 hover:bg-indigo-100 rounded-md text-slate-400 hover:text-slate-600 transition-colors"
          title="Dismiss Alerts"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}