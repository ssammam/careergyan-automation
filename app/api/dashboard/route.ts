import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { isWithin24HourWindow, mutateDb, readDb } from "@/lib/storage";
import { hasWhatsAppCredentials } from "@/lib/whatsapp";

const settingsPatchSchema = z.object({
  autoReplyEnabled: z.boolean().optional(),
  simulationMode: z.boolean().optional(),
  walletBalanceInr: z.number().min(0).optional(),
  costPerMessageInr: z.number().min(0).optional(),
  topUpInr: z.number().positive().optional(),
  flow1Enabled: z.boolean().optional(),
  flow1TemplateName: z.string().min(1).optional(),
  flow1MessageText: z.string().min(1).optional(),
  flow2Enabled: z.boolean().optional(),
  flow2TemplateName: z.string().min(1).optional(),
  flow2PaymentLink: z.string().url().optional(),
  flow2AmountInr: z.number().positive().optional(),
  flow2MessageText: z.string().min(1).optional(),
});

export async function GET() {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = await readDb();
  const credentialsConfigured = hasWhatsAppCredentials();

  // Care role sees assigned leads or unassigned pool
  const visibleLeads =
    auth.user.role === "care"
      ? db.leads.filter(
          (l) => !l.assignedToUserId || l.assignedToUserId === auth.user.id
        )
      : db.leads;

  const visiblePhones = new Set(visibleLeads.map((l) => l.phone));
  const visibleMessages =
    auth.user.role === "care"
      ? db.messages.filter((m) => visiblePhones.has(m.phone))
      : db.messages;

  const leadsWithWindow = visibleLeads.map((lead) => ({
    ...lead,
    windowStatus: isWithin24HourWindow(lead.lastInboundAt),
  }));

  const stats = {
    totalLeads: visibleLeads.length,
    metaAdsLeads: visibleLeads.filter((l) => l.source === "meta_ads").length,
    paid100Leads: visibleLeads.filter((l) => l.paymentStatus === "paid").length,
    bookedLeads: visibleLeads.filter(
      (l) => l.stage === "booked" || l.stage === "registered_100"
    ).length,
    optedInLeads: visibleLeads.filter((l) => l.optedIn).length,
    open24hCount: leadsWithWindow.filter((l) => l.windowStatus.open).length,
    totalMessages: visibleMessages.length,
    totalCampaigns: db.campaigns.length,
    failedDeliveries: db.campaignRecipients.filter((r) => r.status === "failed").length,
  };

  const careTeam = db.users
    .filter((u) => u.active)
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
    }));

  return NextResponse.json({
    currentUser: auth.user,
    credentialsConfigured,
    verifyTokenConfigured: Boolean(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
    stats,
    leads: leadsWithWindow,
    messages: visibleMessages,
    campaigns: db.campaigns,
    campaignRecipients: db.campaignRecipients,
    marketingWebhooks: db.marketingWebhooks,
    webhookEvents: db.webhookEvents.slice(0, 50),
    team: careTeam,
    settings: db.settings,
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const parsed = settingsPatchSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid settings payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const updated = await mutateDb((db) => {
      const d = parsed.data;
      if (d.autoReplyEnabled !== undefined) db.settings.autoReplyEnabled = d.autoReplyEnabled;
      if (d.simulationMode !== undefined) db.settings.simulationMode = d.simulationMode;
      if (d.walletBalanceInr !== undefined) {
        db.settings.walletBalanceInr = Number(d.walletBalanceInr.toFixed(2));
      }
      if (d.costPerMessageInr !== undefined) {
        db.settings.costPerMessageInr = Number(d.costPerMessageInr.toFixed(2));
      }
      if (d.topUpInr !== undefined) {
        db.settings.walletBalanceInr = Number(
          (db.settings.walletBalanceInr + d.topUpInr).toFixed(2)
        );
      }
      if (d.flow1Enabled !== undefined) db.settings.flow1Enabled = d.flow1Enabled;
      if (d.flow1TemplateName !== undefined) db.settings.flow1TemplateName = d.flow1TemplateName;
      if (d.flow1MessageText !== undefined) db.settings.flow1MessageText = d.flow1MessageText;
      if (d.flow2Enabled !== undefined) db.settings.flow2Enabled = d.flow2Enabled;
      if (d.flow2TemplateName !== undefined) db.settings.flow2TemplateName = d.flow2TemplateName;
      if (d.flow2PaymentLink !== undefined) db.settings.flow2PaymentLink = d.flow2PaymentLink;
      if (d.flow2AmountInr !== undefined) db.settings.flow2AmountInr = d.flow2AmountInr;
      if (d.flow2MessageText !== undefined) db.settings.flow2MessageText = d.flow2MessageText;
      return db.settings;
    });

    return NextResponse.json({ settings: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update settings" },
      { status: 500 }
    );
  }
}
