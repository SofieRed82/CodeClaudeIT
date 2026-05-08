const state = {
    step: 1,
    pbiType: null,
    description: '',
    images: [],
    extracted: {},
    questions: [],
    answers: {},
    screenshotFeedback: null,
};

const FIELD_LABELS = {
    syfte: 'Syfte / Verksamhetsbehov',
    nulage: 'Nuläge',
    onskad_forandring: 'Önskad förändring',
    startpunkt: 'Startpunkt',
    ateranvandning: 'Återanvändning',
    avgransningar: 'Avgränsningar / Scope',
};

// Navigation
function goToStep(n) {
    document.getElementById('step' + state.step).classList.add('hidden');
    document.getElementById('step' + n).classList.remove('hidden');
    state.step = n;
    document.querySelectorAll('.step').forEach(el => {
        const s = parseInt(el.dataset.step);
        el.className = 'step' + (s === n ? ' active' : s < n ? ' done' : '');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Step 1: type selection
document.querySelectorAll('input[name="pbiType"]').forEach(r => {
    r.addEventListener('change', e => {
        state.pbiType = e.target.value;
        document.getElementById('step1Next').disabled = false;
    });
});

// Step 2: drag & drop
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');

document.getElementById('dropzoneInner').addEventListener('click', e => {
    if (!e.target.closest('label')) fileInput.click();
});

fileInput.addEventListener('change', e => addFiles(Array.from(e.target.files)));

dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    addFiles(Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/')));
});

function addFiles(files) {
    files.forEach(file => {
        const reader = new FileReader();
        reader.onload = e => {
            state.images.push({ name: file.name, type: file.type || 'image/jpeg', dataUrl: e.target.result, base64: e.target.result.split(',')[1] });
            renderPreviews();
        };
        reader.readAsDataURL(file);
    });
}

function renderPreviews() {
    document.getElementById('imagePreviews').innerHTML = state.images.map((img, i) => `
        <div class="img-thumb">
            <img src="${img.dataUrl}" alt="${img.name}">
            <button class="img-remove" onclick="removeImage(${i})">×</button>
        </div>`).join('');
}

function removeImage(i) {
    state.images.splice(i, 1);
    renderPreviews();
}

// Step 2 → 3: analyze
async function analyzeDescription() {
    const text = document.getElementById('rawDescription').value.trim();
    if (!text) { alert('Skriv in en beskrivning innan du fortsätter.'); return; }
    state.description = text;

    goToStep(3);
    document.getElementById('loadingState').classList.remove('hidden');
    document.getElementById('questionsContent').classList.add('hidden');

    try {
        const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pbiType: state.pbiType,
                description: state.description,
                images: state.images.map(img => ({ base64: img.base64, mediaType: img.type }))
            })
        });
        if (!res.ok) throw new Error('Svar: ' + res.status);
        const data = await res.json();
        state.extracted = data.extracted || {};
        state.questions = data.questions || [];
        state.screenshotFeedback = data.screenshot_feedback || null;
        renderStep3();
    } catch (err) {
        document.getElementById('loadingState').innerHTML = `
            <p style="color:#C8102E;margin-bottom:16px;">Något gick fel vid analysen. Försök igen.</p>
            <button class="btn-secondary" onclick="goToStep(2)">← Tillbaka</button>`;
    }
}

