# Impiegata V2 — Preparazione deploy Cloudflare Workers / Lovable

Nessuna credenziale è contenuta in questo documento. I valori reali vanno inseriti
solo nelle variabili d'ambiente di Lovable Cloud e/o nei secret di Cloudflare.

## 1. Build

```sh
npm run build
```

La configurazione Lovable/Nitro produce già il target Cloudflare Workers in `.output/`:

- entry Worker: `.output/server/index.mjs`
- configurazione generata: `.output/server/wrangler.json`
- asset statici: `.output/public/`
- preset: `cloudflare-module`, con `nodejs_compat`

Non modificare manualmente `.output/`: viene rigenerato da ogni build.

## 2. Variabili d'ambiente

### Build-time / client (pubbliche, esposte al browser)

| Variabile                       | Uso                                               |
| ------------------------------- | ------------------------------------------------- |
| `VITE_SUPABASE_URL`             | URL pubblico del progetto Supabase/Lovable Cloud  |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Chiave publishable Supabase (pubblica per design) |
| `VITE_SUPABASE_PROJECT_ID`      | Project id Supabase                               |

Le stesse variabili senza prefisso `VITE_` sono usate lato SSR/Worker:

| Variabile                  | Uso                                                        |
| -------------------------- | ---------------------------------------------------------- |
| `SUPABASE_URL`             | URL backend Supabase                                       |
| `SUPABASE_PUBLISHABLE_KEY` | Chiave publishable per verificare i token e rispettare RLS |

### Solo server (segreti; mai nel bundle client)

| Variabile                      | Obbligatoria                     | Note                                                     |
| ------------------------------ | -------------------------------- | -------------------------------------------------------- |
| `LOVABLE_API_KEY`              | per AI gateway                   | Se assente, l'app usa il fallback offline deterministico |
| `SUPABASE_SERVICE_ROLE_KEY`    | solo se servono operazioni admin | Da non esporre mai al browser                            |
| `LOVABLE_CRON_SECRET`          | per endpoint cron                | Secreto condiviso per `Authorization: Bearer ...`        |
| `LOVABLE_CRON_SECRET_PREVIOUS` | opzionale                        | Rotazione senza downtime                                 |
| `OFFICE_AI_MODEL`              | opzionale                        | Default `openai/gpt-6-astra`                             |

## Anteprima locale della build

Dopo `npm run build`, la build Nitro/Cloudflare si trova in `.output/`. L'anteprima usa
Wrangler, che deve essere disponibile nell'ambiente (installato nel progetto oppure scaricato
da `npx` con rete attiva):

```sh
npm run preview
# equivalente a: nitro preview -> npx wrangler --cwd ./ dev
```

In alternativa puoi avviare direttamente Wrangler dalla cartella generata:

```sh
npx wrangler --cwd .output/server dev
```

In un ambiente senza rete e senza Wrangler installato, `npm run preview` non può avviare il
runtime Cloudflare: usa Lovable Cloud, `npm run dev` per lo sviluppo locale oppure installa
Wrangler in un ambiente con accesso a Internet. Lo sviluppo locale con `npm run dev` non
richiede Wrangler.

## 3. Lovable Cloud

- Le variabili pubbliche `VITE_*` sono gestite da Lovable Cloud.
- `LOVABLE_API_KEY` e gli altri segreti sono iniettati dal gateway/runtime Lovable.
- Se si usa un progetto Supabase esterno, configurare le variabili in Lovable/Cloudflare,
  non in `.env` versionato.
- La migrazione dello schema va applicata tramite Lovable (vedi
  `docs/lovable-cloud-persistence-spec.md`), non modificando `supabase/migrations/` o
  `drizzle/`.

## 4. Cloudflare Workers

1. Collegare il repository o caricare l'output della build.
2. Build command: `npm run build`.
3. Deploy dall'output Nitro generato con Wrangler dalla cartella che contiene
   `wrangler.json`:

   ```sh
   (cd .output/server && npx wrangler deploy)
   ```

4. Impostare i secret con `npx wrangler secret put <NOME>` o dalla dashboard Cloudflare.
5. Non committare `.env`, `.dev.vars` o file di credenziali.
6. Verificare che il Worker abbia accesso a `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY` e, se abilitato, `LOVABLE_API_KEY`.

## 5. Sicurezza post-deploy

- `public/_headers` aggiunge `X-Content-Type-Options`, `Referrer-Policy` e
  `Permissions-Policy` agli asset serviti da Cloudflare.
- RLS Supabase resta la barriera principale: ogni tabella filtra per
  `user_id = auth.uid()`.
- Le server functions usano `requireSupabaseAuth` e derivano `user_id` dalla sessione.
- Non abilitare accesso `anon` alle tabelle operative.
- Ruotare periodicamente i secret server-only e, se necessario, la chiave
  publishable Supabase.
