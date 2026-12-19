# Impiegata V2 — Ufficio Virtuale Intelligente

Gestionale per una ditta di serramenti, box doccia e parapetti con quattro impiegate virtuali
specializzate (Segreteria, Commerciale, Amministrazione, Ufficio tecnico), ciascuna con il proprio
file `skill.md`.

L'app è pensata per un uso personale/aziendale con account separati: i dati di ogni utente sono
protetti da autenticazione Supabase/Lovable Cloud e da RLS. Le impiegate AI preparano bozze e
proposte, ma nessuna modifica ai dati o invio viene eseguito senza conferma esplicita.

## Stack e compatibilità Lovable

- **Framework**: TanStack Start + React 19 + TypeScript + Vite
- **Template Lovable**: `.lovable/project.json` (`tanstack_start_ts_current`)
- **Configurazione build**: `@lovable.dev/vite-tanstack-config`
- **Backend**: Supabase (Lovable Cloud) con auth, RLS e server functions
- **AI**: Lovable AI Gateway (`@lovable.dev/ai-gateway`) con fallback offline deterministico
- **Output produzione**: Nitro preset `cloudflare-module` (Cloudflare Workers)

Il progetto è già compatibile con l'ambiente Lovable/TanStack Start: non è necessaria alcuna
migrazione di framework o runtime.

## Requisiti

- Node.js 22+ (o Bun 1.4+)
- Un progetto Supabase/Lovable Cloud con lo schema core applicato
- Per l'AI live: `LOVABLE_API_KEY` configurata solo lato server/Lovable Cloud

## Avvio locale

```sh
# Con Bun (lockfile incluso) oppure con npm
bun install
# npm install

cp .env.example .env
# Compila .env con i valori pubblici del tuo progetto Supabase.
# NON committare .env: è già ignorato da Git.
bun run dev   # oppure npm run dev
```

Il file `.env` deve contenere solo le variabili pubbliche del client:

```dotenv
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_SUPABASE_PROJECT_ID=<project-id>
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_PROJECT_ID=<project-id>
```

