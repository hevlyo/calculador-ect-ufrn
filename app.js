// State
let state = {
    obrigatorias: [],
    optativasData: [],
    obrigatoriasSelecionadas: new Set(),
    optativasSelecionadas: new Set(),
    manuaisAdicionadas: [],
    horasComplementares: 0,
    filtroArea: 'all',
    filtroCH: 'all',
    enfaseEscolhida: ''
    ,collapsedCards: new Set()
};

// Helpers
function normalizeString(str = '') {
    return String(str || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function debounce(fn, wait = 200) {
    let t = null;
    return function (...args) {
        clearTimeout(t);
        t = setTimeout(() => fn.apply(this, args), wait);
    };
}

// Load data
async function loadData() {
    const loader = document.getElementById('loaderOverlay');
    if (loader) loader.style.display = 'flex';
    try {
        const [obrigRes, optRes] = await Promise.all([
            fetch('obrigatorias.json'),
            fetch('optativas.json')
        ]);
        state.obrigatorias = await obrigRes.json();
        state.optativasData = await optRes.json();
        loadFromStorage();
        renderObrigatorias();
        renderOptativas();
        calculate();
        setInitialAriaForProgress();
    } catch (error) {
        console.error('Erro ao carregar dados:', error);
        showToast('Erro ao carregar dados. Recarregue a página.');
    } finally {
        if (loader) loader.style.display = 'none';
    }
}

// LocalStorage
function saveToStorage() {
    localStorage.setItem('calculadorECT', JSON.stringify({
        obrigatoriasSelecionadas: Array.from(state.obrigatoriasSelecionadas),
        optativasSelecionadas: Array.from(state.optativasSelecionadas),
        manuaisAdicionadas: state.manuaisAdicionadas,
        horasComplementares: state.horasComplementares,
        enfaseEscolhida: state.enfaseEscolhida
        ,collapsedCards: Array.from(state.collapsedCards)
    }));
}

function loadFromStorage() {
    const saved = localStorage.getItem('calculadorECT');
    if (saved) {
        try {
            const data = JSON.parse(saved);
            state.obrigatoriasSelecionadas = new Set(data.obrigatoriasSelecionadas || []);
            state.optativasSelecionadas = new Set(data.optativasSelecionadas || []);
            state.manuaisAdicionadas = data.manuaisAdicionadas || [];
            state.horasComplementares = data.horasComplementares || 0;
            state.enfaseEscolhida = data.enfaseEscolhida || '';
            state.collapsedCards = new Set(data.collapsedCards || []);
            
            document.getElementById('inputComplementares').value = state.horasComplementares;
            document.getElementById('selectEnfase').value = state.enfaseEscolhida;
            if (state.enfaseEscolhida) showEnfaseInfo(state.enfaseEscolhida);
        } catch (e) {
            console.error('Erro ao carregar do storage:', e);
        }
    }
}

// Render Obrigatórias
function renderObrigatorias() {
    const container = document.getElementById('obrigatoriasContainer');
    container.innerHTML = '';
    
    const semestres = {
        '1_semestre': '1º Semestre',
        '2_semestre': '2º Semestre',
        '3_semestre': '3º Semestre',
        '4_semestre': '4º Semestre',
        '5_semestre': '5º Semestre',
        '6_semestre': '6º Semestre'
    };
    
    for (const [key, titulo] of Object.entries(semestres)) {
        const disciplinas = state.obrigatorias[key] || [];
        if (disciplinas.length === 0) continue;
        
        const totalCH = disciplinas.reduce((sum, d) => sum + d.ch, 0);
        const block = document.createElement('div');
        block.className = 'semester-block';
        
        block.innerHTML = `
            <div class="semester-header">
                <h3>${titulo} (${totalCH}h)</h3>
                <button class="semester-toggle" data-semester="${key}">
                    Marcar semestre completo
                </button>
            </div>
            <div class="semester-disciplines">
                ${disciplinas.map(d => `
                    <div class="discipline-item">
                        <input 
                            type="checkbox" 
                            id="obr-${d.codigo}"
                            data-codigo="${d.codigo}"
                            data-ch="${d.ch}"
                            ${state.obrigatoriasSelecionadas.has(d.codigo) ? 'checked' : ''}
                        >
                        <label class="discipline-info" for="obr-${d.codigo}">
                            <div class="discipline-code">${d.codigo}</div>
                            <div class="discipline-name">${d.nome}</div>
                        </label>
                        <span class="discipline-ch">${d.ch}h</span>
                    </div>
                `).join('')}
            </div>
        `;
        
        container.appendChild(block);
    }
    
    // Event listeners para checkboxes
    container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', (e) => {
            const codigo = e.target.dataset.codigo;
            if (e.target.checked) {
                state.obrigatoriasSelecionadas.add(codigo);
            } else {
                state.obrigatoriasSelecionadas.delete(codigo);
            }
            calculate();
            saveToStorage();
        });
    });
    
    // Event listeners para toggle de semestre
    container.querySelectorAll('.semester-toggle').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const semester = e.target.dataset.semester;
            toggleSemester(semester);
        });
    });
    // Ensure card minimizers for new DOM
    setupCardMinimizers();
}

