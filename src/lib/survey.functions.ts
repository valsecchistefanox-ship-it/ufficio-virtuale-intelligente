import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { attachmentSchema } from "./office/attachments";
import { assistantSchema, entrySchema } from "./office/model";
import { enforceRateLimit } from "./knowledge/rate-limit";

export const analyzeSurvey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      entry: entrySchema,
      attachments: z.array(attachmentSchema).min(1).max(6),
      request: z.string().trim().min(1).max(3000),
      assistantId: assistantSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    enforceRateLimit("analysis", context.userId);
    const { analyzeSurveyFiles } = await import("./office/survey.server");
    const result = await analyzeSurveyFiles(context.supabase, context.userId, data);

    // Keep confirmed attachment references on the existing job so they remain
    // available in the quote history. New (unsaved) quotes have no id yet.
    if (data.entry.id) {
      const { data: job, error } = await context.supabase
        .from("jobs")
        .select("attachments")
        .eq("id", data.entry.id)
        .eq("user_id", context.userId)
        .maybeSingle();
      if (error) {
        console.warn("Survey attachments not loaded", error.message);
      } else if (job) {
        const existing: Json[] = Array.isArray(job.attachments) ? job.attachments : [];
        const byPath = new Map<string, Json>();
        for (const item of existing) {
          if (item && typeof item === "object" && !Array.isArray(item) && "path" in item) {
            const path = (item as { path?: unknown }).path;
            if (typeof path === "string") byPath.set(path, item);
          }
        }
        for (const attachment of data.attachments) {
          byPath.set(attachment.path, attachment as unknown as Json);
        }
        const { error: updateError } = await context.supabase
          .from("jobs")
          .update({ attachments: Array.from(byPath.values()) })
          .eq("id", data.entry.id)
          .eq("user_id", context.userId);
        if (updateError) console.warn("Survey attachments not stored", updateError.message);
      }
    }
    return result;
  });
