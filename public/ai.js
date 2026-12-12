// AI add-ons on the page: the "AI and people" window and each camera's AI tab.
(() => {
const { $, $$, esc, api, toast } = window.cc;
let st = null, poll = null, openP = null; // openP: the one person open on the People tab (the others show only their name bar)

// ---- Camera settings → AI tab ----
function fillCam(ed) {
  if (!st) api('/api/ai').then(s => { st = s; const e = window.cc.ed(); if (e) fillCam(e); }).catch(() => {});
  const A = ed.ai;
  $$('#aiLook input').forEach(i => { i.checked = A.look.includes(i.value); });
  const groups = [...(st ? st.groups : [{ id: 'family', name: 'Family' }]), { id: 'delivery', name: 'Delivery vehicles' }];
  $('#aiKnown').innerHTML = groups.map(g => `<label class="chk"><input type="checkbox" value="${esc(g.id)}"${A.known.includes(g.id) ? ' checked' : ''}>${esc(g.name)}</label>`).join('');
  const S = st && st.settings;
  $('#aiCamState').textContent = !S || !S.enabled ? 'AI is off for the whole console. Turn it on in AI and people (top bar).'
    : st.missing.length ? 'The AI models are still downloading (AI and people → Setup).'
    : (!S.faces ? 'Face recognition is off in AI and people. ' : '') + (!S.plates ? 'Plate reading is off in AI and people. ' : '') + (!S.vehicles ? 'Vehicle recognition is off in AI and people.' : '');
  $('#aiTestOut').textContent = '';
}
function camChanged() {
  const ed = window.cc.ed(); if (!ed) return;
  ed.ai.look = $$('#aiLook input:checked').map(i => i.value);
  ed.ai.known = $$('#aiKnown input:checked').map(i => i.value);
  window.cc.queueSave();
}
$('#aiLook').addEventListener('change', camChanged);
$('#aiKnown').addEventListener('change', camChanged);
$('#aiTest').onclick = async () => {
  const ed = window.cc.ed(); if (!ed) return;
  await window.cc.flush(); $('#aiTestOut').textContent = 'Looking…';
  try {
    const r = await api('/api/cams/' + encodeURIComponent(ed.id) + '/ai-test', { method: 'POST' });
    const what = { nothing: 'No alert', alert: 'Would alert', known: 'Known only, no alert (known actions run)' }[r.verdict];
    $('#aiTestOut').textContent = `${what}: ${r.reason || 'nothing on the list'} · ${r.objects.map(o => thing(o) + ' ' + Math.round(o.score * 100) + '%').join(', ') || 'nothing seen'} · ${r.ms} ms`;
  } catch (e) { $('#aiTestOut').textContent = e.message; }
};

// One thing the AI saw, in words: "Mail truck", "white pickup" or just "car".
const DELIVERY = { usps: 'Mail truck', ups: 'UPS truck', fedex: 'FedEx truck', amazon: 'Amazon van', dhl: 'DHL van' };
function thing(o) {
  const v = o.vehicle; if (!v) return o.label;
  return v.delivery ? DELIVERY[v.delivery] : [v.color, v.type].filter(Boolean).join(' ') || o.label;
}

// ---- The AI and people window ----
function iTab(t) { $$('#iTabs [data-it]').forEach(b => b.setAttribute('aria-selected', b.dataset.it === t)); $$('[data-ipane]').forEach(p => { p.hidden = p.dataset.ipane !== t; }); $('#aiSave').hidden = t !== 'setup'; }
$('#iTabs').addEventListener('click', e => { const b = e.target.closest('[data-it]'); if (b) iTab(b.dataset.it); });
async function load() { st = await api('/api/ai'); render(); }
function render() {
  const S = st.settings;
  $('#aiOn').checked = S.enabled; $('#aiPlates').checked = S.plates; $('#aiFaces').checked = S.faces; $('#aiVehicles').checked = !!S.vehicles;
  $('#aiKeep').value = S.keepDays; $('#aiMatch').value = S.faceMatch;
  $('#aiNotice').hidden = !($('#aiFaces').checked && !S.consentAt); $('#aiConsent').checked = false;
  $('#aiModels').innerHTML = Object.entries(st.models).filter(([id]) => st.needed.includes(id)).map(([, m]) =>
    `<div class="act"><span>${esc(m.use)} · ${m.mb || '<1'} MB · ${esc(m.license)}</span><b class="small">${m.ready ? 'Ready' : 'Not downloaded'}</b></div>`).join('')
    || '<p class="mute small" style="margin:6px">Turn on AI to see the models it needs.</p>';
  const d = st.downloading;
  $('#aiDlState').textContent = d ? `Downloading ${d.model}: ${d.pct}%` : st.lastError ? 'Last try failed: ' + st.lastError : st.missing.length ? `${st.missing.length} to download` : S.enabled ? 'All models ready.' : '';
  $('#aiDl').hidden = !S.enabled || !st.missing.length || !!d;
  clearTimeout(poll); if (d && !$('#aiOv').hidden) poll = setTimeout(() => load().catch(() => {}), 1000);
  renderPeople(); renderGroups(); renderSeen();
}
const groupBoxes = (sel = []) => st.groups.map(g => `<label class="chk"><input type="checkbox" value="${esc(g.id)}"${sel.includes(g.id) ? ' checked' : ''}>${esc(g.name)}</label>`).join('');
function renderPeople() {
  $('#pGroups').innerHTML = groupBoxes(['family']);
  if (openP && !st.people.some(p => p.id === openP)) openP = null;
  const listNames = ids => st.groups.filter(g => ids.includes(g.id)).map(g => g.name).join(', ');
  const sum = p => [listNames(p.groups) || 'No lists', p.plates.join(', '), p.faces.length + (p.faces.length === 1 ? ' face' : ' faces')].filter(Boolean).join(' · ');
  $('#pplList').innerHTML = st.people.length ? st.people.map(p => `<div class="pp${p.id === openP ? ' open' : ''}" data-p="${esc(p.id)}">
      <button type="button" class="ppbar" data-ptog aria-expanded="${p.id === openP}"><span class="tw" aria-hidden="true">${p.id === openP ? '▾' : '▸'}</span><b>${esc(p.name)}</b><span class="mute small">${esc(sum(p))}</span></button>
      <div class="ppbody"${p.id === openP ? '' : ' hidden'}>
      <div class="f"><label>Name</label><input type="text" data-pf="name" value="${esc(p.name)}" maxlength="60"></div>
      <div class="f"><span class="lb">On lists</span><div class="cks" data-pf="groups">${groupBoxes(p.groups)}</div></div>
      <div class="f"><label>Number plates</label><input type="text" data-pf="plates" value="${esc(p.plates.join(', '))}" autocapitalize="characters" spellcheck="false"></div>
      <div class="faces">${p.faces.map(f => `<span><img src="/api/ai/pic/${esc(f.id)}.jpg" alt="Face picture of ${esc(p.name)}"><button type="button" data-rmface="${esc(f.id)}" aria-label="Remove this face">✕</button></span>`).join('') || '<span class="mute small">No face pictures yet.</span>'}</div>
      <div class="zrow"><label class="btn"><input type="file" accept="image/*" multiple hidden data-photo>Add face photo</label><button type="button" data-psave>Save</button><button type="button" class="del" data-pdel>Delete person</button></div>
      </div>
    </div>`).join('') : '<p class="mute small">Nobody added yet.</p>';
  $$('#pplList label.btn').forEach(l => { l.style.cssText = 'display:inline-flex;align-items:center;cursor:pointer;border:1px solid #adadad;background:#e1e1e1;padding:2px 10px;min-height:28px'; });
}
function renderGroups() {
  $('#grpList').innerHTML = st.groups.map(g => `<div class="zrow" data-g="${esc(g.id)}"><input type="text" value="${esc(g.name)}" maxlength="40" aria-label="List name"><button type="button" data-grm>Remove</button></div>`).join('');
}
function renderSeen() {
  const opts = st.people.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('#seenList').innerHTML = st.seen.length ? st.seen.map(x => `<figure data-s="${esc(x.id)}"><img src="/api/ai/pic/${esc(x.id)}.jpg" alt="${x.kind === 'face' ? 'Face' : 'Plate ' + esc(x.text)}" loading="lazy">
      <figcaption>${x.kind === 'plate' ? '<b>' + esc(x.text) + '</b> · ' : ''}${esc(x.cam)} · ${window.cc.day(x.at)} ${window.cc.clock(x.at)}</figcaption>
      ${opts ? `<select aria-label="Person">${opts}</select><div class="zrow"><button type="button" data-claim>Add</button><button type="button" data-forget>Forget</button></div>` : '<span class="mute">Add a person first.</span>'}</figure>`).join('')
    : '<p class="mute small">Nothing yet. Faces and plates the cameras see that match nobody show up here.</p>';
}
const err = e => { $('#aiErr').textContent = e ? e.message : ''; };
async function act(fn) { err(); try { st = await fn(); render(); return true; } catch (e) { err(e); return false; } }

$('#aiBtn').onclick = async () => { err(); iTab('setup'); $('#aiOv').hidden = false; try { await load(); } catch (e) { err(e); } };
const close = () => { $('#aiOv').hidden = true; clearTimeout(poll); };
$('#aiX').onclick = close; $('#aiClose').onclick = close;
$('#aiFaces').onchange = () => { $('#aiNotice').hidden = !($('#aiFaces').checked && !st.settings.consentAt); };
$('#aiSave').onclick = () => act(() => api('/api/ai/settings', { method: 'PUT', body: { enabled: $('#aiOn').checked, plates: $('#aiPlates').checked, vehicles: $('#aiVehicles').checked,
  faces: $('#aiFaces').checked, consent: $('#aiConsent').checked, keepDays: +$('#aiKeep').value, faceMatch: +$('#aiMatch').value } })).then(ok => { if (ok) toast('AI settings saved'); });
$('#aiDl').onclick = () => act(() => api('/api/ai/download', { method: 'POST' }));
$('#aiWipe').onclick = () => { if (confirm('Delete every face picture and face print, and turn face recognition off? People and plates stay.')) act(() => api('/api/ai/delete-face-data', { method: 'POST' })).then(ok => { if (ok) toast('Face data deleted'); }); };

$('#aiTry').onchange = async () => {
  const f = $('#aiTry').files[0]; if (!f) return; err(); $('#aiTryOut').textContent = 'Looking…';
  try {
    const r = await fetch('/api/ai/try', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: await toJpeg(f) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    $('#aiTryOut').textContent = (j.things.map(t => t.text + ' ' + Math.round(t.score * 100) + '%').join(', ') || 'Nothing found') + ` · ${j.ms} ms`
      + (j.vehiclesOn ? '' : ' · Vehicle recognition is off or still downloading');
  } catch (e) { $('#aiTryOut').textContent = e.message; }
  $('#aiTry').value = '';
};
const platesOf = v => v.split(/[,;\s]+/).filter(Boolean);
$('#pAdd').onclick = () => {
  const name = $('#pName').value.trim(); if (!name) { $('#pName').focus(); return; }
  const before = new Set(st.people.map(p => p.id));
  act(async () => { const s = await api('/api/ai/people', { method: 'POST', body: { name, groups: $$('#pGroups input:checked').map(i => i.value), plates: platesOf($('#pPlates').value) } });
    const added = s.people.find(p => !before.has(p.id)); if (added) openP = added.id; return s; })
    .then(ok => { if (ok) { $('#pName').value = $('#pPlates').value = ''; toast(name + ' added'); } });
};
$('#pplList').addEventListener('click', e => {
  const box = e.target.closest('[data-p]'); if (!box) return; const pid = box.dataset.p, url = '/api/ai/people/' + encodeURIComponent(pid);
  if (e.target.closest('[data-ptog]')) { openP = openP === pid ? null : pid; renderPeople(); return; }
  if (e.target.closest('[data-psave]')) act(() => api(url, { method: 'PUT', body: { name: box.querySelector('[data-pf=name]').value,
    groups: [...box.querySelectorAll('[data-pf=groups] input:checked')].map(i => i.value), plates: platesOf(box.querySelector('[data-pf=plates]').value) } })).then(ok => { if (ok) toast('Saved'); });
  if (e.target.closest('[data-pdel]') && confirm('Delete this person and their face pictures?')) act(() => api(url, { method: 'DELETE' }));
  const rf = e.target.closest('[data-rmface]'); if (rf) act(() => api(url + '/faces/' + encodeURIComponent(rf.dataset.rmface), { method: 'DELETE' }));
});
// Face photos: shrink on the phone/PC first (max 1280 px), then send as a JPEG.
async function toJpeg(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
}
$('#pplList').addEventListener('change', async e => {
  const inp = e.target.closest('[data-photo]'); if (!inp) return;
  const pid = inp.closest('[data-p]').dataset.p; err();
  for (const f of inp.files) {
    try {
      const r = await fetch('/api/ai/people/' + encodeURIComponent(pid) + '/photo', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: await toJpeg(f) });
      const j = await r.json(); if (!r.ok) throw new Error(f.name + ': ' + (j.error || r.status)); st = j; toast('Face added');
    } catch (x) { err(x); }
  }
  render();
});
$('#grpAdd').onclick = () => { $('#grpList').insertAdjacentHTML('beforeend', '<div class="zrow" data-g=""><input type="text" maxlength="40" aria-label="List name" placeholder="Like Gate access"><button type="button" data-grm>Remove</button></div>'); $('#grpList').lastElementChild.querySelector('input').focus(); };
$('#grpList').addEventListener('click', e => { if (e.target.closest('[data-grm]')) e.target.closest('[data-g]').remove(); });
$('#grpSave').onclick = () => act(() => api('/api/ai/groups', { method: 'PUT', body: { groups: $$('#grpList [data-g]').map(r => ({ id: r.dataset.g, name: r.querySelector('input').value })) } })).then(ok => { if (ok) toast('Lists saved'); });
$('#seenList').addEventListener('click', e => {
  const fig = e.target.closest('[data-s]'); if (!fig) return; const sid = encodeURIComponent(fig.dataset.s);
  if (e.target.closest('[data-claim]')) act(() => api('/api/ai/seen/' + sid + '/claim', { method: 'POST', body: { person: fig.querySelector('select').value } })).then(ok => { if (ok) toast('Added'); });
  if (e.target.closest('[data-forget]')) act(() => api('/api/ai/seen/' + sid, { method: 'DELETE' }));
});

window.ccAi = { fillCam };
})();
