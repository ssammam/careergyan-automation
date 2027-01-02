"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  FolderDown,
  Home,
  IndianRupee,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Wallet,
  Webhook,
  X,
} from "lucide-react";
import LoginScreen from "@/components/LoginScreen";

type UserRole = "admin" | "manager" | "care";

interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

interface CallLogEntry {
  id: string;
  authorName: string;
  authorRole: UserRole;
  outcome: string;
  note: string;
  scheduledFollowUpAt?: string;
  createdAt: string;
}

interface LeadRecord {
  id: string;
  phone: string;
  name: string;
  email?: string;
  interest: string;
  subInterest?: string;
  stage: string;
  details?: string;
  source: string;
  adAccountName?: string;
  campaignName?: string;
  adSetName?: string;
  adName?: string;
  formName?: string;
  batchId: string;
  assignedToUserId?: string;
  assignedToName?: string;
  lastCallOutcome?: string;
  scheduledFollowUpAt?: string;
  callLogs: CallLogEntry[];
  lastInboundAt?: string;
  lastMessageAt: string;
  welcomeFlowSentAt?: string;
  paymentFlowSentAt?: string;
  paymentStatus: "not_sent" | "link_sent" | "paid";
  paymentAmountInr: number;
  paymentLink?: string;
  optedIn: boolean;
  createdAt: string;
  windowStatus: { open: boolean; hoursRemaining: number };
}

interface MessageLogRecord {
  id: string;
  waMessageId?: string;
  phone: string;
  direction: "inbound" | "outbound";
  type: string;
  content: string;
  status: string;
  sentByUserName?: string;
  sentByRole?: string;
  error?: string;
  createdAt: string;
}

interface CampaignRecord {
  id: string;
  name: string;
  templateName: string;
  languageCode: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  retryCount: number;
  createdAt: string;
}

interface MarketingWebhookConfig {
  id: string;
  name: string;
  platform: string;
  adAccountId?: string;
  outboundStatusWebhookUrl?: string;
  active: boolean;
  totalLeadsReceived: number;
  lastEventAt?: string;
}

interface WebhookEventRecord {
  id: string;
  source: string;
  eventType: string;
  summary: string;
  status: string;
  createdAt: string;
}

interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active?: boolean;
}

interface DashboardData {
  currentUser: CurrentUser;
  credentialsConfigured: boolean;
  verifyTokenConfigured: boolean;
  stats: {
    totalLeads: number;
    metaAdsLeads: number;
    paid100Leads: number;
    bookedLeads: number;
    optedInLeads: number;
    open24hCount: number;
    totalMessages: number;
    totalCampaigns: number;
    failedDeliveries: number;
  };
  settings: {
    autoReplyEnabled: boolean;
    simulationMode: boolean;
    walletBalanceInr: number;
    costPerMessageInr: number;
    flow1Enabled: boolean;
    flow1TemplateName: string;
    flow1MessageText: string;
    flow2Enabled: boolean;
    flow2TemplateName: string;
    flow2PaymentLink: string;
    flow2AmountInr: number;
    flow2MessageText: string;
  };
  leads: LeadRecord[];
  messages: MessageLogRecord[];
  campaigns: CampaignRecord[];
  marketingWebhooks: MarketingWebhookConfig[];
  webhookEvents: WebhookEventRecord[];
  team: TeamMember[];
}

interface TemplateOption {
  name: string;
  category: string;
  language: string;
  description?: string;
  sampleBody?: string;
  status?: string;
}

interface SimulatorReply {
  kind: "text" | "buttons" | "list";
  header?: string;
  body: string;
  footer?: string;
  buttons?: Array<{ id: string; title: string }>;
  sections?: Array<{
    title: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>;
}

interface ChatTurn {
  id: string;
  sender: "user" | "bot";
  text: string;
  replyPayload?: SimulatorReply;
}

type ActiveTab = "leads" | "automation" | "campaigns" | "simulator" | "team";
type QuickChip =
  | "all"
  | "meta_ads"
  | "whatsapp_inbound"
  | "open_24h"
  | "paid_100"
  | "booked";

const LEAD_STAGES = [
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "call_completed", label: "Call Completed" },
  { id: "follow_up_scheduled", label: "Follow-Up Scheduled" },
  { id: "payment_pending", label: "₹100 Payment Pending" },
  { id: "registered_100", label: "Registered (₹100 Paid)" },
  { id: "booked", label: "Booked" },
  { id: "not_interested", label: "Not Interested" },
];

const AVATAR_COLORS = [
  "from-blue-600 to-indigo-600",
  "from-sky-500 to-blue-600",
  "from-indigo-500 to-violet-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-500",
];

