-- Impiegata V2 — Memoria persistente, Knowledge Base e RAG
-- Versione: 2026-12-17
-- APPLICARE TRAMITE LOVABLE (non modificare supabase/migrations/ o drizzle/ a mano).
--
-- Include:
--   1. tabelle knowledge_* con user_id + RLS per-riga
--   2. bucket Storage privato "office-knowledge" + policy per-utente
--   3. trigger updated_at e indici di ricerca/filtro
--
-- Tutte le tabelle sono isolate per utente tramite RLS (auth.uid() = user_id).
-- La visibilità tra impiegate (workspace / assistant / personal) è applicata
-- lato server dopo il filtro RLS.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Funzione comune updated_at (senza toccare user_id)
-- ---------------------------------------------------------------------------
create or replace function public.knowledge_touch_row()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Memorie
-- ---------------------------------------------------------------------------
create table if not exists public.knowledge_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope text not null default 'workspace'
    check (scope in ('workspace', 'assistant', 'personal')),
  assistant_id text null
    check (assistant_id is null or assistant_id in ('sofia', 'giulia', 'elena', 'marta')),
  memory_type text not null default 'semantic'
    check (memory_type in (
      'semantic', 'episodic', 'technical', 'documental', 'preference',
      'decision', 'procedure', 'issue', 'solution', 'error',
      'conversation', 'business'
    )),
  title text not null check (char_length(btrim(title)) between 1 and 300),
  content text not null check (char_length(btrim(content)) between 1 and 8000),
  source_type text not null default 'user_declared'
    check (source_type in (
      'verified', 'user_declared', 'document_extracted',
      'ai_hypothesis', 'obsolete', 'conflict'
    )),
  source_ref jsonb not null default '{}'::jsonb,
  confidence numeric(4,3) not null default 0.85
    check (confidence >= 0 and confidence <= 1),
  status text not null default 'active'
    check (status in ('active', 'superseded', 'conflict', 'obsolete', 'forgotten')),
  fingerprint text not null,
  version integer not null default 1 check (version > 0),
  supersedes_id uuid null references public.knowledge_memories(id) on delete set null,
  conflict_group text null,
  client_id uuid null references public.clients(id) on delete set null,
  job_id uuid null references public.jobs(id) on delete set null,
  source_document_id uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null,
  constraint knowledge_memories_scope_assistant check (
    scope = 'workspace' or assistant_id is not null or scope = 'personal'
  )
);

create index if not exists knowledge_memories_owner_updated
  on public.knowledge_memories (user_id, updated_at desc, id);
create index if not exists knowledge_memories_owner_scope
  on public.knowledge_memories (user_id, scope, status);
create index if not exists knowledge_memories_fingerprint
  on public.knowledge_memories (user_id, fingerprint);
create index if not exists knowledge_memories_client
  on public.knowledge_memories (client_id) where client_id is not null;
create index if not exists knowledge_memories_job
  on public.knowledge_memories (job_id) where job_id is not null;
create index if not exists knowledge_memories_conflict
  on public.knowledge_memories (user_id, conflict_group) where conflict_group is not null;

drop trigger if exists knowledge_memories_touch on public.knowledge_memories;
create trigger knowledge_memories_touch
  before update on public.knowledge_memories
  for each row execute function public.knowledge_touch_row();

-- Cronologia versioni memoria (provenienza e modifiche)
create table if not exists public.knowledge_memory_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid not null references public.knowledge_memories(id) on delete cascade,
  version integer not null check (version > 0),
  title text not null,
  content text not null,
  source_type text not null,
  status text not null,
  changed_by text not null default 'user',
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (memory_id, version)
);
create index if not exists knowledge_memory_versions_owner
  on public.knowledge_memory_versions (user_id, memory_id, version desc);

