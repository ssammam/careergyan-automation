import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { processCareerGyanMessage } from "@/lib/careergyan-flows";

const simulateSchema = z.object({
  phone: z.string().min(8).default("919876543210"),
  name: z.string().default("Aarav"),
  text: z.string().default(""),
  buttonPayload: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireRole(["admin", "manager", "care"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const body = await req.json();
    const parsed = simulateSchema.parse(body);

    const result = await processCareerGyanMessage({
      from: parsed.phone,
      incomingText: parsed.text,
      buttonPayload: parsed.buttonPayload,
      profileName: parsed.name,
      simulateOnly: true,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Simulation failed" },
      { status: 400 }
    );
  }
}