export default function DashboardClient() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [authState, setAuthState] = useState<
    "checking" | "unauthenticated" | "authenticated"
  >("checking");
  const [activeTab, setActiveTab] = useState<ActiveTab>("leads");
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [youOpen, setYouOpen] = useState(true);
  const [subsOpen, setSubsOpen] = useState(true);
  const [opsOpen, setOpsOpen] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [templates, setTemplates] = useState<TemplateOption[]>([]);

  // Filters & Search
  const [quickChip, setQuickChip] = useState<QuickChip>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [batchFilter, setBatchFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");

  // Selected Lead & Care Call Console
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [callOutcome, setCallOutcome] = useState("Connected - Interested");
  const [callNote, setCallNote] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [replyText, setReplyText] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState(
    "careergyan_post_call_thanks"
  );
  const [templateParam1, setTemplateParam1] = useState("");
  const [templateParam2, setTemplateParam2] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  // Add / Simulate Lead & Bulk Import
  const [showAddLead, setShowAddLead] = useState(false);
  const [newLeadName, setNewLeadName] = useState("");
  const [newLeadPhone, setNewLeadPhone] = useState("");
  const [newLeadSource, setNewLeadSource] = useState<"meta_ads" | "manual">(
    "meta_ads"
  );
  const [newLeadCampaign, setNewLeadCampaign] = useState(
    "Study Abroad Fall 2026"
  );
  const [newLeadAdName, setNewLeadAdName] = useState(
    "Carousel - UK & Canada Scholarships"
  );
  const [showImportBox, setShowImportBox] = useState(false);
  const [bulkImportText, setBulkImportText] = useState("");
  const [bulkBatchName, setBulkBatchName] = useState(
    `batch_${new Date().toISOString().slice(0, 10)}`
  );

  // 2-Flow Settings & Webhooks
  const [flowSettingsDraft, setFlowSettingsDraft] = useState<
    DashboardData["settings"] | null
  >(null);
  const [hookName, setHookName] = useState("");
  const [hookPlatform, setHookPlatform] = useState<
    "meta_ads" | "google_ads" | "custom_marketing"
  >("meta_ads");
  const [hookAdAccount, setHookAdAccount] = useState("");
  const [hookOutboundUrl, setHookOutboundUrl] = useState("");

  // Campaigns
  const [campName, setCampName] = useState("Career Counselling Intake 2026");
  const [campTemplate, setCampTemplate] = useState(
    "careergyan_counselling_invite"
  );
  const [campLang, setCampLang] = useState("en_US");
  const [campParam1, setCampParam1] = useState("Student");
  const [campTarget, setCampTarget] = useState<
    "opted_in" | "meta_ads" | "study_abroad" | "custom"
  >("opted_in");
  const [campCustomNumbers, setCampCustomNumbers] = useState("");
  const [campLaunching, setCampLaunching] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Simulator
  const [simPhone, setSimPhone] = useState("919876543210");
  const [simName, setSimName] = useState("Aarav");
  const [simInput, setSimInput] = useState("");
  const [simSending, setSimSending] = useState(false);
  const [simTurns, setSimTurns] = useState<ChatTurn[]>([
    {
      id: "intro",
      sender: "bot",
      text: 'Send "Hi" to preview the CareerGyan WhatsApp Bot (running on top of the 2 initial flows).',
    },
  ]);

  // Admin Team Management
  const [teamList, setTeamList] = useState<TeamMember[]>([]);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("care");

  const loadDashboard = useCallback(async () => {
    try {
      const [dashRes, tplRes] = await Promise.all([
        fetch("/api/dashboard", { cache: "no-store" }),
        fetch("/api/whatsapp/templates", { cache: "no-store" }),
      ]);

      if (dashRes.status === 401) {
        setAuthState("unauthenticated");
        setData(null);
        return;
      }

      if (dashRes.ok) {
        const dashJson: DashboardData = await dashRes.json();
        setData(dashJson);
        setFlowSettingsDraft(dashJson.settings);
        setAuthState("authenticated");

        if (dashJson.currentUser.role === "admin") {
          const usrRes = await fetch("/api/users", { cache: "no-store" });
          if (usrRes.ok) {
            const usrJson = await usrRes.json();
            setTeamList(usrJson.users || []);
          }
        }
      }

      if (tplRes.ok) {
        const tplJson = await tplRes.json();
        setTemplates([
          ...(tplJson.metaTemplates || []),
          ...(tplJson.starterTemplates || []),
        ]);
      }
    } catch {
      setBanner({ type: "err", text: "Failed to load dashboard." });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      if (!cancelled) await loadDashboard();
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [loadDashboard]);

  const uniqueCampaigns = useMemo(() => {
    if (!data) return [];
    return Array.from(
      new Set(data.leads.map((l) => l.campaignName).filter(Boolean) as string[])
    );
  }, [data]);

  const uniqueBatches = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.leads.map((l) => l.batchId).filter(Boolean)));
  }, [data]);

  const filteredLeads = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.leads.filter((lead) => {
      if (quickChip === "meta_ads" && lead.source !== "meta_ads") return false;
      if (
        quickChip === "whatsapp_inbound" &&
        lead.source !== "whatsapp_inbound"
      )
        return false;
      if (quickChip === "open_24h" && !lead.windowStatus.open) return false;
      if (quickChip === "paid_100" && lead.paymentStatus !== "paid")
        return false;
      if (
        quickChip === "booked" &&
        lead.stage !== "booked" &&
        lead.stage !== "registered_100"
      )
        return false;
      if (
        campaignFilter !== "all" &&
        (lead.campaignName || "") !== campaignFilter
      )
        return false;
      if (batchFilter !== "all" && lead.batchId !== batchFilter) return false;
      if (stageFilter !== "all" && lead.stage !== stageFilter) return false;

      if (q) {
        const hay = [
          lead.name,
          lead.phone,
          lead.email,
          lead.campaignName,
          lead.adName,
          lead.adAccountName,
          lead.details,
          lead.lastCallOutcome,
          ...lead.callLogs.map((c) => c.note),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, quickChip, searchQuery, campaignFilter, batchFilter, stageFilter]);

  const selectedLead = useMemo(() => {
    if (!data) return null;
    if (selectedLeadId) {
      return data.leads.find((l) => l.id === selectedLeadId) || null;
    }
    return filteredLeads[0] || null;
  }, [data, selectedLeadId, filteredLeads]);

  const selectedTimeline = useMemo(() => {
    if (!data || !selectedLead) return [];
    return data.messages
      .filter((m) => m.phone === selectedLead.phone)
      .slice()
      .reverse();
  }, [data, selectedLead]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthState("unauthenticated");
    setData(null);
  }

  async function updateSettings(
    patch: Record<string, unknown>,
    okMsg?: string
  ) {
    const res = await fetch("/api/dashboard", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (res.ok) {
      if (okMsg) setBanner({ type: "ok", text: okMsg });
      await loadDashboard();
    } else {
      setBanner({
        type: "err",
        text: json.error || "Failed to update settings",
      });
    }
  }

  async function handleCreateOrSimulateLead(e: React.FormEvent) {
    e.preventDefault();
    if (!newLeadPhone.trim()) return;

    const endpoint =
      newLeadSource === "meta_ads" ? "/api/webhooks/meta-leads" : "/api/leads";

    const payload =
      newLeadSource === "meta_ads"
        ? {
            phone: newLeadPhone,
            name: newLeadName || "Student",
            campaignName: newLeadCampaign,
            adName: newLeadAdName,
            adAccountName: "Meta Ads Manager",
          }
        : {
            phone: newLeadPhone,
            name: newLeadName || "Student",
            source: "manual",
            campaignName: newLeadCampaign || undefined,
            triggerTwoFlows: true,
          };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (res.ok) {
      setBanner({
        type: "ok",
        text: "Lead received! Flow 1 (Welcome) & Flow 2 (₹100 Registration Link) sent automatically.",
      });
      setNewLeadName("");
      setNewLeadPhone("");
      setShowAddLead(false);
      await loadDashboard();
    } else {
      setBanner({ type: "err", text: json.error || "Failed to ingest lead" });
    }
  }

  async function handleBulkImport() {
    const lines = bulkImportText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedLeads = lines
      .map((line) => {
        const parts = line.split(",").map((p) => p.trim());
        return {
          phone: parts[0] || "",
          name: parts[1] || "Student",
          campaignName: parts[2] || undefined,
        };
      })
      .filter((l) => l.phone.length >= 8);

    if (parsedLeads.length === 0) {
      setBanner({
        type: "err",
        text: "Enter lines formatted as: phone, name, campaign",
      });
      return;
    }

    const res = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leads: parsedLeads,
        batchId: bulkBatchName.trim() || undefined,
        triggerTwoFlows: false,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setBanner({
        type: "ok",
        text: `Batch "${json.batchId}" imported: ${json.added} added, ${json.updated} updated.`,
      });
      setBulkImportText("");
      setShowImportBox(false);
      await loadDashboard();
    } else {
      setBanner({ type: "err", text: json.error || "Import failed" });
    }
  }

  async function handlePatchLead(
    leadId: string,
    patch: Record<string, unknown>,
    msg?: string
  ) {
    const res = await fetch("/api/leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: leadId, ...patch }),
    });
    const json = await res.json();
    if (res.ok) {
      if (msg) setBanner({ type: "ok", text: msg });
      await loadDashboard();
    } else {
      setBanner({ type: "err", text: json.error || "Update failed" });
    }
  }

  async function handleDeleteLead(lead: LeadRecord) {
    if (!window.confirm(`Delete lead "${lead.name}" (+${lead.phone})?`)) return;
    const res = await fetch(`/api/leads?id=${encodeURIComponent(lead.id)}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (res.ok) {
      if (selectedLeadId === lead.id) setSelectedLeadId(null);
      setBanner({ type: "ok", text: `Deleted lead "${lead.name}".` });
      await loadDashboard();
    } else {
      setBanner({ type: "err", text: json.error || "Failed to delete lead" });
    }
  }

  async function handleDeleteWebhook(wh: MarketingWebhookConfig) {
    if (!window.confirm(`Remove integration "${wh.name}"?`)) return;
    const res = await fetch(
      `/api/webhooks/marketing?id=${encodeURIComponent(wh.id)}`,
      { method: "DELETE" }
    );
    const json = await res.json();
    if (res.ok) {
      setBanner({ type: "ok", text: `Removed integration "${wh.name}".` });
      await loadDashboard();
    } else {
      setBanner({
        type: "err",
        text: json.error || "Failed to remove integration",
      });
    }
  }

  async function handleDeleteCampaign(campaign: CampaignRecord) {
    if (!window.confirm(`Delete campaign "${campaign.name}"?`)) return;
    const res = await fetch(
      `/api/campaigns?id=${encodeURIComponent(campaign.id)}`,
      { method: "DELETE" }
    );
    const json = await res.json();
    if (res.ok) {
      setBanner({ type: "ok", text: `Deleted campaign "${campaign.name}".` });
      await loadDashboard();
    } else {
      setBanner({
        type: "err",
        text: json.error || "Failed to delete campaign",
      });
    }
  }

  async function handleSaveCallLog(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead || !callNote.trim()) return;
    await handlePatchLead(
      selectedLead.id,
      {
        callLog: {
          outcome: callOutcome,
          note: callNote.trim(),
          scheduledFollowUpAt: followUpDate || undefined,
        },
      },
      "Call outcome & notes saved."
    );
    setCallNote("");
  }

  async function handleSendWhatsAppMessage(options: {
    text?: string;
    templateName?: string;
    bodyParams?: string[];
    markPostCallType?: "thanks" | "schedule" | "payment_100" | "custom";
  }) {
    if (!selectedLead) return;
    setSendingMsg(true);
    try {
      const res = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: selectedLead.phone,
          name: selectedLead.name,
          ...options,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setReplyText("");
        setBanner({
          type: "ok",
          text: json.usedTemplate
            ? `Approved template sent (${json.simulated ? "Simulated" : "Live"}).`
            : `WhatsApp message sent within 24h window (${json.simulated ? "Simulated" : "Live"}).`,
        });
        await loadDashboard();
      } else {
        setBanner({
          type: "err",
          text: json.error || "Failed to send message",
        });
      }
    } finally {
      setSendingMsg(false);
    }
  }

  function handleDownloadBatchCsv() {
    const sourceParam =
      quickChip === "meta_ads" || quickChip === "whatsapp_inbound"
        ? quickChip
        : "all";
    const paymentParam = quickChip === "paid_100" ? "paid" : "all";
    const params = new URLSearchParams({
      search: searchQuery,
      source: sourceParam,
      campaign: campaignFilter,
      batchId: batchFilter,
      stage: stageFilter,
      paymentStatus: paymentParam,
    });
    window.location.href = `/api/leads/export?${params.toString()}`;
  }

  async function handleRegisterWebhook(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/webhooks/marketing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register_config",
        name: hookName,
        platform: hookPlatform,
        adAccountId: hookAdAccount,
        outboundStatusWebhookUrl: hookOutboundUrl,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setHookName("");
      setHookAdAccount("");
      setHookOutboundUrl("");
      setBanner({ type: "ok", text: "Ad / Marketing Webhook connected." });
      await loadDashboard();
    } else {
      setBanner({ type: "err", text: json.error || "Failed to add webhook" });
    }
  }

  async function handleLaunchCampaign() {
    if (!data) return;
    setCampLaunching(true);
    try {
      let recipients: Array<{ phone: string; name?: string }> = [];
      if (campTarget === "custom") {
        recipients = campCustomNumbers
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((phone) => ({ phone, name: "Student" }));
      } else {
        recipients = data.leads
          .filter((l) => l.optedIn)
          .filter((l) => {
            if (campTarget === "meta_ads") return l.source === "meta_ads";
            if (campTarget === "study_abroad")
              return l.interest === "study_abroad";
            return true;
          })
          .map((l) => ({ phone: l.phone, name: l.name }));
      }

      if (recipients.length === 0) {
        setBanner({
          type: "err",
          text: "No eligible recipients in selected target.",
        });
        return;
      }

      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: campName,
          templateName: campTemplate,
          languageCode: campLang,
          bodyParams: campParam1.trim() ? [campParam1.trim()] : [],
          recipients,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setBanner({
          type: "ok",
          text: `Campaign "${campName}" sent to ${json.campaign.totalRecipients} leads (${json.simulated ? "Simulated" : "Live"}).`,
        });
        await loadDashboard();
      } else {
        setBanner({ type: "err", text: json.error || "Campaign failed" });
      }
    } finally {
      setCampLaunching(false);
    }
  }

  async function handleRetryFailed() {
    setRetrying(true);
    try {
      const res = await fetch("/api/campaigns/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      setBanner({
        type: "ok",
        text: `Retry finished: ${json.retried} retried, ${json.recovered} recovered, ${json.stillFailed} failed.`,
      });
      await loadDashboard();
    } finally {
      setRetrying(false);
    }
  }

  async function runSimulation(text: string, buttonPayload?: string) {
    if (!text.trim() && !buttonPayload) return;
    setSimSending(true);
    setSimTurns((prev) => [
      ...prev,
      {
        id: `u_${Date.now()}`,
        sender: "user",
        text: buttonPayload ? `${text} (${buttonPayload})` : text,
      },
    ]);
    setSimInput("");

    try {
      const res = await fetch("/api/whatsapp/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: simPhone,
          name: simName,
          text,
          buttonPayload,
        }),
      });
      const result = await res.json();
      if (res.ok && result.replies?.length > 0) {
        const botTurns: ChatTurn[] = result.replies.map(
          (r: SimulatorReply, i: number) => ({
            id: `b_${Date.now()}_${i}`,
            sender: "bot",
            text: r.body,
            replyPayload: r,
          })
        );
        setSimTurns((prev) => [...prev, ...botTurns]);
      } else {
        setSimTurns((prev) => [
          ...prev,
          {
            id: `b_${Date.now()}`,
            sender: "bot",
            text: `[${result.reason || "Logged"}]`,
          },
        ]);
      }
      await loadDashboard();
    } finally {
      setSimSending(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newUserName,
        email: newUserEmail,
        password: newUserPassword,
        role: newUserRole,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("");
      setBanner({
        type: "ok",
        text: `Created ${json.user.role} login for ${json.user.email}.`,
      });
      await loadDashboard();
    } else {
      setBanner({ type: "err", text: json.error || "Failed to create user" });
    }
  }

  if (authState === "checking") {
    return (
      <div className="neu-canvas flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading CareerGyan Studio...
      </div>
    );
  }

  if (authState === "unauthenticated" || !data) {
    return <LoginScreen onLoggedIn={loadDashboard} />;
  }

  const role = data.currentUser.role;
  const isAdminOrManager = role === "admin" || role === "manager";
  const isLiveMode = data.credentialsConfigured && !data.settings.simulationMode;
  const originUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://your-domain.com";

  // Analytics ring & bar percentages
  const paidPct =
    data.stats.totalLeads > 0
      ? Math.round((data.stats.paid100Leads / data.stats.totalLeads) * 100)
      : 0;
  const open24hPct =
    data.stats.totalLeads > 0
      ? Math.round((data.stats.open24hCount / data.stats.totalLeads) * 100)
      : 0;
  const ringCircumference = 2 * Math.PI * 36;
  const ringOffset = ringCircumference - (paidPct / 100) * ringCircumference;

  // Dual Theme: Soft Light Neumorphic (Reference 2) OR YouTube Dark (Reference 1)
  const canvasCls = darkMode
    ? "bg-[#0F0F0F] text-[#F1F1F1]"
    : "neu-canvas text-slate-800";
  const cardCls = darkMode
    ? "bg-[#1A1A1A] border border-[#2C2C2C] text-[#F1F1F1]"
    : "neu-card text-slate-800";
  const subtleCls = darkMode
    ? "bg-[#141414] border border-[#2C2C2C]"
    : "neu-inset";
  const sidebarCls = darkMode
    ? "bg-[#0F0F0F] border-r border-[#242424]"
    : "bg-[#E8EEF5]/95 border-r border-white/70";
  const pillCls = darkMode
    ? "bg-[#222222] text-[#F1F1F1] border border-[#303030] hover:bg-[#2E2E2E]"
    : "neu-pill text-slate-700";
  const inputCls = darkMode
    ? "bg-[#121212] border border-[#303030] text-[#F1F1F1] placeholder:text-zinc-500"
    : "bg-white/90 border border-slate-200/80 text-slate-800 placeholder:text-slate-400";
  const activeNavCls = darkMode
    ? "bg-[#272727] text-white font-semibold"
    : "bg-white text-blue-700 font-semibold shadow-[4px_4px_10px_rgba(163,177,198,0.35),-3px_-3px_8px_rgba(255,255,255,0.9)]";

  return (
    <div className={`min-h-screen ${canvasCls}`}>
      {/* Sticky Top Bar (Desktop single row, Mobile compact row + search row) */}
      <header
        className={`sticky top-0 z-30 backdrop-blur ${
          darkMode
            ? "border-b border-[#242424] bg-[#0F0F0F]/95"
            : "border-b border-white/80 bg-[#E8EEF5]/90"
        }`}
      >
        <div className="flex h-14 items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-4">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => {
                if (typeof window !== "undefined" && window.innerWidth < 768) {
                  setMobileMenuOpen(true);
                } else {
                  setSidebarExpanded((v) => !v);
                }
              }}
              className={`rounded-2xl p-2 transition sm:p-2.5 ${pillCls}`}
              title="Toggle navigation"
              aria-label="Toggle navigation"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 rounded-2xl bg-white px-2.5 py-1 shadow-sm sm:px-3 sm:py-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/careergyan-logo.png"
                alt="CareerGyan"
                className="h-5 w-auto object-contain sm:h-6"
              />
            </div>
          </div>

          {/* Desktop Centered Pill Search */}
          <div className="hidden max-w-lg flex-1 items-center md:flex">
            <div className={`flex w-full items-center rounded-full px-3 ${pillCls}`}>
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (activeTab !== "leads") setActiveTab("leads");
                }}
                placeholder="Search student, phone, Meta ad, campaign..."
                className="h-9 w-full bg-transparent px-2.5 text-sm outline-none"
              />
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Desktop Add Lead pill */}
            <button
              onClick={() => {
                setActiveTab("leads");
                setShowAddLead((v) => !v);
              }}
              className={`hidden items-center gap-2.5 rounded-2xl py-1 pl-1 pr-3.5 text-xs font-semibold transition sm:flex ${pillCls}`}
            >
              <span className="neu-btn-blue flex h-8 w-8 items-center justify-center rounded-xl text-white">
                <Plus className="h-4 w-4" />
              </span>
              Add Lead
            </button>

            {/* Mobile Add Lead icon button */}
            <button
              onClick={() => {
                setActiveTab("leads");
                setShowAddLead((v) => !v);
              }}
              className="neu-btn-blue flex h-8 w-8 items-center justify-center rounded-xl text-white sm:hidden"
              title="Add Lead"
              aria-label="Add Lead"
            >
              <Plus className="h-4 w-4" />
            </button>

            {/* Theme Toggle */}
            <button
              onClick={() => setDarkMode((v) => !v)}
              className={`rounded-2xl p-2 transition sm:p-2.5 ${pillCls}`}
              title={darkMode ? "Switch to Soft Light" : "Switch to YouTube Dark"}
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-blue-600" />
              )}
            </button>

            <button
              onClick={loadDashboard}
              className={`hidden rounded-2xl p-2.5 transition sm:inline-flex ${pillCls}`}
              title="Refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <div className={`hidden items-center gap-2 rounded-2xl px-3 py-1.5 md:flex ${pillCls}`}>
              <span className="neu-btn-blue flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white">
                {data.currentUser.name.charAt(0).toUpperCase()}
              </span>
              <span className="text-xs font-medium">{data.currentUser.name}</span>
              <span className="rounded-full bg-blue-600/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-blue-600">
                {role}
              </span>
            </div>

            <button
              onClick={handleLogout}
              className={`rounded-2xl p-2 text-rose-500 transition sm:p-2.5 ${pillCls}`}
              title="Logout"
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile Full-Width Pill Search Bar */}
        <div className="px-3 pb-2.5 md:hidden">
          <div className={`flex w-full items-center rounded-full px-3 ${pillCls}`}>
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab !== "leads") setActiveTab("leads");
              }}
              placeholder="Search student, phone, ad, campaign..."
              className="h-9 w-full bg-transparent px-2 text-xs outline-none"
            />
          </div>
        </div>
      </header>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            className={`relative flex h-full w-72 max-w-[82vw] flex-col justify-between overflow-y-auto p-4 shadow-2xl ${sidebarCls}`}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="rounded-2xl bg-white px-2.5 py-1 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/careergyan-logo.png"
                    alt="CareerGyan"
                    className="h-6 w-auto object-contain"
                  />
                </div>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className={`rounded-full p-2 ${pillCls}`}
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className={`flex items-center gap-2.5 rounded-2xl p-3 text-xs ${cardCls}`}>
                <span className="neu-btn-blue flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white">
                  {data.currentUser.name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-semibold">{data.currentUser.name}</div>
                  <div className="font-mono text-[10px] font-bold uppercase text-blue-600">
                    {role}
                  </div>
                </div>
              </div>

              <nav className="space-y-1.5">
                <button
                  onClick={() => {
                    setActiveTab("leads");
                    setQuickChip("all");
                    setCampaignFilter("all");
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm ${
                    activeTab === "leads" ? activeNavCls : "opacity-80"
                  }`}
                >
                  <Home className="h-4 w-4" />
                  Home · Leads
                </button>
                <button
                  onClick={() => {
                    setActiveTab("simulator");
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm ${
                    activeTab === "simulator" ? activeNavCls : "opacity-80"
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                  Bot Simulator
                </button>
                {isAdminOrManager && (
                  <>
                    <button
                      onClick={() => {
                        setActiveTab("automation");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm ${
                        activeTab === "automation" ? activeNavCls : "opacity-80"
                      }`}
                    >
                      <Webhook className="h-4 w-4" />
                      2-Flow &amp; Ads
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab("campaigns");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm ${
                        activeTab === "campaigns" ? activeNavCls : "opacity-80"
                      }`}
                    >
                      <Megaphone className="h-4 w-4" />
                      Campaigns
                    </button>
                  </>
                )}
                {role === "admin" && (
                  <button
                    onClick={() => {
                      setActiveTab("team");
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm ${
                      activeTab === "team" ? activeNavCls : "opacity-80"
                    }`}
                  >
                    <Shield className="h-4 w-4" />
                    Roles &amp; Logins
                  </button>
                )}
              </nav>

              <div className="space-y-1.5 border-t border-slate-300/30 pt-3">
                <div className="px-2 text-[11px] font-bold uppercase tracking-wide opacity-60">
                  Queues
                </div>
                <button
                  onClick={() => {
                    setActiveTab("leads");
                    setQuickChip("open_24h");
                    setMobileMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs"
                >
                  <span>24h Open Window</span>
                  <strong className="text-emerald-500">{data.stats.open24hCount}</strong>
                </button>
                <button
                  onClick={() => {
                    setActiveTab("leads");
                    setQuickChip("paid_100");
                    setMobileMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs"
                >
                  <span>₹100 Registered</span>
                  <strong className="text-blue-600">{data.stats.paid100Leads}</strong>
                </button>
              </div>
            </div>

            <div className={`mt-4 rounded-2xl p-3 text-xs ${cardCls}`}>
              <div className="flex items-center justify-between">
                <span className="opacity-65">
                  {isLiveMode ? "Meta Live" : "Simulator Mode"}
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    isLiveMode ? "bg-emerald-500" : "bg-amber-400"
                  }`}
                />
              </div>
              {isAdminOrManager && (
                <div className="mt-2 flex items-center justify-between">
                  <strong>₹{data.settings.walletBalanceInr.toFixed(0)}</strong>
                  <button
                    onClick={() =>
                      updateSettings({ topUpInr: 1000 }, "Added ₹1,000 to wallet.")
                    }
                    className="neu-btn-blue rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-white"
                  >
                    +₹1,000
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="flex">
        {/* YouTube-Style Collapsible Tree Sidebar (Matches Reference Image 1) */}
        <aside
          className={`sticky top-16 hidden h-[calc(100vh-4rem)] shrink-0 flex-col justify-between overflow-y-auto px-3 py-4 transition-all md:flex ${
            sidebarExpanded ? "w-60" : "w-[76px]"
          } ${sidebarCls}`}
        >
          <div className="space-y-4">
            {/* Primary Pills */}
            <nav className="space-y-1.5">
              <button
                onClick={() => {
                  setActiveTab("leads");
                  setQuickChip("all");
                  setCampaignFilter("all");
                }}
                className={`flex w-full items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-[13px] transition ${
                  activeTab === "leads" && quickChip === "all" && campaignFilter === "all"
                    ? activeNavCls
                    : "opacity-80 hover:opacity-100"
                } ${!sidebarExpanded ? "justify-center px-0" : ""}`}
                title="Home / All Leads"
              >
                <Home className="h-4 w-4 shrink-0" />
                {sidebarExpanded && <span>Home · Leads</span>}
              </button>

              <button
                onClick={() => setActiveTab("simulator")}
                className={`flex w-full items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-[13px] transition ${
                  activeTab === "simulator"
                    ? activeNavCls
                    : "opacity-80 hover:opacity-100"
                } ${!sidebarExpanded ? "justify-center px-0" : ""}`}
                title="Bot Simulator"
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                {sidebarExpanded && <span>Bot Simulator</span>}
              </button>
            </nav>

            {/* Expandable "You / Queues" Tree Section with Vertical Line */}
            {sidebarExpanded && (
              <div>
                <button
                  onClick={() => setYouOpen((v) => !v)}
                  className="mb-1.5 flex w-full items-center justify-between px-3 text-xs font-bold tracking-wide opacity-90"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-blue-600" />
                    Queues
                  </span>
                  {youOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 opacity-60" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                  )}
                </button>
                {youOpen && (
                  <div
                    className={`ml-5 space-y-1 border-l pl-3.5 ${
                      darkMode ? "border-[#303030]" : "border-slate-300"
                    }`}
                  >
                    <button
                      onClick={() => {
                        setActiveTab("leads");
                        setQuickChip("open_24h");
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                        activeTab === "leads" && quickChip === "open_24h"
                          ? activeNavCls
                          : "opacity-75 hover:opacity-100"
                      }`}
                    >
                      <span>24h Open Window</span>
                      <span className="font-mono text-[10px] font-bold text-emerald-500">
                        {data.stats.open24hCount}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab("leads");
                        setQuickChip("paid_100");
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                        activeTab === "leads" && quickChip === "paid_100"
                          ? activeNavCls
                          : "opacity-75 hover:opacity-100"
                      }`}
                    >
                      <span>₹100 Registered</span>
                      <span className="font-mono text-[10px] font-bold text-blue-600">
                        {data.stats.paid100Leads}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setActiveTab("leads");
                        setQuickChip("booked");
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                        activeTab === "leads" && quickChip === "booked"
                          ? activeNavCls
                          : "opacity-75 hover:opacity-100"
                      }`}
                    >
                      <span>Booked Calls</span>
                      <span className="font-mono text-[10px] font-bold">
                        {data.stats.bookedLeads}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Expandable "Connected Ads" Tree Section (YouTube Subscriptions Style!) */}
            {sidebarExpanded && (
              <div>
                <button
                  onClick={() => setSubsOpen((v) => !v)}
                  className="mb-1.5 flex w-full items-center justify-between px-3 text-xs font-bold tracking-wide opacity-90"
                >
                  <span className="flex items-center gap-2">
                    <Webhook className="h-4 w-4 text-blue-600" />
                    Connected Ads
                  </span>
                  {subsOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 opacity-60" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                  )}
                </button>
                {subsOpen && (
                  <div
                    className={`ml-5 space-y-1 border-l pl-3 ${
                      darkMode ? "border-[#303030]" : "border-slate-300"
                    }`}
                  >
                    {data.marketingWebhooks.slice(0, 5).map((wh, idx) => (
                      <button
                        key={wh.id}
                        onClick={() => {
                          setActiveTab("leads");
                          setQuickChip(
                            wh.platform === "meta_ads" ? "meta_ads" : "all"
                          );
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs opacity-85 transition hover:opacity-100"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[9px] font-bold text-white ${
                              AVATAR_COLORS[idx % AVATAR_COLORS.length]
                            }`}
                          >
                            {wh.name.charAt(0).toUpperCase()}
                          </span>
                          <span className="truncate">{wh.name}</span>
                        </span>
                        {wh.totalLeadsReceived > 0 && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                        )}
                      </button>
                    ))}
                    {uniqueCampaigns.slice(0, 4).map((camp, idx) => (
                      <button
                        key={camp}
                        onClick={() => {
                          setActiveTab("leads");
                          setCampaignFilter(camp);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs transition ${
                          campaignFilter === camp
                            ? activeNavCls
                            : "opacity-80 hover:opacity-100"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[9px] font-bold text-white ${
                              AVATAR_COLORS[(idx + 2) % AVATAR_COLORS.length]
                            }`}
                          >
                            {camp.charAt(0).toUpperCase()}
                          </span>
                          <span className="truncate">{camp}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Expandable "Operations" Section for Admin / Manager */}
            {isAdminOrManager && (
              <div>
                {sidebarExpanded && (
                  <button
                    onClick={() => setOpsOpen((v) => !v)}
                    className="mb-1.5 flex w-full items-center justify-between px-3 text-xs font-bold tracking-wide opacity-90"
                  >
                    <span className="flex items-center gap-2">
                      <Settings className="h-4 w-4 text-blue-600" />
                      Operations
                    </span>
                    {opsOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 opacity-60" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                    )}
                  </button>
                )}
                {(opsOpen || !sidebarExpanded) && (
                  <div
                    className={
                      sidebarExpanded
                        ? `ml-5 space-y-1 border-l pl-3 ${
                            darkMode ? "border-[#303030]" : "border-slate-300"
                          }`
                        : "space-y-1.5"
                    }
                  >
                    <button
                      onClick={() => setActiveTab("automation")}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs transition ${
                        activeTab === "automation"
                          ? activeNavCls
                          : "opacity-80 hover:opacity-100"
                      } ${!sidebarExpanded ? "justify-center px-0" : ""}`}
                      title="2-Flow & Ads"
                    >
                      <Webhook className="h-4 w-4 shrink-0" />
                      {sidebarExpanded && <span>2-Flow &amp; Ads</span>}
                    </button>
                    <button
                      onClick={() => setActiveTab("campaigns")}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs transition ${
                        activeTab === "campaigns"
                          ? activeNavCls
                          : "opacity-80 hover:opacity-100"
                      } ${!sidebarExpanded ? "justify-center px-0" : ""}`}
                      title="Campaigns"
                    >
                      <Megaphone className="h-4 w-4 shrink-0" />
                      {sidebarExpanded && <span>Campaigns</span>}
                    </button>
                    {role === "admin" && (
                      <button
                        onClick={() => setActiveTab("team")}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs transition ${
                          activeTab === "team"
                            ? activeNavCls
                            : "opacity-80 hover:opacity-100"
                        } ${!sidebarExpanded ? "justify-center px-0" : ""}`}
                        title="Roles & Logins"
                      >
                        <Shield className="h-4 w-4 shrink-0" />
                        {sidebarExpanded && <span>Roles &amp; Logins</span>}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Wallet / API Status Card */}
          {sidebarExpanded && (
            <div className={`mt-4 rounded-2xl p-3.5 text-xs ${cardCls}`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium opacity-60">
                  {isLiveMode ? "Meta Live" : "Simulator Mode"}
                </span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    isLiveMode ? "bg-emerald-500" : "bg-amber-400"
                  }`}
                />
              </div>
              {isAdminOrManager && (
                <div className="mt-2 flex items-center justify-between">
                  <span className="flex items-center gap-1 font-bold">
                    <Wallet className="h-3.5 w-3.5 text-blue-600" />₹
                    {data.settings.walletBalanceInr.toFixed(0)}
                  </span>
                  <button
                    onClick={() =>
                      updateSettings(
                        { topUpInr: 1000 },
                        "Added ₹1,000 to wallet."
                      )
                    }
                    className="neu-btn-blue rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-white"
                  >
                    +₹1,000
                  </button>
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Main Content Canvas */}
        <main className="min-w-0 flex-1 px-3 py-4 pb-24 sm:px-6 sm:py-6 md:pb-8">
          {banner && (
            <div
              className={`mb-5 flex items-center justify-between rounded-2xl px-4 py-3 text-xs font-medium ${
                banner.type === "ok"
                  ? "bg-emerald-500/15 text-emerald-700"
                  : "bg-rose-500/15 text-rose-600"
              }`}
            >
              <span>{banner.text}</span>
              <button
                onClick={() => setBanner(null)}
                className="ml-4 font-bold"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Soft Neumorphic Analytics Widgets (Inspired by Reference Image 2!) */}
          <div className="mb-6 grid gap-5 lg:grid-cols-12">
            {/* Widget 1: Total Leads + 7-Day Smooth Curve Sparkline */}
            <div
              className={`flex items-center justify-between rounded-[26px] p-5 lg:col-span-4 ${cardCls}`}
            >
              <div>
                <p className="text-[11px] font-medium opacity-55">
                  Total Leads (All Ads)
                </p>
                <p className="mt-1 text-3xl font-bold tracking-tight">
                  {data.stats.totalLeads}
                </p>
                <p className="mt-1 text-[11px] font-semibold text-blue-600">
                  ▲ {data.stats.metaAdsLeads} Meta Ads · {data.stats.totalMessages} msgs
                </p>
              </div>
              <svg
                viewBox="0 0 120 48"
                className="h-14 w-32 overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="cgArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path
                  d="M0,40 C18,36 22,18 40,22 C58,26 68,8 84,18 C96,26 104,10 120,12 L120,48 L0,48 Z"
                  fill="url(#cgArea)"
                />
                <path
                  d="M0,40 C18,36 22,18 40,22 C58,26 68,8 84,18 C96,26 104,10 120,12"
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <circle cx="84" cy="18" r="4" fill="#2563EB" />
              </svg>
            </div>

            {/* Widget 2: Concentric Donut Ring for ₹100 Registration Rate */}
            <div
              className={`flex items-center justify-between rounded-[26px] p-5 lg:col-span-4 ${cardCls}`}
            >
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide opacity-55">
                  ₹100 Registration
                </p>
                <p className="mt-1 text-2xl font-bold">
                  ₹{(data.stats.paid100Leads * (data.settings.flow2AmountInr || 100)).toLocaleString("en-IN")}
                </p>
                <p className="mt-1 text-[11px] opacity-60">
                  {data.stats.paid100Leads} paid · {data.stats.bookedLeads} booked
                </p>
              </div>
              <div className="relative flex h-20 w-20 items-center justify-center">
                <svg className="h-20 w-20 -rotate-90" viewBox="0 0 88 88">
                  <circle
                    cx="44"
                    cy="44"
                    r="36"
                    fill="none"
                    stroke={darkMode ? "#303030" : "#E2E8F0"}
                    strokeWidth="7"
                  />
                  <circle
                    cx="44"
                    cy="44"
                    r="36"
                    fill="none"
                    stroke="url(#cgRing)"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                  <defs>
                    <linearGradient id="cgRing" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#3B82F6" />
                      <stop offset="100%" stopColor="#1D4ED8" />
                    </linearGradient>
                  </defs>
                </svg>
                <span className="absolute text-sm font-bold">{paidPct}%</span>
              </div>
            </div>

            {/* Widget 3: 24h Window Progress Slider + Glowing Blue ON Toggle */}
            <div
              className={`flex flex-col justify-between gap-3 rounded-[26px] p-5 lg:col-span-4 ${cardCls}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium opacity-55">
                    24h Window Open
                  </p>
                  <p className="text-sm font-bold">
                    {data.stats.open24hCount} of {data.stats.totalLeads} leads ({open24hPct}%)
                  </p>
                </div>

                {/* Glowing Blue ON/OFF Switch matching Reference Image 2 */}
                {isAdminOrManager && (
                  <button
                    onClick={() =>
                      updateSettings(
                        { autoReplyEnabled: !data.settings.autoReplyEnabled },
                        `Auto-reply ${!data.settings.autoReplyEnabled ? "ON" : "PAUSED"}.`
                      )
                    }
                    className={`flex h-9 w-20 items-center rounded-full p-1 transition ${
                      data.settings.autoReplyEnabled
                        ? "neu-btn-blue justify-end"
                        : "bg-slate-300 justify-start"
                    }`}
                    title="Toggle Auto-Reply"
                  >
                    <span className="flex h-7 w-10 items-center justify-center rounded-full bg-white text-[10px] font-bold text-slate-700 shadow">
                      {data.settings.autoReplyEnabled ? "ON" : "OFF"}
                    </span>
                  </button>
                )}
              </div>

              <div className={`relative h-3 w-full rounded-full ${subtleCls}`}>
                <div
                  className="neu-btn-blue h-3 rounded-full transition-all"
                  style={{ width: `${Math.max(open24hPct, data.stats.totalLeads > 0 ? 6 : 0)}%` }}
                />
              </div>
            </div>
          </div>

          {/* TAB 1: LEADS & CARE */}
          {activeTab === "leads" && (
            <div className="space-y-5">
              {/* Soft Filter Chip Bar + Neumorphic Download Pill */}
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                  {[
                    { id: "all" as const, label: "All Leads" },
                    { id: "meta_ads" as const, label: "Meta Ads" },
                    { id: "whatsapp_inbound" as const, label: "WhatsApp" },
                    { id: "open_24h" as const, label: "24h Open" },
                    { id: "paid_100" as const, label: "₹100 Paid" },
                    { id: "booked" as const, label: "Booked" },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      onClick={() => setQuickChip(chip.id)}
                      className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                        quickChip === chip.id
                          ? "neu-btn-blue text-white"
                          : pillCls
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={campaignFilter}
                    onChange={(e) => setCampaignFilter(e.target.value)}
                    className={`rounded-full px-3.5 py-1.5 text-xs outline-none ${pillCls}`}
                  >
                    <option value="all">All Campaigns</option>
                    {uniqueCampaigns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={batchFilter}
                    onChange={(e) => setBatchFilter(e.target.value)}
                    className={`rounded-full px-3.5 py-1.5 text-xs outline-none ${pillCls}`}
                  >
                    <option value="all">All Batches</option>
                    {uniqueBatches.map((b) => (
                      <option key={b} value={b}>
                        Batch: {b}
                      </option>
                    ))}
                  </select>

                  <select
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    className={`rounded-full px-3.5 py-1.5 text-xs outline-none ${pillCls}`}
                  >
                    <option value="all">All Statuses</option>
                    {LEAD_STAGES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>

                  {isAdminOrManager && (
                    <button
                      onClick={() => setShowImportBox((v) => !v)}
                      className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${pillCls}`}
                    >
                      <Upload className="h-3.5 w-3.5 text-blue-600" />
                      Import
                    </button>
                  )}

                  {/* Soft Download Pill matching Reference Image 2 */}
                  <button
                    onClick={handleDownloadBatchCsv}
                    className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold ${pillCls}`}
                  >
                    <FolderDown className="h-4 w-4 text-blue-600" />
                    Download
                  </button>
                </div>
              </div>

              {showAddLead && (
                <form
                  onSubmit={handleCreateOrSimulateLead}
                  className={`grid gap-3 rounded-[24px] p-5 sm:grid-cols-5 ${cardCls}`}
                >
                  <input
                    required
                    value={newLeadName}
                    onChange={(e) => setNewLeadName(e.target.value)}
                    placeholder="Student Name"
                    className={`rounded-xl px-3 py-2 text-xs outline-none ${inputCls}`}
                  />
                  <input
                    required
                    value={newLeadPhone}
                    onChange={(e) => setNewLeadPhone(e.target.value)}
                    placeholder="Phone (919876543210)"
                    className={`rounded-xl px-3 py-2 font-mono text-xs outline-none ${inputCls}`}
                  />
                  <select
                    value={newLeadSource}
                    onChange={(e) =>
                      setNewLeadSource(e.target.value as "meta_ads" | "manual")
                    }
                    className={`rounded-xl px-3 py-2 text-xs outline-none ${inputCls}`}
                  >
                    <option value="meta_ads">Simulate Meta Ads Lead</option>
                    <option value="manual">Manual Enquiry</option>
                  </select>
                  <input
                    value={newLeadCampaign}
                    onChange={(e) => setNewLeadCampaign(e.target.value)}
                    placeholder="Campaign Name"
                    className={`rounded-xl px-3 py-2 text-xs outline-none ${inputCls}`}
                  />
                  <div className="flex gap-2">
                    <input
                      value={newLeadAdName}
                      onChange={(e) => setNewLeadAdName(e.target.value)}
                      placeholder="Ad Name"
                      className={`min-w-0 flex-1 rounded-xl px-3 py-2 text-xs outline-none ${inputCls}`}
                    />
                    <button
                      type="submit"
                      className="neu-btn-blue rounded-full px-4 py-2 text-xs font-semibold text-white"
                    >
                      Send 2 Flows
                    </button>
                  </div>
                </form>
              )}

              {showImportBox && (
                <div className={`space-y-2.5 rounded-[24px] p-5 ${cardCls}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      Batch Import (<code>phone, name, campaign</code>)
                    </span>
                    <input
                      value={bulkBatchName}
                      onChange={(e) => setBulkBatchName(e.target.value)}
                      className={`rounded-xl px-3 py-1 font-mono text-xs ${inputCls}`}
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={bulkImportText}
                    onChange={(e) => setBulkImportText(e.target.value)}
                    placeholder={
                      "919876543210, Ananya Verma, Study Abroad UK\n919811112222, Kabir Joshi, JEE Counselling"
                    }
                    className={`w-full rounded-xl p-2.5 font-mono text-xs outline-none ${inputCls}`}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setShowImportBox(false)}
                      className="px-3 py-1.5 text-xs opacity-60"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleBulkImport}
                      className="neu-btn-blue rounded-full px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      Import Batch
                    </button>
                  </div>
                </div>
              )}

              {/* Mobile Stacked Lead Cards (Touch-Friendly!) */}
              <div className="space-y-3 lg:hidden">
                {filteredLeads.length === 0 ? (
                  <div className={`rounded-[22px] p-8 text-center text-xs opacity-60 ${cardCls}`}>
                    No leads yet. Tap <strong>+</strong> in the top bar to add or simulate a Meta Ads lead.
                  </div>
                ) : (
                  filteredLeads.map((lead, idx) => (
                    <div
                      key={lead.id}
                      onClick={() => {
                        setSelectedLeadId(lead.id);
                        setMobileInspectorOpen(true);
                      }}
                      className={`space-y-3 rounded-[22px] p-4 transition active:scale-[0.99] ${cardCls}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-xs font-bold text-white shadow-sm ${
                              AVATAR_COLORS[idx % AVATAR_COLORS.length]
                            }`}
                          >
                            {lead.name.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold">{lead.name}</div>
                            <a
                              href={`tel:+${lead.phone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 font-mono text-xs text-blue-600"
                            >
                              <Phone className="h-3 w-3" />+{lead.phone}
                            </a>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              lead.windowStatus.open
                                ? "bg-emerald-500/15 text-emerald-600"
                                : "bg-blue-500/15 text-blue-600"
                            }`}
                          >
                            {lead.windowStatus.open
                              ? `${lead.windowStatus.hoursRemaining}h`
                              : "Tpl"}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              lead.paymentStatus === "paid"
                                ? "bg-emerald-500/15 text-emerald-600"
                                : lead.paymentStatus === "link_sent"
                                ? "bg-amber-500/15 text-amber-600"
                                : "bg-slate-500/15 opacity-70"
                            }`}
                          >
                            {lead.paymentStatus === "paid"
                              ? "Paid ₹100"
                              : lead.paymentStatus === "link_sent"
                              ? "Link Sent"
                              : "Unpaid"}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] opacity-65">
                        {lead.campaignName || lead.source} · {lead.adName || lead.batchId}
                      </div>

                      <div
                        className="flex items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={lead.stage}
                          onChange={(e) =>
                            handlePatchLead(
                              lead.id,
                              { stage: e.target.value },
                              "Status updated."
                            )
                          }
                          className={`min-w-0 flex-1 rounded-xl px-2.5 py-2 text-xs font-medium outline-none ${inputCls}`}
                        >
                          {LEAD_STAGES.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>

                        <a
                          href={`tel:+${lead.phone}`}
                          className="neu-btn-blue flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-white"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          Call
                        </a>

                        {isAdminOrManager && (
                          <button
                            type="button"
                            onClick={() => handleDeleteLead(lead)}
                            className="rounded-xl bg-rose-500/15 p-2 text-rose-500"
                            title="Delete lead"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Split Leads List + Right Care Inspector */}
              <div className="grid gap-5 lg:grid-cols-12">
                <div
                  className={`hidden overflow-hidden rounded-[26px] lg:col-span-7 lg:block ${cardCls}`}
                >
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead
                        className={`border-b text-[11px] uppercase opacity-60 ${
                          darkMode ? "border-[#2C2C2C]" : "border-slate-200/70"
                        }`}
                      >
                        <tr>
                          <th className="px-4 py-3.5">Student</th>
                          <th className="px-3 py-3.5">Ad / Batch</th>
                          <th className="px-3 py-3.5">Status</th>
                          <th className="px-3 py-3.5">₹100</th>
                          <th className="px-3 py-3.5">24h</th>
                          {isAdminOrManager && (
                            <th className="px-3 py-3.5">Owner</th>
                          )}
                          {isAdminOrManager && (
                            <th className="px-3 py-3.5 text-right">Del</th>
                          )}
                        </tr>
                      </thead>
                      <tbody
                        className={`divide-y ${
                          darkMode ? "divide-[#262626]" : "divide-slate-200/50"
                        }`}
                      >
                        {filteredLeads.length === 0 ? (
                          <tr>
                            <td
                              colSpan={isAdminOrManager ? 7 : 5}
                              className="py-16 text-center opacity-55"
                            >
                              No leads yet. Click <strong>Add Lead</strong> in the top bar to simulate a Meta Ads lead and fire both flows.
                            </td>
                          </tr>
                        ) : (
                          filteredLeads.map((lead, idx) => {
                            const isSelected = selectedLead?.id === lead.id;
                            return (
                              <tr
                                key={lead.id}
                                onClick={() => setSelectedLeadId(lead.id)}
                                className={`cursor-pointer transition ${
                                  isSelected
                                    ? darkMode
                                      ? "bg-[#262626]"
                                      : "bg-blue-50/70"
                                    : darkMode
                                    ? "hover:bg-[#222222]"
                                    : "hover:bg-white/80"
                                }`}
                              >
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-2.5">
                                    <span
                                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-xs font-bold text-white shadow-sm ${
                                        AVATAR_COLORS[idx % AVATAR_COLORS.length]
                                      }`}
                                    >
                                      {lead.name.charAt(0).toUpperCase()}
                                    </span>
                                    <div>
                                      <div className="font-semibold">
                                        {lead.name}
                                      </div>
                                      <a
                                        href={`tel:+${lead.phone}`}
                                        onClick={(e) => e.stopPropagation()}
                                        className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-600 hover:underline"
                                      >
                                        <Phone className="h-3 w-3" />+
                                        {lead.phone}
                                      </a>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-3">
                                  <div className="font-medium">
                                    {lead.campaignName || lead.source}
                                  </div>
                                  <div className="text-[11px] opacity-55">
                                    {lead.adName || lead.batchId}
                                  </div>
                                </td>
                                <td
                                  className="px-3 py-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <select
                                    value={lead.stage}
                                    onChange={(e) =>
                                      handlePatchLead(
                                        lead.id,
                                        { stage: e.target.value },
                                        "Status updated."
                                      )
                                    }
                                    className={`rounded-xl px-2 py-1 text-[11px] font-medium outline-none ${inputCls}`}
                                  >
                                    {LEAD_STAGES.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        {s.label}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-3 py-3">
                                  <span
                                    className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                                      lead.paymentStatus === "paid"
                                        ? "bg-emerald-500/15 text-emerald-600"
                                        : lead.paymentStatus === "link_sent"
                                        ? "bg-amber-500/15 text-amber-600"
                                        : "bg-slate-500/15 opacity-70"
                                    }`}
                                  >
                                    {lead.paymentStatus === "paid"
                                      ? "Paid"
                                      : lead.paymentStatus === "link_sent"
                                      ? "Sent"
                                      : "Pending"}
                                  </span>
                                </td>
                                <td className="px-3 py-3">
                                  <span
                                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      lead.windowStatus.open
                                        ? "bg-emerald-500/15 text-emerald-600"
                                        : "bg-blue-500/15 text-blue-600"
                                    }`}
                                  >
                                    {lead.windowStatus.open
                                      ? `${lead.windowStatus.hoursRemaining}h`
                                      : "Tpl"}
                                  </span>
                                </td>
                                {isAdminOrManager && (
                                  <td
                                    className="px-3 py-3"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <select
                                      value={lead.assignedToUserId || ""}
                                      onChange={(e) =>
                                        handlePatchLead(
                                          lead.id,
                                          { assignedToUserId: e.target.value },
                                          "Care counsellor assigned."
                                        )
                                      }
                                      className={`rounded-xl px-2 py-1 text-[11px] outline-none ${inputCls}`}
                                    >
                                      <option value="">Unassigned</option>
                                      {data.team
                                        .filter((u) => u.role === "care")
                                        .map((u) => (
                                          <option key={u.id} value={u.id}>
                                            {u.name}
                                          </option>
                                        ))}
                                    </select>
                                  </td>
                                )}
                                {isAdminOrManager && (
                                  <td
                                    className="px-3 py-3 text-right"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteLead(lead)}
                                      className="rounded-full p-1.5 text-rose-500 transition hover:bg-rose-500/15"
                                      title="Delete lead"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Right Care Inspector Panel (Docked on desktop, Full-screen sheet on mobile) */}
                <div
                  className={`${
                    mobileInspectorOpen
                      ? "fixed inset-0 z-50 flex flex-col gap-4 overflow-y-auto p-4 pb-10 lg:static lg:z-auto lg:rounded-[26px] lg:p-5"
                      : "hidden lg:flex lg:flex-col lg:gap-4 lg:rounded-[26px] lg:p-5"
                  } lg:col-span-5 ${darkMode ? "bg-[#0F0F0F] lg:bg-[#1A1A1A]" : "bg-[#E8EEF5] lg:bg-[#F8FAFD]"} ${cardCls}`}
                >
                  {mobileInspectorOpen && (
                    <div className="flex items-center justify-between border-b border-slate-300/30 pb-2.5 lg:hidden">
                      <button
                        type="button"
                        onClick={() => setMobileInspectorOpen(false)}
                        className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${pillCls}`}
                      >
                        <ChevronLeft className="h-4 w-4" />
                        Back to Leads
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileInspectorOpen(false)}
                        className={`rounded-full p-2 ${pillCls}`}
                        aria-label="Close"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  {!selectedLead ? (
                    <div className="py-16 text-center text-xs opacity-55">
                      Select a lead to call, log conversation notes, or send a post-call WhatsApp message.
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300/30 pb-3.5">
                        <div>
                          <h2 className="text-base font-bold">
                            {selectedLead.name}
                          </h2>
                          <p className="font-mono text-xs opacity-65">
                            +{selectedLead.phone}{" "}
                            {selectedLead.email ? `· ${selectedLead.email}` : ""}
                          </p>
                          <p className="mt-1 text-[11px] opacity-55">
                            {selectedLead.adAccountName || selectedLead.source}{" "}
                            {selectedLead.campaignName
                              ? `· ${selectedLead.campaignName}`
                              : ""}{" "}
                            · <code>{selectedLead.batchId}</code>
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <a
                            href={`tel:+${selectedLead.phone}`}
                            className="neu-btn-blue flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                          >
                            <PhoneCall className="h-3.5 w-3.5" />
                            Call
                          </a>
                          <a
                            href={`https://wa.me/${selectedLead.phone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-full bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/25"
                          >
                            WhatsApp
                          </a>
                          {selectedLead.paymentStatus !== "paid" && (
                            <button
                              onClick={() =>
                                handlePatchLead(
                                  selectedLead.id,
                                  { paymentStatus: "paid" },
                                  "Marked ₹100 registration as PAID."
                                )
                              }
                              className="rounded-full bg-blue-500/15 px-3 py-1.5 text-xs font-semibold text-blue-600"
                            >
                              Mark Paid
                            </button>
                          )}
                          {isAdminOrManager && (
                            <button
                              type="button"
                              onClick={() => handleDeleteLead(selectedLead)}
                              className="flex items-center gap-1 rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Structured "What Student Opted For" Card */}
                      <div className={`space-y-2.5 rounded-2xl p-4 ${subtleCls}`}>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-blue-600">
                            What {selectedLead.name} Opted For
                          </span>
                          <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-blue-600">
                            {selectedLead.subInterest || selectedLead.interest}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {selectedLead.scheduledFollowUpAt && (
                            <div className={`rounded-xl px-3 py-2 text-[11px] ${cardCls}`}>
                              <div className="text-[10px] uppercase tracking-wide opacity-55">
                                Preferred Call Time
                              </div>
                              <div className="mt-0.5 font-semibold text-emerald-600">
                                {selectedLead.scheduledFollowUpAt}
                              </div>
                            </div>
                          )}

                          {(selectedLead.details || "")
                            .split("|")
                            .map((segment) => segment.trim())
                            .filter(Boolean)
                            .map((segment, i) => {
                              const colonIdx = segment.indexOf(":");
                              const label =
                                colonIdx > -1
                                  ? segment.slice(0, colonIdx).trim()
                                  : "Detail";
                              const val =
                                colonIdx > -1
                                  ? segment.slice(colonIdx + 1).trim()
                                  : segment;
                              const isCibil = label.toLowerCase().includes("cibil");
                              return (
                                <div
                                  key={`${label}-${i}`}
                                  className={`rounded-xl px-3 py-2 text-[11px] ${cardCls}`}
                                >
                                  <div className="text-[10px] uppercase tracking-wide opacity-55">
                                    {label}
                                  </div>
                                  <div
                                    className={`mt-0.5 font-semibold ${
                                      isCibil ? "text-amber-600" : ""
                                    }`}
                                  >
                                    {val}
                                  </div>
                                </div>
                              );
                            })}
                        </div>

                        {!selectedLead.details && !selectedLead.scheduledFollowUpAt && (
                          <p className="text-[11px] opacity-55">
                            No menu selections captured yet. Once the student finishes a WhatsApp flow or form, all their chosen options (exam, language, loan amount, CIBIL score, country, time slot) will appear here.
                          </p>
                        )}
                      </div>

                      <form
                        onSubmit={handleSaveCallLog}
                        className={`space-y-2.5 rounded-2xl p-4 ${subtleCls}`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <Calendar className="h-3.5 w-3.5 text-blue-600" />
                          Log Call Outcome &amp; Notes
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={callOutcome}
                            onChange={(e) => setCallOutcome(e.target.value)}
                            className={`rounded-xl px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                          >
                            <option>Connected - Interested</option>
                            <option>Connected - Callback Requested</option>
                            <option>Counselling Call Completed</option>
                            <option>Payment Link Requested (₹100)</option>
                            <option>No Answer / RNR</option>
                            <option>Not Interested</option>
                          </select>
                          <input
                            type="datetime-local"
                            value={followUpDate}
                            onChange={(e) => setFollowUpDate(e.target.value)}
                            className={`rounded-xl px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                          />
                        </div>
                        <textarea
                          rows={2}
                          required
                          value={callNote}
                          onChange={(e) => setCallNote(e.target.value)}
                          placeholder="Add call conversation notes..."
                          className={`w-full rounded-xl p-2.5 text-xs outline-none ${inputCls}`}
                        />
                        <button
                          type="submit"
                          className="neu-btn-blue w-full rounded-full py-2 text-xs font-semibold text-white"
                        >
                          Save Call Note
                        </button>
                      </form>

                      <div className={`space-y-2.5 rounded-2xl p-4 ${subtleCls}`}>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold">
                            Post-Call WhatsApp
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                              selectedLead.windowStatus.open
                                ? "bg-emerald-500/15 text-emerald-600"
                                : "bg-blue-500/15 text-blue-600"
                            }`}
                          >
                            {selectedLead.windowStatus.open
                              ? `24h Open (${selectedLead.windowStatus.hoursRemaining}h)`
                              : ">24h Closed · Template"}
                          </span>
                        </div>

                        {selectedLead.windowStatus.open ? (
                          <>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={sendingMsg}
                                onClick={() =>
                                  handleSendWhatsAppMessage({
                                    text: `Hi ${selectedLead.name}, thank you for speaking with CareerGyan today! Reply here anytime if you need help with admissions or counselling.`,
                                    markPostCallType: "thanks",
                                  })
                                }
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold text-emerald-600 ${pillCls}`}
                              >
                                Thank You
                              </button>
                              <button
                                type="button"
                                disabled={sendingMsg}
                                onClick={() =>
                                  handleSendWhatsAppMessage({
                                    text: `Hi ${selectedLead.name}, your CareerGyan counselling follow-up is scheduled${
                                      followUpDate
                                        ? ` for ${followUpDate.replace("T", " ")}`
                                        : ""
                                    }. Reply if you'd like any change.`,
                                    markPostCallType: "schedule",
                                  })
                                }
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold text-blue-600 ${pillCls}`}
                              >
                                Schedule
                              </button>
                              <button
                                type="button"
                                disabled={sendingMsg}
                                onClick={() =>
                                  handleSendWhatsAppMessage({
                                    text: `Hi ${selectedLead.name}, complete your CareerGyan Priority Registration (₹${data.settings.flow2AmountInr}) here: ${data.settings.flow2PaymentLink}`,
                                    markPostCallType: "payment_100",
                                  })
                                }
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold text-amber-600 ${pillCls}`}
                              >
                                ₹100 Link
                              </button>
                            </div>
                            <div className="flex gap-2">
                              <input
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Type normal WhatsApp reply..."
                                className={`flex-1 rounded-full px-3.5 py-1.5 text-xs outline-none ${inputCls}`}
                              />
                              <button
                                type="button"
                                disabled={sendingMsg || !replyText.trim()}
                                onClick={() =>
                                  handleSendWhatsAppMessage({
                                    text: replyText,
                                    markPostCallType: "custom",
                                  })
                                }
                                className="neu-btn-blue flex items-center gap-1 rounded-full px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                <Send className="h-3.5 w-3.5" />
                                Send
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-[11px] text-blue-600">
                              24h window closed. Choose an approved Meta WhatsApp template:
                            </p>
                            <select
                              value={selectedTemplate}
                              onChange={(e) =>
                                setSelectedTemplate(e.target.value)
                              }
                              className={`w-full rounded-xl px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                            >
                              {templates.map((t) => (
                                <option key={t.name} value={t.name}>
                                  {t.name} ({t.category})
                                </option>
                              ))}
                            </select>
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                value={templateParam1}
                                onChange={(e) =>
                                  setTemplateParam1(e.target.value)
                                }
                                placeholder={`{{1}} Name (${selectedLead.name})`}
                                className={`rounded-xl px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                              />
                              <input
                                value={templateParam2}
                                onChange={(e) =>
                                  setTemplateParam2(e.target.value)
                                }
                                placeholder="{{2}} Slot / Amount"
                                className={`rounded-xl px-2.5 py-1.5 text-xs outline-none ${inputCls}`}
                              />
                            </div>
                            <button
                              type="button"
                              disabled={sendingMsg}
                              onClick={() => {
                                const params = [
                                  templateParam1.trim() || selectedLead.name,
                                ];
                                if (templateParam2.trim())
                                  params.push(templateParam2.trim());
                                if (
                                  selectedTemplate ===
                                  "careergyan_registration_payment_100"
                                ) {
                                  if (!templateParam2.trim()) {
                                    params.push(
                                      String(data.settings.flow2AmountInr)
                                    );
                                  }
                                  params.push(data.settings.flow2PaymentLink);
                                }
                                handleSendWhatsAppMessage({
                                  templateName: selectedTemplate,
                                  bodyParams: params,
                                  markPostCallType:
                                    selectedTemplate ===
                                    "careergyan_registration_payment_100"
                                      ? "payment_100"
                                      : "custom",
                                });
                              }}
                              className="neu-btn-blue w-full rounded-full py-2 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              Send Approved Template
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-bold">
                          Timeline &amp; Call Notes
                        </div>
                        <div
                          className={`max-h-56 space-y-2 overflow-y-auto rounded-2xl p-3 ${subtleCls}`}
                        >
                          {selectedLead.callLogs.map((cl) => (
                            <div
                              key={cl.id}
                              className="rounded-xl bg-blue-500/10 p-2.5 text-[11px]"
                            >
                              <div className="flex items-center justify-between font-semibold text-blue-600">
                                <span>
                                  Call ({cl.outcome}) · {cl.authorName}
                                </span>
                                <span className="text-[10px] opacity-70">
                                  {new Date(cl.createdAt).toLocaleString()}
                                </span>
                              </div>
                              <p className="mt-1">{cl.note}</p>
                            </div>
                          ))}

                          {selectedTimeline.length === 0 &&
                          selectedLead.callLogs.length === 0 ? (
                            <p className="py-6 text-center text-xs opacity-50">
                              No messages or calls logged yet.
                            </p>
                          ) : (
                            selectedTimeline.map((msg) => (
                              <div
                                key={msg.id}
                                className={`rounded-xl p-2.5 text-[11px] ${
                                  msg.direction === "inbound"
                                    ? `${cardCls}`
                                    : "ml-4 bg-emerald-500/12"
                                }`}
                              >
                                <div className="mb-1 flex items-center justify-between text-[10px] opacity-60">
                                  <span>
                                    {msg.direction === "inbound"
                                      ? "Student (WhatsApp)"
                                      : `${msg.sentByUserName || "CareerGyan"} (${msg.type})`}
                                  </span>
                                  <span className="font-semibold">
                                    {msg.status}
                                  </span>
                                </div>
                                <p className="whitespace-pre-wrap">
                                  {msg.content}
                                </p>
                                {msg.error && (
                                  <p className="mt-1 text-[10px] text-rose-500">
                                    {msg.error}
                                  </p>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: 2-FLOW SETUP & ADS WEBHOOKS */}
          {activeTab === "automation" && isAdminOrManager && flowSettingsDraft && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className={`space-y-4 rounded-[26px] p-6 lg:col-span-6 ${cardCls}`}>
                <div>
                  <h2 className="text-base font-bold">
                    Immediate 2-Flow Lead Automation
                  </h2>
                  <p className="text-xs opacity-60">
                    Runs automatically on lead receipt before the normal interactive CareerGyan bot.
                  </p>
                </div>

                <div className={`space-y-2.5 rounded-2xl p-4 ${subtleCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      Flow 1: Immediate Welcome Message
                    </span>
                    <label className="flex items-center gap-1.5 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={flowSettingsDraft.flow1Enabled}
                        onChange={(e) =>
                          setFlowSettingsDraft({
                            ...flowSettingsDraft,
                            flow1Enabled: e.target.checked,
                          })
                        }
                      />
                      Enabled
                    </label>
                  </div>
                  <input
                    value={flowSettingsDraft.flow1TemplateName}
                    onChange={(e) =>
                      setFlowSettingsDraft({
                        ...flowSettingsDraft,
                        flow1TemplateName: e.target.value,
                      })
                    }
                    className={`w-full rounded-xl px-3 py-1.5 font-mono text-xs ${inputCls}`}
                  />
                  <textarea
                    rows={2}
                    value={flowSettingsDraft.flow1MessageText}
                    onChange={(e) =>
                      setFlowSettingsDraft({
                        ...flowSettingsDraft,
                        flow1MessageText: e.target.value,
                      })
                    }
                    className={`w-full rounded-xl p-2 text-xs ${inputCls}`}
                  />
                </div>

                <div className={`space-y-2.5 rounded-2xl p-4 ${subtleCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-xs font-bold text-blue-600">
                      <IndianRupee className="h-3.5 w-3.5" />
                      Flow 2: ₹100 Registration Payment Link
                    </span>
                    <label className="flex items-center gap-1.5 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={flowSettingsDraft.flow2Enabled}
                        onChange={(e) =>
                          setFlowSettingsDraft({
                            ...flowSettingsDraft,
                            flow2Enabled: e.target.checked,
                          })
                        }
                      />
                      Enabled
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      value={flowSettingsDraft.flow2TemplateName}
                      onChange={(e) =>
                        setFlowSettingsDraft({
                          ...flowSettingsDraft,
                          flow2TemplateName: e.target.value,
                        })
                      }
                      className={`col-span-2 rounded-xl px-3 py-1.5 font-mono text-xs ${inputCls}`}
                    />
                    <input
                      type="number"
                      value={flowSettingsDraft.flow2AmountInr}
                      onChange={(e) =>
                        setFlowSettingsDraft({
                          ...flowSettingsDraft,
                          flow2AmountInr: Number(e.target.value) || 100,
                        })
                      }
                      className={`rounded-xl px-3 py-1.5 text-xs ${inputCls}`}
                    />
                  </div>
                  <input
                    value={flowSettingsDraft.flow2PaymentLink}
                    onChange={(e) =>
                      setFlowSettingsDraft({
                        ...flowSettingsDraft,
                        flow2PaymentLink: e.target.value,
                      })
                    }
                    className={`w-full rounded-xl px-3 py-1.5 font-mono text-xs ${inputCls}`}
                  />
                  <textarea
                    rows={2}
                    value={flowSettingsDraft.flow2MessageText}
                    onChange={(e) =>
                      setFlowSettingsDraft({
                        ...flowSettingsDraft,
                        flow2MessageText: e.target.value,
                      })
                    }
                    className={`w-full rounded-xl p-2 text-xs ${inputCls}`}
                  />
                </div>

                <button
                  onClick={() =>
                    updateSettings(
                      flowSettingsDraft,
                      "Saved 2-flow automation settings."
                    )
                  }
                  className="neu-btn-blue w-full rounded-full py-2.5 text-xs font-semibold text-white"
                >
                  Save 2-Flow Settings
                </button>
              </div>

              <div className={`space-y-4 rounded-[26px] p-6 lg:col-span-6 ${cardCls}`}>
                <h2 className="text-base font-bold">
                  Meta Ads Manager &amp; Marketing Webhooks
                </h2>
                <div className={`space-y-2 rounded-2xl p-4 text-xs ${subtleCls}`}>
                  <div>
                    <span className="font-semibold">Meta Lead Ads Webhook:</span>
                    <div className="mt-0.5 break-all font-mono text-[11px] text-blue-600">
                      {originUrl}/api/webhooks/meta-leads
                    </div>
                  </div>
                  <div>
                    <span className="font-semibold">Marketing Webhook:</span>
                    <div className="mt-0.5 break-all font-mono text-[11px] text-blue-600">
                      {originUrl}/api/webhooks/marketing
                    </div>
                  </div>
                  <div>
                    <span className="font-semibold">WhatsApp Cloud Webhook:</span>
                    <div className="mt-0.5 break-all font-mono text-[11px] text-blue-600">
                      {originUrl}/api/whatsapp/webhook
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleRegisterWebhook}
                  className={`space-y-2.5 rounded-2xl p-4 ${subtleCls}`}
                >
                  <div className="text-xs font-bold">
                    Connect Ad Account / Outbound Status Webhook
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={hookName}
                      onChange={(e) => setHookName(e.target.value)}
                      placeholder="Connection Name"
                      className={`rounded-xl px-3 py-1.5 text-xs ${inputCls}`}
                    />
                    <select
                      value={hookPlatform}
                      onChange={(e) =>
                        setHookPlatform(
                          e.target.value as
                            | "meta_ads"
                            | "google_ads"
                            | "custom_marketing"
                        )
                      }
                      className={`rounded-xl px-3 py-1.5 text-xs ${inputCls}`}
                    >
                      <option value="meta_ads">Meta Ads Manager</option>
                      <option value="google_ads">Google Ads</option>
                      <option value="custom_marketing">Marketing Webhook</option>
                    </select>
                  </div>
                  <input
                    value={hookAdAccount}
                    onChange={(e) => setHookAdAccount(e.target.value)}
                    placeholder="Ad Account ID (optional)"
                    className={`w-full rounded-xl px-3 py-1.5 font-mono text-xs ${inputCls}`}
                  />
                  <input
                    value={hookOutboundUrl}
                    onChange={(e) => setHookOutboundUrl(e.target.value)}
                    placeholder="Outbound Campaign Status Webhook URL (optional)"
                    className={`w-full rounded-xl px-3 py-1.5 font-mono text-xs ${inputCls}`}
                  />
                  <button
                    type="submit"
                    className="neu-btn-blue w-full rounded-full py-2 text-xs font-semibold text-white"
                  >
                    Connect Integration
                  </button>
                </form>

                <div className="max-h-48 space-y-2 overflow-y-auto">
                  {data.marketingWebhooks.map((wh) => (
                    <div
                      key={wh.id}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs ${subtleCls}`}
                    >
                      <div>
                        <div className="font-semibold">{wh.name}</div>
                        <div className="font-mono text-[11px] opacity-60">
                          {wh.platform} {wh.adAccountId ? `· ${wh.adAccountId}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-blue-600">
                          {wh.totalLeadsReceived} leads
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteWebhook(wh)}
                          className="rounded-full p-1 text-rose-500 hover:bg-rose-500/15"
                          title="Remove integration"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {data.webhookEvents.slice(0, 6).map((ev) => (
                    <div
                      key={ev.id}
                      className={`rounded-xl px-3 py-2 text-[11px] ${subtleCls}`}
                    >
                      <strong>[{ev.source}]</strong> {ev.summary}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CAMPAIGNS */}
          {activeTab === "campaigns" && isAdminOrManager && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className={`space-y-3 rounded-[26px] p-6 lg:col-span-5 ${cardCls}`}>
                <h2 className="text-base font-bold">Launch WhatsApp Campaign</h2>
                <input
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                />
                <select
                  value={campTemplate}
                  onChange={(e) => setCampTemplate(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                >
                  {templates.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.status || "starter"})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={campLang}
                    onChange={(e) => setCampLang(e.target.value)}
                    className={`rounded-xl px-3 py-2 text-xs ${inputCls}`}
                  />
                  <input
                    value={campParam1}
                    onChange={(e) => setCampParam1(e.target.value)}
                    placeholder="Param {{1}}"
                    className={`rounded-xl px-3 py-2 text-xs ${inputCls}`}
                  />
                </div>
                <select
                  value={campTarget}
                  onChange={(e) =>
                    setCampTarget(
                      e.target.value as
                        | "opted_in"
                        | "meta_ads"
                        | "study_abroad"
                        | "custom"
                    )
                  }
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                >
                  <option value="opted_in">
                    All Opted-In Leads ({data.stats.optedInLeads})
                  </option>
                  <option value="meta_ads">
                    Meta Ads Leads ({data.stats.metaAdsLeads})
                  </option>
                  <option value="study_abroad">Study Abroad Leads</option>
                  <option value="custom">Custom Phone Numbers</option>
                </select>
                {campTarget === "custom" && (
                  <textarea
                    rows={3}
                    value={campCustomNumbers}
                    onChange={(e) => setCampCustomNumbers(e.target.value)}
                    placeholder="919876543210, 919811112222"
                    className={`w-full rounded-xl p-2 font-mono text-xs ${inputCls}`}
                  />
                )}
                <button
                  onClick={handleLaunchCampaign}
                  disabled={campLaunching}
                  className="neu-btn-blue w-full rounded-full py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {campLaunching ? "Sending..." : "Send Campaign"}
                </button>
              </div>

              <div className={`space-y-4 rounded-[26px] p-6 lg:col-span-7 ${cardCls}`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">
                    Campaign Delivery Status
                  </h2>
                  <button
                    onClick={handleRetryFailed}
                    disabled={retrying || data.stats.failedDeliveries === 0}
                    className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-amber-600 disabled:opacity-40 ${pillCls}`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Failed ({data.stats.failedDeliveries})
                  </button>
                </div>
                {data.campaigns.length === 0 ? (
                  <p className="py-12 text-center text-xs opacity-50">
                    No campaigns sent yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.campaigns.map((c) => (
                      <div key={c.id} className={`rounded-2xl p-4 ${subtleCls}`}>
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-sm font-bold">{c.name}</div>
                            <div className="font-mono text-[11px] opacity-60">
                              {c.templateName}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600">
                              {c.status}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteCampaign(c)}
                              className="rounded-full p-1 text-rose-500 hover:bg-rose-500/15"
                              title="Delete campaign"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-5 gap-2 text-center text-xs">
                          <div className={`rounded-xl p-2 ${cardCls}`}>
                            Total <strong>{c.totalRecipients}</strong>
                          </div>
                          <div className={`rounded-xl p-2 ${cardCls}`}>
                            Sent <strong>{c.sentCount}</strong>
                          </div>
                          <div className={`rounded-xl p-2 ${cardCls}`}>
                            Deliv <strong>{c.deliveredCount}</strong>
                          </div>
                          <div className={`rounded-xl p-2 ${cardCls}`}>
                            Read <strong>{c.readCount}</strong>
                          </div>
                          <div className={`rounded-xl p-2 ${cardCls}`}>
                            Fail <strong className="text-rose-500">{c.failedCount}</strong>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: BOT SIMULATOR */}
          {activeTab === "simulator" && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className={`space-y-3 rounded-[26px] p-6 lg:col-span-4 ${cardCls}`}>
                <h2 className="text-base font-bold">
                  Test Student WhatsApp Session
                </h2>
                <input
                  value={simName}
                  onChange={(e) => setSimName(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                />
                <input
                  value={simPhone}
                  onChange={(e) => setSimPhone(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 font-mono text-xs ${inputCls}`}
                />
                <div className="flex flex-wrap gap-2 pt-1">
                  {[
                    "Hi",
                    "Study Abroad",
                    "Career Counselling",
                    "JEE / NEET",
                    "Book Counsellor",
                    "STOP",
                  ].map((p) => (
                    <button
                      key={p}
                      disabled={simSending}
                      onClick={() => runSimulation(p)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${pillCls}`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`flex h-[500px] flex-col rounded-[26px] lg:col-span-8 ${cardCls}`}
              >
                <div className="flex items-center justify-between border-b border-slate-300/30 px-5 py-3.5">
                  <span className="text-sm font-bold">
                    CareerGyan WhatsApp Bot Preview
                  </span>
                  <Bot className="h-4 w-4 text-blue-600" />
                </div>
                <div className={`flex-1 space-y-3 overflow-y-auto p-4 ${subtleCls}`}>
                  {simTurns.map((turn) => (
                    <div
                      key={turn.id}
                      className={`flex ${
                        turn.sender === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs ${
                          turn.sender === "user"
                            ? "neu-btn-blue text-white"
                            : cardCls
                        }`}
                      >
                        {turn.replyPayload?.header && (
                          <p className="mb-1 text-[11px] font-bold uppercase text-blue-600">
                            {turn.replyPayload.header}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap leading-relaxed">
                          {turn.text}
                        </p>
                        {turn.replyPayload?.buttons && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-300/30 pt-2">
                            {turn.replyPayload.buttons.map((b) => (
                              <button
                                key={b.id}
                                onClick={() => runSimulation(b.title, b.id)}
                                className="rounded-full bg-blue-500/10 px-3 py-1 text-[11px] font-semibold text-blue-600"
                              >
                                {b.title}
                              </button>
                            ))}
                          </div>
                        )}
                        {turn.replyPayload?.sections && (
                          <div className="mt-2.5 space-y-1.5 border-t border-slate-300/30 pt-2">
                            {turn.replyPayload.sections.map((sec) =>
                              sec.rows.map((row) => (
                                <button
                                  key={row.id}
                                  onClick={() =>
                                    runSimulation(row.title, row.id)
                                  }
                                  className={`block w-full rounded-xl px-3 py-1.5 text-left text-[11px] ${subtleCls}`}
                                >
                                  <strong className="text-blue-600">
                                    {row.title}
                                  </strong>
                                  {row.description && (
                                    <div className="text-[10px] opacity-60">
                                      {row.description}
                                    </div>
                                  )}
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runSimulation(simInput);
                  }}
                  className="flex gap-2 border-t border-slate-300/30 p-3"
                >
                  <input
                    value={simInput}
                    onChange={(e) => setSimInput(e.target.value)}
                    placeholder='Type a student reply (e.g. "Hi", "Rohan Sharma")...'
                    className={`flex-1 rounded-full px-4 py-2 text-xs outline-none ${inputCls}`}
                  />
                  <button
                    type="submit"
                    disabled={simSending}
                    className="neu-btn-blue rounded-full px-5 py-2 text-xs font-semibold text-white"
                  >
                    Send
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 5: ROLES & LOGINS */}
          {activeTab === "team" && role === "admin" && (
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleCreateUser}
                className={`space-y-3 rounded-[26px] p-6 lg:col-span-5 ${cardCls}`}
              >
                <div className="flex items-center gap-2 text-base font-bold">
                  <UserPlus className="h-4 w-4 text-blue-600" />
                  Create Team Login
                </div>
                <input
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="Full Name"
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                />
                <input
                  required
                  type="email"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="Email (e.g. care3@careergyan.in)"
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                />
                <input
                  required
                  type="password"
                  minLength={6}
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Password (min 6 chars)"
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                />
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                  className={`w-full rounded-xl px-3 py-2 text-xs ${inputCls}`}
                >
                  <option value="care">Care Counsellor</option>
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="submit"
                  className="neu-btn-blue w-full rounded-full py-2.5 text-xs font-semibold text-white"
                >
                  Create Account
                </button>

                <div className={`mt-4 rounded-2xl p-3.5 text-xs ${subtleCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Meta API Status</span>
                    {data.credentialsConfigured ? (
                      <span className="flex items-center gap-1 font-semibold text-emerald-600">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Live Keys Set
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 font-semibold text-amber-600">
                        <AlertTriangle className="h-3.5 w-3.5" /> Simulator Mode
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="opacity-70">Force Simulation Mode</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSettings(
                          { simulationMode: !data.settings.simulationMode },
                          "Updated simulation mode."
                        )
                      }
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ${pillCls}`}
                    >
                      {data.settings.simulationMode ? "Forced ON" : "Auto"}
                    </button>
                  </div>
                </div>
              </form>

              <div className={`rounded-[26px] p-6 lg:col-span-7 ${cardCls}`}>
                <div className="mb-3 flex items-center gap-2 text-base font-bold">
                  <Settings className="h-4 w-4 text-blue-600" />
                  Active Logins
                </div>
                <div
                  className={`divide-y ${
                    darkMode ? "divide-[#262626]" : "divide-slate-200/60"
                  }`}
                >
                  {teamList.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between py-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold">{u.name}</div>
                        <div className="font-mono text-[11px] opacity-60">
                          {u.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-blue-600">
                          {u.role}
                        </span>
                        <button
                          onClick={async () => {
                            await fetch("/api/users", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                id: u.id,
                                active: !u.active,
                              }),
                            });
                            await loadDashboard();
                          }}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                            u.active
                              ? "bg-emerald-500/15 text-emerald-600"
                              : "bg-slate-500/15 opacity-60"
                          }`}
                        >
                          {u.active ? "Active" : "Disabled"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <nav
        className={`fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t px-2 py-2 backdrop-blur md:hidden ${
          darkMode
            ? "border-[#262626] bg-[#0F0F0F]/95"
            : "border-white/80 bg-[#F8FAFD]/95 shadow-[0_-4px_16px_rgba(163,177,198,0.28)]"
        }`}
      >
        <button
          onClick={() => setActiveTab("leads")}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-semibold ${
            activeTab === "leads" ? "text-blue-600" : "opacity-60"
          }`}
        >
          <Home className="h-5 w-5" />
          Leads
        </button>
        {isAdminOrManager && (
          <button
            onClick={() => setActiveTab("automation")}
            className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-semibold ${
              activeTab === "automation" ? "text-blue-600" : "opacity-60"
            }`}
          >
            <Webhook className="h-5 w-5" />
            2-Flow
          </button>
        )}
        {isAdminOrManager && (
          <button
            onClick={() => setActiveTab("campaigns")}
            className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-semibold ${
              activeTab === "campaigns" ? "text-blue-600" : "opacity-60"
            }`}
          >
            <Megaphone className="h-5 w-5" />
            Campaigns
          </button>
        )}
        <button
          onClick={() => setActiveTab("simulator")}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-semibold ${
            activeTab === "simulator" ? "text-blue-600" : "opacity-60"
          }`}
        >
          <Sparkles className="h-5 w-5" />
          Bot
        </button>
        <button
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-semibold opacity-60"
        >
          <Menu className="h-5 w-5" />
          Menu
        </button>
      </nav>
    </div>
  );
}
