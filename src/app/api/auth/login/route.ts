import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { fakePasswordCheck, hashPassword, needsRehash, startSession, toUserView, verifyPassword } from "@/server/auth";
import { HttpError, json, rateLimit, readJson, route } from "@/server/http";
import { resetBucket } from "@/server/ratelimit";

const Body = z.object({
  email: z.string().trim().toLowerCase().max(254).email("Enter a valid email"),
  password: z.string().min(1, "Password is required").max(200),
});

export const POST = route(async (req) => {
  const body = await readJson(req, Body, 16 * 1024);
  // brute-force guard: per client IP and per account (so a botnet can't hammer one mailbox either)
  rateLimit(req, "login", { account: body.email });
  const user = db.select().from(schema.users).where(eq(schema.users.email, body.email)).get();
  if (!user) {
    // same scrypt work as a real check: timing doesn't reveal whether the email has an account
    await fakePasswordCheck(body.password);
    throw new HttpError(401, "Email or password is incorrect");
  }
  if (!(await verifyPassword(body.password, user.passwordHash))) {
    throw new HttpError(401, "Email or password is incorrect");
  }
  resetBucket("login", "account", body.email);
  if (needsRehash(user.passwordHash)) {
    const passwordHash = await hashPassword(body.password);
    db.update(schema.users).set({ passwordHash }).where(eq(schema.users.id, user.id)).run();
  }
  await startSession(user.id);
  return json({ user: toUserView(user) });
});
