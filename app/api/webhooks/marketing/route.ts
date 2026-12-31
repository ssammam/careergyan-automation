import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { ingestLeadAndTriggerFlows } from "@/lib/lead-automation";
import { mutateDb, newId, readDb, recordWebhookEvent } from "@/lib/storage";

const registerWebhookSchema = z.object({
  name: z.string().min(2),
  platform: z.enum(["meta_ads", "google_ads", "custom_marketing"]),
  adAccountId: z.string().optional(),
  outboundStatusWebhookUrl: z.string().url().optional().or(z.literal("")),
});

/**
 * List connected ad accounts / marketing webhooks and recent events.
 */
export async function GET() {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = await readDb();
  return NextResponse.json({
    marketingWebhooks: db.marketingWebhooks,
    webhookEvents: db.webhookEvents.slice(0, 50),
  });
}

/**
 * Handles BOTH:
 * 1) Admin registering a new Ad Account / Outbound Marketing Webhook (authenticated)
 * 2) External Marketing Tools pushing a lead event into CareerGyan (triggers 2 flows)
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    // Case 1: Register a new marketing webhook config (Admin/Manager action)
    if (body.action === "register_config") {
      const auth = await requireRole(["admin", "manager"]);
      if ("errorResponse" in auth) return auth.errorResponse;

      const parsed = registerWebhookSchema.parse(body);
      const created = await mutateDb((db) => {
        const cfg = {
          id: newId("wh"),
          name: parsed.name.trim(),
          platform: parsed.platform,
          adAccountId: parsed.adAccountId?.trim() || undefined,
          outboundStatusWebhookUrl:
            parsed.outboundStatusWebhookUrl?.trim() || undefined,
          active: true,
          totalLeadsReceived: 0,
          createdAt: new Date().toISOString(),
        };
        db.marketingWebhooks.unshift(cfg);
        return cfg;
      });
      return NextResponse.json({ success: true, webhook: created });
    }

    // Case 2: Inbound Marketing Webhook Lead Event
    const secret = process.env.MARKETING_WEBHOOK_SECRET;
    const providedSecret = req.headers.get("x-marketing-secret");
    if (secret && providedSecret && providedSecret !== secret) {
      return NextResponse.json({ error: "Invalid marketing secret" }, { status: 401 });
    }

    const phone = body.phone || body.phone_number || body.mobile;
    if (!phone) {
      return NextResponse.json(
        { error: "Missing phone field in marketing webhook payload" },
        { status: 400 }
      );
    }

    const res = await ingestLeadAndTriggerFlows({
      phone: String(phone),
      name: body.name || body.full_name || "Student",
      email: body.email,
      interest: body.interest || "general",
      subInterest: body.subInterest,
      details: body.details,
      source: "marketing_webhook",
      adAccountName: body.adAccountName || body.sourceName || "Marketing Webhook",
      campaignName: body.campaignName || body.utm_campaign || "Marketing Campaign",
      adSetName: body.adSetName,
      adName: body.adName || body.utm_content,
      formName: body.formName,
      batchId: body.batchId,
    });

    await mutateDb((db) => {
      const hook = db.marketingWebhooks.find(
        (w) => w.id === body.webhookId || w.platform === "custom_marketing"
      );
      if (hook) {
        hook.totalLeadsReceived += 1;
        hook.lastEventAt = new Date().toISOString();
      }
    });

    await recordWebhookEvent({
      source: body.adAccountName || "marketing_webhook",
      eventType: "marketing_lead",
      summary: `Lead ${res.lead.name} (+${res.lead.phone}) ingested. Flow1=${res.flow1Status}, Flow2=${res.flow2Status}`,
      status: "processed",
    });

    return NextResponse.json({
      success: true,
      lead: res.lead,
      flow1Status: res.flow1Status,
      flow2Status: res.flow2Status,
    });
  } catch (err) {
    await recordWebhookEvent({
      source: "marketing_webhook",
      eventType: "error",
      summary: err instanceof Error ? err.message : "Marketing webhook error",
      status: "failed",
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook error" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing webhook id" }, { status: 400 });
  }

  await mutateDb((db) => {
    db.marketingWebhooks = db.marketingWebhooks.filter((w) => w.id !== id);
  });
  return NextResponse.json({ success: true });
}