Le variabili server-only (`LOVABLE_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `LOVABLE_CRON_SECRET`)
vanno inserite solo nei secret di Lovable Cloud / Cloudflare, mai in `.env` committati o nel codice
client. Vedi `.env.example` e `docs/cloudflare-deploy.md`.

## Comandi

| Comando                           | Uso                                             |
| --------------------------------- | ----------------------------------------------- |
| `npm run dev`                     | Avvia il server di sviluppo Vite/TanStack Start |
| `npm run build`                   | Build produzione Cloudflare in `.output/`       |
| `npm run preview`                 | Anteprima build Cloudflare (usa Wrangler)       |
| `npx tsc --noEmit`                | Controllo TypeScript                            |
| `npm run test` / `npx vitest run` | Test Vitest                                     |
| `npm run lint`                    | ESLint + Prettier                               |
| `npm run format`                  | Formattazione Prettier                          |

Verifiche complete prima di pubblicare:

```sh
npx tsc --noEmit
npx vitest run
npm run lint
npm run build
```

## Rotte principali

| Rota                | Descrizione                                                               |
| ------------------- | ------------------------------------------------------------------------- |
| `/`                 | Landing page B2B; redirect automatico all'ufficio se la sessione è attiva |
| `/auth`             | Login/registrazione email e Google (`?mode=signup` apre la registrazione) |
| `/demo/$section`    | Demo locale con dati di esempio (nessun dato reale)                       |
| `/ufficio/$section` | Ufficio autenticato dell'utente                                           |

Sezioni dell'ufficio: `panoramica`, `impiegate`, `clienti`, `lavori`, `listino`, `agenda`,
`fatture`, `email`, `operazioni`, `controllo`, `collegamenti`, `impostazioni`.

## Persistenza dati

- **Dati core** (`clients`, `jobs`, `appointments`, `invoices`, `price_items`, `email_drafts`,
  `assistant_skills`, `office_messages`, `office_settings`): Supabase/Lovable Cloud con RLS
  `user_id = auth.uid()`. Le migrazioni sono in `drizzle/migrations/` e vanno applicate tramite
  Lovable, senza modificarle a mano.
- **Estensioni operative** (fornitori, magazzino, rilievi, posa, archivio documentale,
  post-vendita, automazioni, registro attività): per gli utenti autenticati sono sincronizzate su
  Lovable Cloud come snapshot JSON validato con revisione nel record riservato
  `__office_extensions__` di `assistant_skills` (RLS per utente, controllo di concorrenza). Il
  `localStorage` per `userId` resta come cache/fallback offline (la demo è solo locale) e le
  estensioni sono incluse nei backup JSON e nel ripristino. La migrazione alle tabelle
  normalizzate è descritta in
  [`docs/lovable-cloud-persistence-spec.md`](docs/lovable-cloud-persistence-spec.md) e va applicata
  tramite Lovable.
- **Passaggi di consegne**: per gli utenti autenticati sono salvati su Lovable Cloud nel record
  riservato `__office_handoffs__` di `assistant_skills` (RLS per utente, massimo 40 elementi) e
  inclusi in esportazione/ripristino backup; nella demo restano nel `localStorage`.
- **Profilo aziendale esteso** (P.IVA/CF, sede, logo, IBAN, condizioni di pagamento, diciture
  documenti, configurazione connettori): oltre ai campi core di `office_settings`, viene salvato
  in un record JSON riservato (`__company_profile__`) in `assistant_skills`, protetto dalla stessa
  RLS per utente e incluso nei backup. Il record è filtrato dall'elenco impiegate e dai prompt AI.
  Quando Lovable aggiungerà le colonne dedicate a `office_settings`, il profilo potrà essere
  spostato senza cambiare l'interfaccia.

## Onboarding e configurazione aziendale

Al primo accesso di un nuovo account l'app mostra un wizard in 3 passaggi (anagrafica ditta,
settore operativo, dati fiscali/documenti) prima di aprire l'ufficio vuoto; è possibile anche
scegliere "Configura più tardi". I dati sono modificabili in **Impostazioni → Dati azienda e
configurazione**, che include anche l'**Hub connessioni API** (Google Workspace/Gmail, Google
Calendar, WhatsApp Business/Twilio) con campi per i dati non segreti. Le chiavi private restano
nei secret di Lovable Cloud/Cloudflare e non vengono mai salvate nel browser né esportate.

Per attivare l'accesso Google reale (Client ID/Secret, redirect URL e scope Gmail/Calendar/Rubrica)
segui la guida passo passo in [`docs/google-oauth-setup.md`](docs/google-oauth-setup.md).

## Sicurezza e regole operative

- Tutte le server functions usano `requireSupabaseAuth`; `user_id` è derivato dalla sessione.
- Le tabelle Supabase hanno RLS attiva e policy per solo proprietario.
- Le chiavi server-only non sono mai importate nel bundle client.
- Import backup: validazione Zod, deduplica lato server, nessuna sovrascrittura di righe esistenti.
- Cancellazioni ed eliminazioni richiedono conferma esplicita.
- AI: contesto limitato all'ufficio dell'utente, output validato, nessuna azione automatica;
  senza `LOVABLE_API_KEY` risponde un assistente offline deterministico.
- Rate limit per utente su chat, analisi preventivi/sopralluoghi e operazioni Knowledge;
  upload Knowledge validati lato server con limiti di dimensione e magic bytes.

## Deploy e import su Lovable

1. Carica/pubblica il repository GitHub (`main`) e importalo in Lovable oppure aprilo nel progetto
   Lovable collegato.
2. Verifica in Lovable Cloud che le variabili pubbliche Supabase (`VITE_*`, `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY`) siano configurate e che lo schema core/RLS sia applicato.
3. Configura i secret server (`LOVABLE_API_KEY`, `LOVABLE_CRON_SECRET`, eventuale
   `SUPABASE_SERVICE_ROLE_KEY`) solo nella dashboard Lovable/Cloudflare.
4. Esegui `npm run build` e verifica l'output `.output/server/wrangler.json`.

Istruzioni dettagliate per Cloudflare Workers e variabili d'ambiente:
[`docs/cloudflare-deploy.md`](docs/cloudflare-deploy.md).
