import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import {
  getSanityWriteClient,
  hasSanityStorage,
  SANITY_STATE_DOC_ID,
} from "@/lib/sanity";

export type UserRole = "admin" | "manager" | "care";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export type LeadInterest =
  | "career_counselling"
  | "study_abroad"
  | "courses_exams"
  | "book_call"
  | "general";

export type LeadStage =
  | "new"
  | "contacted"
  | "call_completed"
  | "follow_up_scheduled"
  | "payment_pending"
  | "registered_100"
  | "booked"
  | "not_interested"
  | "awaiting_name"
  | "awaiting_details"
  | "awaiting_cibil"
  | "awaiting_country";

export type LeadSource =
  | "whatsapp_inbound"
  | "meta_ads"
  | "marketing_webhook"
  | "manual"
  | "csv_import";

export type PaymentStatus = "not_sent" | "link_sent" | "paid";

export type MessageStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "simulated";

export interface CallLogEntry {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  outcome: string;
  note: string;
  scheduledFollowUpAt?: string;
  createdAt: string;
}

export interface LeadRecord {
  id: string;
  phone: string;
  name: string;
  email?: string;
  interest: LeadInterest;
  subInterest?: string;
  stage: LeadStage;
  details?: string;
  source: LeadSource;
  // Multi-Ad / Campaign attribution
  adAccountName?: string;
  campaignName?: string;
  adSetName?: string;
  adName?: string;
  formName?: string;
  batchId: string;
  // Role assignment & Care call logs
  assignedToUserId?: string;
  assignedToName?: string;
  lastCallOutcome?: string;
  scheduledFollowUpAt?: string;
  callLogs: CallLogEntry[];
  // 24-hour WhatsApp customer service window tracking
  lastInboundAt?: string;
  lastMessageAt: string;
  // 2-Flow immediate automation + Rs.100 registration payment
  welcomeFlowSentAt?: string;
  paymentFlowSentAt?: string;
  paymentStatus: PaymentStatus;
  paymentAmountInr: number;
  paymentLink?: string;
  optedIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MessageLogRecord {
  id: string;
  waMessageId?: string;
  phone: string;
  direction: "inbound" | "outbound";
  type: "text" | "interactive" | "template" | "media";
  content: string;
  status: MessageStatus;
  sentByUserName?: string;
  sentByRole?: UserRole | "automation";
  error?: string;
  campaignId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecord {
  id: string;
  name: string;
  templateName: string;
  languageCode: string;
  bodyParams: string[];
  status: "completed" | "partial" | "running";
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecipientRecord {
  id: string;
  campaignId: string;
  phone: string;
  name: string;
  waMessageId?: string;
  status: "pending" | "sent" | "delivered" | "read" | "failed" | "simulated";
  attempts: number;
  lastError?: string;
  lastAttemptAt?: string;
  updatedAt: string;
}

export interface MarketingWebhookConfig {
  id: string;
  name: string;
  platform: "meta_ads" | "google_ads" | "custom_marketing";
  adAccountId?: string;
  outboundStatusWebhookUrl?: string;
  active: boolean;
  totalLeadsReceived: number;
  lastEventAt?: string;
  createdAt: string;
}

export interface WebhookEventRecord {
  id: string;
  source: string;
  eventType: string;
  summary: string;
  status: "processed" | "failed";
  createdAt: string;
}

export interface AutomationSettings {
  autoReplyEnabled: boolean;
  simulationMode: boolean;
  walletBalanceInr: number;
  costPerMessageInr: number;
  // Immediate 2-Flow Lead Automation
  flow1Enabled: boolean;
  flow1TemplateName: string;
  flow1MessageText: string;
  flow2Enabled: boolean;
  flow2TemplateName: string;
  flow2PaymentLink: string;
  flow2AmountInr: number;
  flow2MessageText: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  leads: LeadRecord[];
  messages: MessageLogRecord[];
  campaigns: CampaignRecord[];
  campaignRecipients: CampaignRecipientRecord[];
  marketingWebhooks: MarketingWebhookConfig[];
  webhookEvents: WebhookEventRecord[];
  settings: AutomationSettings;
}

const DATA_DIR =
  process.env.DATA_DIR ||
  (process.env.VERCEL
    ? path.join("/tmp", "careergyan-data")
    : path.join(process.cwd(), "data"));
const DB_PATH = path.join(DATA_DIR, "db.json");

export function hashPasswordSync(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPasswordSync(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function createDefaultUsers(): UserRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: "usr_admin",
      name: "CareerGyan Admin",
      email: "admin@careergyan.in",
      passwordHash: hashPasswordSync("Admin@2026"),
      role: "admin",
      active: true,
      createdAt: now,
    },
    {
      id: "usr_manager",
      name: "Operations Manager",
      email: "manager@careergyan.in",
      passwordHash: hashPasswordSync("Manager@2026"),
      role: "manager",
      active: true,
      createdAt: now,
    },
    {
      id: "usr_care_1",
      name: "Care Counsellor 1",
      email: "care1@careergyan.in",
      passwordHash: hashPasswordSync("Care@2026"),
      role: "care",
      active: true,
      createdAt: now,
    },
    {
      id: "usr_care_2",
      name: "Care Counsellor 2",
      email: "care2@careergyan.in",
      passwordHash: hashPasswordSync("Care@2026"),
      role: "care",
      active: true,
      createdAt: now,
    },
  ];
}

function createDefaultSettings(): AutomationSettings {
  const paymentUrl =
    process.env.CAREERGYAN_REGISTRATION_PAYMENT_URL ||
    "https://www.careergyan.co/workshops/study-in-europe-event";
  const amount = Number(process.env.CAREERGYAN_REGISTRATION_AMOUNT_INR || 100);

  return {
    autoReplyEnabled: true,
    simulationMode: false,
    walletBalanceInr: 5000,
    costPerMessageInr: 0.85,
    flow1Enabled: true,
    flow1TemplateName: "careergyan_lead_welcome",
    flow1MessageText:
      "Hi {{name}}, thank you for connecting with CareerGyan! Our career counsellor team has received your enquiry and will reach out to you shortly. Reply MENU anytime to explore Career Counselling or Study Abroad.",
    flow2Enabled: true,
    flow2TemplateName: "careergyan_registration_payment_100",
    flow2PaymentLink: paymentUrl,
    flow2AmountInr: Number.isFinite(amount) ? amount : 100,
    flow2MessageText:
      "Register for the CareerGyan Study in Europe Workshop here: {{link}}\n\nReply here anytime if you have questions!",
  };
}

function createDefaultDb(): DatabaseSchema {
  return {
    users: createDefaultUsers(),
    leads: [],
    messages: [],
    campaigns: [],
    campaignRecipients: [],
    marketingWebhooks: [
      {
        id: "wh_meta_default",
        name: "Meta Ads Manager - Primary Lead Form",
        platform: "meta_ads",
        adAccountId: "act_careergyan_01",
        active: true,
        totalLeadsReceived: 0,
        createdAt: new Date().toISOString(),
      },
    ],
    webhookEvents: [],
    settings: createDefaultSettings(),
  };
}

let writeQueue: Promise<unknown> = Promise.resolve();

async function ensureDbFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DB_PATH);
  } catch {
    await fs.writeFile(
      DB_PATH,
      JSON.stringify(createDefaultDb(), null, 2),
      "utf8"
    );
  }
}

