import React, { useState, useEffect } from 'react';
import { X, CalendarDays, CheckCircle2, User, Clock, BookOpen } from 'lucide-react';

// 24h (14:30) to 12h (02:30 PM) format
const formatTo12Hour = (time24) => {
  if (!time24) return '';
  const [hourStr, min] = time24.split(':');
  let hour = parseInt(hourStr, 10);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  hour = hour ? hour : 12;
  return `${hour.toString().padStart(2, '0')}:${min} ${ampm}`;
};

// 12h (10:00 AM) to 24h (10:00) format (Input lyi)
const parseTo24Hour = (time12) => {
  if (!time12) return '';
  const match = time12.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return '';
  let hour = parseInt(match[1], 10);
  const min = match[2];
  const ampm = match[3] ? match[3].toUpperCase() : 'AM';
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  return `${hour.toString().padStart(2, '0')}:${min}`;
};

export default function NewBatchModal({ isOpen, onClose, onBatchCreated, courses, trainers = [], batchToEdit }) {
  const [formData, setFormData] = useState({
    name: '',
    batchCode: '',
    course: '',
    trainerId: '',
    instructor: '',
    timing: 'Mon-Fri 10:00 AM - 12:30 PM',
    startDate: '',
    endDate: '',
    workingDays: 'Mon-Fri',
    capacity: 25,
    mode: 'Hybrid',
    room: '',
    status: 'Upcoming'
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('12:30');

  // Edit mode lyi data load karo
  useEffect(() => {
    if (batchToEdit && isOpen) {
      setFormData({
        name: batchToEdit.name || '',
        batchCode: batchToEdit.batchCode || '',
        course: batchToEdit.course || courses?.[0]?.name || '',
        trainerId: batchToEdit.trainerId || '',
        instructor: batchToEdit.instructor || '',
        timing: batchToEdit.timing || 'Mon-Fri 10:00 AM - 12:30 PM',
        startDate: batchToEdit.startDate ? batchToEdit.startDate.split('T')[0] : '',
        endDate: batchToEdit.endDate ? batchToEdit.endDate.split('T')[0] : '',
        workingDays: batchToEdit.workingDays || 'Mon-Fri',
        capacity: batchToEdit.capacity || 25,
        mode: batchToEdit.mode || 'Hybrid',
        room: batchToEdit.room || 'Lab 1',
        status: batchToEdit.status || 'Upcoming'
      });
      const timeParts = (batchToEdit.timing || '10:00 AM - 12:30 PM').split('-');
      if (timeParts.length === 2) {
        setStartTime(parseTo24Hour(timeParts[0].trim()));
        setEndTime(parseTo24Hour(timeParts[1].trim()));
      }
    } else if (isOpen && !batchToEdit) {
      // Reset form for new batch
      setFormData({
        name: '',
        batchCode: '',
        course: '',
        trainerId: '',
        instructor: '',
        timing: 'Mon-Fri 10:00 AM - 12:30 PM',
        startDate: '',
        endDate: '',
        workingDays: 'Mon-Fri',
        capacity: 25,
        mode: 'Hybrid',
        room: 'Lab 1',
        status: 'Upcoming'
      });
      setStartTime('10:00');
      setEndTime('12:30');
    }
  }, [batchToEdit, isOpen, courses]);

    // Auto-Select Status based on Dates
  useEffect(() => {
    if (!formData.startDate) return; 

    const today = new Date();
    today.setHours(0, 0, 0, 0); 

    const start = new Date(formData.startDate);
    start.setHours(0, 0, 0, 0);

    const end = formData.endDate ? new Date(formData.endDate) : null;
    if (end) end.setHours(0, 0, 0, 0);

    let autoStatus = 'Upcoming';

    if (start > today) {
      autoStatus = 'Upcoming'; // Future date
    } else if (end && end < today) {
      autoStatus = 'Completed'; // Past date
    } else if (start <= today && (!end || today <= end)) {
      autoStatus = 'Ongoing'; 
    }

    setFormData(prev => {
      if (prev.status !== autoStatus) {
        return { ...prev, status: autoStatus };
      }
      return prev;
    });

  }, [formData.startDate, formData.endDate]);

  if (!isOpen) return null;

    // Fuzzy matching helper (same as CoursesModule)
  const isMatchCourseName = (trainerCourse, selectedCourseName) => {
    if (!trainerCourse || !selectedCourseName) return false;
    const target = String(trainerCourse).trim().toLowerCase();
    const cName = String(selectedCourseName).trim().toLowerCase();
    if (target === cName) return true;

    // e.g. "Full Stack Web Development (FSWD)" vs "FSWD"
    const parenMatch = cName.match(/\(([^)]+)\)/);
    if (parenMatch && parenMatch[1].trim().toLowerCase() === target) return true;

    if (target.length >= 3 && (cName.includes(target) || target.includes(cName))) return true;

    const targetTokens = target.split(/[\s,()/-]+/).filter(t => t.length >= 3);
    const nameTokens = cName.split(/[\s,()/-]+/).filter(t => t.length >= 3);
    if (targetTokens.some(t => nameTokens.includes(t))) return true;

    return false;
  };

  const availableTrainers = trainers.filter(t => {
    if (!formData.course) return false;
    const assigned = Array.isArray(t.assignedCourses) ? t.assignedCourses : [];
    return assigned.some(c => isMatchCourseName(c, formData.course));
  });

  const otherTrainers = formData.course
    ? trainers.filter(t => !availableTrainers.some(at => String(at.id) === String(t.id)))
    : [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    
    // Trainer da naam drop-down toh find karo
    const selectedTrainer = trainers.find(t => String(t.id) === String(formData.trainerId));
    const instructorName = selectedTrainer ? selectedTrainer.name : formData.instructor;

    const batchData = {
      ...(batchToEdit ? { id: batchToEdit.id } : { id: Date.now() }),
      ...formData,
      instructor: instructorName,
      enrolled: batchToEdit ? batchToEdit.enrolled : 0,
    };


    
    onBatchCreated(batchData, Boolean(batchToEdit));
    setIsSubmitting(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto">
      <div className="bg-white rounded-xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col my-auto max-h-[95vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-indigo-400" />
            <div>
              <h3 className="font-bold text-sm text-white">
                {batchToEdit ? 'Edit Batch Details' : 'Create New Batch Cohort'}
              </h3>
              <p className="text-[11px] text-slate-300">
                {batchToEdit ? 'Update cohort schedule and trainer assignment' : 'Schedule upcoming batch timing and define seat capacity'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs overflow-y-auto">
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Batch / Cohort Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. FSWD Spring Batch (M27)"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              />
            </div>

                        <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Room / Lab *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Lab 1, Classroom 2, Online"
                value={formData.room}
                onChange={(e) => setFormData({ ...formData, room: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Course Program *
              </label>
              <select
                required 
                value={formData.course}
                onChange={(e) => setFormData({ ...formData, course: e.target.value, trainerId: '' })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              >
                <option value="">-- Select Course --</option>
                {courses && courses.length > 0 ? (
                  courses.map(c => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))
                ) : (
                  <option value="">No courses yet (Add a Course first)</option>
                )}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-indigo-600" />
                Assign Trainer 
              </label>
              <select
                value={formData.trainerId}
                onChange={(e) => setFormData({ ...formData, trainerId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
              >
                <option value="">-- Select Trainer --</option>
                {formData.course && availableTrainers.length > 0 ? (
                  <>
                    <optgroup label={`Assigned to ${formData.course}`}>
                      {availableTrainers.map(t => (
                        <option key={t.id} value={t.id}>{t.name} ({t.role})</option>
                      ))}
                    </optgroup>
                    {otherTrainers.length > 0 && (
                      <optgroup label="All Other Trainers">
                        {otherTrainers.map(t => (
                          <option key={t.id} value={t.id}>{t.name} ({t.role})</option>
                        ))}
                      </optgroup>
                    )}
                  </>
                ) : (
                  trainers.map(t => (
                    <option key={t.id} value={t.id}>{t.name} ({t.role})</option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={formData.startDate}
                onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">End Date (Expected)</label>
              <input
                type="date"
                min={formData.startDate}
                value={formData.endDate}
                onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-indigo-600" />
                Class Timings *
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    // FormData update karo
                    setFormData(prev => ({ 
                      ...prev, 
                      timing: `${formatTo12Hour(e.target.value)} - ${formatTo12Hour(endTime)}` 
                    }));
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-slate-400 font-bold text-xs">TO</span>
                <input
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    // FormData update karo
                    setFormData(prev => ({ 
                      ...prev, 
                      timing: `${formatTo12Hour(startTime)} - ${formatTo12Hour(e.target.value)}` 
                    }));
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Working Days *</label>
              <input
                type="text"
                required
                value={formData.workingDays}
                onChange={(e) => setFormData({ ...formData, workingDays: e.target.value })}
                placeholder="e.g. Mon-Fri or Mon, Wed, Fri"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Maximum Seats</label>
              <input
                type="number"
                min="1"
                max="200"
                value={formData.capacity}
                onChange={(e) => setFormData({ ...formData, capacity: Number(e.target.value) })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Delivery Mode</label>
              <select
                value={formData.mode}
                onChange={(e) => setFormData({ ...formData, mode: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Hybrid">Hybrid</option>
                <option value="Online">Online</option>
                <option value="Classroom">Classroom</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Batch Status</label>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-bold text-indigo-700"
              >
                <option value="Upcoming">Upcoming</option>
                <option value="Ongoing">Ongoing</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3 mt-4">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-1.5 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-sm transition-all"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'Saving...' : (batchToEdit ? 'Save Changes' : 'Create Batch')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}