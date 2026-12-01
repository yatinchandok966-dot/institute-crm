import React, { useState, useEffect, useMemo } from 'react';
import { formatWhatsAppPhone } from '../utils/phone';
import { apiFetch } from '../utils/api';
import { LEAD_PIPELINE_STAGES } from '../data/constants';
import {
  ArrowLeft,
  Mail,
  MessageSquare,
  Send,
  ArrowUpRight,
  ArrowDownLeft,
  Phone,
  Clock,
  Flame,
  Sun,
  Snowflake,
  AlertCircle,
  UserCheck,
  User,
  BookOpen,
  Tag,
  CheckCircle2,
  ExternalLink,
  PhoneCall,
  FileText,
  Sparkles,
  Share2
} from 'lucide-react';

const WhatsAppBrandIcon = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766 0-3.18-2.588-5.771-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.312.045-.694.075-2.079-.499-1.614-.668-2.671-2.316-2.753-2.427-.08-.109-.652-.868-.652-1.656 0-.787.411-1.174.557-1.332.144-.158.314-.198.42-.198.106 0 .211.002.304.007.1.005.234-.038.365.279.136.327.464 1.132.505 1.215.041.083.069.181.012.294-.055.114-.083.186-.166.282-.083.097-.175.216-.25.29-.083.082-.17.171-.073.338.098.166.435.718.934 1.162.641.572 1.182.748 1.349.831.166.083.264.072.362-.041.099-.114.422-.491.536-.66.113-.169.227-.141.381-.084.155.056.985.464 1.155.549.17.085.283.127.325.197.042.071.042.41-.102.815z" />
    <path d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2.05 21.95l4.908-1.353C8.414 21.492 10.155 22 12 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18.05c-1.625 0-3.136-.454-4.43-1.241l-.318-.194-2.909.803.805-2.836-.211-.336C4.1 14.939 3.6 13.511 3.6 12c0-4.632 3.768-8.4 8.4-8.4 4.633 0 8.4 3.768 8.4 8.4 0 4.633-3.767 8.05-8.4 8.05z" />
  </svg>
);

const LinkedInBrandIcon = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9h2.79v8.37H6.46V10.9M7.86 6.5a1.63 1.63 0 0 0-1.63 1.63c0 .9.73 1.63 1.63 1.63.9 0 1.63-.73 1.63-1.63 0-.9-.73-1.63-1.63-1.63Z" />
  </svg>
);

const TwitterBrandIcon = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const InstagramBrandIcon = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

const URGENCY_OPTIONS = [
  { value: 'Urgent', label: 'Urgent', badgeClass: 'bg-rose-50 text-rose-700 border-rose-300', activeClass: 'bg-rose-600 text-white border-rose-600' },
  { value: 'High', label: 'High', badgeClass: 'bg-orange-50 text-orange-700 border-orange-300', activeClass: 'bg-orange-500 text-white border-orange-500' },
  { value: 'Medium', label: 'Medium', badgeClass: 'bg-amber-50 text-amber-800 border-amber-300', activeClass: 'bg-amber-500 text-white border-amber-500' },
  { value: 'Low', label: 'Low', badgeClass: 'bg-sky-50 text-sky-700 border-sky-300', activeClass: 'bg-sky-600 text-white border-sky-600' }
];

const CATEGORY_OPTIONS = [
  'Course Inquiry',
  'Fee & Scholarship',
  'Demo Class Booking',
  'Batch & Timing',
  'Admission Process',
  'Placement & Career',
  'Follow-up / General'
];