-- ---------------------------------------------------------------------------
-- Documenti, immagini, audio, video, fotogrammi
-- ---------------------------------------------------------------------------
create table if not exists public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 300),
  sanitized_name text not null,
  mime_type text not null default 'application/octet-stream',
  detected_mime text null,
  media_type text not null default 'document'
    check (media_type in ('document', 'image', 'audio', 'video', 'frame')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 209715200),
  sha256 text null,
  storage_path text not null unique,
  status text not null default 'pending_upload'
    check (status in ('pending_upload', 'uploaded', 'processing', 'ready', 'unsupported', 'failed')),
  processing_stage text not null default 'upload',
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  error_message text null,
  extracted_text text null,
  extracted_metadata jsonb not null default '{}'::jsonb,
  client_id uuid null references public.clients(id) on delete set null,
  job_id uuid null references public.jobs(id) on delete set null,
  assistant_id text null
    check (assistant_id is null or assistant_id in ('sofia', 'giulia', 'elena', 'marta')),
  analysis_mode text not null default 'manual' check (analysis_mode in ('auto', 'manual')),
  parent_document_id uuid null references public.knowledge_documents(id) on delete cascade,
  frame_timestamp_seconds numeric(12,2) null check (frame_timestamp_seconds is null or frame_timestamp_seconds >= 0),
  embedding_status text not null default 'pending'
    check (embedding_status in ('pending', 'ready', 'unavailable', 'skipped', 'failed')),
  indexed_at timestamptz null,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null
);

create index if not exists knowledge_documents_owner_created
  on public.knowledge_documents (user_id, created_at desc, id);
create index if not exists knowledge_documents_owner_type
  on public.knowledge_documents (user_id, media_type, status) where deleted_at is null;
create index if not exists knowledge_documents_parent
  on public.knowledge_documents (parent_document_id) where parent_document_id is not null;
create index if not exists knowledge_documents_sha
  on public.knowledge_documents (user_id, sha256) where sha256 is not null;
create index if not exists knowledge_documents_client
  on public.knowledge_documents (client_id) where client_id is not null;
create index if not exists knowledge_documents_job
  on public.knowledge_documents (job_id) where job_id is not null;

drop trigger if exists knowledge_documents_touch on public.knowledge_documents;
create trigger knowledge_documents_touch
  before update on public.knowledge_documents
  for each row execute function public.knowledge_touch_row();

-- Versioni documento (metadati + hash revisione)
create table if not exists public.knowledge_document_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  version integer not null default 1 check (version > 0),
  sha256 text null,
  size_bytes bigint not null default 0,
  storage_path text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (document_id, version)
);
create index if not exists knowledge_document_versions_owner
  on public.knowledge_document_versions (user_id, document_id, version desc);

-- Analisi AI/OCR/vision (anche stato unavailable)
create table if not exists public.knowledge_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  analysis_type text not null
    check (analysis_type in ('document_extraction', 'ocr', 'vision', 'video_summary', 'transcription', 'embedding')),
  provider text not null default 'local',
  model text not null default 'deterministic',
  status text not null default 'completed'
    check (status in ('completed', 'failed', 'unavailable')),
  result jsonb not null default '{}'::jsonb,
  text_content text null,
  error_message text null,
  created_at timestamptz not null default now()
);
create index if not exists knowledge_analyses_owner_document
  on public.knowledge_analyses (user_id, document_id, created_at desc);

-- Trascrizioni audio/video
create table if not exists public.knowledge_transcriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  provider text not null default 'lovable-gateway',
  model text not null,
  language text null,
  text text not null,
  segments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists knowledge_transcriptions_owner_document
  on public.knowledge_transcriptions (user_id, document_id, created_at desc);

-- Chunk + embedding (array double precision per non legare la dimensione al modello)
create table if not exists public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null check (char_length(content) > 0),
  token_count integer not null default 1 check (token_count > 0),
  metadata jsonb not null default '{}'::jsonb,
  embedding double precision[] null,
  embedding_model text null,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);
create index if not exists knowledge_chunks_owner_document
  on public.knowledge_chunks (user_id, document_id, chunk_index);
create index if not exists knowledge_chunks_embedding_model
  on public.knowledge_chunks (user_id, embedding_model);

-- Collegamenti entità (clienti / lavori / documenti / memorie)
create table if not exists public.knowledge_entity_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null check (source_type in ('memory', 'document')),
  source_id uuid not null,
  entity_type text not null check (entity_type in ('client', 'job', 'memory', 'document')),
  entity_id uuid not null,
  relation text not null default 'related',
  created_at timestamptz not null default now(),
  unique (user_id, source_type, source_id, entity_type, entity_id, relation)
);
create index if not exists knowledge_entity_links_owner_source
  on public.knowledge_entity_links (user_id, source_type, source_id);