// Toggle Semestre
function toggleSemester(semester) {
    const disciplinas = state.obrigatorias[semester] || [];
    const codigos = disciplinas.map(d => d.codigo);
    
    // Verificar se todas estão marcadas
    const todasMarcadas = codigos.every(c => state.obrigatoriasSelecionadas.has(c));
    
    if (todasMarcadas) {
        // Desmarcar todas
        codigos.forEach(c => state.obrigatoriasSelecionadas.delete(c));
        showToast('Semestre desmarcado');
    } else {
        // Marcar todas
        codigos.forEach(c => state.obrigatoriasSelecionadas.add(c));
        const totalCH = disciplinas.reduce((sum, d) => sum + d.ch, 0);
        showToast(`Semestre marcado: +${totalCH}h contabilizadas`);
    }
    
    // Re-render e calcular
    renderObrigatorias();
    calculate();
    saveToStorage();
}

// Render Optativas
function renderOptativas() {
    const container = document.getElementById('optativasContainer');
    const emptyState = document.getElementById('optativasEmpty');
    
    // Filtrar
    let filtered = state.optativasData;
    
    if (state.filtroArea !== 'all') {
        filtered = filtered.filter(d => d.area === state.filtroArea);
    }
    
    if (state.filtroCH !== 'all') {
        filtered = filtered.filter(d => d.ch === parseInt(state.filtroCH));
    }
    
    if (filtered.length === 0) {
        container.innerHTML = '';
        emptyState.style.display = 'block';
        return;
    }
    
    emptyState.style.display = 'none';
    
    container.innerHTML = filtered.map(d => `
        <button class="discipline-card ${state.optativasSelecionadas.has(d.codigo) ? 'selected' : ''}" 
             data-codigo="${d.codigo}" type="button" aria-pressed="${state.optativasSelecionadas.has(d.codigo)}">
            <div class="discipline-card-header">
                <span class="discipline-code">${d.codigo}</span>
                <span class="discipline-area">${d.area}</span>
            </div>
            <div class="discipline-name">${d.nome}</div>
            <div class="discipline-ch" style="margin-top: 0.5rem;">${d.ch}h</div>
        </button>
    `).join('');
    
    // Event listeners
    container.querySelectorAll('.discipline-card').forEach(card => {
        card.addEventListener('click', () => toggleOptativaCard(card));
        // keyboard activation handled by button semantics
    });
    // Add minimizers for cards (in case any new card-level elements were added)
    setupCardMinimizers();
}

// Filtros
function setupFilters() {
    // Filtro de área
    document.getElementById('filterArea').addEventListener('click', (e) => {
        if (e.target.classList.contains('chip')) {
            document.querySelectorAll('#filterArea .chip').forEach(c => c.classList.remove('active'));
            e.target.classList.add('active');
            state.filtroArea = e.target.dataset.area;
            renderOptativas();
            // update aria-pressed on chips
            document.querySelectorAll('#filterArea .chip').forEach(c => c.setAttribute('aria-pressed', c.classList.contains('active')));
        }
    });
    
    // Filtro de CH
    document.getElementById('filterCH').addEventListener('click', (e) => {
        if (e.target.classList.contains('chip')) {
            document.querySelectorAll('#filterCH .chip').forEach(c => c.classList.remove('active'));
            e.target.classList.add('active');
            state.filtroCH = e.target.dataset.ch;
            renderOptativas();
            document.querySelectorAll('#filterCH .chip').forEach(c => c.setAttribute('aria-pressed', c.classList.contains('active')));
        }
    });
}