const COMMUNICATION_CHANNELS = [
  { id: 'WhatsApp', label: 'WhatsApp', short: 'WhatsApp', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200', activeClass: 'bg-emerald-600 text-white border-emerald-600' },
  { id: 'Email', label: 'Email', short: 'Email', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200', activeClass: 'bg-indigo-600 text-white border-indigo-600' },
  { id: 'LinkedIn', label: 'LinkedIn', short: 'LinkedIn', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200', activeClass: 'bg-[#0A66C2] text-white border-[#0A66C2]' },
  { id: 'Twitter', label: 'Twitter / X', short: 'Twitter', badgeClass: 'bg-slate-100 text-slate-800 border-slate-300', activeClass: 'bg-slate-900 text-white border-slate-900' },
  { id: 'Instagram', label: 'Instagram', short: 'Instagram', badgeClass: 'bg-pink-50 text-pink-700 border-pink-200', activeClass: 'bg-pink-600 text-white border-pink-600' },
  { id: 'Phone Call', label: 'Phone Call', short: 'Call', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200', activeClass: 'bg-violet-600 text-white border-violet-600' },
  { id: 'SMS', label: 'SMS / Walk-in', short: 'SMS', badgeClass: 'bg-slate-50 text-slate-700 border-slate-200', activeClass: 'bg-slate-700 text-white border-slate-700' }
];

function getChannelMeta(channelName) {
  const normalized = String(channelName || 'WhatsApp').toLowerCase();
  if (normalized.includes('whatsapp')) return COMMUNICATION_CHANNELS[0];
  if (normalized.includes('mail')) return COMMUNICATION_CHANNELS[1];
  if (normalized.includes('linkedin')) return COMMUNICATION_CHANNELS[2];
  if (normalized.includes('twitter') || normalized === 'x') return COMMUNICATION_CHANNELS[3];
  if (normalized.includes('instagram')) return COMMUNICATION_CHANNELS[4];
  if (normalized.includes('call') || normalized.includes('phone')) return COMMUNICATION_CHANNELS[5];
  return COMMUNICATION_CHANNELS[6];
}

function ChannelIcon({ channel, className = 'w-3.5 h-3.5' }) {
  const n = String(channel || '').toLowerCase();
  if (n.includes('whatsapp')) return <WhatsAppBrandIcon className={className} />;
  if (n.includes('mail')) return <Mail className={className} />;
  if (n.includes('linkedin')) return <LinkedInBrandIcon className={className} />;
  if (n.includes('twitter') || n === 'x') return <TwitterBrandIcon className={className} />;
  if (n.includes('instagram')) return <InstagramBrandIcon className={className} />;
  if (n.includes('call') || n.includes('phone')) return <PhoneCall className={className} />;
  return <Share2 className={className} />;
}

function mapPriorityToUrgency(priority) {
  const p = String(priority || 'Warm').toLowerCase();
  if (p === 'hot') return 'High';
  if (p === 'cold') return 'Low';
  return 'Medium';
}

function formatTimelineDate(dateStr) {
  if (!dateStr) return 'Today';
  const raw = String(dateStr).trim();
  const d = new Date(raw);
  if (!isNaN(d.getTime()) && (raw.includes('T') || /^\d{4}-\d{2}-\d{2}/.test(raw))) {
    const dateLabel = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    if (raw.includes('T') && !raw.endsWith('T18:30:00.000Z') && !raw.endsWith('T00:00:00.000Z')) {
      const timeLabel = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      return `${dateLabel}, ${timeLabel}`;
    }
    if (raw.includes(' ') && raw.length > 11) {
      const timeLabel = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
      return `${dateLabel}, ${timeLabel}`;
    }
    return dateLabel;
  }
  return raw;
}

const MAIL_TEMPLATES = [
  {
    id: 'demo',
    label: 'Demo Invitation',
    category: 'Demo Class Booking',
    build: (name, course, counselor) => ({
      subject: `Free Live Demo Class Invitation — ${course || 'EduPulse Program'}`,
      body: `Hi ${name || 'Student'},\n\nThank you for inquiring about ${course || 'our upcoming batch'} at EduPulse Academy! We would love to invite you for a complimentary live demo session with our faculty.\n\nPlease reply with your preferred time slot (Morning / Evening) so we can reserve your seat.\n\nWarm regards,\n${counselor || 'Admissions Desk'}\nEduPulse Academy`
    })
  },
  {
    id: 'syllabus',
    label: 'Syllabus & Fee',
    category: 'Fee & Scholarship',
    build: (name, course, counselor) => ({
      subject: `Course Syllabus & Fee Structure — ${course || 'EduPulse Program'}`,
      body: `Dear ${name || 'Student'},\n\nAs discussed, here is the complete overview for ${course || 'our certification program'}:\n• Duration & Live Hands-on Projects\n• Flexible Installment & Scholarship Options\n• Dedicated Placement Assistance\n\nLet us know if you would like a quick callback to clarify batch timings.\n\nBest regards,\n${counselor || 'Admissions Desk'}\nEduPulse Academy`
    })
  },
  {
    id: 'followup',
    label: 'Quick Follow-up',
    category: 'Follow-up / General',
    build: (name, course, counselor) => ({
      subject: `Following up on your ${course || 'Course'} Inquiry`,
      body: `Hi ${name || 'Student'},\n\nJust checking in regarding your interest in ${course || 'our program'}. New batch seats are filling up fast this week.\n\nFeel free to reply to this email or message us on WhatsApp for any questions.\n\nRegards,\n${counselor || 'Admissions Desk'}\nEduPulse Academy`
    })
  },
  {
    id: 'admission',
    label: 'Admission Steps',
    category: 'Admission Process',
    build: (name, course, counselor) => ({
      subject: `Next Steps for Admission — ${course || 'EduPulse Academy'}`,
      body: `Dear ${name || 'Student'},\n\nWe are excited to welcome you to ${course || 'EduPulse Academy'}! To confirm your admission and lock in your batch slot, please share your confirmation so we can generate your official enrollment & student ID.\n\nWarm regards,\n${counselor || 'Admissions Desk'}\nEduPulse Academy`
    })
  },
  {
    id: 'blank',
    label: 'Blank Mail',
    category: 'Course Inquiry',
    build: (name) => ({
      subject: '',
      body: `Hi ${name || 'Student'},\n\n`
    })
  }
];

export default function LeadTimelinePage({
  lead,
  trainers = [],
  onBack,
  onConvertToAdmission,
  onUpdateLeadStatus,
  onLeadTimelineSaved
}) {
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveToast, setSaveToast] = useState({ type: '', text: '' });

  // Build Sender Options for "From" Dropdown (Trainer, Admission Counsellor, Admission Desk + real registered staff)
  const fromSenderOptions = useMemo(() => {
    const baseOptions = [
      { key: 'role_admission_desk', label: 'Admission Desk', name: 'Admission Desk', email: 'admissions@edupulse.org' },
      { key: 'role_admission_counsellor', label: 'Admission Counsellor', name: 'Admission Counsellor', email: 'counselor@edupulse.org' },
      { key: 'role_trainer', label: 'Trainer', name: 'Trainer', email: 'trainer@edupulse.org' },
    ];
    const staffOptions = (trainers || [])
      .filter(t => t && t.name)
      .map(t => ({
        key: `staff_${t.id || t.name}`,
        label: `${t.name}${t.role ? ` (${t.role})` : ''}`,
        name: t.name,
        email: t.email || 'faculty@edupulse.org'
      }));
    return [...baseOptions, ...staffOptions];
  }, [trainers]);

  // Local synchronized copy of timeline collections
  const [communications, setCommunications] = useState(lead?.communications || []);
  const [notesList, setNotesList] = useState(lead?.notesList || []);
  const [callHistory, setCallHistory] = useState(lead?.callHistory || []);

  // Filter & expand state for Style 2 (Gmail-style Messages list)
  const [msgFilter, setMsgFilter] = useState('all'); // 'all' | 'sent' | 'received'
  const [expandedMsgIds, setExpandedMsgIds] = useState({});

  const toggleMsgExpand = (id) => {
    setExpandedMsgIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Style 1: Mail Compose Template state
  const [selectedMailTemplateId, setSelectedMailTemplateId] = useState('demo');
  const [sendingMail, setSendingMail] = useState(false);
  const [serverEmailConfigured, setServerEmailConfigured] = useState(null);
  const [mailToast, setMailToast] = useState({ type: '', text: '' });
  const [mailDraft, setMailDraft] = useState(() => {
    const initialFromName = (lead?.counselor && lead.counselor !== 'Unassigned') ? lead.counselor : 'Admission Desk';
    const initialTpl = MAIL_TEMPLATES[0].build(lead?.name, lead?.course, initialFromName);
    return {
      senderKey: 'role_admission_desk',
      fromName: initialFromName,
      fromEmail: 'admissions@edupulse.org',
      toName: lead?.name || '',
      toEmail: lead?.email || '',
      subject: initialTpl.subject,
      body: initialTpl.body
    };
  });

  // Style 3: Form state (Name, Urgency, Category, Communication Process + Message)
  const [formState, setFormState] = useState({
    name: lead?.name || '',
    urgency: lead?.urgency || mapPriorityToUrgency(lead?.priority),
    category: lead?.category || 'Course Inquiry',
    channel: lead?.communicationChannel || (lead?.source?.toLowerCase().includes('instagram') ? 'Instagram' : lead?.source?.toLowerCase().includes('linkedin') ? 'LinkedIn' : 'WhatsApp'),
    subject: '',
    message: ''
  });

  // Reset only when switching to a different lead (prevents erasing unsaved/in-flight state)
  useEffect(() => {
    if (!lead) return;
    setCommunications(Array.isArray(lead.communications) ? lead.communications : []);
    setNotesList(Array.isArray(lead.notesList) ? lead.notesList : []);
    setCallHistory(Array.isArray(lead.callHistory) ? lead.callHistory : []);
    setFormState(prev => ({
      ...prev,
      name: lead.name || '',
      urgency: lead.urgency || mapPriorityToUrgency(lead.priority),
      category: lead.category || 'Course Inquiry',
      channel: lead.communicationChannel || (lead.source?.toLowerCase().includes('instagram') ? 'Instagram' : lead.source?.toLowerCase().includes('linkedin') ? 'LinkedIn' : 'WhatsApp')
    }));
    const prof = lead.timelineProfile || null;
    const initialFromName = prof?.mailFromName || ((lead.counselor && lead.counselor !== 'Unassigned') ? lead.counselor : 'Admission Desk');
    const matchedSender =
      (prof?.mailSenderKey && fromSenderOptions.find(o => o.key === prof.mailSenderKey)) ||
      fromSenderOptions.find(o => o.name.toLowerCase() === initialFromName.toLowerCase()) ||
      fromSenderOptions[0];
    const tplId = prof?.mailTemplateId || selectedMailTemplateId;
    if (prof?.mailTemplateId) setSelectedMailTemplateId(prof.mailTemplateId);
    const tpl = MAIL_TEMPLATES.find(t => t.id === tplId) || MAIL_TEMPLATES[0];
    const built = tpl.build(prof?.mailToName || lead.name, lead.course, initialFromName);
    setMailDraft({
      senderKey: prof?.mailSenderKey || matchedSender.key,
      fromName: initialFromName,
      fromEmail: prof?.mailFromEmail || matchedSender.email,
      toName: prof?.mailToName || lead.name || '',
      toEmail: prof?.mailToEmail || lead.email || '',
      subject: built.subject,
      body: built.body
    });
  }, [lead?.id]);

  // Load latest timeline from PostgreSQL when page opens
  useEffect(() => {
    if (!lead?.id) return;
    let cancelled = false;
    setLoadingTimeline(true);
    apiFetch(`/api/leads/${lead.id}/timeline`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data?.success) return;
        if (Array.isArray(data.communications)) setCommunications(data.communications);
        if (Array.isArray(data.notesList)) setNotesList(data.notesList);
        if (Array.isArray(data.callHistory)) setCallHistory(data.callHistory);
        if (typeof data.emailConfigured === 'boolean') {
          setServerEmailConfigured(data.emailConfigured);
        }
        const prof = data.profile || data.meta;
        if (prof) {
          setFormState(prev => ({
            ...prev,
            name: prof.leadName || prev.name,
            urgency: prof.urgency || prev.urgency,
            category: prof.category || prev.category,
            channel: prof.channel || prof.communicationChannel || prev.channel
          }));
          if (prof.mailTemplateId) {
            setSelectedMailTemplateId(prof.mailTemplateId);
          }
          if (prof.mailSenderKey || prof.mailFromName || prof.mailFromEmail || prof.mailToName || prof.mailToEmail) {
            setMailDraft(prev => ({
              ...prev,
              senderKey: prof.mailSenderKey || prev.senderKey,
              fromName: prof.mailFromName || prev.fromName,
              fromEmail: prof.mailFromEmail || prev.fromEmail,
              toName: prof.mailToName || prev.toName,
              toEmail: prof.mailToEmail || prev.toEmail,
            }));
          }
        }
      })
      .catch(() => null)
      .finally(() => {
        if (!cancelled) setLoadingTimeline(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lead?.id]);

  if (!lead) return null;

  // Build unified Sent/Received Messages list (Style 2)
  const messageThread = useMemo(() => {
    const list = [...(communications || [])].map(c => ({
      id: c.id,
      direction: c.direction === 'received' ? 'received' : 'sent',
      channel: c.channel || 'WhatsApp',
      subject: c.subject || '',
      message: c.message || '',
      category: c.category || formState.category,
      urgency: c.urgency || formState.urgency,
      author: c.fromName || c.author || (lead.counselor && lead.counselor !== 'Unassigned' ? lead.counselor : 'Admission Desk'),
      toEmail: c.toEmail || '',
      date: c.date || lead.createdAt || 'Today'
    }));

    // Include initial inquiry message from the lead if present and not duplicated
    if (lead.notes && !list.some(item => item.message === lead.notes)) {
      list.push({
        id: `init-inquiry-${lead.id}`,
        direction: 'received',
        channel: lead.source?.toLowerCase().includes('qr')
          ? 'QR Form'
          : lead.source?.toLowerCase().includes('instagram')
          ? 'Instagram'
          : lead.source?.toLowerCase().includes('linkedin')
          ? 'LinkedIn'
          : 'Website',
        subject: `Initial Inquiry: ${lead.course || 'Course Details'}`,
        message: lead.notes,
        category: 'Course Inquiry',
        urgency: lead.urgency || mapPriorityToUrgency(lead.priority),
        author: lead.name,
        date: lead.createdAt || 'On Registration'
      });
    }

    return list;
  }, [communications, lead.id, lead.notes, lead.source, lead.course, lead.name, lead.createdAt, lead.urgency, lead.priority, formState.category, formState.urgency]);

  const sentCount = useMemo(() => messageThread.filter(m => m.direction === 'sent').length, [messageThread]);
  const receivedCount = useMemo(() => messageThread.filter(m => m.direction === 'received').length, [messageThread]);
  const totalMsgCount = messageThread.length;

  const filteredMessages = useMemo(() => {
    if (msgFilter === 'sent') return messageThread.filter(m => m.direction === 'sent');
    if (msgFilter === 'received') return messageThread.filter(m => m.direction === 'received');
    return messageThread;
  }, [messageThread, msgFilter]);

  // Persist option/dropdown/profile edits immediately into lead_timeline_profiles (without logging a message)
  const persistTimelineProfile = async (overrides = {}) => {
    if (!lead?.id) return;
    const nextName = (overrides.name ?? formState.name ?? lead.name ?? '').trim();
    const nextUrgency = overrides.urgency ?? formState.urgency;
    const nextCategory = overrides.category ?? formState.category;
    const nextChannel = overrides.channel ?? formState.channel;
    const nextSenderKey = overrides.senderKey ?? mailDraft.senderKey;
    const nextFromName = (overrides.fromName ?? mailDraft.fromName ?? 'Admission Desk').trim();
    const nextFromEmail = (overrides.fromEmail ?? mailDraft.fromEmail ?? 'admissions@edupulse.org').trim();
    const nextToName = (overrides.toName ?? mailDraft.toName ?? nextName ?? lead.name ?? '').trim();
    const nextToEmail = (overrides.toEmail ?? mailDraft.toEmail ?? lead.email ?? '').trim();
    const nextTemplateId = overrides.templateId ?? selectedMailTemplateId;

    const mappedPriority =
      nextUrgency === 'Urgent' || nextUrgency === 'High'
        ? 'Hot'
        : nextUrgency === 'Low'
        ? 'Cold'
        : 'Warm';

    try {
      const res = await apiFetch(`/api/leads/${lead.id}/timeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nextName || lead.name,
          urgency: nextUrgency,
          category: nextCategory,
          channel: nextChannel,
          author: nextFromName || ((lead.counselor && lead.counselor !== 'Unassigned') ? lead.counselor : 'Admission Desk'),
          senderKey: nextSenderKey,
          templateId: nextTemplateId,
          fromName: nextFromName,
          fromEmail: nextFromEmail,
          toName: nextToName,
          toEmail: nextToEmail,
          updateLeadFields: true,
          updateMeta: true,
          updateMailPrefs: true,
        })
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && onLeadTimelineSaved) {
        onLeadTimelineSaved(lead.id, {
          name: data?.lead?.name || nextName || lead.name,
          priority: data?.lead?.priority || mappedPriority,
          urgency: nextUrgency,
          category: nextCategory,
          communicationChannel: nextChannel,
          ...(data?.profile ? { timelineProfile: data.profile } : {}),
        });
      }
    } catch {
      // Non-blocking background sync
    }
  };

  // Submit Style 3 Form: Saves Lead Name, Urgency, Category, Communication Process & appends message permanently to PostgreSQL
  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!formState.name.trim()) return;

    setSaving(true);
    setSaveToast({ type: '', text: '' });

    const mappedPriority =
      formState.urgency === 'Urgent' || formState.urgency === 'High'
        ? 'Hot'
        : formState.urgency === 'Low'
        ? 'Cold'
        : 'Warm';

    const payload = {
      name: formState.name.trim(),
      urgency: formState.urgency,
      category: formState.category,
      channel: formState.channel,
      direction: 'sent',
      subject: formState.subject.trim() || (formState.message.trim() ? `${formState.category} via ${formState.channel}` : ''),
      message: formState.message.trim(),
      author: (lead.counselor && lead.counselor !== 'Unassigned') ? lead.counselor : (mailDraft.fromName || 'Admission Desk'),
      senderKey: mailDraft.senderKey,
      templateId: selectedMailTemplateId,
      fromName: mailDraft.fromName.trim() || 'Admission Desk',
      fromEmail: mailDraft.fromEmail.trim() || 'admissions@edupulse.org',
      toName: mailDraft.toName.trim() || formState.name.trim(),
      toEmail: mailDraft.toEmail.trim() || lead.email || '',
      priority: mappedPriority,
      updateMeta: true,
      updateMailPrefs: true,
      updateLeadFields: true
    };

    try {
      const res = await apiFetch(`/api/leads/${lead.id}/timeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.success) {
        throw new Error(data?.error || data?.message || 'Failed to save to database');
      }

      const newComm = data.communication || null;

      if (newComm) {
        setCommunications(prev => [newComm, ...prev]);
      }

      if (onLeadTimelineSaved) {
        onLeadTimelineSaved(lead.id, {
          name: data?.lead?.name || payload.name,
          priority: data?.lead?.priority || mappedPriority,
          urgency: data?.lead?.urgency || payload.urgency,
          category: data?.lead?.category || payload.category,
          communicationChannel: data?.lead?.communicationChannel || payload.channel,
          ...(data?.profile ? { timelineProfile: data.profile } : {}),
          ...(newComm ? { newCommunication: newComm } : {})
        });
      }

      setFormState(prev => ({
        ...prev,
        subject: '',
        message: ''
      }));

      setSaveToast({
        type: 'success',
        text: newComm
          ? `Saved & logged ${payload.channel} message to database!`
          : 'Lead details, urgency, category & communication process saved!'
      });
      setTimeout(() => setSaveToast({ type: '', text: '' }), 3500);
    } catch (err) {
      console.error('Failed to save timeline entry:', err);
      setSaveToast({
        type: 'error',
        text: err.message || 'Could not save to server. Please check connection.'
      });
      setTimeout(() => setSaveToast({ type: '', text: '' }), 4000);
    } finally {
      setSaving(false);
    }
  };

  // Style 1: Handle "From" dropdown change
  const handleFromSenderChange = (selectedKey) => {
    const picked = fromSenderOptions.find(o => o.key === selectedKey) || fromSenderOptions[0];
    setMailDraft(prev => ({
      ...prev,
      senderKey: picked.key,
      fromName: picked.name,
      fromEmail: picked.email
    }));
    persistTimelineProfile({
      senderKey: picked.key,
      fromName: picked.name,
      fromEmail: picked.email
    });
  };

  // Style 1: Apply email template into mail draft composer (preserving edited Name/Email)
  const handleSelectMailTemplate = (templateId) => {
    setSelectedMailTemplateId(templateId);
    const tpl = MAIL_TEMPLATES.find(t => t.id === templateId) || MAIL_TEMPLATES[0];
    const built = tpl.build(
      mailDraft.toName || formState.name || lead.name,
      lead.course,
      mailDraft.fromName || 'Admission Desk'
    );
    setMailDraft(prev => ({
      ...prev,
      subject: built.subject,
      body: built.body
    }));
    persistTimelineProfile({ templateId });
  };

  // Style 1: Send Mail handler (attempts real SMTP/Brevo/Resend email delivery, saves permanently in PostgreSQL, and opens Gmail compose fallback if server email credentials aren't configured yet)
  const handleSendMail = async (e, openExternalGmail = false) => {
    if (e) e.preventDefault();
    const subjectText = mailDraft.subject.trim() || `Regarding ${lead.course || 'Course Inquiry'}`;
    const bodyText = mailDraft.body.trim();
    const recipientEmail = (mailDraft.toEmail || lead.email || '').trim();
    if (!bodyText) return;

    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      setMailToast({
        type: 'error',
        text: 'Please enter a valid student email address in the To field before sending.'
      });
      setTimeout(() => setMailToast({ type: '', text: '' }), 4000);
      return;
    }

    setSendingMail(true);
    setMailToast({ type: '', text: '' });

    const selectedTpl = MAIL_TEMPLATES.find(t => t.id === selectedMailTemplateId);
    const mailCategory = selectedTpl?.category || formState.category || 'Course Inquiry';
    const recipientName = mailDraft.toName.trim() || formState.name.trim() || lead.name;
    const senderName = mailDraft.fromName.trim() || 'Admission Desk';
    const senderEmail = mailDraft.fromEmail.trim() || 'admissions@edupulse.org';

    const payload = {
      name: recipientName,
      urgency: formState.urgency,
      category: mailCategory,
      channel: 'Email',
      direction: 'sent',
      subject: subjectText,
      message: bodyText,
      author: senderName,
      senderKey: mailDraft.senderKey,
      templateId: selectedMailTemplateId,
      fromName: senderName,
      fromEmail: senderEmail,
      toName: recipientName,
      toEmail: recipientEmail,
      updateLeadFields: false,
      updateMeta: false,
      updateMailPrefs: true,
      sendRealEmail: !openExternalGmail
    };

    try {
      const res = await apiFetch(`/api/leads/${lead.id}/timeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.success || !data?.communication) {
        throw new Error(data?.error || data?.message || 'Failed to send or save email');
      }

      if (typeof data.emailConfigured === 'boolean') {
        setServerEmailConfigured(data.emailConfigured);
      }

      const newComm = data.communication;
      setCommunications(prev => [newComm, ...prev]);

      if (onLeadTimelineSaved) {
        onLeadTimelineSaved(lead.id, {
          ...(data?.profile ? { timelineProfile: data.profile } : {}),
          newCommunication: newComm
        });
      }

      const shouldOpenGmail = openExternalGmail || !data.emailSent;
      if (shouldOpenGmail) {
        window.open(
          `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(recipientEmail)}&su=${encodeURIComponent(subjectText)}&body=${encodeURIComponent(bodyText)}`,
          '_blank',
          'noopener,noreferrer'
        );
      }

      setMailDraft(prev => ({
        ...prev,
        subject: '',
        body: ''
      }));

      if (data.emailSent) {
        setMailToast({
          type: 'success',
          text: `Real email sent to ${recipientEmail} & saved to Messages!`
        });
      } else if (openExternalGmail) {
        setMailToast({
          type: 'success',
          text: `Saved & opened Gmail Compose for ${recipientEmail}.`
        });
      } else {
        setMailToast({
          type: 'warning',
          text: `Saved in CRM! Add Gmail App Password or Brevo API key in server/.env for automatic sending — opened Gmail Compose to send to ${recipientEmail} now.`
        });
      }
      setTimeout(() => setMailToast({ type: '', text: '' }), 6000);
    } catch (err) {
      console.error('Failed to send mail:', err);
      setMailToast({
        type: 'error',
        text: err.message || 'Could not send email. Please check server configuration.'
      });
      setTimeout(() => setMailToast({ type: '', text: '' }), 5000);
    } finally {
      setSendingMail(false);
    }
  };

  // Optional external launch helper for selected communication channel
  const handleLaunchChannel = () => {
    const channel = formState.channel;
    const text =
      formState.message.trim() ||
      `Hello ${formState.name || lead.name}, regarding your ${formState.category} for ${lead.course || 'our course'} at EduPulse Academy...`;

    if (channel === 'WhatsApp') {
      const cleanPhone = formatWhatsAppPhone(lead.phone);
      if (cleanPhone) {
        window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      }
    } else if (channel === 'Email') {
      const subj = formState.subject.trim() || `${formState.category} - ${lead.course || 'EduPulse Academy'}`;
      window.open(
        `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(lead.email || '')}&su=${encodeURIComponent(subj)}&body=${encodeURIComponent(text)}`,
        '_blank',
        'noopener,noreferrer'
      );
    } else if (channel === 'LinkedIn') {
      window.open('https://www.linkedin.com/messaging/', '_blank', 'noopener,noreferrer');
    } else if (channel === 'Twitter') {
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } else if (channel === 'Instagram') {
      window.open('https://www.instagram.com/direct/inbox/', '_blank', 'noopener,noreferrer');
    } else if (channel === 'Phone Call' && lead.phone) {
      window.location.href = `tel:${lead.phone}`;
    }
  };

  const activeUrgencyMeta = URGENCY_OPTIONS.find(u => u.value === formState.urgency) || URGENCY_OPTIONS[2];
  const activeChannelMeta = getChannelMeta(formState.channel);

  return (
    <div className="p-5 md:p-7 space-y-5 max-w-[1480px] mx-auto">
      {/* Top Breadcrumb & Lead Identity Bar */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Leads</span>
            </button>

            <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white font-bold text-base flex items-center justify-center shrink-0 shadow-xs">
              {(formState.name || lead.name || 'L').charAt(0).toUpperCase()}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
                  {formState.name || lead.name}
                </h1>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${activeUrgencyMeta.badgeClass}`}>
                  <Flame className="w-3 h-3" />
                  <span>{formState.urgency} Urgency</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  <Tag className="w-3 h-3" />
                  <span>{formState.category}</span>
                </span>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${activeChannelMeta.badgeClass}`}>
                  <ChannelIcon channel={formState.channel} className="w-3 h-3" />
                  <span>{formState.channel}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
                <span className="font-mono font-semibold text-slate-700 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  {lead.phone || 'No Phone'}
                </span>
                {lead.email && (
                  <span className="flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    {lead.email}
                  </span>
                )}
                {lead.course && (
                  <span className="flex items-center gap-1 font-medium text-indigo-700">
                    <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                    {lead.course}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  Counsellor: <strong className="text-slate-700">{lead.counselor || 'Admissions Desk'}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Quick Lead Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={lead.status || 'New'}
              onChange={(e) => onUpdateLeadStatus && onUpdateLeadStatus(lead.id, e.target.value)}
              className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {LEAD_PIPELINE_STAGES.map(stage => (
                <option key={stage} value={stage}>{stage}</option>
              ))}
            </select>

            {onConvertToAdmission && (
              <button
                type="button"
                onClick={() => onConvertToAdmission(lead)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>Convert to Admission</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Three Styles Grid Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">

        {/* ============================================================
            STYLE 1 (FIRST): MAIL-STRUCTURED TEMPLATE & COMPOSE
           ============================================================ */}
        <div className="xl:col-span-5 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-col overflow-hidden h-full">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-2xs shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 leading-tight">
                  Mail-Structured Compose
                </h2>
                <p className="text-[11px] text-slate-500">
                  Pick a template, choose sender &amp; send mail directly
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Mail Template & Compose Box */}
          <form onSubmit={(e) => handleSendMail(e, false)} className="p-3.5 bg-indigo-50/30 flex-1 flex flex-col gap-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                <span>Templates</span>
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {MAIL_TEMPLATES.map(tpl => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectMailTemplate(tpl.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
                      selectedMailTemplateId === tpl.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {mailToast?.text && (
              <div className={`p-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 shrink-0 ${
                mailToast.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : mailToast.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}>
                <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${
                  mailToast.type === 'error'
                    ? 'text-rose-600'
                    : mailToast.type === 'warning'
                    ? 'text-amber-600'
                    : 'text-emerald-600'
                }`} />
                <span>{mailToast.text}</span>
              </div>
            )}

            {/* Structured Editable Email Header & Body Card */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden flex-1 flex flex-col">
              <div className="px-3 py-2 bg-slate-50/80 border-b border-slate-100 text-[11px] space-y-1.5 shrink-0">
                {/* From Dropdown (Admission Desk, Admission Counsellor, Trainer + Registered Trainers) + Editable Email */}
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-500 w-12 shrink-0">From:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 flex-1">
                    <select
                      value={mailDraft.senderKey}
                      onChange={(e) => handleFromSenderChange(e.target.value)}
                      className="bg-white px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                    >
                      <optgroup label="Academy Roles">
                        {fromSenderOptions.filter(o => o.key.startsWith('role_')).map(o => (
                          <option key={o.key} value={o.key}>{o.label}</option>
                        ))}
                      </optgroup>
                      {fromSenderOptions.some(o => o.key.startsWith('staff_')) && (
                        <optgroup label="Registered Trainers & Faculty">
                          {fromSenderOptions.filter(o => o.key.startsWith('staff_')).map(o => (
                            <option key={o.key} value={o.key}>{o.label}</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <input
                      type="email"
                      value={mailDraft.fromEmail}
                      onChange={(e) => setMailDraft({ ...mailDraft, fromEmail: e.target.value })}
                      onBlur={() => persistTimelineProfile()}
                      placeholder="sender@domain.com"
                      className="bg-white px-2 py-1 rounded border border-slate-200 text-[11px] font-mono text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Editable To Name + Email */}
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-500 w-12 shrink-0">To:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 flex-1">
                    <input
                      type="text"
                      value={mailDraft.toName}
                      onChange={(e) => setMailDraft({ ...mailDraft, toName: e.target.value })}
                      onBlur={() => persistTimelineProfile()}
                      placeholder="Recipient Name"
                      className="bg-white px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <input
                      type="email"
                      value={mailDraft.toEmail}
                      onChange={(e) => setMailDraft({ ...mailDraft, toEmail: e.target.value })}
                      onBlur={() => persistTimelineProfile()}
                      placeholder="student@email.com"
                      className="bg-white px-2 py-1 rounded border border-slate-200 text-[11px] font-mono text-indigo-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Editable Subject */}
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-500 w-12 shrink-0">Subject:</span>
                  <input
                    type="text"
                    value={mailDraft.subject}
                    onChange={(e) => setMailDraft({ ...mailDraft, subject: e.target.value })}
                    placeholder="Enter email subject..."
                    className="flex-1 bg-white px-2 py-1 rounded border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <textarea
                rows={4}
                required
                value={mailDraft.body}
                onChange={(e) => setMailDraft({ ...mailDraft, body: e.target.value })}
                placeholder="Type your email message here or choose a quick template above..."
                className="w-full flex-1 px-3 py-2.5 text-xs text-slate-800 bg-white focus:outline-none resize-none leading-relaxed min-h-[120px]"
              />

              <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="text-[10px] text-slate-500">
                  {serverEmailConfigured === true ? (
                    <span className="text-emerald-700 font-semibold">Live Email Delivery Ready</span>
                  ) : serverEmailConfigured === false ? (
                    <span>Logs to CRM &amp; opens Gmail to send</span>
                  ) : (
                    <span>Saves permanently to <strong className="text-slate-600">Messages</strong></span>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={sendingMail || !mailDraft.body.trim()}
                    onClick={() => handleSendMail(null, true)}
                    className="px-2.5 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-300 text-slate-700 font-bold rounded-lg text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                    title="Log in CRM and open pre-filled email in Gmail"
                  >
                    <ExternalLink className="w-3 h-3 text-slate-500" />
                    <span>Send via Gmail</span>
                  </button>
                  <button
                    type="submit"
                    disabled={sendingMail || !mailDraft.body.trim()}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-lg text-[11px] flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{sendingMail ? 'Sending...' : 'Send Mail'}</span>
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>

        {/* ============================================================
            STYLE 2 (SECOND): SENT & RECEIVED MESSAGES COUNT & LOG
           ============================================================ */}
        <div className="xl:col-span-4 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-col overflow-hidden h-full">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-2xs">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 leading-tight">
                  Messages Sent & Received
                </h2>
                <p className="text-[11px] text-slate-500">
                  Total messages & conversation log with {lead.name}
                </p>
              </div>
            </div>
          </div>

          {/* Message Counters Strip (How many messages Sent vs Received) */}
          <div className="grid grid-cols-3 gap-2 p-3.5 bg-slate-50 border-b border-slate-200">
            <div className="bg-white rounded-lg border border-slate-200 p-2.5 text-center shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Total Msgs
              </div>
              <div className="text-lg font-black text-slate-900 mt-0.5">
                {totalMsgCount}
              </div>
            </div>

            <div className="bg-indigo-50/80 rounded-lg border border-indigo-200 p-2.5 text-center shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 flex items-center justify-center gap-0.5">
                <ArrowUpRight className="w-3 h-3" />
                <span>Sent</span>
              </div>
              <div className="text-lg font-black text-indigo-700 mt-0.5">
                {sentCount}
              </div>
            </div>

            <div className="bg-emerald-50/80 rounded-lg border border-emerald-200 p-2.5 text-center shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center justify-center gap-0.5">
                <ArrowDownLeft className="w-3 h-3" />
                <span>Received</span>
              </div>
              <div className="text-lg font-black text-emerald-700 mt-0.5">
                {receivedCount}
              </div>
            </div>
          </div>

          {/* Gmail-style Tabs Strip */}
          <div className="px-3 border-b border-slate-200 bg-white flex items-center gap-1 text-xs shrink-0">
            {[
              { id: 'all', label: `All (${totalMsgCount})` },
              { id: 'sent', label: `Sent (${sentCount})` },
              { id: 'received', label: `Received (${receivedCount})` }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMsgFilter(tab.id)}
                className={`px-3 py-2.5 font-semibold border-b-2 transition-colors cursor-pointer ${
                  msgFilter === tab.id
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Gmail-Style Compact Message Rows (Click any row to read full message) */}
          <div className="flex-1 min-h-[180px] max-h-[340px] overflow-y-auto bg-white divide-y divide-slate-100 flex flex-col">
            {loadingTimeline && filteredMessages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-slate-400 px-4">
                Loading messages...
              </div>
            ) : filteredMessages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-slate-400 px-4">
                <MessageSquare className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
                No messages recorded yet. Send a mail on the left or log a communication on the right.
              </div>
            ) : (
              filteredMessages.map(msg => {
                const isSent = msg.direction === 'sent';
                const chMeta = getChannelMeta(msg.channel);
                const isExpanded = !!expandedMsgIds[msg.id];
                const senderLabel = isSent ? (msg.author || 'Admission Desk') : lead.name;
                const snippet = String(msg.message || '').replace(/\s+/g, ' ').trim();

                return (
                  <div key={msg.id} className="transition-colors">
                    {/* Compact Single-Line Gmail Row */}
                    <button
                      type="button"
                      onClick={() => toggleMsgExpand(msg.id)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 transition-colors cursor-pointer ${
                        isExpanded ? 'bg-indigo-50/40' : ''
                      }`}
                    >
                      {/* Direction & Channel Mini Indicator */}
                      <span
                        className={`w-5 h-5 rounded flex items-center justify-center shrink-0 border ${
                          isSent
                            ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
                            : 'bg-emerald-50 text-emerald-600 border-emerald-200'
                        }`}
                        title={isSent ? 'Sent' : 'Received'}
                      >
                        {isSent ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownLeft className="w-3 h-3" />}
                      </span>

                      {/* Sender / Name */}
                      <span className="w-24 sm:w-28 shrink-0 font-bold text-slate-900 text-xs truncate">
                        {senderLabel}
                      </span>

                      {/* Subject + Single-line Preview Snippet */}
                      <div className="flex-1 min-w-0 truncate text-xs">
                        <span className="font-semibold text-slate-900">
                          {msg.subject || msg.category || 'Message'}
                        </span>
                        {snippet && (
                          <span className="text-slate-500 font-normal">
                            {' — '}
                            {snippet}
                          </span>
                        )}
                      </div>

                      {/* Channel Pill & Compact Date */}
                      <div className="shrink-0 flex items-center gap-1.5">
                        <span className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${chMeta.badgeClass}`}>
                          <ChannelIcon channel={msg.channel} className="w-2.5 h-2.5" />
                          <span>{chMeta.short}</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 whitespace-nowrap">
                          {formatTimelineDate(msg.date).split(',')[0]}
                        </span>
                      </div>
                    </button>

                    {/* Expanded Full Message Drawer */}
                    {isExpanded && (
                      <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <span className="font-bold text-slate-800">{senderLabel}</span>
                            <span>&rarr;</span>
                            <span className="font-semibold text-slate-700">
                              {isSent ? (msg.toEmail ? `${lead.name} <${msg.toEmail}>` : lead.name) : 'Admissions Desk'}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-slate-500">
                            {formatTimelineDate(msg.date)}
                          </span>
                        </div>

                        {msg.subject && (
                          <div className="font-bold text-slate-900 text-xs">
                            {msg.subject}
                          </div>
                        )}

                        <p className="text-slate-700 whitespace-pre-wrap leading-relaxed text-[11.5px] bg-white p-2.5 rounded-lg border border-slate-200/80">
                          {msg.message}
                        </p>

                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span>Category: <strong>{msg.category}</strong></span>
                          <span>Channel: <strong>{msg.channel}</strong></span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ============================================================
            STYLE 3 (THIRD SIDE): LITTLE FORM — NAME, URGENCY, CATEGORY & COMMUNICATION PROCESS
           ============================================================ */}
        <div className="xl:col-span-3 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden h-full flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/80 flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-2xs shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 leading-tight">
                Lead &amp; Communication Form
              </h2>
              <p className="text-[10.5px] text-slate-500">
                Name, urgency, category &amp; channel
              </p>
            </div>
          </div>

          <form onSubmit={handleFormSubmit} className="p-3.5 space-y-3 text-xs flex-1 flex flex-col">
            {saveToast?.text && (
              <div className={`p-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 ${
                saveToast.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}>
                <CheckCircle2 className={`w-4 h-4 shrink-0 ${saveToast.type === 'error' ? 'text-rose-600' : 'text-emerald-600'}`} />
                <span>{saveToast.text}</span>
              </div>
            )}

            {/* 1. Name */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Lead Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                onBlur={() => {
                  if (formState.name.trim()) {
                    persistTimelineProfile({ name: formState.name.trim() });
                  }
                }}
                placeholder="Enter student name"
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* 2. Urgency */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Urgency Level
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {URGENCY_OPTIONS.map(u => {
                  const isActive = formState.urgency === u.value;
                  return (
                    <button
                      key={u.value}
                      type="button"
                      onClick={() => {
                        setFormState({ ...formState, urgency: u.value });
                        persistTimelineProfile({ urgency: u.value });
                      }}
                      className={`py-1.5 px-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer text-center ${
                        isActive ? u.activeClass : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {u.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Category */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={formState.category}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setFormState({ ...formState, category: nextCat });
                  persistTimelineProfile({ category: nextCat });
                }}
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                {CATEGORY_OPTIONS.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            {/* 4. Communication Process (Normal Dropdown) */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Communication Process (Platform)
              </label>
              <select
                value={formState.channel}
                onChange={(e) => {
                  const nextChannel = e.target.value;
                  setFormState({ ...formState, channel: nextChannel });
                  persistTimelineProfile({ channel: nextChannel });
                }}
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                {COMMUNICATION_CHANNELS.map(ch => (
                  <option key={ch.id} value={ch.id}>{ch.label}</option>
                ))}
              </select>
            </div>

            {/* 5. Subject & Message */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Subject / Topic
              </label>
              <input
                type="text"
                value={formState.subject}
                onChange={(e) => setFormState({ ...formState, subject: e.target.value })}
                placeholder={`e.g. ${formState.category} via ${formState.channel}`}
                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex-1 flex flex-col">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Message Content
              </label>
              <textarea
                rows={2}
                value={formState.message}
                onChange={(e) => setFormState({ ...formState, message: e.target.value })}
                placeholder={`Write your ${formState.channel} message or remarks...`}
                className="w-full flex-1 px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 min-h-[60px]"
              />
            </div>

            {/* Submit & Launch Actions */}
            <div className="space-y-1.5 pt-1 shrink-0">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save & Log to Timeline'}</span>
              </button>

              {['WhatsApp', 'Email', 'LinkedIn', 'Twitter', 'Instagram', 'Phone Call'].includes(formState.channel) && (
                <button
                  type="button"
                  onClick={handleLaunchChannel}
                  className="w-full py-1.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-slate-600" />
                  <span>Open in {formState.channel}</span>
                </button>
              )}
            </div>
          </form>
        </div>

      </div>
    </div>
  );
}
