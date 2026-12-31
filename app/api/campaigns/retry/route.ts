import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { mutateDb, newId, readDb } from "@/lib/storage";
import { hasWhatsAppCredentials, sendWhatsAppTemplate } from "@/lib/whatsapp";

const MAX_ATTEMPTS = 3;

async function runFailedMessageRetries(campaignId?: string) {
  const db = await readDb();
  const useSimulation = db.settings.simulationMode || !hasWhatsAppCredentials();

  const candidates = db.campaignRecipients.filter(
    (r) =>
      r.status === "failed" &&
      r.attempts < MAX_ATTEMPTS &&
      (!campaignId || r.campaignId === campaignId)
  );

  if (candidates.length === 0) {
    return { retried: 0, recovered: 0, stillFailed: 0 };
  }

  let recovered = 0;
  let stillFailed = 0;

  const updates: Array<{
    id: string;
    status: "sent" | "failed" | "simulated";
    waMessageId?: string;
    lastError?: string;
  }> = [];

  for (const rec of candidates) {
    const campaign = db.campaigns.find((c) => c.id === rec.campaignId);
    if (!campaign) continue;

    if (useSimulation) {
      updates.push({
        id: rec.id,
        status: "simulated",
        waMessageId: `sim_retry_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`,
      });
      recovered += 1;
      continue;
    }

    try {
      const components =
        campaign.bodyParams.length > 0
          ? [
              {
                type: "body",
                parameters: campaign.bodyParams.map((text) => ({
                  type: "text",
                  text,
                })),
              },
            ]
          : undefined;

      const res = await sendWhatsAppTemplate(
        rec.phone,
        campaign.templateName,
        campaign.languageCode,
        components
      );
      updates.push({
        id: rec.id,
        status: "sent",
        waMessageId: res.messages?.[0]?.id,
      });
      recovered += 1;
    } catch (err) {
      updates.push({
        id: rec.id,
        status: "failed",
        lastError: err instanceof Error ? err.message : "Retry failed",
      });
      stillFailed += 1;
    }
  }

  await mutateDb((draft) => {
    const now = new Date().toISOString();
    const touchedCampaigns = new Set<string>();

    for (const upd of updates) {
      const rec = draft.campaignRecipients.find((r) => r.id === upd.id);
      if (!rec) continue;
      rec.attempts += 1;
      rec.status = upd.status;
      rec.waMessageId = upd.waMessageId ?? rec.waMessageId;
      rec.lastError = upd.lastError;
      rec.lastAttemptAt = now;
      rec.updatedAt = now;
      touchedCampaigns.add(rec.campaignId);

      draft.messages.unshift({
        id: newId("msg"),
        waMessageId: upd.waMessageId,
        phone: rec.phone,
        direction: "outbound",
        type: "template",
        content: `[Retry #${rec.attempts}] Campaign message`,
        status: upd.status,
        sentByUserName: "Retry Worker",
        sentByRole: "automation",
        error: upd.lastError,
        campaignId: rec.campaignId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const cId of touchedCampaigns) {
      const campaign = draft.campaigns.find((c) => c.id === cId);
      if (!campaign) continue;
      const siblings = draft.campaignRecipients.filter(
        (r) => r.campaignId === cId
      );
      campaign.retryCount += 1;
      campaign.sentCount = siblings.filter((r) =>
        ["sent", "delivered", "read", "simulated"].includes(r.status)
      ).length;
      campaign.failedCount = siblings.filter((r) => r.status === "failed").length;
      campaign.status = campaign.failedCount > 0 ? "partial" : "completed";
      campaign.updatedAt = now;
    }
  });

  return { retried: updates.length, recovered, stillFailed };
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const result = await runFailedMessageRetries();
  return NextResponse.json({ success: true, ...result });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  let campaignId: string | undefined;
  try {
    const body = await req.json();
    campaignId = body?.campaignId;
  } catch {
    // optional body
  }

  const result = await runFailedMessageRetries(campaignId);
  return NextResponse.json({ success: true, ...result });
}
