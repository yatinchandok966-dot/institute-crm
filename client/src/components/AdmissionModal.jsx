import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, UserCheck, Calculator, ShieldCheck, Clock, Calendar, Check, ChevronDown } from 'lucide-react';
import { OFFICIAL_TRAINERS } from '../data/constants';
import { COUNTRY_CODES, splitPhoneAndCountryCode, formatPhoneWithCountryCode } from '../utils/phone';
import { apiFetch } from '../utils/api';

export default function AdmissionModal({
  isOpen,
  onClose,
  leadToConvert,
  courses = [],
  batches = [],
  trainers = [],
  onAdmissionCreated
}) {
  // Always ensure trainers list contains registered faculty (with fallback so it never empties)
  const effectiveTrainers = useMemo(() => {
    const list = (Array.isArray(trainers) && trainers.length > 0) ? trainers : OFFICIAL_TRAINERS;
    return list.map(t => {
      if (t && (t.name === 'Deepika' || t.employeeId === 'EMP-2026-001')) {
        return {
          ...t,
          role: 'Technical Trainer',
          department: 'Academic Faculty',
          assignedCourses: ['Full Stack Web Development (MERN)'],
          assignedBatches: ['FSWD Morning Batch (M26)', 'FSWD Evening Batch (E12)'],
          schedule: [
            { id: 1, day: 'Mon-Fri', time: '09:00 AM - 11:30 AM', batch: 'FSWD Morning Batch (M26)', course: 'Full Stack Web Development (MERN)', room: 'Lab 1', mode: 'Classroom' },
            { id: 2, day: 'Mon-Fri', time: '06:00 PM - 08:30 PM', batch: 'FSWD Evening Batch (E12)', course: 'Full Stack Web Development (MERN)', room: 'Lab 2', mode: 'Hybrid' }
          ]
        };
      }
      return t;
    });
  }, [trainers]);

  const [formData, setFormData] = useState({
    studentName: '',
    countryCode: '+91',
    phone: '',
    email: '',
    guardianName: '',
    guardianCountryCode: '+91',
    guardianPhone: '',
    address: '',
    course: '',
    batch: '',
    trainer: '',
    duration: '16 Weeks',
    admissionDate: new Date().toISOString().split('T')[0],
    totalCourseFee: 45000,
    discount: '', // Scholarship/discount: blank by default or when erased (no sticky zero!)
    discountReason: '',
    admissionFeePaid: 13500,
    paymentPlan: '2 Installments (50% now, 50% in 30 days)',
    status: 'Admission Confirmed',
    counselor: 'Admissions Desk',
    notes: ''
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [discountMode, setDiscountMode] = useState('percent');
  const [discountPercent, setDiscountPercent] = useState('');
  const [selectedSlotKey, setSelectedSlotKey] = useState(null);
  const [selectedSlotInfo, setSelectedSlotInfo] = useState(null);
  const [isTrainerDropdownOpen, setIsTrainerDropdownOpen] = useState(false);
  const [isBatchDropdownOpen, setIsBatchDropdownOpen] = useState(false);
  const trainerDropdownRef = useRef(null);
  const batchDropdownRef = useRef(null);

  useEffect(() => {
    if (!isTrainerDropdownOpen && !isBatchDropdownOpen) return;
    const handleClickOutside = (e) => {
      if (trainerDropdownRef.current && !trainerDropdownRef.current.contains(e.target)) {
        setIsTrainerDropdownOpen(false);
      }
      if (batchDropdownRef.current && !batchDropdownRef.current.contains(e.target)) {
        setIsBatchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isTrainerDropdownOpen, isBatchDropdownOpen]);

  useEffect(() => {
    if (!isOpen) {
      setIsTrainerDropdownOpen(false);
      setIsBatchDropdownOpen(false);
      setSelectedSlotKey(null);
      setSelectedSlotInfo(null);
    }
  }, [isOpen]);

  // When modal opens or lead is passed for conversion, pre-fill all student details
  useEffect(() => {
    if (!isOpen) return;

    setSelectedSlotKey(null);
    setSelectedSlotInfo(null);

    try {
      const safeCourses = Array.isArray(courses) ? courses : [];
      const safeBatches = Array.isArray(batches) ? batches : [];
      const safeTrainers = effectiveTrainers;

      if (leadToConvert) {
        const leadCourseStr = typeof leadToConvert.course === 'string'
          ? leadToConvert.course
          : (leadToConvert.course?.name || '');

        const matchedCourse = safeCourses.find(c => {
          if (!c) return false;
          const cName = typeof c === 'string' ? c : (c.name || '');
          if (!cName) return false;
          return (
            cName.toLowerCase() === leadCourseStr.toLowerCase() ||
            cName.toLowerCase().includes(leadCourseStr.toLowerCase()) ||
            (leadCourseStr && leadCourseStr.toLowerCase().includes(cName.toLowerCase())) ||
            (leadCourseStr && cName.toLowerCase().startsWith(leadCourseStr.slice(0, 4).toLowerCase()))
          );
        }) || safeCourses[0];

        const courseName = typeof matchedCourse === 'string'
          ? matchedCourse
          : (matchedCourse?.name || leadCourseStr || '');

        // 1. Pick trainer first: find trainer assigned to this course or first available trainer
        const matchedTrainerObj = safeTrainers.find(t => {
          if (!t) return false;
          const assigned = Array.isArray(t.assignedCourses) ? t.assignedCourses : [];
          return assigned.includes(courseName);
        }) || safeTrainers[0];

        const trainerName = typeof matchedTrainerObj === 'string'
          ? matchedTrainerObj
          : (matchedTrainerObj?.name || '');

        // 2. Pick batch availability of that trainer for this course
        let matchedBatchObj = null;
        if (matchedTrainerObj) {
          const assignedBatches = Array.isArray(matchedTrainerObj.assignedBatches) ? matchedTrainerObj.assignedBatches : [];
          if (assignedBatches.length > 0) {
            matchedBatchObj = safeBatches.find(b => assignedBatches.includes(b.name)) || null;
          }
          if (!matchedBatchObj && Array.isArray(matchedTrainerObj.schedule) && matchedTrainerObj.schedule.length > 0) {
            const schedBatch = matchedTrainerObj.schedule.find(s => s && s.batch)?.batch;
            if (schedBatch) {
              matchedBatchObj = safeBatches.find(b => b.name === schedBatch) || null;
            }
          }
        }
        if (!matchedBatchObj) {
          const matchedBatches = safeBatches.filter(b => b && b.course === courseName);
          matchedBatchObj = matchedBatches[0] || safeBatches[0];
        }

        const batchName = typeof matchedBatchObj === 'string'
          ? matchedBatchObj
          : (matchedBatchObj?.name || '');

        const fee = (matchedCourse && typeof matchedCourse === 'object' && matchedCourse.fee)
          ? matchedCourse.fee
          : 45000;

        const durationWeeks = (matchedCourse && typeof matchedCourse === 'object' && matchedCourse.durationWeeks)
          ? `${matchedCourse.durationWeeks} Weeks`
          : '16 Weeks';

        const parsedPhone = splitPhoneAndCountryCode(leadToConvert.phone || '');

        setFormData(prev => ({
          ...prev,
          leadId: leadToConvert.id,
          studentName: leadToConvert.name || '',
          countryCode: parsedPhone.countryCode,
          phone: parsedPhone.localNumber,
          email: leadToConvert.email || '',
          trainer: trainerName,
          batch: batchName,
          course: courseName,
          duration: durationWeeks,
          totalCourseFee: fee,
          discount: '',
          admissionFeePaid: Math.round(fee * 0.3),
          counselor: leadToConvert.counselor || 'Admissions Desk',
          notes: `Converted from prospective lead. ${leadToConvert.notes || ''}`
        }));
      } else if (safeCourses.length > 0 || safeTrainers.length > 0) {
        // Pick first trainer if available
        const defaultTrainer = safeTrainers[0];
        const trainerName = typeof defaultTrainer === 'string' ? defaultTrainer : (defaultTrainer?.name || '');

        let courseName = '';
        if (defaultTrainer && Array.isArray(defaultTrainer.assignedCourses) && defaultTrainer.assignedCourses.length > 0) {
          courseName = defaultTrainer.assignedCourses[0];
        } else {
          const defaultCourse = safeCourses[0];
          courseName = typeof defaultCourse === 'string' ? defaultCourse : (defaultCourse?.name || '');
        }

        if (!courseName && safeCourses.length > 0) {
          const firstC = safeCourses[0];
          courseName = typeof firstC === 'string' ? firstC : (firstC?.name || '');
        }
        if (!courseName) {
          courseName = 'Full Stack Web Development (MERN)';
        }

        let batchName = '';
        if (defaultTrainer && Array.isArray(defaultTrainer.assignedBatches) && defaultTrainer.assignedBatches.length > 0) {
          batchName = defaultTrainer.assignedBatches[0];
        } else {
          const matchedBatches = safeBatches.filter(b => b && b.course === courseName);
          const defaultBatch = matchedBatches[0] || safeBatches[0];
          batchName = typeof defaultBatch === 'string' ? defaultBatch : (defaultBatch?.name || '');
        }

        const courseObj = safeCourses.find(c => (typeof c === 'string' ? c : c?.name) === courseName);
        const fee = (courseObj && typeof courseObj === 'object' && courseObj.fee) ? courseObj.fee : 45000;
        const durationWeeks = (courseObj && typeof courseObj === 'object' && courseObj.durationWeeks) ? `${courseObj.durationWeeks} Weeks` : '16 Weeks';

        setFormData(prev => ({
          ...prev,
          leadId: null,
          studentName: '',
          countryCode: '+91',
          phone: '',
          email: '',
          guardianName: '',
          guardianCountryCode: '+91',
          guardianPhone: '',
          address: '',
          notes: '',
          trainer: trainerName || 'Deepika',
          batch: batchName || 'FSWD Morning Batch (M26)',
          course: courseName,
          duration: durationWeeks,
          totalCourseFee: fee,
          discount: '',
          admissionFeePaid: Math.round(fee * 0.3)
        }));
      }
    } catch (err) {
      console.error('Error pre-filling admission modal:', err);
    }
  }, [leadToConvert, courses, batches, effectiveTrainers, isOpen]);

  // Selected trainer object
  const selectedTrainerObj = useMemo(() => {
    if (!formData.trainer) return null;
    return effectiveTrainers.find(
      t => t && (t.name === formData.trainer || t.employeeId === formData.trainer)
    ) || null;
  }, [effectiveTrainers, formData.trainer]);

  // Dynamic available batches for selected trainer (shows all batch availability of that trainer)
  const trainerAvailableBatches = useMemo(() => {
    const safeBatches = Array.isArray(batches) ? batches : [];

    // If trainer is selected, extract all batch availability strictly belonging to this trainer:
    if (selectedTrainerObj) {
      const result = [];
      const seenNames = new Set();

      // 1. Class timetable schedule slots configured on this trainer
      if (Array.isArray(selectedTrainerObj.schedule) && selectedTrainerObj.schedule.length > 0) {
        selectedTrainerObj.schedule.forEach((slot, idx) => {
          if (slot && slot.batch && !seenNames.has(slot.batch)) {
            seenNames.add(slot.batch);
            const existingBatch = safeBatches.find(b => b && b.name === slot.batch);
            result.push({
              id: existingBatch?.id || slot.id || `sched-${idx}`,
              name: slot.batch,
              course: slot.course || existingBatch?.course || selectedTrainerObj.assignedCourses?.[0] || formData.course || '',
              timing: `${slot.day || 'Mon-Fri'} ${slot.time || ''}`.trim(),
              room: slot.room || existingBatch?.room || '',
              mode: slot.mode || existingBatch?.mode || 'Classroom',
              instructor: selectedTrainerObj.name
            });
          }
        });
      }

      // 2. Assigned batches array on this trainer
      if (Array.isArray(selectedTrainerObj.assignedBatches) && selectedTrainerObj.assignedBatches.length > 0) {
        selectedTrainerObj.assignedBatches.forEach((bName, idx) => {
          if (bName && !seenNames.has(bName)) {
            seenNames.add(bName);
            const existingBatch = safeBatches.find(b => b && b.name === bName);
            result.push({
              id: existingBatch?.id || `assigned-${idx}`,
              name: bName,
              course: existingBatch?.course || selectedTrainerObj.assignedCourses?.[0] || formData.course || '',
              timing: existingBatch?.timing || 'Mon-Fri 09:00 AM - 11:30 AM',
              room: existingBatch?.room || '',
              mode: existingBatch?.mode || 'Classroom',
              instructor: selectedTrainerObj.name
            });
          }
        });
      }

      if (result.length > 0) {
        if (formData.course) {
          const courseMatches = result.filter(b => b.course === formData.course);
          if (courseMatches.length > 0) return courseMatches;
        }
        return result;
      }

      // 3. Fallback: check batches in safeBatches for trainer's assigned courses
      const assignedCourses = Array.isArray(selectedTrainerObj.assignedCourses) ? selectedTrainerObj.assignedCourses : [];
      if (assignedCourses.length > 0) {
        const courseBatches = safeBatches.filter(b => b && assignedCourses.includes(b.course));
        if (courseBatches.length > 0) return courseBatches;
      }

      // 4. By instructor name match in safeBatches
      const instructorBatches = safeBatches.filter(b =>
        b && b.instructor && (
          b.instructor.toLowerCase() === (selectedTrainerObj.name || '').toLowerCase() ||
          b.instructor.toLowerCase() === (selectedTrainerObj.role || '').toLowerCase()
        )
      );
      if (instructorBatches.length > 0) return instructorBatches;

      return [];
    }

    // If no trainer selected:
    if (formData.course && safeBatches.length > 0) {
      const filtered = safeBatches.filter(b => b && b.course === formData.course);
      if (filtered.length > 0) return filtered;
    }

    return safeBatches;
  }, [selectedTrainerObj, formData.course, batches]);

  // Dynamic counselors list (strictly exclude technical trainers)
  const availableCounselors = useMemo(() => {
    const set = new Set();
    set.add('Admissions Desk');
    const technicalTrainerNames = new Set(
      (effectiveTrainers || [])
        .filter(t => {
          const role = (t?.role || '').toLowerCase();
          return role.includes('technical trainer') || role === 'trainer';
        })
        .map(t => (t?.name || '').trim().toLowerCase())
    );

    (effectiveTrainers || []).forEach(t => {
      if (!t || !t.name) return;
      const role = (t.role || '').toLowerCase();
      const dept = (t.department || '').toLowerCase();
      const isTrainer = role.includes('technical trainer') || role === 'trainer';
      const isCounselor = role.includes('counsel') || dept.includes('counsel');
      if (isCounselor && !isTrainer) {
        set.add(t.name.trim());
      }
    });

    if (leadToConvert?.counselor) {
      const cTrim = leadToConvert.counselor.trim();
      if (!technicalTrainerNames.has(cTrim.toLowerCase())) {
        set.add(cTrim);
      }
    }
    return Array.from(set).sort();
  }, [effectiveTrainers, leadToConvert]);

  // Handler when user selects a Trainer: shows available batches of this trainer and auto-syncs batch + course
  const handleTrainerChange = (e) => {
    const trainerName = e.target.value;
    const safeTrainers = effectiveTrainers;
    const selectedTrainer = safeTrainers.find(t => t && t.name === trainerName);
    const safeBatches = Array.isArray(batches) ? batches : [];
    const safeCourses = Array.isArray(courses) ? courses : [];

    let newBatch = '';
    let newCourse = formData.course;

    if (selectedTrainer) {
      // Find batches available for this trainer
      if (Array.isArray(selectedTrainer.schedule) && selectedTrainer.schedule.length > 0) {
        const firstSlot = selectedTrainer.schedule[0];
        if (firstSlot && firstSlot.batch) {
          newBatch = firstSlot.batch;
          if (firstSlot.course) newCourse = firstSlot.course;
        }
      } else if (Array.isArray(selectedTrainer.assignedBatches) && selectedTrainer.assignedBatches.length > 0) {
        newBatch = selectedTrainer.assignedBatches[0];
        const bObj = safeBatches.find(b => b.name === newBatch);
        if (bObj && bObj.course) newCourse = bObj.course;
      }

      if (!newCourse && Array.isArray(selectedTrainer.assignedCourses) && selectedTrainer.assignedCourses.length > 0) {
        newCourse = selectedTrainer.assignedCourses[0];
      }
    }

    const courseObj = safeCourses.find(c => (typeof c === 'string' ? c : c?.name) === newCourse);
    const fee = (courseObj && typeof courseObj === 'object' && courseObj.fee) ? courseObj.fee : (formData.totalCourseFee || 45000);
    const duration = (courseObj && typeof courseObj === 'object' && courseObj.durationWeeks) ? `${courseObj.durationWeeks} Weeks` : formData.duration;

    setSelectedSlotKey(null);
    setSelectedSlotInfo(null);

    setFormData(prev => ({
      ...prev,
      trainer: trainerName,
      batch: newBatch || prev.batch,
      course: newCourse,
      duration: duration,
      totalCourseFee: fee,
      admissionFeePaid: Math.round(fee * 0.3)
    }));
  };

  // Handler when user selects a Batch: auto-syncs associated course, fee, and duration
  const handleBatchChange = (e, options = {}) => {
    const batchName = e.target.value;
    const safeBatches = Array.isArray(batches) ? batches : [];
    const selectedBatch = trainerAvailableBatches.find(b => b.name === batchName) || safeBatches.find(b => b.name === batchName);

    if (!options.preserveSlot) {
      setSelectedSlotKey(null);
      setSelectedSlotInfo(null);
    }

    if (selectedBatch && selectedBatch.course) {
      const courseName = selectedBatch.course;
      const safeCourses = Array.isArray(courses) ? courses : [];
      const courseObj = safeCourses.find(c => (typeof c === 'string' ? c : c?.name) === courseName);
      const fee = (courseObj && typeof courseObj === 'object' && courseObj.fee) ? courseObj.fee : 45000;
      const duration = (courseObj && typeof courseObj === 'object' && courseObj.durationWeeks) ? `${courseObj.durationWeeks} Weeks` : formData.duration;

      setFormData(prev => ({
        ...prev,
        batch: batchName,
        course: courseName,
        duration: duration,
        totalCourseFee: fee,
        admissionFeePaid: Math.round(fee * 0.3)
      }));
    } else {
      setFormData(prev => ({ ...prev, batch: batchName }));
    }
  };

  // Helper to build a stable key for a timetable slot or batch card
  const getSlotKey = (slotOrBatch, idx, prefix = 'sched') => {
    if (!slotOrBatch) return `${prefix}-${idx}`;
    if (slotOrBatch.id !== undefined && slotOrBatch.id !== null && slotOrBatch.id !== '') {
      return `${prefix}-${slotOrBatch.id}-${idx}`;
    }
    return `${prefix}-${idx}-${slotOrBatch.day || ''}-${slotOrBatch.time || slotOrBatch.timing || ''}-${slotOrBatch.batch || slotOrBatch.name || ''}`;
  };

  // Helper to pick a single slot for the student from the timetable
  const handlePickSlot = (slotOrBatch, slotKey) => {
    if (!slotOrBatch) return;
    setSelectedSlotKey(slotKey);
    const dayLabel = slotOrBatch.day || (slotOrBatch.name ? slotOrBatch.name : 'Mon-Fri');
    const timeLabel = slotOrBatch.time || slotOrBatch.timing || '';
    setSelectedSlotInfo({
      key: slotKey,
      day: dayLabel,
      time: timeLabel,
      label: [dayLabel, timeLabel].filter(Boolean).join(' • '),
      batch: slotOrBatch.batch || slotOrBatch.name || '',
      room: slotOrBatch.room || '',
      mode: slotOrBatch.mode || ''
    });

    const bName = slotOrBatch.batch || slotOrBatch.name;
    if (bName) {
      handleBatchChange({ target: { value: bName } }, { preserveSlot: true });
    }
  };

  const isSlotSelected = (slotOrBatch, slotKey) => {
    if (!slotOrBatch) return false;
    if (selectedSlotKey !== null) {
      return selectedSlotKey === slotKey;
    }
    if (!formData.batch) return false;
    const bName = slotOrBatch.batch || slotOrBatch.name;
    return Boolean(bName && formData.batch.trim().toLowerCase() === bName.trim().toLowerCase());
  };

  // Handler when user selects Course: auto-syncs duration, fee, and filters
  const handleCourseChange = (e) => {
    const courseName = e.target.value;
    const safeCourses = Array.isArray(courses) ? courses : [];
    const selectedCourse = safeCourses.find(c => c && (typeof c === 'string' ? c === courseName : c.name === courseName));
    const safeBatches = Array.isArray(batches) ? batches : [];
    const matchedBatches = safeBatches.filter(b => b && b.course === courseName);
    const matchedBatch = matchedBatches[0] || safeBatches[0];
    const fee = (selectedCourse && typeof selectedCourse === 'object' && selectedCourse.fee) ? selectedCourse.fee : 45000;
    const safeTrainers = effectiveTrainers;
    const matchedTrainer = safeTrainers.find(t => t && Array.isArray(t.assignedCourses) && t.assignedCourses.includes(courseName)) || safeTrainers[0];

    setFormData(prev => ({
      ...prev,
      course: courseName,
      batch: typeof matchedBatch === 'string' ? matchedBatch : (matchedBatch?.name || ''),
      trainer: typeof matchedTrainer === 'string' ? matchedTrainer : (matchedTrainer?.name || prev.trainer),
      duration: (selectedCourse && typeof selectedCourse === 'object' && selectedCourse.durationWeeks) ? `${selectedCourse.durationWeeks} Weeks` : prev.duration,
      totalCourseFee: fee,
      discount: discountMode === 'percent' && discountPercent !== '' ? Math.round((fee * Math.min(100, Math.max(0, Number(discountPercent) || 0))) / 100) : prev.discount,
      admissionFeePaid: Math.round(fee * 0.3)
    }));
  };

  // Safe numerical calculations
  const totalFeeNum = Math.max(0, Number(formData.totalCourseFee) || 0);
  const scholarshipNum = Math.max(0, Number(formData.discount) || 0);
  const effectiveDiscountPct = totalFeeNum > 0
    ? Number(((scholarshipNum / totalFeeNum) * 100).toFixed(2))
    : 0;

  // Net payable with scholarship real deduction
  const netPayable = Math.max(0, totalFeeNum - scholarshipNum);
  const paidNowNum = Math.max(0, Number(formData.admissionFeePaid) || 0);
  const remainingDue = Math.max(0, netPayable - paidNowNum);

  // Real month-by-month installment breakdown
  const installmentSchedule = useMemo(() => {
    try {
      const total = totalFeeNum;
      const scholarship = scholarshipNum;
      const net = netPayable;
      const paid = Math.min(net, paidNowNum);
      const balance = Math.max(0, net - paid);

      let baseDate = new Date();
      if (formData.admissionDate) {
        const parsed = new Date(formData.admissionDate);
        if (!isNaN(parsed.getTime())) {
          baseDate = parsed;
        }
      }

      const getMonthStr = (monthsAhead) => {
        try {
          const d = new Date(baseDate.getTime());
          d.setMonth(d.getMonth() + monthsAhead);
          return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        } catch {
          return `Month +${monthsAhead}`;
        }
      };

      const plan = String(formData.paymentPlan || '');

      if (plan.includes('Full') || plan.includes('One-Time')) {
        return {
          title: 'Full One-Time Payment',
          installments: [
            {
              number: '1 / 1',
              name: 'Full Tuition Payment',
              dueMonth: `Today (${getMonthStr(0)})`,
              amount: net,
              status: paid >= net ? 'Paid in Full' : `₹${paid.toLocaleString('en-IN')} Paid Now`
            }
          ]
        };
      }

      if (plan.includes('2 Installments')) {
        return {
          title: '2 Installments Plan (Monthly Schedule)',
          installments: [
            {
              number: '1 of 2',
              name: 'Downpayment & Seat Booking',
              dueMonth: `Today (${getMonthStr(0)})`,
              amount: paid,
              status: 'Paid Today upon Admission'
            },
            {
              number: '2 of 2',
              name: 'Month 1 Final Due',
              dueMonth: `Month 1 (${getMonthStr(1)})`,
              amount: balance,
              status: 'Payable in Month 1'
            }
          ]
        };
      }

      if (plan.includes('3 Installments')) {
        const inst2 = Math.round(balance / 2);
        const inst3 = Math.max(0, balance - inst2);
        return {
          title: '3 Installments Plan (Monthly Schedule)',
          installments: [
            {
              number: '1 of 3',
              name: 'Downpayment / Registration',
              dueMonth: `Today (${getMonthStr(0)})`,
              amount: paid,
              status: 'Paid Today upon Admission'
            },
            {
              number: '2 of 3',
              name: 'Month 1 Installment',
              dueMonth: `Month 1 (${getMonthStr(1)})`,
              amount: inst2,
              status: 'Payable in Month 1'
            },
            {
              number: '3 of 3',
              name: 'Month 2 Final Clearance',
              dueMonth: `Month 2 (${getMonthStr(2)})`,
              amount: inst3,
              status: 'Payable in Month 2'
            }
          ]
        };
      }

      // Default Monthly EMI (4 Installments)
      const emiPerMonth = balance > 0 ? Math.round(balance / 3) : 0;
      const lastMonth = Math.max(0, balance - (emiPerMonth * 2));
      return {
        title: 'Monthly EMI Plan (4 Installments)',
        installments: [
          {
            number: '1 of 4',
            name: 'Admission Downpayment',
            dueMonth: `Today (${getMonthStr(0)})`,
            amount: paid,
            status: 'Paid Today upon Admission'
          },
          {
            number: '2 of 4',
            name: 'Month 1 EMI',
            dueMonth: `Month 1 (${getMonthStr(1)})`,
            amount: emiPerMonth,
            status: 'Payable in Month 1'
          },
          {
            number: '3 of 4',
            name: 'Month 2 EMI',
            dueMonth: `Month 2 (${getMonthStr(2)})`,
            amount: emiPerMonth,
            status: 'Payable in Month 2'
          },
          {
            number: '4 of 4',
            name: 'Month 3 Final EMI',
            dueMonth: `Month 3 (${getMonthStr(3)})`,
            amount: lastMonth,
            status: 'Payable in Month 3'
          }
        ]
      };
    } catch (err) {
      console.error('Error calculating installment schedule:', err);
      return {
        title: 'Tuition Payment Plan',
        installments: [
          {
            number: '1 of 1',
            name: 'Tuition Payment',
            dueMonth: 'Current Term',
            amount: Math.max(0, totalFeeNum - scholarshipNum),
            status: 'Payable'
          }
        ]
      };
    }
  }, [totalFeeNum, scholarshipNum, netPayable, paidNowNum, formData.paymentPlan, formData.admissionDate]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();

    const cleanStudentName = (formData.studentName || '').trim();
    if (!cleanStudentName) {
      alert('Please enter Student Full Name.');
      return;
    }

    const cleanPhone = (formData.phone || '').replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length !== 10) {
      alert('Student Contact Phone must be exactly 10 digits (digits only, no letters).');
      return;
    }

    const cleanEmail = (formData.email || '').trim().toLowerCase();
    if (cleanEmail) {
      const emailPattern = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
      if (!emailPattern.test(cleanEmail)) {
        alert('Please enter a valid lowercase email address (e.g. name@gmail.com).');
        return;
      }
    }

    const cleanGuardianPhone = (formData.guardianPhone || '').replace(/\D/g, '');
    if (formData.guardianPhone && cleanGuardianPhone.length !== 10) {
      alert('Guardian Phone Contact must be exactly 10 digits (digits only).');
      return;
    }

    const safeCourse = formData.course || (courses && courses[0] ? (typeof courses[0] === 'string' ? courses[0] : courses[0].name) : 'Full Stack Web Development (MERN)');
    const safeBatch = formData.batch || (trainerAvailableBatches && trainerAvailableBatches[0] ? (typeof trainerAvailableBatches[0] === 'string' ? trainerAvailableBatches[0] : trainerAvailableBatches[0].name) : 'General Cohort');
    const safeTrainer = formData.trainer || 'Deepika';

    setIsSubmitting(true);

    const fullPhone = formatPhoneWithCountryCode(formData.countryCode, cleanPhone);
    const fullGuardianPhone = cleanGuardianPhone
      ? formatPhoneWithCountryCode(formData.guardianCountryCode, cleanGuardianPhone)
      : '';

    const slotNoteSuffix = selectedSlotInfo?.label
      ? `Selected Time Slot: ${selectedSlotInfo.label}`
      : '';
    const existingNotes = (formData.notes || '').trim();
    const finalNotes = slotNoteSuffix && !existingNotes.includes(slotNoteSuffix)
      ? [existingNotes, slotNoteSuffix].filter(Boolean).join(' | ')
      : existingNotes;

    const payload = {
      ...formData,
      notes: finalNotes,
      timeSlot: selectedSlotInfo?.label || '',
      studentName: cleanStudentName,
      discount: scholarshipNum,
      phone: fullPhone,
      email: cleanEmail,
      guardianPhone: fullGuardianPhone,
      course: safeCourse,
      batch: safeBatch,
      trainer: safeTrainer,
      netFee: netPayable,
      feeDue: remainingDue,
      totalCourseFee: totalFeeNum,
      admissionFeePaid: paidNowNum,
      status: formData.status || 'Admission Confirmed'
    };

    try {
      const res = await apiFetch('/api/admissions', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data && data.success && data.admission) {
        const normalized = {
          ...data.admission,
          studentName: data.admission.studentName || data.admission.student_name || payload.studentName,
          student_name: data.admission.studentName || data.admission.student_name || payload.studentName,
          admissionNo: data.admission.admissionNo || data.admission.admission_no || `ADM-2026-${Date.now().toString().slice(-4)}`,
          admission_no: data.admission.admissionNo || data.admission.admission_no || `ADM-2026-${Date.now().toString().slice(-4)}`,
          applicationNo: data.admission.applicationNo || data.admission.application_no || `APP-2026-${Date.now().toString().slice(-4)}`,
          application_no: data.admission.applicationNo || data.admission.application_no || `APP-2026-${Date.now().toString().slice(-4)}`,
          course: data.admission.course || payload.course,
          phone: data.admission.phone || payload.phone,
          batch: data.admission.batch || payload.batch,
          trainer: data.admission.trainer || payload.trainer,
          status: data.admission.status || payload.status,
          totalCourseFee: Number(data.admission.totalCourseFee ?? data.admission.total_course_fee ?? payload.totalCourseFee),
          admissionFeePaid: Number(data.admission.admissionFeePaid ?? data.admission.admission_fee_paid ?? payload.admissionFeePaid),
          feeDue: Number(data.admission.feeDue ?? data.admission.fee_due ?? payload.feeDue),
          paymentPlan: data.admission.paymentPlan || data.admission.payment_plan || payload.paymentPlan,
          admissionDate: data.admission.admissionDate || data.admission.admission_date || payload.admissionDate,
          _persisted: true
        };
        onAdmissionCreated(normalized, data.student);
      } else {
        // Local fallback
        const nextSeq = Math.floor(100 + Math.random() * 900);
        const fallbackAdm = {
          id: Date.now(),
          admissionNo: `ADM-2026-0${nextSeq}`,
          applicationNo: `APP-2026-0${nextSeq + 20}`,
          admission_no: `ADM-2026-0${nextSeq}`,
          application_no: `APP-2026-0${nextSeq + 20}`,
          ...payload,
          studentName: payload.studentName,
          student_name: payload.studentName
        };
        onAdmissionCreated(fallbackAdm, {
          id: Date.now() + 1,
          studentId: `STU-2026-0${nextSeq}`,
          admissionNo: fallbackAdm.admissionNo,
          name: payload.studentName,
          email: payload.email,
          phone: payload.phone,
          guardian: payload.guardianName,
          guardianPhone: payload.guardianPhone,
          course: payload.course,
          batch: payload.batch,
          trainer: payload.trainer,
          enrollmentDate: payload.admissionDate,
          feeTotal: payload.totalCourseFee,
          feePaid: Number(payload.admissionFeePaid),
          feeDue: payload.feeDue,
          feeStatus: payload.feeDue === 0 ? 'Paid' : 'Partial',
          attendance: 100,
          status: 'Active'
        });
      }
      onClose();
    } catch {
      const nextSeq = Math.floor(100 + Math.random() * 900);
      const fallbackAdm = {
        id: Date.now(),
        admissionNo: `ADM-2026-0${nextSeq}`,
        applicationNo: `APP-2026-0${nextSeq + 20}`,
        admission_no: `ADM-2026-0${nextSeq}`,
        application_no: `APP-2026-0${nextSeq + 20}`,
        ...payload,
        studentName: payload.studentName,
        student_name: payload.studentName
      };
      onAdmissionCreated(fallbackAdm, {
        id: Date.now() + 1,
        studentId: `STU-2026-0${nextSeq}`,
        admissionNo: fallbackAdm.admissionNo,
        name: payload.studentName,
        email: payload.email,
        phone: payload.phone,
        guardian: payload.guardianName,
        guardianPhone: payload.guardianPhone,
        course: payload.course,
        batch: payload.batch,
        trainer: payload.trainer,
        enrollmentDate: payload.admissionDate,
        feeTotal: payload.totalCourseFee,
        feePaid: Number(payload.admissionFeePaid),
        feeDue: payload.feeDue,
        feeStatus: payload.feeDue === 0 ? 'Paid' : 'Partial',
        attendance: 100,
        status: 'Active'
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full my-auto overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">
                {leadToConvert ? 'Convert Lead to Student Admission' : 'New Student Admission'}
              </h3>
              <p className="text-xs text-slate-500">
                Auto-generates admission number and enrolls student without re-entering details
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-xs text-slate-700">
          {/* Section 1: Student Personal Information */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
              <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                1. Student Personal Information
              </h4>
              {leadToConvert && (
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  ✓ Pre-filled from Lead Pipeline
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Student Full Name <span className="text-rose-500">*</span>
                  </label>
                </div>
                <input
                  type="text"
                  required
                  value={formData.studentName}
                  onChange={(e) => setFormData({ ...formData, studentName: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Contact Phone (WhatsApp) <span className="text-rose-500">*</span>
                  </label>
                  <span className={`text-[10px] font-mono font-bold shrink-0 ml-2 ${(formData.phone || '').replace(/\D/g, '').length === 10 ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {(formData.phone || '').replace(/\D/g, '').length}/10 digits
                  </span>
                </div>
                <div className="flex gap-2">
                  <select
                    aria-label="Country code"
                    value={formData.countryCode || '+91'}
                    onChange={(e) => setFormData({ ...formData, countryCode: e.target.value })}
                    className="h-10 px-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 shrink-0"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value.replace(/\D/g, '') })}
                    placeholder="10-digit number"
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between h-5 mb-1.5">
                <label className="text-xs font-semibold text-slate-700 truncate">Email Address</label>
                <span className="text-[10px] text-slate-400 shrink-0 ml-2 font-medium">lowercase only</span>
              </div>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value.toLowerCase() })}
                placeholder="student@example.com"
                className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Section 2: Trainer, Batch Availability & Course Program Allotment */}
          <div className="space-y-3">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
              <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                2. Academic Program, Batch & Trainer Allotment
              </h4>
              <span className="text-[10px] text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
                1. Select Trainer → 2. Select Batch Availability
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* 1. Trainer Selection (FIRST) */}
              <div ref={trainerDropdownRef} className="relative">
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Assigned Trainer / Faculty <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium shrink-0 ml-2">All registered instructors</span>
                </div>
                {(() => {
                  const selectedT = effectiveTrainers.find(
                    (t) => (typeof t === 'string' ? t : t?.name) === formData.trainer
                  );
                  const selectedTName = typeof selectedT === 'string' ? selectedT : selectedT?.name;
                  const selectedTEmp = selectedT?.employeeId ? ` (${selectedT.employeeId})` : '';
                  const selectedTRole = selectedTName
                    ? ` • ${(selectedTName === 'Deepika') ? 'Technical Trainer' : (selectedT?.role || 'Technical Trainer')}`
                    : '';
                  const selectedLabel = selectedTName
                    ? `${selectedTName}${selectedTEmp}${selectedTRole}`
                    : 'Select Trainer / Faculty';

                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setIsTrainerDropdownOpen((prev) => !prev);
                          setIsBatchDropdownOpen(false);
                        }}
                        className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-left"
                      >
                        <span className="flex items-center gap-1.5 min-w-0 truncate">
                          <UserCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span className="truncate">{selectedLabel}</span>
                        </span>
                        <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${isTrainerDropdownOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {isTrainerDropdownOpen && (
                        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto py-1">
                          {effectiveTrainers.length > 0 ? (
                            effectiveTrainers.map((t, i) => {
                              const tName = typeof t === 'string' ? t : (t?.name || `Trainer ${i + 1}`);
                              const tEmp = t?.employeeId ? `${t.employeeId}` : '';
                              const rawRole = (tName === 'Deepika') ? 'Technical Trainer' : (t?.role || 'Technical Trainer');
                              const isSelected = formData.trainer === tName;
                              return (
                                <button
                                  key={t?.id || t?.employeeId || tName || i}
                                  type="button"
                                  onClick={() => {
                                    handleTrainerChange({ target: { value: tName } });
                                    setIsTrainerDropdownOpen(false);
                                  }}
                                  className={`w-full px-3 py-2 text-left text-xs transition-colors flex items-start gap-2 whitespace-normal break-words ${
                                    isSelected
                                      ? 'bg-indigo-50 text-indigo-900 font-semibold'
                                      : 'text-slate-700 hover:bg-slate-50 font-medium'
                                  }`}
                                >
                                  <UserCheck className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${isSelected ? 'text-indigo-600' : 'text-slate-400'}`} />
                                  <span className="leading-snug flex-1 min-w-0">
                                    <span className="font-semibold text-slate-900 block">{tName}</span>
                                    <span className="text-[11px] text-slate-500 block">
                                      {tEmp ? `${tEmp} • ${rawRole}` : rawRole}
                                    </span>
                                  </span>
                                  {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />}
                                </button>
                              );
                            })
                          ) : (
                            <div className="px-3 py-2 text-xs text-slate-500">
                              No trainers available
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* 2. Trainer Availability Schedule & Allotted Batch (SECOND) */}
              <div ref={batchDropdownRef} className="relative">
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Trainer Availability Schedule & Batch <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[10px] text-emerald-600 font-bold shrink-0 ml-2">
                    {trainerAvailableBatches.length} {trainerAvailableBatches.length === 1 ? 'Slot' : 'Slots'} Available
                  </span>
                </div>
                {(() => {
                  const selectedBatchObj = (trainerAvailableBatches || []).find(
                    (b) => (typeof b === 'string' ? b : b?.name) === formData.batch
                  );
                  const selectedLabel = selectedBatchObj
                    ? (typeof selectedBatchObj === 'string'
                        ? selectedBatchObj
                        : `${selectedBatchObj.timing || 'Mon-Fri 09:00 AM - 11:30 AM'} — ${selectedBatchObj.name}`)
                    : (trainerAvailableBatches && trainerAvailableBatches.length > 0
                        ? 'Select availability slot...'
                        : 'No batches available for this trainer');

                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsBatchDropdownOpen((prev) => !prev)}
                        className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-left"
                      >
                        <span className="flex items-center gap-1.5 min-w-0 truncate">
                          <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span className="truncate">{selectedLabel}</span>
                        </span>
                        <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${isBatchDropdownOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {isBatchDropdownOpen && (
                        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto py-1">
                          {(trainerAvailableBatches && trainerAvailableBatches.length > 0) ? (
                            trainerAvailableBatches.map((b, i) => {
                              const bName = typeof b === 'string' ? b : (b?.name || `Batch ${i + 1}`);
                              const bTiming = b?.timing || 'Mon-Fri 09:00 AM - 11:30 AM';
                              const bRoom = b?.room ? ` [${b.room}]` : '';
                              const bMode = b?.mode ? ` (${b.mode})` : '';
                              const isSelected = formData.batch === bName;
                              return (
                                <button
                                  key={b?.id || bName || i}
                                  type="button"
                                  onClick={() => {
                                    handleBatchChange({ target: { value: bName } });
                                    setIsBatchDropdownOpen(false);
                                  }}
                                  className={`w-full px-3 py-2 text-left text-xs transition-colors flex items-start gap-2 whitespace-normal break-words ${
                                    isSelected
                                      ? 'bg-indigo-50 text-indigo-900 font-semibold'
                                      : 'text-slate-700 hover:bg-slate-50 font-medium'
                                  }`}
                                >
                                  <Calendar className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${isSelected ? 'text-indigo-600' : 'text-slate-400'}`} />
                                  <span className="leading-snug flex-1 min-w-0">
                                    <span className="font-semibold text-slate-900 block">{bName}</span>
                                    <span className="text-[11px] text-slate-500 block">
                                      {bTiming}{bMode}{bRoom}
                                    </span>
                                  </span>
                                  {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />}
                                </button>
                              );
                            })
                          ) : (
                            <div className="px-3 py-2 text-xs text-slate-500">
                              No batches available for this trainer
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Trainer Schedule & Class Timetable Details — Dedicated Single Slot Picker */}
            {selectedTrainerObj && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 shadow-2xs">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>{selectedTrainerObj.name}&apos;s Availability Timetable Slots</span>
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    selectedSlotInfo
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : 'text-indigo-700 bg-indigo-50 border-indigo-200'
                  }`}>
                    {selectedSlotInfo ? `Selected: ${selectedSlotInfo.label}` : 'Pick 1 Slot for Student'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Array.isArray(selectedTrainerObj.schedule) && selectedTrainerObj.schedule.length > 0 ? (
                    selectedTrainerObj.schedule.map((slot, idx) => {
                      const slotKey = getSlotKey(slot, idx, 'sched');
                      const selected = isSlotSelected(slot, slotKey);
                      return (
                        <div
                          key={slotKey}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => handlePickSlot(slot, slotKey)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handlePickSlot(slot, slotKey);
                            }
                          }}
                          className={`p-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-start justify-between gap-2.5 text-left select-none relative group ${
                            selected
                              ? 'bg-indigo-50/80 border-2 border-indigo-600 ring-2 ring-indigo-500/20 shadow-xs'
                              : 'bg-white border border-slate-200 hover:border-indigo-300 hover:bg-slate-50/80 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 shrink-0">
                              {selected ? (
                                <div className="w-4 h-4 rounded-full bg-indigo-600 flex items-center justify-center text-white shadow-2xs">
                                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                                </div>
                              ) : (
                                <div className="w-4 h-4 rounded-full border-2 border-slate-300 group-hover:border-indigo-400 bg-white" />
                              )}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 block leading-tight">{slot.day || 'Mon-Fri'}</span>
                                {selected ? (
                                  <span className="text-[9px] font-bold text-indigo-700 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-200 leading-none">
                                    Selected Slot
                                  </span>
                                ) : (
                                  <span className="text-[9px] font-medium text-slate-400 group-hover:text-indigo-600 transition-colors leading-none">
                                    Click to pick
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-indigo-600 font-semibold block leading-tight mt-1">{slot.time}</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {slot.batch && <span className="block text-[11px] font-bold text-slate-800 leading-tight">{slot.batch}</span>}
                            {slot.room && (
                              <span className="text-[10px] text-slate-400 font-mono block leading-tight mt-0.5">
                                [{slot.room}]{slot.mode ? ` • ${slot.mode}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    trainerAvailableBatches.map((b, idx) => {
                      const slotKey = getSlotKey(b, idx, 'batch');
                      const selected = isSlotSelected(b, slotKey);
                      return (
                        <div
                          key={slotKey}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => handlePickSlot(b, slotKey)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handlePickSlot(b, slotKey);
                            }
                          }}
                          className={`p-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-start justify-between gap-2.5 text-left select-none relative group ${
                            selected
                              ? 'bg-indigo-50/80 border-2 border-indigo-600 ring-2 ring-indigo-500/20 shadow-xs'
                              : 'bg-white border border-slate-200 hover:border-indigo-300 hover:bg-slate-50/80 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <div className="mt-0.5 shrink-0">
                              {selected ? (
                                <div className="w-4 h-4 rounded-full bg-indigo-600 flex items-center justify-center text-white shadow-2xs">
                                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                                </div>
                              ) : (
                                <div className="w-4 h-4 rounded-full border-2 border-slate-300 group-hover:border-indigo-400 bg-white" />
                              )}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 block leading-tight">{b.name}</span>
                                {selected ? (
                                  <span className="text-[9px] font-bold text-indigo-700 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-200 leading-none">
                                    Selected Slot
                                  </span>
                                ) : (
                                  <span className="text-[9px] font-medium text-slate-400 group-hover:text-indigo-600 transition-colors leading-none">
                                    Click to pick
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-indigo-600 font-semibold block leading-tight mt-1">{b.timing || 'Mon-Fri 09:00 AM - 11:30 AM'}</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {b.mode && <span className="block text-[11px] font-bold text-slate-800 leading-tight">{b.mode}</span>}
                            {b.room && <span className="text-[10px] text-slate-400 font-mono block leading-tight mt-0.5">[{b.room}]</span>}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* 3. Selected Course Program */}
              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Selected Course Program <span className="text-rose-500">*</span>
                  </label>
                </div>
                <select
                  value={formData.course}
                  onChange={handleCourseChange}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {(courses && courses.length > 0) ? (
                    courses.map((c, i) => {
                      const cName = typeof c === 'string' ? c : (c?.name || `Course ${i + 1}`);
                      return <option key={c?.id || cName || i} value={cName}>{cName}</option>;
                    })
                  ) : (
                    <option value="">No courses yet (Add Course first)</option>
                  )}
                </select>
              </div>

              {/* 4. Course Duration */}
              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">Course Duration</label>
                </div>
                <input
                  type="text"
                  value={formData.duration}
                  onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-100 border border-slate-300 rounded-lg text-slate-700 text-xs font-medium focus:outline-none"
                />
              </div>

              {/* 5. Admission Date */}
              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">Admission Date</label>
                </div>
                <input
                  type="date"
                  value={formData.admissionDate}
                  onChange={(e) => setFormData({ ...formData, admissionDate: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Tuition Fee, Scholarship & Payment Plan */}
          <div className="space-y-3">
            <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider pb-1.5 border-b border-slate-200">
              3. Tuition Fee, Scholarship & Payment Plan
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Total Course Fee (INR) <span className="text-rose-500">*</span>
                  </label>
                </div>
                <input
                  type="number"
                  min="0"
                  value={formData.totalCourseFee}
                  onChange={(e) => {
                    const nextFee = Math.max(0, Number(e.target.value));
                    const nextDiscount = discountMode === 'percent' && discountPercent !== ''
                      ? Math.round((nextFee * Math.min(100, Math.max(0, Number(discountPercent) || 0))) / 100)
                      : Math.min(nextFee, Number(formData.discount) || 0);
                    setFormData({
                      ...formData,
                      totalCourseFee: nextFee,
                      discount: formData.discount === '' && discountPercent === '' ? '' : nextDiscount,
                    });
                  }}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between h-5 mb-1.5 gap-1">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Scholarship / Discount
                  </label>
                  <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDiscountMode('percent')}
                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                        discountMode === 'percent'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      %
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountMode('amount')}
                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold transition-colors cursor-pointer ${
                        discountMode === 'amount'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ₹
                    </button>
                  </div>
                </div>
                {discountMode === 'percent' ? (
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      placeholder="e.g. 10%"
                      value={discountPercent}
                      onWheel={(e) => e.target.blur()}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setDiscountPercent('');
                          setFormData({ ...formData, discount: '' });
                          return;
                        }
                        const num = Math.min(100, Math.max(0, Number(raw)));
                        if (isNaN(num)) {
                          setDiscountPercent('');
                          setFormData({ ...formData, discount: '' });
                        } else {
                          setDiscountPercent(raw > 100 ? '100' : raw);
                          const rupees = Math.round((totalFeeNum * num) / 100);
                          setFormData({ ...formData, discount: rupees });
                        }
                      }}
                      className="w-full h-10 pl-3 pr-20 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-700 pointer-events-none">
                      {scholarshipNum > 0 ? `-₹${scholarshipNum.toLocaleString('en-IN')}` : '% off'}
                    </span>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={formData.discount === '' ? '' : formData.discount}
                      onWheel={(e) => e.target.blur()}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setDiscountPercent('');
                          setFormData({ ...formData, discount: '' });
                          return;
                        }
                        const num = Math.max(0, parseInt(raw, 10));
                        if (isNaN(num)) {
                          setDiscountPercent('');
                          setFormData({ ...formData, discount: '' });
                        } else {
                          const clamped = Math.min(totalFeeNum, num);
                          const pct = totalFeeNum > 0 ? Number(((clamped / totalFeeNum) * 100).toFixed(2)) : 0;
                          setDiscountPercent(pct > 0 ? String(pct) : '');
                          setFormData({ ...formData, discount: clamped });
                        }
                      }}
                      className="w-full h-10 pl-3 pr-16 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-700 pointer-events-none">
                      {effectiveDiscountPct > 0 ? `${effectiveDiscountPct}%` : 'INR'}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">Net Course Fee</label>
                </div>
                <div className="w-full h-10 flex items-center px-3 bg-indigo-50/70 border border-indigo-200 rounded-lg font-black text-indigo-700 text-sm">
                  ₹{netPayable.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Admission / Seat Booking Fee Paid Now <span className="text-rose-500">*</span>
                  </label>
                </div>
                <input
                  type="number"
                  min="0"
                  max={netPayable}
                  required
                  value={formData.admissionFeePaid === '' ? '' : formData.admissionFeePaid}
                  onWheel={(e) => e.target.blur()}
                  onKeyDown={(e) => {
                    if (['-', '+', 'e', 'E', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '') {
                      setFormData({ ...formData, admissionFeePaid: '' });
                      return;
                    }
                    const num = Math.max(0, parseInt(val, 10));
                    setFormData({ ...formData, admissionFeePaid: isNaN(num) ? '' : num });
                  }}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-emerald-700 text-xs font-black focus:outline-none focus:ring-2 focus:ring-indigo-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                {Number(netPayable || 0) > 0 &&
                  (formData.admissionFeePaid === '' ||
                    Number(formData.admissionFeePaid || 0) < Math.ceil(Number(netPayable || 0) * 0.3)) && (
                    <p className="text-[11px] font-semibold text-rose-600 mt-1">
                      Minimum 30% (₹{Math.ceil(Number(netPayable || 0) * 0.3).toLocaleString('en-IN')}) must be paid now.
                    </p>
                  )}
              </div>

              <div>
                <div className="flex items-center justify-between h-5 mb-1.5">
                  <label className="text-xs font-semibold text-slate-700 truncate">
                    Payment Plan Agreement <span className="text-rose-500">*</span>
                  </label>
                </div>
                <select
                  value={formData.paymentPlan}
                  onChange={(e) => setFormData({ ...formData, paymentPlan: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="Full One-Time Payment">Full One-Time Payment (100% Upfront)</option>
                  <option value="2 Installments (50% now, 50% in 30 days)">2 Installments (50% now, 50% in 30 days)</option>
                  <option value="3 Installments (40% now, 30% in 30 days, 30% in 60 days)">3 Installments (40% now, 30%, 30%)</option>
                  <option value="Monthly EMI (4 Equal Installments)">Monthly EMI (4 Equal Monthly Installments)</option>
                </select>
              </div>
            </div>

            {/* REAL INSTALLMENT MONTHLY BREAKDOWN SCHEDULE CARD */}
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="font-bold text-slate-800 text-xs">
                    {installmentSchedule.title}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-slate-600">
                  <span>Tuition: <strong>₹{totalFeeNum.toLocaleString('en-IN')}</strong></span>
                  {scholarshipNum > 0 && (
                    <span className="text-emerald-700 font-bold ml-1.5">
                      − Scholarship: ₹{scholarshipNum.toLocaleString('en-IN')} ({effectiveDiscountPct}%)
                    </span>
                  )}
                  <span className="text-indigo-700 font-black ml-1.5">
                    = Total: ₹{netPayable.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Installment breakdown items */}
              <div className={`grid gap-2.5 pt-1 ${
                (installmentSchedule?.installments || []).length === 1
                  ? 'grid-cols-1'
                  : (installmentSchedule?.installments || []).length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : (installmentSchedule?.installments || []).length === 3
                      ? 'grid-cols-1 sm:grid-cols-3'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              }`}>
                {(installmentSchedule?.installments || []).map((inst, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] pb-1.5 border-b border-slate-100">
                      <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 uppercase tracking-wide whitespace-nowrap shrink-0">
                        {inst.number || `Inst ${idx + 1}`}
                      </span>
                      <span className="text-slate-500 font-medium truncate" title={inst.dueMonth || 'Scheduled'}>
                        {inst.dueMonth || 'Scheduled'}
                      </span>
                    </div>
                    <div className="my-2">
                      <div className="text-base font-black text-slate-900">
                        ₹{(Number(inst.amount) || 0).toLocaleString('en-IN')}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 truncate mt-0.5" title={inst.name || 'Installment'}>
                        {inst.name || 'Installment'}
                      </div>
                    </div>
                    <div>
                      <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full inline-block ${
                        idx === 0
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}>
                        {inst.status || 'Scheduled'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pending Tuition Balance Notice */}
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-600 font-medium">Pending Tuition Balance Due after Today:</span>
                <span className="font-black text-rose-600 text-sm">
                  ₹{remainingDue.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>

          {/* Section 4: Counselor & Admission Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <div className="flex items-center justify-between h-5 mb-1.5">
                <label className="text-xs font-semibold text-slate-700 truncate">Assigned Counselor</label>
              </div>
              <select
                value={formData.counselor}
                onChange={(e) => setFormData({ ...formData, counselor: e.target.value })}
                className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {availableCounselors.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between h-5 mb-1.5">
                <label className="text-xs font-semibold text-slate-700 truncate">Admission Status</label>
              </div>
              <select
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                className="w-full h-10 px-3 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Admission Confirmed">Admission Confirmed</option>
                <option value="Fee Pending">Fee Pending</option>
                <option value="Application Submitted">Application Submitted</option>
              </select>
            </div>
          </div>

          {/* Footer Controls */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-slate-700 hover:bg-slate-100 font-semibold rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                (Number(netPayable || 0) > 0 &&
                  (formData.admissionFeePaid === '' ||
                    Number(formData.admissionFeePaid || 0) < Math.ceil(Number(netPayable || 0) * 0.3)))
              }
              className="flex items-center gap-1.5 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'Processing Admission...' : 'Confirm Admission & Auto-Generate ID'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(modalContent, document.body)
    : modalContent;
}
