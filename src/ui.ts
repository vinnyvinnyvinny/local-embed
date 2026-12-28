import { KEY_FORM } from './key.js';
import { READ_ONLY_PAGE } from './read-only-page.js';

export function getHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Local Embedding Service</title>
<style>
:root {
  --primary: #4f46e5;
  --primary-dark: #4338ca;
  --success: #10b981;
  --warning: #f59e0b;
  --danger: #ef4444;
  --bg: #0f172a;
  --surface: #1e293b;
  --surface-2: #334155;
  --border: #334155;
  --text: #f1f5f9;
  --text-muted: #94a3b8;
  --radius: 10px;
  --shadow: 0 4px 6px -1px rgba(0,0,0,.3);
}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:var(--bg);color:var(--text);min-height:100vh;padding:28px 20px}
.wrap{max-width:700px;margin:0 auto}
header{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px}
.header-left{display:flex;align-items:center;gap:10px}
.header-left h1{font-size:18px;font-weight:700;letter-spacing:-.3px}
.dot{width:9px;height:9px;border-radius:50%;background:var(--surface-2);flex-shrink:0;transition:background .3s}
.dot.ok{background:var(--success)}
.dot.warn{background:var(--warning)}
.dot.err{background:var(--danger)}
.header-right{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--text-muted)}
.status-text{font-size:13px;color:var(--text-muted)}
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px;margin-bottom:14px;box-shadow:var(--shadow)}
.card-title{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:var(--text-muted);margin-bottom:14px}
.status-bar{display:flex;align-items:center;gap:10px;font-size:14px}
.status-bar .icon{font-size:16px;line-height:1}
.model-row{display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)}
.model-row:last-child{border-bottom:none;padding-bottom:0}
.model-row:first-child{padding-top:0}
.model-info{display:flex;flex-direction:column;gap:3px}
.model-name{font-size:14px;font-weight:600}
.model-meta{font-size:12px;color:var(--text-muted)}
.model-actions{display:flex;align-items:center;gap:8px}
.badge{display:inline-block;padding:3px 9px;border-radius:20px;font-size:11px;font-weight:600}
.badge.downloaded{background:rgba(16,185,129,.15);color:var(--success)}
.badge.not-downloaded{background:var(--surface-2);color:var(--text-muted)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 18px;border:none;border-radius:7px;font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,opacity .15s}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-primary{background:var(--primary);color:#fff}
.btn-primary:hover:not(:disabled){background:var(--primary-dark)}
.btn-sm{padding:5px 12px;font-size:12px;border-radius:6px}
.btn-outline{background:transparent;border:1px solid var(--border);color:var(--text-muted)}
.btn-outline:hover:not(:disabled){background:var(--surface-2);color:var(--text)}
.btn-full{width:100%}
textarea{width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:7px;color:var(--text);font-size:14px;padding:10px 12px;resize:none;min-height:80px;font-family:inherit;line-height:1.5}
textarea:focus{outline:none;border-color:var(--primary)}
select{background:var(--surface-2);border:1px solid var(--border);border-radius:7px;color:var(--text);font-size:13px;padding:7px 10px;cursor:pointer}
select:focus{outline:none;border-color:var(--primary)}
.options-row{display:flex;gap:12px;margin:10px 0 14px}
.opt-group{display:flex;flex-direction:column;gap:4px}
.opt-label{font-size:11px;color:var(--text-muted);font-weight:600;text-transform:uppercase;letter-spacing:.05em}
.results{margin-top:16px;padding:14px;background:var(--surface-2);border-radius:8px;border:1px solid var(--border)}
.results.hidden{display:none}
.results.error{border-color:var(--danger)}
.result-meta{font-size:12px;color:var(--text-muted);margin-bottom:10px}
.result-meta span{color:var(--text);font-weight:600}
.preview{font-family:'SF Mono','Fira Code',monospace;font-size:12px;color:var(--text-muted);word-break:break-all;line-height:1.6;margin-bottom:10px}
.error-msg{color:var(--danger);font-size:13px}
.spinner{width:14px;height:14px;border:2px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;animation:spin .6s linear infinite;flex-shrink:0}
.spinner-dark{border-color:rgba(0,0,0,.2);border-top-color:var(--primary)}
@keyframes spin{to{transform:rotate(360deg)}}
.similarity-result{margin-top:14px}
.sim-score{font-size:22px;font-weight:700;margin-bottom:8px}
.sim-bar-wrap{background:var(--surface-2);border-radius:4px;height:8px;overflow:hidden}
.sim-bar{height:100%;background:var(--primary);border-radius:4px;transition:width .4s ease}
.sim-label{font-size:12px;color:var(--text-muted);margin-top:6px}
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:520px){.two-col{grid-template-columns:1fr}.options-row{flex-wrap:wrap}}
</style>
</head>
<body>${KEY_FORM}${READ_ONLY_PAGE}
<div class="wrap">
  <header>
    <div class="header-left">
      <div class="dot" id="statusDot"></div>
      <h1>Local Embedding Service</h1>
    </div>
    <div class="header-right">
      <span class="status-text" id="statusText">Connecting…</span>
      <span id="versionText" style="color:var(--text-muted)"></span>
    </div>
  </header>

  <!-- Status bar -->
  <div class="card" id="statusCard">
    <div class="status-bar" id="statusBar">
      <span class="icon">⏳</span>
      <span id="statusBarText">Connecting to service…</span>
    </div>
  </div>

  <!-- Models card -->
  <div class="card">
    <div class="card-title">Models</div>
    <div id="modelList"><div style="color:var(--text-muted);font-size:13px">Loading…</div></div>
  </div>

  <!-- Embed panel -->
  <div class="card">
    <div class="card-title">Embed</div>
    <textarea id="embedText" placeholder="Enter text to embed…" rows="3" oninput="autoResize(this)"></textarea>
    <div class="options-row">
      <div class="opt-group">
        <div class="opt-label">Task</div>
        <select id="taskSelect">
          <option value="search_document">search_document</option>
          <option value="search_query">search_query</option>
          <option value="classification">classification</option>
          <option value="clustering">clustering</option>
        </select>
      </div>
      <div class="opt-group">
        <div class="opt-label">Dimensions</div>
        <select id="dimsSelect">
          <option value="768">768</option>
          <option value="512">512</option>
          <option value="256">256</option>
          <option value="128">128</option>
          <option value="64">64</option>
        </select>
      </div>
    </div>
    <button class="btn btn-primary btn-full" id="embedBtn" onclick="doEmbed()">Embed →</button>
    <div class="results hidden" id="embedResults">
      <div class="result-meta" id="resultMeta"></div>
      <div class="preview" id="resultPreview"></div>
      <button class="btn btn-outline btn-sm" id="copyBtn" onclick="copyJson()">Copy JSON</button>
      <div class="error-msg" id="resultError"></div>
    </div>
  </div>

  <!-- Similarity panel -->
  <div class="card">
    <div class="card-title">Similarity</div>
    <div class="two-col">
      <div class="opt-group" style="gap:6px">
        <div class="opt-label">Text A</div>
        <textarea id="simTextA" placeholder="First text…" rows="3" oninput="autoResize(this)"></textarea>
      </div>
      <div class="opt-group" style="gap:6px">
        <div class="opt-label">Text B</div>
        <textarea id="simTextB" placeholder="Second text…" rows="3" oninput="autoResize(this)"></textarea>
      </div>
    </div>
    <button class="btn btn-primary btn-full" id="compareBtn" onclick="doCompare()" style="margin-top:12px">Compare →</button>
    <div class="similarity-result hidden" id="simResult">
      <div class="sim-score" id="simScore"></div>
      <div class="sim-bar-wrap"><div class="sim-bar" id="simBar" style="width:0%"></div></div>
      <div class="sim-label" id="simLabel"></div>
    </div>
  </div>
