import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Mail,
  Send,
  Users,
  User,
  FileText,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Search,
  RefreshCw,
  Clock,
  Sparkles,
  X,
  Check,
  Inbox,
  Reply,
  Copy,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const CATEGORIES = [
  'Demo Class Booking',
  'Fee & Scholarship',
  'Follow-up / General',
  'Admission Process',
  'Follow-up',
  'Welcome',
  'Fee Reminder',
  'Batch Announcement',
  'Marketing',
];

const QUICK_TEMPLATES = [
  {
    id: 'demo',
    label: 'Demo Invitation',
    category: 'Demo Class Booking',
    subject: 'Free Live Demo Class Invitation — {{course}}',
    body: `Hi {{name}},\n\nThank you for inquiring about {{course}} at EduPulse Academy! We would love to invite you for a complimentary live demo session with our faculty.\n\nPlease reply with your preferred time slot (Morning / Evening) so we can reserve your seat.\n\nWarm regards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    id: 'syllabus',
    label: 'Syllabus & Fee',
    category: 'Fee & Scholarship',
    subject: 'Course Syllabus & Fee Structure — {{course}}',
    body: `Dear {{name}},\n\nAs discussed, here is the complete overview for {{course}}:\n• Duration & Live Hands-on Projects\n• Flexible Installment & Scholarship Options\n• Dedicated Placement Assistance\n\nLet us know if you would like a quick callback to clarify batch timings.\n\nBest regards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    id: 'followup',
    label: 'Quick Follow-up',
    category: 'Follow-up / General',
    subject: 'Following up on your {{course}} Inquiry',
    body: `Hi {{name}},\n\nJust checking in regarding your interest in {{course}}. New batch seats are filling up fast this week.\n\nFeel free to reply to this email or message us on WhatsApp for any questions.\n\nRegards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    id: 'admission',
    label: 'Admission Steps',
    category: 'Admission Process',
    subject: 'Next Steps for Admission — {{course}}',
    body: `Dear {{name}},\n\nWe are excited to welcome you to {{course}}! To confirm your admission and lock in your batch slot, please share your confirmation so we can generate your official enrollment & student ID.\n\nWarm regards,\n{{counselor}}\nEduPulse Academy`,
  },
  {
    id: 'blank',
    label: 'Blank Mail',
    category: 'Course Inquiry',
    subject: '',
    body: 'Hi {{name}},\n\n',
  },
];

const PRIORITY_BADGES = {
  Hot: 'bg-rose-50 text-rose-700 border-rose-200',
  Warm: 'bg-amber-50 text-amber-700 border-amber-200',
  Cold: 'bg-sky-50 text-sky-700 border-sky-200',
};

function normalizePriority(priority) {
  const p = String(priority || '').trim().toLowerCase();
  if (p === 'hot') return 'Hot';
  if (p === 'cold') return 'Cold';
  return 'Warm';
}

function isRealEmailAddress(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  if (clean.startsWith('no-email-') || clean.endsWith('@student.local') || clean.endsWith('@lead.local') || clean.endsWith('@edupulse.local')) {
    return false;
  }
  return true;
}

function isAdmittedOrConvertedStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return s === 'converted' || s === 'admitted' || s === 'lead confirmed (admitted)';
}

export default function EmailCampaignsModule({
  leads = [],
  students = [],
  trainers = [],
  courses = [],
  userRole = 'director',
}) {
  const isDirector = userRole === 'director' || userRole === 'superadmin';
  const [subTab, setSubTab] = useState('compose'); // 'compose' | 'inbox' | 'templates' | 'history'
  const [brevoStatus, setBrevoStatus] = useState({ configured: true, senderEmail: '' });
  const [templates, setTemplates] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [history, setHistory] = useState([]);
  const [inboxMessages, setInboxMessages] = useState([]);
  const [inboxUnreadCount, setInboxUnreadCount] = useState(0);
  const [inboxRoleFilter, setInboxRoleFilter] = useState('all');
  const [selectedInbound, setSelectedInbound] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState('');
  const [showWebhookHelp, setShowWebhookHelp] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [imapConfigured, setImapConfigured] = useState(false);
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sendResult, setSendResult] = useState(null);
  const [sending, setSending] = useState(false);

  // Compose State
  const [liveLeads, setLiveLeads] = useState(null);
  const [sendMode, setSendMode] = useState('bulk'); // 'bulk' | 'individual'
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [activeQuickTplId, setActiveQuickTplId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  // Individual Recipient
  const [indPriorityFilter, setIndPriorityFilter] = useState('All');
  const [indEmail, setIndEmail] = useState('');
  const [indName, setIndName] = useState('');
  const [indCourse, setIndCourse] = useState('');

  // Bulk Recipients
  const [audienceSource, setAudienceSource] = useState('leads'); // 'leads' | 'students' | 'custom'
  const [audiencePriorityFilter, setAudiencePriorityFilter] = useState('All'); // 'All' | 'Hot' | 'Warm' | 'Cold'
  const [audienceCourseFilter, setAudienceCourseFilter] = useState('All');
  const [audienceSearch, setAudienceSearch] = useState('');
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [customEmailsText, setCustomEmailsText] = useState('');

  // Template Modal
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [tplForm, setTplForm] = useState({ name: '', category: 'Follow-up', subject: '', body: '' });
  const [savingTpl, setSavingTpl] = useState(false);

  const loadEmailData = async () => {
    setLoading(true);
    setError('');
    try {
      const [statusRes, tplRes, campRes, leadsRes, inboxRes] = await Promise.all([
        apiFetch('/api/email/status').catch(() => null),
        apiFetch('/api/email/templates').catch(() => null),
        apiFetch('/api/email/campaigns').catch(() => null),
        apiFetch('/api/leads').catch(() => null),
        apiFetch('/api/email/inbox').catch(() => null),
      ]);
      if (statusRes?.ok) {
        const s = await statusRes.json().catch(() => ({}));
        setBrevoStatus({ configured: Boolean(s.configured), senderEmail: s.senderEmail || '' });
      }
      if (tplRes?.ok) {
        const t = await tplRes.json().catch(() => ({}));
        setTemplates(Array.isArray(t.data) ? t.data : []);
      }
      if (campRes?.ok) {
        const c = await campRes.json().catch(() => ({}));
        setCampaigns(Array.isArray(c.campaigns) ? c.campaigns : []);
        setHistory(Array.isArray(c.history) ? c.history : []);
      }
      if (leadsRes?.ok) {
        const lJson = await leadsRes.json().catch(() => ({}));
        if (Array.isArray(lJson.data)) {
          setLiveLeads(lJson.data);
        }
      }
      if (inboxRes?.ok) {
        const inJson = await inboxRes.json().catch(() => ({}));
        const msgs = Array.isArray(inJson.messages) ? inJson.messages : [];
        setInboxMessages(msgs);
        setInboxUnreadCount(Number(inJson.unreadCount || 0));
        setImapConfigured(Boolean(inJson.imapConfigured));
        if (msgs.length > 0 && !selectedInbound) {
          setSelectedInbound(msgs[0]);
        }
      }
    } catch {
      setError('Failed to load email campaign data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEmailData();
  }, []);

  const applyTemplate = (tplId) => {
    setSelectedTemplateId(tplId);
    const found = templates.find((t) => String(t.id) === String(tplId));
    if (found) {
      setSubject(found.subject);
      setBody(found.body);
      const quickMatch = QUICK_TEMPLATES.find(
        (qt) => qt.label.toLowerCase() === String(found.name || '').trim().toLowerCase()
      );
      setActiveQuickTplId(quickMatch ? quickMatch.id : '');
    } else {
      setActiveQuickTplId('');
    }
  };

  const applyQuickTemplate = (quickTpl) => {
    setActiveQuickTplId(quickTpl.id);
    setSubject(quickTpl.subject);
    setBody(quickTpl.body);
    const dbMatch = templates.find(
      (t) => String(t.name || '').trim().toLowerCase() === quickTpl.label.toLowerCase()
    );
    setSelectedTemplateId(dbMatch ? String(dbMatch.id) : '');
  };

  const validLeadsWithEmail = useMemo(() => {
    const rawList = Array.isArray(liveLeads) && liveLeads.length > 0 ? liveLeads : leads || [];
    const studentPhones = new Set(
      (students || [])
        .map((s) => String(s?.phone || '').replace(/\D/g, '').slice(-10))
        .filter((p) => p.length >= 10)
    );
    const seenEmails = new Set();
    const out = [];

    for (const l of rawList) {
      if (!l || isAdmittedOrConvertedStatus(l.status)) continue;
      if (!isRealEmailAddress(l.email)) continue;
      const cleanPhone = String(l.phone || '').replace(/\D/g, '').slice(-10);
      if (cleanPhone && studentPhones.has(cleanPhone)) continue;

      const cleanEmail = l.email.trim();
      const lowerEmail = cleanEmail.toLowerCase();
      if (seenEmails.has(lowerEmail)) continue;
      seenEmails.add(lowerEmail);

      out.push({
        key: `lead_${l.id}`,
        email: cleanEmail,
        name: l.name || '',
        course: l.course || '',
        counselor: l.counselor || 'Admissions Desk',
        priority: normalizePriority(l.priority),
        status: l.status || 'New',
        phone: l.phone || '',
        source: l.source || '',
        entityType: 'lead',
        entityId: l.id,
      });
    }
    return out;
  }, [liveLeads, leads, students]);

  const leadPriorityCounts = useMemo(() => {
    const counts = { All: validLeadsWithEmail.length, Hot: 0, Warm: 0, Cold: 0 };
    for (const l of validLeadsWithEmail) {
      if (counts[l.priority] !== undefined) {
        counts[l.priority] += 1;
      }
    }
    return counts;
  }, [validLeadsWithEmail]);

  const validStudentsWithEmail = useMemo(
    () =>
      (students || [])
        .filter((s) => isRealEmailAddress(s?.email))
        .map((s) => ({
          key: `student_${s.id}`,
          email: s.email.trim(),
          name: s.name || '',
          course: s.course || '',
          counselor: 'Academic Desk',
          priority: '',
          status: 'Enrolled',
          entityType: 'student',
          entityId: s.id,
        })),
    [students]
  );

  const validTrainersWithEmail = useMemo(
    () =>
      (trainers || [])
        .filter((t) => isRealEmailAddress(t?.email))
        .map((t) => ({
          key: `trainer_${t.id}`,
          email: t.email.trim(),
          name: t.name || '',
          course: t.department || 'Faculty',
          counselor: 'Admin Desk',
          priority: '',
          status: t.status || 'Active',
          entityType: 'trainer',
          entityId: t.id,
        })),
    [trainers]
  );

  const availableFilterCourses = useMemo(() => {
    const names = new Set();
    (courses || []).forEach((c) => {
      if (c?.name) names.add(String(c.name).trim());
    });
    const list =
      audienceSource === 'students'
        ? validStudentsWithEmail
        : audienceSource === 'trainers'
          ? validTrainersWithEmail
          : validLeadsWithEmail;
    list.forEach((item) => {
      if (item.course) names.add(String(item.course).trim());
    });
    return Array.from(names).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [courses, audienceSource, validLeadsWithEmail, validStudentsWithEmail, validTrainersWithEmail]);

  const audiencePool = useMemo(() => {
    const base =
      audienceSource === 'students'
        ? validStudentsWithEmail
        : audienceSource === 'trainers'
          ? validTrainersWithEmail
          : validLeadsWithEmail;
    const q = audienceSearch.trim().toLowerCase();
    return base.filter((item) => {
      const priorityOk =
        audienceSource !== 'leads' ||
        audiencePriorityFilter === 'All' ||
        item.priority === audiencePriorityFilter;
      const courseOk =
        audienceCourseFilter === 'All' ||
        (item.course || '').toLowerCase() === audienceCourseFilter.toLowerCase();
      const qOk =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.course.toLowerCase().includes(q) ||
        (item.priority || '').toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q);
      return priorityOk && courseOk && qOk;
    });
  }, [
    audienceSource,
    validLeadsWithEmail,
    validStudentsWithEmail,
    validTrainersWithEmail,
    audiencePriorityFilter,
    audienceCourseFilter,
    audienceSearch,
  ]);

  const filteredInboxMessages = useMemo(() => {
    if (inboxRoleFilter === 'all') return inboxMessages;
    return inboxMessages.filter((m) => String(m.sender_role || '').toLowerCase() === inboxRoleFilter);
  }, [inboxMessages, inboxRoleFilter]);

  const handleSelectInbound = async (msg) => {
    setSelectedInbound(msg);
    setReplyFeedback('');
    setReplyText('');
    if (msg && !msg.is_read) {
      try {
        const res = await apiFetch(`/api/email/inbox/${msg.id}/read`, { method: 'PUT' });
        if (res.ok) {
          setInboxMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_read: true } : m)));
          setInboxUnreadCount((c) => Math.max(0, c - 1));
        }
      } catch {
        // non-fatal
      }
    }
  };

  const handleSendInboxReply = async (e) => {
    e.preventDefault();
    if (!selectedInbound || !replyText.trim()) return;
    setReplying(true);
    setReplyFeedback('');
    try {
      const subj = selectedInbound.subject?.toLowerCase().startsWith('re:')
        ? selectedInbound.subject
        : `Re: ${selectedInbound.subject || 'Your Message'}`;
      const res = await apiFetch('/api/email/inbox/reply', {
        method: 'POST',
        body: JSON.stringify({
          inboundId: selectedInbound.id,
          toEmail: selectedInbound.sender_email,
          toName: selectedInbound.sender_name || '',
          subject: subj,
          body: replyText.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to send reply');
      }
      setReplyText('');
      setReplyFeedback(`Reply sent to ${selectedInbound.sender_email}`);
      await loadEmailData();
    } catch (err) {
      setReplyFeedback(err.message || 'Could not send reply');
    } finally {
      setReplying(false);
    }
  };

  const handleSyncInbox = async () => {
    setSyncingInbox(true);
    setSyncStatusMsg('');
    try {
      const res = await apiFetch('/api/email/inbox/sync', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setSyncStatusMsg(json?.error || 'Could not sync inbox');
      } else {
        setSyncStatusMsg(`Synced ${json.syncedCount || 0} new email(s) from Gmail/IMAP.`);
        await loadEmailData();
      }
    } catch (err) {
      setSyncStatusMsg(err.message || 'Could not sync inbox');
    } finally {
      setSyncingInbox(false);
    }
  };

  const parsedCustomRecipients = useMemo(() => {
    const tokens = customEmailsText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
    return Array.from(new Set(tokens.map((e) => e.toLowerCase()))).map((email) => ({
      email,
      name: '',
      course: '',
      counselor: 'Admissions Desk',
    }));
  }, [customEmailsText]);

  const selectedBulkRecipients = useMemo(() => {
    if (audienceSource === 'custom') return parsedCustomRecipients;
    return audiencePool.filter((item) => selectedKeys.has(item.key));
  }, [audienceSource, parsedCustomRecipients, audiencePool, selectedKeys]);

  const toggleSelectKey = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected = audiencePool.length > 0 && audiencePool.every((i) => selectedKeys.has(i.key));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        audiencePool.forEach((i) => next.delete(i.key));
      } else {
        audiencePool.forEach((i) => next.add(i.key));
      }
      return next;
    });
  };

  const handleSend = async (e) => {
    e.preventDefault();
    setError('');
    setSendResult(null);

    const rawRecipients =
      sendMode === 'individual'
        ? [{ email: indEmail.trim(), name: indName.trim(), course: indCourse.trim() }]
        : selectedBulkRecipients;

    const recipients = rawRecipients.map((r) => ({
      email: String(r.email || '').trim(),
      name: String(r.name || '').trim(),
      course: String(r.course || '').trim(),
      counselor: String(r.counselor || 'Admissions Desk').trim(),
      priority: String(r.priority || '').trim(),
      entityType: r.entityType || null,
      entityId: r.entityId ?? null,
    }));

    if (recipients.length === 0 || !recipients[0]?.email) {
      setError(
        sendMode === 'bulk'
          ? 'Please select at least one recipient checkbox (or click "Select All") before sending.'
          : 'Please enter a valid recipient email.'
      );
      return;
    }

    const resolvedCampaignName =
      campaignName.trim() ||
      (sendMode === 'bulk' && audienceSource === 'leads' && audiencePriorityFilter !== 'All'
        ? `${audiencePriorityFilter} Leads Campaign (${recipients.length} recipients)`
        : '');

    setSending(true);
    try {
      const res = await apiFetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: sendMode,
          campaignName: resolvedCampaignName,
          audienceType:
            sendMode === 'individual'
              ? 'individual'
              : audienceSource === 'leads' && audiencePriorityFilter !== 'All'
                ? `${audiencePriorityFilter.toLowerCase()}_leads`
                : audienceSource,
          templateId: selectedTemplateId ? Number(selectedTemplateId) : null,
          subject: subject.trim(),
          body: body.trim(),
          recipients,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const detailMsg = Array.isArray(data?.details) && data.details.length > 0
          ? ` (${data.details.map((d) => `${d.path}: ${d.message}`).join(', ')})`
          : '';
        setError((data?.error || 'Failed to send email campaign') + detailMsg);
        return;
      }
      setSendResult(data);
      loadEmailData();
    } catch {
      setError('Network error while sending via Brevo');
    } finally {
      setSending(false);
    }
  };

  const openNewTemplateModal = () => {
    setEditingTemplate(null);
    setTplForm({ name: '', category: 'Follow-up', subject: '', body: '' });
    setIsTemplateModalOpen(true);
  };

  const openEditTemplateModal = (tpl) => {
    setEditingTemplate(tpl);
    setTplForm({ name: tpl.name, category: tpl.category, subject: tpl.subject, body: tpl.body });
    setIsTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    setSavingTpl(true);
    setError('');
    try {
      const url = editingTemplate ? `/api/email/templates/${editingTemplate.id}` : '/api/email/templates';
      const method = editingTemplate ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tplForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to save template');
        return;
      }
      setIsTemplateModalOpen(false);
      await loadEmailData();
    } catch {
      setError('Network error while saving template');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleDeleteTemplate = async (tplId) => {
    if (!window.confirm('Delete this email template?')) return;
    try {
      const res = await apiFetch(`/api/email/templates/${tplId}`, { method: 'DELETE' });
      if (res.ok) {
        setTemplates((prev) => prev.filter((t) => t.id !== tplId));
      }
    } catch {
      // ignore
    }
  };

  const previewRecipient =
    sendMode === 'individual'
      ? {
          name: indName || 'Student',
          course: indCourse || 'MERN Stack',
          counselor: 'Admissions Desk',
          priority: 'Warm',
        }
      : selectedBulkRecipients[0] ||
        audiencePool[0] || {
          name: 'Student',
          course: 'MERN Stack',
          counselor: 'Admissions Desk',
          priority: audiencePriorityFilter !== 'All' ? audiencePriorityFilter : 'Warm',
        };

  const previewSubject = (subject || 'Email Subject Preview')
    .replace(/\{\{\s*name\s*\}\}/gi, previewRecipient.name || 'Student')
    .replace(/\{\{\s*course\s*\}\}/gi, previewRecipient.course || 'our programs')
    .replace(/\{\{\s*counselor\s*\}\}/gi, previewRecipient.counselor || 'Admissions Desk')
    .replace(/\{\{\s*priority\s*\}\}/gi, previewRecipient.priority || 'Warm');

  const previewBody = (body || 'Your email message preview will appear here...')
    .replace(/\{\{\s*name\s*\}\}/gi, previewRecipient.name || 'Student')
    .replace(/\{\{\s*course\s*\}\}/gi, previewRecipient.course || 'our programs')
    .replace(/\{\{\s*counselor\s*\}\}/gi, previewRecipient.counselor || 'Admissions Desk')
    .replace(/\{\{\s*priority\s*\}\}/gi, previewRecipient.priority || 'Warm');

  const totalDelivered = useMemo(
    () => campaigns.reduce((sum, c) => sum + Number(c.sent_count || 0), 0),
    [campaigns]
  );

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Email &amp; Bulk Campaigns
            </h1>
            <span
              className={`text-xs font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                brevoStatus.configured
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              {brevoStatus.configured ? 'Brevo Connected' : 'Brevo Not Configured'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Send individual follow-ups or bulk campaigns to leads and students using reusable templates powered by Brevo.
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadEmailData}
            className="h-9 inline-flex items-center gap-1.5 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold rounded-lg shadow-2xs transition-all whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={openNewTemplateModal}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Template</span>
          </button>
        </div>
      </div>

      {/* 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center">
              <Send className="w-5 h-5 text-indigo-600" />
            </div>
            <span className="text-2xl font-black text-slate-900">{campaigns.length}</span>
          </div>
          <div className="mt-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Campaigns Sent</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Individual &amp; bulk dispatches</p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </div>
            <span className="text-2xl font-black text-emerald-600">{totalDelivered}</span>
          </div>
          <div className="mt-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Emails Delivered</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Tracked via Brevo API</p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="w-10 h-10 rounded-xl bg-violet-50 border border-violet-100 flex items-center justify-center">
              <FileText className="w-5 h-5 text-violet-600" />
            </div>
            <span className="text-2xl font-black text-slate-900">{templates.length}</span>
          </div>
          <div className="mt-4">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">Reusable Templates</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Ready for one-click campaigns</p>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
        {[
          { id: 'compose', label: 'Compose & Send', icon: Mail },
          {
            id: 'inbox',
            label: `Inbox & Replies (${inboxMessages.length})`,
            badge: inboxUnreadCount > 0 ? inboxUnreadCount : null,
            icon: Inbox,
          },
          { id: 'templates', label: `Templates (${templates.length})`, icon: FileText },
          { id: 'history', label: `Campaign & Delivery Logs (${history.length})`, icon: Clock },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
                active
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge ? (
                <span className="ml-1 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !brevoStatus.configured && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Brevo email keys are not configured on this backend server.</strong> Set{' '}
            <code className="font-mono bg-amber-100 px-1 rounded">BREVO_API_KEY</code> and{' '}
            <code className="font-mono bg-amber-100 px-1 rounded">BREVO_SENDER_EMAIL</code> in your server environment
            variables (e.g. <code className="font-mono bg-amber-100 px-1 rounded">server/.env</code> locally or Vercel
            Project Settings &rarr; Environment Variables in production) and restart/redeploy.
          </div>
        </div>
      )}

      {sendResult && (() => {
        const sent = Number(sendResult.sentCount || 0);
        const failed = Number(sendResult.failedCount || 0);
        const skipped = Number(sendResult.skippedCount || 0);
        const firstIssue = Array.isArray(sendResult.results)
          ? sendResult.results.find((r) => !r.sent && r.error)?.error
          : '';
        const isFullSuccess = sent > 0 && failed === 0 && skipped === 0;
        const isTotalFailure = sent === 0;
        const boxClass = isFullSuccess
          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
          : isTotalFailure
            ? 'bg-rose-50 border-rose-200 text-rose-900'
            : 'bg-amber-50 border-amber-200 text-amber-900';

        return (
          <div className={`p-4 rounded-xl border text-xs flex flex-wrap items-start justify-between gap-3 ${boxClass}`}>
            <div className="flex items-start gap-2">
              {isFullSuccess ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${isTotalFailure ? 'text-rose-600' : 'text-amber-600'}`} />
              )}
              <div className="space-y-1">
                <div>
                  <strong>{sendResult.campaign?.campaign_name}</strong>: {sent} sent
                  {failed > 0 ? `, ${failed} failed` : ''}
                  {skipped > 0 ? `, ${skipped} skipped` : ''}.
                </div>
                {firstIssue && (
                  <div className="text-[11px] opacity-90">
                    Reason: {firstIssue}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSendResult(null)}
              className="hover:underline font-bold"
            >
              Dismiss
            </button>
          </div>
        );
      })()}

      {/* SUB-TAB 1: COMPOSE & SEND */}
      {subTab === 'compose' && (
        <form onSubmit={handleSend} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Composer & Recipients */}
          <div className="lg:col-span-7 space-y-5">
            {/* Mode Toggle & Template Picker */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setSendMode('bulk')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold transition-all ${
                      sendMode === 'bulk' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Bulk Campaign</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendMode('individual')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold transition-all ${
                      sendMode === 'individual' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Individual Email</span>
                  </button>
                </div>

                <select
                  value={selectedTemplateId}
                  onChange={(e) => applyTemplate(e.target.value)}
                  className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                >
                  <option value="">Load Reusable Template...</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category})
                    </option>
                  ))}
                </select>
              </div>

              {/* Quick CRM Templates (from Lead Timeline Compose) */}
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>Templates</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TEMPLATES.map((tpl) => {
                    const active = activeQuickTplId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyQuickTemplate(tpl)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {sendMode === 'bulk' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Campaign Name</label>
                  <input
                    type="text"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder={
                      audienceSource === 'leads' && audiencePriorityFilter !== 'All'
                        ? `e.g. ${audiencePriorityFilter} Leads Follow-up Campaign`
                        : 'e.g. December MERN Cohort Announcement'
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                  />
                </div>
              )}

              {/* Recipient Selection */}
              {sendMode === 'individual' ? (
                <div className="space-y-3 pt-1">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-600">Quick Pick Lead:</span>
                    <select
                      aria-label="Filter leads by priority"
                      value={indPriorityFilter}
                      onChange={(e) => setIndPriorityFilter(e.target.value)}
                      className="h-8 px-2 bg-white border border-slate-200 rounded-md font-semibold text-slate-700"
                    >
                      <option value="All">All Priorities ({leadPriorityCounts.All})</option>
                      <option value="Hot">Hot ({leadPriorityCounts.Hot})</option>
                      <option value="Warm">Warm ({leadPriorityCounts.Warm})</option>
                      <option value="Cold">Cold ({leadPriorityCounts.Cold})</option>
                    </select>
                    <select
                      value=""
                      onChange={(e) => {
                        const match = validLeadsWithEmail.find((l) => l.key === e.target.value);
                        if (match) {
                          setIndEmail(match.email);
                          setIndName(match.name);
                          setIndCourse(match.course);
                        }
                      }}
                      className="flex-1 min-w-[200px] h-8 px-2.5 bg-white border border-slate-200 rounded-md font-semibold text-slate-700"
                    >
                      <option value="">
                        Select a {indPriorityFilter === 'All' ? '' : `${indPriorityFilter} `}lead to fill recipient...
                      </option>
                      {validLeadsWithEmail
                        .filter((l) => indPriorityFilter === 'All' || l.priority === indPriorityFilter)
                        .map((l) => (
                          <option key={l.key} value={l.key}>
                            {l.name || l.email} — {l.email} ({l.priority}{l.course ? ` • ${l.course}` : ''})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-700 mb-1">Recipient Email *</label>
                      <input
                        type="email"
                        required
                        value={indEmail}
                        onChange={(e) => {
                          const val = e.target.value;
                          setIndEmail(val);
                          const match = [...validLeadsWithEmail, ...validStudentsWithEmail].find(
                            (item) => item.email.toLowerCase() === val.trim().toLowerCase()
                          );
                          if (match) {
                            if (match.name) setIndName(match.name);
                            if (match.course) setIndCourse(match.course);
                          }
                        }}
                        placeholder="student@example.com"
                        list="crm-email-suggestions"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                      />
                      <datalist id="crm-email-suggestions">
                        {[...validLeadsWithEmail, ...validStudentsWithEmail, ...validTrainersWithEmail].map((item) => (
                          <option key={item.key} value={item.email}>
                            {item.name} ({item.priority ? `${item.priority} • ` : ''}{item.course || item.entityType})
                          </option>
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Recipient Name</label>
                      <input
                        type="text"
                        value={indName}
                        onChange={(e) => setIndName(e.target.value)}
                        placeholder="e.g. Sujal"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: 'leads', label: `Leads (${validLeadsWithEmail.length})` },
                        { id: 'students', label: `Students (${validStudentsWithEmail.length})` },
                        { id: 'trainers', label: `Trainers (${validTrainersWithEmail.length})` },
                        { id: 'custom', label: 'Custom Emails' },
                      ].map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setAudienceSource(src.id)}
                          className={`px-3 py-1.5 rounded-lg font-bold border transition-colors ${
                            audienceSource === src.id
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {src.label}
                        </button>
                      ))}
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold">
                      {selectedBulkRecipients.length} Selected
                      {audienceSource !== 'custom' ? ` / ${audiencePool.length} Filtered` : ''}
                    </span>
                  </div>

                  {audienceSource === 'custom' ? (
                    <textarea
                      rows={4}
                      value={customEmailsText}
                      onChange={(e) => setCustomEmailsText(e.target.value)}
                      placeholder="Paste email addresses separated by commas or new lines..."
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                  ) : (
                    <div className="space-y-2.5 p-3 rounded-xl bg-slate-50/80 border border-slate-200">
                      {audienceSource === 'leads' ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[
                              { id: 'All', label: `All (${leadPriorityCounts.All})` },
                              { id: 'Hot', label: `Hot (${leadPriorityCounts.Hot})` },
                              { id: 'Warm', label: `Warm (${leadPriorityCounts.Warm})` },
                              { id: 'Cold', label: `Cold (${leadPriorityCounts.Cold})` },
                            ].map((pf) => {
                              const active = audiencePriorityFilter === pf.id;
                              const activeStyle =
                                pf.id === 'Hot'
                                  ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                                  : pf.id === 'Warm'
                                    ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                                    : pf.id === 'Cold'
                                      ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                                      : 'bg-indigo-600 text-white border-indigo-600 shadow-2xs';
                              return (
                                <button
                                  key={pf.id}
                                  type="button"
                                  onClick={() => setAudiencePriorityFilter(pf.id)}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors ${
                                    active
                                      ? activeStyle
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {pf.label}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={toggleSelectAllFiltered}
                            className="h-7 px-3 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {audiencePool.length > 0 && audiencePool.every((i) => selectedKeys.has(i.key))
                              ? `Unselect All (${audiencePool.length})`
                              : audiencePriorityFilter !== 'All'
                                ? `Select All ${audiencePriorityFilter} (${audiencePool.length})`
                                : `Select All (${audiencePool.length})`}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-600">
                            {audienceSource === 'trainers' ? 'Filter Trainers' : 'Filter Students'} ({audiencePool.length})
                          </span>
                          <button
                            type="button"
                            onClick={toggleSelectAllFiltered}
                            className="h-7 px-3 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {audiencePool.length > 0 && audiencePool.every((i) => selectedKeys.has(i.key))
                              ? `Unselect All (${audiencePool.length})`
                              : `Select All (${audiencePool.length})`}
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className={`relative ${audienceSource === 'leads' ? 'sm:col-span-5' : 'sm:col-span-7'}`}>
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={audienceSearch}
                            onChange={(e) => setAudienceSearch(e.target.value)}
                            placeholder="Search name, email..."
                            className="w-full h-8 pl-8 pr-3 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                          />
                        </div>
                        {audienceSource === 'leads' && (
                          <select
                            aria-label="Filter leads by priority"
                            value={audiencePriorityFilter}
                            onChange={(e) => setAudiencePriorityFilter(e.target.value)}
                            className="sm:col-span-3 h-8 px-2.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-700"
                          >
                            <option value="All">All Priorities</option>
                            <option value="Hot">Hot Leads</option>
                            <option value="Warm">Warm Leads</option>
                            <option value="Cold">Cold Leads</option>
                          </select>
                        )}
                        <select
                          aria-label="Filter by course"
                          value={audienceCourseFilter}
                          onChange={(e) => setAudienceCourseFilter(e.target.value)}
                          className={`${audienceSource === 'leads' ? 'sm:col-span-4' : 'sm:col-span-5'} h-8 px-2.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-700`}
                        >
                          <option value="All">All Courses</option>
                          {availableFilterCourses.map((courseName) => (
                            <option key={courseName} value={courseName}>
                              {courseName}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {audiencePool.length === 0 ? (
                          <p className="p-4 text-center text-slate-400">No recipients with valid emails match filter.</p>
                        ) : (
                          audiencePool.map((item) => {
                            const checked = selectedKeys.has(item.key);
                            return (
                              <label
                                key={item.key}
                                className={`flex items-center justify-between gap-3 px-3 py-2 cursor-pointer transition-colors ${
                                  checked ? 'bg-indigo-50/40' : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleSelectKey(item.key)}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                                  />
                                  <div className="min-w-0 flex items-baseline gap-2 truncate">
                                    <span className="font-bold text-slate-900 shrink-0">{item.name || 'Unnamed'}</span>
                                    <span className="text-[11px] text-slate-500 truncate">{item.email}</span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {item.priority && (
                                    <span
                                      className={`w-12 text-center text-[10px] font-bold py-0.5 rounded border ${
                                        PRIORITY_BADGES[item.priority] || PRIORITY_BADGES.Warm
                                      }`}
                                    >
                                      {item.priority}
                                    </span>
                                  )}
                                  <span
                                    title={item.course || 'General'}
                                    className="max-w-[140px] truncate text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700"
                                  >
                                    {item.course || 'General'}
                                  </span>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Subject & Body */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Subject *</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Next steps for your {{course}} inquiry"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">Message Body *</label>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    {['{{name}}', '{{course}}', '{{counselor}}'].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setBody((prev) => `${prev}${prev ? ' ' : ''}${v}`)}
                        className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/70 font-mono font-semibold hover:bg-indigo-100"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={5}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your message here... Use {{name}}, {{course}}, {{counselor}} for personalization."
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold rounded-lg shadow-sm transition-all"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {sending
                      ? 'Sending via Brevo...'
                      : sendMode === 'bulk'
                        ? `Send Campaign (${selectedBulkRecipients.length})`
                        : 'Send Email via Brevo'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Branded Email Preview */}
          <div className="lg:col-span-5">
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden sticky top-6">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                  Live Brevo Email Preview
                </span>
                <span className="text-[11px] text-slate-400">Branded HTML</span>
              </div>
              <div className="p-5 bg-slate-100/70 space-y-3">
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-white shadow-xs">
                  <div className="bg-indigo-600 px-5 py-4 text-white">
                    <div className="text-sm font-bold">EduPulse Academy</div>
                    <div className="text-xs text-indigo-100 mt-0.5">{previewSubject}</div>
                  </div>
                  <div className="p-5 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap min-h-[180px]">
                    {previewBody}
                  </div>
                  <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500">
                    Sent by <strong>EduPulse CRM</strong>
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-3.5 text-[11px] text-slate-600 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Dispatch Mode</span>
                    <span className="font-semibold text-indigo-700">
                      {sendMode === 'bulk' ? 'Bulk Campaign' : 'Individual Email'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Target Audience</span>
                    <span className="font-semibold text-slate-900">
                      {sendMode === 'bulk'
                        ? `${selectedBulkRecipients.length} Selected${
                            audienceSource === 'leads' && audiencePriorityFilter !== 'All'
                              ? ` (${audiencePriorityFilter} Leads)`
                              : ''
                          }`
                        : indEmail || 'Enter recipient'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Previewing For</span>
                    <span className="font-medium text-slate-800 truncate max-w-[200px]">
                      {previewRecipient.name || 'Student'}
                      {previewRecipient.course ? ` • ${previewRecipient.course}` : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* SUB-TAB 2: TEMPLATES */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {templates.map((tpl) => (
            <div key={tpl.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/70 mb-2">
                      {tpl.category}
                    </span>
                    <h3 className="font-bold text-slate-900 text-sm">{tpl.name}</h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditTemplateModal(tpl)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                      title="Edit Template"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {isDirector && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Delete Template"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs font-semibold text-slate-700 mt-2 line-clamp-1">{tpl.subject}</p>
                <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-3 whitespace-pre-wrap">{tpl.body}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  applyTemplate(String(tpl.id));
                  setSubTab('compose');
                }}
                className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-lg border border-indigo-200/70 transition-colors"
              >
                Use This Template →
              </button>
            </div>
          ))}
        </div>
      )}

      {/* SUB-TAB 3: HISTORY */}
      {subTab === 'history' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800">
              Recent Campaigns ({campaigns.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Campaign</th>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Audience</th>
                    <th className="px-4 py-3">Delivered</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {campaigns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">No campaigns sent yet.</td>
                    </tr>
                  ) : (
                    campaigns.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-bold text-slate-900">{c.campaign_name}</td>
                        <td className="px-4 py-3 text-slate-600">{c.subject}</td>
                        <td className="px-4 py-3 capitalize text-slate-600">{c.audience_type}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">
                          {c.sent_count} / {c.total_recipients}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                            {c.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800">
              Brevo Delivery Logs ({history.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-slate-400">No email logs yet.</td>
                    </tr>
                  ) : (
                    history.map((h) => (
                      <tr key={h.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{h.recipient_name || h.recipient_email}</div>
                          <div className="text-[11px] text-slate-500">{h.recipient_email}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{h.subject}</td>
                        <td className="px-4 py-3 capitalize text-slate-500">{h.email_type}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              h.status === 'sent'
                                ? 'bg-emerald-50 text-emerald-700'
                                : h.status === 'skipped'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {h.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: INBOX & REPLIES (Students, Trainers, Leads) */}
      {subTab === 'inbox' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `All (${inboxMessages.length})` },
                { id: 'student', label: `Students (${inboxMessages.filter((m) => m.sender_role === 'student').length})` },
                { id: 'trainer', label: `Trainers (${inboxMessages.filter((m) => m.sender_role === 'trainer').length})` },
                { id: 'lead', label: `Leads (${inboxMessages.filter((m) => m.sender_role === 'lead').length})` },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setInboxRoleFilter(pill.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold border transition-colors ${
                    inboxRoleFilter === pill.id
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncInbox}
                disabled={syncingInbox}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingInbox ? 'animate-spin' : ''}`} />
                <span>{syncingInbox ? 'Syncing...' : 'Sync Replies'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowWebhookHelp((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                {showWebhookHelp ? 'Hide Inbound Setup' : 'Brevo Inbound Setup'}
              </button>
              <button
                type="button"
                onClick={loadEmailData}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {syncStatusMsg && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700">
              {syncStatusMsg}
            </div>
          )}

          {!imapConfigured && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              <strong>Gmail IMAP Sync not configured yet:</strong> Add <code className="px-1 bg-amber-100 rounded">IMAP_HOST=imap.gmail.com</code>, <code className="px-1 bg-amber-100 rounded">IMAP_USER</code>, and <code className="px-1 bg-amber-100 rounded">IMAP_PASS</code> (16-char Gmail App Password) in <code className="px-1 bg-amber-100 rounded">server/.env</code> to pull real Gmail replies with <strong>Sync Replies</strong>.
            </div>
          )}

          {showWebhookHelp && (
            <div className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 text-xs space-y-2">
              <div className="font-bold text-indigo-950">Brevo Inbound Email Webhook URL</div>
              <p className="text-indigo-800">
                To receive real replies from Students &amp; Trainers directly in this Inbox, configure Brevo Inbound Parsing to POST to:
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 text-indigo-900 font-mono text-[11px]">
                  {`${typeof window !== 'undefined' ? window.location.origin : ''}/api/webhooks/brevo/inbound`}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/api/webhooks/brevo/inbound`;
                    navigator.clipboard?.writeText(url);
                    setCopiedWebhook(true);
                    setTimeout(() => setCopiedWebhook(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedWebhook ? 'Copied' : 'Copy URL'}</span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Message List */}
            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800">
                Received Emails &amp; Replies ({filteredInboxMessages.length})
              </div>
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
                {filteredInboxMessages.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No inbound emails or replies received yet.
                  </div>
                ) : (
                  filteredInboxMessages.map((m) => {
                    const isSelected = selectedInbound?.id === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectInbound(m)}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors space-y-1 ${
                          isSelected ? 'bg-indigo-50/70' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!m.is_read && <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />}
                            <span className="font-bold text-slate-900 text-xs truncate">
                              {m.sender_name || m.sender_email}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                              m.sender_role === 'student'
                                ? 'bg-emerald-50 text-emerald-700'
                                : m.sender_role === 'trainer'
                                  ? 'bg-violet-50 text-violet-700'
                                  : m.sender_role === 'lead'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {m.sender_role || 'contact'}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-slate-700 truncate">{m.subject}</div>
                        <div className="text-[11px] text-slate-500 truncate">{m.body_text || '(HTML email)'}</div>
                        <div className="text-[10px] text-slate-400">
                          {m.received_at ? new Date(m.received_at).toLocaleString() : ''}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Reader & Reply Pane */}
            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between min-h-[420px]">
              {!selectedInbound ? (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-xs">
                  <Inbox className="w-8 h-8 mb-2 opacity-40" />
                  <p>Select an email from the left to read and reply.</p>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="pb-3 border-b border-slate-100 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{selectedInbound.subject}</h3>
                      <p className="text-slate-600 mt-0.5">
                        From: <strong>{selectedInbound.sender_name}</strong> &lt;{selectedInbound.sender_email}&gt;
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Received: {selectedInbound.received_at ? new Date(selectedInbound.received_at).toLocaleString() : ''}
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold uppercase text-[10px]">
                      {selectedInbound.sender_role}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                    {selectedInbound.body_text || 'No plain text body provided.'}
                  </div>

                  <form onSubmit={handleSendInboxReply} className="space-y-2.5 pt-2 border-t border-slate-100">
                    <label className="block font-bold text-slate-700">
                      Reply to {selectedInbound.sender_name || selectedInbound.sender_email}
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write your reply here (sent via Brevo)..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {replyFeedback && (
                      <div className="text-[11px] font-semibold text-indigo-700">{replyFeedback}</div>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={replying}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-60"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>{replying ? 'Sending...' : 'Send Reply'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Template Create/Edit Modal */}
      {isTemplateModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveTemplate}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-sm text-slate-900">
                {editingTemplate ? 'Edit Email Template' : 'Create Reusable Template'}
              </h3>
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Template Name *</label>
                <input
                  type="text"
                  required
                  value={tplForm.name}
                  onChange={(e) => setTplForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Scholarship Offer"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Category</label>
                <select
                  value={tplForm.category}
                  onChange={(e) => setTplForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Subject *</label>
              <input
                type="text"
                required
                value={tplForm.subject}
                onChange={(e) => setTplForm((p) => ({ ...p, subject: e.target.value }))}
                placeholder="Subject line..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Body * <span className="font-normal text-slate-400">(supports &#123;&#123;name&#125;&#125;, &#123;&#123;course&#125;&#125;, &#123;&#123;counselor&#125;&#125;)</span>
              </label>
              <textarea
                rows={6}
                required
                value={tplForm.body}
                onChange={(e) => setTplForm((p) => ({ ...p, body: e.target.value }))}
                placeholder="Hi {{name}}, ..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="px-3.5 py-2 font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTpl}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{savingTpl ? 'Saving...' : 'Save Template'}</span>
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
}
