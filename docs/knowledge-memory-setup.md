# Memoria persistente e Knowledge Base — attivazione cloud

Questa funzione richiede una migrazione Lovable Cloud **non ancora applicata** in questo repository
(le cartelle `supabase/migrations/` e `drizzle/` sono gestite da Lovable e non vanno modificate a mano).

## Cosa fare in Lovable

1. Apri il progetto in Lovable con il connettore Lovable Cloud attivo.
2. Chiedi a Lovable di applicare lo schema contenuto in
   [`docs/migrations/20261217_knowledge_memory.sql`](./migrations/20261217_knowledge_memory.sql):
   tabelle `knowledge_*`, RLS per-utente, trigger `updated_at`, bucket Storage privato
   `office-knowledge` e relative policy.
3. Verifica che il segreto server `LOVABLE_API_KEY` sia configurato in Lovable Cloud
   (necessario per OCR/vision, trascrizione audio, embedding e analisi documentale AI).
   Senza chiave l'app resta funzionante: estrazione testo locale, ricerca testuale,
   upload e CRUD memoria; le funzioni AI vengono segnalate come non disponibili.
4. Esegui il deploy dell'app.

## Sicurezza

- Tutte le tabelle hanno RLS `user_id = auth.uid()`.
- Il bucket `office-knowledge` è privato e accessibile solo al proprietario del path
  `{user_id}/{document_id}/{file}`. Il download avviene tramite URL firmati a scadenza.
- I file vengono validati lato server con controllo MIME, magic bytes, limiti di dimensione,
  protezione path traversal e ZIP bomb prima dell'elaborazione.
- I contenuti caricati sono trattati come dati non fidati e non vengono mai eseguiti.
- Le chiamate server applicano validazione Zod e rate limit per utente.