// Busca
// Busca separada para obrigatórias
// Não há busca para obrigatórias

// Busca separada para optativas/eletivas
function setupSearchOptativas() {
    // Suporta tanto o campo antigo (searchOptativas) quanto o novo (searchOptativa)
    const input = document.getElementById('searchOptativas') || document.getElementById('searchOptativa');
    if (!input) return;
    const run = () => {
        const queryRaw = input.value || '';
        const query = normalizeString(queryRaw).trim();
        // Optativas catálogo
        let foundCount = 0;
        document.querySelectorAll('#optativasContainer .discipline-card').forEach(card => {
            const codigo = normalizeString(card.querySelector('.discipline-code')?.textContent) || '';
            const nome = normalizeString(card.querySelector('.discipline-name')?.textContent) || '';
            const show = !query || codigo.includes(query) || nome.includes(query);
            card.style.display = show ? 'block' : 'none';
            if (show) foundCount++;
        });
        // Manuais adicionadas (optativas/eletivas)
        document.querySelectorAll('#listaManuais .discipline-item').forEach(item => {
            const codigo = normalizeString(item.querySelector('.discipline-code')?.textContent) || '';
            const nome = normalizeString(item.querySelector('.discipline-name')?.textContent) || '';
            const show = !query || codigo.includes(query) || nome.includes(query);
            item.style.display = show ? 'flex' : 'none';
            if (show) foundCount++;
        });
        // Empty state optativas
        const emptyState = document.getElementById('optativasEmpty') || document.getElementById('searchEmpty');
        if (emptyState) {
            emptyState.style.display = foundCount === 0 ? 'block' : 'none';
        }
    };
    input.addEventListener('input', debounce(run, 180));
    run();
}

// Adicionar manual
function setupManualAdd() {
    const form = document.getElementById('formAddManual');
    
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        
        const codigo = document.getElementById('inputCodigo').value.trim();
        const nome = document.getElementById('inputNome').value.trim();
        const ch = parseInt(document.getElementById('inputCH').value);
        const tipo = document.getElementById('inputTipo').value;
        
        if (!codigo || !nome || !ch || !tipo) {
            showToast('Preencha todos os campos');
            return;
        }
        
        // Validar limite de eletivas
        if (tipo === 'eletiva') {
            const horasEletivas = calcularHorasEletivas();
            if (horasEletivas + ch > 240) {
                showToast('Limite de 240h de eletivas atingido!', 'warning');
                return;
            }
        }
        
        // Prevenir duplicatas pelo código (normalizado)
        const codigoNorm = normalizeString(codigo);
        const existsInCatalog = state.optativasData.some(d => normalizeString(d.codigo) === codigoNorm);
        const existsInManuais = state.manuaisAdicionadas.some(d => normalizeString(d.codigo) === codigoNorm);
        if (existsInCatalog || existsInManuais) {
            showToast('Já existe uma disciplina com esse código (catálogo ou adicionada). Verifique antes de adicionar.', 'warning');
            return;
        }

        const nova = { codigo, nome, ch, tipo };
        state.manuaisAdicionadas.push(nova);

        form.reset();
        renderManuais();
        calculate();
        saveToStorage();
        showToast(`${tipo === 'eletiva' ? 'Eletiva' : 'Optativa'} adicionada: ${ch}h`);
    });
}

