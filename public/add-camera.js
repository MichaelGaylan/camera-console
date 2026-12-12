// Add camera window: brand and model, ONVIF search, paste, and import from iSpy.
(() => {
const { $, $$, esc, api, toast } = window.cc;
let cat = null, found = [], picked = null, ispy = [];
const TALK = { standard: 'Talk: yes, over the standard ONVIF way', brand: "Talk: only over the maker's own protocol", app: "Talk: only in the maker's app", none: 'Talk: no', varies: 'Talk: depends on the model' };

async function loadCatalog() {
  if (cat) return cat;
  cat = await api('/api/models');
  $('#amBrand').innerHTML = '<option value="">Choose a brand…</option>' + cat.brands.map(b => `<option value="${esc(b.id)}">${esc(b.name)}${b.aka ? ' (' + esc(b.aka) + ')' : ''}</option>`).join('');
  return cat;
}
const brand = () => cat?.brands.find(b => b.id === $('#amBrand').value);
const model = () => { const b = brand(), i = $('#amModel').value; return b?.models && i !== '' ? b.models[+i] : null; };

function showBrand() {
  const b = brand();
  $('#amModelRow').hidden = !b?.models;
  $('#amModel').innerHTML = b?.models ? '<option value="">Not sure (try every pattern)</option>' + b.models.map((m, i) => `<option value="${i}">${esc(m.model)}</option>`).join('') : '';
  showInfo(); $('#amOut').innerHTML = '';
}
function showInfo() {
  const b = brand(), m = model(); if (!b) { $('#amInfo').innerHTML = ''; return; }
  const fam = m ? cat.families[m.family] : null, talk = m?.talk || b.talk;
  const parts = [m?.notes, fam?.notes, b.notes].filter(Boolean);
  $('#amInfo').innerHTML = parts.map(p => `<p style="margin:0 0 4px">${esc(p)}</p>`).join('')
    + `<p class="talk" style="margin:0">${esc(TALK[talk] || '')}${b.talkHow ? '. ' + esc(b.talkHow) : '.'} ONVIF: ${esc(b.onvif)}.</p>`;
}
$('#amBrand').onchange = showBrand;
$('#amModel').onchange = () => { showInfo(); $('#amOut').innerHTML = ''; };

const query = () => ({ brand: $('#amBrand').value, model: $('#amModel').value, ip: $('#amIp').value.trim(), user: $('#amUser').value.trim(), pass: $('#amPass').value, ch: +$('#amCh').value || 1, port: +$('#amPort').value || 0 });
function check(q) {
  if (!q.brand) { toast('Choose a brand first'); $('#amBrand').focus(); return false; }
  if (!q.ip) { toast("Enter the camera's IP address"); $('#amIp').focus(); return false; }
  return true;
}
function use(main, sub) {
  $('#addDet').value = sub || main || ''; $('#addRec').value = sub ? main : '';
  if (!$('#addName').value.trim()) $('#addName').value = brand()?.name ? `${brand().name} ${$('#amCh').value || 1}` : '';
}
const row = (a, extra = '') => `<div class="res"><b>${esc(a.label)}</b>${extra}`
  + (a.main ? `<div>Main: <code>${esc(a.main)}</code></div>` : '') + (a.sub ? `<div>Sub: <code>${esc(a.sub)}</code></div>` : '')
  + (a.notes ? `<div class="mute">${esc(a.notes)}</div>` : '')
  + (a.main ? `<div><button type="button" data-use="${esc(a.family)}">Use these</button></div>` : '') + '</div>';
let shown = [];
$('#amOut').addEventListener('click', e => { const b = e.target.closest('[data-use]'); if (!b) return; const a = shown.find(x => x.family === b.dataset.use); if (a) { use(a.main, a.okSub === false ? '' : a.sub); toast('Addresses filled in below'); } });

$('#amFill').onclick = async () => {
  const q = query(); if (!check(q)) return;
  shown = await api('/api/models/addresses', { method: 'POST', body: q }).catch(e => (toast(e.message), []));
  $('#amOut').innerHTML = shown.length ? (shown.length > 1 ? '<p style="margin:4px 0">This brand uses more than one pattern. Pick the one that matches, or use <b>Find working address</b>.</p>' : '') + shown.map(a => row(a)).join('') : '';
  const first = shown.find(a => a.main); if (shown.length === 1 && first) use(first.main, first.sub);
};
$('#amFind').onclick = async () => {
  const q = query(); if (!check(q)) return;
  const btn = $('#amFind'); btn.disabled = true; $('#amOut').innerHTML = '<p>Trying each address on the camera. This takes up to 20 seconds…</p>';
  try {
    const list = await api('/api/models/find', { method: 'POST', body: q });
    shown = list.map(a => ({ ...a, okSub: a.subResult ? a.subResult.ok : undefined }));
    const good = shown.filter(a => a.mainResult?.ok);
    const mark = r => r ? (r.ok ? `<span class="ok">works</span> (${esc(r.codec)}, ${r.width}×${r.height})` : `<span class="bad">${esc(r.error)}</span>`) : '';
    $('#amOut').innerHTML = (good.length ? `<p style="margin:4px 0" class="ok">Found ${good.length === 1 ? 'a working address' : good.length + ' working patterns'}.</p>`
      : '<p style="margin:4px 0" class="bad">No pattern answered. Check the IP address, user and password. If iSpy shows this camera, copy its address from iSpy (Paste addresses or Import from iSpy).</p>')
      + [...good, ...shown.filter(a => !a.mainResult?.ok)].map(a => row({ ...a, sub: a.okSub === false ? '' : a.sub, main: a.mainResult?.ok ? a.main : '' },
        `<div>Main: ${mark(a.mainResult)}${a.subResult ? ' · Sub: ' + mark(a.subResult) : ''}</div>`)).join('');
    if (good[0]) { use(good[0].main, good[0].okSub ? good[0].sub : ''); toast('Working address filled in below'); }
  } catch (e) { $('#amOut').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  btn.disabled = false;
};

// ---- Search my network (ONVIF) ----
$('#asGo').onclick = async () => {
  const btn = $('#asGo'); btn.disabled = true; $('#asList').innerHTML = '<p>Searching for 3 seconds…</p>'; $('#asAuth').hidden = true; $('#asOut').innerHTML = '';
  try {
    found = await api('/api/onvif/discover');
    $('#asList').innerHTML = found.length ? found.map((c, i) => `<label class="chk"><input type="radio" name="asPick" value="${i}">${esc(c.ip)} · ${esc([c.name, c.hardware].filter(Boolean).join(' ') || 'camera')}</label>`).join('')
      : '<p>No cameras answered. Turn on ONVIF in the camera, or use Brand and model.</p>';
  } catch (e) { $('#asList').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  btn.disabled = false;
};
$('#asList').addEventListener('change', e => { picked = found[+e.target.value]; $('#asAuth').hidden = !picked; $('#asOut').innerHTML = ''; });
$('#asGet').onclick = async () => {
  if (!picked) return; const btn = $('#asGet'); btn.disabled = true; $('#asOut').innerHTML = '<p>Asking the camera…</p>';
  try {
    const r = await api('/api/onvif/streams', { method: 'POST', body: { xaddr: picked.xaddr, user: $('#asUser').value.trim(), pass: $('#asPass').value } });
    const P = r.profiles;
    $('#asOut').innerHTML = `<p style="margin:4px 0"><b>${esc([r.manufacturer, r.model].filter(Boolean).join(' ') || picked.ip)}</b>${r.talk ? ' · has an audio output (may support Talk)' : ''}</p>`
      + (P.length ? P.map(p => `<div class="res"><b>${esc(p.name || p.token)}</b> ${p.width ? `${p.width}×${p.height}` : ''} ${esc(p.codec)}<div><code>${esc(p.uri)}</code></div></div>`).join('') : '<p class="bad">The camera gave no stream addresses.</p>');
    if (P.length) { $('#addDet').value = P[P.length - 1].uri; $('#addRec').value = P.length > 1 ? P[0].uri : ''; if (!$('#addName').value.trim()) $('#addName').value = r.model || picked.name || ''; toast('Addresses filled in below'); }
  } catch (e) { $('#asOut').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  btn.disabled = false;
};

// ---- Import from iSpy ----
$('#aiFile').onchange = async () => {
  const f = $('#aiFile').files[0]; if (!f) return;
  if (f.size > 5e6) return toast('That file is too big to be iSpy\'s camera list');
  try {
    const r = await fetch('/api/import/ispy', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: await f.text() });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    ispy = j.cameras;
    $('#aiList').innerHTML = ispy.length ? ispy.map((c, i) => c.url
      ? `<div class="res"><label class="chk"><input type="checkbox" value="${i}" checked><b>${esc(c.name)}</b>${c.brand ? ' · looks like ' + esc(c.brand) : ''}</label>`
        + `<div>Sub: <code>${esc(c.sub || c.url)}</code></div>${c.sub ? `<div>Main: <code>${esc(c.url)}</code></div>` : ''}${c.subGuessed ? '<div class="mute">Substream is a guess from the main address. If the tile stays black, edit the camera and use the main address for both.</div>' : ''}</div>`
      : `<div class="res mute">${esc(c.name)}: skipped (${esc(c.skipped)})</div>`).join('') : '<p class="bad">No cameras found in that file.</p>';
    $('#aiGoRow').hidden = !ispy.some(c => c.url);
  } catch (e) { $('#aiList').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  $('#aiFile').value = '';
};
$('#aiGo').onclick = async () => {
  const pick = $$('#aiList input:checked').map(i => ispy[+i.value]); if (!pick.length) return toast('Check at least one camera');
  let n = 0;
  for (const c of pick) {
    try { window.cc.addCam(await api('/api/cams', { method: 'POST', body: { name: c.name, detectUrl: c.sub || c.url, recordUrl: c.sub ? c.url : '', transport: c.transport || 'auto', ...(c.user ? { user: c.user, pass: c.pass } : {}) } })); n++; } catch (e) { toast(`${c.name}: ${e.message}`); }
  }
  toast(`Added ${n} camera${n === 1 ? '' : 's'}`); $('#addOv').hidden = true;
};

// ---- Window ----
function aTab(t) {
  $$('#aTabs [data-at]').forEach(b => b.setAttribute('aria-selected', b.dataset.at === t));
  $$('[data-apane]').forEach(p => p.hidden = p.dataset.apane !== t);
  $('#aFields').hidden = t === 'ispy'; $('#addGo').hidden = t === 'ispy';
}
$('#aTabs').addEventListener('click', e => { const b = e.target.closest('[data-at]'); if (b) aTab(b.dataset.at); });
async function openAdd(tab = 'model') {
  $('#addForm').reset(); $$('#amOut,#asList,#asOut,#aiList,#amInfo').forEach(el => el.innerHTML = ''); $('#asAuth').hidden = true; $('#aiGoRow').hidden = true;
  aTab(tab); $('#addOv').hidden = false;
  try { await loadCatalog(); showBrand(); } catch (e) { toast(e.message); }
  if (tab === 'model') $('#amBrand').focus();
}
$('#addBtn').onclick = () => openAdd();
// Camera Finder's "Add to Camera Console" opens the console at #add?name=…&det=…&rec=…
// Fill in the Add camera window with them (once signed in), then drop them from the address bar.
async function fromFinder() {
  const m = /^#add\?(.*)$/.exec(location.hash); if (!m || $('#app').hidden) return;
  history.replaceState(null, '', location.pathname + location.search);
  const p = new URLSearchParams(m[1]);
  await openAdd('paste');
  $('#addName').value = (p.get('name') || '').slice(0, 60); $('#addDet').value = p.get('det') || ''; $('#addRec').value = p.get('rec') || '';
  toast('Camera from Camera Finder: check the name, then click Add'); $('#addName').focus();
}
new MutationObserver(fromFinder).observe($('#app'), { attributes: true, attributeFilter: ['hidden'] });
window.addEventListener('hashchange', fromFinder); fromFinder();
$('#aiToTransfer').onclick = () => { $('#addOv').hidden = true; window.cc.openSettings('transfer'); };
$('#addX').onclick = $('#addCancel').onclick = () => $('#addOv').hidden = true;
$('#addForm').onsubmit = async e => {
  e.preventDefault();
  const det = $('#addDet').value.trim(), rec = $('#addRec').value.trim();
  if (!det && !rec) { toast('Fill in the substream address first'); $('#addDet').focus(); return; }
  try {
    const c = await api('/api/cams', { method: 'POST', body: { name: $('#addName').value.trim() || 'Camera', detectUrl: det || rec, recordUrl: det ? rec : '' } });
    window.cc.addCam(c); $('#addOv').hidden = true; window.cc.edit(c.id);
  } catch (err) { toast(err.message); }
};
})();
