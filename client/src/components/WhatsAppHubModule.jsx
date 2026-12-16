import React, { useState, useEffect } from 'react';
import {
  Send,
  Copy,
  ExternalLink,
  QrCode,
  CheckCircle2,
  RefreshCw,
  LogOut,
  Wifi,
  WifiOff,
  UserPlus,
  Receipt,
  GraduationCap,
  ShieldCheck,
  Zap,
  AlertCircle,
  Flame,
  Sun,
  Snowflake,
  Users,
  Sparkles
} from 'lucide-react';

const defaultTemplates = [
  {
    id: 'demo_invite',
    title: 'Demo Session Invitation',
    category: 'Lead Follow-up',
    subject: 'Complimentary Expert Session',
    message:
      'Hello {{name}}, welcome to Progressive Careers! We have reserved your seat for the upcoming practical demo session for the {{course}} program. Please confirm if this time suits you.'
  },
  {
    id: 'fee_reminder',
    title: 'Tuition Fee Due Notice',
    category: 'Billing & Accounts',
    subject: 'Tuition Installment Reminder',
    message:
      'Dear {{name}}, this is a gentle reminder from Progressive Careers Accounts regarding your remaining course tuition balance of ₹{{amount}} for {{course}}. Kindly complete the payment to maintain uninterrupted access to classes and portal.'
  },
  {
    id: 'batch_welcome',
    title: 'Batch Allotment & Onboarding',
    category: 'Admissions',
    subject: 'Welcome to Your Cohort',
    message:
      'Congratulations {{name}}! Your admission to {{course}} is confirmed. Your assigned batch is {{batchName}}. Classes begin on {{startDate}}. Please arrive 15 minutes early.'
  }
];

const CUTOFF_STORAGE_KEY = 'edupulse_new_leads_cutoff_ts';
const SENT_IDS_STORAGE_KEY = 'edupulse_sent_lead_ids';
const IGNORED_OLD_IDS_KEY = 'edupulse_ignored_old_lead_ids';
const OLD_LEADS_LOCKED_KEY = 'edupulse_old_leads_locked';

const getLeadTemp = (lead) => {
  const raw = String(lead?.temperature || lead?.priority || lead?.leadType || lead?.category || '').toLowerCase();
  if (raw.includes('hot')) return 'hot';
  if (raw.includes('warm')) return 'warm';
  if (raw.includes('cold')) return 'cold';

  const status = String(lead?.status || '').toLowerCase();
  if (status.includes('hot') || status.includes('demo') || status.includes('interested') || status.includes('ready')) {
    return 'hot';
  }
  if (status.includes('cold') || status.includes('lost') || status.includes('closed') || status.includes('not')) {
    return 'cold';
  }
  return 'warm';
};