// Render manuais
function renderManuais() {
    const container = document.getElementById('listaManuais');
    
    if (state.manuaisAdicionadas.length === 0) {
        container.innerHTML = '';
        return;
    }
    
    container.innerHTML = `
        <h3 style="margin-bottom: 1rem;">Disciplinas Adicionadas</h3>
        ${state.manuaisAdicionadas.map((d, idx) => `
            <div class="discipline-item">
                <div class="discipline-info" style="flex: 1;">
                    <div class="discipline-code">${d.codigo} • ${d.tipo === 'eletiva' ? '⚡ Eletiva' : '📘 Optativa'}</div>
                    <div class="discipline-name">${d.nome}</div>
                </div>
                <span class="discipline-ch">${d.ch}h</span>
                <button class="btn" onclick="removerManual(${idx})" style="padding: 0.5rem; background: var(--danger); color: white;">
                    ✕
                </button>
            </div>
        `).join('')}
    `;
}

// Remover manual
function removerManual(index) {
    const removed = state.manuaisAdicionadas.splice(index, 1)[0];
    renderManuais();
    calculate();
    saveToStorage();
    // Show undo toast
    showToast(`Disciplina removida: ${removed.codigo}`, 'info', () => {
        // undo
        state.manuaisAdicionadas.splice(index, 0, removed);
        renderManuais();
        calculate();
        saveToStorage();
    });
}

// Ênfase
function setupEnfase() {
    const select = document.getElementById('selectEnfase');
    
    select.addEventListener('change', (e) => {
        const enfase = e.target.value;
        state.enfaseEscolhida = enfase;
        
        if (enfase) {
            showEnfaseInfo(enfase);
        } else {
            document.getElementById('infoEnfase').style.display = 'none';
        }
        
        saveToStorage();
    });
}

// Add minimizer buttons to each card to collapse/expand content
function setupCardMinimizers() {
    const cards = document.querySelectorAll('main .card');
    cards.forEach((card, idx) => {
        // avoid duplicating
        if (card.querySelector('.card-toggle')) return;

        // ensure card is positioned relatively for absolute toggle
        card.style.position = card.style.position || 'relative';

        const cardId = card.dataset.cardId || `card-${idx}`;
        card.dataset.cardId = cardId;

        // Create toggle button
        const btn = document.createElement('button');
        btn.className = 'card-toggle';
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Minimizar/exibir cartão');
        btn.setAttribute('aria-expanded', 'true');
        btn.innerHTML = `<span class="icon">▾</span>`;
        card.appendChild(btn);

        // Create content wrapper and move children except the first h2 element and the toggle
        const header = card.querySelector('h2');
        const content = document.createElement('div');
        content.className = 'card-content';
        content.id = `card-content-${cardId}`;

        const children = Array.from(card.children);
        children.forEach(child => {
            if (child === header || child === btn) return;
            content.appendChild(child);
        });

        card.appendChild(content);
        btn.setAttribute('aria-controls', content.id);

        // Initialize collapsed state if stored
        if (state.collapsedCards.has(cardId)) {
            card.classList.add('collapsed');
            btn.setAttribute('aria-expanded', 'false');
        }

        btn.addEventListener('click', () => {
            const isExpanded = btn.getAttribute('aria-expanded') === 'true';
            btn.setAttribute('aria-expanded', isExpanded ? 'false' : 'true');
            card.classList.toggle('collapsed');
            if (card.classList.contains('collapsed')) state.collapsedCards.add(cardId);
            else state.collapsedCards.delete(cardId);
            saveToStorage();
        });
    });
}

