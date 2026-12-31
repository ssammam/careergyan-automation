import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { hashPasswordSync, mutateDb, newId, readDb } from "@/lib/storage";

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(["admin", "manager", "care"]),
});

const patchUserSchema = z.object({
  id: z.string(),
  active: z.boolean().optional(),
  role: z.enum(["admin", "manager", "care"]).optional(),
  password: z.string().min(6).optional(),
});

export async function GET() {
  const auth = await requireRole(["admin", "manager"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const db = await readDb();
  const safeUsers = db.users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    active: u.active,
    createdAt: u.createdAt,
  }));
  return NextResponse.json({ users: safeUsers });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(["admin"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const parsed = createUserSchema.parse(await req.json());
    const created = await mutateDb((db) => {
      const exists = db.users.some(
        (u) => u.email.toLowerCase() === parsed.email.trim().toLowerCase()
      );
      if (exists) {
        throw new Error("A user with this email already exists.");
      }

      const user = {
        id: newId("usr"),
        name: parsed.name.trim(),
        email: parsed.email.trim().toLowerCase(),
        passwordHash: hashPasswordSync(parsed.password),
        role: parsed.role,
        active: true,
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        active: user.active,
        createdAt: user.createdAt,
      };
    });

    return NextResponse.json({ user: created });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create user" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireRole(["admin"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const parsed = patchUserSchema.parse(await req.json());
    const updated = await mutateDb((db) => {
      const target = db.users.find((u) => u.id === parsed.id);
      if (!target) return null;
      if (parsed.active !== undefined) target.active = parsed.active;
      if (parsed.role) target.role = parsed.role;
      if (parsed.password) target.passwordHash = hashPasswordSync(parsed.password);
      return {
        id: target.id,
        name: target.name,
        email: target.email,
        role: target.role,
        active: target.active,
      };
    });

    if (!updated) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    return NextResponse.json({ user: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid update" },
      { status: 400 }
    );
  }
}
