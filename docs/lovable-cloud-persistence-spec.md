# Impiegata V2 — Specifica definitiva persistenza cloud

Stato: **pronta per applicazione tramite Lovable**.
Ambito: estensioni operative oggi in `localStorage`.
Vincolo: questa specifica non modifica le tabelle core esistenti (`clients`, `jobs`, `appointments`, `invoices`, `price_items`, `email_drafts`, `assistant_skills`, `office_messages`, `office_settings`).

---

## 1. Obiettivi e invarianti

1. Supabase/Lovable Cloud è la fonte di verità per gli utenti autenticati.
2. La demo resta locale e non viene mai migrata.
3. Nessun dato viene sovrascritto durante la migrazione legacy.
4. Ogni riga è isolata da `user_id` e protetta da RLS.
5. Le operazioni di magazzino sono atomiche e sicure in concorrenza.
6. Ogni operazione offline ha un `operation_id` univoco e replay idempotente.
7. Le revisioni impediscono sovrascritture concorrenti.
8. Le cancellazioni sono soft delete (`deleted_at`) e si propagano tra dispositivi.
9. Il backup JSON attuale resta compatibile, incluso il campo `extensions`.
10. `localStorage` viene conservato per almeno una release dopo migrazione verificata.

---

## 2. Tabelle da creare

Tutte le tabelle operative condividono queste colonne:

```sql
id                uuid primary key default gen_random_uuid()
user_id           uuid not null references auth.users(id) on delete cascade
legacy_id         text null
revision          integer not null default 1 check (revision > 0)
last_operation_id uuid null
created_at        timestamptz not null default now()
updated_at        timestamptz not null default now()
deleted_at        timestamptz null
```

Regole comuni:

- `legacy_id` contiene l'ID proveniente da `localStorage` o dal backup.
- indice univoco parziale `(user_id, legacy_id) where legacy_id is not null`;
- indice operativo `(user_id, created_at desc, id)`;
- `last_operation_id` serve a riconoscere il replay della stessa operazione offline;
- `revision` viene incrementata solo dal trigger server-side;
- `user_id` non può essere modificato dopo l'inserimento.

### 2.1 `office_suppliers`

Campi specifici:

```text
name             text not null, lunghezza 1..300
category         text not null default 'Serramenti'
contact          text not null default ''
phone            text not null default ''
email            text not null default ''
lead_time_days   integer not null default 15 check (lead_time_days >= 0)
notes            text not null default ''
```

### 2.2 `office_inventory_items`

Campi specifici:

```text
sku              text not null, lunghezza 1..120
name             text not null, lunghezza 1..300
category         text not null default 'Ferramenta'
supplier         text not null default ''
supplier_id      uuid null references office_suppliers(id) on delete set null
quantity         numeric(12,2) not null default 0 check (quantity >= 0)
min_quantity     numeric(12,2) not null default 2 check (min_quantity >= 0)
unit             text not null default 'pz'
```

### 2.3 `office_surveys`

Campi specifici:

```text
job_title        text not null
client_name      text not null default ''
survey_date      date null
dimensions       text not null default ''
status           text not null default 'Da eseguire'
                 check (status in ('Da eseguire','Eseguito','Verificato'))
photo_refs       text not null default ''
notes            text not null default ''
client_id        uuid null references clients(id) on delete set null
job_id           uuid null references jobs(id) on delete set null
```

### 2.4 `office_installations`

Campi specifici:

```text
job_title         text not null
client_name       text not null default ''
installation_date date null
crew              text not null default 'Squadra A'
status            text not null default 'Pianificata'
                  check (status in ('Pianificata','In corso','Collaudata'))
notes             text not null default ''
client_id         uuid null references clients(id) on delete set null
job_id            uuid null references jobs(id) on delete set null
```

### 2.5 `office_documents`

Campi specifici:

```text
title            text not null
category         text not null default 'Altro'
                 check (category in ('Preventivo PDF','Rilievo','Ordine fornitore','Fattura interna','Garanzia','Altro'))
related_to       text not null default ''
document_date    date null
notes            text not null default ''
url              text not null default ''
                 check (url = '' or url ~* '^https?://[^[:space:]]+$')
client_id        uuid null references clients(id) on delete set null
job_id           uuid null references jobs(id) on delete set null
```

