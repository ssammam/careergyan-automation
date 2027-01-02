import {
  formatPhoneNumber,
  hasWhatsAppCredentials,
  ListSection,
  markWhatsAppAsRead,
  sendWhatsAppButtons,
  sendWhatsAppFlow,
  sendWhatsAppList,
  sendWhatsAppText,
} from "@/lib/whatsapp";
import {
  appendMessageLog,
  LeadInterest,
  mutateDb,
  readDb,
  upsertLead,
} from "@/lib/storage";
import { executeImmediateTwoFlows } from "@/lib/lead-automation";

export interface OutboundPreview {
  kind: "text" | "buttons" | "list";
  header?: string;
  body: string;
  footer?: string;
  buttons?: Array<{ id: string; title: string }>;
  listButtonText?: string;
  sections?: ListSection[];
  status: "sent" | "simulated" | "failed";
  waMessageId?: string;
  error?: string;
}

export interface FlowExecutionResult {
  handled: boolean;
  reason: string;
  phone: string;
  replies: OutboundPreview[];
}

function getBrandUrls() {
  return {
    website: process.env.CAREERGYAN_WEBSITE_URL || "https://www.careergyan.in",
    studyAbroad:
      process.env.CAREERGYAN_STUDY_ABROAD_URL || "https://www.careergyan.co",
    booking:
      process.env.CAREERGYAN_BOOKING_URL || "https://www.careergyan.in/#contact",
    counsellorPhone:
      process.env.CAREERGYAN_COUNSELLOR_PHONE || "+91 96868 98888",
  };
}

export function isGreetingMessage(text: string): boolean {
  if (!text) return false;
  const clean = text.trim().toLowerCase();
  const greetingRegex =
    /^(hi+|hlo+|hlw+|hey+|hello+|namaste|namaskar(am)?|vanakkam|pranam|hola|good\s*(morning|afternoon|evening|day)|gm|ge|start|menu|help|info|yo)\b/i;
  return greetingRegex.test(clean);
}

// Reusable non-Job Country List (exact 11 options: 9 + "More Countries" on Page 1, Slovakia/Czech + Others on Page 2)
// Meta WhatsApp List Messages allow max 10 rows per list and max 24 chars per row title.
const COUNTRY_LIST_MAP: Record<string, string> = {
  USA_CAN: "USA / Canada",
  AUS_NZ: "Australia / New Zealand",
  GER: "Germany",
  UK_IRE: "UK / Ireland",
  ITALY: "Italy",
  SPAIN: "Spain",
  FRANCE: "France",
  BALTIC: "Latvia / Lithuania",
  POLAND: "Poland",
  SLOV_CZ: "Slovakia / Czech Republic",
  OTHER: "Others",
};

type CountryPrefix = "CG_LOAN_CTY_" | "CG_CC_CTY_" | "CG_ABROAD_CTY_";

function buildCountrySections(prefix: CountryPrefix): ListSection[] {
  return [
    {
      title: "Popular Destinations",
      rows: [
        { id: `${prefix}USA_CAN`, title: "USA / Canada" },
        { id: `${prefix}AUS_NZ`, title: "Australia / New Zealand" },
        { id: `${prefix}GER`, title: "Germany" },
        { id: `${prefix}UK_IRE`, title: "UK / Ireland" },
        { id: `${prefix}ITALY`, title: "Italy" },
        { id: `${prefix}SPAIN`, title: "Spain" },
        { id: `${prefix}FRANCE`, title: "France" },
        { id: `${prefix}BALTIC`, title: "Latvia / Lithuania" },
        { id: `${prefix}POLAND`, title: "Poland" },
        { id: `${prefix}MORE`, title: "Slovakia / Czech / Other" },
      ],
    },
  ];
}

function appendDetail(existing: string | undefined, part: string): string {
  const clean = (existing || "").trim();
  return clean ? `${clean} | ${part}` : part;
}

async function dispatchReply(
  to: string,
  preview: Omit<OutboundPreview, "status" | "waMessageId" | "error">,
  shouldSimulate: boolean
): Promise<OutboundPreview> {
  if (shouldSimulate) {
    const simId = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await appendMessageLog({
      waMessageId: simId,
      phone: to,
      direction: "outbound",
      type: preview.kind === "text" ? "text" : "interactive",
      content: preview.body,
      status: "simulated",
      sentByUserName: "WhatsApp Bot",
      sentByRole: "automation",
    });
    return { ...preview, status: "simulated", waMessageId: simId };
  }

  try {
    let response;
    if (preview.kind === "buttons" && preview.buttons) {
      response = await sendWhatsAppButtons(
        to,
        preview.body,
        preview.buttons,
        preview.header,
        preview.footer
      );
    } else if (preview.kind === "list" && preview.sections) {
      response = await sendWhatsAppList(
        to,
        preview.body,
        preview.listButtonText || "View Options",
        preview.sections,
        preview.header,
        preview.footer
      );
    } else {
      response = await sendWhatsAppText(to, preview.body, true);
    }

    const waId = response.messages?.[0]?.id;
    void appendMessageLog({
      waMessageId: waId,
      phone: to,
      direction: "outbound",
      type: preview.kind === "text" ? "text" : "interactive",
      content: preview.body,
      status: "sent",
      sentByUserName: "WhatsApp Bot",
      sentByRole: "automation",
    }).catch(() => {});

    return { ...preview, status: "sent", waMessageId: waId };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Failed to send message";
    void appendMessageLog({
      phone: to,
      direction: "outbound",
      type: preview.kind === "text" ? "text" : "interactive",
      content: preview.body,
      status: "failed",
      sentByUserName: "WhatsApp Bot",
      sentByRole: "automation",
      error: errorMsg,
    }).catch(() => {});
    return { ...preview, status: "failed", error: errorMsg };
  }
}

