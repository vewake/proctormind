import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { hashPassword, newId, startSession, toUserView } from "@/server/auth";
import { conflict, json, rateLimit, readJson, route } from "@/server/http";

const Body = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().toLowerCase().max(254).email("Enter a valid email"),
  password: z
    .string()
    .min(8, "Use at least 8 characters")
    .max(200, "Use at most 200 characters")
    .refine((p) => p.trim().length >= 8, "Use at least 8 non-space characters"),
});

export const POST = route(async (req) => {
  const body = await readJson(req, Body, 16 * 1024);
  // account creation per network (and a process-wide ceiling): each account gets its own daily budgets
  rateLimit(req, "signup");
  const existing = db.select().from(schema.users).where(eq(schema.users.email, body.email)).get();
  if (existing) throw conflict("An account with this email already exists");
  const user = {
    id: newId("u_"),
    email: body.email,
    name: body.name,
    passwordHash: await hashPassword(body.password),
  };
  db.insert(schema.users).values(user).run();
  db.insert(schema.profiles).values({ userId: user.id }).run();
  await startSession(user.id);
  const row = db.select().from(schema.users).where(eq(schema.users.id, user.id)).get()!;
  return json({ user: toUserView(row) }, { status: 201 });
});
