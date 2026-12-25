# Tips-bot – Automatiserad granskare för tips-ärenden

Tips-boten är en automatiserad granskare som bearbetar tips-ärenden (det korta formuläret med tre fält: namn, webbplats och belägg). Boten undersöker organisationen, verifierar att kriterierna uppfylls och skapar antingen ett YAML-utkast eller begär komplettering.

## Hur det fungerar

```mermaid
graph TD
    A[Tips-ärende öppnas/ändras] --> B{Personnummer?}
    B -->|Ja| C[Ta bort och kommentera]
    B -->|Nej| D[Hämta webbplats och belägg]
    D --> E[Analysera med LLM]
    E --> F{Alla kriterier OK?}
    F -->|Ja| G[Skapa YAML]
    G --> H[Öppna PR med etikett utkast-bot]
    H --> I[Kommentera i ärende]
    F -->|Nej| J[Lista vad som saknas]
    J --> K[Sätt etikett väntar-belägg]
    K --> I
```

### Steg för steg

1. **Triggas** vid nya eller ändrade tips-ärenden
2. **Rensar** personnummer om några hittas
3. **Kontrollerar** dubbletter mot befintliga organisationer
4. **Hämtar** innehåll från webbplats och belägg (max 10s timeout, max 100KB per sida)
5. **Analyserar** med LLM (GPT-4o eller Claude 3.5 Sonnet) för att:
   - Bedöma kriterium 1: Svensk koppling
   - Bedöma kriterium 2: Byggt något med AI
   - Bedöma kriterium 3: Finns på riktigt (redan testat genom att hämta sidorna)
   - Extrahera information: typ, beskrivning, erbjuder, områden
6. **Skapar antingen:**
   - **YAML-utkast** → PR med etikett `utkast-bot` → Kommentar i ärende
   - **Avslag** → Etikett `väntar-belägg` → Kommentar med vad som saknas

## Regler boten följer

Boten följer samma regler som står i `CLAUDE.md`:

1. ✅ **Hitta aldrig på en källa** – Rapporterar bara vad som faktiskt syns på sidorna
2. ✅ **Egen webbplats ger högst `claimed`** – Aldrig `confirmed` från bot
3. ✅ **Inga personuppgifter** – Rensar personnummer, avslår enskilda firmor
4. ✅ **Märker sig** – `verified_by: agent` på allt
5. ✅ **Bockar aldrig av granskningslistan** – Öppnar bara utkast

## Bot-granskningsdata

Varje PR från boten innehåller en maskinläsbar checklista i YAML-format:

```yaml
issue: 123
kriterier:
  kriterium_1_svensk_koppling:
    uppfyllt: true
    källa: https://exempel.se
    status: claimed
    kommentar: "Bolag registrerat i Sverige enligt webbplatsen"
  kriterium_2_byggt_ai:
    uppfyllt: true
    källa: https://exempel.se/produkt
    status: claimed
    kommentar: "AI-produkt beskriven på sidan"
  kriterium_3_finns_på_riktigt:
    uppfyllt: true
    källa: https://exempel.se
    status: claimed
    kommentar: "Webbplats och belägg svarar"
osäkerheter:
  - "Kunde inte hitta organisationsnummer på webbplatsen"
  - "Beskrivningen är kort, kanske behöver kompletteras"
```

Detta gör det enkelt för:
- **Grok Bot** (eller annan sekundär granskare) att dubbelkolla botens bedömning
- **Människor** att snabbt se vad boten baserade sitt beslut på
- **Felsökning** när boten gör fel

## Användning

### Automatisk körning

Boten körs automatiskt när:
- Ett nytt tips-ärende öppnas
- Ett befintligt tips-ärende ändras

### Manuell körning

För att bearbeta ett befintligt tips-ärende manuellt:

1. Gå till **Actions → Tips-bot → Run workflow**
2. Ange ärendenumret
3. Klicka **Run workflow**

Detta är användbart för att bearbeta backloggen av öppna tips som kom in innan boten fanns.

## Konfiguration

### Repo secrets

Boten kräver en LLM API-nyckel i repo secrets:

- `OPENAI_API_KEY` (för GPT-4o), **eller**
- `ANTHROPIC_API_KEY` (för Claude 3.5 Sonnet)

Båda stöds. Boten väljer automatiskt baserat på vilken nyckel som finns.

### Saknas API-nyckel?

Om ingen API-nyckel finns:
1. Boten kommenterar i ärendet att nyckeln saknas
2. Ärendet får ingen etikett (varken `utkast-bot` eller `väntar-belägg`)
3. En människa behöver granska manuellt enligt [CONTRIBUTING.md](../CONTRIBUTING.md)

## Felhantering

Boten hanterar flera typer av fel:

| Situation | Vad boten gör |
|-----------|---------------|
| Personnummer hittas | Rensar ärendet, kommenterar, slutar |
| Dubblett hittas | Kommenterar med länk till befintlig post |
| Webbplats/belägg svarar inte | Kommenterar med fel, sätter `väntar-belägg` |
| Enskild firma | Kommenterar att de inte tas emot än |
| LLM-fel | Kommenterar att automatisk analys misslyckades, begär mänsklig granskning |
| Kriterier inte uppfyllda | Kommenterar vad som saknas, sätter `väntar-belägg` |

## Vad boten INTE gör

För att respektera metodens integritet:

- ❌ Bockar ALDRIG av granskningslistan
- ❌ Skriver ALDRIG `/granskad`
- ❌ Mergar ALDRIG pull requests
- ❌ Ändrar ALDRIG status från `claimed` till `confirmed`
- ❌ Lägger ALDRIG till enskilda firmor
- ❌ Hittar ALDRIG på källor eller information

## Utveckling

### Köra lokalt

```bash
# Med miljövariabel
ISSUE_NUMBER=123 OPENAI_API_KEY=sk-... node scripts/tips-bot.mjs

# Med argument
node scripts/tips-bot.mjs --nummer 123 --api-nyckel sk-...
```

### Testa boten

```bash
npm test
```

(Tester för boten finns i `scripts/tips-bot.test.mjs`)

### Felsöka

Titta i GitHub Actions-loggen för:
- LLM-svar (JSON)
- Hämtat webbplatsinnehåll (första 15KB)
- Felmeddelanden

## Framtida förbättringar

Möjliga förbättringar för framtiden:

- [ ] Stöd för rättelse-ärenden (uppdatera befintliga poster)
- [ ] Hämta organisationsnummer från Bolagsverket/Allabolag
- [ ] Härled kommun från organisationsnummer
- [ ] Hämta koordinater från adresser på webbplatsen
- [ ] Samla in fler belägg från webbplatsen
- [ ] Förbättra LLM-prompt för bättre precision
- [ ] A/B-testa olika LLM-modeller

## Etiketter

Boten skapar och använder två etiketter:

- `utkast-bot` (grön): Automatiskt utkast från boten, väntar på granskning
- `väntar-belägg` (gul): Tipset behöver bättre belägg eller komplettering

Dessa skapas automatiskt första gången boten körs.
