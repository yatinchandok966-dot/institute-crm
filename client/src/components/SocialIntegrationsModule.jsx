import React, { useEffect, useMemo, useState } from 'react';
import {
  Share2,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Copy,
  RefreshCw,
  PlugZap,
  Save,
  Unplug,
  Eye,
  EyeOff,
  Webhook,
  Send,
  Activity,
  ShieldCheck,
  MessageCircle,
  Sparkles,
  Check
} from 'lucide-react';
import { apiFetch } from '../utils/api';

function FacebookIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M22 12.07C22 6.48 17.52 2 12 2S2 6.48 2 12.07c0 5.02 3.66 9.18 8.44 9.93v-7.03H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.9 3.78-3.9 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.77l-.44 2.9h-2.33V22c4.78-.75 8.43-4.91 8.43-9.93z" />
    </svg>
  );
}

function InstagramIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

const PLATFORM_META = {
  whatsapp: {
    key: 'whatsapp',
    name: 'WhatsApp',
    subtitle: 'WhatsApp Business Cloud API',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    activeRing: 'border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/30',
    iconBg: 'bg-emerald-600 text-white',
    buttonBg: 'bg-emerald-600 hover:bg-emerald-700',
    accountNameLabel: 'Business Profile Name',
    accountNamePlaceholder: 'e.g., EduPulse Academy Admissions',
    accountIdLabel: 'WhatsApp Phone Number ID',
    accountIdPlaceholder: 'e.g., 104829301928374',
    businessIdLabel: 'WhatsApp Business Account ID (WABA)',
    businessIdPlaceholder: 'e.g., 203948102938475',
    handleLabel: 'Business WhatsApp Number',
    handlePlaceholder: 'e.g., +91 98765 43210',
    tokenLabel: 'Permanent System User Access Token',
    webhookFields: ['messages', 'message_template_status_update'],
    featureFlags: [
      { key: 'captureInboundMessages', label: 'Capture incoming student WhatsApp replies in Lead Timeline' },
      { key: 'autoReplyGreeting', label: 'Allow automated instant welcome greeting on first message' },
      { key: 'templateSync', label: 'Enable approved WhatsApp template sync for counselors' },
    ],
    Icon: MessageCircle,
  },
  facebook: {
    key: 'facebook',
    name: 'Facebook',
    subtitle: 'Facebook Lead Ads & Messenger',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    activeRing: 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/30',
    iconBg: 'bg-blue-600 text-white',
    buttonBg: 'bg-blue-600 hover:bg-blue-700',
    accountNameLabel: 'Facebook Page Name',
    accountNamePlaceholder: 'e.g., EduPulse Academy Official',
    accountIdLabel: 'Facebook Page ID',
    accountIdPlaceholder: 'e.g., 102938475610293',
    businessIdLabel: 'Meta Business / App ID',
    businessIdPlaceholder: 'e.g., 918273645512345',
    handleLabel: 'Page Handle / URL',
    handlePlaceholder: 'e.g., facebook.com/edupulseacademy',
    tokenLabel: 'Facebook Page Access Token',
    webhookFields: ['leadgen', 'messages', 'messaging_postbacks'],
    featureFlags: [
      { key: 'leadAdsInstantSync', label: 'Instant Lead Ads form submission sync to CRM Leads' },
      { key: 'messengerInboxSync', label: 'Sync Facebook Messenger DMs directly to Lead Timeline' },
      { key: 'pageFormMapping', label: 'Auto-map campaign & course fields from Instant Forms' },
    ],
    Icon: FacebookIcon,
  },
  instagram: {
    key: 'instagram',
    name: 'Instagram',
    subtitle: 'Instagram Business & Lead DM',
    badgeClass: 'bg-pink-50 text-pink-700 border-pink-200',
    activeRing: 'border-pink-500 ring-2 ring-pink-500/20 bg-pink-50/30',
    iconBg: 'bg-gradient-to-tr from-amber-500 via-pink-600 to-purple-600 text-white',
    buttonBg: 'bg-pink-600 hover:bg-pink-700',
    accountNameLabel: 'Instagram Business Name',
    accountNamePlaceholder: 'e.g., EduPulse Tech Institute',
    accountIdLabel: 'Instagram Business Account ID',
    accountIdPlaceholder: 'e.g., 17841405793187218',
    businessIdLabel: 'Linked Facebook Page / Business ID',
    businessIdPlaceholder: 'e.g., 102938475610293',
    handleLabel: 'Instagram Username',
    handlePlaceholder: 'e.g., @edupulse.academy',
    tokenLabel: 'Instagram Graph / Page Access Token',
    webhookFields: ['messages', 'comments', 'leadgen'],
    featureFlags: [
      { key: 'dmAutoLeadCapture', label: 'Auto-create CRM Leads when prospects send an Instagram DM' },
      { key: 'storyMentionAlerts', label: 'Notify admissions team on Instagram story replies & mentions' },
      { key: 'commentToLead', label: 'Capture inquiry leads from reel & post comments' },
    ],
    Icon: InstagramIcon,
  },
};