export async function processCareerGyanMessage(input: {
  from: string;
  incomingText: string;
  buttonPayload?: string;
  flowData?: Record<string, unknown>;
  profileName?: string;
  messageId?: string;
  simulateOnly?: boolean;
}): Promise<FlowExecutionResult> {
  const phone = formatPhoneNumber(input.from);
  const incomingText = (input.incomingText || "").trim();
  const buttonPayload = (input.buttonPayload || "").trim();
  const profileName = input.profileName?.trim() || "Student";
  const simulateOnly = Boolean(input.simulateOnly);
  const urls = getBrandUrls();
  const nowIso = new Date().toISOString();

  if (!phone) {
    return { handled: false, reason: "Missing phone number", phone: "", replies: [] };
  }

  // Non-blocking read receipt so it never slows down the bot reply
  if (input.messageId && !simulateOnly) {
    void markWhatsAppAsRead(input.messageId).catch(() => {});
  }

  // Single DB read per request for low latency
  const db = await readDb();
  const existingLead = db.leads.find((l) => l.phone === phone);
  const isNew = !existingLead;
  const shouldSimulate =
    simulateOnly || db.settings.simulationMode || !hasWhatsAppCredentials();

  const inboundLogPromise = appendMessageLog({
    waMessageId: input.messageId,
    phone,
    direction: "inbound",
    type: buttonPayload ? "interactive" : "text",
    content: buttonPayload ? `${incomingText} [${buttonPayload}]` : incomingText,
    status: "delivered",
  }).catch(() => {});

  const leadEnsurePromise = upsertLead({
    phone,
    name: profileName,
    lastInboundAt: nowIso,
    source: "whatsapp_inbound",
  }).catch(() => ({ lead: existingLead!, isNew }));

  const currentLead = existingLead || {
    id: "",
    phone,
    name: profileName,
    interest: "general" as LeadInterest,
    subInterest: undefined,
    details: undefined,
    stage: "new" as const,
    source: "whatsapp_inbound" as const,
    batchId: nowIso.slice(0, 10),
    callLogs: [],
    lastInboundAt: nowIso,
    lastMessageAt: nowIso,
    paymentStatus: "not_sent" as const,
    paymentAmountInr: db.settings.flow2AmountInr || 100,
    optedIn: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!db.settings.autoReplyEnabled && !simulateOnly) {
    await Promise.all([inboundLogPromise, leadEnsurePromise]);
    return {
      handled: false,
      reason: "Auto-reply paused in dashboard settings",
      phone,
      replies: [],
    };
  }

  const query = (buttonPayload || incomingText).toUpperCase();
  const lowerText = incomingText.toLowerCase();
  const replies: OutboundPreview[] = [];

  async function saveLeadDetails(patch: {
    interest?: LeadInterest;
    subInterest?: string;
    detailPart?: string;
    stage?: typeof currentLead.stage;
  }) {
    await mutateDb((draft) => {
      const target = draft.leads.find((l) => l.phone === phone);
      if (!target) return;
      if (patch.interest) target.interest = patch.interest;
      if (patch.subInterest) target.subInterest = patch.subInterest;
      if (patch.detailPart) {
        target.details = appendDetail(target.details, patch.detailPart);
      }
      if (patch.stage) target.stage = patch.stage;
      target.lastInboundAt = nowIso;
      target.updatedAt = nowIso;
    }).catch(() => {});
  }

  async function sendLoanAmountMenu(countryLabel?: string): Promise<FlowExecutionResult> {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Education Loan Amount",
          body: `${countryLabel ? `Country: *${countryLabel}*\n\n` : ""}How much education loan are you looking for?`,
          footer: "Select an amount range",
          listButtonText: "Select Amount",
          sections: [
            {
              title: "Loan Requirement",
              rows: [
                { id: "CG_LOAN_AMT_10", title: "Up to ₹10 Lakh" },
                { id: "CG_LOAN_AMT_25_50", title: "₹25 - 50 Lakh" },
                { id: "CG_LOAN_AMT_50P", title: "₹50 Lakh+" },
                { id: "CG_LOAN_AMT_OTHER", title: "Others" },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
    ]);
    replies.push(reply);
    return { handled: true, reason: "Education loan amount menu sent", phone, replies };
  }

  // Shared helper: always sends the same native WhatsApp Flow booking form
  // (or falls back to Full Name -> clock time-slot list if WHATSAPP_BOOK_CALL_FLOW_ID is unset)
  async function sendUnifiedBookingForm(opts: {
    interest: LeadInterest;
    subInterest: string;
    introText?: string;
    reason: string;
  }): Promise<FlowExecutionResult> {
    const flowId = process.env.WHATSAPP_BOOK_CALL_FLOW_ID?.trim();
    const canSendLiveFlow = Boolean(flowId) && !shouldSimulate;

    if (canSendLiveFlow && flowId) {
      const flowBody =
        opts.introText ||
        "Tap *Fill Call Form* below to tell us what you need, enter your details, and pick a preferred callback time right inside WhatsApp.";
      try {
        const res = await sendWhatsAppFlow(phone, {
          flowId,
          headerText: "Book CareerGyan Call",
          bodyText: flowBody,
          footerText: "Takes less than 30 seconds",
          flowCta: "Fill Call Form",
          screenId: "BOOK_CALL",
          flowToken: `cg_${phone}_${Date.now()}`,
        });
        const waId = res.messages?.[0]?.id;
        await Promise.all([
          inboundLogPromise,
          upsertLead({
            phone,
            name: profileName,
            interest: opts.interest,
            subInterest: opts.subInterest,
            stage: "contacted",
            lastInboundAt: nowIso,
          }).catch(() => {}),
          appendMessageLog({
            waMessageId: waId,
            phone,
            direction: "outbound",
            type: "interactive",
            content: `[WhatsApp Flow: ${flowId}] ${flowBody}`,
            status: "sent",
            sentByUserName: "WhatsApp Bot",
            sentByRole: "automation",
          }).catch(() => {}),
        ]);
        replies.push({ kind: "text", body: flowBody, status: "sent", waMessageId: waId });
        return { handled: true, reason: `${opts.reason} (Flow form sent)`, phone, replies };
      } catch (err) {
        console.error("Failed to send WhatsApp Flow, falling back to text flow:", err);
      }
    }

    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "text",
          body: `${opts.introText ? `${opts.introText}\n\n` : "Let's schedule your CareerGyan Counselling Call.\n\n"}Please reply with your *Full Name*.`,
        },
        shouldSimulate
      ),
      inboundLogPromise,
      upsertLead({
        phone,
        name: profileName,
        interest: opts.interest,
        subInterest: opts.subInterest,
        stage: "awaiting_name",
        lastInboundAt: nowIso,
      }).catch(() => {}),
    ]);
    replies.push(reply);

    return { handled: true, reason: `${opts.reason} (awaiting name)`, phone, replies };
  }

  // Opt-out handling
  if (["STOP", "UNSUBSCRIBE", "OPTOUT", "OPT OUT"].includes(query)) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "text",
          body: "You have been opted out of CareerGyan WhatsApp updates. Reply START anytime if you'd like to resume career guidance.",
        },
        shouldSimulate
      ),
      upsertLead({ phone, name: profileName, optedIn: false, lastInboundAt: nowIso }).catch(() => {}),
      inboundLogPromise,
    ]);
    replies.push(reply);
    return { handled: true, reason: "Opt-out processed", phone, replies };
  }

  // Workshop / registration link quick trigger (never hijack interactive menu selections)
  if (
    query === "CG_PAY_100" ||
    (!buttonPayload &&
      (lowerText.includes("workshop") ||
        lowerText.includes("event") ||
        lowerText.includes("register")))
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "text",
          body: `Register for the CareerGyan Study in Europe Workshop here:\n${db.settings.flow2PaymentLink}\n\nReply here anytime if you have questions!`,
        },
        shouldSimulate
      ),
      inboundLogPromise,
      leadEnsurePromise,
    ]);
    replies.push(reply);
    return { handled: true, reason: "Study in Europe workshop link sent", phone, replies };
  }

  // ════════════════════════════════════════
  // MAIN MENU (5 Core Options + Book Call)
  // ════════════════════════════════════════
  if (
    isGreetingMessage(incomingText) ||
    query === "CG_MAIN_MENU" ||
    query === "START" ||
    query === "MENU"
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Welcome to CareerGyan",
          body: `Hi ${profileName}! Welcome to CareerGyan.\n\nPlease choose a service below:`,
          footer: "Tap Explore Services to view all options",
          listButtonText: "Explore Services",
          sections: [
            {
              title: "CareerGyan Services",
              rows: [
                {
                  id: "CG_COUNSELLING",
                  title: "Career Counselling",
                  description: "Higher education or job guidance (India & Abroad)",
                },
                {
                  id: "CG_ABROAD",
                  title: "Study Abroad",
                  description: "Global admissions, visas & scholarships",
                },
                {
                  id: "CG_TEST_PREP",
                  title: "Test Prep & Training",
                  description: "IELTS, GRE, TOEFL, Duolingo, GMAT, SAT, CLAT",
                },
                {
                  id: "CG_FOREIGN_LANG",
                  title: "Foreign Language",
                  description: "German, French, Spanish & Italian classes",
                },
                {
                  id: "CG_EDU_LOAN",
                  title: "Education Loan",
                  description: "India & Abroad education loan assistance",
                },
                {
                  id: "CG_BOOK_CALL",
                  title: "Book 1-on-1 Call",
                  description: "Schedule a consultation with our team",
                },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      upsertLead({
        phone,
        name: profileName,
        stage:
          currentLead.stage === "awaiting_name" ||
          currentLead.stage === "awaiting_details" ||
          currentLead.stage === "awaiting_cibil" ||
          currentLead.stage === "awaiting_country"
            ? "new"
            : currentLead.stage,
        optedIn: true,
        lastInboundAt: nowIso,
      }).catch(() => {}),
    ]);
    replies.push(reply);

    if (isNew && db.settings.flow2Enabled) {
      await executeImmediateTwoFlows(currentLead.id, { skipFlow1: true }).catch(() => {});
      replies.push({
        kind: "text",
        body: `Register for the Study in Europe Workshop: ${db.settings.flow2PaymentLink}`,
        status: shouldSimulate ? "simulated" : "sent",
      });
    }

    return { handled: true, reason: "Main menu sent", phone, replies };
  }

  // ════════════════════════════════════════
  // OPTION 3: TEST PREP & TRAINING
  // IELTS, GRE, TOEFL, Duolingo, GMAT, SAT, CLAT
  // ════════════════════════════════════════
  if (
    query === "CG_TEST_PREP" ||
    query === "CG_EXAMS" ||
    (!buttonPayload &&
      (lowerText.includes("test prep") ||
        lowerText.includes("ielts") ||
        lowerText.includes("toefl") ||
        lowerText.includes("duolingo") ||
        lowerText.includes("gmat") ||
        lowerText.includes("gre") ||
        lowerText.includes("sat") ||
        lowerText.includes("clat")))
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Test Prep & Training",
          body: "Select the exam you are preparing for:",
          footer: "CareerGyan Training Programs",
          listButtonText: "Select Exam",
          sections: [
            {
              title: "Available Test Prep",
              rows: [
                { id: "CG_TEST_IELTS", title: "IELTS" },
                { id: "CG_TEST_GRE", title: "GRE" },
                { id: "CG_TEST_TOEFL", title: "TOEFL" },
                { id: "CG_TEST_DUOLINGO", title: "Duolingo" },
                { id: "CG_TEST_GMAT", title: "GMAT" },
                { id: "CG_TEST_SAT", title: "SAT" },
                { id: "CG_TEST_CLAT", title: "CLAT" },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ interest: "courses_exams", subInterest: "Test Prep & Training" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Test Prep menu sent", phone, replies };
  }

  if (query.startsWith("CG_TEST_")) {
    const testMap: Record<string, string> = {
      CG_TEST_IELTS: "IELTS",
      CG_TEST_GRE: "GRE",
      CG_TEST_TOEFL: "TOEFL",
      CG_TEST_DUOLINGO: "Duolingo",
      CG_TEST_GMAT: "GMAT",
      CG_TEST_SAT: "SAT",
      CG_TEST_CLAT: "CLAT",
    };
    const chosenTest = testMap[query] || incomingText;
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: `${chosenTest} Preparation`,
          body: `Great choice! CareerGyan offers structured coaching, mock tests & expert mentorship for *${chosenTest}*.\n\nWould you like to book a counselling call with our trainer?`,
          buttons: [
            { id: "CG_BOOK_CALL", title: "Book Call" },
            { id: "CG_TEST_PREP", title: "Other Exams" },
            { id: "CG_MAIN_MENU", title: "Main Menu" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({
        interest: "courses_exams",
        subInterest: `Test Prep: ${chosenTest}`,
        detailPart: `Exam: ${chosenTest}`,
      }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Test Prep selected (${chosenTest})`, phone, replies };
  }

  // ════════════════════════════════════════
  // OPTION 4: FOREIGN LANGUAGE
  // German, French, Spanish, Italian
  // ════════════════════════════════════════
  if (
    query === "CG_FOREIGN_LANG" ||
    (!buttonPayload &&
      (lowerText.includes("foreign language") ||
        lowerText.includes("german") ||
        lowerText.includes("french") ||
        lowerText.includes("spanish") ||
        lowerText.includes("italian")))
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Foreign Language Courses",
          body: "Choose the foreign language you would like to learn:",
          footer: "Certified trainers · Online & Offline",
          listButtonText: "Select Language",
          sections: [
            {
              title: "Available Languages",
              rows: [
                { id: "CG_LANG_GERMAN", title: "German" },
                { id: "CG_LANG_FRENCH", title: "French" },
                { id: "CG_LANG_SPANISH", title: "Spanish" },
                { id: "CG_LANG_ITALIAN", title: "Italian" },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ interest: "courses_exams", subInterest: "Foreign Language" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Foreign Language menu sent", phone, replies };
  }

  if (query.startsWith("CG_LANG_")) {
    const langMap: Record<string, string> = {
      CG_LANG_GERMAN: "German",
      CG_LANG_FRENCH: "French",
      CG_LANG_SPANISH: "Spanish",
      CG_LANG_ITALIAN: "Italian",
    };
    const chosenLang = langMap[query] || incomingText;
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: `${chosenLang} Language`,
          body: `Thank you for choosing *${chosenLang}*! Our certified trainers offer beginner-to-advanced batches tailored for study abroad and careers.\n\nWould you like to book a call to get batch details?`,
          buttons: [
            { id: "CG_BOOK_CALL", title: "Book Call" },
            { id: "CG_FOREIGN_LANG", title: "Other Languages" },
            { id: "CG_MAIN_MENU", title: "Main Menu" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({
        interest: "courses_exams",
        subInterest: `Foreign Language: ${chosenLang}`,
        detailPart: `Language: ${chosenLang}`,
      }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Foreign Language selected (${chosenLang})`, phone, replies };
  }

  // ════════════════════════════════════════
  // OPTION 5: EDUCATION LOAN
  // Bachelors/Masters -> Course -> India (direct booking) / Abroad (country) -> Amount -> Thank you + CIBIL score
  // ════════════════════════════════════════
  if (
    query === "CG_EDU_LOAN" ||
    (!buttonPayload && lowerText.includes("loan"))
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Education Loan",
          body: "Let's check the best education loan options for you.\n\nWhich degree level are you applying for?",
          buttons: [
            { id: "CG_LOAN_DEG_BACH", title: "Bachelors" },
            { id: "CG_LOAN_DEG_MAST", title: "Masters" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ interest: "general", subInterest: "Education Loan" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Education loan degree step sent", phone, replies };
  }

  if (query === "CG_LOAN_DEG_BACH" || query === "CG_LOAN_DEG_MAST") {
    const deg = query === "CG_LOAN_DEG_BACH" ? "Bachelors" : "Masters";
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Select Your Course",
          body: `Degree: *${deg}*\n\nWhich course / stream are you pursuing?`,
          listButtonText: "Select Course",
          sections: [
            {
              title: "Course / Stream",
              rows: [
                { id: "CG_LOAN_CRS_COMM", title: "Commerce" },
                { id: "CG_LOAN_CRS_ENG", title: "Engineering" },
                { id: "CG_LOAN_CRS_MED", title: "MBBS / Dental" },
                { id: "CG_LOAN_CRS_MGMT", title: "Management Courses" },
                { id: "CG_LOAN_CRS_OTHER", title: "Other Course" },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({
        subInterest: `Education Loan (${deg})`,
        detailPart: `Loan Degree: ${deg}`,
      }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Education loan course step sent (${deg})`, phone, replies };
  }

  if (query.startsWith("CG_LOAN_CRS_")) {
    const crsMap: Record<string, string> = {
      CG_LOAN_CRS_COMM: "Commerce",
      CG_LOAN_CRS_ENG: "Engineering",
      CG_LOAN_CRS_MED: "MBBS / Dental",
      CG_LOAN_CRS_MGMT: "Management Courses",
      CG_LOAN_CRS_OTHER: "Other Course",
    };
    const crs = crsMap[query] || incomingText;
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Study Destination",
          body: `Course: *${crs}*\n\nAre you planning to study in *India* or *Abroad*?`,
          buttons: [
            { id: "CG_LOAN_LOC_INDIA", title: "India" },
            { id: "CG_LOAN_LOC_ABROAD", title: "Abroad" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: `Loan Course: ${crs}` }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Education loan location step sent (${crs})`, phone, replies };
  }

  if (query === "CG_LOAN_LOC_INDIA") {
    await saveLeadDetails({ detailPart: "Loan Location: India" });
    return sendUnifiedBookingForm({
      interest: "book_call",
      subInterest: "Education Loan - India",
      introText:
        "Great! For *India Education Loans*, please fill in our quick call form so our loan specialist can call you back.",
      reason: "Education loan India -> direct booking form",
    });
  }

  if (query === "CG_LOAN_LOC_ABROAD") {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Select Country",
          body: "Which country are you planning to study in?",
          listButtonText: "Select Country",
          sections: buildCountrySections("CG_LOAN_CTY_"),
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: "Loan Location: Abroad" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Education loan abroad country list sent", phone, replies };
  }

  if (query.startsWith("CG_LOAN_CTY_")) {
    const key = query.replace("CG_LOAN_CTY_", "");
    if (key === "MORE") {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "buttons",
            header: "More Countries",
            body: "Choose *Slovakia / Czech Republic*, select *Others* to enter your country, or go back:",
            buttons: [
              { id: "CG_LOAN_CTY_SLOV_CZ", title: "Slovakia / Czech" },
              { id: "CG_LOAN_CTY_OTHER", title: "Others" },
              { id: "CG_LOAN_LOC_ABROAD", title: "Back to List" },
            ],
          },
          shouldSimulate
        ),
        inboundLogPromise,
      ]);
      replies.push(reply);
      return { handled: true, reason: "Education loan more countries page sent", phone, replies };
    }
    if (key === "OTHER") {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "text",
            body: "Please type the *country name* you are planning to study in:",
          },
          shouldSimulate
        ),
        inboundLogPromise,
        saveLeadDetails({ stage: "awaiting_country", subInterest: "Education Loan - Abroad" }),
      ]);
      replies.push(reply);
      return { handled: true, reason: "Education loan awaiting custom country", phone, replies };
    }
    const country = COUNTRY_LIST_MAP[key] || incomingText;
    await saveLeadDetails({ detailPart: `Loan Country: ${country}` });
    return sendLoanAmountMenu(country);
  }

  if (query.startsWith("CG_LOAN_AMT_")) {
    const amtMap: Record<string, string> = {
      CG_LOAN_AMT_10: "Up to ₹10 Lakh",
      CG_LOAN_AMT_25_50: "₹25 - 50 Lakh",
      CG_LOAN_AMT_50P: "₹50 Lakh+",
      CG_LOAN_AMT_OTHER: "Others",
    };
    const amt = amtMap[query] || incomingText;
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "text",
          body: `Thank you! Our Education Loan team will contact you shortly.\n\n• Selected Loan Amount: *${amt}*\n\nKindly share your *CIBIL score* if available (reply with your score, or reply *Skip*):`,
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({
        detailPart: `Loan Amount: ${amt}`,
        stage: "awaiting_cibil",
      }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Education loan amount saved (${amt}), awaiting CIBIL`, phone, replies };
  }

  // Handle CIBIL score reply -> saved to lead.details (DB + Dashboard + CSV!)
  if (currentLead.stage === "awaiting_cibil") {
    const cibilVal = lowerText === "skip" || lowerText === "na" ? "Not shared" : incomingText;
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Thank You ✓",
          body: `Thank you! Your Education Loan enquiry is saved.\n\n• CIBIL Score: *${cibilVal}*\n• Helpline: ${urls.counsellorPhone}\n\nOur team will contact you shortly.`,
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({
        detailPart: `CIBIL Score: ${cibilVal}`,
        stage: "booked",
      }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `CIBIL score saved (${cibilVal})`, phone, replies };
  }

  // ════════════════════════════════════════
  // OPTION 1: CAREER COUNSELLING
  // Higher Ed (Bachelors/Masters -> India/Abroad -> Field -> Country if Abroad) OR Job (India/Abroad -> Country if Abroad)
  // ════════════════════════════════════════
  if (
    query === "CG_COUNSELLING" ||
    (!buttonPayload &&
      (lowerText.includes("counselling") ||
        lowerText.includes("counseling") ||
        lowerText.includes("career guidance")))
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Career Counselling",
          body: "What are you looking for guidance on?",
          buttons: [
            { id: "CG_CC_HIGHER", title: "Higher Education" },
            { id: "CG_CC_JOB", title: "Job" },
            { id: "CG_MAIN_MENU", title: "Main Menu" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ interest: "career_counselling", subInterest: "Career Counselling" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Career Counselling goal step sent", phone, replies };
  }

  if (query === "CG_CC_JOB") {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Job Guidance",
          body: "Where are you looking for job opportunities?",
          buttons: [
            { id: "CG_CC_JOB_INDIA", title: "India" },
            { id: "CG_CC_JOB_ABROAD", title: "Abroad" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ subInterest: "Career Counselling - Job", detailPart: "Goal: Job" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Career Counselling Job location step sent", phone, replies };
  }

  if (query === "CG_CC_JOB_INDIA") {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Thank You ✓",
          body: `Thank you! Our CareerGyan team will get back to you shortly for *Job Guidance in India*.\n\n• Helpline: ${urls.counsellorPhone}`,
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: "Location: India", stage: "booked" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Career Counselling Job India completed", phone, replies };
  }

  if (query === "CG_CC_JOB_ABROAD") {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Choose Country",
          body: "Which country are you interested in working in?",
          buttons: [
            { id: "CG_JOB_CTY_GERMANY", title: "Germany" },
            { id: "CG_JOB_CTY_AUSTRIA", title: "Austria" },
            { id: "CG_JOB_CTY_SPAIN", title: "Spain" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: "Location: Abroad" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Job Abroad countries (Germany/Austria/Spain) sent", phone, replies };
  }

  if (query.startsWith("CG_JOB_CTY_")) {
    const jobCountryMap: Record<string, string> = {
      CG_JOB_CTY_GERMANY: "Germany",
      CG_JOB_CTY_AUSTRIA: "Austria",
      CG_JOB_CTY_SPAIN: "Spain",
    };
    const chosenCountry = jobCountryMap[query] || incomingText;
    const jobPaymentUrl =
      process.env.CAREERGYAN_JOB_PAYMENT_URL || db.settings.flow2PaymentLink;

    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "₹499 Job Guidance Fee",
          body: `Great choice — *${chosenCountry}*!\n\nTo proceed with CareerGyan Job Guidance for *${chosenCountry}*, please complete the *₹499* registration payment:\n${jobPaymentUrl}\n\n• Helpline: ${urls.counsellorPhone}\n\nOnce paid, share your screenshot or reply here and our team will connect with you shortly.`,
          footer: "CareerGyan Job Guidance",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      mutateDb((draft) => {
        const target = draft.leads.find((l) => l.phone === phone);
        if (target) {
          target.subInterest = `Job Abroad - ${chosenCountry}`;
          target.details = appendDetail(
            target.details,
            `Country: ${chosenCountry} | Payment Fee: ₹499`
          );
          target.paymentAmountInr = 499;
          target.paymentStatus = "link_sent";
          target.paymentLink = jobPaymentUrl;
          target.stage = "payment_pending";
          target.lastInboundAt = nowIso;
          target.updatedAt = nowIso;
        }
      }).catch(() => {}),
    ]);
    replies.push(reply);
    return {
      handled: true,
      reason: `Job Abroad ${chosenCountry} ₹499 payment link sent`,
      phone,
      replies,
    };
  }

  if (query === "CG_CC_HIGHER") {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Higher Education",
          body: "Which degree level are you planning for?",
          buttons: [
            { id: "CG_CC_DEG_BACH", title: "Bachelors" },
            { id: "CG_CC_DEG_MAST", title: "Masters" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({
        subInterest: "Career Counselling - Higher Ed",
        detailPart: "Goal: Higher Education",
      }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Career Counselling Higher Ed degree step sent", phone, replies };
  }

  if (query === "CG_CC_DEG_BACH" || query === "CG_CC_DEG_MAST") {
    const deg = query === "CG_CC_DEG_BACH" ? "Bachelors" : "Masters";
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "India or Abroad?",
          body: `Degree: *${deg}*\n\nWhere would you like to study?`,
          buttons: [
            { id: "CG_CC_LOC_INDIA", title: "India" },
            { id: "CG_CC_LOC_ABROAD", title: "Abroad" },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: `Degree: ${deg}` }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Higher Ed location step sent (${deg})`, phone, replies };
  }

  if (query === "CG_CC_LOC_INDIA" || query === "CG_CC_LOC_ABROAD") {
    const loc = query === "CG_CC_LOC_INDIA" ? "India" : "Abroad";
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Select Your Field",
          body: `Location: *${loc}*\n\nWhich field / stream are you interested in?`,
          listButtonText: "Select Field",
          sections: [
            {
              title: "Study Fields",
              rows: [
                { id: "CG_CC_FLD_MED", title: "Medical" },
                { id: "CG_CC_FLD_ENG", title: "Engineering" },
                { id: "CG_CC_FLD_COMM", title: "Commerce" },
                { id: "CG_CC_FLD_ARTS", title: "Arts" },
                { id: "CG_CC_FLD_ECON", title: "Economics" },
                { id: "CG_CC_FLD_PSYCH", title: "Psychology" },
                { id: "CG_CC_FLD_SCI", title: "Nursing / Applied Sci." },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: `Location: ${loc}` }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Higher Ed field menu sent (${loc})`, phone, replies };
  }

  if (query === "CG_CC_FLD_BACK") {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Choose Country",
          body: "Which country would you prefer?",
          listButtonText: "Select Country",
          sections: buildCountrySections("CG_CC_CTY_"),
        },
        shouldSimulate
      ),
      inboundLogPromise,
    ]);
    replies.push(reply);
    return { handled: true, reason: "Returned to country list", phone, replies };
  }

  if (query.startsWith("CG_CC_FLD_")) {
    const fldMap: Record<string, string> = {
      CG_CC_FLD_MED: "Medical",
      CG_CC_FLD_ENG: "Engineering",
      CG_CC_FLD_COMM: "Commerce",
      CG_CC_FLD_ARTS: "Arts",
      CG_CC_FLD_ECON: "Economics",
      CG_CC_FLD_PSYCH: "Psychology",
      CG_CC_FLD_SCI: "Nursing / Applied Science",
    };
    const field = fldMap[query] || incomingText;
    const isAbroad = (currentLead.details || "").includes("Location: Abroad");

    if (isAbroad) {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "list",
            header: "Choose Country",
            body: `Field: *${field}*\n\nWhich country would you prefer?`,
            listButtonText: "Select Country",
            sections: buildCountrySections("CG_CC_CTY_"),
          },
          shouldSimulate
        ),
        inboundLogPromise,
        saveLeadDetails({ detailPart: `Field: ${field}` }),
      ]);
      replies.push(reply);
      return { handled: true, reason: `Higher Ed field saved (${field}), country list sent`, phone, replies };
    }

    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Thank You ✓",
          body: `Thank you! Our CareerGyan team will get back to you shortly.\n\n• Field: *${field}* (India)\n• Helpline: ${urls.counsellorPhone}`,
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: `Field: ${field}`, stage: "booked" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Higher Ed India completed (${field})`, phone, replies };
  }

  if (query.startsWith("CG_CC_CTY_")) {
    const key = query.replace("CG_CC_CTY_", "");
    if (key === "MORE") {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "buttons",
            header: "More Countries",
            body: "Choose *Slovakia / Czech Republic*, select *Others* to enter your country, or go back:",
            buttons: [
              { id: "CG_CC_CTY_SLOV_CZ", title: "Slovakia / Czech" },
              { id: "CG_CC_CTY_OTHER", title: "Others" },
              { id: "CG_CC_FLD_BACK", title: "Back to List" },
            ],
          },
          shouldSimulate
        ),
        inboundLogPromise,
      ]);
      replies.push(reply);
      return { handled: true, reason: "Career Counselling more countries page sent", phone, replies };
    }
    if (key === "OTHER") {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "text",
            body: "Please type your *preferred country name*:",
          },
          shouldSimulate
        ),
        inboundLogPromise,
        saveLeadDetails({ stage: "awaiting_country" }),
      ]);
      replies.push(reply);
      return { handled: true, reason: "Career Counselling awaiting custom country", phone, replies };
    }
    const country = COUNTRY_LIST_MAP[key] || incomingText;
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Thank You ✓",
          body: `Thank you! Our CareerGyan team will get back to you shortly.\n\n• Preferred Country: *${country}*\n• Helpline: ${urls.counsellorPhone}`,
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ detailPart: `Country: ${country}`, stage: "booked" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Career Counselling completed (${country})`, phone, replies };
  }

  // Handle typed custom country for either Education Loan OR Career Counselling
  if (currentLead.stage === "awaiting_country" && incomingText.length >= 2) {
    const isLoan = (currentLead.subInterest || "").toLowerCase().includes("loan");
    await saveLeadDetails({
      detailPart: `Country: ${incomingText}`,
      stage: isLoan ? "contacted" : "booked",
    });

    if (isLoan) {
      return sendLoanAmountMenu(incomingText);
    }

    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Thank You ✓",
          body: `Thank you! Our CareerGyan team will get back to you shortly.\n\n• Preferred Country: *${incomingText}*\n• Helpline: ${urls.counsellorPhone}`,
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
    ]);
    replies.push(reply);
    return { handled: true, reason: `Custom country saved (${incomingText})`, phone, replies };
  }

  // Handle Study Abroad country menu (uses the exact same 11-country list)
  if (
    query === "CG_ABROAD" ||
    (!buttonPayload &&
      (lowerText.includes("abroad") ||
        lowerText.includes("overseas") ||
        lowerText.includes("visa")))
  ) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Study Abroad with CareerGyan",
          body: `Plan your global degree with CareerGyan!\nWebsite: ${urls.studyAbroad}\n\nPick your preferred country:`,
          footer: "11 destinations including Others",
          listButtonText: "Select Country",
          sections: buildCountrySections("CG_ABROAD_CTY_"),
        },
        shouldSimulate
      ),
      inboundLogPromise,
      saveLeadDetails({ interest: "study_abroad", subInterest: "Overseas Education" }),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Study abroad country list sent", phone, replies };
  }

  if (query.startsWith("CG_ABROAD_CTY_")) {
    const key = query.replace("CG_ABROAD_CTY_", "");
    if (key === "MORE") {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "buttons",
            header: "More Countries",
            body: "Choose *Slovakia / Czech Republic*, select *Others* to enter your country, or go back:",
            buttons: [
              { id: "CG_ABROAD_CTY_SLOV_CZ", title: "Slovakia / Czech" },
              { id: "CG_ABROAD_CTY_OTHER", title: "Others" },
              { id: "CG_ABROAD", title: "Back to List" },
            ],
          },
          shouldSimulate
        ),
        inboundLogPromise,
      ]);
      replies.push(reply);
      return { handled: true, reason: "Study abroad more countries page sent", phone, replies };
    }
    if (key === "OTHER") {
      const [reply] = await Promise.all([
        dispatchReply(
          phone,
          {
            kind: "text",
            body: "Please type your *preferred country name*:",
          },
          shouldSimulate
        ),
        inboundLogPromise,
        saveLeadDetails({
          interest: "study_abroad",
          subInterest: "Study Abroad - Others",
          stage: "awaiting_country",
        }),
      ]);
      replies.push(reply);
      return { handled: true, reason: "Study abroad awaiting custom country", phone, replies };
    }
    const country = COUNTRY_LIST_MAP[key] || incomingText;
    return sendUnifiedBookingForm({
      interest: "study_abroad",
      subInterest: country,
      introText: `Great choice — *${country}* offers strong admissions & scholarship options! Tap *Fill Call Form* below to share what you need and pick a callback time.`,
      reason: `Study abroad destination (${country})`,
    });
  }

  if (
    query === "CG_ABROAD_USA_UK" ||
    query === "CG_ABROAD_CAN_AUS" ||
    query === "CG_ABROAD_EU"
  ) {
    const destinationMap: Record<string, string> = {
      CG_ABROAD_USA_UK: "USA / UK / Ireland",
      CG_ABROAD_CAN_AUS: "Canada / Australia",
      CG_ABROAD_EU: "Germany / Europe",
    };
    const destination = destinationMap[query];

    return sendUnifiedBookingForm({
      interest: "study_abroad",
      subInterest: destination,
      introText: `Great choice — ${destination} offers strong admissions & scholarship options! Tap *Fill Call Form* below to share what you need and pick a callback time.`,
      reason: `Study abroad destination (${destination})`,
    });
  }

  // Native WhatsApp Flow Form Submission (nfm_reply)
  if (query === "CG_FLOW_SUBMIT" && input.flowData) {
    const f = input.flowData;
    const fullName = String(f.full_name || profileName || "Student").trim();
    const cityEdu = String(f.city_education || "").trim();
    const rawInterest = String(f.interest || "general");
    const preferredDate = String(f.preferred_date || "").trim();
    const preferredTime = String(f.preferred_time || "Anytime (Flexible)").trim();

    const interestLabelMap: Record<string, { interest: LeadInterest; label: string }> = {
      career_counselling: { interest: "career_counselling", label: "Career Counselling" },
      study_abroad: { interest: "study_abroad", label: "Study Abroad" },
      europe_workshop: { interest: "study_abroad", label: "Study in Europe Workshop" },
      courses_exams: { interest: "courses_exams", label: "Test Prep / Courses" },
    };
    const mapped = interestLabelMap[rawInterest] || {
      interest: "book_call" as LeadInterest,
      label: rawInterest,
    };

    const scheduledStr = preferredDate
      ? `${preferredDate} · ${preferredTime}`
      : preferredTime;

    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Call Scheduled ✓",
          body: `Thank you, ${fullName}! Your CareerGyan call is scheduled.\n\n• Topic: ${mapped.label}${cityEdu ? `\n• Details: ${cityEdu}` : ""}\n• Preferred Time: 🕒 ${scheduledStr}\n• Helpline: ${urls.counsellorPhone}\n• Study in Europe Workshop: ${db.settings.flow2PaymentLink}\n\nOur counsellor will reach out to you shortly.`,
          footer: "Need anything else?",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      mutateDb((draft) => {
        const target = draft.leads.find((l) => l.phone === phone);
        if (target) {
          target.name = fullName;
          target.interest = mapped.interest;
          target.subInterest = mapped.label;
          target.stage = "booked";
          target.scheduledFollowUpAt = scheduledStr;
          target.details = appendDetail(
            target.details,
            [cityEdu ? `Profile: ${cityEdu}` : "", `Preferred Call Time: ${scheduledStr}`]
              .filter(Boolean)
              .join(" | ")
          );
          target.lastInboundAt = nowIso;
          target.updatedAt = nowIso;
        }
      }).catch(() => {}),
    ]);
    replies.push(reply);
    return { handled: true, reason: "WhatsApp Flow booking saved", phone, replies };
  }

  // Unified booking / consultation / meeting trigger
  if (
    query === "CG_BOOK_CALL" ||
    lowerText.includes("book") ||
    lowerText.includes("call") ||
    lowerText.includes("meeting") ||
    lowerText.includes("consult") ||
    lowerText.includes("expert") ||
    lowerText.includes("counsellor") ||
    lowerText.includes("counselor")
  ) {
    return sendUnifiedBookingForm({
      interest: currentLead.interest || "book_call",
      subInterest: currentLead.subInterest || "1-on-1 Counselling Call",
      reason: "Booking / consultation requested",
    });
  }

  // Full Name -> Call Scheduled + Clock Time-Slot Picker
  if (currentLead.stage === "awaiting_name" && incomingText.length >= 2) {
    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "list",
          header: "Call Scheduled ✓",
          body: `Thank you, ${incomingText}! Your call is scheduled. Our CareerGyan counsellor will reach out to you shortly.\n\nIf you'd like to suggest a preferred time, tap *Choose Time* below:`,
          footer: "Optional · Pick a time slot",
          listButtonText: "🕒 Choose Time",
          sections: [
            {
              title: "Morning Slots",
              rows: [
                { id: "CG_TIME_10_11", title: "🕙 10:00 AM - 11:00 AM" },
                { id: "CG_TIME_11_12", title: "🕚 11:00 AM - 12:00 PM" },
                { id: "CG_TIME_12_01", title: "🕛 12:00 PM - 01:00 PM" },
              ],
            },
            {
              title: "Afternoon Slots",
              rows: [
                { id: "CG_TIME_02_03", title: "🕑 02:00 PM - 03:00 PM" },
                { id: "CG_TIME_03_04", title: "🕒 03:00 PM - 04:00 PM" },
                { id: "CG_TIME_04_05", title: "🕓 04:00 PM - 05:00 PM" },
              ],
            },
            {
              title: "Evening / Flexible",
              rows: [
                { id: "CG_TIME_05_06", title: "🕔 05:00 PM - 06:00 PM" },
                { id: "CG_TIME_06_07", title: "🕕 06:00 PM - 07:00 PM" },
                { id: "CG_TIME_ANY", title: "⏰ Anytime Works" },
              ],
            },
          ],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      upsertLead({ phone, name: incomingText, stage: "booked", lastInboundAt: nowIso }).catch(() => {}),
    ]);
    replies.push(reply);
    return { handled: true, reason: "Call scheduled and time-slot picker sent", phone, replies };
  }

  // Preferred Time Slot Selection
  if (query.startsWith("CG_TIME_")) {
    const timeSlotMap: Record<string, string> = {
      CG_TIME_10_11: "10:00 AM - 11:00 AM",
      CG_TIME_11_12: "11:00 AM - 12:00 PM",
      CG_TIME_12_01: "12:00 PM - 01:00 PM",
      CG_TIME_02_03: "02:00 PM - 03:00 PM",
      CG_TIME_03_04: "03:00 PM - 04:00 PM",
      CG_TIME_04_05: "04:00 PM - 05:00 PM",
      CG_TIME_05_06: "05:00 PM - 06:00 PM",
      CG_TIME_06_07: "06:00 PM - 07:00 PM",
      CG_TIME_ANY: "Anytime (Flexible)",
    };
    const chosenTime = timeSlotMap[query] || incomingText || "Anytime (Flexible)";

    const [reply] = await Promise.all([
      dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Time Confirmed ✓",
          body: `Thank you, ${currentLead.name}! We have noted your preferred call time:\n\n• Preferred Time: 🕒 ${chosenTime}\n• Track: ${currentLead.subInterest || currentLead.interest}\n• Helpline: ${urls.counsellorPhone}\n• Study in Europe Workshop: ${db.settings.flow2PaymentLink}\n\nOur counsellor will connect with you then.`,
          footer: "Need anything else?",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      ),
      inboundLogPromise,
      mutateDb((draft) => {
        const target = draft.leads.find((l) => l.phone === phone);
        if (target) {
          target.stage = "booked";
          target.scheduledFollowUpAt = chosenTime;
          target.details = appendDetail(target.details, `Preferred Call Time: ${chosenTime}`);
          target.lastInboundAt = nowIso;
          target.updatedAt = nowIso;
        }
      }).catch(() => {}),
    ]);
    replies.push(reply);
    return { handled: true, reason: `Preferred call time saved (${chosenTime})`, phone, replies };
  }

  // First-time unrecognized enquiry
  await Promise.all([inboundLogPromise, leadEnsurePromise]);
  if (isNew) {
    await executeImmediateTwoFlows(currentLead.id).catch(() => {});
    return {
      handled: true,
      reason: "New WhatsApp enquiry logged and immediate 2-flow sequence triggered",
      phone,
      replies: [],
    };
  }

  return {
    handled: false,
    reason: "Logged in inbox (24h window refreshed)",
    phone,
    replies: [],
  };
}