### 2.6 `office_after_sales`

Campi specifici:

```text
client_name      text not null
job_title        text not null default ''
issue            text not null
priority         text not null default 'Normale'
                 check (priority in ('Normale','Alta'))
status           text not null default 'Aperto'
                 check (status in ('Aperto','Programmato','Risolto'))
opened_at        date null
client_id        uuid null references clients(id) on delete set null
job_id           uuid null references jobs(id) on delete set null
```

### 2.7 `office_automation_rules`

Campi specifici:

```text
name                   text not null
trigger                text not null
action                 text not null
assistant_id           text not null
                       check (assistant_id in ('sofia','giulia','elena','marta'))
enabled                boolean not null default true
requires_confirmation  boolean not null default true check (requires_confirmation)
```

I tre default (`auto-1`, `auto-2`, `auto-3`) vengono creati con `legacy_id` deterministico.

### 2.8 `office_handoffs`

Campi specifici:

```text
from_assistant   text not null check (from_assistant in ('sofia','giulia','elena','marta'))
to_assistant     text not null check (to_assistant in ('sofia','giulia','elena','marta'))
title            text not null
context          text not null default ''
related_client   text not null default ''
related_job      text not null default ''
status           text not null default 'Da prendere in carico'
                 check (status in ('Da prendere in carico','In lavorazione','Completato'))
client_id        uuid null references clients(id) on delete set null
job_id           uuid null references jobs(id) on delete set null
```

`created_at` è la data del passaggio di consegne.

### 2.9 `office_activities`

Tabella append-only:

```text
id           uuid primary key default gen_random_uuid()
user_id      uuid not null references auth.users(id) on delete cascade
legacy_id    text null
at           timestamptz not null default now()
actor        text not null default ''
action       text not null
detail       text not null default ''
created_at   timestamptz not null default now()
```

Nessun `revision`, `updated_at`, `deleted_at` o update client. Indice:

```sql
create index office_activities_owner on office_activities(user_id, at desc, id);
create unique index office_activities_legacy on office_activities(user_id, legacy_id)
  where legacy_id is not null;
```

Retention consigliata: mostra le ultime 80/200; pulizia oltre 12 mesi tramite job service_role.

### 2.10 `office_legacy_imports`

Tabella di supporto alla migrazione:

```text
user_id          uuid not null references auth.users(id) on delete cascade
source_key_hash  text not null
source_kind      text not null check (source_kind in ('user_id','email'))
imported_counts  jsonb not null default '{}'::jsonb
last_error       text null
completed_at     timestamptz null
primary key (user_id, source_key_hash)
```

Non salva mai email in chiaro: `source_key_hash` è SHA-256 della chiave di scope.

---

## 3. DDL completo proposto

> Da applicare tramite Lovable, non modificando manualmente `supabase/migrations` o `drizzle/`.

