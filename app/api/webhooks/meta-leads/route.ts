import { NextRequest, NextResponse } from "next/server";
import { ingestLeadAndTriggerFlows } from "@/lib/lead-automation";
import { LeadInterest, mutateDb, recordWebhookEvent } from "@/lib/storage";

const META_LEADS_VERIFY_TOKEN =
  process.env.META_LEADS_VERIFY_TOKEN || "careergyan_meta_leads_2026";

/**
 * Meta Lead Ads Webhook Verification (GET)
 */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === META_LEADS_VERIFY_TOKEN) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return new NextResponse("Forbidden - Token Mismatch", { status: 403 });
}

interface MetaLeadgenChangeValue {
  leadgen_id?: string;
  form_id?: string;
  form_name?: string;
  ad_id?: string;
  ad_name?: string;
  adgroup_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  ad_account_name?: string;
  phone_number?: string;
  full_name?: string;
  email?: string;
  field_data?: Array<{ name?: string; values?: string[] }>;
}

function inferInterest(text: string): LeadInterest {
  const lower = text.toLowerCase();
  if (lower.includes("abroad") || lower.includes("overseas") || lower.includes("uk") || lower.includes("usa") || lower.includes("canada")) {
    return "study_abroad";
  }
  if (lower.includes("jee") || lower.includes("neet") || lower.includes("cet") || lower.includes("exam") || lower.includes("mba")) {
    return "courses_exams";
  }
  if (lower.includes("counsel") || lower.includes("career")) {
    return "career_counselling";
  }
  return "general";
}

async function fetchLeadgenDetailsFromGraph(leadgenId: string): Promise<Record<string, string>> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token || !leadgenId) return {};

  try {
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${leadgenId}?fields=field_data,ad_name,adset_name,campaign_name,form_id`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return {};
    const data = await res.json();
    const mapped: Record<string, string> = {};
    for (const item of data.field_data || []) {
      const key = String(item.name || "").toLowerCase();
      const val = Array.isArray(item.values) ? item.values[0] : "";
      if (key && val) mapped[key] = val;
    }
    if (data.ad_name) mapped.ad_name = data.ad_name;
    if (data.adset_name) mapped.adset_name = data.adset_name;
    if (data.campaign_name) mapped.campaign_name = data.campaign_name;
    return mapped;
  } catch {
    return {};
  }
}

/**
 * Meta Ads Manager Lead Ads Receiver (POST)
 * Supports both raw Meta `entry[].changes[].value` (leadgen) and flattened JSON
 * payloads from Ads Manager / Zapier / Pabbly / Make bridges.
 * Immediately executes Flow 1 (Welcome) and Flow 2 (₹100 Registration Link).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ingested: Array<{ phone: string; name: string; flow1: string; flow2: string }> = [];

    // Format A: Native Meta Leadgen Webhook payload
    if (Array.isArray(body.entry)) {
      for (const entry of body.entry) {
        for (const change of entry.changes || []) {
          if (change.field !== "leadgen") continue;
          const val: MetaLeadgenChangeValue = change.value || {};
          const graphFields = val.leadgen_id
            ? await fetchLeadgenDetailsFromGraph(val.leadgen_id)
            : {};

          const fieldMap: Record<string, string> = { ...graphFields };
          for (const f of val.field_data || []) {
            const key = String(f.name || "").toLowerCase();
            if (key && f.values?.[0]) fieldMap[key] = f.values[0];
          }

          const phone =
            val.phone_number ||
            fieldMap.phone_number ||
            fieldMap.phone ||
            fieldMap.mobile;
          const name =
            val.full_name || fieldMap.full_name || fieldMap.name || "Student";
          const email = val.email || fieldMap.email;
          const campaignName = val.campaign_name || fieldMap.campaign_name || "Meta Lead Ad";
          const adName = val.ad_name || fieldMap.ad_name;

          if (!phone) continue;

          const res = await ingestLeadAndTriggerFlows({
            phone,
            name,
            email,
            interest: inferInterest(`${campaignName} ${adName || ""} ${val.form_name || ""}`),
            source: "meta_ads",
            adAccountName: val.ad_account_name || "Meta Ads Manager",
            campaignName,
            adSetName: val.adset_name || fieldMap.adset_name,
            adName,
            formName: val.form_name || val.form_id,
          });

          ingested.push({
            phone: res.lead.phone,
            name: res.lead.name,
            flow1: res.flow1Status,
            flow2: res.flow2Status,
          });
        }
      }
    } else {
      // Format B: Direct / Bridge JSON payload from Ads Manager or Marketing form
      const phone = body.phone || body.phone_number || body.mobile;
      if (!phone) {
        return NextResponse.json(
          { error: "Missing phone / phone_number in lead payload" },
          { status: 400 }
        );
      }

      const campaignName = body.campaignName || body.campaign_name || "Meta Lead Ad";
      const adName = body.adName || body.ad_name;
      const res = await ingestLeadAndTriggerFlows({
        phone: String(phone),
        name: body.name || body.full_name || "Student",
        email: body.email,
        interest:
          body.interest ||
          inferInterest(`${campaignName} ${adName || ""} ${body.formName || ""}`),
        subInterest: body.subInterest,
        details: body.details,
        source: "meta_ads",
        adAccountName: body.adAccountName || body.ad_account_name || "Meta Ads Manager",
        campaignName,
        adSetName: body.adSetName || body.adset_name,
        adName,
        formName: body.formName || body.form_name,
        batchId: body.batchId,
      });

      ingested.push({
        phone: res.lead.phone,
        name: res.lead.name,
        flow1: res.flow1Status,
        flow2: res.flow2Status,
      });
    }

    await mutateDb((db) => {
      const hook = db.marketingWebhooks.find((w) => w.platform === "meta_ads");
      if (hook) {
        hook.totalLeadsReceived += ingested.length;
        hook.lastEventAt = new Date().toISOString();
      }
    });

    await recordWebhookEvent({
      source: "meta_ads",
      eventType: "leadgen",
      summary: `Ingested ${ingested.length} Meta Ads lead(s) and triggered 2-flow sequence.`,
      status: "processed",
    });

    return NextResponse.json({
      success: true,
      ingestedCount: ingested.length,
      ingested,
    });
  } catch (err) {
    await recordWebhookEvent({
      source: "meta_ads",
      eventType: "leadgen",
      summary: err instanceof Error ? err.message : "Failed to process Meta Ads lead",
      status: "failed",
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid Meta lead payload" },
      { status: 400 }
    );
  }
}
