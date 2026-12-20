# Impiegata V2 — Checklist operativa migrazione cloud

Stato: **preparata, da eseguire tramite Lovable**.
Riferimento tecnico completo: [`lovable-cloud-persistence-spec.md`](lovable-cloud-persistence-spec.md).
Obiettivo: passare dallo snapshot JSON transitorio (`__office_extensions__` in `assistant_skills`) alle tabelle normalizzate `office_*`, senza perdere dati e senza toccare le tabelle core.

> Regola: nessuna modifica manuale a `supabase/migrations/` o `drizzle/`. Lo schema lo applica Lovable.

---

## 0. Prima di iniziare

- [ ] Esportare un backup JSON per ogni ufficio reale (Controllo → Esporta).
- [ ] Salvare una copia dello snapshot cloud attuale:
  ```sql
  select user_id, assistant_id, content, updated_at
  from public.assistant_skills
  where assistant_id in ('__office_extensions__', '__office_handoffs__')
  order by user_id;
  ```
- [ ] Verificare che `main` sia sincronizzato con Lovable e che il working tree sia pulito.
- [ ] Avere accesso al progetto Lovable/Supabase con permesso di modificare lo schema.
- [ ] (Opzionale, indipendente) Configurare Google OAuth seguendo [`google-oauth-setup.md`](google-oauth-setup.md).

---

## 1. Chiedere a Lovable l'applicazione dello schema

Inviare a Lovable il prompt della specifica (§9), allegando il documento completo come riferimento:

> Applica la migrazione `office_workspace_cloud` usando il DDL di questa specifica. Crea le tabelle `office_suppliers`, `office_inventory_items`, `office_surveys`, `office_installations`, `office_documents`, `office_after_sales`, `office_automation_rules`, `office_handoffs`, `office_activities`, `office_legacy_imports`; abilita RLS con isolamento `user_id`; crea indici univoci parziali su `(user_id, legacy_id)`; crea trigger per `updated_at` e `revision`; crea le funzioni `office_owns_client`, `office_owns_job`, `office_owns_supplier` e la RPC atomica `office_inventory_adjust`. Non modificare le tabelle core esistenti. Aggiorna i tipi Supabase generati. Al termine riporta l'elenco di tabelle, indici, vincoli, funzioni, policy e grant creati.

Lovable deve riportare al termine: tabelle, indici, vincoli, funzioni, policy e grant creati. Conservare il riepilogo nel ticket/commit message.

### 1.1 Aggiunte rispetto alla specifica

- `office_surveys.attachments jsonb not null default '[]'::jsonb`: la scheda rilievo salva ora gli allegati (nome, path Storage, tipo, dimensione, max 6). Senza questa colonna la migrazione perderebbe i riferimenti ai file. In alternativa, solo se Lovable lo preferisce, conservarli in `photo_refs` come JSON testuale documentato.
- Nessun'altra collezione dello snapshot richiede colonne aggiuntive: i campi restano quelli della mappa §4.1.

---

## 2. Verifiche strutturali (SQL)

Eseguire nel SQL editor di Supabase. Ogni controllo deve dare l'esito indicato.

```sql
-- 1. Le 10 tabelle esistono
select tablename from pg_tables
where schemaname = 'public' and tablename like 'office_%' order by 1;
-- atteso: office_activities, office_after_sales, office_automation_rules,
--         office_documents, office_handoffs, office_installations,
--         office_inventory_items, office_legacy_imports, office_suppliers, office_surveys

-- 2. RLS attiva su tutte
select relname, relrowsecurity from pg_class
where relnamespace = 'public'::regnamespace and relname like 'office_%' and relkind = 'r';
-- atteso: relrowsecurity = true per ogni riga

-- 3. Indici univoci legacy
select indexname from pg_indexes
where schemaname = 'public' and indexname like 'office_%_legacy' order by 1;
-- atteso: 9 indici (8 tabelle + office_activities)

-- 4. Trigger revisione/updated_at
select event_object_table, trigger_name from information_schema.triggers
where trigger_name like 'office_%_touch' order by 1;

-- 5. Policy
select tablename, policyname from pg_policies
where schemaname = 'public' and tablename like 'office_%' order by 1, 2;

-- 6. Funzioni
select proname from pg_proc
where proname in ('office_touch_row','office_owns_client','office_owns_job',
                  'office_owns_supplier','office_inventory_adjust')
order by 1;
-- atteso: 5 funzioni

-- 7. anon non ha permessi
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where grantee = 'anon' and table_name like 'office_%';
-- atteso: nessuna riga

-- 8. Le tabelle core sono invariate
select count(*) from information_schema.tables
where table_schema = 'public' and table_name in
  ('clients','jobs','appointments','invoices','price_items','email_drafts',
   'assistant_skills','office_messages','office_settings');
-- atteso: 9
```