create index if not exists knowledge_entity_links_owner_entity
  on public.knowledge_entity_links (user_id, entity_type, entity_id);

-- Job asincroni con progresso, tentativi e retry
create table if not exists public.knowledge_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid null references public.knowledge_documents(id) on delete cascade,
  job_type text not null
    check (job_type in ('process_document', 'process_image', 'process_audio', 'process_video', 'embed', 'reindex')),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'retrying', 'completed', 'failed', 'canceled')),
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  payload jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  error_message text null,
  next_attempt_at timestamptz null,
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists knowledge_jobs_owner_created
  on public.knowledge_jobs (user_id, created_at desc, id);
create index if not exists knowledge_jobs_document
  on public.knowledge_jobs (document_id) where document_id is not null;

drop trigger if exists knowledge_jobs_touch on public.knowledge_jobs;
create trigger knowledge_jobs_touch
  before update on public.knowledge_jobs
  for each row execute function public.knowledge_touch_row();

-- Audit log append-only
create table if not exists public.knowledge_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  entity_type text not null,
  entity_id uuid null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists knowledge_audit_owner_created
  on public.knowledge_audit (user_id, created_at desc, id);

-- ---------------------------------------------------------------------------
-- RLS: ogni riga privata del proprietario
-- ---------------------------------------------------------------------------
do $$
declare
  table_name text;
  owned_tables text[] := array[
    'knowledge_memories',
    'knowledge_memory_versions',
    'knowledge_documents',
    'knowledge_document_versions',
    'knowledge_analyses',
    'knowledge_transcriptions',
    'knowledge_chunks',
    'knowledge_entity_links',
    'knowledge_jobs',
    'knowledge_audit'
  ];
begin
  foreach table_name in array owned_tables loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format('revoke all on public.%I from anon', table_name);
    execute format('drop policy if exists "%s_select_own" on public.%I', table_name, table_name);
    execute format(
      'create policy "%s_select_own" on public.%I for select to authenticated using (user_id = auth.uid())',
      table_name, table_name
    );
    execute format('drop policy if exists "%s_insert_own" on public.%I', table_name, table_name);
    execute format(
      'create policy "%s_insert_own" on public.%I for insert to authenticated with check (user_id = auth.uid())',
      table_name, table_name
    );
    execute format('drop policy if exists "%s_update_own" on public.%I', table_name, table_name);
    execute format(
      'create policy "%s_update_own" on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      table_name, table_name
    );
    execute format('drop policy if exists "%s_delete_own" on public.%I', table_name, table_name);
    execute format(
      'create policy "%s_delete_own" on public.%I for delete to authenticated using (user_id = auth.uid())',
      table_name, table_name
    );
  end loop;
end;
$$;

-- Audit append-only: nessun update/delete per gli utenti autenticati.
drop policy if exists "knowledge_audit_update_own" on public.knowledge_audit;
drop policy if exists "knowledge_audit_delete_own" on public.knowledge_audit;
revoke update, delete on public.knowledge_audit from authenticated;

-- ---------------------------------------------------------------------------
-- Storage privato: bucket "office-knowledge"
-- Path: {user_id}/{document_id}/{sanitized_name}
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'office-knowledge',
  'office-knowledge',
  false,
  157286400,
  null
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

drop policy if exists "office_knowledge_select_own" on storage.objects;
create policy "office_knowledge_select_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'office-knowledge' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "office_knowledge_insert_own" on storage.objects;
create policy "office_knowledge_insert_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'office-knowledge' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "office_knowledge_update_own" on storage.objects;
create policy "office_knowledge_update_own"
  on storage.objects for update to authenticated
  using (bucket_id = 'office-knowledge' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'office-knowledge' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "office_knowledge_delete_own" on storage.objects;
create policy "office_knowledge_delete_own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'office-knowledge' and (storage.foldername(name))[1] = auth.uid()::text);
