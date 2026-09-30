import { z } from "zod";
import { endSession, requireUser } from "@/server/auth";
import { badRequest, json, route } from "@/server/http";
import { PasswordInput, readForm } from "@/server/account/body";
import { deleteAccount } from "@/server/account/delete";
import { limitPasswordCheck } from "@/server/account/limits";
import { assertPassword } from "@/server/account/password";
import { DELETE_PHRASE, confirmsDeletion } from "@/components/account/types";

const Body = z.object({
  confirmation: z.string().max(320, "That confirmation is too long."),
  password: PasswordInput,
});

/**
 * POST /api/account/delete { confirmation, password } → { ok: true }
 * `confirmation` must be "delete my account" or the account email; the password is checked (sign-in rate
 * limits). Then the user and everything they own is deleted in one transaction and this device's cookie is
 * cleared (every other session row is gone with the account).
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = await readForm(req, Body);
  if (!confirmsDeletion(body.confirmation, user.email)) {
    throw badRequest(`Type “${DELETE_PHRASE}” or your email address to confirm.`);
  }
  limitPasswordCheck(req, user);
  await assertPassword(user, body.password);
  const removed = deleteAccount(user.id);
  await endSession();
  const rows = Object.values(removed).reduce((a, b) => a + b, 0);
  console.log(`[account] deleted account ${user.id} (${rows} rows)`);
  return json({ ok: true as const });
});
