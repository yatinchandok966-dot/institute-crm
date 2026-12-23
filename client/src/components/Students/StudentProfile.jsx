import React, { useState, useEffect } from "react";
import {
  ArrowLeft,
  UserRound,
  GraduationCap,
  BookOpen,
  Wallet,
  Phone,
  Mail,
  MapPin,
  Calendar,
  CreditCard,
  Clock,
  User,
  Building2,
  MessageSquare,
  ClipboardList,
  CheckCircle2,
  Pencil,
  UserMinus,
  History,
  PlusCircle,
  Award,
  Download,
  Share2,
  Loader2,
} from "lucide-react";
import EditStudentModal from "./EditStudentModal";
import DropCourseModal from "../DropCourseModal";
import { apiFetch } from "../../utils/api";
import { downloadCertificatePdf } from "../StudentCertificationsModule";

export default function StudentProfile({
  student: initialStudent,
  onBack,
  onOpenPayment,
  onUpdateStudent,
  onReEnrollStudent,
  onWithdrawalSuccess,
  currentUser = null,
  feeTransactions = [],
  financialAdjustments = [],
  courses = [],
  batches = [],
}) {
  const isDirector = (currentUser?.role || '').toLowerCase() === 'director';
  const isTrainer = (currentUser?.role || '').toLowerCase() === 'trainer';
  const canEdit = !isTrainer;
  const [activeSection, setActiveSection] = useState("Overview");
  const [student, setStudent] = useState(initialStudent);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [timelineData, setTimelineData] = useState({ enrollments: [], timeline: [] });
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState(null);
  const [dropModal, setDropModal] = useState({ open: false, record: null, mode: "drop" });
  const [statusUpdatingId, setStatusUpdatingId] = useState(null);

    const [certData, setCertData] = useState({
    student: null,
    certificates: [],
    requests: [],
    enrolledCourses: [],
  });
  const [certLoading, setCertLoading] = useState(false);
  const [certError, setCertError] = useState("");
  const [certFeedback, setCertFeedback] = useState(null);
  const [generatingCertFor, setGeneratingCertFor] = useState(null);

  useEffect(() => {
    setStudent(initialStudent);
  }, [initialStudent]);

  const loadTimeline = async (sid) => {
    if (!sid || !isDirector) return;
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      const res = await apiFetch(`/api/students/${sid}/timeline`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data.data) {
        setTimelineData({
          enrollments: Array.isArray(data.data.enrollments) ? data.data.enrollments : [],
          timeline: Array.isArray(data.data.timeline) ? data.data.timeline : [],
        });
      }
    } catch (err) {
      setTimelineError("Could not load student timeline.");
    } finally {
      setTimelineLoading(false);
    }
  };

  useEffect(() => {
    if (student?.id && isDirector) {
      loadTimeline(student.id);
    }
  }, [student?.id, isDirector]);

    const loadCertData = async (sid) => {
    if (!sid) return;
    setCertLoading(true);
    setCertError("");
    try {
      const res = await apiFetch(`/api/admin-certificates/students/${sid}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load certificates (HTTP ${res.status})`);
      }
      const d = json.data || {};
      setCertData({
        student: d.student || null,
        certificates: d.certificates || [],
        requests: d.requests || [],
        enrolledCourses: d.enrolledCourses || [],
      });
    } catch (err) {
      setCertError(err.message || "Unable to load certificates");
    } finally {
      setCertLoading(false);
    }
  };

  useEffect(() => {
    if (activeSection === "Certificates" && student?.id) {
      loadCertData(student.id);
    }
  }, [activeSection, student?.id]);

  if (!student) return null;

  const handleStudentSaved = async (updatedData) => {
    setStudent(updatedData);
    if (onUpdateStudent) {
      await onUpdateStudent(updatedData);
    }
  };

  // Helper for fields that may not exist yet
  const showValue = (value) => {
    return value !== undefined && value !== null && value !== "" ?
        value
      : "Not added";
  };

  const formatDob = (val) => {
    if (!val) return "Not added";
    try {
      const d = new Date(val);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
      }
    } catch {}
    return String(val).split("T")[0] || val;
  };

    const escapeHtml = (val) =>
    String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const openOngoingLetter = (course, stu) => {
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      alert("Please allow pop-ups to open the ongoing letter.");
      return;
    }
    const name = escapeHtml(stu?.name || "Student");
    const code = escapeHtml(stu?.studentCode || "");
    const courseName = escapeHtml(course?.courseName || "Course");
    const batchName = escapeHtml(course?.batchName || "—");
    const today = escapeHtml(
      new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    );
    win.document.write(`
      <!doctype html><html><head><meta charset="utf-8" />
      <title>Ongoing Course Letter</title>
      <style>
        @page { size: A4; margin: 18mm; }
        body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; padding: 24px; }
        .head { text-align: center; border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 24px; }
        .brand { font-size: 12px; font-weight: 800; letter-spacing: 3px; text-transform: uppercase; color: #4f46e5; }
        .title { font-size: 22px; font-weight: 800; margin-top: 6px; }
        .meta { font-size: 12px; color: #64748b; margin-top: 4px; }
        .body { font-size: 14px; line-height: 1.8; }
        .sig { margin-top: 60px; text-align: right; }
        .sig-line { width: 200px; border-top: 1.5px solid #334155; margin-left: auto; margin-bottom: 6px; }
        @media print { body { padding: 0; } }
      </style></head><body>
        <div class="head">
          <div class="brand">EduPulse Academy</div>
          <div class="title">Course Ongoing / Bonafide Certificate</div>
          <div class="meta">Date: ${today}</div>
        </div>
        <div class="body">
          <p>This is to certify that <strong>${name}</strong>${code ? ` (Student ID: ${code})` : ""} is currently enrolled and actively pursuing the course <strong>${courseName}</strong>${batchName !== "—" ? ` in batch <strong>${batchName}</strong>` : ""} at EduPulse Academy.</p>
          <p>The course is currently ongoing as on ${today}. This letter is issued upon request for bonafide / ongoing-course purposes.</p>
        </div>
        <div class="sig">
          <div class="sig-line"></div>
          <div style="font-weight:700;font-size:13px;">Authorized Signatory</div>
          <div style="font-size:11px;color:#64748b;">EduPulse Administration</div>
        </div>
        <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
      </body></html>
    `);
    win.document.close();
  };

  const shareCertificateDetails = (cert, stu) => {
    const text =
      `Certificate: ${cert.certificateType || "Course Completion"}\n` +
      `Course: ${cert.courseName || ""}\n` +
      `Student: ${stu?.name || ""}\n` +
      `Certificate ID: ${cert.certificateCode || ""}\n` +
      `Issued: ${cert.issueDate || ""}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      navigator.share({ title: "EduPulse Certificate", text }).catch(() => {});
    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(
        () => alert("Certificate details copied to clipboard."),
        () => alert(text)
      );
    } else {
      alert(text);
    }
  };

  // Student financial information
  const totalFee = Number(student.feeTotal || 0);
  const paidFee = Number(student.feePaid || 0);
  const pendingFee = Number(student.feeDue ?? Math.max(0, totalFee - paidFee));

  const paymentPercentage =
    totalFee > 0 ? Math.min(100, (paidFee / totalFee) * 100) : 0;

  const formatCurrency = (amount) =>
    `₹${Number(amount).toLocaleString("en-IN")}`;

  // Support multiple enrolments from timeline API, with fallback to student props
  const enrolments =
    timelineData.enrollments?.length ? timelineData.enrollments
    : student.enrollments?.length ? student.enrollments
    : student.course ?
      [
        {
          id: student.enrollmentId || null,
          course_name: student.course,
          batch_name: student.batch,
          trainer: student.trainer,
          enrollment_date: student.enrollmentDate || student.date,
          total_fee: student.feeTotal,
          paid_fee: student.feePaid,
          due_fee: student.feeDue,
          lifecycle_status: student.lifecycleStatus || student.status || "Active",
          withdrawal_approval_status: student.withdrawalApprovalStatus || null,
          withdrawal_date: student.withdrawalDate || null,
          withdrawal_reason: student.withdrawalReason || null,
          withdrawal_remarks: student.withdrawalRemarks || null,
          refund_amount: student.refundAmount || 0,
          fee_waiver_amount: student.feeWaiverAmount || 0,
          policy_adjusted_due: student.policyAdjustedDue ?? null,
        },
      ]
    : [];

  const handleLifecycleChange = async (enrId, nextStatus) => {
    if (!enrId) return;
    setStatusUpdatingId(enrId);
    try {
      const res = await apiFetch(`/api/enrollments/${enrId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lifecycleStatus: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        await loadTimeline(student.id);
        if (onWithdrawalSuccess) await onWithdrawalSuccess();
      }
    } finally {
      setStatusUpdatingId(null);
    }
  };

    const handleGenerateCertificate = async (course) => {
    setCertFeedback(null);
    if (!course?.enrollmentId) {
      setCertFeedback({ type: "error", message: "Enrollment record not found for this course." });
      return;
    }
    try {
      setGeneratingCertFor(course.enrollmentId);
      const res = await apiFetch(`/api/admin-certificates/students/${student.id}/generate`, {
        method: "POST",
        body: JSON.stringify({ enrollmentId: course.enrollmentId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Failed to generate certificate");
      }
      setCertFeedback({ type: "success", message: "Certificate issued successfully." });
      await loadCertData(student.id);
      if (onWithdrawalSuccess) await onWithdrawalSuccess();
    } catch (err) {
      setCertFeedback({ type: "error", message: err.message || "Generation failed" });
    } finally {
      setGeneratingCertFor(null);
    }
  };

  const sections = [
    { name: "Overview", icon: UserRound },
    { name: "Personal", icon: User },
    { name: "Education", icon: GraduationCap },
    { name: "Enrolments", icon: BookOpen },
    ...(!isTrainer ? [{ name: "Financial", icon: Wallet }] : []),
    ...(isDirector ? [{ name: "Activity", icon: MessageSquare }] : []),
    ...(!isTrainer ? [{ name: "Certificates", icon: Award }] : []),
  ];

  const DetailItem = ({ label, value, icon: Icon }) => (
    <div className="flex items-start gap-3 py-3">
      {Icon && (
        <div className="p-2 rounded-lg bg-slate-50 text-slate-500">
          <Icon className="w-4 h-4" />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-[11px] text-slate-400 font-semibold uppercase tracking-wide">
          {label}
        </p>
        <p className="text-sm font-semibold text-slate-800 mt-1 break-words">
          {showValue(value)}
        </p>
      </div>
    </div>
  );

  const SectionCard = ({ title, children, onEdit }) => (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
      <div className="flex justify-between items-center mb-3">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        {onEdit && (
          <button
            onClick={onEdit}
            className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>
        )}
      </div>
      {children}
    </div>
  );

  const statusStyles = {
    Active: "bg-emerald-100 text-emerald-700",
    Completed: "bg-blue-100 text-blue-700",
    "On Hold": "bg-amber-100 text-amber-700",
    Dropped: "bg-rose-100 text-rose-700",
    Transferred: "bg-sky-100 text-sky-700",
  };

  const studentStatus = student.lifecycleStatus || student.enrollmentStatus || student.status || "Active";

  const renderOverview = () => (
    <div className="space-y-5">
      {/* Summary Cards (hidden for trainers — no fee/finance access) */}
      {!isTrainer && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex justify-between items-center">
              <p className="text-xs text-slate-500 font-semibold">Total Fees</p>
              <Wallet className="w-4 h-4 text-indigo-500" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 mt-3">
              {formatCurrency(totalFee)}
            </h3>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex justify-between items-center">
              <p className="text-xs text-slate-500 font-semibold">Amount Paid</p>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            </div>
            <h3 className="text-xl font-bold text-emerald-700 mt-3">
              {formatCurrency(paidFee)}
            </h3>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex justify-between items-center">
              <p className="text-xs text-slate-500 font-semibold">Pending Fees</p>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <h3 className="text-xl font-bold text-amber-700 mt-3">
              {formatCurrency(pendingFee)}
            </h3>
          </div>
        </div>
      )}

      {/* Profile Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SectionCard
          title="Personal Information"
          onEdit={canEdit ? () => setIsEditModalOpen(true) : undefined}
        >
          <DetailItem label="Full Name" value={student.name} icon={User} />
          <DetailItem label="Email Address" value={student.email} icon={Mail} />
          <DetailItem label="Phone Number" value={student.phone} icon={Phone} />
          <DetailItem
            label="Date of Birth"
            value={formatDob(student.dob || student.dateOfBirth)}
            icon={Calendar}
          />
          <DetailItem label="Gender" value={student.gender} icon={UserRound} />
          <DetailItem label="Address" value={student.address} icon={MapPin} />
        </SectionCard>

        <SectionCard
          title="Education Information"
          onEdit={canEdit ? () => setIsEditModalOpen(true) : undefined}
        >
          <DetailItem
            label="Qualification"
            value={student.qualification}
            icon={GraduationCap}
          />
          <DetailItem
            label="College / Institution"
            value={student.college}
            icon={Building2}
          />
          <DetailItem
            label="Passing Year"
            value={student.passingYear}
            icon={Calendar}
          />
          <DetailItem
            label="Guardian Name"
            value={student.guardian}
            icon={User}
          />
          <DetailItem
            label="Guardian Phone"
            value={student.guardianPhone}
            icon={Phone}
          />
        </SectionCard>
      </div>

      {/* Course Summary */}
      <SectionCard title="Course Enrolments">
        {enrolments.length > 0 ?
          <div className="space-y-3">
            {enrolments.map((item, index) => (
              <div
                key={item.id || index}
                className="border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    {showValue(item.course_name || item.course || item.courseName)}
                  </h4>
                  <p className="text-xs text-slate-500 mt-1">
                    {showValue(item.batch_name || item.batch || item.batchName)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Trainer: {showValue(item.trainer || item.instructor)}
                  </p>
                </div>

                <span className="text-xs font-bold px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 w-fit">
                  {showValue(item.lifecycle_status || item.status)}
                </span>
              </div>
            ))}
          </div>
        : <p className="text-sm text-slate-400 py-4">
            No course enrolments available.
          </p>
        }
      </SectionCard>

      {/* Fee Progress (hidden for trainers) */}
      {!isTrainer && (
        <SectionCard title="Fee Payment Progress">
          <div className="flex justify-between text-xs font-semibold mb-2">
            <span className="text-slate-600">Payment completion</span>
            <span className="text-indigo-700">
              {Math.round(paymentPercentage)}%
            </span>
          </div>

          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full transition-all"
              style={{ width: `${paymentPercentage}%` }}
            />
          </div>

          <div className="flex justify-between text-xs mt-3">
            <span className="text-emerald-700 font-semibold">
              Paid: {formatCurrency(paidFee)}
            </span>
            <span className="text-amber-700 font-semibold">
              Due: {formatCurrency(pendingFee)}
            </span>
          </div>
        </SectionCard>
      )}
    </div>
  );

  const renderPersonal = () => (
    <SectionCard
      title="Personal Information"
      onEdit={canEdit ? () => setIsEditModalOpen(true) : undefined}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
        <DetailItem label="Student Name" value={student.name} />
        <DetailItem label="Student ID" value={student.studentId} />
        <DetailItem label="Admission Number" value={student.admissionNo} />
        <DetailItem
          label="Date of Birth"
          value={formatDob(student.dob || student.dateOfBirth)}
        />
        <DetailItem label="Gender" value={student.gender} />
        <DetailItem label="Phone" value={student.phone} />
        <DetailItem label="Email" value={student.email} />
        <DetailItem label="Address" value={student.address} />
        <DetailItem label="Guardian" value={student.guardian} />
        <DetailItem label="Guardian Phone" value={student.guardianPhone} />
      </div>
    </SectionCard>
  );

  const renderEducation = () => (
    <SectionCard
      title="Education Information"
      onEdit={canEdit ? () => setIsEditModalOpen(true) : undefined}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
        <DetailItem label="Qualification" value={student.qualification} />
        <DetailItem label="College / Institution" value={student.college} />
        <DetailItem label="Passing Year" value={student.passingYear} />
        <DetailItem label="Guardian Name" value={student.guardian} />
        <DetailItem label="Guardian Phone" value={student.guardianPhone} />
      </div>
    </SectionCard>
  );

  const renderEnrolments = () => (
    <SectionCard title="Enrollment History & Lifecycle">
      {canEdit && onReEnrollStudent && (
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            onClick={() => onReEnrollStudent(student)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Re-enroll in Another Course</span>
          </button>
        </div>
      )}
      {enrolments.length > 0 ?
        <div className="space-y-4">
          {enrolments.map((item, index) => {
            const lc = item.lifecycle_status || item.lifecycleStatus || item.status || "Active";
            const approval = item.withdrawal_approval_status || item.withdrawalApprovalStatus || null;
            const enrId = item.id;
            const total = item.total_fee ?? item.totalFee;
            const paid = item.paid_fee ?? item.paidFee;
            const due = item.due_fee ?? item.dueFee;

            return (
              <div
                key={enrId || index}
                className="border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap justify-between items-start gap-3">
                  <div>
                    <h4 className="font-bold text-slate-900">
                      {showValue(item.course_name || item.course || item.courseName)}
                    </h4>
                    <p className="text-xs text-slate-500 mt-1">
                      Batch: {showValue(item.batch_name || item.batch || item.batchName)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-bold rounded-full px-3 py-1 ${statusStyles[lc] || "bg-slate-100 text-slate-700"}`}>
                      {lc}
                    </span>
                  </div>
                </div>

                <div className={`grid grid-cols-1 ${isTrainer ? 'sm:grid-cols-2' : 'sm:grid-cols-4'} gap-3`}>
                  <DetailItem label="Enrolment Date" value={formatDob(item.enrollment_date || item.enrollmentDate)} />
                  {isTrainer && (
                    <DetailItem label="Trainer" value={item.trainer || item.instructor} />
                  )}
                  {!isTrainer && (
                    <>
                      <DetailItem label="Original Fee" value={total != null ? formatCurrency(total) : null} />
                      <DetailItem label="Paid Fee" value={paid != null ? formatCurrency(paid) : null} />
                      <DetailItem label="Current Due" value={due != null ? formatCurrency(due) : null} />
                    </>
                  )}
                </div>

                {isDirector && enrId && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    {lc !== "Dropped" && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-slate-500">Status:</span>
                        <select
                          disabled={statusUpdatingId === enrId}
                          value={lc}
                          onChange={(e) => handleLifecycleChange(enrId, e.target.value)}
                          className="text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-slate-800"
                        >
                          <option value="Active">Active</option>
                          <option value="On Hold">On Hold</option>
                          <option value="Transferred">Transferred</option>
                          <option value="Completed">Completed</option>
                        </select>
                      </div>
                    )}

                    <div className="flex items-center gap-2 ml-auto">
                      {lc !== "Dropped" && (
                        <button
                          type="button"
                          onClick={() => setDropModal({
                            open: true,
                            mode: "drop",
                            record: {
                              ...item,
                              enrollmentId: enrId,
                              studentName: student.name,
                              course: item.course_name || item.course,
                              batch: item.batch_name || item.batch,
                            },
                          })}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          <span>Drop Course</span>
                        </button>
                      )}
                      {lc === "Dropped" && (
                        <button
                          type="button"
                          onClick={() => setDropModal({
                            open: true,
                            mode: "history",
                            record: {
                              ...item,
                              enrollmentId: enrId,
                              studentName: student.name,
                              course: item.course_name || item.course,
                              batch: item.batch_name || item.batch,
                            },
                          })}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Dropout History</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      : <p className="text-sm text-slate-400 py-4">No enrolments found.</p>}
    </SectionCard>
  );

  const studentPayments = (feeTransactions || []).filter(
    (tx) =>
      (student.studentId && tx.studentId && tx.studentId.toLowerCase() === student.studentId.toLowerCase()) ||
      (student.name && tx.studentName && tx.studentName.trim().toLowerCase() === student.name.trim().toLowerCase())
  );

  const studentAdjustments = (financialAdjustments || []).filter(
    (adj) =>
      (student.studentId && adj.studentId && adj.studentId.toLowerCase() === student.studentId.toLowerCase()) ||
      (student.id && adj.studentNumericId === student.id)
  );

  const renderFinancial = () => (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SectionCard title="Total Fees">
          <h2 className="text-xl font-bold">{formatCurrency(totalFee)}</h2>
        </SectionCard>
        <SectionCard title="Paid Amount">
          <h2 className="text-xl font-bold text-emerald-700">
            {formatCurrency(paidFee)}
          </h2>
        </SectionCard>
        <SectionCard title="Pending Amount">
          <h2 className="text-xl font-bold text-amber-700">
            {formatCurrency(pendingFee)}
          </h2>
        </SectionCard>
      </div>

      <SectionCard title="Payment Summary">
        <div className="flex justify-between text-xs mb-2">
          <span className="text-slate-500">Payment completion</span>
          <strong>{Math.round(paymentPercentage)}%</strong>
        </div>
        <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-indigo-600 rounded-full"
            style={{ width: `${paymentPercentage}%` }}
          />
        </div>

        <div className="mt-5 flex flex-wrap justify-between gap-3">
          <span className="text-sm text-slate-600">
            Fee Status: <strong>{showValue(student.feeStatus)}</strong>
          </span>

          {onOpenPayment && (
            <button
              onClick={onOpenPayment}
              className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-xs font-bold"
            >
              <CreditCard className="w-4 h-4" />
              Record Payment
            </button>
          )}
        </div>
      </SectionCard>

      <SectionCard title="Financial History (Payments & Cancelled Dues)">
        <div className="space-y-3">
          {studentPayments.length === 0 && studentAdjustments.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No financial transactions recorded yet.</p>
          ) : (
            <>
              {studentPayments.map((tx) => (
                <div key={`pay-${tx.id}`} className="p-3 rounded-lg border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-emerald-700">PAYMENT</span>
                    <span className="font-mono text-slate-500 ml-2">{tx.receiptNo}</span>
                    <p className="text-[11px] text-slate-500 mt-0.5">{tx.course} • {tx.mode}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-slate-900">{formatCurrency(tx.amount)}</p>
                    <p className="text-[10px] text-slate-400">{formatDob(tx.date)}</p>
                  </div>
                </div>
              ))}
              {isDirector && studentAdjustments.map((adj) => (
                <div key={`adj-${adj.id}`} className="p-3 rounded-lg border border-amber-200 bg-amber-50/40 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-amber-800">{adj.entryType}</span>
                    <span className="font-mono text-slate-500 ml-2">{adj.referenceNo}</span>
                    <p className="text-[11px] text-slate-600 mt-0.5">{adj.reason || adj.course}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-slate-900">{formatCurrency(adj.amount)}</p>
                    <p className="text-[10px] text-slate-400">Due: {formatCurrency(adj.adjustedDue)}</p>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </SectionCard>
    </div>
  );

  const renderActivity = () => (
    <SectionCard title="Student Activity Timeline">
      {timelineLoading ? (
        <p className="text-xs text-slate-400 py-6 text-center">Loading activity timeline...</p>
      ) : timelineError ? (
        <p className="text-xs text-rose-600 py-6 text-center">{timelineError}</p>
      ) : timelineData.timeline.length === 0 ? (
        <div className="text-center py-10">
          <ClipboardList className="w-10 h-10 mx-auto text-slate-300" />
          <h3 className="font-bold text-sm text-slate-700 mt-3">No Activity Yet</h3>
          <p className="text-xs text-slate-400 mt-1">Enrollment, payment, and withdrawal events will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {timelineData.timeline.map((ev) => (
            <div key={ev.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">{ev.title}</p>
                {ev.description && (
                  <p className="text-[11px] text-slate-600 mt-0.5 break-words">{ev.description}</p>
                )}
                <p className="text-[10px] text-slate-400 mt-1">By {ev.actor || "System"}</p>
              </div>
              <span className="text-[10px] font-mono text-slate-500 shrink-0">
                {ev.timestamp ? new Date(ev.timestamp).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "-"}
              </span>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );

    const renderCertificates = () => {
    const stu = certData.student || {
      name: student.name,
      studentCode: student.studentId,
    };

    return (
      <SectionCard title="Course Certificates">
        {certFeedback && (
          <div
            className={`mb-3 p-3 rounded-xl border text-xs ${
              certFeedback.type === "error"
                ? "bg-rose-50 border-rose-200 text-rose-700"
                : "bg-emerald-50 border-emerald-200 text-emerald-700"
            }`}
          >
            {certFeedback.message}
          </div>
        )}
        {certError && (
          <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {certError}
          </div>
        )}

        {certLoading ? (
          <p className="text-xs text-slate-400 py-6 text-center">Loading certificates...</p>
        ) : certData.enrolledCourses.length === 0 ? (
          <p className="text-sm text-slate-400 py-4">No course enrolments available.</p>
        ) : (
          <div className="space-y-3">
            {certData.enrolledCourses.map((course) => {
              const cert =
                course.issuedCertificate ||
                certData.certificates.find(
                  (c) =>
                    String(c.enrollmentId) === String(course.enrollmentId) &&
                    c.status === "Issued"
                );

              const pending =
                course.hasPendingRequest ||
                certData.requests.some(
                  (r) =>
                    String(r.enrollmentId) === String(course.enrollmentId) &&
                    r.status === "Pending"
                );

              const canGenerate = !cert;
              const isCompleted = course.isCompleted;

              return (
                <div
                  key={course.enrollmentId || course.courseId}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {course.courseName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      Batch: {course.batchName || "Not assigned"} • Status:{" "}
                      {course.enrollmentStatus}
                    </p>
                    {cert && (
                      <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                        Certificate: {cert.certificateCode} • Issued{" "}
                        {formatDob(cert.issueDate)}
                      </p>
                    )}
                    {!cert && !pending && !isCompleted && course.requestOpensAt && (
                      <p className="text-[11px] text-amber-700 mt-1">
                        Completion certificate request opens on {course.requestOpensAt} (1 week before completion).
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {cert && (
                      <>
                        <button
                          type="button"
                          onClick={() => downloadCertificatePdf(cert, stu)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => shareCertificateDetails(cert, stu)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          Share
                        </button>
                      </>
                    )}

                    {!cert && pending && (
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        Pending Approval
                      </span>
                    )}

                    {canGenerate && (
                      <button
                        type="button"
                        onClick={() => handleGenerateCertificate(course)}
                        disabled={generatingCertFor === course.enrollmentId}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
                      >
                        {generatingCertFor === course.enrollmentId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Award className="w-3.5 h-3.5" />
                        )}
                        {pending ? "Approve & Issue" : "Generate Certificate"}
                      </button>
                    )}

                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={() => openOngoingLetter(course, stu)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Ongoing Letter
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    );
  };

  const renderSection = () => {
    switch (activeSection) {
      case "Personal":
        return renderPersonal();
      case "Education":
        return renderEducation();
      case "Enrolments":
        return renderEnrolments();
      case "Financial":
        return isTrainer ? renderOverview() : renderFinancial();
      case "Activity":
        return renderActivity();
      case "Certificates":
        return renderCertificates();
      default:
        return renderOverview();
    }
  };

  return (
    <div className="p-5 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Back Button */}
      <button
        onClick={onBack}
        className="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-indigo-600 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Students
      </button>

      {/* Student Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 md:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-indigo-50 text-indigo-700 rounded-xl flex items-center justify-center">
              <GraduationCap className="w-7 h-7" />
            </div>

            <div>
              <h1 className="text-xl md:text-2xl font-bold text-slate-900">
                {student.name}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {showValue(student.studentId)} · Admission:{" "}
                {showValue(student.admissionNo)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {showValue(student.course)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-bold ${statusStyles[studentStatus] || "bg-slate-100 text-slate-600"}`}
            >
              {studentStatus}
            </span>

            {isTrainer ? (
              <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                Read-Only View
              </span>
            ) : (
              <button
                onClick={() => setIsEditModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all cursor-pointer"
                title="Edit Student Profile"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Details</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex gap-1 overflow-x-auto">
        {sections.map((section) => {
          const Icon = section.icon;

          return (
            <button
              key={section.name}
              onClick={() => setActiveSection(section.name)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                activeSection === section.name ?
                  "bg-indigo-600 text-white"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className="w-4 h-4" />
              {section.name}
            </button>
          );
        })}
      </div>

      {/* Selected Section */}
      {renderSection()}

      {/* Edit Student Modal (admin/counselor only) */}
      {canEdit && (
        <EditStudentModal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          student={student}
          onSave={handleStudentSaved}
          courses={courses}
          batches={batches}
        />
      )}

      {isDirector && (
        <DropCourseModal
          isOpen={dropModal.open}
          onClose={() => setDropModal({ open: false, record: null, mode: "drop" })}
          record={dropModal.record}
          mode={dropModal.mode}
          currentUser={currentUser}
          onSuccess={async () => {
            await loadTimeline(student.id);
            if (onWithdrawalSuccess) await onWithdrawalSuccess();
          }}
        />
      )}
    </div>
  );
}
