import React, { useState, useEffect, useCallback } from 'react';
import {
  Award,
  Download,
  Send,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  XCircle,
  FileText,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const STATUS_BADGES = {
  Issued: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Revoked: 'bg-rose-50 text-rose-700 border-rose-200',
  Pending: 'bg-amber-50 text-amber-700 border-amber-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

const CERTIFICATE_TYPES = [
  'Course Completion',
  'Excellence / Merit',
  'Internship / Project',
  'Participation',
];

function formatDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return Number.isNaN(dt.getTime())
    ? String(d)
    : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function downloadCertificatePdf(cert, student) {
  const win = window.open('', '_blank', 'width=1050,height=740');
  if (!win) {
    alert('Please allow pop-ups to download or print your certificate.');
    return;
  }

  const studentName = escapeHtml(student?.name || 'Student');
  const studentCode = escapeHtml(student?.studentCode || '');
  const courseName = escapeHtml(cert.courseName || 'Course');
  const certType = escapeHtml(cert.certificateType || 'Course Completion');
  const certCode = escapeHtml(cert.certificateCode || '');
  const issueDate = escapeHtml(formatDate(cert.issueDate));
  const issuedBy = escapeHtml(cert.issuedByName || 'EduPulse Administration');

  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Certificate - ${certCode}</title>
        <style>
          @page { size: landscape; margin: 12mm; }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 24px;
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
            background: #f8fafc;
            color: #0f172a;
            display: flex;
            justify-content: center;
            align-items: center;
            min-height: 100vh;
          }
          .cert-frame {
            width: 960px;
            background: #ffffff;
            border: 10px solid #4f46e5;
            padding: 14px;
            box-shadow: 0 12px 30px rgba(15, 23, 42, 0.08);
          }
          .cert-inner {
            border: 2px solid #c7d2fe;
            padding: 44px 52px;
            text-align: center;
            position: relative;
          }
          .brand {
            font-size: 13px;
            font-weight: 800;
            letter-spacing: 3px;
            text-transform: uppercase;
            color: #4f46e5;
            margin-bottom: 10px;
          }
          .title {
            font-size: 36px;
            font-weight: 800;
            color: #0f172a;
            margin: 0;
            letter-spacing: 0.5px;
          }
          .subtitle {
            font-size: 14px;
            font-weight: 600;
            color: #64748b;
            text-transform: uppercase;
            letter-spacing: 2px;
            margin-top: 6px;
          }
          .presented {
            margin-top: 28px;
            font-size: 14px;
            color: #475569;
          }
          .student-name {
            font-size: 32px;
            font-weight: 800;
            color: #1e1b4b;
            margin: 10px 0 4px;
            border-bottom: 2px solid #e2e8f0;
            display: inline-block;
            padding: 0 28px 6px;
          }
          .student-id {
            font-size: 12px;
            color: #64748b;
            margin-bottom: 20px;
          }
          .body-text {
            font-size: 15px;
            color: #334155;
            line-height: 1.7;
            max-width: 700px;
            margin: 0 auto;
          }
          .course-name {
            font-size: 20px;
            font-weight: 800;
            color: #4f46e5;
            margin: 10px 0;
          }
          .footer {
            margin-top: 44px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            text-align: left;
            border-top: 1px solid #e2e8f0;
            padding-top: 18px;
          }
          .meta-label {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: #94a3b8;
          }
          .meta-val {
            font-size: 13px;
            font-weight: 700;
            color: #0f172a;
            margin-top: 3px;
          }
          .sig-block {
            text-align: right;
          }
          .sig-line {
            width: 180px;
            border-top: 1.5px solid #334155;
            margin-left: auto;
            margin-bottom: 6px;
          }
          @media print {
            body { background: #ffffff; padding: 0; }
            .cert-frame { box-shadow: none; width: 100%; }
          }
        </style>
      </head>
      <body>
        <div class="cert-frame">
          <div class="cert-inner">
            <div class="brand">EduPulse Academy • Official Credential</div>
            <h1 class="title">Certificate of ${certType}</h1>
            <div class="subtitle">Verified Academic Achievement</div>
            <div class="presented">This certificate is proudly presented to</div>
            <div class="student-name">${studentName}</div>
            ${studentCode ? `<div class="student-id">Student ID: ${studentCode}</div>` : '<div class="student-id"></div>'}
            <div class="body-text">
              for successfully fulfilling all academic requirements and demonstrating proficiency in
            </div>
            <div class="course-name">${courseName}</div>
            <div class="footer">
              <div>
                <div class="meta-label">Certificate ID</div>
                <div class="meta-val">${certCode}</div>
              </div>
              <div>
                <div class="meta-label">Issue Date</div>
                <div class="meta-val">${issueDate}</div>
              </div>
              <div class="sig-block">
                <div class="sig-line"></div>
                <div class="meta-val">${issuedBy}</div>
                <div class="meta-label">Authorized Signatory</div>
              </div>
            </div>
          </div>
        </div>
        <script>
          window.onload = function() {
            setTimeout(function() { window.print(); }, 250);
          };
        </script>
      </body>
    </html>
  `);
  win.document.close();
}

export function openOngoingLetter(course, student) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    alert('Please allow pop-ups to open the ongoing letter.');
    return;
  }
  const name = escapeHtml(student?.name || 'Student');
  const code = escapeHtml(student?.studentCode || '');
  const courseName = escapeHtml(course?.courseName || 'Course');
  const batchName = escapeHtml(course?.batchName || '—');
  const today = escapeHtml(
    new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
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
        <p>This is to certify that <strong>${name}</strong>${code ? ` (Student ID: ${code})` : ''} is currently enrolled and actively pursuing the course <strong>${courseName}</strong>${batchName !== '—' ? ` in batch <strong>${batchName}</strong>` : ''} at EduPulse Academy.</p>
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
}

export default function StudentCertificationsModule() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState({
    student: null,
    certificates: [],
    requests: [],
    completedCourses: [],
    enrolledCourses: [],
    eligibleCourses: [],
  });

  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');
  const [certificateType, setCertificateType] = useState('Course Completion');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadCertifications = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/student/certifications');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to load certifications (HTTP ${res.status})`);
      }
      const nextData = json.data || {};
      setData({
        student: nextData.student || null,
        certificates: nextData.certificates || [],
        requests: nextData.requests || [],
        completedCourses: nextData.completedCourses || [],
        enrolledCourses: nextData.enrolledCourses || [],
        eligibleCourses: nextData.eligibleCourses || nextData.completedCourses || [],
      });
      const requestable = nextData.eligibleCourses || nextData.completedCourses || [];
if (requestable.length > 0) {
  setSelectedEnrollmentId((prev) => prev || String(requestable[0].enrollmentId));
}
    } catch (err) {
      setError(err.message || 'Unable to load certifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCertifications();
  }, [loadCertifications]);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    setFeedback(null);
    const requestable = data.eligibleCourses?.length ? data.eligibleCourses : data.completedCourses;
