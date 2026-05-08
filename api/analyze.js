export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'API key not configured' });

    const { description, pbiType, images = [] } = req.body;

    const typeLabel = pbiType === 'business' ? 'Business/Reaktiv'
        : pbiType === 'architectural' ? 'Architectural/Proaktiv'
        : 'R&D';

    const system = `Du är en expert på agil systemutveckling och PBI-skrivning för Hjärt-Lungfondens IT-team.

Analysera en råbeskrivning och extrahera dessa komponenter om de finns:
- syfte: Varför behovet finns, vilket problem som löses, vilken nytta som förväntas
- nulage: Hur det fungerar idag, vad som är manuellt, vad som saknas, vad som skapar problem
- onskad_forandring: Vad användaren ska kunna göra, vad som ska förbättras eller förändras
- startpunkt: Var i systemet/appen utvecklaren ska börja (meny, flik, modul, länk)
- ateranvandning: Vilka befintliga komponenter eller lösningar som kan återanvändas
- avgransningar: Vad som INTE ingår, vad som kommer i ett senare läge

REGLER:
- För Business-PBI:er: beskriv ALDRIG den tekniska lösningen — bara behovet. Lösningen är teamets ansvar.
- Formulera om slarviga formuleringar till tydlig, konkret svenska.
- Ställ bara frågor om fält som verkligen saknas eller är alltför otydliga.
- Frågor ska vara specifika och hjälpa användaren förstå exakt vad som behövs.
- Undvik att fråga om: färger, servernamn, teknikstack, autentiseringsmönster — det är alltid underförstått.
- Om skärmdumpar bifogas: bedöm om de visar tydlig menysökväg, har markeringar/pilar/kommentarer, och förklarar behovet.

Svara ENBART med giltig JSON, ingen annan text:
{
  "extracted": {
    "syfte": "...",
    "nulage": "...",
    "onskad_forandring": "...",
    "startpunkt": "...",
    "ateranvandning": "...",
    "avgransningar": "..."
  },
  "questions": [
    { "field": "fältnamn", "question": "Specifik hjälpsam fråga på svenska" }
  ],
  "screenshot_feedback": "Feedback om bildernas kvalitet och konkreta förbättringsförslag, eller null"
}

Sätt fältvärde till null om det inte finns i beskrivningen. Lägg bara till i questions de fält som är null eller genuint otydliga.`;

    const content = [];

    if (images.length > 0) {
        content.push({ type: 'text', text: `PBI-typ: ${typeLabel}\n\nRåbeskrivning:\n${description}\n\nBilagda skärmdumpar (${images.length} st) — bedöm dessa mot standarden för skärmavbilder.` });
        images.forEach(img => {
            content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType || 'image/jpeg', data: img.base64 } });
        });
    } else {
        content.push({ type: 'text', text: `PBI-typ: ${typeLabel}\n\nRåbeskrivning:\n${description}` });
    }

    try {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 2000, system, messages: [{ role: 'user', content }] })
        });

        if (!r.ok) { const e = await r.json(); throw new Error(e.error?.message || 'API error'); }
        const data = await r.json();
        const text = data.content[0].text;
        const match = text.match(/\{[\s\S]*\}/);
        if (!match) throw new Error('Invalid response format');
        return res.status(200).json(JSON.parse(match[0]));
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
}