---

## 3. Verifiche funzionali (RLS, trigger, RPC)

Sostituire `<UUID-A>` e `<UUID-B>` con due utenti reali. Ogni blocco termina con `rollback`: nessun dato di prova resta nel database.

```sql
-- Isolamento tra utenti e trigger revisione
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<UUID-A>","role":"authenticated"}', true);
insert into public.office_suppliers (user_id, name) values ('<UUID-A>', 'Fornitore A');
update public.office_suppliers set name = 'Fornitore A2' where name = 'Fornitore A';
select name, revision from public.office_suppliers where name = 'Fornitore A2';
-- atteso: revision = 2
select set_config('request.jwt.claims', '{"sub":"<UUID-B>","role":"authenticated"}', true);
select count(*) from public.office_suppliers;                         -- atteso: 0
update public.office_suppliers set name = 'Hack' where name = 'Fornitore A2'; -- atteso: 0 righe
delete from public.office_suppliers where name = 'Fornitore A2';      -- atteso: 0 righe
rollback;

-- Riferimenti cross-user rifiutati
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<UUID-B>","role":"authenticated"}', true);
insert into public.office_surveys (user_id, job_title, client_id)
values ('<UUID-B>', 'Rilievo', '<UUID-CLIENTE-DI-A>');
-- atteso: errore di policy (new row violates row-level security policy)
rollback;

-- Cambio user_id rifiutato dal trigger
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<UUID-A>","role":"authenticated"}', true);
update public.office_suppliers set user_id = '<UUID-B>';
-- atteso: errore 'user_id cannot be changed'
rollback;

-- Magazzino atomico e idempotente
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<UUID-A>","role":"authenticated"}', true);
insert into public.office_inventory_items (user_id, sku, name, quantity)
values ('<UUID-A>', 'SKU-TEST', 'Vite test', 10) returning id;           -- copiare <ITEM>
select quantity from public.office_inventory_adjust('<ITEM>', -3, '<OP-1>'); -- 7
select quantity from public.office_inventory_adjust('<ITEM>', -3, '<OP-1>'); -- 7 (replay)
select quantity from public.office_inventory_adjust('<ITEM>', -8, '<OP-2>'); -- 0 (mai negativo)
rollback;
```

- [ ] `office_activities` consente solo `select, insert` all'utente autenticato (nessun update/delete).
- [ ] I tipi Supabase rigenerati includono le nuove tabelle (`npx tsc --noEmit` deve restare verde).

---

## 4. Migrazione dei dati

Procedura della specifica (§4.2). Da implementare nei server function, non a mano in SQL.

### 4.1 Mappa sorgente → destinazione

| Snapshot (`WorkspaceExtensions`) | Tabella normalizzata      | Note                                            |
| -------------------------------- | ------------------------- | ----------------------------------------------- |
| `suppliers`                      | `office_suppliers`        | `legacy_id = id` locale                         |
| `inventory`                      | `office_inventory_items`  | risolvere `supplier_id` dopo i fornitori        |
| `surveys`                        | `office_surveys`          | allegati: serve la colonna `attachments` (§1.1) |
| `installations`                  | `office_installations`    |                                                 |
| `documents`                      | `office_documents`        | `url` solo http(s)                              |
| `afterSales`                     | `office_after_sales`      |                                                 |
| `automations`                    | `office_automation_rules` | default `auto-1..3` senza duplicati             |
| `handoffs`                       | `office_handoffs`         | oggi nel record `__office_handoffs__`           |
| `activities`                     | `office_activities`       | append-only                                     |
| marker di migrazione             | `office_legacy_imports`   | hash SHA-256 della chiave di scope              |

### 4.2 Passi

- [ ] Validare il JSON con `workspaceExtensionsSchema`; se invalido non cancellare nulla e consentire l'export manuale.
- [ ] Calcolare l'hash della chiave di scope (`ufficio_v2_ext:<userId>`, legacy email solo per l'utente corrente).
- [ ] Importare nell'ordine: fornitori → magazzino → rilievi → posa → documenti → post-vendita → automazioni → handoff → attività.
- [ ] Inserire con `legacy_id = id locale` e `on conflict (user_id, legacy_id) do nothing`.
- [ ] Risolvere `client_id`/`job_id` solo su match univoco normalizzato; altrimenti `null` conservando il testo.
- [ ] Riportare per collezione `imported`, `skipped`, `errors`, `mappings`.
- [ ] Al termine aggiornare `office_legacy_imports` e scrivere il marker locale `ufficio_v2_ext_migrated:<userId>`.
- [ ] **Non cancellare** `ufficio_v2_ext:<userId>` per almeno una release.
- [ ] Rieseguire l'import: nessun duplicato, nessuna sovrascrittura.

