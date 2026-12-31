import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import {
  CampaignRecipientRecord,
  CampaignRecord,
  mutateDb,
  newId,
  readDb,
} from "@/lib/storage";
import {
  formatPhoneNumber,
  hasWhatsAppCredentials,
  sendWhatsAppTemplate,
} from "@/lib/whatsapp";

const createCampaignSchema = z.object({
  name: z.string().min(2),
  templateName: z.string().min(1),
  languageCode: z.string().default("en_US"),
  bodyParams: z.array(z.string()).default([]),
  recipients: z
    .array(
      z.object({
        phone: z.string().min(8),
        name: z.string().optional(),
      })
    )
    .min(1)
    .max(500),
});

export async function GET() {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = await readDb();
  return NextResponse.json({
    campaigns: db.campaigns,
    campaignRecipients: db.campaignRecipients,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const parsed = createCampaignSchema.parse(body);

    const dbSnapshot = await readDb();
    const uniqueMap = new Map<string, { phone: string; name: string }>();

    for (const r of parsed.recipients) {
      const cleanPhone = formatPhoneNumber(r.phone);
      if (cleanPhone.length < 10) continue;
      if (!uniqueMap.has(cleanPhone)) {
        uniqueMap.set(cleanPhone, {
          phone: cleanPhone,
          name: r.name?.trim() || "Student",
        });
      }
    }

    const recipients = Array.from(uniqueMap.values());
    if (recipients.length === 0) {
      return NextResponse.json(
        { error: "No valid recipient phone numbers provided" },
        { status: 400 }
      );
    }

    const estimatedCost =
      recipients.length * dbSnapshot.settings.costPerMessageInr;
    if (dbSnapshot.settings.walletBalanceInr < estimatedCost) {
      return NextResponse.json(
        {
          error: `Insufficient wallet balance (₹${dbSnapshot.settings.walletBalanceInr.toFixed(
            2
          )} available, ₹${estimatedCost.toFixed(2)} needed). Top up your wallet first.`,
        },
        { status: 400 }
      );
    }

    const useSimulation =
      dbSnapshot.settings.simulationMode || !hasWhatsAppCredentials();

    const campaignId = newId("camp");
    const now = new Date().toISOString();

    const components =
      parsed.bodyParams.length > 0
        ? [
            {
              type: "body",
              parameters: parsed.bodyParams.map((text) => ({
                type: "text",
                text,
              })),
            },
          ]
        : undefined;

    const recipientRecords: CampaignRecipientRecord[] = [];
    let sentCount = 0;
    let failedCount = 0;
    let chargedCount = 0;

    for (const recipient of recipients) {
      const recId = newId("rec");
      const attemptTime = new Date().toISOString();

      if (useSimulation) {
        const simId = `sim_camp_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        recipientRecords.push({
          id: recId,
          campaignId,
          phone: recipient.phone,
          name: recipient.name,
          waMessageId: simId,
          status: "simulated",
          attempts: 1,
          lastAttemptAt: attemptTime,
          updatedAt: attemptTime,
        });
        sentCount += 1;
        chargedCount += 1;
        continue;
      }

      try {
        const res = await sendWhatsAppTemplate(
          recipient.phone,
          parsed.templateName,
          parsed.languageCode,
          components
        );
        const waId = res.messages?.[0]?.id;
        recipientRecords.push({
          id: recId,
          campaignId,
          phone: recipient.phone,
          name: recipient.name,
          waMessageId: waId,
          status: "sent",
          attempts: 1,
          lastAttemptAt: attemptTime,
          updatedAt: attemptTime,
        });
        sentCount += 1;
        chargedCount += 1;
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : "Failed to send template";
        recipientRecords.push({
          id: recId,
          campaignId,
          phone: recipient.phone,
          name: recipient.name,
          status: "failed",
          attempts: 1,
          lastError: errMsg,
          lastAttemptAt: attemptTime,
          updatedAt: attemptTime,
        });
        failedCount += 1;
      }
    }

    const campaign: CampaignRecord = {
      id: campaignId,
      name: parsed.name,
      templateName: parsed.templateName,
      languageCode: parsed.languageCode,
      bodyParams: parsed.bodyParams,
      status: failedCount > 0 ? "partial" : "completed",
      totalRecipients: recipients.length,
      sentCount,
      deliveredCount: 0,
      readCount: 0,
      failedCount,
      retryCount: 0,
      createdAt: now,
      updatedAt: new Date().toISOString(),
    };

    await mutateDb((db) => {
      db.campaigns.unshift(campaign);
      db.campaignRecipients.unshift(...recipientRecords);

      const cost = chargedCount * db.settings.costPerMessageInr;
      db.settings.walletBalanceInr = Math.max(
        0,
        Number((db.settings.walletBalanceInr - cost).toFixed(2))
      );

      for (const rec of recipientRecords) {
        db.messages.unshift({
          id: newId("msg"),
          waMessageId: rec.waMessageId,
          phone: rec.phone,
          direction: "outbound",
          type: "template",
          content: `[Campaign: ${parsed.name}] Template "${parsed.templateName}"`,
          status: rec.status === "pending" ? "queued" : rec.status,
          sentByUserName: auth.user.name,
          sentByRole: auth.user.role,
          error: rec.lastError,
          campaignId,
          createdAt: rec.updatedAt,
          updatedAt: rec.updatedAt,
        });
      }
    });

    // Notify active outbound marketing webhooks of campaign launch
    const hooks = dbSnapshot.marketingWebhooks.filter(
      (w) => w.active && w.outboundStatusWebhookUrl
    );
    await Promise.all(
      hooks.map((hook) =>
        fetch(hook.outboundStatusWebhookUrl!, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            event: "campaign.launched",
            campaign,
          }),
        }).catch(() => {})
      )
    );

    return NextResponse.json({
      success: true,
      simulated: useSimulation,
      campaign,
      recipients: recipientRecords,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run campaign" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing campaign id" }, { status: 400 });
  }

  const deleted = await mutateDb((db) => {
    const exists = db.campaigns.some((c) => c.id === id);
    if (!exists) return false;
    db.campaigns = db.campaigns.filter((c) => c.id !== id);
    db.campaignRecipients = db.campaignRecipients.filter(
      (r) => r.campaignId !== id
    );
    return true;
  });

  if (!deleted) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
