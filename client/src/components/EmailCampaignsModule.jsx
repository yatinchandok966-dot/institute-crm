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
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const CATEGORIES = ['Follow-up', 'Welcome', 'Fee Reminder', 'Batch Announcement', 'Marketing'];

export default function EmailCampaignsModule({
  leads = [],
  students = [],
  courses = [],
  userRole = 'director',
}) {
  const isDirector = userRole === 'director' || userRole === 'superadmin';
  const [subTab, setSubTab] = useState('compose'); // 'compose' | 'templates' | 'history'
  const [brevoStatus, setBrevoStatus] = useState({ configured: true, senderEmail: '' });
  const [templates, setTemplates] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sendResult, setSendResult] = useState(null);
  const [sending, setSending] = useState(false);

  // Compose State
  const [sendMode, setSendMode] = useState('individual'); // 'individual' | 'bulk'
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  // Individual Recipient
  const [indEmail, setIndEmail] = useState('');
  const [indName, setIndName] = useState('');
  const [indCourse, setIndCourse] = useState('');

  // Bulk Recipients
  const [audienceSource, setAudienceSource] = useState('leads'); // 'leads' | 'students' | 'custom'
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
      const [statusRes, tplRes, campRes] = await Promise.all([
        apiFetch('/api/email/status').catch(() => null),
        apiFetch('/api/email/templates').catch(() => null),
        apiFetch('/api/email/campaigns').catch(() => null),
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
    }
  };

  const validLeadsWithEmail = useMemo(
    () =>
      (leads || [])
        .filter((l) => l?.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email.trim()))
        .map((l) => ({
          key: `lead_${l.id}`,
          email: l.email.trim(),
          name: l.name || '',
          course: l.course || '',
          counselor: l.counselor || 'Admissions Desk',
          entityType: 'lead',
          entityId: l.id,
        })),
    [leads]
  );

  const validStudentsWithEmail = useMemo(
    () =>
      (students || [])
        .filter((s) => s?.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email.trim()))
        .map((s) => ({
          key: `student_${s.id}`,
          email: s.email.trim(),
          name: s.name || '',
          course: s.course || '',
          counselor: 'Academic Desk',
          entityType: 'student',
          entityId: s.id,
        })),
    [students]
  );

  const audiencePool = useMemo(() => {
    const base = audienceSource === 'students' ? validStudentsWithEmail : validLeadsWithEmail;
    const q = audienceSearch.trim().toLowerCase();
    return base.filter((item) => {
      const courseOk =
        audienceCourseFilter === 'All' ||
        (item.course || '').toLowerCase() === audienceCourseFilter.toLowerCase();
      const qOk =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.course.toLowerCase().includes(q);
      return courseOk && qOk;
    });
  }, [audienceSource, validLeadsWithEmail, validStudentsWithEmail, audienceCourseFilter, audienceSearch]);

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
    const poolList = audienceSource === 'students' ? validStudentsWithEmail : validLeadsWithEmail;
    return poolList.filter((item) => selectedKeys.has(item.key));
  }, [audienceSource, parsedCustomRecipients, validLeadsWithEmail, validStudentsWithEmail, selectedKeys]);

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

    const recipients =
      sendMode === 'individual'
        ? [{ email: indEmail.trim(), name: indName.trim(), course: indCourse.trim() }]
        : selectedBulkRecipients;

    if (recipients.length === 0 || !recipients[0]?.email) {
      setError('Please select or enter at least one valid recipient email.');
      return;
    }

    setSending(true);
    try {
      const res = await apiFetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: sendMode,
          campaignName: campaignName.trim(),
          audienceType: sendMode === 'individual' ? 'individual' : audienceSource,
          templateId: selectedTemplateId ? Number(selectedTemplateId) : null,
          subject: subject.trim(),
          body: body.trim(),
          recipients,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to send email campaign');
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
      ? { name: indName || 'Student', course: indCourse || 'MERN Stack', counselor: 'Admissions Desk' }
      : selectedBulkRecipients[0] || { name: 'Student', course: 'MERN Stack', counselor: 'Admissions Desk' };

  const previewSubject = (subject || 'Email Subject Preview')
    .replace(/\{\{\s*name\s*\}\}/gi, previewRecipient.name || 'Student')
    .replace(/\{\{\s*course\s*\}\}/gi, previewRecipient.course || 'our programs')
    .replace(/\{\{\s*counselor\s*\}\}/gi, previewRecipient.counselor || 'Admissions Desk');

  const previewBody = (body || 'Your email message preview will appear here...')
    .replace(/\{\{\s*name\s*\}\}/gi, previewRecipient.name || 'Student')
    .replace(/\{\{\s*course\s*\}\}/gi, previewRecipient.course || 'our programs')
    .replace(/\{\{\s*counselor\s*\}\}/gi, previewRecipient.counselor || 'Admissions Desk');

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
      <div className="flex items-center gap-2 border-b border-slate-200">
        {[
          { id: 'compose', label: 'Compose & Send', icon: Mail },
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

      {sendResult && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              <strong>{sendResult.campaign?.campaign_name}</strong>: {sendResult.sentCount} sent
              {sendResult.failedCount > 0 ? `, ${sendResult.failedCount} failed` : ''}
              {sendResult.skippedCount > 0 ? `, ${sendResult.skippedCount} skipped (configure BREVO_API_KEY & BREVO_SENDER_EMAIL)` : ''}.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSendResult(null)}
            className="text-emerald-700 hover:underline font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SUB-TAB 1: COMPOSE & SEND */}
      {subTab === 'compose' && (
        <form onSubmit={handleSend} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Composer & Recipients */}
          <div className="lg:col-span-7 space-y-5">
            {/* Mode Toggle & Template Picker */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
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

              {sendMode === 'bulk' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Campaign Name</label>
                  <input
                    type="text"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder="e.g. December MERN Cohort Announcement"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                  />
                </div>
              )}

              {/* Recipient Selection */}
              {sendMode === 'individual' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">Recipient Email *</label>
                    <input
                      type="email"
                      required
                      value={indEmail}
                      onChange={(e) => setIndEmail(e.target.value)}
                      placeholder="student@example.com"
                      list="crm-email-suggestions"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                    <datalist id="crm-email-suggestions">
                      {[...validLeadsWithEmail, ...validStudentsWithEmail].map((item) => (
                        <option key={item.key} value={item.email}>
                          {item.name} ({item.course || item.entityType})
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
              ) : (
                <div className="space-y-3 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <div className="flex items-center gap-1.5">
                      {[
                        { id: 'leads', label: `Leads (${validLeadsWithEmail.length})` },
                        { id: 'students', label: `Students (${validStudentsWithEmail.length})` },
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
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex-1 min-w-[180px]">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={audienceSearch}
                            onChange={(e) => setAudienceSearch(e.target.value)}
                            placeholder="Filter recipients..."
                            className="w-full h-8 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                          />
                        </div>
                        <select
                          value={audienceCourseFilter}
                          onChange={(e) => setAudienceCourseFilter(e.target.value)}
                          className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700"
                        >
                          <option value="All">All Courses</option>
                          {(courses || []).map((c) => (
                            <option key={c.id} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={toggleSelectAllFiltered}
                          className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
                        >
                          {audiencePool.length > 0 && audiencePool.every((i) => selectedKeys.has(i.key))
                            ? 'Unselect All'
                            : 'Select All'}
                        </button>
                      </div>

                      <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {audiencePool.length === 0 ? (
                          <p className="p-4 text-center text-slate-400">No recipients with valid emails match filter.</p>
                        ) : (
                          audiencePool.map((item) => {
                            const checked = selectedKeys.has(item.key);
                            return (
                              <label
                                key={item.key}
                                className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleSelectKey(item.key)}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                  />
                                  <div>
                                    <span className="font-bold text-slate-900">{item.name || item.email}</span>
                                    <span className="text-slate-500 ml-2">{item.email}</span>
                                  </div>
                                </div>
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                  {item.course || 'General'}
                                </span>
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
                  rows={7}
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
              <div className="p-5 bg-slate-100/70">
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
