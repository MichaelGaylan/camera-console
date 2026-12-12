// Camera Finder window: scan, ONVIF search, iSpy import, and a Camera panel to get each camera's
// addresses, see its picture and send it to Camera Console.
(async () => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = t => { const el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.append(el); setTimeout(() => el.remove(), 4000); };
const { token } = await (await fetch('/api/token')).json();
async function api(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { 'Content-Type': 'application/json', 'X-Finder': token }, body: opt.body && JSON.stringify(opt.body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Error ' + r.status); return j;
}
// Keep the app running while this window is open.
const alive = () => api('/api/alive', { method: 'POST' }).catch(() => {});
alive(); setInterval(alive, 15000);

const KIND = { camera: 'Camera', recorder: 'Recorder (DVR/NVR)', cloud: 'App-only camera', router: 'Router', device: 'Other device' };
const TALK = { standard: 'Talk: yes, over the standard ONVIF way', brand: "Talk: only over the maker's own protocol", app: "Talk: only in the maker's app", none: 'Talk: no', varies: 'Talk: depends on the model' };
let info, cat, scan = null, sel = null, shown = [], poll = 0;

// ---- Header and networks ----
info = await api('/api/info');
document.title = info.name; $('#name').textContent = info.name; $('#ver').textContent = `${info.version} · comes with ${info.app}`;
const showConsole = () => { $('#cc').innerHTML = info.consoleOk ? `${esc(info.app)}: <span class="ok">running</span> · <a href="${esc(info.consoleUrl)}" target="_blank" rel="noopener">open it</a>` : `${esc(info.app)}: <span class="warn">not found at ${esc(info.consoleUrl)}</span>`; };
showConsole();
const saved = JSON.parse(localStorage.getItem('finder') || '{}');
$('#nets').innerHTML = info.networks.length ? info.networks.map((n, i) => `<label class="chk"><input type="checkbox" value="${i}" ${n.virtual || (saved.off || []).includes(n.range) ? '' : 'checked'}>`
  + `<span><b>${esc(n.kind || 'Network')}</b> (${esc(n.name)}) · scan ${esc(n.range)} · this computer is ${esc(n.address)}${n.wide ? ' · <span class="mute">this network is bigger; only the 256 addresses around this computer are scanned, type more in Extra ranges</span>' : ''}${n.virtual ? ' · <span class="mute">virtual adapter</span>' : ''}</span></label>`).join('')
  : '<span class="bad">This computer is not on a home network right now.</span>';
$('#extra').value = saved.extra || ''; $('#common').checked = !!saved.common; $('#speed').value = saved.speed || '900';

// ---- Tabs ----
const tabs = (bar, attr, pane, t) => { $$(`${bar} [${attr}]`).forEach(b => b.setAttribute('aria-selected', b.getAttribute(attr) === t)); $$(`[${pane}]`).forEach(p => p.hidden = p.getAttribute(pane) !== t); };
$('#lTabs').onclick = e => { const b = e.target.closest('[data-lt]'); if (b) tabs('#lTabs', 'data-lt', 'data-lp', b.dataset.lt); };
const rTab = t => tabs('#rTabs', 'data-rt', 'data-rp', t);
$('#rTabs').onclick = e => { const b = e.target.closest('[data-rt]'); if (b) rTab(b.dataset.rt); };

// ---- Scan ----
$('#go').onclick = async () => {
  const ranges = $$('#nets input:checked').map(i => info.networks[+i.value].range);
  localStorage.setItem('finder', JSON.stringify({ extra: $('#extra').value, common: $('#common').checked, speed: $('#speed').value, off: info.networks.filter((n, i) => !$(`#nets input[value="${i}"]`)?.checked).map(n => n.range) }));
  try { show(await api('/api/scan', { method: 'POST', body: { ranges, extra: $('#extra').value, common: $('#common').checked, timeout: +$('#speed').value } })); }
  catch (e) { $('#errs').textContent = e.message; }
};
$('#stop').onclick = async () => show(await api('/api/scan/stop', { method: 'POST' }));
$('#showAll').onchange = () => scan && show(scan);
function show(s) {
  scan = s; clearTimeout(poll);
  $('#go').disabled = s.running; $('#stop').hidden = !s.running; $('#bar').hidden = !s.running;
  $('#bar span').style.width = s.total ? `${Math.round(100 * s.done / s.total)}%` : '0';
  $('#prog').textContent = s.running ? `${s.phase}: ${s.done} of ${s.total}` : s.finished ? `${s.phase} in ${Math.round((s.finished - s.started) / 1000)} s` : '';
  $('#errs').innerHTML = (s.errors || []).map(esc).join('<br>');
  $('#notes').innerHTML = (s.notes || []).map(n => `<div class="note">${esc(n)}</div>`).join('');
  const res = s.results || [], cams = res.filter(r => ['camera', 'recorder', 'cloud'].includes(r.kind));
  const list = $('#showAll').checked ? res : res.filter(r => r.kind !== 'device');
  $('#count').textContent = s.results ? `${cams.length} camera${cams.length === 1 ? '' : 's'} or recorder${cams.length === 1 ? '' : 's'} · ${res.length} device${res.length === 1 ? '' : 's'} in all` : '';
  $('#list').innerHTML = list.map(r => `<tr data-ip="${esc(r.ip)}" aria-selected="${sel?.ip === r.ip}"><td><b>${esc(r.ip)}</b>${r.gateway ? '<br><span class="mute">your router</span>' : ''}</td>`
    + `<td><span class="tag ${r.kind}">${KIND[r.kind]}</span>${r.onvif ? ' <span class="tag">ONVIF</span>' : ''}${r.name ? `<br><span class="mute">${esc(r.name.slice(0, 50))}</span>` : ''}</td>`
    + `<td>${esc(r.maker?.label || r.macMaker || '')}${r.how ? `<br><span class="mute">by ${esc(r.how)}</span>` : ''}</td><td>${esc(r.ports.join(', '))}</td></tr>`).join('')
    || (s.running ? '' : s.results ? '<tr><td colspan="4" class="mute">Nothing to show yet.</td></tr>' : '');
  if (s.running) poll = setTimeout(async () => show(await api('/api/scan').catch(() => s)), 1000);
}
$('#list').onclick = e => { const tr = e.target.closest('tr[data-ip]'); if (!tr) return; pick(scan.results.find(r => r.ip === tr.dataset.ip)); $$('#list tr').forEach(x => x.setAttribute('aria-selected', x === tr)); };
api('/api/scan').then(s => s.results && show(s)).catch(() => {});

// ---- Camera panel ----
cat = await api('/api/models');
$('#brand').innerHTML = '<option value="">Choose a brand…</option>' + cat.brands.map(b => `<option value="${esc(b.id)}">${esc(b.name)}${b.aka ? ' (' + esc(b.aka) + ')' : ''}</option>`).join('');
const brand = () => cat.brands.find(b => b.id === $('#brand').value);
const model = () => { const b = brand(), i = $('#model').value; return b?.models && i !== '' ? b.models[+i] : null; };
function showBrand() {
  const b = brand(); $('#modelRow').hidden = !b?.models;
  $('#model').innerHTML = b?.models ? '<option value="">Not sure (try every pattern)</option>' + b.models.map((m, i) => `<option value="${i}">${esc(m.model)}</option>`).join('') : '';
  showBrandInfo();
}
function showBrandInfo() {
  const b = brand(), m = model(); if (!b) { $('#bInfo').innerHTML = ''; return; }
  const fam = m ? cat.families[m.family] : null, talk = m?.talk || b.talk;
  $('#bInfo').innerHTML = [m?.notes, fam?.notes, b.notes].filter(Boolean).map(p => `<p style="margin:0 0 4px">${esc(p)}</p>`).join('')
    + `<p class="mute" style="margin:0">${esc(TALK[talk] || '')}. ONVIF: ${esc(b.onvif)}.</p>`;
}
$('#brand').onchange = showBrand; $('#model').onchange = showBrandInfo;

function pick(r) {
  sel = r; $('#out').innerHTML = ''; shown = [];
  $('#ip').value = r.ip; $('#xaddr').value = r.onvif?.xaddr || '';
  $('#brand').value = r.maker && cat.brands.some(b => b.id === r.maker.brand) ? r.maker.brand : ''; showBrand();
  $('#port').value = r.rtspPort && r.rtspPort !== 554 ? r.rtspPort : '';
  const names = r.ports.map(p => p).join(', ');
  $('#sum').innerHTML = `<dl class="kv"><dt>What</dt><dd><span class="tag ${r.kind}">${KIND[r.kind]}</span>${r.gateway ? ' (the router this computer uses)' : ''}</dd>`
    + (r.maker || r.macMaker ? `<dt>Maker</dt><dd>${esc(r.maker?.label || r.macMaker)}${r.how ? ` <span class="mute">(by ${esc(r.how)})</span>` : ''}</dd>` : '')
    + (r.name ? `<dt>Name</dt><dd>${esc(r.name)}</dd>` : '')
    + (r.mac ? `<dt>Network card</dt><dd>${esc(r.mac)}${r.macMaker ? ` · ${esc(r.macMaker)}` : ''}</dd>` : '')
    + `<dt>Open ports</dt><dd>${esc(names || 'none')}</dd>`
    + (r.server ? `<dt>Says it is</dt><dd>${esc(r.server)}</dd>` : '')
    + (r.webPort ? `<dt>Web page</dt><dd><a href="${r.webPort === 443 ? 'https' : 'http'}://${esc(r.ip)}${[80, 443].includes(r.webPort) ? '' : ':' + r.webPort}" target="_blank" rel="noopener">open the device's own page</a></dd>` : '')
    + '</dl>' + r.hints.map(h => `<div class="small mute">${esc(h)}</div>`).join('')
    + (r.kind === 'cloud' ? '<div class="note">This camera usually works only through its maker\'s app. It can be added only if the maker offers an RTSP option (see the brand notes below).</div>' : '')
    + (r.kind === 'router' ? '<div class="note">This is a router, not a camera. If cameras are plugged into it, open its web page and look at its list of connected devices.</div>' : '');
  $('#pic').textContent = 'Enter the user and password, then click Find working address' + (r.onvif ? ' or Get addresses.' : '.');
  rTab(r.onvif ? 'ask' : 'model');
}

// One address result with its buttons.
function rowHtml(a, i) {
  return `<div class="res"><b>${esc(a.label)}</b>${a.status ? `<div>${a.status}</div>` : ''}`
    + (a.main ? `<div>Main: <code>${esc(a.main)}</code></div>` : '') + (a.sub ? `<div>Sub: <code>${esc(a.sub)}</code></div>` : '')
    + (a.notes ? `<div class="mute">${esc(a.notes)}</div>` : '')
    + (a.main ? `<div class="row"><button type="button" data-act="pic" data-i="${i}">Show picture</button><button type="button" data-act="copy" data-i="${i}">Copy</button><button type="button" class="pri" data-act="add" data-i="${i}">Add to ${esc(info.app)}</button></div>` : '') + '</div>';
}
function showRows(list, head = '') { shown = list; $('#out').innerHTML = head + list.map(rowHtml).join(''); }
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = (b.closest('#iList') ? ispyRows : shown)[+b.dataset.i]; if (!a) return;
  if (b.dataset.act === 'pic') picture(a.sub || a.main);
  if (b.dataset.act === 'copy') { await navigator.clipboard.writeText(a.sub ? `Substream: ${a.sub}\nMain stream: ${a.main}` : a.main).then(() => toast('Copied'), () => toast('Copy did not work: select the address and press Ctrl+C')); }
  if (b.dataset.act === 'add') toConsole(a);
});
async function picture(url) {
  $('#pic').textContent = 'Getting a picture (up to 12 seconds)…';
  try {
    const r = await fetch('/api/picture', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Finder': token }, body: JSON.stringify({ url }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'no picture');
    const img = new Image(); img.src = URL.createObjectURL(await r.blob()); img.alt = 'Camera picture'; $('#pic').replaceChildren(img);
  } catch (e) { $('#pic').innerHTML = `<span class="bad">No picture: ${esc(e.message)}</span>`; }
}
// Camera Console opens its Add camera window with these addresses filled in.
function toConsole(a) {
  const p = new URLSearchParams({ name: a.name || sel?.name || (brand()?.name ? `${brand().name} ${$('#ch').value || 1}` : 'Camera'), det: a.sub || a.main, rec: a.sub ? a.main : '' });
  window.open(`${info.consoleUrl}/#add?${p}`, '_blank', 'noopener');
  toast(`Opening ${info.app}: check the name, then click Add there`);
}

const query = () => ({ brand: $('#brand').value, model: $('#model').value, ip: $('#ip').value.trim(), user: $('#user').value.trim(), pass: $('#pass').value, ch: +$('#ch').value || 1, port: +$('#port').value || 0 });
const check = q => { if (!q.ip) { toast("Enter the camera's IP address"); $('#ip').focus(); return false; } if (!q.brand) { toast('Choose a brand first (or Other / not listed)'); $('#brand').focus(); return false; } return true; };
$('#fill').onclick = async () => {
  const q = query(); if (!check(q)) return;
  try { const list = await api('/api/models/addresses', { method: 'POST', body: q }); showRows(list.filter(a => a.main), list.length > 1 ? '<p class="small" style="margin:0">This brand uses more than one pattern. Use <b>Find working address</b> to see which one answers.</p>' : ''); }
  catch (e) { toast(e.message); }
};
$('#find').onclick = async () => {
  const q = query(); if (!check(q)) return;
  const btn = $('#find'); btn.disabled = true; $('#out').innerHTML = '<p class="small">Trying each address on the camera. This takes up to 20 seconds…</p>';
  try {
    const list = await api('/api/models/find', { method: 'POST', body: q });
    const mark = r => r ? (r.ok ? `<span class="ok">works</span> (${esc(r.codec)}, ${r.width}×${r.height})` : `<span class="bad">${esc(r.error)}</span>`) : '';
    const good = list.filter(a => a.mainResult?.ok), bad = list.filter(a => !a.mainResult?.ok);
    showRows([...good.map(a => ({ ...a, sub: a.subResult?.ok ? a.sub : '', status: `Main: ${mark(a.mainResult)}${a.subResult ? ' · Sub: ' + mark(a.subResult) : ''}` })),
      ...bad.map(a => ({ ...a, main: '', sub: '', status: `Main: ${mark(a.mainResult)}` }))],
      good.length ? `<p class="ok" style="margin:0">Found ${good.length === 1 ? 'a working address' : good.length + ' working patterns'}.</p>` : '<p class="bad" style="margin:0">No pattern answered. Check the user and password. If the camera answered ONVIF, try Ask the camera. If iSpy shows this camera, use Import from iSpy.</p>');
    if (good[0]) picture(good[0].subResult?.ok ? good[0].sub : good[0].main);
  } catch (e) { $('#out').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  btn.disabled = false;
};
$('#ask').onclick = async () => {
  const xaddr = $('#xaddr').value.trim(); if (!xaddr) return toast('This camera did not answer ONVIF. Use Brand and model instead.');
  const btn = $('#ask'); btn.disabled = true; $('#out').innerHTML = '<p class="small">Asking the camera…</p>';
  try {
    const r = await api('/api/onvif/streams', { method: 'POST', body: { xaddr, user: $('#user').value.trim(), pass: $('#pass').value } });
    const P = r.profiles, title = [r.manufacturer, r.model].filter(Boolean).join(' ');
    if (!P.length) { $('#out').innerHTML = '<p class="bad">The camera gave no stream addresses.</p>'; }
    else {
      const best = { label: `${title || 'Camera'}: best pair`, main: P[0].uri, sub: P.length > 1 ? P[P.length - 1].uri : '', name: r.model || sel?.name || '' };
      showRows([best, ...P.map(p => ({ label: `${p.name || p.token} ${p.width ? `${p.width}×${p.height}` : ''} ${p.codec || ''}`, main: p.uri, name: r.model || '' }))],
        `<p style="margin:0"><b>${esc(title || $('#ip').value)}</b>${r.firmware ? ` · firmware ${esc(r.firmware)}` : ''}${r.talk ? ' · has an audio output (may support Talk)' : ''}</p>`);
      picture(best.sub || best.main);
    }
  } catch (e) { $('#out').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  btn.disabled = false;
};

// ---- ONVIF search ----
let onvifFound = [];
$('#oGo').onclick = async () => {
  const btn = $('#oGo'); btn.disabled = true; $('#oList').innerHTML = '<p class="small">Searching for 3 seconds…</p>';
  try {
    onvifFound = await api('/api/onvif/discover');
    $('#oList').innerHTML = onvifFound.length ? onvifFound.map((c, i) => `<div class="res"><b>${esc(c.ip)}</b> ${esc([c.name, c.hardware].filter(Boolean).join(' ') || 'camera')}<div class="row"><button type="button" data-o="${i}">Use this camera</button></div></div>`).join('')
      : '<p class="small">No cameras answered. Turn on ONVIF in the camera, or use Scan network.</p>';
  } catch (e) { $('#oList').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  btn.disabled = false;
};
$('#oList').onclick = e => {
  const b = e.target.closest('[data-o]'); if (!b) return; const c = onvifFound[+b.dataset.o];
  const r = scan?.results?.find(x => x.ip === c.ip);
  pick(r ? { ...r, onvif: r.onvif || c } : { ip: c.ip, kind: 'camera', maker: null, how: '', mac: '', macMaker: '', ports: [], hints: [], onvif: c, name: [c.name, c.hardware].filter(Boolean).join(' '), title: '', server: '', rtspPort: 0, webPort: 0 });
};

// ---- Import from iSpy ----
let ispyRows = [];
$('#iFile').onchange = async () => {
  const f = $('#iFile').files[0]; if (!f) return;
  if (f.size > 5e6) return toast("That file is too big to be iSpy's camera list");
  try {
    const r = await fetch('/api/import/ispy', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Finder': token }, body: await f.text() });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    ispyRows = j.cameras.map(c => c.url ? { label: c.name, name: c.name, main: withLogin(c.url, c.user, c.pass), sub: c.sub ? withLogin(c.sub, c.user, c.pass) : '', notes: c.subGuessed ? 'Substream is a guess from the main address.' : '' } : { label: `${c.name}: skipped (${c.skipped})` });
    $('#iList').innerHTML = ispyRows.length ? ispyRows.map(rowHtml).join('') : '<p class="bad">No cameras found in that file.</p>';
  } catch (e) { $('#iList').innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  $('#iFile').value = '';
};
// iSpy keeps the login in its own boxes; put it into the address so the picture and Add work.
function withLogin(url, user, pass) {
  if (!user || /^\w+:\/\/[^/]*@/.test(url)) return url;
  return url.replace(/^(\w+:\/\/)/, `$1${encodeURIComponent(user)}:${encodeURIComponent(pass || '')}@`);
}
})().catch(e => { document.body.insertAdjacentHTML('afterbegin', `<p style="color:#e81123;padding:10px">Camera Finder could not start: ${String(e.message).replace(/</g, '&lt;')}. Close this window and open Camera Finder again.</p>`); });
