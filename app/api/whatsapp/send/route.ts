import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import {
  appendMessageLog,
  isWithin24HourWindow,
  mutateDb,
  readDb,
  upsertLead,
} from "@/lib/storage";
import {
  formatPhoneNumber,
  hasWhatsAppCredentials,
  sendWhatsAppTemplate,
  sendWhatsAppText,
} from "@/lib/whatsapp";

const sendSchema = z.object({
  phone: z.string().min(8),
  text: z.string().optional(),
  templateName: z.string().optional(),
  languageCode: z.string().default("en_US"),
  bodyParams: z.array(z.string()).default([]),
  name: z.string().optional(),
  markPostCallType: z
    .enum(["thanks", "schedule", "payment_100", "custom"])
    .optional(),
});

/**
 * Smart WhatsApp sender for Admin, Manager, and Care roles:
 * - If lead is within the 24-hour customer service window (from lastInboundAt),
 *   free-form text goes normally (or template if explicitly requested).
 * - If >24 hours (or no prior inbound WhatsApp reply), free-form text is blocked
 *   and an approved Meta WhatsApp template is required.
 */
export async function POST(req: NextRequest) {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const parsed = sendSchema.parse(await req.json());
    const phone = formatPhoneNumber(parsed.phone);
    const db = await readDb();

    const { lead } = await upsertLead({ phone, name: parsed.name });
    const windowInfo = isWithin24HourWindow(lead.lastInboundAt);
    const useSimulation =
      db.settings.simulationMode || !hasWhatsAppCredentials();

    // Enforce 24h WhatsApp policy
    if (!windowInfo.open && !parsed.templateName) {
      return NextResponse.json(
        {
          error:
            "24-hour WhatsApp reply window is closed for this lead. Select an approved Meta template to send.",
          requiresTemplate: true,
        },
        { status: 400 }
      );
    }

    const sendAsTemplate = Boolean(parsed.templateName) && (!windowInfo.open || !parsed.text?.trim());
    const displayContent = sendAsTemplate
      ? `[Template: ${parsed.templateName}] ${parsed.text?.trim() || parsed.bodyParams.join(" | ")}`
      : parsed.text?.trim() || "";

    if (!displayContent) {
      return NextResponse.json(
        { error: "Message text or template selection is required." },
        { status: 400 }
      );
    }

    let waMessageId: string | undefined;
    let status: "sent" | "simulated" = "sent";

    if (useSimulation) {
      waMessageId = `sim_care_${Date.now()}`;
      status = "simulated";
    } else if (sendAsTemplate && parsed.templateName) {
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
      const res = await sendWhatsAppTemplate(
        phone,
        parsed.templateName,
        parsed.languageCode,
        components
      );
      waMessageId = res.messages?.[0]?.id;
    } else {
      const res = await sendWhatsAppText(phone, displayContent, true);
      waMessageId = res.messages?.[0]?.id;
    }

    const log = await appendMessageLog({
      waMessageId,
      phone,
      direction: "outbound",
      type: sendAsTemplate ? "template" : "text",
      content: displayContent,
      status,
      sentByUserName: auth.user.name,
      sentByRole: auth.user.role,
    });

    // Update payment status if payment_100 link was sent
    if (parsed.markPostCallType === "payment_100") {
      await mutateDb((draft) => {
        const target = draft.leads.find((l) => l.phone === phone);
        if (target) {
          target.paymentFlowSentAt = new Date().toISOString();
          if (target.paymentStatus === "not_sent") {
            target.paymentStatus = "link_sent";
          }
          target.updatedAt = new Date().toISOString();
        }
      });
    }

    return NextResponse.json({
      success: true,
      simulated: useSimulation,
      windowOpen: windowInfo.open,
      hoursRemaining: windowInfo.hoursRemaining,
      usedTemplate: sendAsTemplate,
      message: log,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send message" },
      { status: 400 }
    );
  }
}
