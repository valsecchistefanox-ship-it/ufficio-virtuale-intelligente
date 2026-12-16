import { GatewayError } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { executeWithFallback } from "./ai-provider.server";
import { readOffice } from "./data.server";
import { isMissingColumnError, PROPOSAL_COLUMN_HINT } from "./db-errors";
import type { TeamHandoff } from "./collaboration";
import { assistants } from "./model";

export async function answerOffice(
  db: SupabaseClient<Database>,
  userId: string,
  assistant: (typeof assistants)[number],
  message: string,
  handoffs: TeamHandoff[] = [],
) {
  const office = await readOffice(db, userId, "panoramica");
  const skill =
    office.skills.find((s) => s.assistant_id === assistant.id)?.content ?? assistant.skill;

  const { data: history, error } = await db
    .from("office_messages")
    .select("role,content")
    .eq("user_id", userId)
    .eq("assistant_id", assistant.id)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(16);
  if (error) throw error;

  const today = new Date().toISOString().slice(0, 10);

  // Persist the user message before calling the provider: a failed attempt
  // must not erase what the user wrote.
  const userSaved = await db.from("office_messages").insert([
    {
      user_id: userId,
      assistant_id: assistant.id,
      role: "user",
      content: message,
    },
  ]);
  if (userSaved.error) throw userSaved.error;

  try {
    const { answer, provider } = await executeWithFallback({
      assistant,
      office,
      skill,
      history: (history ?? []).reverse(),
      message,
      today,
      handoffs,
    });

    const proposal: Json = answer.draft ? { ...answer.draft } : null;
    const saved = await db.from("office_messages").insert([
      {
        user_id: userId,
        assistant_id: assistant.id,
        role: "assistant",
        content: answer.reply,
        proposal,
      },
    ]);
    if (saved.error) throw saved.error;

    return {
      ...answer,
      provider,
      error: null,
    };
  } catch (error) {
    if (error instanceof GatewayError) {
      console.error("Office AI", error.code, error.httpStatus, error.ids);
    } else {
      console.error("Office AI", error);
    }
    const schemaIssue = isMissingColumnError(error, "proposal");
    return {
      reply: "",
      draft: null,
      handoff: null,
      provider: "offline-assistant" as const,
      error: schemaIssue
        ? PROPOSAL_COLUMN_HINT
        : "L’impiegata non ha completato la risposta. Il tuo messaggio è ancora qui: puoi riprovare. Nessun dato aziendale è stato modificato.",
    };
  }
}