function normalizeDb(parsed: Partial<DatabaseSchema>): DatabaseSchema {
  const defaults = createDefaultDb();
  return {
    users:
      parsed.users && parsed.users.length > 0 ? parsed.users : defaults.users,
    leads: (parsed.leads ?? []).map((lead) => ({
      ...lead,
      batchId:
        lead.batchId ||
        lead.createdAt?.slice(0, 10) ||
        new Date().toISOString().slice(0, 10),
      callLogs: lead.callLogs ?? [],
      paymentStatus: lead.paymentStatus ?? "not_sent",
      paymentAmountInr: lead.paymentAmountInr ?? 100,
    })),
    messages: parsed.messages ?? [],
    campaigns: parsed.campaigns ?? [],
    campaignRecipients: parsed.campaignRecipients ?? [],
    marketingWebhooks:
      parsed.marketingWebhooks && parsed.marketingWebhooks.length > 0
        ? parsed.marketingWebhooks
        : defaults.marketingWebhooks,
    webhookEvents: parsed.webhookEvents ?? [],
    settings: {
      ...defaults.settings,
      ...(parsed.settings ?? {}),
    },
  };
}

async function readSanityState(): Promise<{ db: DatabaseSchema; rev?: string }> {
  const client = getSanityWriteClient();
  const doc = await client.fetch<{
    _id: string;
    _rev: string;
    payload?: string;
  } | null>(`*[_id == $id][0]{ _id, _rev, payload }`, {
    id: SANITY_STATE_DOC_ID,
  });

  if (!doc) {
    const initial = createDefaultDb();
    const created = await client.createIfNotExists({
      _id: SANITY_STATE_DOC_ID,
      _type: "cgAutomationState",
      payload: JSON.stringify(initial),
      updatedAt: new Date().toISOString(),
    });
    return { db: initial, rev: created._rev };
  }

  if (!doc.payload) {
    return { db: createDefaultDb(), rev: doc._rev };
  }

  try {
    const parsed = JSON.parse(doc.payload) as Partial<DatabaseSchema>;
    return { db: normalizeDb(parsed), rev: doc._rev };
  } catch {
    return { db: createDefaultDb(), rev: doc._rev };
  }
}