const chosen = requestable.find(
      (c) => String(c.enrollmentId) === String(selectedEnrollmentId)
    );
    if (!chosen) {
      setFeedback({ type: 'error', message: 'Please select a completed course.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/student/certifications/requests', {
        method: 'POST',
        body: JSON.stringify({
          enrollmentId: chosen.enrollmentId,
          courseId: chosen.courseId,
          courseName: chosen.courseName,
          certificateType,
          remarks: remarks.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to submit certificate request');
      }
      setFeedback({
        type: 'success',
        message: 'Certificate request submitted! Administration has been notified.',
      });
      setRemarks('');
      await loadCertifications();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Submission failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = data.requests.filter((r) => r.status === 'Pending').length;

  const requestableCourses = data.eligibleCourses?.length
  ? data.eligibleCourses
  : data.completedCourses;

  const ongoingCourses = (data.enrolledCourses || []).filter(
  (c) => !c.isCompleted && String(c.enrollmentStatus || '').toLowerCase() !== 'dropped'
);

const selectedCert = data.certificates.find(
  (c) => String(c.enrollmentId) === String(selectedEnrollmentId) && c.status === 'Issued'
);

const selectedPendingRequest = data.requests.find(
  (r) => String(r.enrollmentId) === String(selectedEnrollmentId) && r.status === 'Pending'
);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Certifications</h1>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] border border-indigo-200">
              Student Portal
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            View issued course certificates, download PDFs, and submit certificate requests to administration.
          </p>
        </div>
        <button
          type="button"
          onClick={loadCertifications}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#4F46E5] ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Issued Certificates</p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{data.certificates.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Award className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Pending Requests</p>
            <p className="text-2xl font-black text-amber-600 mt-1">{pendingCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400">Completed Courses</p>
            <p className="text-2xl font-black text-[#4F46E5] mt-1">{data.completedCourses.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#4F46E5] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* My Certifications */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#4F46E5]" />
            <h2 className="text-sm font-bold text-slate-900">My Certifications</h2>
          </div>
          <span className="text-xs text-slate-500">{data.certificates.length} total</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading certificates...</div>
        ) : data.certificates.length === 0 ? (
          <div className="p-8 text-center space-y-1">
            <p className="text-sm font-semibold text-slate-700">No certificates issued yet</p>
            <p className="text-xs text-slate-500">
              Once you complete a course and your request is approved by administration, your certificate will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5">
            {data.certificates.map((cert) => (
              <div
                key={cert.id}
                className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 hover:bg-white transition-colors flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#4F46E5]">
                      {cert.certificateType}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-0.5">{cert.courseName}</h3>
                    <p className="text-xs text-slate-500 font-mono mt-1">ID: {cert.certificateCode}</p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      STATUS_BADGES[cert.status] || STATUS_BADGES.Issued
                    }`}
                  >
                    {cert.status}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-200/70">
                  <div className="text-xs text-slate-500">
                    Issued: <span className="font-semibold text-slate-700">{formatDate(cert.issueDate)}</span>
                  </div>
                  {cert.status === 'Issued' && (
                    <button
                      type="button"
                      onClick={() => downloadCertificatePdf(cert, data.student)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

            {/* Ongoing Courses — Ongoing / Bonafide Letter */}
      {ongoingCourses.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Ongoing Courses</h2>
            </div>
            <span className="text-xs text-slate-500">{ongoingCourses.length} active</span>
          </div>

          <div className="p-5 space-y-3">
            {ongoingCourses.map((course) => (
              <div
                key={course.enrollmentId || course.courseId}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {course.courseName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    Batch: {course.batchName || 'Not assigned'} • Status:{' '}
                    {course.enrollmentStatus || 'Active'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openOngoingLetter(course, data.student)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Ongoing Letter
                </button>
              </div>
            ))}
          </div>
        </div>
      )}


      {/* Certificate Request Form + Request History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Submit Certificate Request */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-[#4F46E5]" />
            <h2 className="text-sm font-bold text-slate-900">Request Certificate</h2>
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {requestableCourses.length === 0 ? (
            <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-800 space-y-1">
              <p className="font-bold">No completed courses eligible yet</p>
              <p>
                Certificate requests can be submitted once your course enrollment or batch is marked as{' '}
                <strong>Completed</strong>.
              </p>
            </div>
          ) : selectedCert ? (
  <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs space-y-3">
    <p className="font-bold text-emerald-800">Certificate Approved &amp; Issued</p>
    <p className="text-emerald-700">
      Your {selectedCert.certificateType} certificate for {selectedCert.courseName} is ready.
    </p>
    <button
      type="button"
      onClick={() => downloadCertificatePdf(selectedCert, data.student)}
      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold"
    >
      <Download className="w-4 h-4" />
      Open / Download PDF
    </button>
  </div>
) : selectedPendingRequest ? (
  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
    <p className="font-bold">Request Pending Approval</p>
    <p>Your certificate request for this course is being reviewed by administration.</p>
  </div>
) : (
            <form onSubmit={handleSubmitRequest} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Completed Course</label>
                <select
                  value={selectedEnrollmentId}
                  onChange={(e) => setSelectedEnrollmentId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  {data.completedCourses.map((c) => (
                    <option key={c.enrollmentId} value={c.enrollmentId}>
                      {c.courseName} {c.batchName ? `(${c.batchName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Certificate Type</label>
                <select
                  value={certificateType}
                  onChange={(e) => setCertificateType(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  {CERTIFICATE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Remarks <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <textarea
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Any spelling preference or note for administration..."
                  maxLength={1000}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {submitting ? 'Submitting...' : 'Submit Request'}
              </button>
            </form>
          )}
        </div>

        {/* Request History */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#4F46E5]" />
              <h2 className="text-sm font-bold text-slate-900">Request History</h2>
            </div>
            <span className="text-xs text-slate-500">{data.requests.length} requests</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Course</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Request Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Admin Response</th>
                  <th className="px-4 py-3">Issue Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-900">{r.courseName}</td>
                    <td className="px-4 py-3 text-slate-600">{r.certificateType}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          STATUS_BADGES[r.status] || STATUS_BADGES.Pending
                        }`}
                      >
                        {r.status === 'Approved' && <CheckCircle2 className="w-3 h-3" />}
                        {r.status === 'Rejected' && <XCircle className="w-3 h-3" />}
                        {r.status === 'Pending' && <Clock className="w-3 h-3" />}
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-[220px]">
                      {r.adminResponse || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {r.certificateIssueDate ? formatDate(r.certificateIssueDate) : '—'}
                    </td>
                  </tr>
                ))}
                {!loading && data.requests.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No certificate requests submitted yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