function renderStep3() {
    document.getElementById('loadingState').classList.add('hidden');
    document.getElementById('questionsContent').classList.remove('hidden');

    // Extracted sections
    const found = Object.entries(state.extracted).filter(([, v]) => v && v !== 'null' && v.trim());
    let extractedHtml = '';
    if (found.length) {
        extractedHtml = `<div class="section-divider">Hittades i din beskrivning</div>` +
            found.map(([k, v]) => `
                <div class="extracted-item">
                    <div class="extracted-label">✓ ${FIELD_LABELS[k] || k}</div>
                    <div class="extracted-value">${escHtml(v)}</div>
                </div>`).join('');
    }
    document.getElementById('extractedSections').innerHTML = extractedHtml;

    // Questions
    let questionsHtml = '';
    if (state.questions.length) {
        questionsHtml = `<div class="section-divider">Komplettera med svar</div>` +
            state.questions.map((q, i) => `
                <div class="q-block" id="qb${i}">
                    <label>${FIELD_LABELS[q.field] || q.field}</label>
                    <p class="hint">${escHtml(q.question)}</p>
                    <textarea id="ans_${q.field}" rows="3" placeholder="Skriv ditt svar, eller hoppa över om det inte gäller..."></textarea>
                    <div class="q-actions">
                        <button class="skip-btn" onclick="skipQ(${i},'${q.field}')">Hoppa över</button>
                    </div>
                </div>`).join('');
    } else {
        questionsHtml = `<div class="all-good">✓ Din beskrivning innehåller all nödvändig information!</div>`;
    }
    document.getElementById('questionsList').innerHTML = questionsHtml;
}

function skipQ(i, field) {
    const block = document.getElementById('qb' + i);
    const ta = document.getElementById('ans_' + field);
    if (block) { block.style.opacity = '0.35'; block.style.pointerEvents = 'none'; }
    if (ta) ta.disabled = true;
    state.answers[field] = null;
}

function toggleOptional(btn) {
    const box = document.getElementById('optionalSections');
    const open = box.classList.toggle('hidden');
    btn.textContent = open ? '+ Lägg till rekommenderade sektioner' : '− Dölj rekommenderade sektioner';
}

// Step 3 → 4: generate
async function generateOutput() {
    state.questions.forEach(q => {
        const ta = document.getElementById('ans_' + q.field);
        if (ta && !ta.disabled && ta.value.trim()) state.answers[q.field] = ta.value.trim();
    });

    const optional = {
        teknik: v('opt_teknik'),
        deadline: v('opt_deadline'),
        dod: v('opt_dod'),
        ac: v('opt_ac'),
    };

    goToStep(4);
    document.getElementById('generatingState').classList.remove('hidden');
    document.getElementById('resultContent').classList.add('hidden');

    try {
        const res = await fetch('/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pbiType: state.pbiType,
                rawDescription: state.description,
                extracted: state.extracted,
                answers: state.answers,
                optional,
            })
        });
        if (!res.ok) throw new Error('Svar: ' + res.status);
        const data = await res.json();

        document.getElementById('generatingState').classList.add('hidden');
        document.getElementById('resultContent').classList.remove('hidden');
        document.getElementById('resultText').textContent = data.description;

        if (state.screenshotFeedback) {
            document.getElementById('screenshotFeedbackBox').classList.remove('hidden');
            document.getElementById('screenshotFeedbackText').innerHTML = `<p>${escHtml(state.screenshotFeedback)}</p>`;
        }
    } catch (err) {
        document.getElementById('generatingState').innerHTML = `
            <p style="color:#C8102E;margin-bottom:16px;">Något gick fel. Försök igen.</p>
            <button class="btn-secondary" onclick="goToStep(3)">← Tillbaka</button>`;
    }
}

function copyResult() {
    const text = document.getElementById('resultText').textContent;
    navigator.clipboard.writeText(text).then(() => {
        const el = document.getElementById('copyConfirm');
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), 3000);
    });
}

function startOver() {
    state.step = 1; state.pbiType = null; state.description = '';
    state.images = []; state.extracted = {}; state.questions = [];
    state.answers = {}; state.screenshotFeedback = null;
    document.querySelectorAll('input[name="pbiType"]').forEach(r => r.checked = false);
    document.getElementById('step1Next').disabled = true;
    document.getElementById('rawDescription').value = '';
    document.getElementById('imagePreviews').innerHTML = '';
    document.getElementById('step4').classList.add('hidden');
    document.getElementById('step1').classList.remove('hidden');
    document.querySelectorAll('.step').forEach((el, i) => { el.className = 'step' + (i === 0 ? ' active' : ''); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function v(id) { const el = document.getElementById(id); return el?.value?.trim() || null; }
function escHtml(s) { return (s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
