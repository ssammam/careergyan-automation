import {
  appendMessageLog,
  isWithin24HourWindow,
  LeadInterest,
  LeadRecord,
  LeadSource,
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

export interface TwoFlowExecutionResult {
  lead: LeadRecord;
  isNew: boolean;
  flow1Status: "sent" | "simulated" | "failed" | "skipped";
  flow2Status: "sent" | "simulated" | "failed" | "skipped";
  flow1Error?: string;
  flow2Error?: string;
}

function interpolateTemplateText(
  template: string,
  vars: { name: string; amount: number; link: string }
): string {
  return template
    .replaceAll("{{name}}", vars.name || "Student")
    .replaceAll("{{amount}}", String(vars.amount))
    .replaceAll("{{link}}", vars.link);
}

async function sendAutomatedMessage(input: {
  lead: LeadRecord;
  templateName: string;
  renderedBody: string;
  templateParams: string[];
}): Promise<{ status: "sent" | "simulated" | "failed"; waMessageId?: string; error?: string }> {
  const db = await readDb();
  const useSimulation = db.settings.simulationMode || !hasWhatsAppCredentials();
  const windowInfo = isWithin24HourWindow(input.lead.lastInboundAt);

  if (useSimulation) {
    const simId = `sim_flow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await appendMessageLog({
      waMessageId: simId,
      phone: input.lead.phone,
      direction: "outbound",
      type: windowInfo.open ? "text" : "template",
      content: windowInfo.open
        ? input.renderedBody
        : `[Template: ${input.templateName}] ${input.renderedBody}`,
      status: "simulated",
      sentByUserName: "2-Flow Automation",
      sentByRole: "automation",
    });
    return { status: "simulated", waMessageId: simId };
  }

  try {
    let res;
    if (windowInfo.open) {
      res = await sendWhatsAppText(input.lead.phone, input.renderedBody, true);
    } else {
      const components =
        input.templateParams.length > 0
          ? [
              {
                type: "body",
                parameters: input.templateParams.map((text) => ({
                  type: "text",
                  text,
                })),
              },
            ]
          : undefined;
      res = await sendWhatsAppTemplate(
        input.lead.phone,
        input.templateName,
        "en_US",
        components
      );
    }

    const waId = res.messages?.[0]?.id;
    await appendMessageLog({
      waMessageId: waId,
      phone: input.lead.phone,
      direction: "outbound",
      type: windowInfo.open ? "text" : "template",
      content: windowInfo.open
        ? input.renderedBody
        : `[Template: ${input.templateName}] ${input.renderedBody}`,
      status: "sent",
      sentByUserName: "2-Flow Automation",
      sentByRole: "automation",
    });

    return { status: "sent", waMessageId: waId };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Automation send failed";
    await appendMessageLog({
      phone: input.lead.phone,
      direction: "outbound",
      type: windowInfo.open ? "text" : "template",
      content: input.renderedBody,
      status: "failed",
      sentByUserName: "2-Flow Automation",
      sentByRole: "automation",
      error: errMsg,
    });
    return { status: "failed", error: errMsg };
  }
}

/**
 * Triggers the 2 immediate CareerGyan WhatsApp flows on lead receipt:
 * 1) Immediate welcome / enquiry confirmation message
 * 2) Rs. 100 registration payment link message
 */
export async function executeImmediateTwoFlows(
  leadId: string,
  options?: { skipFlow1?: boolean }
): Promise<{
  flow1Status: "sent" | "simulated" | "failed" | "skipped";
  flow2Status: "sent" | "simulated" | "failed" | "skipped";
  flow1Error?: string;
  flow2Error?: string;
}> {
  const db = await readDb();
  const lead = db.leads.find((l) => l.id === leadId);
  if (!lead || !lead.optedIn) {
    return { flow1Status: "skipped", flow2Status: "skipped" };
  }

  const settings = db.settings;
  let flow1Status: "sent" | "simulated" | "failed" | "skipped" = "skipped";
  let flow2Status: "sent" | "simulated" | "failed" | "skipped" = "skipped";
  let flow1Error: string | undefined;
  let flow2Error: string | undefined;

  if (settings.flow1Enabled && !options?.skipFlow1 && !lead.welcomeFlowSentAt) {
    const body1 = interpolateTemplateText(settings.flow1MessageText, {
      name: lead.name,
      amount: settings.flow2AmountInr,
      link: settings.flow2PaymentLink,
    });
    const res1 = await sendAutomatedMessage({
      lead,
      templateName: settings.flow1TemplateName,
      renderedBody: body1,
      templateParams: [lead.name || "Student"],
    });
    flow1Status = res1.status;
    flow1Error = res1.error;

    if (res1.status !== "failed") {
      await mutateDb((draft) => {
        const target = draft.leads.find((l) => l.id === leadId);
        if (target) {
          target.welcomeFlowSentAt = new Date().toISOString();
          target.updatedAt = new Date().toISOString();
        }
      });
    }
  }

  if (settings.flow2Enabled && !lead.paymentFlowSentAt) {
    const body2 = interpolateTemplateText(settings.flow2MessageText, {
      name: lead.name,
      amount: settings.flow2AmountInr,
      link: settings.flow2PaymentLink,
    });
    const res2 = await sendAutomatedMessage({
      lead,
      templateName: settings.flow2TemplateName,
      renderedBody: body2,
      templateParams: [
        lead.name || "Student",
        String(settings.flow2AmountInr),
        settings.flow2PaymentLink,
      ],
    });
    flow2Status = res2.status;
    flow2Error = res2.error;

    if (res2.status !== "failed") {
      await mutateDb((draft) => {
        const target = draft.leads.find((l) => l.id === leadId);
        if (target) {
          target.paymentFlowSentAt = new Date().toISOString();
          target.paymentStatus = "link_sent";
          target.paymentAmountInr = settings.flow2AmountInr;
          target.paymentLink = settings.flow2PaymentLink;
          if (target.stage === "new") {
            target.stage = "payment_pending";
          }
          target.updatedAt = new Date().toISOString();
        }
      });
    }
  }

  return { flow1Status, flow2Status, flow1Error, flow2Error };
}

/**
 * Ingest a lead from Meta Ads Manager, Marketing Webhooks, or Manual Entry,
 * and immediately run the 2 WhatsApp automation flows.
 */
export async function ingestLeadAndTriggerFlows(input: {
  phone: string;
  name?: string;
  email?: string;
  interest?: LeadInterest;
  subInterest?: string;
  details?: string;
  source: LeadSource;
  adAccountName?: string;
  campaignName?: string;
  adSetName?: string;
  adName?: string;
  formName?: string;
  batchId?: string;
  triggerFlows?: boolean;
}): Promise<TwoFlowExecutionResult> {
  const cleanPhone = formatPhoneNumber(input.phone);
  if (cleanPhone.length < 10) {
    throw new Error("Invalid phone number (minimum 10 digits required).");
  }

  const { lead, isNew } = await upsertLead({
    phone: cleanPhone,
    name: input.name,
    email: input.email,
    interest: input.interest,
    subInterest: input.subInterest,
    details: input.details,
    source: input.source,
    adAccountName: input.adAccountName,
    campaignName: input.campaignName,
    adSetName: input.adSetName,
    adName: input.adName,
    formName: input.formName,
    batchId: input.batchId,
  });

  if (input.triggerFlows === false) {
    return {
      lead,
      isNew,
      flow1Status: "skipped",
      flow2Status: "skipped",
    };
  }

  const flowRes = await executeImmediateTwoFlows(lead.id);
  const refreshedDb = await readDb();
  const refreshedLead =
    refreshedDb.leads.find((l) => l.id === lead.id) || lead;

  return {
    lead: refreshedLead,
    isNew,
    ...flowRes,
  };
}
