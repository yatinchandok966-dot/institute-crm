import React, { useState, useEffect } from 'react';
import { X, Calendar as CalendarIcon, Clock, MapPin, RefreshCw, XCircle, CheckCircle2 } from 'lucide-react';

// Helper to check if a day is in the working days string (e.g. "Mon-Fri" or "Mon, Wed")
const isWorkingDay = (dateObj, workingDaysStr) => {
  if (!workingDaysStr) return true;
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const currentDay = dayNames[dateObj.getDay()];
  
  const str = workingDaysStr.toLowerCase();
  if (str.includes('mon-fri') || str.includes('mon - fri')) return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(currentDay);
  if (str.includes('mon-sat') || str.includes('mon - sat')) return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].includes(currentDay);
  
  return str.includes(currentDay.toLowerCase());
};

export default function BatchCalendarModal({ isOpen, onClose, batch, onReschedule, readOnly = false }) {
  const [selectedSession, setSelectedSession] = useState(null);
  const [newTime, setNewTime] = useState('');
  const [newRoom, setNewRoom] = useState('');
  const [isCancelled, setIsCancelled] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setSelectedSession(null);
    }
  }, [isOpen]);

  if (!isOpen || !batch) return null;

  // Generate next 21 days of classes based on working days
  const upcomingSessions = [];
  if (batch.startDate) {
    let currentDate = new Date(batch.startDate);
    const endDate = batch.endDate ? new Date(batch.endDate) : new Date(new Date().setMonth(new Date().getMonth() + 1));
    const today = new Date();
    today.setHours(0,0,0,0);

    // Loop through dates from start to end (max 21 days shown)
    let iterations = 0;
    while (currentDate <= endDate && iterations < 60) {
      if (currentDate >= today && isWorkingDay(currentDate, batch.workingDays)) {
        const dateStr = currentDate.toISOString().split('T')[0];
        
        // Check if rescheduled
        const safeSessions = Array.isArray(batch.rescheduledSessions) ? batch.rescheduledSessions : [];
        const rescheduleData = safeSessions.find(s => s.originalDate === dateStr);

        upcomingSessions.push({
          date: dateStr,
          displayDate: currentDate.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
          time: rescheduleData?.newTime || batch.timing || '10:00 AM - 12:00 PM',
          room: rescheduleData?.newRoom || batch.room || 'Lab 1',
          isRescheduled: Boolean(rescheduleData),
          isCancelled: rescheduleData?.isCancelled || false
        });
      }
      currentDate.setDate(currentDate.getDate() + 1);
      iterations++;
      if (upcomingSessions.length >= 14) break; // Show max 14 upcoming classes
    }
  }

  const handleRescheduleClick = (session) => {
    setSelectedSession(session);
    setNewTime(session.time);
    setNewRoom(session.room);
    setIsCancelled(session.isCancelled);
  };

  const handleSaveReschedule = () => {
    if (!selectedSession) return;
    onReschedule(batch.id, selectedSession.date, newTime, newRoom, isCancelled);
    setSelectedSession(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center">
              <CalendarIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">{batch.name} - Timetable</h3>
              <p className="text-[11px] text-slate-300">
                {batch.workingDays || 'Mon-Fri'} • {batch.timing} • Starts: {batch.startDate}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50 flex gap-6">
          
          {/* Calendar List */}
          <div className="flex-1 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Upcoming Classes (Next 14 Days)</h4>
            {upcomingSessions.length === 0 ? (
              <p className="text-sm text-slate-400 italic">No upcoming classes found. Check start date and working days.</p>
            ) : (
              upcomingSessions.map((session, idx) => (
                <div key={idx} className={`p-3 rounded-xl border flex items-center justify-between ${session.isCancelled ? 'bg-rose-50 border-rose-200' : session.isRescheduled ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200'}`}>
                  <div className="flex items-center gap-4">
                    <div className="w-16 text-center">
                      <span className="block text-[10px] font-bold text-slate-400 uppercase">{session.displayDate.split(' ')[0]}</span>
                      <span className="block text-lg font-black text-slate-800 leading-none">{session.displayDate.split(' ')[1]}</span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                        <Clock className="w-3.5 h-3.5 text-indigo-500" />
                        <span className={session.isCancelled ? 'line-through text-slate-400' : ''}>{session.time}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{session.room}</span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    {session.isCancelled && <span className="text-[10px] font-bold text-rose-600 bg-rose-100 px-2 py-1 rounded">Cancelled</span>}
                    {session.isRescheduled && !session.isCancelled && <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded">Rescheduled</span>}
                    {!readOnly && (
                      <button
                        onClick={() => handleRescheduleClick(session)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors border border-transparent hover:border-indigo-200"
                        title="Reschedule / Cancel Class"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Reschedule Panel (Shows when clicked, hidden in read-only mode) */}
          {!readOnly && selectedSession && (
            <div className="w-72 bg-white rounded-xl border border-slate-200 shadow-sm p-4 h-fit sticky top-0 animate-in slide-in-from-right-4 duration-200">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-xs font-bold text-slate-800">Manage Class</h4>
                <button onClick={() => setSelectedSession(null)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4"/></button>
              </div>
              
              <div className="p-2 bg-slate-50 rounded-lg text-xs font-semibold text-indigo-700 mb-4 border border-slate-100">
                Date: {selectedSession.displayDate}
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">New Time</label>
                  <input 
                    type="text" 
                    value={newTime} 
                    onChange={e => setNewTime(e.target.value)}
                    disabled={isCancelled}
                    className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100"
                    placeholder="e.g. 02:00 PM - 04:00 PM"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">New Room</label>
                  <input 
                    type="text" 
                    value={newRoom} 
                    onChange={e => setNewRoom(e.target.value)}
                    disabled={isCancelled}
                    className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md focus:ring-1 focus:ring-indigo-500 disabled:bg-slate-100"
                    placeholder="e.g. Lab 2"
                  />
                </div>
                
                <label className="flex items-center gap-2 p-2 bg-rose-50 border border-rose-100 rounded-lg cursor-pointer mt-2">
                  <input 
                    type="checkbox" 
                    checked={isCancelled} 
                    onChange={e => setIsCancelled(e.target.checked)}
                    className="w-3.5 h-3.5 text-rose-600 rounded focus:ring-rose-500"
                  />
                  <span className="text-xs font-semibold text-rose-700">Cancel this class</span>
                </label>

                <button 
                  onClick={handleSaveReschedule}
                  className="w-full mt-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" /> Save Changes
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}