```sql
-- Funzioni comuni

create or replace function public.office_touch_row()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed';
  end if;
  new.updated_at := now();
  new.revision := old.revision + 1;
  return new;
end;
$$;

create or replace function public.office_owns_client(p_user_id uuid, p_client_id uuid)
returns boolean
language sql stable
set search_path = public
as $$
  select p_client_id is null or exists (
    select 1 from public.clients c
    where c.id = p_client_id and c.user_id = p_user_id
  );
$$;

create or replace function public.office_owns_job(p_user_id uuid, p_job_id uuid)
returns boolean
language sql stable
set search_path = public
as $$
  select p_job_id is null or exists (
    select 1 from public.jobs j
    where j.id = p_job_id and j.user_id = p_user_id
  );
$$;

create or replace function public.office_owns_supplier(p_user_id uuid, p_supplier_id uuid)
returns boolean
language sql stable
set search_path = public
as $$
  select p_supplier_id is null or exists (
    select 1 from public.office_suppliers s
    where s.id = p_supplier_id and s.user_id = p_user_id and s.deleted_at is null
  );
$$;

-- Tabelle

create table public.office_suppliers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  name text not null check (char_length(btrim(name)) between 1 and 300),
  category text not null default 'Serramenti',
  contact text not null default '',
  phone text not null default '',
  email text not null default '',
  lead_time_days integer not null default 15 check (lead_time_days >= 0),
  notes text not null default '',
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_inventory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  sku text not null check (char_length(btrim(sku)) between 1 and 120),
  name text not null check (char_length(btrim(name)) between 1 and 300),
  category text not null default 'Ferramenta',
  supplier text not null default '',
  supplier_id uuid references public.office_suppliers(id) on delete set null,
  quantity numeric(12,2) not null default 0 check (quantity >= 0),
  min_quantity numeric(12,2) not null default 2 check (min_quantity >= 0),
  unit text not null default 'pz',
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_surveys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  job_title text not null,
  client_name text not null default '',
  survey_date date,
  dimensions text not null default '',
  status text not null default 'Da eseguire'
    check (status in ('Da eseguire','Eseguito','Verificato')),
  photo_refs text not null default '',
  notes text not null default '',
  client_id uuid references public.clients(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_installations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  job_title text not null,
  client_name text not null default '',
  installation_date date,
  crew text not null default 'Squadra A',
  status text not null default 'Pianificata'
    check (status in ('Pianificata','In corso','Collaudata')),
  notes text not null default '',
  client_id uuid references public.clients(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  title text not null,
  category text not null default 'Altro'
    check (category in ('Preventivo PDF','Rilievo','Ordine fornitore','Fattura interna','Garanzia','Altro')),
  related_to text not null default '',
  document_date date,
  notes text not null default '',
  url text not null default ''
    check (url = '' or url ~* '^https?://[^[:space:]]+$'),
  client_id uuid references public.clients(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_after_sales (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  client_name text not null,
  job_title text not null default '',
  issue text not null,
  priority text not null default 'Normale'
    check (priority in ('Normale','Alta')),
  status text not null default 'Aperto'
    check (status in ('Aperto','Programmato','Risolto')),
  opened_at date,
  client_id uuid references public.clients(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  name text not null,
  trigger text not null,
  action text not null,
  assistant_id text not null
    check (assistant_id in ('sofia','giulia','elena','marta')),
  enabled boolean not null default true,
  requires_confirmation boolean not null default true check (requires_confirmation),
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_handoffs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  from_assistant text not null
    check (from_assistant in ('sofia','giulia','elena','marta')),
  to_assistant text not null
    check (to_assistant in ('sofia','giulia','elena','marta')),
  title text not null,
  context text not null default '',
  related_client text not null default '',
  related_job text not null default '',
  status text not null default 'Da prendere in carico'
    check (status in ('Da prendere in carico','In lavorazione','Completato')),
  client_id uuid references public.clients(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  revision integer not null default 1 check (revision > 0),
  last_operation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.office_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  legacy_id text,
  at timestamptz not null default now(),
  actor text not null default '',
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create table public.office_legacy_imports (
  user_id uuid not null references auth.users(id) on delete cascade,
  source_key_hash text not null,
  source_kind text not null check (source_kind in ('user_id','email')),
  imported_counts jsonb not null default '{}'::jsonb,
  last_error text,
  completed_at timestamptz,
  primary key (user_id, source_key_hash)
);

-- Indici

create unique index office_suppliers_legacy on public.office_suppliers(user_id, legacy_id)
  where legacy_id is not null;
create index office_suppliers_owner on public.office_suppliers(user_id, created_at desc, id)
  where deleted_at is null;

create unique index office_inventory_legacy on public.office_inventory_items(user_id, legacy_id)
  where legacy_id is not null;
create index office_inventory_owner on public.office_inventory_items(user_id, name, id)
  where deleted_at is null;
create index office_inventory_supplier on public.office_inventory_items(user_id, supplier_id)
  where deleted_at is null;

create unique index office_surveys_legacy on public.office_surveys(user_id, legacy_id)
  where legacy_id is not null;
create index office_surveys_owner on public.office_surveys(user_id, survey_date desc, id)
  where deleted_at is null;

create unique index office_installations_legacy on public.office_installations(user_id, legacy_id)
  where legacy_id is not null;
create index office_installations_owner on public.office_installations(user_id, installation_date desc, id)
  where deleted_at is null;

create unique index office_documents_legacy on public.office_documents(user_id, legacy_id)
  where legacy_id is not null;
create index office_documents_owner on public.office_documents(user_id, document_date desc, id)
  where deleted_at is null;

create unique index office_after_sales_legacy on public.office_after_sales(user_id, legacy_id)
  where legacy_id is not null;
create index office_after_sales_owner on public.office_after_sales(user_id, opened_at desc, id)
  where deleted_at is null;

create unique index office_automation_rules_legacy on public.office_automation_rules(user_id, legacy_id)
  where legacy_id is not null;
create index office_automation_rules_owner on public.office_automation_rules(user_id, created_at desc, id)
  where deleted_at is null;

create unique index office_handoffs_legacy on public.office_handoffs(user_id, legacy_id)
  where legacy_id is not null;
create index office_handoffs_owner on public.office_handoffs(user_id, created_at desc, id)
  where deleted_at is null;

create unique index office_activities_legacy on public.office_activities(user_id, legacy_id)
  where legacy_id is not null;
create index office_activities_owner on public.office_activities(user_id, at desc, id);

-- Trigger revisione/updated_at

create trigger office_suppliers_touch before update on public.office_suppliers
for each row execute function public.office_touch_row();
create trigger office_inventory_touch before update on public.office_inventory_items
for each row execute function public.office_touch_row();
create trigger office_surveys_touch before update on public.office_surveys
for each row execute function public.office_touch_row();
create trigger office_installations_touch before update on public.office_installations
for each row execute function public.office_touch_row();
create trigger office_documents_touch before update on public.office_documents
for each row execute function public.office_touch_row();
create trigger office_after_sales_touch before update on public.office_after_sales
for each row execute function public.office_touch_row();
create trigger office_automation_rules_touch before update on public.office_automation_rules
for each row execute function public.office_touch_row();
create trigger office_handoffs_touch before update on public.office_handoffs
for each row execute function public.office_touch_row();

-- RLS

alter table public.office_suppliers enable row level security;
alter table public.office_inventory_items enable row level security;
alter table public.office_surveys enable row level security;
alter table public.office_installations enable row level security;
alter table public.office_documents enable row level security;
alter table public.office_after_sales enable row level security;
alter table public.office_automation_rules enable row level security;
alter table public.office_handoffs enable row level security;
alter table public.office_activities enable row level security;
alter table public.office_legacy_imports enable row level security;

create policy office_suppliers_own on public.office_suppliers
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy office_inventory_own on public.office_inventory_items
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.office_owns_supplier(user_id, supplier_id)
);

create policy office_surveys_own on public.office_surveys
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.office_owns_client(user_id, client_id)
  and public.office_owns_job(user_id, job_id)
);

create policy office_installations_own on public.office_installations
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.office_owns_client(user_id, client_id)
  and public.office_owns_job(user_id, job_id)
);

create policy office_documents_own on public.office_documents
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.office_owns_client(user_id, client_id)
  and public.office_owns_job(user_id, job_id)
);

create policy office_after_sales_own on public.office_after_sales
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.office_owns_client(user_id, client_id)
  and public.office_owns_job(user_id, job_id)
);

create policy office_automation_rules_own on public.office_automation_rules
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy office_handoffs_own on public.office_handoffs
for all to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and public.office_owns_client(user_id, client_id)
  and public.office_owns_job(user_id, job_id)
);

create policy office_activities_read on public.office_activities
for select to authenticated
using (user_id = (select auth.uid()));

create policy office_activities_insert on public.office_activities
for insert to authenticated
with check (user_id = (select auth.uid()));

create policy office_legacy_imports_own on public.office_legacy_imports
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- Grants

grant select, insert, update, delete on
  public.office_suppliers,
  public.office_inventory_items,
  public.office_surveys,
  public.office_installations,
  public.office_documents,
  public.office_after_sales,
  public.office_automation_rules,
  public.office_handoffs,
  public.office_legacy_imports
to authenticated;

grant select, insert on public.office_activities to authenticated;
grant all on
  public.office_suppliers,
  public.office_inventory_items,
  public.office_surveys,
  public.office_installations,
  public.office_documents,
  public.office_after_sales,
  public.office_automation_rules,
  public.office_handoffs,
  public.office_activities,
  public.office_legacy_imports
to service_role;

revoke all on
  public.office_suppliers,
  public.office_inventory_items,
  public.office_surveys,
  public.office_installations,
  public.office_documents,
  public.office_after_sales,
  public.office_automation_rules,
  public.office_handoffs,
  public.office_activities,
  public.office_legacy_imports
from anon, public;

revoke all on function public.office_owns_client(uuid, uuid) from public, anon;
revoke all on function public.office_owns_job(uuid, uuid) from public, anon;
revoke all on function public.office_owns_supplier(uuid, uuid) from public, anon;
grant execute on function public.office_owns_client(uuid, uuid) to authenticated;
grant execute on function public.office_owns_job(uuid, uuid) to authenticated;
grant execute on function public.office_owns_supplier(uuid, uuid) to authenticated;

-- RPC magazzino atomico e idempotente

create or replace function public.office_inventory_adjust(
  p_item_id uuid,
  p_delta numeric,
  p_operation_id uuid
)
returns public.office_inventory_items
language plpgsql
security invoker
set search_path = public
as $$
declare
  result public.office_inventory_items;
begin
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then
    raise exception 'invalid inventory delta' using errcode = '22023';
  end if;

  -- Replay idempotente della stessa operazione.
  select * into result
  from public.office_inventory_items
  where id = p_item_id
    and user_id = (select auth.uid())
    and last_operation_id = p_operation_id;

  if found then
    return result;
  end if;

  update public.office_inventory_items
     set quantity = greatest(0, quantity + p_delta),
         last_operation_id = p_operation_id
   where id = p_item_id
     and user_id = (select auth.uid())
     and deleted_at is null
  returning * into result;

  if not found then
    raise exception 'inventory item not found' using errcode = 'P0002';
  end if;

  return result;
end;
$$;

revoke all on function public.office_inventory_adjust(uuid, numeric, uuid) from public, anon;
grant execute on function public.office_inventory_adjust(uuid, numeric, uuid) to authenticated;
```

