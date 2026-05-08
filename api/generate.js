export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'API key not configured' });

    const { pbiType, rawDescription, extracted = {}, answers = {}, optional = {} } = req.body;

    const typeLabel = pbiType === 'business' ? 'Business/Reaktiv'
        : pbiType === 'architectural' ? 'Architectural/Proaktiv'
        : 'R&D';

    const merged = { ...extracted };
    Object.entries(answers).forEach(([k, v]) => { if (v) merged[k] = v; });

    const val = k => (merged[k] && merged[k] !== 'null') ? merged[k] : null;

    const system = `Du är en expert på att skriva PBI-beskrivningar för Hjärt-Lungfondens IT-team.

Skriv en välstrukturerad, tydlig PBI-beskrivning för Description-fältet i Azure DevOps.

Regler:
- Skriv på svenska, konkret och kortfattat
- För Business-PBI:er: beskriv behovet, inte den tekniska lösningen
- Om ett fält saknar information, skriv "Ej angivet"
- Inkludera REKOMMENDERAT-sektionen bara om relevant data finns
- Formatera exakt som i mallen nedan — ingen extra text utanför mallen`;

    const optSection = [
        optional.teknik ? `• TEKNISKA FÖRUTSÄTTNINGAR:\n${optional.teknik}` : null,
        optional.deadline ? `• VERKSAMHETSDEADLINE:\n${optional.deadline}` : null,
        optional.dod ? `• DEFINITION OF DONE:\n${optional.dod}` : null,
    ].filter(Boolean);

    const acSection = optional.ac
        ? `ACCEPTANSKRITERIER:\n${optional.ac.split('\n').map((l, i) => l.trim() ? (l.trim().match(/^\d+\./) ? l.trim() : `${i + 1}. ${l.trim()}`) : '').filter(Boolean).join('\n')}`
        : null;

    const userMsg = `PBI-typ: ${typeLabel}

Råbeskrivning (användarens ursprungliga text):
${rawDescription}

Insamlad information:
Syfte/verksamhetsbehov: ${val('syfte') || 'Saknas'}
Nuläge: ${val('nulage') || 'Saknas'}
Önskad förändring: ${val('onskad_forandring') || 'Saknas'}
Startpunkt: ${val('startpunkt') || 'Saknas'}
Återanvändning: ${val('ateranvandning') || 'Saknas'}
Avgränsningar/Scope: ${val('avgransningar') || 'Saknas'}
${optSection.length ? '\n' + optSection.join('\n') : ''}
${acSection ? '\n' + acSection : ''}

Skriv nu den färdiga PBI-beskrivningen i exakt detta format:

OBLIGATORISKT

• SYFTE / VERKSAMHETSBEHOV:
[text]

• NULÄGE:
[text]

• ÖNSKAD FÖRÄNDRING:
[text]

• SCOPE / AVGRÄNSNINGAR:
[text]

• STARTPUNKT:
[text]

• ÅTERANVÄND DESSA DELAR:
[text]
${optSection.length ? `\nREKOMMENDERAT\n\n${optSection.map(s => s).join('\n\n')}` : ''}
${acSection ? `\n${acSection}` : ''}`;

    try {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 2000, system, messages: [{ role: 'user', content: userMsg }] })
        });

        if (!r.ok) { const e = await r.json(); throw new Error(e.error?.message || 'API error'); }
        const data = await r.json();
        return res.status(200).json({ description: data.content[0].text });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: err.message });
    }
}