function showEnfaseInfo(enfase) {
    const info = document.getElementById('infoEnfase');
    const enfases = {
        neuro: { nome: 'Neurociências', tcc: true, ch: 'Variável' },
        comp: { nome: 'Computação Aplicada', tcc: true, ch: 'Variável' },
        neg: { nome: 'Negócios Tecnológicos', tcc: true, ch: 'Variável' },
        aero: { nome: 'Aeroespacial e Astronomia', tcc: true, ch: '1530h obrigatórias + 690h optativas' },
        sust: { nome: 'Soluções e Tecnologias Sustentáveis', tcc: true, ch: '1290h obrigatórias + 930h optativas' },
        amb: { nome: 'Tecnologia Ambiental', tcc: false, ch: 'Prepara para Eng. Ambiental' },
        bio: { nome: 'Tecnologia Biomédica', tcc: false, ch: 'Prepara para Eng. Biomédica' },
        mat: { nome: 'Tecnologia de Materiais', tcc: false, ch: 'Prepara para Eng. de Materiais' },
        pet: { nome: 'Tecnologia de Petróleo', tcc: false, ch: 'Prepara para Eng. de Petróleo' },
        tel: { nome: 'Tecnologia de Telecomunicações', tcc: false, ch: 'Prepara para Eng. de Telecomunicações' },
        tcomp: { nome: 'Tecnologia da Computação', tcc: false, ch: 'Prepara para Eng. da Computação' },
        mec: { nome: 'Tecnologia Mecânica', tcc: false, ch: 'Prepara para Eng. Mecânica' },
        meca: { nome: 'Tecnologia Mecatrônica', tcc: false, ch: 'Prepara para Eng. Mecatrônica' },
        gen: { nome: 'Formação Interdisciplinar Geral', tcc: false, ch: '1080h obrigatórias + 1200h optativas' }
    };
    
    const data = enfases[enfase];
    if (data) {
        let chText = data.ch;
        if (chText === 'Variável') {
            chText = '<span style="color:var(--text-secondary)">Carga horária optativa e obrigatória varia conforme as disciplinas escolhidas.</span>';
        }
        info.innerHTML = `
            <strong>${data.nome}</strong><br>
            TCC obrigatório: ${data.tcc ? '✓ Sim' : '✗ Não'}<br>
            ${chText}
        `;
        info.style.display = 'block';
    }
}

function toggleOptativaCard(card) {
    const codigo = card.dataset.codigo;
    if (state.optativasSelecionadas.has(codigo)) {
        state.optativasSelecionadas.delete(codigo);
        card.classList.remove('selected');
        card.setAttribute('aria-pressed', 'false');
    } else {
        state.optativasSelecionadas.add(codigo);
        card.classList.add('selected');
        card.setAttribute('aria-pressed', 'true');
    }
    calculate();
    saveToStorage();
}

function setInitialAriaForProgress() {
    // Set roles and initial aria values
    const mapping = [
        { id: 'barObrigatorias', max: 1080, label: 'Horas obrigatórias' },
        { id: 'barOptativas', max: 1200, label: 'Horas optativas' },
        { id: 'barEletivas', max: 240, label: 'Horas eletivas' },
        { id: 'barComplementares', max: 120, label: 'Horas complementares' },
        { id: 'barGeral', max: 2400, label: 'Integralização geral' }
    ];

    mapping.forEach(m => {
        const el = document.getElementById(m.id);
        if (el) {
            const container = el.parentElement; // the progress-bar / progress-bar-big element
            container.setAttribute('role', 'progressbar');
            container.setAttribute('aria-label', m.label);
            container.setAttribute('aria-valuemin', '0');
            container.setAttribute('aria-valuemax', m.max.toString());
            container.setAttribute('aria-valuenow', '0');
        }
    });
}

// Calculate
function calculate() {
    // Obrigatórias
    const horasObrigatorias = calcularHorasObrigatorias();
    
    // Optativas (do catálogo)
    const horasOptativasCatalogo = calcularHorasOptativasCatalogo();
    
    // Manuais
    const horasManuaisOptativas = state.manuaisAdicionadas
        .filter(d => d.tipo === 'optativa')
        .reduce((sum, d) => sum + d.ch, 0);
    
    const horasManuaisEletivas = calcularHorasEletivas();
    
    // Totais (limitando ao máximo permitido)
    const horasOptativasTotal = Math.min(horasOptativasCatalogo + horasManuaisOptativas, 1200);
    const horasEletivasTotal = Math.min(horasManuaisEletivas, 240);
    const horasComplementares = state.horasComplementares;

    const horasGeral = horasObrigatorias + horasOptativasTotal + horasEletivasTotal + horasComplementares;
    
    // Update UI
    updateSummary('Obrigatorias', horasObrigatorias, 1080);
    updateSummary('Optativas', horasOptativasTotal, 1200);
    // Update section title percentages
    const percObr = Math.round((horasObrigatorias / 1080) * 100);
    const percOpt = Math.round((horasOptativasTotal / 1200) * 100);
    const obrSpan = document.getElementById('percObrigatoriasTitulo');
    const optSpan = document.getElementById('percOptativasTitulo');
    if (obrSpan) obrSpan.textContent = `${percObr}%`;
    if (optSpan) optSpan.textContent = `${percOpt}%`;
    updateSummary('Eletivas', horasEletivasTotal, 240);
    updateSummary('Complementares', horasComplementares, 120);
    updateSummary('Geral', horasGeral, 2400);
    
    // Callout ênfase
    const callout = document.getElementById('calloutEnfase');
    if (horasObrigatorias >= 600 && horasObrigatorias <= 900 && !state.enfaseEscolhida) {
        callout.style.display = 'block';
    } else {
        callout.style.display = 'none';
    }
    
    // Alertas críticos
    showCriticalAlerts(horasEletivasTotal);
    
    // Relatório
    generateReport();
}

