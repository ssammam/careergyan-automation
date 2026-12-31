import {
  formatPhoneNumber,
  hasWhatsAppCredentials,
  ListSection,
  markWhatsAppAsRead,
  sendWhatsAppButtons,
  sendWhatsAppList,
  sendWhatsAppText,
} from "@/lib/whatsapp";
import {
  appendMessageLog,
  LeadInterest,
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
  simulateOnly: boolean
): Promise<OutboundPreview> {
  const db = await readDb();
  const shouldSimulate =
    simulateOnly || db.settings.simulationMode || !hasWhatsAppCredentials();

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
    await appendMessageLog({
      waMessageId: waId,
      phone: to,
      direction: "outbound",
      type: preview.kind === "text" ? "text" : "interactive",
      content: preview.body,
      status: "sent",
      sentByUserName: "WhatsApp Bot",
      sentByRole: "automation",
    });

    return { ...preview, status: "sent", waMessageId: waId };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Failed to send message";
    await appendMessageLog({
      phone: to,
      direction: "outbound",
      type: preview.kind === "text" ? "text" : "interactive",
      content: preview.body,
      status: "failed",
      sentByUserName: "WhatsApp Bot",
      sentByRole: "automation",
      error: errorMsg,
    });
    return { ...preview, status: "failed", error: errorMsg };
  }
}

export async function processCareerGyanMessage(input: {
  from: string;
  incomingText: string;
  buttonPayload?: string;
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

  if (input.messageId && !simulateOnly) {
    await markWhatsAppAsRead(input.messageId).catch(() => {});
  }

  await appendMessageLog({
    waMessageId: input.messageId,
    phone,
    direction: "inbound",
    type: buttonPayload ? "interactive" : "text",
    content: buttonPayload ? `${incomingText} [${buttonPayload}]` : incomingText,
    status: "delivered",
  });

  // Always record lastInboundAt to keep the 24-hour WhatsApp window accurate
  const { lead: currentLead, isNew } = await upsertLead({
    phone,
    name: profileName,
    lastInboundAt: nowIso,
    source: "whatsapp_inbound",
  });

  const db = await readDb();

  if (!db.settings.autoReplyEnabled && !simulateOnly) {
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
        simulateOnly
      )
    );
    return { handled: true, reason: "Opt-out processed", phone, replies };
  }

  // Payment link quick trigger
  if (
    query === "CG_PAY_100" ||
    lowerText.includes("payment") ||
    lowerText.includes("register") ||
    lowerText.includes("100")
  ) {
    await executeImmediateTwoFlows(currentLead.id, { skipFlow1: true });
    replies.push({
      kind: "text",
      body: `Registration payment link (₹${db.settings.flow2AmountInr}) dispatched: ${db.settings.flow2PaymentLink}`,
      status: simulateOnly || db.settings.simulationMode || !hasWhatsAppCredentials() ? "simulated" : "sent",
    });
    return { handled: true, reason: "₹100 registration link sent", phone, replies };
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
        simulateOnly
      )
    );

    // For brand-new WhatsApp leads, also trigger Flow 2 (₹100 registration link) if enabled
    if (isNew && db.settings.flow2Enabled) {
      await executeImmediateTwoFlows(currentLead.id, { skipFlow1: true });
      replies.push({
        kind: "text",
        body: `Priority Registration (₹${db.settings.flow2AmountInr}): ${db.settings.flow2PaymentLink}`,
        status: simulateOnly || db.settings.simulationMode || !hasWhatsAppCredentials() ? "simulated" : "sent",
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
          body: `CareerGyan Personalized Guidance:\n\n• 1-on-1 Career Counselling for School, UG & Working Professionals\n• Scientific Psychometric & Aptitude Assessment\n• College & Stream Shortlisting across India\n\nExplore more: ${urls.website}`,
          footer: "Choose your next step",
          buttons: [
            { id: "CG_PSYCHOMETRIC", title: "Psychometric Test" },
            { id: "CG_BOOK_CALL", title: "Book Counsellor" },
            { id: "CG_MAIN_MENU", title: "Main Menu" },
          ],
        },
        simulateOnly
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
        simulateOnly
      )
    );

    return { handled: true, reason: "Study abroad flow", phone, replies };
  }

  // Study Abroad Destination Sub-Selections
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

    await upsertLead({
      phone,
      name: profileName,
      interest: "study_abroad",
      subInterest: destination,
      stage: "awaiting_name",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "text",
          body: `Great choice — ${destination} offers strong admissions & scholarship options!\n\nTo connect you with our ${destination} specialist, please reply with your *Full Name* (for example: Rohan Sharma).`,
        },
        simulateOnly
      )
    );

    return { handled: true, reason: `Study abroad destination (${destination})`, phone, replies };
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
        simulateOnly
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
        simulateOnly
      )
    );

    return { handled: true, reason: `Sub-flow: ${chosen.label}`, phone, replies };
  }

  // Flow 4: Book a Counsellor Call (starts 2-step lead capture)
  if (
    query === "CG_BOOK_CALL" ||
    lowerText.includes("book") ||
    lowerText.includes("call") ||
    lowerText.includes("expert") ||
    lowerText.includes("counsellor") ||
    lowerText.includes("counselor")
  ) {
    await upsertLead({
      phone,
      name: profileName,
      interest: currentLead.interest || "book_call",
      subInterest: currentLead.subInterest || "1-on-1 Counselling Call",
      stage: "awaiting_name",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "text",
          body: `Let's schedule your CareerGyan Counselling Call.\n\nStep 1 of 2: Please reply with your *Full Name*.\n\n(You can also book directly online anytime: ${urls.booking})`,
        },
        simulateOnly
      )
    );

    return { handled: true, reason: "Started lead capture (awaiting name)", phone, replies };
  }

  // Lead Capture Step 1 -> Step 2
  if (currentLead.stage === "awaiting_name" && incomingText.length >= 2) {
    await upsertLead({
      phone,
      name: incomingText,
      stage: "awaiting_details",
      lastInboundAt: nowIso,
    });

    replies.push(
      await dispatchReply(
        phone,
        {
          kind: "text",
          body: `Thanks, ${incomingText}!\n\nStep 2 of 2: Please share your *current class / degree, city, and goal* (for example: "Class 12 PCM, Pune - Engineering" or "B.Com graduate, Mumbai - Study Abroad MBA").`,
        },
        simulateOnly
      )
    );

    return { handled: true, reason: "Lead capture name saved, awaiting details", phone, replies };
  }

  // Lead Capture Step 2 -> Complete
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
          body: `Thank you, ${updatedLead.name}! Your CareerGyan enquiry is registered.\n\n• Track: ${updatedLead.subInterest || updatedLead.interest}\n• Profile: ${incomingText}\n• Counsellor Helpline: ${urls.counsellorPhone}\n• Registration Link (₹${db.settings.flow2AmountInr}): ${db.settings.flow2PaymentLink}\n\nOur counsellor will reach out shortly on WhatsApp or call.`,
          footer: "Need anything else?",
          buttons: [{ id: "CG_MAIN_MENU", title: "Main Menu" }],
        },
        simulateOnly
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
