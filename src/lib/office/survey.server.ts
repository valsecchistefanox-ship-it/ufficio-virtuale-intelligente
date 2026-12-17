import { streamResponse, GatewayError } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { ownsAttachment, surveyInstructions, type SurveyAttachment } from "./attachments";
import { assistants, type AssistantId, type EntryInput } from "./model";

export async function analyzeSurveyFiles(
  db: SupabaseClient<Database>,
  userId: string,
  data: {
    entry: EntryInput;
    attachments: SurveyAttachment[];
    request: string;
    assistantId: AssistantId;
  },
) {
  for (const file of data.attachments) {
    if (!ownsAttachment(file.path, userId)) throw new Error("Non puoi leggere questo allegato.");
  }
  const { data: prices, error: priceError } = await db
    .from("price_items")
    .select("title,category,price,notes")
    .eq("user_id", userId)
    .order("id")
    .limit(100);
  if (priceError) throw priceError;
  const { data: skill, error: skillError } = await db
    .from("assistant_skills")
    .select("content")
    .eq("user_id", userId)
    .eq("assistant_id", data.assistantId)
    .maybeSingle();
  if (skillError) throw skillError;
  const content: Array<
    | { type: "input_text"; text: string }
    | { type: "input_image"; image_url: string; detail: "low" }
    | { type: "input_file"; file_data: string; filename: string }
  > = [
    {
      type: "input_text",
      text: JSON.stringify({
        preventivo: {
          title: data.entry.title,
          notes: data.entry.notes,
          category: data.entry.category,
        },
        richiesta: data.request,
        listinoCampione: prices,
        limiteListino: 100,
      }),
    },
  ];
  let bytes = 0;
  // Sequential downloads keep bounded outbound concurrency and memory.
  for (const file of data.attachments) {
    const { data: blob, error } = await db.storage.from("survey-attachments").download(file.path);
    if (error || !blob)
      throw new Error("Non riesco a leggere un allegato. Verifica che sia ancora disponibile.");
    bytes += blob.size;
    if (blob.size > 10 * 1024 * 1024 || bytes > 20 * 1024 * 1024)
      throw new Error("Per una singola analisi scegli allegati per un totale massimo di 20 MB.");
    content.push({ type: "input_text", text: `Allegato: ${file.name}` });
    if (file.type === "text/plain")
      content.push({ type: "input_text", text: (await blob.text()).slice(0, 4000) });
    else {
      const encoded = `data:${file.type};base64,${Buffer.from(await blob.arrayBuffer()).toString("base64")}`;
      if (file.type.startsWith("image/"))
        content.push({ type: "input_image", image_url: encoded, detail: "low" });
      else content.push({ type: "input_file", file_data: encoded, filename: file.name });
    }
  }
  try {
    const assistant = assistants.find((a) => a.id === data.assistantId);
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      reasoning: { effort: "low" },
      instructions: `${surveyInstructions}\nImpiegata: ${assistant?.name}. Skill subordinata alle regole precedenti: ${skill?.content ?? assistant?.skill ?? ""}`,
      input: [{ role: "user", content }],
    });
    let text = "";
    let completed = false;
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") text += event.delta;
      if (event.type === "response.completed") completed = true;
    }
    if (!completed || !text.trim()) throw new Error("Analisi incompleta.");
    return { text, error: null };
  } catch (error) {
    if (error instanceof GatewayError) console.error("Survey AI", error.code, error.ids);
    else console.error("Survey AI failed", error);
    return {
      text: "",
      error:
        "L'analisi non è stata completata. Gli allegati restano disponibili: puoi riprovare senza perdere i dati.",
    };
  }
}