function calcularHorasObrigatorias() {
    let total = 0;
    for (const semester of Object.values(state.obrigatorias)) {
        for (const disc of semester) {
            if (state.obrigatoriasSelecionadas.has(disc.codigo)) {
                total += disc.ch;
            }
        }
    }
    return total;
}

function calcularHorasOptativasCatalogo() {
    let total = 0;
    for (const disc of state.optativasData) {
        if (state.optativasSelecionadas.has(disc.codigo)) {
            total += disc.ch;
        }
    }
    return total;
}

function calcularHorasEletivas() {
    return state.manuaisAdicionadas
        .filter(d => d.tipo === 'eletiva')
        .reduce((sum, d) => sum + d.ch, 0);
}

function updateSummary(tipo, horas, meta) {
    const perc = Math.min(Math.round((horas / meta) * 100), 100);
    
    document.getElementById(`horas${tipo}`).textContent = `${horas} / ${meta}h`;
    const bar = document.getElementById(`bar${tipo}`);
    bar.style.width = `${perc}%`;
    // update aria value on parent
    const container = bar.parentElement;
    if (container && container.getAttribute('role') === 'progressbar') {
        container.setAttribute('aria-valuenow', horas.toString());
    }
// Update the "faltam" labels
function updateFaltamLabels() {
    const obr = calcularHorasObrigatorias();
    const opt = calcularHorasOptativasCatalogo() + state.manuaisAdicionadas.filter(d => d.tipo === 'optativa').reduce((s, d) => s + d.ch, 0);
    const ele = calcularHorasEletivas();
    const comp = state.horasComplementares;
    const geral = obr + opt + ele + comp;

    document.getElementById('faltamObrigatorias').textContent = `Faltam ${Math.max(1080 - obr, 0)}h`;
    document.getElementById('faltamOptativas').textContent = `Faltam ${Math.max(1200 - opt, 0)}h`;
    document.getElementById('faltamEletivas').textContent = `Faltam ${Math.max(240 - ele, 0)}h`;
    document.getElementById('faltamComplementares').textContent = `Faltam ${Math.max(120 - comp, 0)}h`;
    document.getElementById('faltamGeral').textContent = `Faltam ${Math.max(2400 - geral, 0)}h`;
}
    updateFaltamLabels();
    document.getElementById(`perc${tipo}`).textContent = `${perc}%`;
}

function showCriticalAlerts(horasEletivas) {
    const alert = document.getElementById('alertCritical');
    
    if (horasEletivas >= 192) { // 80% de 240
        alert.textContent = '⚠️ Atenção: Aproximando-se do limite de 240h de eletivas';
        alert.style.display = 'block';
    } else {
        alert.style.display = 'none';
    }
}

// Complementares
function setupComplementares() {
    const input = document.getElementById('inputComplementares');
    
    input.addEventListener('change', (e) => {
        state.horasComplementares = parseInt(e.target.value) || 0;
        calculate();
        saveToStorage();
    });
}

