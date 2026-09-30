import "server-only";
import { getProfile } from "@/server/queries";
import type { User } from "@/server/db/schema";
import type { AccountView } from "@/components/account/types";
import { currentSessionId, listSessions } from "./sessions";

/**
 * Account & privacy (/account): change password, signed-in devices, export, delete resume, delete account.
 * Routes live in src/app/api/account/*; shapes in src/components/account/types.ts.
 */
export { changePassword, assertPassword, wrongPassword } from "./password";
export { currentSessionId, listSessions, revokeOtherSessions, revokeSession, sessionHandle } from "./sessions";
export { deleteAccount, deleteResume } from "./delete";
export { exportChunks, exportStream, hasAccount, EXPORT_FORMAT, EXPORT_VERSION } from "./export";
export { limitAccountWrite, limitExport, limitPasswordCheck } from "./limits";

/** Initial data for the /account page. Call from a server component or route handler (reads the cookie). */
export async function getAccountView(user: User): Promise<AccountView> {
  const profile = getProfile(user.id);
  const hasResume = Boolean(profile.resume || profile.resumeText || profile.resumeFileName);
  return {
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    resume: hasResume ? { fileName: profile.resumeFileName ?? null, updatedAt: profile.updatedAt } : null,
    sessions: listSessions(user.id, await currentSessionId()),
  };
}