const EMPTY_FORM = {
  enabled: false,
  displayName: '',
  accountName: '',
  accountId: '',
  businessId: '',
  phoneOrHandle: '',
  accessToken: '',
  webhookVerifyToken: '',
  appSecret: '',
  autoCreateLead: true,
  defaultCourse: '',
  defaultAssignee: 'Admissions Desk',
  defaultPriority: 'Warm',
  syncMessagesToTimeline: true,
  settings: {},
};

export default function SocialIntegrationsModule({
  courses = [],
  trainers = [],
  currentUser,
  onLeadSimulated
}) {
  const [selectedPlatform, setSelectedPlatform] = useState('whatsapp');
  const [integrations, setIntegrations] = useState({});
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [revealedVerifyToken, setRevealedVerifyToken] = useState('');
  const [showAccessToken, setShowAccessToken] = useState(false);
  const [showAppSecret, setShowAppSecret] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [toast, setToast] = useState({ type: '', text: '' });
  const [form, setForm] = useState(EMPTY_FORM);
  const [simLead, setSimLead] = useState({
    name: '',
    phone: '',
    course: '',
    message: '',
  });

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast(prev => (prev.text === text ? { type: '', text: '' } : prev));
    }, 5000);
  };

  const hydrateFormFromRecord = (record) => {
    if (!record) return;
    setForm({
      enabled: Boolean(record.enabled),
      displayName: record.displayName || PLATFORM_META[record.platform]?.subtitle || '',
      accountName: record.accountName || '',
      accountId: record.accountId || '',
      businessId: record.businessId || '',
      phoneOrHandle: record.phoneOrHandle || '',
      accessToken: '',
      webhookVerifyToken: '',
      appSecret: '',
      autoCreateLead: record.autoCreateLead !== false,
      defaultCourse: record.defaultCourse || '',
      defaultAssignee: record.defaultAssignee || 'Admissions Desk',
      defaultPriority: record.defaultPriority || 'Warm',
      syncMessagesToTimeline: record.syncMessagesToTimeline !== false,
      settings: record.settings || {},
    });
  };

  const loadIntegrations = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/social-integrations');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load social media integrations');
      }
      const map = {};
      for (const item of data.integrations || []) {
        map[item.platform] = item;
      }
      setIntegrations(map);
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      if (map[selectedPlatform]) {
        hydrateFormFromRecord(map[selectedPlatform]);
      }
    } catch (err) {
      showToast('error', err.message || 'Could not load social integrations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIntegrations();
  }, []);

  useEffect(() => {
    const rec = integrations[selectedPlatform];
    if (rec) {
      hydrateFormFromRecord(rec);
    }
    setRevealedVerifyToken('');
    setShowAccessToken(false);
    setShowAppSecret(false);
  }, [selectedPlatform]);

  const activeMeta = PLATFORM_META[selectedPlatform];
  const activeRecord = integrations[selectedPlatform] || null;
  const ActiveIcon = activeMeta.Icon;

  const fullWebhookUrl = useMemo(() => {
    const path = activeRecord?.webhookPath || `/api/webhooks/social/${selectedPlatform}`;
    if (typeof window === 'undefined') return path;
    return `${window.location.origin}${path}`;
  }, [activeRecord?.webhookPath, selectedPlatform]);

  const assigneeOptions = useMemo(() => {
    const names = new Set(['Admissions Desk']);
    for (const t of trainers || []) {
      if (t?.name) names.add(t.name);
    }
    return Array.from(names);
  }, [trainers]);

  const handleCopy = (key, value) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2200);
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        displayName: form.displayName.trim() || activeMeta.subtitle,
        enabled: Boolean(form.enabled),
        accountName: form.accountName.trim(),
        accountId: form.accountId.trim(),
        businessId: form.businessId.trim(),
        phoneOrHandle: form.phoneOrHandle.trim(),
        autoCreateLead: Boolean(form.autoCreateLead),
        defaultCourse: form.defaultCourse,
        defaultAssignee: form.defaultAssignee || 'Admissions Desk',
        defaultPriority: form.defaultPriority || 'Warm',
        syncMessagesToTimeline: Boolean(form.syncMessagesToTimeline),
        settings: form.settings || {},
      };
      if (form.accessToken.trim()) payload.accessToken = form.accessToken.trim();
      if (form.webhookVerifyToken.trim()) payload.webhookVerifyToken = form.webhookVerifyToken.trim();
      if (form.appSecret.trim()) payload.appSecret = form.appSecret.trim();

      const res = await apiFetch(`/api/admin/social-integrations/${selectedPlatform}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save settings');
      }

      setIntegrations(prev => ({ ...prev, [selectedPlatform]: data.integration }));
      if (data.log) setLogs(prev => [data.log, ...prev].slice(0, 30));
      hydrateFormFromRecord(data.integration);
      showToast('success', `${activeMeta.name} integration settings saved to PostgreSQL.`);
    } catch (err) {
      showToast('error', err.message || 'Could not save integration settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      const res = await apiFetch(`/api/admin/social-integrations/${selectedPlatform}/test`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => null);
      if (data?.integration) {
        setIntegrations(prev => ({ ...prev, [selectedPlatform]: data.integration }));
      }
      if (data?.log) {
        setLogs(prev => [data.log, ...prev].slice(0, 30));
      }
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Connection test failed');
      }
      showToast(
        'success',
        `${activeMeta.name} verified with Meta Graph API (${data.remoteInfo?.verified_name || data.remoteInfo?.name || data.remoteInfo?.username || 'OK'}).`
      );
    } catch (err) {
      showToast('error', err.message || 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleGenerateVerifyToken = async () => {
    setRotatingToken(true);
    try {
      const res = await apiFetch(`/api/admin/social-integrations/${selectedPlatform}/generate-verify-token`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to generate verify token');
      }
      setIntegrations(prev => ({ ...prev, [selectedPlatform]: data.integration }));
      if (data.log) setLogs(prev => [data.log, ...prev].slice(0, 30));
      setRevealedVerifyToken(data.verifyToken || '');
      showToast('success', `Generated new ${activeMeta.name} webhook verify token. Copy it into Meta Developer Portal.`);
    } catch (err) {
      showToast('error', err.message || 'Could not generate verify token.');
    } finally {
      setRotatingToken(false);
    }
  };

  const handleDisconnect = async () => {
    setSaving(true);
    try {
      const res = await apiFetch(`/api/admin/social-integrations/${selectedPlatform}/disconnect`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to disconnect integration');
      }
      setIntegrations(prev => ({ ...prev, [selectedPlatform]: data.integration }));
      if (data.log) setLogs(prev => [data.log, ...prev].slice(0, 30));
      hydrateFormFromRecord(data.integration);
      showToast('success', `${activeMeta.name} credentials cleared and integration paused.`);
    } catch (err) {
      showToast('error', err.message || 'Could not disconnect.');
    } finally {
      setSaving(false);
    }
  };

  const handleSimulateLead = async (e) => {
    e.preventDefault();
    setSimulating(true);
    try {
      const res = await apiFetch(`/api/admin/social-integrations/${selectedPlatform}/simulate-lead`, {
        method: 'POST',
        body: JSON.stringify({
          name: simLead.name.trim() || undefined,
          phone: simLead.phone.trim() || undefined,
          course: simLead.course || form.defaultCourse || undefined,
          message: simLead.message.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to capture test lead');
      }
      if (data.log) setLogs(prev => [data.log, ...prev].slice(0, 30));
      setSimLead({ name: '', phone: '', course: '', message: '' });
      if (onLeadSimulated) onLeadSimulated();
      showToast(
        'success',
        `${activeMeta.name} lead "${data.lead?.name || 'Student'}" captured and logged to Timeline!`
      );
    } catch (err) {
      showToast('error', err.message || 'Could not create test social lead.');
    } finally {
      setSimulating(false);
    }
  };

  const statusBadge = (rec) => {
    const status = rec?.connectionStatus || 'Not Configured';
    if (status === 'Connected') {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (status === 'Error') {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    if (status.startsWith('Configured')) {
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    }
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  const platformLogs = useMemo(
    () => logs.filter(l => l.platform === selectedPlatform),
    [logs, selectedPlatform]
  );

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Share2 className="w-4 h-4" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Social Media Integrations
            </h1>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              Superadmin Panel ({currentUser?.role || 'Director'})
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">
            Connect WhatsApp Business, Facebook Lead Ads &amp; Messenger, and Instagram Business to automatically capture leads and sync inbound conversations.
          </p>
        </div>

        <button
          type="button"
          onClick={loadIntegrations}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-2xs disabled:opacity-60 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Toast Feedback */}
      {toast.text && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* 3 Platform Selector Cards: WhatsApp, Facebook, Instagram */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {['whatsapp', 'facebook', 'instagram'].map((key) => {
          const meta = PLATFORM_META[key];
          const rec = integrations[key];
          const IconComp = meta.Icon;
          const isSelected = selectedPlatform === key;

          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedPlatform(key)}
              className={`text-left bg-white rounded-xl border p-4 transition-all shadow-2xs hover:shadow-xs ${
                isSelected ? meta.activeRing : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-xs ${meta.iconBg}`}>
                    <IconComp className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">{meta.name}</h3>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          rec?.enabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {rec?.enabled ? 'ACTIVE' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{meta.subtitle}</p>
                  </div>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusBadge(rec)}`}>
                  {rec?.connectionStatus || 'Not Configured'}
                </span>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span className="truncate max-w-[190px] font-medium text-slate-700">
                  {rec?.accountName || rec?.phoneOrHandle || 'Click to configure account'}
                </span>
                <span className="text-[10px] font-semibold text-indigo-600">
                  {isSelected ? 'Editing' : 'Configure →'}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Platform Configuration Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Form (2 cols) */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
        >
          {/* Card Header */}
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${activeMeta.iconBg}`}>
                <ActiveIcon className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {activeMeta.name} Integration Configuration
                </h2>
                <p className="text-[11px] text-slate-500">
                  Encrypted with AES-256-GCM before storing in PostgreSQL
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none bg-white px-3 py-1.5 rounded-lg border border-slate-200">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm(prev => ({ ...prev, enabled: e.target.checked }))}
                className="w-4 h-4 accent-indigo-600 rounded"
              />
              <span className="text-xs font-bold text-slate-800">
                Enable {activeMeta.name}
              </span>
            </label>
          </div>

          <div className="p-6 space-y-6">
            {activeRecord?.lastError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Last connection error: </span>
                  <span>{activeRecord.lastError}</span>
                </div>
              </div>
            )}

            {/* Account & API Credentials */}
            <div className="space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                1. Account &amp; Meta API Credentials
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {activeMeta.accountNameLabel}
                  </label>
                  <input
                    type="text"
                    value={form.accountName}
                    onChange={(e) => setForm(prev => ({ ...prev, accountName: e.target.value }))}
                    placeholder={activeMeta.accountNamePlaceholder}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {activeMeta.handleLabel}
                  </label>
                  <input
                    type="text"
                    value={form.phoneOrHandle}
                    onChange={(e) => setForm(prev => ({ ...prev, phoneOrHandle: e.target.value }))}
                    placeholder={activeMeta.handlePlaceholder}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {activeMeta.accountIdLabel}
                  </label>
                  <input
                    type="text"
                    value={form.accountId}
                    onChange={(e) => setForm(prev => ({ ...prev, accountId: e.target.value }))}
                    placeholder={activeMeta.accountIdPlaceholder}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {activeMeta.businessIdLabel}
                  </label>
                  <input
                    type="text"
                    value={form.businessId}
                    onChange={(e) => setForm(prev => ({ ...prev, businessId: e.target.value }))}
                    placeholder={activeMeta.businessIdPlaceholder}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      {activeMeta.tokenLabel}
                    </label>
                    {activeRecord?.hasAccessToken && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                        Saved (Encrypted)
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showAccessToken ? 'text' : 'password'}
                      value={form.accessToken}
                      onChange={(e) => setForm(prev => ({ ...prev, accessToken: e.target.value }))}
                      placeholder={
                        activeRecord?.hasAccessToken
                          ? 'Saved — enter new token to replace'
                          : 'Paste EAAG... Meta Graph API token'
                      }
                      className="w-full pl-3 pr-9 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccessToken(s => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      title={showAccessToken ? 'Hide token' : 'Show token'}
                    >
                      {showAccessToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Meta App Secret (Webhook Signature)
                    </label>
                    {activeRecord?.hasAppSecret && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                        Saved (Encrypted)
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showAppSecret ? 'text' : 'password'}
                      value={form.appSecret}
                      onChange={(e) => setForm(prev => ({ ...prev, appSecret: e.target.value }))}
                      placeholder={
                        activeRecord?.hasAppSecret
                          ? 'Saved — enter new secret to replace'
                          : 'Optional X-Hub-Signature-256 secret'
                      }
                      className="w-full pl-3 pr-9 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAppSecret(s => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      title={showAppSecret ? 'Hide secret' : 'Show secret'}
                    >
                      {showAppSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Lead Routing & Sync Automation */}
            <div className="pt-4 border-t border-slate-100 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                2. Lead Capture &amp; CRM Routing Rules
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Interested Course
                  </label>
                  <select
                    value={form.defaultCourse}
                    onChange={(e) => setForm(prev => ({ ...prev, defaultCourse: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">General Course Inquiry</option>
                    {courses.map((c) => (
                      <option key={c.id || c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Assigned Counselor
                  </label>
                  <select
                    value={form.defaultAssignee}
                    onChange={(e) => setForm(prev => ({ ...prev, defaultAssignee: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {assigneeOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Lead Priority
                  </label>
                  <select
                    value={form.defaultPriority}
                    onChange={(e) => setForm(prev => ({ ...prev, defaultPriority: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="Hot">Hot</option>
                    <option value="Warm">Warm</option>
                    <option value="Cold">Cold</option>
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-2.5">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoCreateLead}
                    onChange={(e) => setForm(prev => ({ ...prev, autoCreateLead: e.target.checked }))}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  Auto-create new CRM Leads with source &ldquo;{activeMeta.name}&rdquo;
                </label>

                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.syncMessagesToTimeline}
                    onChange={(e) => setForm(prev => ({ ...prev, syncMessagesToTimeline: e.target.checked }))}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  Sync incoming {activeMeta.name} messages into Lead Timeline History
                </label>

                {activeMeta.featureFlags.map((flag) => (
                  <label key={flag.key} className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.settings?.[flag.key])}
                      onChange={(e) =>
                        setForm(prev => ({
                          ...prev,
                          settings: { ...(prev.settings || {}), [flag.key]: e.target.checked }
                        }))
                      }
                      className="w-4 h-4 accent-indigo-600 rounded"
                    />
                    {flag.label}
                  </label>
                ))}
              </div>
            </div>

            {/* Footer Action Buttons */}
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={saving}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white shadow-xs disabled:opacity-60 ${activeMeta.buttonBg}`}
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : `Save ${activeMeta.name} Settings`}
                </button>

                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testing || !activeRecord?.hasAccessToken}
                  title={!activeRecord?.hasAccessToken ? 'Save an Access Token first' : 'Verify token with Meta Graph API'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                >
                  <PlugZap className={`w-3.5 h-3.5 text-indigo-600 ${testing ? 'animate-pulse' : ''}`} />
                  {testing ? 'Testing...' : 'Test Meta Connection'}
                </button>
              </div>

              {(activeRecord?.hasAccessToken || activeRecord?.enabled) && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Right Side Column: Webhook Setup + Test Lead Capture + Logs */}
        <div className="space-y-6">
          {/* Meta Webhook Setup Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 shadow-2xs">
            <div className="flex items-center gap-2">
              <Webhook className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Meta Webhook Endpoint</h3>
            </div>
            <p className="text-[11px] text-slate-500">
              Paste this Callback URL and Verify Token into Meta for Developers under {activeMeta.name} Webhooks.
            </p>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Callback URL
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={fullWebhookUrl}
                  className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => handleCopy('webhook', fullWebhookUrl)}
                  className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600"
                  title="Copy Callback URL"
                >
                  {copiedKey === 'webhook' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                  <KeyRound className="w-3 h-3" />
                  Webhook Verify Token
                </label>
                <button
                  type="button"
                  onClick={handleGenerateVerifyToken}
                  disabled={rotatingToken}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
                >
                  {rotatingToken ? 'Generating...' : 'Generate New Token'}
                </button>
              </div>

              {revealedVerifyToken ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={revealedVerifyToken}
                    className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-emerald-50 border border-emerald-300 rounded-lg text-emerald-900"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy('verifyToken', revealedVerifyToken)}
                    className="p-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                    title="Copy Verify Token"
                  >
                    {copiedKey === 'verifyToken' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              ) : (
                <input
                  type="text"
                  value={form.webhookVerifyToken}
                  onChange={(e) => setForm(prev => ({ ...prev, webhookVerifyToken: e.target.value }))}
                  placeholder={
                    activeRecord?.webhookVerifyTokenPreview
                      ? `Current: ${activeRecord.webhookVerifyTokenPreview}`
                      : 'Enter custom verify token or click Generate'
                  }
                  className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            <div className="pt-2 border-t border-slate-100">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Subscribe Fields in Meta Portal
              </p>
              <div className="flex flex-wrap gap-1.5">
                {activeMeta.webhookFields.map((f) => (
                  <span key={f} className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {f}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Test Lead Capture Card */}
          <form
            onSubmit={handleSimulateLead}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 shadow-2xs"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-900">
                Test {activeMeta.name} Lead Capture
              </h3>
            </div>
            <p className="text-[11px] text-slate-500">
              Simulate an incoming {activeMeta.name} lead/DM to verify CRM Lead creation, Notifications, and Timeline sync.
            </p>

            <input
              type="text"
              value={simLead.name}
              onChange={(e) => setSimLead(prev => ({ ...prev, name: e.target.value }))}
              placeholder={`Student Name (e.g. Aarav ${activeMeta.name})`}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              type="text"
              value={simLead.phone}
              onChange={(e) => setSimLead(prev => ({ ...prev, phone: e.target.value }))}
              placeholder="Phone (optional, auto-generates if blank)"
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <textarea
              rows={2}
              value={simLead.message}
              onChange={(e) => setSimLead(prev => ({ ...prev, message: e.target.value }))}
              placeholder={`Sample ${activeMeta.name} inquiry message...`}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
            <button
              type="submit"
              disabled={simulating}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {simulating ? 'Capturing Lead...' : `Simulate Incoming ${activeMeta.name} Lead`}
            </button>
          </form>

          {/* Activity Logs Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-slate-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {activeMeta.name} Sync Logs
                </h3>
              </div>
              <span className="text-[10px] font-bold text-slate-500">
                {platformLogs.length} events
              </span>
            </div>

            {platformLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                No webhook or configuration events recorded for {activeMeta.name} yet.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {platformLogs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          log.status === 'error'
                            ? 'text-rose-600'
                            : log.status === 'warning'
                            ? 'text-amber-600'
                            : 'text-emerald-600'
                        }`}
                      >
                        {log.eventType.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString() : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 leading-snug">{log.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
