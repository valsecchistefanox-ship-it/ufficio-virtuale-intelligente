# Configurazione accesso Google (Gmail, Calendar, Rubrica)

L'accesso con Google usa il provider OAuth nativo di Supabase. Le credenziali sono segreti
gestiti da Lovable Cloud/Supabase e non vanno mai inserite nel repository o in `.env`.

## 1. Progetto Google Cloud

1. Apri [Google Cloud Console](https://console.cloud.google.com/) e crea o seleziona un progetto.
2. In **API e servizi → Libreria** abilita:
   - Gmail API
   - Google Calendar API
   - People API (rubrica)
3. In **API e servizi → Schermata di consenso OAuth** configura nome applicazione, email di
   supporto e gli scope usati dall'app:
   - `openid`
   - `email`
   - `profile`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/calendar`
   - `https://www.googleapis.com/auth/contacts.readonly`
4. In modalità **Test** aggiungi come utenti di test gli account Google dell'ufficio. Per
   l'uso con account esterni Google richiede la verifica degli scope sensibili/limitati.
5. In **API e servizi → Credenziali → Crea credenziali → ID client OAuth** scegli
   **Applicazione web** e imposta:
   - Origini JavaScript autorizzate:
     - `http://localhost:3000`
     - il dominio di produzione (es. `https://tuo-progetto.lovable.app`)
   - URI di reindirizzamento autorizzati:
     - `https://<project-ref>.supabase.co/auth/v1/callback`
     - l'eventuale callback mostrato da Supabase/Lovable Cloud nell'impostazione del provider

Copia **Client ID** e **Client Secret** (il secret si mostra una sola volta).

## 2. Supabase / Lovable Cloud

1. Nel progetto Supabase collegato apri **Authentication → Providers → Google**.
2. Attiva il provider e incolla **Client ID** e **Client Secret**.
3. Verifica che il **Callback URL** mostrato da Supabase coincida con l'URI autorizzato in
   Google Cloud (di solito `https://<project-ref>.supabase.co/auth/v1/callback`).
4. In **Authentication → URL Configuration** imposta:
   - **Site URL**: `https://<tuo-dominio>`
   - **Redirect URLs**:
     - `http://localhost:3000/auth`
     - `https://<tuo-dominio>/auth`
5. Salva e, se necessario, ridistribuisci l'app.

L'app richiede gli scope Gmail/Calendar/Rubrica direttamente tramite
`supabase.auth.signInWithOAuth({ provider: "google", options: { scopes } })`. In questo modo
il refresh token e le autorizzazioni restano gestiti da Supabase.

## 3. Verifica

Dopo la configurazione, dalla pagina `/auth` il pulsante **Continua con Google** deve aprire
la schermata di consenso Google e tornare su `/auth` con la sessione attiva.

Messaggi di errore tipici:

| Messaggio                                                    | Causa e rimedio                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `Accesso con Google non configurato: manca il Client Secret` | Inserisci il Client Secret in Supabase → Authentication → Providers → Google.                          |
| `Accesso con Google non configurato: manca il Client ID`     | Inserisci il Client ID in Supabase → Authentication → Providers → Google.                              |
| `Accesso con Google non abilitato`                           | Abilita il provider Google in Supabase → Authentication → Providers.                                   |
| `Invalid redirect URI` / errore `redirect_uri_mismatch`      | Controlla che `/auth` e il callback Supabase siano presenti in URL Configuration e in Google Cloud.    |
| `403 access_denied` / app non verificata                     | Aggiungi l'account come utente di test della schermata di consenso oppure completa la verifica Google. |
| `Unsupported provider: missing OAuth secret`                 | Il provider è attivo in Supabase ma privo del Client Secret: completa il punto 2.                      |

## Sicurezza

- Non committare mai Client ID/Secret, token OAuth o file `.env` reali.
- Le chiavi private degli altri connettori restano nei secret di Lovable Cloud/Cloudflare.
- L'invio di email o messaggi resta sempre soggetto a conferma esplicita nell'interfaccia.