---

## 4. Contratti applicativi

### 4.1 Server functions

Ogni server function deve:

- usare `requireSupabaseAuth`;
- derivare `user_id` da `context.userId`;
- validare input con Zod;
- non accettare `user_id` dal client;
- restituire errore strutturato, non un booleano generico.

Operazioni previste:

```text
getWorkspaceExtensions()                  -> WorkspaceExtensions + revisioni
upsertWorkspaceRow(collection, row, operationId, expectedRevision?)
softDeleteWorkspaceRow(collection, id, operationId, expectedRevision)
adjustInventory(itemId, delta, operationId)
importLegacyWorkspace(payload, sourceKeyHash, sourceKind)
restoreWorkspaceBackup(payload)
```

Regole:

- `upsertWorkspaceRow` con `id` assente: insert con UUID client-side.
- `upsertWorkspaceRow` con `id` presente: update condizionale su `revision = expectedRevision`.
- se `last_operation_id = operationId`, l'operazione è già stata applicata: restituire la riga corrente senza errore.
- se la revisione non coincide: restituire `conflict` con la riga server corrente.
- `softDeleteWorkspaceRow`: impostare `deleted_at`, incrementare revision, salvare `last_operation_id`.
- `adjustInventory`: usare esclusivamente la RPC atomica.

