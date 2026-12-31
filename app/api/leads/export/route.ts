import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { isWithin24HourWindow, readDb } from "@/lib/storage";

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "").replace(/\r?\n/g, " ");
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Batch-wise & filtered CSV export of CareerGyan leads.
 */
export async function GET(req: NextRequest) {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const sp = req.nextUrl.searchParams;
  const search = (sp.get("search") || "").trim().toLowerCase();
  const stage = sp.get("stage") || "all";
  const source = sp.get("source") || "all";
  const campaign = sp.get("campaign") || "all";
  const batchId = sp.get("batchId") || "all";
  const paymentStatus = sp.get("paymentStatus") || "all";

  const db = await readDb();
  let leads = db.leads;

  // Care role exports their assigned or unassigned queue unless filtering
  if (auth.user.role === "care") {
    leads = leads.filter(
      (l) => !l.assignedToUserId || l.assignedToUserId === auth.user.id
    );
  }

  if (stage !== "all") {
    leads = leads.filter((l) => l.stage === stage);
  }
  if (source !== "all") {
    leads = leads.filter((l) => l.source === source);
  }
  if (campaign !== "all") {
    leads = leads.filter((l) => (l.campaignName || "") === campaign);
  }
  if (batchId !== "all") {
    leads = leads.filter((l) => l.batchId === batchId);
  }
  if (paymentStatus !== "all") {
    leads = leads.filter((l) => l.paymentStatus === paymentStatus);
  }
  if (search) {
    leads = leads.filter((l) =>
      [
        l.name,
        l.phone,
        l.email,
        l.campaignName,
        l.adName,
        l.adAccountName,
        l.details,
        l.lastCallOutcome,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(search)
    );
  }

  const headers = [
    "Batch ID",
    "Lead ID",
    "Name",
    "Phone",
    "Email",
    "Source",
    "Ad Account",
    "Campaign",
    "Ad Name",
    "Interest",
    "Stage",
    "Payment Status",
    "Payment Amount (INR)",
    "Assigned Care Agent",
    "Last Call Outcome",
    "Scheduled Follow-up",
    "24h WhatsApp Window",
    "Latest Call Note",
    "Created At",
  ];

  const rows = leads.map((lead) => {
    const win = isWithin24HourWindow(lead.lastInboundAt);
    const latestNote = lead.callLogs[0]?.note || "";
    return [
      lead.batchId,
      lead.id,
      lead.name,
      `+${lead.phone}`,
      lead.email || "",
      lead.source,
      lead.adAccountName || "",
      lead.campaignName || "",
      lead.adName || "",
      lead.subInterest || lead.interest,
      lead.stage,
      lead.paymentStatus,
      lead.paymentAmountInr,
      lead.assignedToName || "Unassigned",
      lead.lastCallOutcome || "",
      lead.scheduledFollowUpAt || "",
      win.open ? `Open (${win.hoursRemaining}h left)` : "Closed (Template Only)",
      latestNote,
      lead.createdAt,
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  const csvContent = [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
  const filename = `careergyan-leads-${batchId !== "all" ? batchId : "export"}.csv`;

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
