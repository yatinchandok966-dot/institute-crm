import React, { useState, useEffect, useMemo } from 'react';
import {
  QrCode,
  CheckCircle2,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  UserPlus,
  GraduationCap,
  IndianRupee,
  AlertTriangle,
  Flame,
  Sun,
  Snowflake,
  Users,
  ShieldAlert,
  BellRing
} from 'lucide-react';

const GATEWAY_URL = 'http://localhost:5000';

const TEMPLATES = [
  {
    id: 'demo',
    title: 'Demo Session Invitation',
    tag: 'LEAD FOLLOW-UP',
    body: 'Hello {name}, your complimentary demo session for {course} at Progressive Careers is scheduled! Reply YES to confirm your seat.'
  },
  {
    id: 'fee',
    title: 'Tuition Fee Due Notice',
    tag: 'BILLING & ACCOUNTS',
    body: 'Dear {name}, gentle reminder from Progressive Careers: your balance fee of ₹{due} for {course} is pending. Kindly submit at your earliest convenience.'
  },
  {
    id: 'batch',
    title: 'Batch Timing & Orientation',
    tag: 'ACADEMICS',
    body: 'Welcome {name}! Your classes for {course} start this week at Progressive Careers. Please bring your ID and notebook 10 mins early.'
  }
];