### 4.2 Migrazione legacy

Chiavi lette:

```text
ufficio_v2_ext:<userId>
ufficio_v2_ext:<email>       solo come legacy dell'utente corrente
```

Chiavi ignorate sempre:

```text
ufficio_v2_ext:demo
ufficio_v2_ext:personal
qualsiasi altra chiave
```

Procedimento:

1. Validare il JSON con `workspaceExtensionsSchema`.
2. Se invalido: non cancellare nulla, mostrare errore, consentire export manuale.
3. Hash SHA-256 della chiave di scope per `office_legacy_imports`.
4. Importare in ordine:
   - `suppliers`
   - `inventory` (risolvendo `supplier_id`)
   - `surveys`
   - `installations`
   - `documents`
   - `afterSales`
   - `automations`
   - `handoffs`
   - `activities`
5. Ogni riga usa `legacy_id = id locale`.
6. Inserimento con `on conflict (user_id, legacy_id) do nothing`.
7. Risoluzione riferimenti:
   - confronto normalizzato con `clients.name` e `jobs.title`;
   - solo match univoco;
   - altrimenti `client_id`/`job_id` restano `null` e si conserva il testo originale.
8. Risposta per collezione: `imported`, `skipped`, `errors`, `mappings`.
9. Dopo successo:
   - aggiornare `office_legacy_imports`;
   - scrivere marker locale `ufficio_v2_ext_migrated:<userId>` con hash sorgente e conteggi;
   - **non cancellare** `ufficio_v2_ext:<userId>` per almeno una release.
