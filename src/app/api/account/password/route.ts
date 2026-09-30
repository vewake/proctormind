import { z } from "zod";
import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { NewPassword, PasswordInput, readForm } from "@/server/account/body";
import { limitPasswordCheck } from "@/server/account/limits";
import { changePassword } from "@/server/account/password";
import { currentSessionId, listSessions } from "@/server/account/sessions";
import { resetBucket } from "@/server/ratelimit";
import type { ChangePasswordResponse } from "@/components/account/types";

const Body = z
  .object({ currentPassword: PasswordInput, newPassword: NewPassword })
  .refine((b) => b.newPassword !== b.currentPassword, {
    message: "Pick a password that's different from your current one.",
    path: ["newPassword"],
  });

/**
 * POST /api/account/password { currentPassword, newPassword } → ChangePasswordResponse
 * Checks the current password (constant time, sign-in rate limits), stores the new hash and signs out every
 * other device; this one stays signed in.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = await readForm(req, Body);
  limitPasswordCheck(req, user);
  const keep = await currentSessionId();
  const { signedOut } = await changePassword(user, body.currentPassword, body.newPassword, keep);
  // they proved they know the password: a later sign-in shouldn't be slowed by earlier typos
  resetBucket("login", "account", user.email);
  return json<ChangePasswordResponse>({ ok: true, signedOut, sessions: listSessions(user.id, keep) });
});
