import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { ingestLeadAndTriggerFlows } from "@/lib/lead-automation";
import { mutateDb, newId, readDb } from "@/lib/storage";
import { formatPhoneNumber } from "@/lib/whatsapp";

const leadInputSchema = z.object({
  phone: z.string().min(8),
  name: z.string().min(1).default("Student"),
  email: z.string().optional(),
  interest: z
    .enum([
      "career_counselling",
      "study_abroad",
      "courses_exams",
      "book_call",
      "general",
    ])
    .default("general"),
  subInterest: z.string().optional(),
  details: z.string().optional(),
  source: z
    .enum([
      "whatsapp_inbound",
      "meta_ads",
      "marketing_webhook",
      "manual",
      "csv_import",
    ])
    .default("manual"),
  adAccountName: z.string().optional(),
  campaignName: z.string().optional(),
  adSetName: z.string().optional(),
  adName: z.string().optional(),
  formName: z.string().optional(),
  batchId: z.string().optional(),
  optedIn: z.boolean().default(true),
  triggerTwoFlows: z.boolean().default(true),
});

const bulkImportSchema = z.object({
  leads: z.array(leadInputSchema).min(1).max(500),
  batchId: z.string().optional(),
  triggerTwoFlows: z.boolean().default(false),
});

const patchLeadSchema = z.object({
  id: z.string(),
  stage: z
    .enum([
      "new",
      "contacted",
      "call_completed",
      "follow_up_scheduled",
      "payment_pending",
      "registered_100",
      "booked",
      "not_interested",
      "awaiting_name",
      "awaiting_details",
    ])
    .optional(),
  paymentStatus: z.enum(["not_sent", "link_sent", "paid"]).optional(),
  optedIn: z.boolean().optional(),
  details: z.string().optional(),
  name: z.string().optional(),
  assignedToUserId: z.string().optional(),
  callLog: z
    .object({
      outcome: z.string().min(1),
      note: z.string().min(1),
      scheduledFollowUpAt: z.string().optional(),
    })
    .optional(),
});

export async function GET() {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = await readDb();
  const leads =
    auth.user.role === "care"
      ? db.leads.filter(
          (l) => !l.assignedToUserId || l.assignedToUserId === auth.user.id
        )
      : db.leads;

  return NextResponse.json({ leads });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();

    if (Array.isArray(body.leads)) {
      const parsed = bulkImportSchema.parse(body);
      const batchId = parsed.batchId || `batch_${new Date().toISOString().slice(0, 10)}`;
      let added = 0;
      let updated = 0;

      for (const item of parsed.leads) {
        const cleanPhone = formatPhoneNumber(item.phone);
        if (cleanPhone.length < 10) continue;
        const res = await ingestLeadAndTriggerFlows({
          ...item,
          phone: cleanPhone,
          source: "csv_import",
          batchId,
          triggerFlows: parsed.triggerTwoFlows,
        });
        if (res.isNew) added += 1;
        else updated += 1;
      }

      return NextResponse.json({ success: true, added, updated, batchId });
    }

    const single = leadInputSchema.parse(body);
    const res = await ingestLeadAndTriggerFlows({
      ...single,
      triggerFlows: single.triggerTwoFlows,
    });

    return NextResponse.json({
      success: true,
      added: res.isNew ? 1 : 0,
      updated: res.isNew ? 0 : 1,
      lead: res.lead,
      flow1Status: res.flow1Status,
      flow2Status: res.flow2Status,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid lead payload" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const parsed = patchLeadSchema.parse(await req.json());

    const updated = await mutateDb((db) => {
      const lead = db.leads.find((l) => l.id === parsed.id);
      if (!lead) return null;

      if (parsed.stage) lead.stage = parsed.stage;
      if (parsed.paymentStatus) {
        lead.paymentStatus = parsed.paymentStatus;
        if (parsed.paymentStatus === "paid" && lead.stage !== "booked") {
          lead.stage = "registered_100";
        }
      }
      if (parsed.optedIn !== undefined) lead.optedIn = parsed.optedIn;
      if (parsed.details !== undefined) lead.details = parsed.details;
      if (parsed.name !== undefined) lead.name = parsed.name;

      if (parsed.assignedToUserId !== undefined) {
        if (parsed.assignedToUserId === "") {
          lead.assignedToUserId = undefined;
          lead.assignedToName = undefined;
        } else {
          const assignee = db.users.find((u) => u.id === parsed.assignedToUserId);
          if (assignee) {
            lead.assignedToUserId = assignee.id;
            lead.assignedToName = assignee.name;
          }
        }
      }

      if (parsed.callLog) {
        const entry = {
          id: newId("call"),
          authorId: auth.user.id,
          authorName: auth.user.name,
          authorRole: auth.user.role,
          outcome: parsed.callLog.outcome,
          note: parsed.callLog.note,
          scheduledFollowUpAt: parsed.callLog.scheduledFollowUpAt || undefined,
          createdAt: new Date().toISOString(),
        };
        lead.callLogs.unshift(entry);
        lead.lastCallOutcome = parsed.callLog.outcome;
        if (parsed.callLog.scheduledFollowUpAt) {
          lead.scheduledFollowUpAt = parsed.callLog.scheduledFollowUpAt;
          if (!parsed.stage) lead.stage = "follow_up_scheduled";
        } else if (!parsed.stage && lead.stage === "new") {
          lead.stage = "call_completed";
        }
      }

      lead.updatedAt = new Date().toISOString();
      return lead;
    });

    if (!updated) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    return NextResponse.json({ lead: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid update" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing lead id" }, { status: 400 });
  }

  const deleted = await mutateDb((db) => {
    const idx = db.leads.findIndex((l) => l.id === id);
    if (idx === -1) return false;
    db.leads.splice(idx, 1);
    return true;
  });

  if (!deleted) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
