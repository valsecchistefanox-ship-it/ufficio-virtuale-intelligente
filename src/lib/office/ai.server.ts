import { GatewayError } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  executeWithFallback,
  type AIProvider,
  type OfficeChatAttachment,
} from "./ai-provider.server";
import { readOffice } from "./data.server";
import { isMissingColumnError, PROPOSAL_COLUMN_HINT } from "./db-errors";
import { planTeamHandoffs, type TeamHandoff } from "./collaboration";
import { createHandoffsForUser, loadHandoffs } from "./handoffs.server";
import { assistants } from "./model";

export interface AnswerOfficeProviders {
  gatewayProvider?: AIProvider;
  offlineProvider?: AIProvider;
}

export async function answerOffice(
  db: SupabaseClient<Database>,
  userId: string,
  assistant: (typeof assistants)[number],
  message: string,
  providers: AnswerOfficeProviders = {},
  attachments: OfficeChatAttachment[] = [],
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
    .limit(6);
  if (error) throw error;

  const today = new Date().toISOString().slice(0, 10);

  // Persist the user message before calling the provider: a failed attempt
  // must not erase what the user wrote. Gli allegati restano nel messaggio
  // solo come nomi: i dati grezzi non vengono salvati in chat.
  const storedMessage = attachments.length
    ? `${message}\n\n${attachments.map((attachment) => `[Allegato: ${attachment.name}]`).join("\n")}`
    : message;
  const userSaved = await db.from("office_messages").insert([
    {
      user_id: userId,
      assistant_id: assistant.id,
      role: "user",
      content: storedMessage,
    },
  ]);
  if (userSaved.error) throw userSaved.error;

  try {
    const teamHandoffs = await loadHandoffs(db, userId);
    const { retrieveKnowledgeContext } = await import("@/lib/knowledge/service.server");
    const knowledge = await retrieveKnowledgeContext(db, userId, assistant.id, message);
    const { answer, provider } = await executeWithFallback(
      {
        assistant,
        office,
        skill,
        history: (history ?? []).reverse(),
        message,
        today,
        handoffs: teamHandoffs,
        attachments,
        ...(knowledge.context ? { knowledgeContext: knowledge.context } : {}),
      },
      providers.gatewayProvider,
      providers.offlineProvider,
    );
    const safeAnswer = {
      ...answer,
      handoff: answer.handoff && answer.handoff.to !== assistant.id ? answer.handoff : null,
    };

    const proposal: Json = safeAnswer.draft ? { ...safeAnswer.draft } : null;
    let schemaWarning: string | null = null;
    const saved = await db.from("office_messages").insert([
      {
        user_id: userId,
        assistant_id: assistant.id,
        role: "assistant",
        content: safeAnswer.reply,
        proposal,
      },
    ]);
    if (saved.error) {
      if (!isMissingColumnError(saved.error, "proposal")) throw saved.error;
      console.warn("Office chat reply proposal column missing, retrying without it", saved.error);
      const fallbackSaved = await db.from("office_messages").insert([
        {
          user_id: userId,
          assistant_id: assistant.id,
          role: "assistant",
          content: safeAnswer.reply,
        },
      ]);
      if (fallbackSaved.error) throw fallbackSaved.error;
      schemaWarning = PROPOSAL_COLUMN_HINT;
    }

    // L'impiegata inoltra automaticamente alle colleghe competenti il contesto
    // del comando ricevuto (oltre all'eventuale handoff suggerito dall'AI).
    const plannedHandoffs = planTeamHandoffs({
      from: assistant.id,
      message,
      draft: safeAnswer.draft,
      suggestion: safeAnswer.handoff,
    });
    let handoffs = teamHandoffs;
    let createdHandoffs: TeamHandoff[] = [];
    if (plannedHandoffs.length > 0) {
      try {
        const auto = await createHandoffsForUser(
          db,
          userId,
          plannedHandoffs.map((item) => ({
            from: assistant.id,
            to: item.to,
            reason: item.reason,
            message,
          })),
        );
        handoffs = auto.handoffs;
        createdHandoffs = auto.created;
      } catch (handoffError) {
        console.warn("Office auto handoff unavailable", handoffError);
      }
    }

    return {
      ...safeAnswer,
      provider,
      sources: knowledge.hits,
      handoffs,
      createdHandoffs,
      ...(schemaWarning ? { warning: schemaWarning } : {}),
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
      handoffs: [],
      createdHandoffs: [],
      provider: "offline-assistant" as const,
      sources: [],
      error: schemaIssue
        ? PROPOSAL_COLUMN_HINT
        : "L’impiegata non ha completato la risposta. Il tuo messaggio è ancora qui: puoi riprovare. Nessun dato aziendale è stato modificato.",
    };
  }
}
