import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { readDb, UserRole } from "@/lib/storage";

export const SESSION_COOKIE_NAME = "cg_session";

const SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET ||
  "careergyan_default_session_secret_2026";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  exp: number;
}

export function createSessionToken(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}): string {
  const payload: SessionUser = {
    ...user,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionUser;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const decoded = verifySessionToken(token);
  if (!decoded) return null;

  // Ensure user is still active in DB
  const db = await readDb();
  const user = db.users.find((u) => u.id === decoded.id && u.active);
  if (!user) return null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    exp: decoded.exp,
  };
}

export async function requireRole(
  allowedRoles?: UserRole[]
): Promise<{ user: SessionUser } | { errorResponse: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required. Please log in." },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: `Access denied for role: ${user.role}` },
        { status: 403 }
      ),
    };
  }

  return { user };
}
