import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { attachmentSchema } from "./office/attachments";
import { assistantSchema, entrySchema } from "./office/model";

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
    const { analyzeSurveyFiles } = await import("./office/survey.server");
    return analyzeSurveyFiles(context.supabase, context.userId, data);
  });