// Report
function generateReport() {
    const container = document.getElementById('relatorioFinal');
    
    const horasObr = calcularHorasObrigatorias();
    const horasOptRaw = calcularHorasOptativasCatalogo() + 
        state.manuaisAdicionadas.filter(d => d.tipo === 'optativa').reduce((s, d) => s + d.ch, 0);
    const horasOpt = Math.min(horasOptRaw, 1200);
    const horasEleRaw = calcularHorasEletivas();
    const horasEle = Math.min(horasEleRaw, 240);
    const horasComp = state.horasComplementares;
    const horasTotal = horasObr + horasOpt + horasEle + horasComp;
    
    container.innerHTML = `
        <h3>Situação Atual do Curso</h3>
        <ul>
            <li><strong>Obrigatórias:</strong> ${horasObr}h / 1080h (${Math.round((horasObr/1080)*100)}%) ${horasObr >= 1080 ? '✓' : ''}</li>
            <li><strong>Optativas:</strong> ${horasOpt}h / 1200h (${Math.round((horasOpt/1200)*100)}%) ${horasOpt >= 1200 ? '✓' : ''}${horasOptRaw > 1200 ? ` <span style='color:var(--warning);'>(+${horasOptRaw-1200}h excedentes não contam)</span>` : ''}</li>
            <li><strong>Eletivas:</strong> ${horasEle}h / 240h máx${horasEleRaw > 240 ? ` <span style='color:var(--warning);'>(+${horasEleRaw-240}h excedentes não contam)</span>` : ''}</li>
            <li><strong>Complementares:</strong> ${horasComp}h / 120h (${Math.round((horasComp/120)*100)}%) ${horasComp >= 120 ? '✓' : ''}</li>
        </ul>
        
        <h3>Integralização</h3>
        <p><strong>Total cursado:</strong> ${horasTotal}h de 2400h (${Math.round((horasTotal/2400)*100)}%)</p>
        ${state.enfaseEscolhida ? `<p><strong>Ênfase escolhida:</strong> ${document.getElementById('selectEnfase').selectedOptions[0].textContent}</p>` : ''}
        
        <h3>Próximos Passos</h3>
        <ul>
            ${horasObr < 1080 ? `<li>Faltam ${1080 - horasObr}h de obrigatórias</li>` : ''}
            ${horasOpt < 1200 ? `<li>Faltam ${1200 - horasOpt}h de optativas</li>` : ''}
            ${horasComp < 120 ? `<li>Faltam ${120 - horasComp}h de complementares</li>` : ''}
            ${horasTotal >= 2400 ? '<li><strong>✓ Curso integralizado! Parabéns!</strong></li>' : ''}
        </ul>
    `;
}

// Exportar
function setupExport() {
    // (Removido botão de exportar/imprimir relatório)

    // Exportar JSON
    const btnExportarJSON = document.getElementById('btnExportarJSON');
    if (btnExportarJSON) {
        btnExportarJSON.addEventListener('click', () => {
            const data = {
                obrigatoriasSelecionadas: Array.from(state.obrigatoriasSelecionadas),
                optativasSelecionadas: Array.from(state.optativasSelecionadas),
                manuaisAdicionadas: state.manuaisAdicionadas,
                horasComplementares: state.horasComplementares,
                enfaseEscolhida: state.enfaseEscolhida,
                collapsedCards: Array.from(state.collapsedCards)
            };
            const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'planejamento-ect.json';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 100);
        });
    }

    // Importar JSON
    const inputImportarJSON = document.getElementById('inputImportarJSON');
    if (inputImportarJSON) {
        inputImportarJSON.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                try {
                    const data = JSON.parse(evt.target.result);
                    state.obrigatoriasSelecionadas = new Set(data.obrigatoriasSelecionadas || []);
                    state.optativasSelecionadas = new Set(data.optativasSelecionadas || []);
                    state.manuaisAdicionadas = data.manuaisAdicionadas || [];
                    state.horasComplementares = data.horasComplementares || 0;
                    state.enfaseEscolhida = data.enfaseEscolhida || '';
                    state.collapsedCards = new Set(data.collapsedCards || []);
                    // Atualizar UI
                    document.getElementById('inputComplementares').value = state.horasComplementares;
                    document.getElementById('selectEnfase').value = state.enfaseEscolhida;
                    if (state.enfaseEscolhida) showEnfaseInfo(state.enfaseEscolhida);
                    renderObrigatorias();
                    renderOptativas();
                    renderManuais();
                    calculate();
                    saveToStorage();
                    showToast('Planejamento importado com sucesso!');
                } catch (err) {
                    showToast('Erro ao importar JSON. Verifique o arquivo.', 'warning');
                }
            };
            reader.readAsText(file);
        });
    }
}

