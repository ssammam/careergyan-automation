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
      process.env.CAREERGYAN_COUNSELLOR_PHONE || "+91 90000 00000",
  };
}

export function isGreetingMessage(text: string): boolean {
  if (!text) return false;
  const clean = text.trim().toLowerCase();
  const greetingRegex =
    /^(hi+|hlo+|hlw+|hey+|hello+|namaste|namaskar(am)?|vanakkam|pranam|hola|good\s*(morning|afternoon|evening|day)|gm|ge|start|menu|help|info|yo)\b/i;
  return greetingRegex.test(clean);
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
    // Persist outbound log without delaying the user-facing reply response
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

  // Single DB read for the entire request (cuts 3-4 sequential Sanity round-trips)
  const db = await readDb();
  const existingLead = db.leads.find((l) => l.phone === phone);
  const isNew = !existingLead;
  const shouldSimulate =
    simulateOnly || db.settings.simulationMode || !hasWhatsAppCredentials();

  // Log inbound message + ensure lead exists in parallel (single commit path)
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
    await upsertLead({ phone, name: profileName, optedIn: false, lastInboundAt: nowIso });
    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "text",
          body: "You have been opted out of CareerGyan WhatsApp updates. Reply START anytime if you'd like to resume career guidance.",
        },
        shouldSimulate
      )
    );
    return { handled: true, reason: "Opt-out processed", phone, replies };
  }

  // Workshop / registration link quick trigger (never hijack interactive menu selections like CG_ABROAD_EU)
  if (
    query === "CG_PAY_100" ||
    (!buttonPayload &&
      (lowerText.includes("workshop") ||
        lowerText.includes("event") ||
        lowerText.includes("register")))
  ) {
    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "text",
          body: `Register for the CareerGyan Study in Europe Workshop here:\n${db.settings.flow2PaymentLink}\n\nReply here anytime if you have questions!`,
        },
        shouldSimulate
      )
    );
    return { handled: true, reason: "Study in Europe workshop link sent", phone, replies };
  }

  // Greeting / Main Menu
  if (
    isGreetingMessage(incomingText) ||
    query === "CG_MAIN_MENU" ||
    query === "START" ||
    query === "MENU"
  ) {
    await upsertLead({
      phone,
      name: profileName,
      stage: currentLead.stage === "awaiting_name" || currentLead.stage === "awaiting_details" ? "new" : currentLead.stage,
      optedIn: true,
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Welcome to CareerGyan",
          body: `Hi ${profileName}! We help students & professionals with personalized Career Counselling, Study Abroad admissions, and Exam/Course roadmaps.\n\nWhat would you like help with today?`,
          footer: "Select an option below",
          buttons: [
            { id: "CG_COUNSELLING", title: "Career Counselling" },
            { id: "CG_ABROAD", title: "Study Abroad" },
            { id: "CG_MORE", title: "Exams & Book Call" },
          ],
        },
        shouldSimulate
      )
    );

    // For brand-new WhatsApp leads, also send Flow 2 (Study in Europe workshop link) if enabled
    if (isNew && db.settings.flow2Enabled) {
      await executeImmediateTwoFlows(currentLead.id, { skipFlow1: true });
      replies.push({
        kind: "text",
        body: `Register for the Study in Europe Workshop: ${db.settings.flow2PaymentLink}`,
        status: shouldSimulate ? "simulated" : "sent",
      });
    }

    return { handled: true, reason: "Welcome menu sent", phone, replies };
  }

  // Flow 1: Career Counselling
  if (
    query === "CG_COUNSELLING" ||
    lowerText.includes("counselling") ||
    lowerText.includes("counseling") ||
    lowerText.includes("stream") ||
    lowerText.includes("career guidance")
  ) {
    await upsertLead({
      phone,
      name: profileName,
      interest: "career_counselling",
      subInterest: "1-on-1 Career Counselling",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Career Counselling",
          body: `CareerGyan Personalized Guidance:\n\nâ€¢ 1-on-1 Career Counselling for School, UG & Working Professionals\nâ€¢ Scientific Psychometric & Aptitude Assessment\nâ€¢ College & Stream Shortlisting across India\n\nExplore more: ${urls.website}`,
          footer: "Choose your next step",
          buttons: [
            { id: "CG_PSYCHOMETRIC", title: "Psychometric Test" },
            { id: "CG_BOOK_CALL", title: "Book Counsellor" },
            { id: "CG_MAIN_MENU", title: "Main Menu" },
          ],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: "Career counselling flow", phone, replies };
  }

  // Flow 2: Study Abroad
  if (
    query === "CG_ABROAD" ||
    lowerText.includes("abroad") ||
    lowerText.includes("overseas") ||
    lowerText.includes("visa") ||
    lowerText.includes("ielts")
  ) {
    await upsertLead({
      phone,
      name: profileName,
      interest: "study_abroad",
      subInterest: "Overseas Education",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "list",
          header: "Study Abroad with CareerGyan",
          body: `Plan your global degree across USA, UK, Canada, Australia, Germany & Ireland.\n\nWe assist with University Shortlisting, SOP/LOR review, Scholarships, Education Loans & Visa Prep.\nWebsite: ${urls.studyAbroad}`,
          footer: "Pick your preferred destination",
          listButtonText: "Select Country",
          sections: [
            {
              title: "Top Study Destinations",
              rows: [
                {
                  id: "CG_ABROAD_USA_UK",
                  title: "USA / UK / Ireland",
                  description: "STEM, MBA & Russell Group / Ivy pathways",
                },
                {
                  id: "CG_ABROAD_CAN_AUS",
                  title: "Canada / Australia",
                  description: "PR-friendly programs & co-op degrees",
                },
                {
                  id: "CG_ABROAD_EU",
                  title: "Germany / Europe",
                  description: "Low-tuition public universities & tech tracks",
                },
              ],
            },
            {
              title: "Next Steps",
              rows: [
                {
                  id: "CG_BOOK_CALL",
                  title: "Book Study Abroad Call",
                  description: "Speak with an overseas education counsellor",
                },
                {
                  id: "CG_MAIN_MENU",
                  title: "Back to Main Menu",
                  description: "Explore all CareerGyan services",
                },
              ],
            },
          ],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: "Study abroad flow", phone, replies };
  }

  // Study Abroad Destination Sub-Selections -> same unified booking form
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
      introText: `Great choice â€” ${destination} offers strong admissions & scholarship options! Tap *Fill Call Form* below to share what you need and pick a callback time.`,
      reason: `Study abroad destination (${destination})`,
    });
  }

  // Flow 3: Courses, Exams & More Options List
  if (
    query === "CG_MORE" ||
    query === "CG_EXAMS" ||
    lowerText.includes("course") ||
    lowerText.includes("exam") ||
    lowerText.includes("jee") ||
    lowerText.includes("neet") ||
    lowerText.includes("cet") ||
    lowerText.includes("mba") ||
    lowerText.includes("nism")
  ) {
    await upsertLead({
      phone,
      name: profileName,
      interest: "courses_exams",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "list",
          header: "Courses, Exams & Booking",
          body: "Choose what you would like to explore with CareerGyan:",
          footer: "Tap a topic below",
          listButtonText: "Explore Options",
          sections: [
            {
              title: "Exams & Predictors",
              rows: [
                {
                  id: "CG_EXAM_ENG_MED",
                  title: "JEE / NEET / MHT-CET",
                  description: "College predictor, cutoffs & admission roadmap",
                },
                {
                  id: "CG_EXAM_PRO",
                  title: "MBA / UPSC / NISM Prep",
                  description: "Professional certifications & career tracks",
                },
                {
                  id: "CG_PSYCHOMETRIC",
                  title: "Psychometric Assessment",
                  description: "Discover strengths & best-fit career options",
                },
              ],
            },
            {
              title: "Talk to CareerGyan",
              rows: [
                {
                  id: "CG_BOOK_CALL",
                  title: "Book 1-on-1 Counsellor",
                  description: "Schedule a callback from our counselling team",
                },
              ],
            },
          ],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: "Courses and exams list sent", phone, replies };
  }

  // Specific Exam / Psychometric Sub-Flows
  if (
    query === "CG_PSYCHOMETRIC" ||
    query === "CG_EXAM_ENG_MED" ||
    query === "CG_EXAM_PRO"
  ) {
    const topicMap: Record<string, { interest: LeadInterest; label: string; info: string }> = {
      CG_PSYCHOMETRIC: {
        interest: "career_counselling",
        label: "Aptitude & Psychometric Test",
        info: `CareerGyan's Psychometric & Aptitude Assessment maps your strengths, personality & career fit across 1000+ career paths.\n\nExplore tests at: ${urls.website}`,
      },
      CG_EXAM_ENG_MED: {
        interest: "courses_exams",
        label: "JEE / NEET / MHT-CET Guidance",
        info: `Get percentile & rank-based College Predictor insights, cutoff guidance, and admission counselling for Engineering & Medical seats.\n\nCheck tools at: ${urls.website}`,
      },
      CG_EXAM_PRO: {
        interest: "courses_exams",
        label: "MBA / UPSC / NISM Certifications",
        info: `Get structured guidance on MBA admissions, government exam roadmaps, and practical NISM finance certifications.\n\nLearn more at: ${urls.website}`,
      },
    };

    const chosen = topicMap[query];
    await upsertLead({
      phone,
      name: profileName,
      interest: chosen.interest,
      subInterest: chosen.label,
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "buttons",
          header: chosen.label,
          body: `${chosen.info}\n\nWould you like to book a free counselling callback?`,
          buttons: [
            { id: "CG_BOOK_CALL", title: "Book Counsellor" },
            { id: "CG_MAIN_MENU", title: "Main Menu" },
          ],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: `Sub-flow: ${chosen.label}`, phone, replies };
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
      courses_exams: { interest: "courses_exams", label: "JEE / NEET / Exams" },
    };
    const mapped = interestLabelMap[rawInterest] || {
      interest: "book_call" as LeadInterest,
      label: rawInterest,
    };

    const scheduledStr = preferredDate
      ? `${preferredDate} Â· ${preferredTime}`
      : preferredTime;

    await mutateDb((draft) => {
      const target = draft.leads.find((l) => l.phone === phone);
      if (target) {
        target.name = fullName;
        target.interest = mapped.interest;
        target.subInterest = mapped.label;
        target.stage = "booked";
        target.scheduledFollowUpAt = scheduledStr;
        target.details = [
          cityEdu ? `Profile: ${cityEdu}` : "",
          `Preferred Call Time: ${scheduledStr}`,
        ]
          .filter(Boolean)
          .join(" | ");
        target.lastInboundAt = nowIso;
        target.updatedAt = nowIso;
      }
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Call Scheduled âœ“",
          body: `Thank you, ${fullName}! Your CareerGyan call is scheduled.\n\nâ€¢ Topic: ${mapped.label}${cityEdu ? `\nâ€¢ Details: ${cityEdu}` : ""}\nâ€¢ Preferred Time: ðŸ•’ ${scheduledStr}\nâ€¢ Helpline: ${urls.counsellorPhone}\nâ€¢ Study in Europe Workshop: ${db.settings.flow2PaymentLink}\n\nOur counsellor will reach out to you shortly.`,
          footer: "Need anything else?",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: "WhatsApp Flow booking saved", phone, replies };
  }

  // Flow 4: Book a Counsellor Call / Meeting / Consultation -> unified booking form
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

  // Lead Capture Step 1 -> Schedule call immediately + send clock time-slot picker
  if (currentLead.stage === "awaiting_name" && incomingText.length >= 2) {
    await upsertLead({
      phone,
      name: incomingText,
      stage: "booked",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "list",
          header: "Call Scheduled âœ“",
          body: `Thank you, ${incomingText}! Your call is scheduled. Our CareerGyan counsellor will reach out to you shortly.\n\nIf you'd like to suggest a preferred time, tap *Choose Time* below:`,
          footer: "Optional Â· Pick a time slot",
          listButtonText: "ðŸ•’ Choose Time",
          sections: [
            {
              title: "Morning Slots",
              rows: [
                { id: "CG_TIME_10_11", title: "ðŸ•™ 10:00 AM - 11:00 AM", description: "Morning callback window" },
                { id: "CG_TIME_11_12", title: "ðŸ•š 11:00 AM - 12:00 PM", description: "Late morning callback" },
                { id: "CG_TIME_12_01", title: "ðŸ•› 12:00 PM - 01:00 PM", description: "Midday callback window" },
              ],
            },
            {
              title: "Afternoon Slots",
              rows: [
                { id: "CG_TIME_02_03", title: "ðŸ•‘ 02:00 PM - 03:00 PM", description: "Early afternoon callback" },
                { id: "CG_TIME_03_04", title: "ðŸ•’ 03:00 PM - 04:00 PM", description: "Mid-afternoon callback" },
                { id: "CG_TIME_04_05", title: "ðŸ•“ 04:00 PM - 05:00 PM", description: "Late afternoon callback" },
              ],
            },
            {
              title: "Evening / Flexible",
              rows: [
                { id: "CG_TIME_05_06", title: "ðŸ•” 05:00 PM - 06:00 PM", description: "Evening callback window" },
                { id: "CG_TIME_06_07", title: "ðŸ•• 06:00 PM - 07:00 PM", description: "Late evening callback" },
                { id: "CG_TIME_ANY", title: "â° Anytime Works", description: "Call me whenever available" },
              ],
            },
          ],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: "Call scheduled and time-slot picker sent", phone, replies };
  }

  // Preferred Time Slot Selection (from the clock list picker)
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

    await mutateDb((draft) => {
      const target = draft.leads.find((l) => l.phone === phone);
      if (target) {
        target.stage = "booked";
        target.scheduledFollowUpAt = chosenTime;
        target.details = target.details
          ? `${target.details} | Preferred Call Time: ${chosenTime}`
          : `Preferred Call Time: ${chosenTime}`;
        target.lastInboundAt = nowIso;
        target.updatedAt = nowIso;
      }
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Time Confirmed âœ“",
          body: `Thank you, ${currentLead.name}! We have noted your preferred call time:\n\nâ€¢ Preferred Time: ðŸ•’ ${chosenTime}\nâ€¢ Track: ${currentLead.subInterest || currentLead.interest}\nâ€¢ Helpline: ${urls.counsellorPhone}\nâ€¢ Study in Europe Workshop: ${db.settings.flow2PaymentLink}\n\nOur counsellor will connect with you then.`,
          footer: "Need anything else?",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: `Preferred call time saved (${chosenTime})`, phone, replies };
  }

  // Lead Capture Step 2 -> Complete (backwards-compatible for existing awaiting_details leads)
  if (currentLead.stage === "awaiting_details" && incomingText.length >= 2) {
    const { lead: updatedLead } = await upsertLead({
      phone,
      details: incomingText,
      stage: "booked",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "buttons",
          header: "Booking Confirmed",
          body: `Thank you, ${updatedLead.name}! Your CareerGyan enquiry is registered.\n\nâ€¢ Track: ${updatedLead.subInterest || updatedLead.interest}\nâ€¢ Profile: ${incomingText}\nâ€¢ Counsellor Helpline: ${urls.counsellorPhone}\nâ€¢ Study in Europe Workshop: ${db.settings.flow2PaymentLink}\n\nOur counsellor will reach out shortly on WhatsApp or call.`,
          footer: "Need anything else?",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        shouldSimulate
      )
    );

    return { handled: true, reason: "Lead capture completed", phone, replies };
  }

  // Unrecognized non-greeting message: logged in inbox without spamming,
  // and if this is a brand-new enquiry outside menu keywords, still trigger immediate 2-flow sequence
  if (isNew) {
    await executeImmediateTwoFlows(currentLead.id);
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
