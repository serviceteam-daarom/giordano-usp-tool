# Giordano Tray Studio

Vergelijk Giordano's eierbakken met die van concurrenten en zet de verschillen om in verkoopargumenten. Gebouwd door daar-om.nl voor Giordano Global.

De tool draait als statische site op GitHub Pages. Inloggen, rechten en opslag lopen via [Supabase](https://supabase.com) (gratis plan).

## Wat zit erin

| Onderdeel | Wat het doet |
| --- | --- |
| Compare | Vergelijkingstabel met pinnen, verschillen, eenheden (metrisch/US), extra attributen en reviews per cel |
| Products | Productbibliotheek, eigen concurrenten toevoegen (met foto, of door een productpagina te laten uitlezen) |
| Questions | Gedeelde inbox met vragen van bezoekers en conceptantwoorden |
| Sales brief | Top 3 USP's en samenvatting, klaar om te kopiëren |
| Projects | Alle vergelijkingen van het team |
| Settings | Account, wachtwoord, je AI koppelen, teambeheer (admin) en API-sleutels (admin) |
| MCP | Alles hierboven lezen en bewerken vanuit Claude, ChatGPT of een andere AI |

## Rechten

| Rol | Mag |
| --- | --- |
| `viewer` | Alles bekijken, sales brief kopiëren, CSV exporteren, calculator |
| `editor` | Plus vergelijkingen bewerken, concurrenten toevoegen, vragen beantwoorden |
| `admin` | Plus team beheren (rollen, blokkeren), API-sleutels, Giordano's eigen producten |

Iedereen met een adres op `@daar-om.nl` of `@giordanoglobal.com` kan zelf inloggen met Google en krijgt dan de rol `editor`. Een admin kan rollen aanpassen of iemand blokkeren (blokkeren houdt iemand buiten, verwijderen niet: die kan opnieuw inloggen). Daarnaast nodigt een admin collega's uit in de tool via **Settings > Team & access > Invite**: dat maakt het account aan en stuurt een uitnodigingsmail (24 uur geldig). Lukt mailen niet, dan toont de tool een persoonlijke link om privé te delen. Accounts verwijderen kan met het prullenbak-icoon in de teamlijst; blokkeren pauzeert alleen de toegang. De collega kiest daarmee zelf een wachtwoord. Wachtwoord vergeten? De admin maakt via **New sign-in link** een nieuwe link. Er wordt geen mail verstuurd, want de ingebouwde mail van Supabase bereikt alleen het Supabase-team. Alleen adressen op `@daar-om.nl` en `@giordanoglobal.com` worden geaccepteerd. Nieuwe accounts krijgen de standaardrol van hun domein (nu `editor`, aan te passen in de tabel `allowed_domains`).

## Je AI koppelen (MCP)

Adres: `https://<project-ref>.supabase.co/functions/v1/mcp` (staat klaar om te kopiëren in **Settings > Connect your AI**).

- **Claude**: Settings > Connectors > Add custom connector, adres plakken, Connect.
- **Claude Code**: `claude mcp add --transport http tray-studio <adres>`
- **ChatGPT en andere apps**: voeg een connector of MCP-server toe met dit adres en kies OAuth. Client ID leeg laten.

Je logt in met je Tray Studio-account en geeft toestemming. De AI kan daarna precies wat jij kunt:

| Rol | Tools |
| --- | --- |
| `viewer` | 11: overzicht, producten, vergelijkingen, sales brief, CSV, calculator, vragen lezen |
| `editor` | 26: plus producten, vergelijkingen, celwaardes en vragen toevoegen, bewerken en verwijderen, concurrenten zoeken, pagina's uitlezen, AI-extractie |
| `admin` | 33: plus Giordano's eigen producten, team, rollen, uitnodigingen en API-providers |

Niet via de MCP: je eigen wachtwoord wijzigen, een foto vanaf je computer uploaden (wel via een webadres) en de lijst met toegestane e-maildomeinen.

De broncode staat in `mcp/` en gebruikt dezelfde logica als de tool (`src/domain`). Na een wijziging: `npm test && npm run build:mcp`. Dat maakt `supabase/functions/mcp/index.ts`, het bestand dat je deployt.

## Projectstructuur

```
index.html                 HTML-schil; Vite voegt bij de build een Content Security Policy toe
src/
  main.js                  opstart, stylesheets, event handlers
  config.js                omgevingsvariabelen
  state.js                 wat er op het scherm staat, rolchecks
  auth/                    inloggen, account maken, wachtwoord herstellen
  data/                    Supabase-client en alle databasecalls
  domain/                  attributen, waardes uitlezen, USP's en samenvatting
  views/                   één bestand per scherm
  ui/                      dialoog, meldingen
  egg/                     het 3D-ei op het inlogscherm (three.js, alleen daar geladen)
  styles/                  CSS in cascadevolgorde
public/                    productfoto's, logo's, ei-geometrie
supabase/
  migrations/              schema, rechten, domeincheck, Vault, startdata
  functions/read-page      productpagina server-side uitlezen
  functions/ai-extract     attribuutwaarde laten vinden door Claude of OpenAI
  functions/mcp            MCP-server (gegenereerd uit mcp/)
mcp/                       broncode van de MCP-server: tools, protocol, tests
dev/                       nepbackend voor `npm run dev:mock`
```

## Lokaal ontwikkelen

```bash
npm install
npm run dev:mock      # interface met voorbeelddata, geen Supabase nodig (rol wisselen: ?role=viewer)
cp .env.example .env.local   # vul URL en publishable key in
npm run dev           # tegen je echte Supabase-project
```

## Live zetten

### 1. Supabase-project

1. Maak een project op supabase.com (regio Frankfurt of Amsterdam).
2. Zet de database klaar, met de [Supabase CLI](https://supabase.com/docs/guides/cli):
   ```bash
   supabase link --project-ref <project-ref>
   supabase db push
   supabase functions deploy read-page ai-extract admin-users research mcp
   supabase secrets set ALLOWED_ORIGINS=https://serviceteam-daarom.github.io,http://localhost:5173
   ```
   Of draai de workflow **Supabase (database and functions)** in GitHub Actions (zie het bestand voor de benodigde secrets).
3. Authentication instellingen in het dashboard:
   - **Sign In / Providers > Email**: aan, *Confirm email* aan, minimale wachtwoordlengte 12, eis letters en cijfers, Secure password change aan.
   - **Hooks > Before User Created**: kies de Postgres-functie `public.hook_before_user_created`. (De database blokkeert andere domeinen ook zonder deze hook; met de hook krijgt de gebruiker een duidelijke melding.)
   - **URL Configuration**: Site URL `https://serviceteam-daarom.github.io/giordano-usp-tool/` en dezelfde URL bij Redirect URLs.
   - **SMTP**: stel een eigen mailserver in. Zonder eigen SMTP stuurt Supabase alleen mail naar leden van het Supabase-team en maximaal 2 per uur, dus bevestigings- en resetmails komen dan niet aan. Gratis opties: Brevo, Resend of MailerSend.
   - **Inloggen met Google** (optioneel): maak in de Google Cloud Console een OAuth-client (type *Web application*) met als redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Zet daarna *Sign In / Providers > Google* aan met de Client ID en Client Secret. De knop verschijnt dan vanzelf. Zet *Allow new users to sign up* aan om iedereen op de toegestane domeinen zelf te laten starten (rol volgens `allowed_domains`); de hook en de trigger weigeren andere domeinen. Staat dat uit, dan werkt Google alleen voor uitgenodigde collega's.
   - **OAuth Server**: aan, *Authorization Path* `/oauth/consent`, *Allow Dynamic OAuth Apps* aan. Nodig voor de MCP: hiermee melden AI-apps zich aan en vraagt de tool om toestemming.
4. Maak het eerste account aan in Supabase (Authentication > Users > Add user, Auto Confirm User aan) en maak jezelf admin (SQL editor). Daarna nodig je iedereen uit vanuit de tool:
   ```sql
   update public.profiles set role = 'admin' where email = 'jij@daar-om.nl';
   ```

### 2. GitHub Pages

1. **Settings > Pages > Source**: *GitHub Actions*.
2. **Settings > Secrets and variables > Actions > Variables**: `VITE_SUPABASE_URL` en `VITE_SUPABASE_PUBLISHABLE_KEY` (Project Settings > API Keys in Supabase).
3. Push naar `main`. De workflow **Deploy to GitHub Pages** bouwt en publiceert.

### 3. Tavily en AI-sleutels (optioneel)

Met een **Tavily**-sleutel (Settings > API providers) werkt de wizard **Find competitors**: kies een Giordano-product of haal een product op van een website (met foto), laat concurrerende bedrijven en hun vergelijkbare product zoeken, en vergelijk alle specificaties naast elkaar voordat je opslaat. Waarden staan in een vaste korte notatie (g, mm, aantal, materiaal), en stelt bij *Add attribute* automatisch waarden voor. Alles blijft aanpasbaar; je kunt altijd je eigen waarde invullen. Met een AI-provider erbij worden bedrijvenlijst en productvelden nauwkeuriger.


Een admin vult in de tool bij **Settings > API providers** een sleutel in voor OpenRouter, Anthropic of OpenAI en kiest een voorkeursprovider. Bij OpenRouter kies je het model uit een live lijst (filter "Free only"); `openrouter/free` kiest zelf een gratis model. Gratis modellen hebben limieten en sommige aanbieders gebruiken de prompts voor training, dus stop er geen vertrouwelijke klantdata in. Daarna werkt **Extract with AI** bij het toevoegen van attributen. Zie [SECURITY.md](SECURITY.md) voor hoe dat is afgeschermd.

## Gratis plan, waar je op let

- Een gratis Supabase-project wordt gepauzeerd na een week zonder activiteit. Met een klik in het dashboard staat het weer aan. Voor productie zonder pauze is het Pro-plan nodig.
- Limieten van het gratis plan: 500 MB database, 1 GB bestandsopslag, 50.000 actieve gebruikers per maand. Ruim genoeg voor deze tool.
- Geen automatische back-ups op het gratis plan. Maak af en toe een export via de CLI (`supabase db dump`).
