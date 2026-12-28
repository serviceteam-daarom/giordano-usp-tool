# Beveiliging

## Uitgangspunt

De browser is nooit de poortwachter. Alles wat de site in de browser controleert (domein bij aanmelden, knoppen die verborgen zijn voor viewers) is alleen gemak. De echte regels staan in de database en gelden ook als iemand de API rechtstreeks aanroept.

## Accounts

- Nieuwe accounts ontstaan via Google of een uitnodiging. Dat kan alleen met een adres op een domein uit `allowed_domains`. Dat wordt twee keer afgedwongen: de auth hook `hook_before_user_created` weigert het verzoek met een duidelijke melding, en een trigger op `auth.users` blokkeert het ook als de hook uit staat. Dezelfde trigger voorkomt dat iemand later zijn e-mailadres wijzigt naar een ander domein.
- Subdomeinen tellen niet mee (`naam@iets.daar-om.nl` wordt geweigerd).
- E-mailbevestiging staat aan, dus je moet toegang hebben tot de mailbox om een account te activeren.
- Wachtwoorden beheert Supabase Auth (gehasht met bcrypt). Minimaal 12 tekens.
- Haal je een domein uit `allowed_domains` of blokkeert een admin iemand, dan verliest die persoon direct toegang, ook met een sessie die al openstaat.
- Het wachtwoordherstelformulier zegt niet of een adres een account heeft.

## Rechten (row level security)

Elke tabel heeft row level security. De browser gebruikt alleen de publishable key; die geeft precies wat de policies toestaan.

- `viewer` leest. `editor` schrijft vergelijkingen, concurrenten en vragen. `admin` beheert team, sleutels en Giordano's eigen producten.
- Niemand kan zijn eigen rol aanpassen. Rollen wijzigen gaat via `admin_set_user_access`, en een admin kan zichzelf geen adminrechten afnemen.
- `created_by` en tijdstempels zet de database zelf, niet de browser.
- Niet-ingelogde bezoekers hebben geen toegang tot tabellen.

Deze regels zijn getest tegen Postgres: aanmelden met een ander domein, schrijven als viewer, een eigen product aanpassen als editor, je eigen rol verhogen en sleutels uitlezen falen allemaal.

## API-sleutels

- Sleutels staan versleuteld in [Supabase Vault](https://supabase.com/docs/guides/database/vault).
- Alleen admins kunnen ze opslaan of verwijderen, via databasefuncties.
- De browser krijgt nooit een sleutel terug, alleen de laatste vier tekens.
- `read_api_secret` is alleen uitvoerbaar door de service role, die alleen in Edge Functions beschikbaar is.
- Edge Functions controleren bij elk verzoek de sessie en de rol van de gebruiker.

## MCP (AI koppelen)

- Inloggen loopt via de OAuth 2.1-server van Supabase Auth. Er is geen gedeelde sleutel: iedereen koppelt met zijn eigen account.
- De MCP-functie gebruikt nooit de service role. Elke aanroep gaat met het token van de gebruiker langs dezelfde row level security als de site.
- Een rol wijzigen of een account blokkeren werkt direct door, ook in een AI die al gekoppeld is.
- Elke AI-app mag zich aanmelden (dynamic client registration), maar krijgt pas toegang na inloggen en toestemming. Het toestemmingsscherm toont het account, de rechten en het adres waar de toegang naartoe gaat, met een waarschuwing bij onbekende adressen. Geef alleen toestemming als je zelf net op Connect hebt geklikt.
- Een token van een gekoppelde AI geeft dezelfde toegang als de gebruiker zelf. Ontkoppelen kan in Settings.
- Verwijderen en rechten wijzigen zijn gemarkeerd als ingrijpend, zodat AI-apps om bevestiging kunnen vragen.
- Tekst van webpagina's gaat als onbetrouwbaar gemarkeerd naar de AI. Dat verkleint de kans dat een pagina de AI instructies geeft, maar sluit het niet uit. Controleer wijzigingen na webonderzoek.
- Opgeslagen API-sleutels zijn ook via de MCP niet uit te lezen. Voer nieuwe sleutels in via Settings, niet in een chat.

## Browser

- Content Security Policy: scripts alleen van de eigen site, verbindingen alleen naar de eigen site en het Supabase-project, geen inline scripts.
- Alle gebruikersinvoer wordt ge-escaped voordat die in de pagina komt.
- Links naar productpagina's moeten `https` zijn en openen met `noopener noreferrer`.
- CSV-export zet een apostrof voor cellen die met `=`, `+`, `-` of `@` beginnen, zodat Excel ze niet als formule uitvoert.

## Productpagina's uitlezen

De functie `read-page` haalt alleen openbare `https`-pagina's op, controleert elke redirect opnieuw, weigert interne adressen en IP-bereiken, stopt na 2 MB of 8 seconden en geeft alleen tekst terug.

## Wat nooit in de repo hoort

- De service role key of secret key van Supabase
- Databasewachtwoorden
- API-sleutels van AI-providers (die gaan via de tool in Vault)

De oude versie van deze repo bevatte een in de browser versleutelde app met vaste wachtwoorden. Die staat nog in de git-geschiedenis. Gebruik die wachtwoorden nergens anders meer.

## Een probleem melden

Mail naar de verantwoordelijke bij daar-om.nl, niet via een publieke issue.

## Links voor klanten

- Een klantlink (`?share=<id>`) werkt zonder account. Het id is willekeurig (122 bits) en niet te raden.
- De link bevat een kopie van precies wat de verkoper koos: productnamen, foto's, gekozen punten en een bericht. Antwoorden op bezwaren, notities en andere data zitten er nooit in.
- Bezoekers zonder account kunnen alleen de functie `get_share` aanroepen, voor één link tegelijk. Alle tabellen zijn voor hen dicht.
- Links stoppen na 90 dagen. Editors kunnen ze eerder stoppen onder **Comparisons**.

## Informatie van het web

- Zoekresultaten en pagina's zijn onbetrouwbaar. De AI krijgt ze als data, en de server accepteert alleen bedrijven waarvan het adres echt in de resultaten staat.
- Getallen en vrije claims die niet in de bron staan, worden weggegooid.
- Niets komt in de bibliotheek zonder dat iemand het toevoegt. Wat iemand zelf invulde, wordt niet overschreven.
