import React, { useState, useRef, useEffect } from 'react';
import { GraduationCap, Search, Mail, CreditCard, Pencil, Trash2, AlertTriangle, X, Calendar, ChevronDown } from 'lucide-react';


export default function StudentsModule({
  students = [],
  courses = [],
  admissions = [],
  userRole = 'director',
  onOpenPayment,
  onOpenStudentProfile, // Change By Deepak 
  onEditStudent,
  onDeleteStudent,
}) {
  const isTrainer = userRole === 'trainer';
  const [searchQuery, setSearchQuery] = useState("");
  const [feeFilter, setFeeFilter] = useState("All");
  const [dateFilterMode, setDateFilterMode] = useState("all"); // 'all' | 'specific' | 'range'
  const [specificDate, setSpecificDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [isDatePopoverOpen, setIsDatePopoverOpen] = useState(false);
  const [isFeePopoverOpen, setIsFeePopoverOpen] = useState(false);
  const [studentToDelete, setStudentToDelete] = useState(null);
  const datePopoverRef = useRef(null);
  const feePopoverRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (datePopoverRef.current && !datePopoverRef.current.contains(e.target)) {
        setIsDatePopoverOpen(false);
      }
      if (feePopoverRef.current && !feePopoverRef.current.contains(e.target)) {
        setIsFeePopoverOpen(false);
      }
    };
    if (isDatePopoverOpen || isFeePopoverOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isDatePopoverOpen, isFeePopoverOpen]);

  const hasActiveDateFilter =
    (dateFilterMode === "specific" && Boolean(specificDate)) ||
    (dateFilterMode === "range" && Boolean(startDate || endDate));

  const getEffectiveFeeStatus = (student) => {
    if (student.feeStatus === "Paid" || student.feeStatus === "Partial") {
      return student.feeStatus;
    }
    return "Overdue";
  };

  const normalizeStudentDate = (rawDate) => {
    if (!rawDate) return "";
    return String(rawDate).split("T")[0];
  };

  const getStudentDate = (student) => {
    if (!student) return "";
    if (student.date) return student.date;
    if (student.admissionDate) return student.admissionDate;
    if (student.admission_date) return student.admission_date;
    if (student.enrollmentDate) return student.enrollmentDate;
    if (student.enrollment_date) return student.enrollment_date;
    if (student.createdAt) return student.createdAt;
    if (student.created_at) return student.created_at;

    if (Array.isArray(admissions) && admissions.length > 0) {
      const match = admissions.find((a) => {
        if (
          student.admissionNo &&
          (a.admissionNo === student.admissionNo || a.admission_no === student.admissionNo)
        ) {
          return true;
        }
        const sPhone = String(student.phone || "").replace(/\D/g, "").slice(-10);
        const aPhone = String(a.phone || "").replace(/\D/g, "").slice(-10);
        return Boolean(sPhone && aPhone && sPhone === aPhone);
      });
      if (match) {
        return match.admissionDate || match.admission_date || match.createdAt || match.created_at || "";
      }
    }
    return "";
  };

  const formatDisplayDate = (rawDate) => {
    const clean = normalizeStudentDate(rawDate);
    if (!clean) return "â€”";
    const parsed = new Date(`${clean}T00:00:00`);
    if (isNaN(parsed.getTime())) return clean;
    return parsed.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const filteredStudents = students.filter((s) => {
    const matchesSearch =
      (s.name && s.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.studentId &&
        s.studentId.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.admissionNo &&
        s.admissionNo.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.course &&
        s.course.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (s.phone && s.phone.includes(searchQuery));
    const matchesFee = feeFilter === "All" || getEffectiveFeeStatus(s) === feeFilter;

    const studentDate = normalizeStudentDate(getStudentDate(s));
    let matchesDate = true;
    if (dateFilterMode === "specific" && specificDate) {
      matchesDate = studentDate === specificDate;
    } else if (dateFilterMode === "range") {
      if (startDate && endDate) {
        matchesDate = Boolean(studentDate && studentDate >= startDate && studentDate <= endDate);
      } else if (startDate) {
        matchesDate = Boolean(studentDate && studentDate >= startDate);
      } else if (endDate) {
        matchesDate = Boolean(studentDate && studentDate <= endDate);
      }
    }

    return matchesSearch && matchesFee && matchesDate;
  });

  const getFeeBadge = (status, due = 0) => {
    switch (status) {
      case "Paid":
        return (
          <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
            Paid in Full
          </span>
        );
      case "Partial":
        return (
          <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
            Due: ₹{Number(due).toLocaleString('en-IN')}
          </span>
        );
      case "Overdue":
      default:
        return (
          <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
            Overdue: ₹{Number(due).toLocaleString('en-IN')}
          </span>
        );
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Students Directory
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
              {students.length} Enrolled
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isTrainer
              ? 'Academic student directory with admission numbers, roll IDs, and batch allocations.'
              : 'Official student directory with admission numbers, roll IDs, batch allocations, guardian contacts, and fee status.'}
          </p>
        </div>

        {!isTrainer && (
          <button
            onClick={onOpenPayment}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
          >
            <CreditCard className="w-4 h-4" />
            <span>Record Fee Payment</span>
          </button>
        )}
      </div>

      {/* Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by student name, roll ID, admission #, phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Right Side Filters: Fee Status Popover + Date Popover */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Fee Status Button & Popover Box */}
          {!isTrainer && (
          <div className="relative" ref={feePopoverRef}>
            <button
              type="button"
              onClick={() => {
                setIsFeePopoverOpen((prev) => !prev);
                setIsDatePopoverOpen(false);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold border transition-colors ${
                feeFilter !== "All" || isFeePopoverOpen
                  ? "bg-indigo-50 text-indigo-700 border-indigo-300"
                  : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70"
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>{feeFilter === "All" ? "Fee Status" : `Fee Status: ${feeFilter}`}</span>
              {feeFilter !== "All" && (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
              )}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isFeePopoverOpen ? "rotate-180" : ""}`} />
            </button>

            {isFeePopoverOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-white rounded-xl border border-slate-200 shadow-xl p-3 z-30 space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-indigo-600" />
                    Fee Status
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFeePopoverOpen(false)}
                    className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                    aria-label="Close fee status filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-col gap-1">
                  {["All", "Paid", "Partial", "Overdue"].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setFeeFilter(st);
                        setIsFeePopoverOpen(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        feeFilter === st
                          ? "bg-indigo-600 text-white"
                          : "text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          )}

          {/* Date Button & Popover Box */}
          <div className="relative" ref={datePopoverRef}>
            <button
              type="button"
              onClick={() => {
                setIsDatePopoverOpen((prev) => !prev);
                setIsFeePopoverOpen(false);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold border transition-colors ${
                hasActiveDateFilter || isDatePopoverOpen
                  ? "bg-indigo-50 text-indigo-700 border-indigo-300"
                  : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70"
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Date</span>
              {hasActiveDateFilter && (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
              )}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isDatePopoverOpen ? "rotate-180" : ""}`} />
            </button>

            {isDatePopoverOpen && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-xl border border-slate-200 shadow-xl p-4 z-30 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    Filter by Date
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsDatePopoverOpen(false)}
                    className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                    aria-label="Close date filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Mode Selector */}
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
                  {[
                    { id: "all", label: "All" },
                    { id: "specific", label: "Specific" },
                    { id: "range", label: "Range" },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setDateFilterMode(mode.id)}
                      className={`py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        dateFilterMode === mode.id
                          ? "bg-white text-indigo-700 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {dateFilterMode === "specific" && (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Select Date
                    </label>
                    <input
                      type="date"
                      value={specificDate}
                      onChange={(e) => setSpecificDate(e.target.value)}
                      aria-label="Specific student date"
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                )}

                {dateFilterMode === "range" && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-600">
                        From Date
                      </label>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        aria-label="Start date"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-600">
                        To Date
                      </label>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        aria-label="End date"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setDateFilterMode("all");
                      setSpecificDate("");
                      setStartDate("");
                      setEndDate("");
                    }}
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDatePopoverOpen(false)}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-md transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">

          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Student Name & ID</th>
                <th className="px-4 py-3">Admission #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Course & Batch</th>
                <th className="px-4 py-3">Email</th>
                {!isTrainer && <th className="px-4 py-3">Total Fee</th>}
                {!isTrainer && <th className="px-4 py-3">Fee Status</th>}
                {!isTrainer && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>


            <tbody className="divide-y divide-slate-100 font-medium">
              {filteredStudents.length === 0 ?
                <tr>
                  <td colSpan={isTrainer ? 5 : 8} className="py-12 text-center text-slate-400">
                    <GraduationCap className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-600">
                      No students enrolled yet
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Students will appear here once admitted from the
                      Admissions Pipeline
                    </p>
                  </td>
                </tr>
              : filteredStudents.map((student) => (
                  <tr
                    key={student.id}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <button
                        onClick={() => onOpenStudentProfile && onOpenStudentProfile(student)}
                        className="font-bold text-slate-900 text-sm hover:text-indigo-600 hover:underline text-left transition-colors cursor-pointer"
                      >
                        {student.name}
                      </button>
                      <div className="text-[11px] text-indigo-700 font-mono font-semibold">
                        {student.studentId}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-800">
                      {student.admissionNo || "â€”"}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {formatDisplayDate(getStudentDate(student))}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">
                        {student.course}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {student.batch}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-700 flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate max-w-[200px]" title={student.email || ''}>
                          {student.email || "—"}
                        </span>
                      </div>
                    </td>
                    {!isTrainer && (
                      <>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900">
                        ₹{(
                          Number(student.feeTotal) > 0
                            ? Number(student.feeTotal)
                            : Number(
                                (courses || []).find(
                                  (c) =>
                                    c.name &&
                                    student.course &&
                                    c.name.trim().toLowerCase() === student.course.trim().toLowerCase()
                                )?.fee || 0
                              )
                        ).toLocaleString('en-IN')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {getFeeBadge(student.feeStatus, student.feeDue)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => onEditStudent ? onEditStudent(student) : (onOpenStudentProfile && onOpenStudentProfile(student))}
                          className="p-1.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 transition-colors cursor-pointer"
                          title="Edit Student Details"
                          aria-label="Edit Student Details"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setStudentToDelete(student)}
                          className="p-1.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                          title="Delete Student"
                          aria-label="Delete Student"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                      </>
                    )}
                  </tr>
                ))
              }
            </tbody>

            
          </table>


        </div>
      </div>

      {/* Delete Student Confirmation Modal */}
      {studentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 bg-rose-50 border-b border-rose-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-rose-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-sm">Delete Student Record</h3>
              </div>
              <button
                onClick={() => setStudentToDelete(null)}
                className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3">
              <p className="text-sm text-slate-700">
                Are you sure you want to permanently delete{' '}
                <span className="font-bold text-slate-900">{studentToDelete.name}</span>{' '}
                <span className="font-mono text-xs text-slate-500">({studentToDelete.studentId})</span>?
              </p>
              <p className="text-xs text-slate-500">
                This will remove the student and their enrollment records from the database. This action cannot be undone.
              </p>
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                onClick={() => setStudentToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (onDeleteStudent) onDeleteStudent(studentToDelete);
                  setStudentToDelete(null);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors cursor-pointer"
              >
                Delete Student
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