// Toast
function showToast(message, type = 'info') {
    showToastWithAction(message, type, null);
}

function showToastWithAction(message, type = 'info', actionCallback = null, actionLabel = 'Desfazer') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);

    if (actionCallback) {
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = actionLabel;
        btn.style.marginLeft = '0.75rem';
        btn.addEventListener('click', () => {
            actionCallback();
            toast.remove();
        });
        toast.appendChild(btn);
    }

    container.appendChild(toast);

    setTimeout(() => {
        if (document.body.contains(toast)) toast.remove();
    }, 5000);
}

// Theme
function setupTheme() {
    const btn = document.getElementById('themeToggle');
    const saved = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', saved);
    
    btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('theme', next);
    });
}

// Init
document.addEventListener('DOMContentLoaded', () => {
    // Onboarding tour
    const onboardingKey = 'calculadorECT_onboarding_v1';
    const onboardingModal = document.getElementById('onboardingModal');
    const btnFecharOnboarding = document.getElementById('btnFecharOnboarding');
    if (onboardingModal && btnFecharOnboarding) {
        if (!localStorage.getItem(onboardingKey)) {
            onboardingModal.style.display = 'flex';
            document.body.style.overflow = 'hidden';
        }
        btnFecharOnboarding.addEventListener('click', () => {
            onboardingModal.style.display = 'none';
            document.body.style.overflow = '';
            localStorage.setItem(onboardingKey, '1');
        });
    }
    setupTheme();
    setupFilters();
    setupSearchOptativas();
    setupManualAdd();
    setupEnfase();
    setupComplementares();
    setupExport();
    loadData();
    // Make sure card minimizers exist on initial load
    setupCardMinimizers();

    // Marcar/Desmarcar tudo obrigatórias
    const btnDesmarcarObr = document.getElementById('btnDesmarcarObrigatorias');
    const btnMarcarObr = document.getElementById('btnMarcarObrigatorias');
    if (btnDesmarcarObr) {
        btnDesmarcarObr.addEventListener('click', () => {
            const prev = new Set(state.obrigatoriasSelecionadas);
            state.obrigatoriasSelecionadas.clear();
            renderObrigatorias();
            calculate();
            saveToStorage();
            showToastWithAction('Todas as obrigatórias foram desmarcadas.', 'info', () => {
                state.obrigatoriasSelecionadas = prev;
                renderObrigatorias();
                calculate();
                saveToStorage();
            }, 'Desfazer');
        });
    }
    if (btnMarcarObr) {
        btnMarcarObr.addEventListener('click', () => {
            // Marcar todas obrigatórias
            let all = [];
            for (const semester of Object.values(state.obrigatorias)) {
                for (const disc of semester) {
                    all.push(disc.codigo);
                }
            }
            state.obrigatoriasSelecionadas = new Set(all);
            renderObrigatorias();
            calculate();
            saveToStorage();
            showToast('Todas as obrigatórias foram marcadas.');
        });
    }

    // Marcar/Desmarcar tudo optativas
    const btnDesmarcarOpt = document.getElementById('btnDesmarcarOptativas');
    const btnMarcarOpt = document.getElementById('btnMarcarOptativas');
    if (btnDesmarcarOpt) {
        btnDesmarcarOpt.addEventListener('click', () => {
            const prev = new Set(state.optativasSelecionadas);
            state.optativasSelecionadas.clear();
            renderOptativas();
            calculate();
            saveToStorage();
            showToastWithAction('Todas as optativas foram desmarcadas.', 'info', () => {
                state.optativasSelecionadas = prev;
                renderOptativas();
                calculate();
                saveToStorage();
            }, 'Desfazer');
        });
    }
    if (btnMarcarOpt) {
        btnMarcarOpt.addEventListener('click', () => {
            // Marcar todas optativas
            let all = state.optativasData.map(d => d.codigo);
            state.optativasSelecionadas = new Set(all);
            renderOptativas();
            calculate();
            saveToStorage();
            showToast('Todas as optativas foram marcadas.');
        });
    }
});