10. Se il marker esiste ma il contenuto locale è cambiato:
    - eseguire import incrementale idempotente;
    - le righe con stesso `legacy_id` non vengono sovrascritte;
    - riportare eventuali conflitti.

Automazioni default:

- creare `auto-1`, `auto-2`, `auto-3` solo se non esiste già una riga con lo stesso `legacy_id`;
- usare la stessa forma di `emptyWorkspaceExtensions()`;
- nessuna duplicazione al secondo avvio.

### 4.3 Backup JSON

Il formato esistente resta invariato:

```json
{
  "exportedAt": "...",
  "version": "impiegata-v2",
  "settings": {},
  "summary": {},
  "skills": [],
  "items": {},
  "extensions": {}
}
```

Regole:

- export cloud → stesso campo `extensions` con le 9 collezioni;
- per le righe cloud usare `id = legacy_id ?? id`;
- import backup → stesso endpoint idempotente della migrazione legacy;
- secondo import non crea duplicati;
- nessuna sovrascrittura di righe esistenti;
- backup con ID non UUID resta valido.

---

## 5. Offline, outbox e conflitti

### 5.1 IndexedDB

Database: `impiegata-v2`.

Store:

```text
workspace_cache
  key: userId
  value: { extensions, cachedAt, source: "cloud" }

outbox
  keyPath: operation_id
  indexes: userId, status, createdAt
  value: {
    operation_id: uuid,
    userId: uuid,
    collection: string,
    rowId: uuid,
    type: "insert" | "update" | "delete" | "inventory_delta",
    payload: object,
    baseRevision: number | null,
    createdAt: string,
    attempts: number,
    lastError: string | null
  }

migration_state
  key: userId
  value: { sourceHash, importedCounts, completedAt }
```

`operation_id` è generato con `crypto.randomUUID()` e non viene mai riutilizzato.

### 5.2 Replay

- Al ritorno online: leggere outbox ordine `createdAt`, raggruppare per utente.
- Per ogni operazione:
  - inviare `operationId`;
  - se server risponde `already_applied` → rimuovere da outbox;
  - se `conflict` → non rimuovere, mostrare risoluzione;
  - se errore di rete → incrementare `attempts`, mantenere in coda;
  - se errore definitivo → mantenere con `lastError`, mostrare all'utente.
- Insert: `rowId` è l'UUID della riga; replay non duplica.
- Update/delete: `last_operation_id` riconosce il replay.
- Inventory: RPC atomica con `p_operation_id`.

### 5.3 Conflitti

- Update normale: richiede `expectedRevision`.
- Revisione diversa: `conflict` con riga server.
- UI:
  - mantieni versione cloud;
  - applica la mia modifica come nuova revisione;
  - annulla.
