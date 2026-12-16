# Beveiliging

## Uitgangspunt

De browser is nooit de poortwachter. Alles wat de site in de browser controleert (domein bij aanmelden, knoppen die verborgen zijn voor viewers) is alleen gemak. De echte regels staan in de database en gelden ook als iemand de API rechtstreeks aanroept.

## Accounts

- Zelf aanmelden staat uit; admins maken accounts aan. Ook dan kan het alleen met een adres op een domein uit `allowed_domains`. Dat wordt twee keer afgedwongen: de auth hook `hook_before_user_created` weigert het verzoek met een duidelijke melding, en een trigger op `auth.users` blokkeert het ook als de hook uit staat. Dezelfde trigger voorkomt dat iemand later zijn e-mailadres wijzigt naar een ander domein.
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