export default function WhatsAppHubModule({ leads = [], students = [], templates = defaultTemplates }) {
  const [selectedTemplateId, setSelectedTemplateId] = useState(templates[0]?.id || 'demo_invite');
  const [recipientType, setRecipientType] = useState('leads'); // 'leads' | 'students' | 'pending_fees'
  const [leadFilter, setLeadFilter] = useState('all'); // 'all' | 'hot' | 'warm' | 'cold'
  const [selectedRecipientId, setSelectedRecipientId] = useState('');
  const [customPhone, setCustomPhone] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [copiedToast, setCopiedToast] = useState(false);

  // Cutoff timestamp: ignores old leads created before setup
  const [cutoffTimestamp] = useState(() => {
    try {
      const saved = localStorage.getItem(CUTOFF_STORAGE_KEY);
      if (saved) return Number(saved);
      const now = Date.now();
      localStorage.setItem(CUTOFF_STORAGE_KEY, String(now));
      return now;
    } catch {
      return Date.now();
    }
  });

  // Track already-messaged lead IDs so they never receive duplicate bulk messages
  const [messagedLeadIds, setMessagedLeadIds] = useState(() => {
    try {
      const saved = localStorage.getItem(SENT_IDS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Lock existing old database leads so only leads added after setup enter the queue
  const [ignoredOldLeadIds, setIgnoredOldLeadIds] = useState(() => {
    try {
      const savedOld = localStorage.getItem(IGNORED_OLD_IDS_KEY);
      if (savedOld) return JSON.parse(savedOld);
      if (leads.length > 0) {
        const currentIds = leads.map((l) => String(l.id));
        localStorage.setItem(IGNORED_OLD_IDS_KEY, JSON.stringify(currentIds));
        localStorage.setItem(OLD_LEADS_LOCKED_KEY, 'true');
        return currentIds;
      }
      return [];
    } catch {
      return (leads || []).map((l) => String(l.id));
    }
  });

  useEffect(() => {
    if (leads.length > 0) {
      try {
        const initialized = localStorage.getItem(OLD_LEADS_LOCKED_KEY);
        if (!initialized) {
          const ids = leads.map((l) => String(l.id));
          setIgnoredOldLeadIds(ids);
          localStorage.setItem(IGNORED_OLD_IDS_KEY, JSON.stringify(ids));
          localStorage.setItem(OLD_LEADS_LOCKED_KEY, 'true');
        }
      } catch {
        // Ignore storage errors
      }
    }
  }, [leads]);

  const markLeadAsMessaged = (ids) => {
    setMessagedLeadIds((prev) => {
      const updated = Array.from(new Set([...prev, ...ids.map(String)]));
      try {
        localStorage.setItem(SENT_IDS_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage errors
      }
      return updated;
    });
  };

  // Live Gateway State
  const [waState, setWaState] = useState({
    status: 'INITIALIZING',
    qrCode: null,
    connectedNumber: null
  });
  const [sendingDirect, setSendingDirect] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(null);
  const [sendStatus, setSendStatus] = useState(null);

  const pendingFeeStudents = students.filter((s) => Number(s.feeDue || 0) > 0);

  // ONLY newly added leads (not in locked old list & not already messaged)
  const newlyAddedLeads = leads.filter((l) => {
    const idStr = String(l.id);
    if (ignoredOldLeadIds.includes(idStr)) return false;
    if (messagedLeadIds.includes(idStr)) return false;

    const createdMs = l.createdAt ? new Date(l.createdAt).getTime() : Number(l.id);
    if (!Number.isNaN(createdMs) && createdMs > 1700000000000 && createdMs < cutoffTimestamp - 5000) {
      return false;
    }
    return true;
  });

  const hotLeads = newlyAddedLeads.filter((l) => getLeadTemp(l) === 'hot');
  const warmLeads = newlyAddedLeads.filter((l) => getLeadTemp(l) === 'warm');
  const coldLeads = newlyAddedLeads.filter((l) => getLeadTemp(l) === 'cold');

  const filteredLeads =
    leadFilter === 'hot'
      ? hotLeads
      : leadFilter === 'warm'
        ? warmLeads
        : leadFilter === 'cold'
          ? coldLeads
          : newlyAddedLeads;

  const currentTemplate = templates.find((t) => t.id === selectedTemplateId) || templates[0];
  const recipientList =
    recipientType === 'leads'
      ? filteredLeads
      : recipientType === 'pending_fees'
        ? pendingFeeStudents
        : students;

  // Keep selectedRecipientId synced whenever filter or recipient list changes
  useEffect(() => {
    if (recipientList.length === 0) {
      if (selectedRecipientId !== '') setSelectedRecipientId('');
      return;
    }
    const exists = recipientList.some((r) => String(r.id) === String(selectedRecipientId));
    if (!exists) {
      setSelectedRecipientId(String(recipientList[0].id));
    }
  }, [recipientList, selectedRecipientId]);

  const selectedRecipient =
    recipientList.find((r) => String(r.id) === String(selectedRecipientId)) || recipientList[0];

  useEffect(() => {
    let active = true;
    const fetchStatus = async () => {
      try {
        const res = await fetch('/api/whatsapp/status', { credentials: 'include' });
        if (res.ok && active) {
          const data = await res.json();
          setWaState(data);
        }
      } catch {
        // Ignore transient polling errors
      }
    };
    fetchStatus();
    const timer = setInterval(fetchStatus, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const getCsrfToken = async () => {
    try {
      const res = await fetch('/api/auth/csrf', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        return data.csrfToken || '';
      }
    } catch {
      // Ignore
    }
    return '';
  };

  const formatMessageForRecipient = (recipient) => {
    if (!currentTemplate) return '';
    let text = currentTemplate.message;
    text = text.replace(/{{name}}/g, recipient?.name || 'Student');
    text = text.replace(/{{course}}/g, recipient?.course || 'Certification Program');
    text = text.replace(/{{amount}}/g, Number(recipient?.feeDue || 0).toLocaleString('en-IN'));
    text = text.replace(/{{studentId}}/g, recipient?.studentId || 'N/A');
    text = text.replace(/{{batchName}}/g, recipient?.batch || 'Assigned Cohort');
    text = text.replace(/{{startDate}}/g, 'Upcoming Scheduled Date');
    return text;
  };

  const activeMessage = customMessage !== '' ? customMessage : formatMessageForRecipient(selectedRecipient);
  const targetPhone = customPhone.trim() || selectedRecipient?.phone || '';

  const handleDirectAutoSend = async () => {
    if (!targetPhone || !activeMessage) return;
    setSendingDirect(true);
    setSendStatus(null);
    try {
      const csrfToken = await getCsrfToken();
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({ phone: targetPhone, message: activeMessage })
      });
      const data = await res.json();
      if (data.success) {
        if (selectedRecipient?.id && !customPhone.trim() && recipientType === 'leads') {
          markLeadAsMessaged([selectedRecipient.id]);
        }
        setSendStatus({ type: 'success', text: `Sent directly to ${targetPhone}!` });
      } else {
        setSendStatus({ type: 'error', text: data.error || 'Failed to send message' });
      }
    } catch {
      setSendStatus({ type: 'error', text: 'Server connection error' });
    } finally {
      setSendingDirect(false);
    }
  };

  // Safe Bulk Send: Sends ONLY to Newly Added Leads in the selected filter
  const handleBulkSendToFiltered = async () => {
    const validContacts = recipientList.filter((r) => r?.phone);
    if (validContacts.length === 0) return;

    const previewList = validContacts
      .map((c, idx) => `${idx + 1}. ${c.name} (${c.phone})`)
      .join('\n');

    const confirmed = window.confirm(
      `Send WhatsApp message ONLY to these ${validContacts.length} newly added lead(s)?\n\n${previewList}`
    );
    if (!confirmed) return;

    setSendingDirect(true);
    setSendStatus(null);
    let sentCount = 0;
    const newlySentIds = [];

    try {
      const csrfToken = await getCsrfToken();
      for (let i = 0; i < validContacts.length; i++) {
        const contact = validContacts[i];
        setBulkProgress(`Sending ${i + 1} of ${validContacts.length} to ${contact.name} (${contact.phone})...`);

        const personalizedMsg =
          customMessage !== ''
            ? customMessage
                .replace(/{{name}}/g, contact.name || 'Student')
                .replace(/{{course}}/g, contact.course || 'Certification Program')
            : formatMessageForRecipient(contact);

        const res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-csrf-token': csrfToken
          },
          body: JSON.stringify({ phone: contact.phone, message: personalizedMsg })
        });
        const data = await res.json();
        if (data.success) {
          sentCount++;
          newlySentIds.push(String(contact.id));
        }

        if (i < validContacts.length - 1) {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }

      if (recipientType === 'leads' && newlySentIds.length > 0) {
        markLeadAsMessaged(newlySentIds);
      }

      setSendStatus({
        type: 'success',
        text: `Sent safely to ${sentCount} of ${validContacts.length} newly added lead(s)!`
      });
    } catch {
      setSendStatus({ type: 'error', text: 'Bulk send interrupted due to server error.' });
    } finally {
      setBulkProgress(null);
      setSendingDirect(false);
    }
  };

  const handleSendPendingFeeReminder = async () => {
    if (!selectedRecipient || Number(selectedRecipient.feeDue || 0) <= 0) return;
    setSendingDirect(true);
    setSendStatus(null);
    try {
      const csrfToken = await getCsrfToken();
      const res = await fetch('/api/whatsapp/remind-fee', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken
        },
        body: JSON.stringify({
          phone: selectedRecipient.phone,
          studentName: selectedRecipient.name,
          course: selectedRecipient.course,
          dueFee: selectedRecipient.feeDue
        })
      });
      const data = await res.json();
      if (data.success) {
        setSendStatus({
          type: 'success',
          text: `Fee due reminder (₹${Number(selectedRecipient.feeDue).toLocaleString('en-IN')}) sent to ${selectedRecipient.name}!`
        });
      } else {
        setSendStatus({ type: 'error', text: data.error || 'Failed to send fee reminder' });
      }
    } catch {
      setSendStatus({ type: 'error', text: 'Server connection error' });
    } finally {
      setSendingDirect(false);
    }
  };

  const handleSendWhatsAppWeb = () => {
    if (!targetPhone) return;
    const digits = String(targetPhone).replace(/\D/g, '');
    const phone = digits.length === 10 ? `91${digits}` : digits;
    if (!phone) return;
    const encoded = encodeURIComponent(activeMessage);
    window.open(`https://wa.me/${phone}?text=${encoded}`, '_blank');
  };

  const handleDisconnect = async () => {
    const csrfToken = await getCsrfToken();
    await fetch('/api/whatsapp/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'x-csrf-token': csrfToken }
    });
    setWaState({ status: 'DISCONNECTED', qrCode: null, connectedNumber: null });
  };

  const handleCopy = () => {
    if (!activeMessage) return;
    navigator.clipboard.writeText(activeMessage);
    setCopiedToast(true);
    setTimeout(() => setCopiedToast(false), 2500);
  };

  const isConnected = waState.status === 'CONNECTED';
  const filterLabel =
    recipientType === 'leads'
      ? leadFilter === 'hot'
        ? 'New Hot Leads'
        : leadFilter === 'warm'
          ? 'New Warm Leads'
          : leadFilter === 'cold'
            ? 'New Cold Leads'
            : 'All New Leads'
      : recipientType === 'pending_fees'
        ? 'Fee Due Students'
        : 'All Students';

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Smart Communication & Automation
            </h1>
            {isConnected ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Wifi className="w-3.5 h-3.5" />
                Auto-Gateway Connected (+{waState.connectedNumber})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                <WifiOff className="w-3.5 h-3.5" />
                Gateway: {waState.status}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Old database leads are locked out for safety — only newly added leads appear in the Leads queue below.
          </p>
        </div>

        {isConnected && (
          <button
            onClick={handleDisconnect}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors self-start"
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect WhatsApp
          </button>
        )}
      </div>

      {/* Balanced 3-Column Live QR Connection Banner */}
      {!isConnected && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs grid grid-cols-1 lg:grid-cols-12 items-center gap-6">
          <div className="lg:col-span-3 flex justify-center">
            <div className="w-44 h-44 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 flex items-center justify-center shrink-0 overflow-hidden">
              {waState.status === 'QR_READY' && waState.qrCode ? (
                <img src={waState.qrCode} alt="Scan WhatsApp QR" className="w-40 h-40 object-contain" />
              ) : (
                <div className="text-center p-4">
                  <RefreshCw className="w-6 h-6 text-emerald-600 animate-spin mx-auto mb-2" />
                  <p className="text-[11px] font-semibold text-slate-600">Generating QR Code...</p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3 text-center lg:text-left">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 uppercase tracking-wider">
              <QrCode className="w-4 h-4" />
              WhatsApp Gateway
            </div>
            <h3 className="text-lg font-bold text-slate-900 leading-snug">
              Connect Official WhatsApp Account
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Scan the QR code to pair your institute WhatsApp session for real-time communication and automated notifications.
            </p>
            <div className="pt-1 flex flex-wrap items-center justify-center lg:justify-start gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                End-to-End Encrypted
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                <Zap className="w-3.5 h-3.5 text-amber-500" />
                Persistent Session
              </span>
            </div>
          </div>

          <div className="lg:col-span-4 lg:border-l lg:border-slate-200 lg:pl-6 space-y-2.5">
            <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50/90 border border-slate-200/80">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <UserPlus className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800">1. New Inquiry Welcome</p>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    Auto
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">Instant reply on QR / form lead</p>
              </div>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50/90 border border-slate-200/80">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800">2. Admission Confirmation</p>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                    Auto
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">Sends Admission No. & batch details</p>
              </div>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50/90 border border-slate-200/80">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800">3. Fee Receipt & Due Alert</p>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                    Auto
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">Receipt on payment & due reminders</p>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Templates Picker */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-xs">
          <h3 className="font-bold text-slate-900 text-sm">Message Templates</h3>
          <div className="space-y-2">
            {templates.map((tmpl) => {
              const isSelected = selectedTemplateId === tmpl.id;
              return (
                <button
                  key={tmpl.id}
                  onClick={() => {
                    setSelectedTemplateId(tmpl.id);
                    setCustomMessage('');
                  }}
                  className={`w-full text-left p-3 rounded-lg border text-xs transition-all ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/50 text-emerald-900'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold">{tmpl.title}</span>
                    <span className="text-[10px] uppercase font-semibold text-slate-400">{tmpl.category}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2">{tmpl.subject}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Composer & Preview */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6 space-y-5 shadow-xs flex flex-col justify-between">
          <div className="space-y-4">
            <h3 className="font-bold text-slate-900 text-sm">Compose & Personalize Message</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Recipient Group
                </label>
                <div className="flex bg-slate-100 p-1 rounded-lg gap-1">
                  <button
                    onClick={() => {
                      setRecipientType('leads');
                      setLeadFilter('all');
                      setSelectedRecipientId(newlyAddedLeads[0]?.id ? String(newlyAddedLeads[0].id) : '');
                      setSelectedTemplateId('demo_invite');
                      setCustomPhone('');
                      setCustomMessage('');
                    }}
                    className={`flex-1 py-1.5 px-2 rounded font-bold text-[11px] transition-all ${
                      recipientType === 'leads'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    New Leads ({newlyAddedLeads.length})
                  </button>
                  <button
                    onClick={() => {
                      setRecipientType('pending_fees');
                      setSelectedRecipientId(pendingFeeStudents[0]?.id ? String(pendingFeeStudents[0].id) : '');
                      setSelectedTemplateId('fee_reminder');
                      setCustomPhone('');
                      setCustomMessage('');
                    }}
                    className={`flex-1 py-1.5 px-2 rounded font-bold text-[11px] transition-all ${
                      recipientType === 'pending_fees'
                        ? 'bg-white text-amber-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Fee Due ({pendingFeeStudents.length})
                  </button>
                  <button
                    onClick={() => {
                      setRecipientType('students');
                      setSelectedRecipientId(students[0]?.id ? String(students[0].id) : '');
                      setSelectedTemplateId('batch_welcome');
                      setCustomPhone('');
                      setCustomMessage('');
                    }}
                    className={`flex-1 py-1.5 px-2 rounded font-bold text-[11px] transition-all ${
                      recipientType === 'students'
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    All Students ({students.length})
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Select Recipient Contact
                </label>
                <select
                  value={selectedRecipientId}
                  onChange={(e) => {
                    setSelectedRecipientId(e.target.value);
                    setCustomPhone('');
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {recipientList.length === 0 ? (
                    <option value="">No newly added leads pending</option>
                  ) : (
                    recipientList.map((r) => {
                      const tempBadge =
                        recipientType === 'leads' ? ` [${getLeadTemp(r).toUpperCase()}]` : '';
                      return (
                        <option key={r.id} value={String(r.id)}>
                          {r.name} ({r.phone}) — {r.course}
                          {tempBadge}
                          {Number(r.feeDue || 0) > 0 ? ` [Due: ₹${Number(r.feeDue).toLocaleString('en-IN')}]` : ''}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>
            </div>

            {/* Filter Newly Added Leads by All / Hot / Warm / Cold */}
            {recipientType === 'leads' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  Newly Added Leads Filter:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLeadFilter('all');
                      setSelectedRecipientId(newlyAddedLeads[0]?.id ? String(newlyAddedLeads[0].id) : '');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      leadFilter === 'all'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All New ({newlyAddedLeads.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLeadFilter('hot');
                      setSelectedRecipientId(hotLeads[0]?.id ? String(hotLeads[0].id) : '');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      leadFilter === 'hot'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                        : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5" />
                    Hot ({hotLeads.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLeadFilter('warm');
                      setSelectedRecipientId(warmLeads[0]?.id ? String(warmLeads[0].id) : '');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      leadFilter === 'warm'
                        ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                        : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    Warm ({warmLeads.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLeadFilter('cold');
                      setSelectedRecipientId(coldLeads[0]?.id ? String(coldLeads[0].id) : '');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      leadFilter === 'cold'
                        ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                        : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                    }`}
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    Cold ({coldLeads.length})
                  </button>
                </div>
              </div>
            )}

            <div className="text-xs">
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Or Enter Any 10-Digit Number Directly (For Quick Testing)
              </label>
              <input
                type="tel"
                placeholder="e.g. 9876543210"
                value={customPhone}
                onChange={(e) => setCustomPhone(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 text-xs">
                <label className="font-bold text-slate-700">Live Message Content</label>
                <span className="text-slate-400 text-[11px]">Variables are dynamically populated</span>
              </div>
              <textarea
                rows={5}
                value={activeMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Compose WhatsApp message..."
                className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 leading-relaxed"
              />
            </div>

            {bulkProgress && (
              <div className="p-3 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                <span>{bulkProgress}</span>
              </div>
            )}

            {sendStatus && (
              <div
                className={`p-3 rounded-lg text-xs font-semibold flex items-center gap-2 ${
                  sendStatus.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{sendStatus.text}</span>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <button
              onClick={handleCopy}
              disabled={!activeMessage}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5"
            >
              <Copy className="w-4 h-4" />
              <span>{copiedToast ? 'Copied!' : 'Copy Text'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Bulk Send Button: ONLY targets newly added leads */}
              {recipientList.length > 0 && (
                <button
                  onClick={handleBulkSendToFiltered}
                  disabled={sendingDirect || !isConnected}
                  title={!isConnected ? 'Scan QR code above first to enable bulk send' : ''}
                  className="flex items-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-xs transition-all"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    Send to {filterLabel} ({recipientList.length})
                  </span>
                </button>
              )}

              {/* Fee Due Reminder Button */}
              {recipientType === 'pending_fees' && (
                <button
                  onClick={handleSendPendingFeeReminder}
                  disabled={
                    sendingDirect ||
                    !isConnected ||
                    !selectedRecipient ||
                    Number(selectedRecipient.feeDue || 0) <= 0
                  }
                  className="flex items-center gap-1.5 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-xs transition-all"
                >
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>
                    Send Fee Due Reminder
                    {selectedRecipient && Number(selectedRecipient.feeDue || 0) > 0
                      ? ` (₹${Number(selectedRecipient.feeDue).toLocaleString('en-IN')})`
                      : ''}
                  </span>
                </button>
              )}

              <button
                onClick={handleSendWhatsAppWeb}
                disabled={!targetPhone}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open WhatsApp Web</span>
              </button>

              <button
                onClick={handleDirectAutoSend}
                disabled={!targetPhone || sendingDirect || !isConnected}
                title={!isConnected ? 'Scan QR code above first to enable direct send' : ''}
                className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
              >
                <Send className="w-4 h-4" />
                <span>{sendingDirect ? 'Sending...' : 'Send Directly via Gateway'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}