</div>

<script>
let lastResponse = null;
let healthData = null;
let modelList = [];

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.max(80, el.scrollHeight) + 'px';
}

async function fetchHealth() {
  try {
    const r = await fetch('/health');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    healthData = await r.json();
    applyHealth(healthData);
  } catch {
    applyHealth(null);
  }
}

function applyHealth(h) {
  const dot = document.getElementById('statusDot');
  const text = document.getElementById('statusText');
  const barText = document.getElementById('statusBarText');
  const barIcon = document.querySelector('#statusBar .icon');
  const versionEl = document.getElementById('versionText');

  if (!h) {
    dot.className = 'dot err';
    text.textContent = 'Offline';
    barIcon.textContent = '✗';
    barText.textContent = 'Service unreachable';
    barText.style.color = 'var(--danger)';
    return;
  }

  if (h.version) versionEl.textContent = 'v' + h.version;

  if (h.model_loaded) {
    dot.className = 'dot ok';
    text.textContent = 'Ready';
    barIcon.textContent = '✓';
    barText.textContent = (h.model || 'Model') + ' ready';
    barText.style.color = 'var(--success)';
  } else {
    const model = modelList.find(m => m.is_default);
    const [short, long] = model?.downloading ? ['Downloading…', 'Downloading ' + model.name + '…']
      : model && !model.downloaded ? ['No model', 'Model not downloaded']
      : ['Idle', 'Model will load on first use'];
    dot.className = 'dot warn';
    text.textContent = short;
    barIcon.textContent = '○';
    barText.textContent = long;
    barText.style.color = 'var(--text-muted)';
  }
}