export async function readDb(): Promise<DatabaseSchema> {
  if (hasSanityStorage()) {
    const { db } = await readSanityState();
    return db;
  }

  await ensureDbFile();
  const raw = await fs.readFile(DB_PATH, "utf8");
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return normalizeDb(parsed);
  } catch {
    return createDefaultDb();
  }
}

export async function mutateDb<T>(
  mutator: (db: DatabaseSchema) => Promise<T> | T
): Promise<T> {
  if (hasSanityStorage()) {
    const client = getSanityWriteClient();
    const maxAttempts = 4;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const { db, rev } = await readSanityState();
      const result = await mutator(db);

      try {
        const patch = client.patch(SANITY_STATE_DOC_ID);
        if (rev) {
          patch.ifRevisionId(rev);
        }
        await patch
          .set({
            payload: JSON.stringify(db),
            updatedAt: new Date().toISOString(),
          })
          .commit();
        return result;
      } catch (err) {
        const isConflict =
          err instanceof Error && /revision|conflict|409/i.test(err.message);
        if (!isConflict || attempt === maxAttempts) {
          throw err;
        }
      }
    }
  }

  const operation = writeQueue.then(async () => {
    const db = await readDb();
    const result = await mutator(db);
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), "utf8");
    return result;
  });

  writeQueue = operation.catch(() => undefined);
  return operation;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

export function isWithin24HourWindow(lastInboundAt?: string): {
  open: boolean;
  hoursRemaining: number;
} {
  if (!lastInboundAt) {
    return { open: false, hoursRemaining: 0 };
  }
  const elapsedMs = Date.now() - new Date(lastInboundAt).getTime();
  const windowMs = 24 * 60 * 60 * 1000;
  if (elapsedMs < 0 || elapsedMs >= windowMs) {
    return { open: false, hoursRemaining: 0 };
  }
  const hoursRemaining = Number(
    ((windowMs - elapsedMs) / (60 * 60 * 1000)).toFixed(1)
  );
  return { open: true, hoursRemaining };
}

export async function upsertLead(input: {
  phone: string;
  name?: string;
  email?: string;
  interest?: LeadInterest;
  subInterest?: string;
  stage?: LeadStage;
  details?: string;
  source?: LeadSource;
  adAccountName?: string;
  campaignName?: string;
  adSetName?: string;
  adName?: string;
  formName?: string;
  batchId?: string;
  lastInboundAt?: string;
  optedIn?: boolean;
}): Promise<{ lead: LeadRecord; isNew: boolean }> {
  return mutateDb((db) => {
    const now = new Date().toISOString();
    const todayBatch = now.slice(0, 10);
    const existing = db.leads.find((lead) => lead.phone === input.phone);

    if (existing) {
      if (input.name && input.name !== "Student") existing.name = input.name;
      if (input.email) existing.email = input.email;
      if (input.interest) existing.interest = input.interest;
      if (input.subInterest !== undefined) existing.subInterest = input.subInterest;
      if (input.stage) existing.stage = input.stage;
      if (input.details !== undefined) existing.details = input.details;
      if (input.adAccountName) existing.adAccountName = input.adAccountName;
      if (input.campaignName) existing.campaignName = input.campaignName;
      if (input.adSetName) existing.adSetName = input.adSetName;
      if (input.adName) existing.adName = input.adName;
      if (input.formName) existing.formName = input.formName;
      if (input.lastInboundAt) existing.lastInboundAt = input.lastInboundAt;
      if (input.optedIn !== undefined) existing.optedIn = input.optedIn;
      existing.lastMessageAt = now;
      existing.updatedAt = now;
      return { lead: existing, isNew: false };
    }

    // Round-robin auto-assign to active Care counsellors if available
    const careAgents = db.users.filter((u) => u.role === "care" && u.active);
    const assignedAgent =
      careAgents.length > 0
        ? careAgents[db.leads.length % careAgents.length]
        : undefined;

    const created: LeadRecord = {
      id: newId("lead"),
      phone: input.phone,
      name: input.name || "Student",
      email: input.email,
      interest: input.interest || "general",
      subInterest: input.subInterest,
      stage: input.stage || "new",
      details: input.details,
      source: input.source || "whatsapp_inbound",
      adAccountName: input.adAccountName,
      campaignName: input.campaignName,
      adSetName: input.adSetName,
      adName: input.adName,
      formName: input.formName,
      batchId: input.batchId || todayBatch,
      assignedToUserId: assignedAgent?.id,
      assignedToName: assignedAgent?.name,
      callLogs: [],
      lastInboundAt: input.lastInboundAt,
      lastMessageAt: now,
      paymentStatus: "not_sent",
      paymentAmountInr: db.settings.flow2AmountInr || 100,
      paymentLink: db.settings.flow2PaymentLink,
      optedIn: input.optedIn ?? true,
      createdAt: now,
      updatedAt: now,
    };

    db.leads.unshift(created);
    return { lead: created, isNew: true };
  });
}

