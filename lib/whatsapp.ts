/**
 * Meta WhatsApp Cloud API Helper Library for CareerGyan
 * Adapted from VrewKriya's WhatsApp Cloud API integration.
 * Documentation: https://developers.facebook.com/docs/whatsapp/cloud-api/
 */

const WHATSAPP_API_VERSION = "v19.0";
const GRAPH_API_BASE = "https://graph.facebook.com";

export interface SendMessageResponse {
  messaging_product?: string;
  contacts?: Array<{ input: string; wa_id: string }>;
  messages?: Array<{ id: string }>;
  simulated?: boolean;
  error?: {
    message: string;
    type: string;
    code: number;
    fbtrace_id: string;
  };
}

export interface ListSection {
  title: string;
  rows: Array<{
    id: string;
    title: string;
    description?: string;
  }>;
}

export interface WhatsAppTemplateInfo {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components?: Array<Record<string, unknown>>;
}

/**
 * Check whether live Meta WhatsApp Cloud API credentials are configured.
 */
export function hasWhatsAppCredentials(): boolean {
  return Boolean(
    process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN
  );
}

/**
 * Get credentials from environment variables.
 */
function getWhatsAppCredentials() {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    throw new Error(
      "WhatsApp credentials (WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN) are missing from environment variables."
    );
  }

  return { phoneNumberId, accessToken };
}

/**
 * Format phone number: remove +, spaces, hyphens, parentheses.
 * Automatically prefixes 91 for 10-digit Indian mobile numbers.
 */
export function formatPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  return digits;
}

async function postWhatsAppPayload(
  payload: Record<string, unknown>,
  label: string
): Promise<SendMessageResponse> {
  const { phoneNumberId, accessToken } = getWhatsAppCredentials();
  const url = `${GRAPH_API_BASE}/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data: SendMessageResponse = await res.json();
  if (data.error) {
    console.error(`WhatsApp API Error (${label}):`, data.error);
    throw new Error(data.error.message || `Failed in ${label}`);
  }

  return data;
}

/**
 * Send a plain text WhatsApp message.
 */
export async function sendWhatsAppText(
  to: string,
  text: string,
  previewUrl: boolean = false
): Promise<SendMessageResponse> {
  const cleanTo = formatPhoneNumber(to);
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "text",
      text: {
        preview_url: previewUrl,
        body: text,
      },
    },
    "sendWhatsAppText"
  );
}

/**
 * Send an approved Meta WhatsApp Template message.
 */
export async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  languageCode: string = "en_US",
  components?: Array<Record<string, unknown>>
): Promise<SendMessageResponse> {
  const cleanTo = formatPhoneNumber(to);
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "template",
      template: {
        name: templateName,
        language: {
          code: languageCode,
        },
        ...(components && components.length > 0 ? { components } : {}),
      },
    },
    "sendWhatsAppTemplate"
  );
}

/**
 * Send interactive quick-reply button message (up to 3 buttons, max 20 chars each).
 */
export async function sendWhatsAppButtons(
  to: string,
  bodyText: string,
  buttons: Array<{ id: string; title: string }>,
  headerText?: string,
  footerText?: string
): Promise<SendMessageResponse> {
  const cleanTo = formatPhoneNumber(to);
  const formattedButtons = buttons.slice(0, 3).map((btn) => ({
    type: "reply",
    reply: {
      id: btn.id,
      title: btn.title.slice(0, 20),
    },
  }));

  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "interactive",
      interactive: {
        type: "button",
        ...(headerText ? { header: { type: "text", text: headerText } } : {}),
        body: { text: bodyText },
        ...(footerText ? { footer: { text: footerText } } : {}),
        action: {
          buttons: formattedButtons,
        },
      },
    },
    "sendWhatsAppButtons"
  );
}

/**
 * Send interactive list message (up to 10 rows across sections).
 */
export async function sendWhatsAppList(
  to: string,
  bodyText: string,
  buttonText: string,
  sections: ListSection[],
  headerText?: string,
  footerText?: string
): Promise<SendMessageResponse> {
  const cleanTo = formatPhoneNumber(to);
  const normalizedSections = sections.slice(0, 10).map((section) => ({
    title: section.title.slice(0, 24),
    rows: section.rows.slice(0, 10).map((row) => ({
      id: row.id.slice(0, 200),
      title: row.title.slice(0, 24),
      ...(row.description ? { description: row.description.slice(0, 72) } : {}),
    })),
  }));

  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "interactive",
      interactive: {
        type: "list",
        ...(headerText ? { header: { type: "text", text: headerText } } : {}),
        body: { text: bodyText },
        ...(footerText ? { footer: { text: footerText } } : {}),
        action: {
          button: buttonText.slice(0, 20),
          sections: normalizedSections,
        },
      },
    },
    "sendWhatsAppList"
  );
}

/**
 * Send an image, document, or video message via URL.
 */
export async function sendWhatsAppMedia(
  to: string,
  mediaType: "image" | "document" | "video",
  mediaUrl: string,
  caption?: string
): Promise<SendMessageResponse> {
  const cleanTo = formatPhoneNumber(to);
  const mediaObject: Record<string, string> = { link: mediaUrl };
  if (caption) {
    mediaObject.caption = caption;
  }

  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: mediaType,
      [mediaType]: mediaObject,
    },
    "sendWhatsAppMedia"
  );
}

/**
 * Send a native inside-WhatsApp Flow form (radio buttons, inputs, date picker).
 */
export async function sendWhatsAppFlow(
  to: string,
  options: {
    flowId: string;
    bodyText: string;
    flowCta?: string;
    headerText?: string;
    footerText?: string;
    screenId?: string;
    flowToken?: string;
    mode?: "draft" | "published";
  }
): Promise<SendMessageResponse> {
  const cleanTo = formatPhoneNumber(to);
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: cleanTo,
      type: "interactive",
      interactive: {
        type: "flow",
        ...(options.headerText
          ? { header: { type: "text", text: options.headerText } }
          : {}),
        body: { text: options.bodyText },
        ...(options.footerText
          ? { footer: { text: options.footerText } }
          : {}),
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_token: options.flowToken || `cg_${Date.now()}`,
            flow_id: options.flowId,
            flow_cta: (options.flowCta || "Open Form").slice(0, 20),
            flow_action: "navigate",
            mode: options.mode || "published",
            flow_action_payload: {
              screen: options.screenId || "BOOK_CALL",
            },
          },
        },
      },
    },
    "sendWhatsAppFlow"
  );
}

/**
 * Mark an incoming message as read.
 */
export async function markWhatsAppAsRead(messageId: string): Promise<boolean> {
  try {
    if (!hasWhatsAppCredentials()) return false;
    await postWhatsAppPayload(
      {
        messaging_product: "whatsapp",
        status: "read",
        message_id: messageId,
      },
      "markWhatsAppAsRead"
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetch approved templates from the configured WhatsApp Business Account.
 */
export async function fetchWhatsAppTemplates(): Promise<WhatsAppTemplateInfo[]> {
  const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!wabaId || !accessToken) {
    return [];
  }

  const url = `${GRAPH_API_BASE}/${WHATSAPP_API_VERSION}/${wabaId}/message_templates?limit=50`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || "Failed to fetch Meta templates");
  }

  return Array.isArray(data.data) ? data.data : [];
}
