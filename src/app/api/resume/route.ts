import { z } from "zod";
import type { ResumeProfile } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { warmPool } from "@/server/generator";
import { HttpError, badRequest, json, rateLimit, readBody, readJson, route } from "@/server/http";
import { llmEnabled } from "@/server/llm";
import {
  MAX_RESUME_BYTES,
  SAMPLE_RESUME_FILE_NAME,
  SAMPLE_RESUME_TEXT,
  extractText,
  parseResume,
  parseResumeImage,
  profileToText,
  saveParsedResume,
} from "@/server/resume";

/**
 * POST /api/resume — multipart `file` (pdf/docx/txt/md/png/jpg/webp) or JSON `{ sample: true }`.
 * Extracts text, parses it (LLM → heuristic fallback; images via vision), stores the profile and
 * recomputes focus areas. Responds `{ profile: ProfileView }`.
 */

const SampleBody = z.object({ sample: z.literal(true) });

export const POST = route(async (req) => {
  const user = await requireUser();
  // parsing costs an LLM (or vision) call and starts background question generation
  rateLimit(req, "resume", { user: user.id });
  const contentType = req.headers.get("content-type") ?? "";

  let fileName: string;
  let text: string;
  let resume: ResumeProfile | null;

  if (contentType.includes("multipart/form-data")) {
    // Capped read (Content-Length checked up front, chunked bodies cut off while streaming): an oversized
    // upload is refused before it is buffered. The multipart envelope gets 64 KB on top of the file.
    const bytes = await readBody(req, MAX_RESUME_BYTES + 64 * 1024, "That file is larger than 5 MB. Please upload a smaller file.");
    let form: FormData;
    try {
      form = await new Response(bytes, { headers: { "content-type": contentType } }).formData();
    } catch {
      throw badRequest("Couldn't read the upload. Please try again.");
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw badRequest("Attach your resume as `file`.");

    const extracted = await extractText(file);
    fileName = extracted.fileName;
    if (extracted.kind === "image") {
      if (!llmEnabled()) {
        throw new HttpError(
          422,
          "Reading resumes from images needs the AI parser, which isn't configured here. Upload a PDF, DOCX or text file instead.",
        );
      }
      resume = await parseResumeImage(extracted.imageDataUrl);
      if (!resume) {
        throw new HttpError(
          422,
          "We couldn't read enough from this image. Try a sharper, well-lit photo or screenshot — or upload a PDF or DOCX.",
        );
      }
      text = profileToText(resume);
    } else {
      text = extracted.text;
      resume = (await parseResume(text)).profile;
    }
  } else {
    await readJson(req, SampleBody, 1024);
    fileName = SAMPLE_RESUME_FILE_NAME;
    text = SAMPLE_RESUME_TEXT;
    resume = (await parseResume(text)).profile;
  }

  const profile = saveParsedResume(user.id, { fileName, text, resume });
  warmQuestionPool(user.id);
  return json({ profile });
});

/** Fire-and-forget: prepare questions tailored to this resume in the background. Never fails the request. */
function warmQuestionPool(userId: string) {
  try {
    warmPool(userId);
  } catch (err) {
    console.warn("[resume] warmPool failed:", err instanceof Error ? err.message : err);
  }
}