export async function appendMessageLog(input: {
  waMessageId?: string;
  phone: string;
  direction: "inbound" | "outbound";
  type: MessageLogRecord["type"];
  content: string;
  status: MessageStatus;
  sentByUserName?: string;
  sentByRole?: UserRole | "automation";
  error?: string;
  campaignId?: string;
}): Promise<MessageLogRecord> {
  return mutateDb((db) => {
    const now = new Date().toISOString();
    const record: MessageLogRecord = {
      id: newId("msg"),
      waMessageId: input.waMessageId,
      phone: input.phone,
      direction: input.direction,
      type: input.type,
      content: input.content,
      status: input.status,
      sentByUserName: input.sentByUserName,
      sentByRole: input.sentByRole,
      error: input.error,
      campaignId: input.campaignId,
      createdAt: now,
      updatedAt: now,
    };

    db.messages.unshift(record);
    if (db.messages.length > 1000) {
      db.messages = db.messages.slice(0, 1000);
    }
    return record;
  });
}

export async function recordWebhookEvent(input: {
  source: string;
  eventType: string;
  summary: string;
  status: "processed" | "failed";
}): Promise<void> {
  await mutateDb((db) => {
    db.webhookEvents.unshift({
      id: newId("evt"),
      ...input,
      createdAt: new Date().toISOString(),
    });
    if (db.webhookEvents.length > 200) {
      db.webhookEvents = db.webhookEvents.slice(0, 200);
    }
  });
}

export async function applyWebhookStatusUpdate(input: {
  waMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  error?: string;
}): Promise<void> {
  let updatedCampaign: CampaignRecord | null = null;

  await mutateDb((db) => {
    const now = new Date().toISOString();

    const msg = db.messages.find((m) => m.waMessageId === input.waMessageId);
    if (msg) {
      msg.status = input.status;
      if (input.error) msg.error = input.error;
      msg.updatedAt = now;
    }

    const recipient = db.campaignRecipients.find(
      (r) => r.waMessageId === input.waMessageId
    );
    if (recipient) {
      recipient.status = input.status;
      if (input.error) recipient.lastError = input.error;
      recipient.updatedAt = now;

      const campaign = db.campaigns.find((c) => c.id === recipient.campaignId);
      if (campaign) {
        const siblings = db.campaignRecipients.filter(
          (r) => r.campaignId === campaign.id
        );
        campaign.sentCount = siblings.filter((r) =>
          ["sent", "delivered", "read", "simulated"].includes(r.status)
        ).length;
        campaign.deliveredCount = siblings.filter((r) =>
          ["delivered", "read"].includes(r.status)
        ).length;
        campaign.readCount = siblings.filter((r) => r.status === "read").length;
        campaign.failedCount = siblings.filter((r) => r.status === "failed").length;
        campaign.status = campaign.failedCount > 0 ? "partial" : "completed";
        campaign.updatedAt = now;
        updatedCampaign = { ...campaign };
      }
    }
  });

  // Forward campaign delivery status to active outbound marketing webhooks
  if (updatedCampaign) {
    const db = await readDb();
    const hooks = db.marketingWebhooks.filter(
      (w) => w.active && w.outboundStatusWebhookUrl
    );
    await Promise.all(
      hooks.map((hook) =>
        fetch(hook.outboundStatusWebhookUrl!, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            event: "campaign.status_updated",
            waMessageId: input.waMessageId,
            deliveryStatus: input.status,
            campaign: updatedCampaign,
          }),
        }).catch(() => {})
      )
    );
  }
}