Conteggi di controllo (prima/dopo):

```sql
-- atteso: conteggi uguali al numero di righe dello snapshot (meno eventuali duplicati)
select
  (select count(*) from public.office_suppliers where user_id = '<UUID>') as suppliers,
  (select count(*) from public.office_inventory_items where user_id = '<UUID>') as inventory,
  (select count(*) from public.office_surveys where user_id = '<UUID>') as surveys,
  (select count(*) from public.office_installations where user_id = '<UUID>') as installations,
  (select count(*) from public.office_documents where user_id = '<UUID>') as documents,
  (select count(*) from public.office_after_sales where user_id = '<UUID>') as after_sales,
  (select count(*) from public.office_automation_rules where user_id = '<UUID>') as automations,
  (select count(*) from public.office_handoffs where user_id = '<UUID>') as handoffs,
  (select count(*) from public.office_activities where user_id = '<UUID>') as activities;
```

---

## 5. Cutover e rollback

- [ ] Implementare repository e server function della specifica (§4.1), mantenendo `WorkspaceExtensions` come tipo UI.
- [ ] Tenere lo snapshot `__office_extensions__` in sola lettura come fallback per una release.
- [ ] Verificare che la demo resti su `localStorage` e non venga mai migrata.
- [ ] Dopo la verifica completa, rimuovere il marker e la cache locale solo nella release successiva.

Rollback: le righe nuove sono additive e lo snapshot non viene cancellato, quindi basta disattivare il nuovo repository e tornare allo snapshot. Nessun dato viene perso.

---

## 6. Matrice dei test

| #   | Test (specifica §8)                           | Dove                               | Stato oggi                    |
| --- | --------------------------------------------- | ---------------------------------- | ----------------------------- |
| 1   | Migrazione completa + doppia esecuzione       | dopo import, con fake/DB reale     | da fare                       |
| 2   | Retry dopo errore parziale                    | dopo import                        | da fare                       |
| 3   | JSON corrotto non cancella la chiave          | `workspace-extensions.test.ts`     | parziale (parse + storage)    |
| 4   | Demo e `personal` mai migrati                 | dopo import                        | da fare                       |
| 5   | RLS con due utenti e anon                     | SQL §3                             | dopo DDL                      |
| 6   | Riferimenti cross-user rifiutati              | SQL §3                             | dopo DDL                      |
| 7   | Soft delete visibile/nascosto                 | dopo repository                    | da fare                       |
| 8   | Update con revisione stale → conflitto        | `workspace-extensions.test.ts`     | parziale (conflitto snapshot) |
| 9   | Replay outbox idempotente                     | `office-cloud-extensions.test.tsx` | parziale (salvataggio cloud)  |
| 10  | Due incrementi concorrenti di magazzino       | SQL §3 + test repository           | dopo DDL                      |
| 11  | Backup export/import, secondo import          | `office-backup.test.ts`            | parziale                      |
| 12  | Backup non sovrascrive dati esistenti         | dopo import                        | da fare                       |
| 13  | UI Operazioni, Controllo, Team, cliente, chat | test UI esistenti                  | parziale                      |
| 14  | Demo invariata                                | `office-ui.test.tsx`               | ✅                            |
| 15  | Test esistenti mantenuti                      | suite completa                     | ✅                            |
| 16  | TypeScript, ESLint, build                     | comandi progetto                   | ✅                            |

Contratto snapshot → tabelle bloccato da `src/test/workspace-migration-contract.test.ts`: se si aggiunge una collezione allo snapshot senza una tabella di destinazione, il test fallisce e ricorda di aggiornare questa checklist.

---

## 7. Criteri di accettazione

La migrazione è conclusa quando:

1. Lovable ha applicato lo schema e riportato l'elenco di oggetti creati.
2. Tutti i controlli di §2 e §3 passano.
3. L'import legacy è stato eseguito due volte senza duplicati e senza perdite.
4. Backup export/import resta compatibile.
5. L'app funziona su Operazioni, Controllo, Team e scheda cliente con i nuovi dati.
6. Suite test, `npx tsc --noEmit`, `npm run lint` e `npm run build` sono verdi.
7. `localStorage` e lo snapshot restano disponibili per una release di sicurezza.