function extractCrmArrays(data) {
  let leads = [];
  let students = [];

  if (Array.isArray(data?.recentLeads) && data.recentLeads.length > 0) {
    leads = data.recentLeads;
  } else if (Array.isArray(data?.leads) && data.leads.length > 0) {
    leads = data.leads;
  }

  if (Array.isArray(data?.students) && data.students.length > 0) {
    students = data.students;
  }

  if (leads.length === 0 || students.length === 0) {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const raw = localStorage.getItem(key);
        if (!raw || (!raw.startsWith('{') && !raw.startsWith('['))) continue;
        const parsed = JSON.parse(raw);

        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (leads.length === 0) {
            if (Array.isArray(parsed.recentLeads) && parsed.recentLeads.length > 0) {
              leads = parsed.recentLeads;
            } else if (Array.isArray(parsed.leads) && parsed.leads.length > 0) {
              leads = parsed.leads;
            }
          }
          if (students.length === 0 && Array.isArray(parsed.students) && parsed.students.length > 0) {
            students = parsed.students;
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  return { leads, students };
}

export default function WhatsAppHubModule({ data, showToast }) {
  const [gatewayStatus, setGatewayStatus] = useState('INITIALIZING');
  const [qrCode, setQrCode] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [liveLeads, setLiveLeads] = useState([]);

  const extracted = useMemo(() => extractCrmArrays(data), [data]);

  // Fetch latest leads directly from backend API so newly added leads always appear immediately
  useEffect(() => {
    let active = true;
    const loadFreshLeads = async () => {
      try {
        const res = await fetch(`${GATEWAY_URL}/api/leads`, { credentials: 'include' });
        const json = await res.json();
        if (active && json?.success && Array.isArray(json.data)) {
          setLiveLeads(json.data);
        }
      } catch {
        // fallback to extracted props/localStorage
      }
    };
    loadFreshLeads();
    const timer = setInterval(loadFreshLeads, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const [recipientGroup, setRecipientGroup] = useState('new-leads'); // 'new-leads' | 'due' | 'students'
  const [leadTempFilter, setLeadTempFilter] = useState('all'); // 'all' | 'hot' | 'warm' | 'cold'
  const [selectedContactPhone, setSelectedContactPhone] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(TEMPLATES[0].id);
  const [messageText, setMessageText] = useState(TEMPLATES[0].body);
  const [sending, setSending] = useState(false);
  const [bulkProgress, setBulkProgress] = useState('');

  const getPhone = (item) => String(item?.phone || item?.mobile || item?.contact || '').trim();
  const getPriorityLabel = (item) => {
    const p = String(item?.priority || item?.leadPriority || item?.temperature || '').trim();
    if (!p) return '';
    return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
  };

  // Combine live API leads with props/localStorage fallback
  const mergedLeads = useMemo(() => {
    const base = liveLeads.length > 0 ? liveLeads : extracted.leads;
    return base.filter((l) => getPhone(l).replace(/\D/g, '').length >= 10);
  }, [liveLeads, extracted.leads]);

  // Strictly show ONLY leads whose status is "New" (old/contacted/converted leads blocked)
  const newlyAddedLeads = useMemo(() => {
    return mergedLeads.filter((l) => {
      const st = String(l.status || l.leadStatus || l.stage || '').toLowerCase();
      return l.isNew === true || st === 'new' || st === 'inquiry' || st === 'fresh';
    });
  }, [mergedLeads]);

  const hotNewLeads = useMemo(
    () =>
      newlyAddedLeads.filter(
        (l) => String(l.priority || l.leadPriority || l.temperature || '').toLowerCase() === 'hot'
      ),
    [newlyAddedLeads]
  );
  const warmNewLeads = useMemo(
    () =>
      newlyAddedLeads.filter(
        (l) => String(l.priority || l.leadPriority || l.temperature || '').toLowerCase() === 'warm'
      ),
    [newlyAddedLeads]
  );
  const coldNewLeads = useMemo(
    () =>
      newlyAddedLeads.filter(
        (l) => String(l.priority || l.leadPriority || l.temperature || '').toLowerCase() === 'cold'
      ),
    [newlyAddedLeads]
  );

  const filteredNewLeads = useMemo(() => {
    if (leadTempFilter === 'hot') return hotNewLeads;
    if (leadTempFilter === 'warm') return warmNewLeads;
    if (leadTempFilter === 'cold') return coldNewLeads;
    return newlyAddedLeads;
  }, [leadTempFilter, newlyAddedLeads, hotNewLeads, warmNewLeads, coldNewLeads]);

  const students = extracted.students;
  const feeDueStudents = useMemo(
    () =>
      students.filter((s) => {
        const due = Number(s.feeDue ?? s.dueFee ?? 0);
        return due > 0;
      }),
    [students]
  );

  const activeContacts =
    recipientGroup === 'new-leads'
      ? filteredNewLeads
      : recipientGroup === 'due'
      ? feeDueStudents
      : students;

  // Reset selected contact if it's no longer in the filtered list
  useEffect(() => {
    if (
      selectedContactPhone &&
      !activeContacts.some((c) => getPhone(c) === selectedContactPhone)
    ) {
      setSelectedContactPhone('');
    }
  }, [activeContacts, selectedContactPhone]);

  const fetchGatewayStatus = async () => {
    try {
      const res = await fetch(`${GATEWAY_URL}/api/whatsapp/status`);
      const json = await res.json();
      if (json.success || json.status) {
        setGatewayStatus(json.status);
        setQrCode(json.qrCode || json.qr || null);
      }
    } catch {
      setGatewayStatus('OFFLINE');
      setQrCode(null);
    }
  };

  useEffect(() => {
    fetchGatewayStatus();
    const interval = setInterval(fetchGatewayStatus, 3000);
    return () => clearInterval(interval);
  }, []);

  const personalizeMessage = (templateBody, contact) => {
    if (!contact) return templateBody;
    const dueVal = Number(contact.feeDue ?? contact.dueFee ?? 0);
    return templateBody
      .replace(/\{name\}/g, contact.name || contact.studentName || 'Student')
      .replace(/\{course\}/g, contact.course || contact.interestedCourse || 'your course')
      .replace(/\{due\}/g, dueVal.toLocaleString('en-IN'));
  };

  const handleRestartGateway = async () => {
    setIsRefreshing(true);
    try {
      await fetch(`${GATEWAY_URL}/api/whatsapp/restart`, { method: 'POST' });
      setGatewayStatus('INITIALIZING');
      setQrCode(null);
      if (showToast) showToast('Refreshing WhatsApp QR session...', 'success');
    } catch {
      if (showToast) showToast('Backend server offline. Run node server.js first.', 'error');
    } finally {
      setTimeout(() => setIsRefreshing(false), 1500);
    }
  };

  const handleSelectTemplate = (tpl) => {
    setSelectedTemplate(tpl.id);
    const contact = activeContacts.find((c) => getPhone(c) === selectedContactPhone);
    setMessageText(personalizeMessage(tpl.body, contact));
  };

  const handleContactChange = (phone) => {
    setSelectedContactPhone(phone);
    const contact = activeContacts.find((c) => getPhone(c) === phone);
    const tpl = TEMPLATES.find((t) => t.id === selectedTemplate) || TEMPLATES[0];
    setMessageText(personalizeMessage(tpl.body, contact));
  };

  const handleGroupSwitch = (group) => {
    setRecipientGroup(group);
    setSelectedContactPhone('');
    if (group === 'due') {
      const feeTpl = TEMPLATES.find((t) => t.id === 'fee') || TEMPLATES[1];
      setSelectedTemplate(feeTpl.id);
      setMessageText(feeTpl.body);
    } else if (group === 'new-leads') {
      const demoTpl = TEMPLATES.find((t) => t.id === 'demo') || TEMPLATES[0];
      setSelectedTemplate(demoTpl.id);
      setMessageText(demoTpl.body);
    }
  };

  // Single Send
  const handleSendMessage = async (e) => {
    e.preventDefault();
    const cleanTarget = String(selectedContactPhone || '').replace(/\D/g, '').slice(-10);
    if (cleanTarget.length < 10) {
      if (showToast) showToast('Please select a contact from the dropdown first.', 'error');
      return;
    }
    if (!messageText.trim()) return;

    setSending(true);
    try {
      const res = await fetch(`${GATEWAY_URL}/api/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanTarget, message: messageText })
      });
      const json = await res.json();
      if (json.success) {
        if (showToast) showToast(`WhatsApp message sent to ${cleanTarget}!`, 'success');
      } else {
        if (showToast) showToast(json.error || 'Failed to send message', 'error');
      }
    } catch {
      if (showToast) showToast('Cannot reach local WhatsApp server on port 5000.', 'error');
    } finally {
      setSending(false);
    }
  };

  // Bulk Send strictly to Newly Added Leads (with 2-second safe delay & error reporting)
  const handleBulkSendNewLeads = async () => {
    if (gatewayStatus !== 'CONNECTED') {
      if (showToast) showToast('Connect WhatsApp QR first before bulk sending.', 'error');
      return;
    }
    if (filteredNewLeads.length === 0) {
      if (showToast) showToast('No newly added leads in this filter to send.', 'error');
      return;
    }

    setSending(true);
    let sentCount = 0;
    let lastErr = '';

    for (let i = 0; i < filteredNewLeads.length; i++) {
      const lead = filteredNewLeads[i];
      const clean10 = getPhone(lead).replace(/\D/g, '').slice(-10);
      if (clean10.length < 10) {
        lastErr = `Invalid phone for ${lead.name || 'lead'}`;
        continue;
      }

      setBulkProgress(`Sending ${i + 1}/${filteredNewLeads.length} (${lead.name || clean10})...`);
      const personalized = personalizeMessage(messageText, lead);

      try {
        const res = await fetch(`${GATEWAY_URL}/api/whatsapp/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: clean10, message: personalized })
        });
        const json = await res.json();
        if (json.success) {
          sentCount++;
        } else {
          lastErr = json.error || 'Failed to send';
        }
      } catch (err) {
        lastErr = err.message || 'Server connection failed';
      }

      if (i < filteredNewLeads.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    setSending(false);
    setBulkProgress('');

    if (sentCount > 0) {
      if (showToast) {
        showToast(`Bulk message sent to ${sentCount}/${filteredNewLeads.length} lead(s)!`, 'success');
      }
    } else {
      if (showToast) {
        showToast(`Bulk send failed: ${lastErr || 'Check WhatsApp connection & numbers'}`, 'error');
      }
    }
  };

  // One-click / Bulk Fee Due Alert to pending fee students
  const handleSendFeeDueAlerts = async () => {
    if (gatewayStatus !== 'CONNECTED') {
      if (showToast) showToast('Connect WhatsApp QR first before sending fee alerts.', 'error');
      return;
    }
    const targets = selectedContactPhone
      ? feeDueStudents.filter((s) => getPhone(s) === selectedContactPhone)
      : feeDueStudents;

    if (targets.length === 0) {
      if (showToast) showToast('No students with pending fee due.', 'error');
      return;
    }

    setSending(true);
    let sentCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const st = targets[i];
      const clean10 = getPhone(st).replace(/\D/g, '').slice(-10);
      if (clean10.length < 10) continue;
      setBulkProgress(`Alerting ${i + 1}/${targets.length}...`);
      const dueVal = Number(st.feeDue ?? st.dueFee ?? 0);
      try {
        const res = await fetch(`${GATEWAY_URL}/api/whatsapp/remind-fee`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentName: st.name,
            phone: clean10,
            course: st.course,
            dueFee: dueVal
          })
        });
        const json = await res.json();
        if (json.success) sentCount++;
      } catch {
        // continue
      }

      if (i < targets.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    setSending(false);
    setBulkProgress('');
    if (showToast) {
      showToast(`Fee due reminder sent to ${sentCount} student(s)!`, 'success');
    }
  };

  const blockedOldLeadsCount = Math.max(0, mergedLeads.length - newlyAddedLeads.length);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header & Safety Notice */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-extrabold text-slate-900">
              Smart Communication & Automation
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                gatewayStatus === 'CONNECTED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : gatewayStatus === 'QR_READY'
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  gatewayStatus === 'CONNECTED'
                    ? 'bg-emerald-500 animate-pulse'
                    : gatewayStatus === 'QR_READY'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-rose-500'
                }`}
              />
              Gateway: {gatewayStatus}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              Old/converted leads ({blockedOldLeadsCount}) are locked out for safety — only newly added leads ({newlyAddedLeads.length}) appear in the queue below.
            </span>
          </p>
        </div>

        <button
          onClick={handleRestartGateway}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 shadow-2xs transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>{gatewayStatus === 'CONNECTED' ? 'Disconnect / Reset' : 'Refresh QR'}</span>
        </button>
      </div>

      {/* QR Connection Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-4 flex flex-col items-center justify-center">
          <div className="w-60 h-60 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 flex flex-col items-center justify-center p-4 text-center">
            {gatewayStatus === 'CONNECTED' ? (
              <div className="space-y-2">
                <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <p className="text-sm font-extrabold text-slate-900">WhatsApp Linked</p>
                <p className="text-xs font-semibold text-emerald-700">Official Gateway Active</p>
              </div>
            ) : qrCode ? (
              <img
                src={qrCode}
                alt="WhatsApp Link QR Code"
                className="w-52 h-52 object-contain rounded-xl bg-white p-2 shadow-xs"
              />
            ) : gatewayStatus === 'OFFLINE' ? (
              <div className="space-y-2 px-2">
                <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
                <p className="text-xs font-bold text-rose-700">Backend Server Offline</p>
                <p className="text-[11px] text-slate-500">
                  Run <code className="bg-slate-100 px-1 rounded">node server.js</code> in terminal
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <RefreshCw className="w-7 h-7 text-emerald-600 animate-spin mx-auto" />
                <p className="text-xs font-bold text-slate-700">Generating QR Code...</p>
                <p className="text-[11px] text-slate-400">Takes ~2-5 seconds</p>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 uppercase tracking-wider">
            <QrCode className="w-4 h-4" />
            <span>WhatsApp Gateway</span>
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Connect Official WhatsApp Account
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Scan the QR code to pair your institute WhatsApp session for real-time communication and automated notifications.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">
              <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
              End-to-End Encrypted
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Persistent Session
            </span>
          </div>
        </div>

        <div className="lg:col-span-3 space-y-2.5 border-t lg:border-t-0 lg:border-l border-slate-100 pt-4 lg:pt-0 lg:pl-5">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5">
            <UserPlus className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-slate-800">1. New Inquiry Welcome</p>
              <p className="text-[11px] text-slate-500">Auto-sends to entered lead number</p>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5">
            <GraduationCap className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-slate-800">2. Admission Confirmation</p>
              <p className="text-[11px] text-slate-500">Auto-sends to admitted student phone</p>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5">
            <IndianRupee className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-slate-800">3. Fee Receipt & Due Alert</p>
              <p className="text-[11px] text-slate-500">One-click pending balance alert</p>
            </div>
          </div>
        </div>
      </div>

      {/* Templates & Compose Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Message Templates */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">Message Templates</h3>
          <div className="space-y-2.5">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl)}
                className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                  selectedTemplate === tpl.id
                    ? 'border-emerald-500 bg-emerald-50/40'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900">{tpl.title}</span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                    {tpl.tag}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{tpl.body}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Compose, Hot/Warm/Cold Filters, Bulk & Fee Due Actions */}
        <form
          onSubmit={handleSendMessage}
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
        >
          <h3 className="text-sm font-extrabold text-slate-900">Compose & Personalize Message</h3>

          {/* Recipient Group & Contact Dropdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
                Recipient Group
              </label>
              <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => handleGroupSwitch('new-leads')}
                  className={`flex-1 py-1.5 rounded-lg transition-all ${
                    recipientGroup === 'new-leads' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  New Leads ({newlyAddedLeads.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleGroupSwitch('due')}
                  className={`flex-1 py-1.5 rounded-lg transition-all ${
                    recipientGroup === 'due' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Fee Due ({feeDueStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleGroupSwitch('students')}
                  className={`flex-1 py-1.5 rounded-lg transition-all ${
                    recipientGroup === 'students' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  All Students ({students.length})
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
                {recipientGroup === 'new-leads'
                  ? 'Select New Lead Contact'
                  : 'Select Recipient Contact'}
              </label>
              <select
                value={selectedContactPhone}
                onChange={(e) => handleContactChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:border-emerald-500"
              >
                <option value="">
                  {activeContacts.length === 0
                    ? recipientGroup === 'new-leads'
                      ? 'Add a new lead to unlock queue'
                      : 'No contacts in this group'
                    : `-- Choose from ${activeContacts.length} contact(s) --`}
                </option>
                {activeContacts.map((c, idx) => {
                  const dueVal = Number(c.feeDue ?? c.dueFee ?? 0);
                  const ph = getPhone(c);
                  const pLabel = getPriorityLabel(c);
                  return (
                    <option key={c.id || idx} value={ph}>
                      {c.name || 'Lead'} ({ph})
                      {recipientGroup === 'new-leads' && pLabel ? ` — ${pLabel}` : ''}
                      {recipientGroup === 'due' ? ` - Due: ₹${dueVal.toLocaleString('en-IN')}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Newly Added Leads Filter Bar (All New / Hot / Warm / Cold + Bulk Send) */}
          {recipientGroup === 'new-leads' && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-emerald-700 uppercase tracking-wide flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  Newly Added Leads Filter:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLeadTempFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      leadTempFilter === 'all'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All New ({newlyAddedLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeadTempFilter('hot')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      leadTempFilter === 'hot'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <Flame className="w-3 h-3" />
                    Hot ({hotNewLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeadTempFilter('warm')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      leadTempFilter === 'warm'
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    Warm ({warmNewLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeadTempFilter('cold')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      leadTempFilter === 'cold'
                        ? 'bg-sky-600 text-white shadow-2xs'
                        : 'bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100'
                    }`}
                  >
                    <Snowflake className="w-3 h-3" />
                    Cold ({coldNewLeads.length})
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60">
                <p className="text-[11px] text-slate-500">
                  Bulk send targets <strong>only newly added</strong> {leadTempFilter.toUpperCase()} leads (old leads blocked).
                </p>
                <button
                  type="button"
                  onClick={handleBulkSendNewLeads}
                  disabled={sending || filteredNewLeads.length === 0 || gatewayStatus !== 'CONNECTED'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-[11px] font-bold transition-all"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    {bulkProgress || `Bulk Send to ${filteredNewLeads.length} New Lead(s)`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Fee Due Action Bar */}
          {recipientGroup === 'due' && (
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-amber-900">
                  Pending Fee Installment Alerts ({feeDueStudents.length} Students)
                </p>
                <p className="text-[11px] text-amber-700">
                  Send automated fee due notice with exact pending balance to selected or all due students.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSendFeeDueAlerts}
                disabled={sending || feeDueStudents.length === 0 || gatewayStatus !== 'CONNECTED'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-bold shadow-2xs transition-all"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>
                  {bulkProgress ||
                    (selectedContactPhone
                      ? 'Send Fee Due Alert'
                      : `Send Bulk Fee Alert (${feeDueStudents.length})`)}
                </span>
              </button>
            </div>
          )}

          {/* Message Preview */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
              Message Preview
            </label>
            <textarea
              rows={4}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending || !selectedContactPhone || gatewayStatus !== 'CONNECTED'}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Sending...' : 'Send WhatsApp Message'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}