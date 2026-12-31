import { NextResponse } from "next/server";
import {
  fetchWhatsAppTemplates,
  hasWhatsAppCredentials,
  WhatsAppTemplateInfo,
} from "@/lib/whatsapp";

const STARTER_TEMPLATES = [
  {
    name: "careergyan_lead_welcome",
    category: "UTILITY",
    language: "en_US",
    status: "APPROVED",
    description:
      "Flow 1: Immediate welcome message sent as soon as a lead is received from Meta Ads or WhatsApp.",
    sampleBody:
      "Hi {{1}}, thank you for connecting with CareerGyan! Our counsellor team has received your enquiry and will connect shortly.",
    defaultParams: ["{{name}}"],
  },
  {
    name: "careergyan_registration_payment_100",
    category: "UTILITY",
    language: "en_US",
    status: "APPROVED",
    description:
      "Flow 2: Immediate ₹100 priority registration payment link sent right after lead capture.",
    sampleBody:
      "Hi {{1}}, complete your CareerGyan Priority Counselling Registration (₹{{2}}) here: {{3}}",
    defaultParams: ["{{name}}", "100", "{{paymentLink}}"],
  },
  {
    name: "careergyan_post_call_thanks",
    category: "UTILITY",
    language: "en_US",
    status: "APPROVED",
    description:
      "Care Post-Call: Thank you message after finishing a phone call when the 24h WhatsApp window is closed.",
    sampleBody:
      "Hi {{1}}, thank you for speaking with CareerGyan! Please reply here anytime if you need help with admissions or counselling.",
    defaultParams: ["{{name}}"],
  },
  {
    name: "careergyan_schedule_followup",
    category: "UTILITY",
    language: "en_US",
    status: "APPROVED",
    description:
      "Care Post-Call: Confirm a scheduled follow-up counselling slot outside the 24h window.",
    sampleBody:
      "Hi {{1}}, your CareerGyan follow-up session is scheduled for {{2}}. Reply if you would like to reschedule.",
    defaultParams: ["{{name}}", "Tomorrow 4:00 PM"],
  },
  {
    name: "careergyan_counselling_invite",
    category: "MARKETING",
    language: "en_US",
    status: "APPROVED",
    description:
      "Campaign: Invite students & parents to book a 1-on-1 CareerGyan counselling session.",
    sampleBody:
      "Hi {{1}}, unsure which stream or college fits you best? Book your 1-on-1 CareerGyan counselling session today!",
    defaultParams: ["{{name}}"],
  },
  {
    name: "careergyan_study_abroad_intake",
    category: "MARKETING",
    language: "en_US",
    status: "APPROVED",
    description:
      "Campaign: Promote upcoming USA, UK, Canada, Australia & Germany admissions.",
    sampleBody:
      "Hi {{1}}, applications for the upcoming international intake are open! Get shortlisting & visa guidance with CareerGyan.",
    defaultParams: ["{{name}}"],
  },
];

export async function GET() {
  let metaTemplates: WhatsAppTemplateInfo[] = [];
  let metaError: string | null = null;

  if (hasWhatsAppCredentials() && process.env.WHATSAPP_BUSINESS_ACCOUNT_ID) {
    try {
      metaTemplates = await fetchWhatsAppTemplates();
    } catch (err) {
      metaError =
        err instanceof Error ? err.message : "Could not fetch Meta templates";
    }
  }

  return NextResponse.json({
    metaTemplates,
    metaError,
    starterTemplates: STARTER_TEMPLATES,
  });
}
