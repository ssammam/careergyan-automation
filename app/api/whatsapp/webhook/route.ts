import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { processCareerGyanMessage } from "@/lib/careergyan-flows";
import { applyWebhookStatusUpdate } from "@/lib/storage";

const VERIFY_TOKEN =
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ||
  "careergyan_whatsapp_verify_token_2026";

const APP_SECRET = process.env.WHATSAPP_APP_SECRET || "";

function verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
  if (!APP_SECRET) return true;
  if (!signature) return false;

  try {
    const expected = createHmac("sha256", APP_SECRET)
      .update(rawBody, "utf8")
      .digest("hex");

    const expectedBuf = Buffer.from(`sha256=${expected}`, "utf8");
    const receivedBuf = Buffer.from(signature, "utf8");

    if (expectedBuf.length !== receivedBuf.length) return false;
    return timingSafeEqual(expectedBuf, receivedBuf);
  } catch (err) {
    console.error("WhatsApp webhook signature error:", err);
    return false;
  }
}

interface WebhookContact {
  profile?: { name?: string };
  wa_id?: string;
}

interface WebhookMessage {
  from?: string;
  id?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
    nfm_reply?: { response_json?: string; body?: string; name?: string };
  };
  button?: { payload?: string; text?: string };
}

interface WebhookStatus {
  id?: string;
  status?: string;
  errors?: Array<{ code?: number; title?: string; message?: string }>;
}

/**
 * Webhook verification endpoint for Meta WhatsApp Cloud API.
 */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return new NextResponse("Forbidden - Token Mismatch", { status: 403 });
}

/**
 * Main webhook receiver for incoming messages and delivery status updates.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");

  if (!verifyWebhookSignature(rawBody, signature)) {
    return new NextResponse("Invalid Signature", { status: 401 });
  }

  let body: {
    object?: string;
    entry?: Array<{
      changes?: Array<{
        field?: string;
        value?: {
          contacts?: WebhookContact[];
          messages?: WebhookMessage[];
          statuses?: WebhookStatus[];
        };
      }>;
    }>;
  };

  try {
    body = JSON.parse(rawBody);
  } catch {
    return new NextResponse("Bad Request", { status: 400 });
  }

  if (body.object !== "whatsapp_business_account") {
    return NextResponse.json({ status: "ignored_not_whatsapp" });
  }

  try {
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== "messages") continue;
        const value = change.value;
        const contacts = value?.contacts || [];
        const messages = value?.messages || [];
        const statuses = value?.statuses || [];

        for (const statusEvent of statuses) {
          if (!statusEvent.id || !statusEvent.status) continue;
          if (
            statusEvent.status === "sent" ||
            statusEvent.status === "delivered" ||
            statusEvent.status === "read" ||
            statusEvent.status === "failed"
          ) {
            const firstErr = statusEvent.errors?.[0];
            const errText = firstErr
              ? `${firstErr.title || "Error"}${firstErr.message ? `: ${firstErr.message}` : ""}`
              : undefined;

            await applyWebhookStatusUpdate({
              waMessageId: statusEvent.id,
              status: statusEvent.status,
              error: errText,
            }).catch((err) =>
              console.error("Failed to update WhatsApp status:", err)
            );
          }
        }

        for (const message of messages) {
          if (!message.from) continue;

          let incomingText = "";
          let buttonPayload = "";
          let flowData: Record<string, unknown> | undefined;

          if (message.type === "text") {
            incomingText = (message.text?.body || "").trim();
          } else if (message.type === "interactive") {
            if (message.interactive?.type === "button_reply") {
              buttonPayload = message.interactive.button_reply?.id || "";
              incomingText = message.interactive.button_reply?.title || "";
            } else if (message.interactive?.type === "list_reply") {
              buttonPayload = message.interactive.list_reply?.id || "";
              incomingText = message.interactive.list_reply?.title || "";
            } else if (message.interactive?.type === "nfm_reply") {
              const rawJson = message.interactive.nfm_reply?.response_json;
              if (rawJson) {
                try {
                  flowData = JSON.parse(rawJson) as Record<string, unknown>;
                } catch {
                  // leave undefined if malformed
                }
              }
              buttonPayload = "CG_FLOW_SUBMIT";
              incomingText = "Flow Form Submitted";
            }
          } else if (message.type === "button") {
            buttonPayload = message.button?.payload || message.button?.text || "";
            incomingText = buttonPayload;
          }

          const contactInfo = contacts.find((c) => c.wa_id === message.from);

          await processCareerGyanMessage({
            from: message.from,
            incomingText,
            buttonPayload,
            flowData,
            profileName: contactInfo?.profile?.name,
            messageId: message.id,
          }).catch((err) =>
            console.error("Error handling CareerGyan WhatsApp message:", err)
          );
        }
      }
    }
  } catch (err) {
    console.error("CareerGyan WhatsApp Webhook exception:", err);
  }

  return NextResponse.json({ status: "EVENT_RECEIVED" }, { status: 200 });
}