function escapeHtml(s) {
  const el = document.createElement('div');
  el.textContent = s;
  return el.innerHTML;
}

async function fetchModels() {
  const list = document.getElementById('modelList');
  try {
    const r = await fetch('/models');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const models = await r.json();
    modelList = models;
    applyHealth(healthData);
    if (!models.length) { list.innerHTML = '<div style="color:var(--text-muted);font-size:13px">No models available.</div>'; return; }
    list.innerHTML = models.map(m => \`
      <div class="model-row" id="model-row-\${m.name}">
        <div class="model-info">
          <div class="model-name">\${m.name}</div>
          <div class="model-meta">\${m.size_mb}MB · \${m.dimensions}d · \${m.max_tokens} tokens\${m.is_default ? ' · <strong>default</strong>' : ''}</div>
          \${m.download_error ? \`<div class="model-meta" style="color:var(--danger)">Download failed: \${escapeHtml(m.download_error)}</div>\` : ''}
        </div>
        <div class="model-actions">
          <span class="badge \${m.downloaded ? 'downloaded' : 'not-downloaded'}">\${m.downloaded ? 'Downloaded' : 'Not downloaded'}</span>
          \${m.downloading
            ? '<button class="btn btn-outline btn-sm" disabled><div class="spinner spinner-dark"></div> Downloading…</button>'
            : !m.downloaded || m.download_error
              ? \`<button class="btn btn-outline btn-sm write" onclick="pullModel('\${m.name}')">\${m.download_error ? 'Try again' : 'Download'}</button>\`
              : ''}
        </div>
      </div>
    \`).join('');
    // Check more often while something is downloading.
    if (models.some(m => m.downloading)) setTimeout(fetchModels, 2000);
  } catch {
    list.innerHTML = '<div style="color:var(--danger);font-size:13px">Failed to load models.</div>';
  }
}

async function pullModel(name) {
  try {
    await fetch('/models/' + encodeURIComponent(name) + '/pull', { method: 'POST' });
  } catch { /* the list shows what happened */ }
  fetchModels();
}

async function doEmbed() {
  const text = document.getElementById('embedText').value.trim();
  if (!text) return;
  const task = document.getElementById('taskSelect').value;
  const dimensions = parseInt(document.getElementById('dimsSelect').value, 10);
  const btn = document.getElementById('embedBtn');
  const results = document.getElementById('embedResults');
  const meta = document.getElementById('resultMeta');
  const preview = document.getElementById('resultPreview');
  const errEl = document.getElementById('resultError');
  const copyBtn = document.getElementById('copyBtn');

  btn.disabled = true;
  btn.innerHTML = '<div class="spinner"></div> Embedding…';
  results.className = 'results';
  errEl.textContent = '';
  meta.textContent = '';
  preview.textContent = '';
  copyBtn.style.display = 'none';

  try {
    const r = await fetch('/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, task, dimensions })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'HTTP ' + r.status);

    lastResponse = data;
    const vec = data.embeddings[0];
    const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)).toFixed(4);
    const preview5 = vec.slice(0, 5).map(v => v.toFixed(4)).join(', ');

    meta.innerHTML = \`<span>\${data.model}</span> · <span>\${data.dimensions} dims</span> · <span>\${task}</span> · L2 norm: <span>\${norm}</span>\`;
    preview.textContent = \`[\${preview5}, … (\${vec.length} values total)]\`;
    results.classList.remove('hidden', 'error');
    copyBtn.style.display = '';
  } catch (err) {
    results.classList.remove('hidden');
    results.classList.add('error');
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Embed →';
  }
}

function copyJson() {
  if (!lastResponse) return;
  const text = JSON.stringify(lastResponse, null, 2);
  const btn = document.getElementById('copyBtn');
  const done = () => { btn.textContent = 'Copied ✓'; setTimeout(() => { btn.textContent = 'Copy JSON'; }, 1500); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, cb) {
  const el = document.createElement('textarea');
  el.value = text;
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.focus();
  el.select();
  try { document.execCommand('copy'); cb(); } catch {}
  document.body.removeChild(el);
}

async function doCompare() {
  const textA = document.getElementById('simTextA').value.trim();
  const textB = document.getElementById('simTextB').value.trim();
  if (!textA || !textB) return;
  const task = document.getElementById('taskSelect').value;
  const dimensions = parseInt(document.getElementById('dimsSelect').value, 10);
  const btn = document.getElementById('compareBtn');
  const result = document.getElementById('simResult');

  btn.disabled = true;
  btn.innerHTML = '<div class="spinner"></div> Comparing…';
  result.classList.add('hidden');

  try {
    const [rA, rB] = await Promise.all([
      fetch('/embed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: textA, task, dimensions }) }),
      fetch('/embed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: textB, task, dimensions }) })
    ]);
    const [dA, dB] = await Promise.all([rA.json(), rB.json()]);
    if (!rA.ok) throw new Error(dA.error || 'HTTP ' + rA.status);
    if (!rB.ok) throw new Error(dB.error || 'HTTP ' + rB.status);

    const a = dA.embeddings[0];
    const b = dB.embeddings[0];
    // Vectors are already L2-normalised; cosine similarity = dot product
    const sim = a.reduce((s, v, i) => s + v * b[i], 0);
    const pct = Math.max(0, Math.min(1, sim)) * 100;

    document.getElementById('simScore').textContent = 'Cosine similarity: ' + sim.toFixed(4);
    document.getElementById('simScore').style.color = '';
    document.getElementById('simBar').style.width = pct.toFixed(1) + '%';
    document.getElementById('simLabel').textContent = pct.toFixed(1) + '% — ' + similarityLabel(sim);
    result.classList.remove('hidden');
  } catch (err) {
    document.getElementById('simScore').textContent = 'Error: ' + err.message;
    document.getElementById('simScore').style.color = 'var(--danger)';
    document.getElementById('simBar').style.width = '0%';
    result.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Compare →';
  }
}

function similarityLabel(sim) {
  if (sim >= 0.95) return 'Nearly identical';
  if (sim >= 0.85) return 'Very similar';
  if (sim >= 0.70) return 'Similar';
  if (sim >= 0.50) return 'Somewhat related';
  if (sim >= 0.30) return 'Loosely related';
  return 'Not similar';
}

// Init
fetchHealth();
fetchModels();
setInterval(fetchHealth, 3000);
setInterval(fetchModels, 10000);
</script>
</body>
</html>`;
}
