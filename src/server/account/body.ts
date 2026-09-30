import "server-only";
import { z, type ZodType } from "zod";
import { badRequest, readJson } from "@/server/http";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/components/account/types";

/** Small JSON form body validated with `schema`; a 400 carries the first issue's plain message (no field paths). */
export async function readForm<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const raw = await readJson(req, z.unknown(), 16 * 1024);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? "Please check the form and try again.");
  return parsed.data;
}

/** A password being checked (any content, bounded). */
export const PasswordInput = z.string().min(1, "Enter your password.").max(MAX_PASSWORD_LENGTH, "That password is too long.");

/** A new password: same rules as sign-up. */
export const NewPassword = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`)
  .max(MAX_PASSWORD_LENGTH, `Use at most ${MAX_PASSWORD_LENGTH} characters.`)
  .refine((p) => p.trim().length >= MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} non-space characters.`);