- Delete: se la riga non esiste più, considerare l'operazione completata.
- Inventory: delta atomico, nessun conflitto distruttivo; revisione usata solo per UI.

### 5.4 Modalità offline

- Lettura: cloud se online; altrimenti snapshot IndexedDB con banner `Modalità offline`.
- Scrittura: aggiornamento ottimistico + outbox.
- Demo: localStorage, nessuna coda cloud.
- Alla riconnessione: flush outbox, refetch cloud, invalidazione React Query.
- Cache React Query key: `["office-extensions", userId]`; pulizia su logout/cambio account.

---

## 6. Compatibilità con il codice esistente

- `WorkspaceExtensions` resta il tipo di interfaccia UI.
- `updateExtensions(updater, activity)` resta la firma principale:
  - in demo: comportamento locale attuale;
  - in cloud: calcola il diff tra stato precedente e successivo per collezione,
    applica aggiornamento ottimistico e invia/accoda le operazioni;
  - le attività nuove vengono inserite in `office_activities`;
  - le voci rimosse diventano soft delete.
- `loadUserWorkspaceExtensions` e `saveWorkspaceExtensions` restano per demo e migrazione legacy.
- `mergeWorkspaceExtensions` resta per backup/demo e non viene usato per sovrascrivere il cloud.
- `extensionsReady` viene usato per bloccare le interazioni finché il workspace cloud non è caricato.
- `storageWarning` resta per errori di cache locale; gli errori cloud usano un avviso dedicato.

---

## 7. Verifica obbligatoria dopo l'applicazione della migrazione

Prima di implementare repository e UI, verificare su Lovable/Supabase:

1. Le 10 tabelle esistono con tutte le colonne.
2. Tutti gli indici univoci parziali `(user_id, legacy_id)` esistono.
3. I trigger incrementano `revision` e aggiornano `updated_at`.
4. `user_id` non è modificabile.
5. RLS attiva su tutte le tabelle.
6. `anon` non può leggere né scrivere.
7. Utente A non vede e non modifica righe di utente B.
8. Utente A non può referenziare clienti/lavori/fornitori di utente B.
9. `office_activities` consente solo SELECT/INSERT a `authenticated`.
10. `office_inventory_adjust` è atomica e idempotente.
11. `office_summary` e le tabelle core restano invariate.
12. I tipi Supabase generati includono le nuove tabelle.

---

## 8. Test da eseguire dopo l'implementazione

1. Migrazione legacy completa e doppia esecuzione senza duplicati.
2. Retry dopo errore parziale.
3. JSON locale corrotto non cancella la chiave.
4. Demo e `personal` mai migrati.
5. RLS con due utenti e anon.
6. Riferimenti cross-user rifiutati.
7. Soft delete visibile/nascosto correttamente.
8. Update con revisione stale → conflitto.
9. Replay outbox idempotente.
10. Due incrementi concorrenti di magazzino.
11. Backup export/import e secondo import senza duplicati.
12. Backup non sovrascrive dati esistenti.
13. UI Operazioni, Controllo, Team, scheda cliente, chat handoff, backup.
14. Demo invariata.
15. Test esistenti mantenuti.
16. TypeScript, ESLint sui file modificati, build.

---

## 9. Prompt sintetico per Lovable

> Applica la migrazione `office_workspace_cloud` usando il DDL di questa specifica. Crea le tabelle `office_suppliers`, `office_inventory_items`, `office_surveys`, `office_installations`, `office_documents`, `office_after_sales`, `office_automation_rules`, `office_handoffs`, `office_activities`, `office_legacy_imports`; abilita RLS con isolamento `user_id`; crea indici univoci parziali su `(user_id, legacy_id)`; crea trigger per `updated_at` e `revision`; crea le funzioni `office_owns_client`, `office_owns_job`, `office_owns_supplier` e la RPC atomica `office_inventory_adjust`. Non modificare le tabelle core esistenti. Aggiorna i tipi Supabase generati. Al termine riporta l'elenco di tabelle, indici, vincoli, funzioni, policy e grant creati.
