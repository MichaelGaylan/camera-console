// Remote access add-on window (top bar → Remote access) and the Settings → Add-ons list.
(() => {
const { $, $$, esc, api, toast } = window.cc;
let st = null;
const DL = 'https://tailscale.com/download/windows', DNS = 'https://login.tailscale.com/admin/dns', MACHINES = 'https://login.tailscale.com/admin/machines';
const link = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`;
const err = e => { $('#remErr').textContent = e ? e.message : ''; };

function render(extra = {}) {
  const s = st || {}, running = s.state === 'running';
  const phones = s.phones || [];
  const step = (done, title, body) => `<li class="${done ? 'done' : 'todo'}"><b>${done ? '✓' : '○'}</b><div><b>${title}</b>${body ? `<p>${body}</p>` : ''}</div></li>`;
  $('#remSteps').innerHTML = [
    step(s.installed, '1. Install Tailscale on this camera computer',
      s.installed ? 'Installed.' : `On the camera computer, open ${link(DL, 'tailscale.com/download/windows')}, click <b>Download Tailscale for Windows</b>, open the downloaded file and click <b>Install</b>. It's free for personal use.`),
    step(running, '2. Sign in to Tailscale on this computer',
      running ? `Connected${s.login ? ' as <b>' + esc(s.login) + '</b>' : ''}.`
      : s.state === 'needs-approval' ? `Your Tailscale account has to approve this computer: open ${link(MACHINES, 'Machines')} and click <b>Approve</b> next to it.`
      : 'Click the Tailscale icon next to the clock (it may be under the <b>^</b> arrow) and click <b>Log in</b>. Your browser opens: sign in with Google, Microsoft or Apple (one you can also use on your iPhone), then click <b>Connect</b>.'),
    step(s.unattended === true, '3. Keep it running after a restart',
      s.unattended === true ? 'On: Tailscale stays connected even when nobody is signed in to Windows.'
      : 'Right-click the Tailscale icon next to the clock → <b>Preferences</b> → <b>Run unattended</b> → <b>Yes</b>. Without this, remote access stops after a restart until someone signs in to Windows.'
        + (s.unattended == null && running ? ' (The console can\'t check this one, so it stays unticked.)' : '')),
    step(s.https, '4. Allow private https addresses (once)',
      s.https ? 'On.' : `Open ${link(DNS, 'DNS settings')} on the Tailscale website (sign in with the same account). Check <b>MagicDNS</b> is enabled, then scroll down to <b>HTTPS Certificates</b> and click <b>Enable HTTPS</b>.`
        + (s.magicDns === false ? ' <b>MagicDNS is off at the moment: click Enable MagicDNS first.</b>' : '')),
    step(s.serving, '5. Turn on remote access', s.serving ? 'On.' : 'Click <b>Turn on remote access</b> below. The first time can take up to 15 seconds.'),
    step(phones.length > 0, '6. Set up your iPhone',
      (phones.length ? `Found ${phones.map(p => '<b>' + esc(p.name) + '</b>' + (p.online ? '' : ' (not connected right now)')).join(', ')}. ` : '')
      + 'In the App Store, search <b>Tailscale</b> and tap <b>Get</b>. Open it, sign in with the same account as step 2, and tap <b>Allow</b> when it asks to add a VPN configuration. Then open the address above in Safari, sign in with the console password, and tap <b>Share</b> → <b>Add to Home Screen</b>.'),
  ].join('');

  const now = $('#remNow'); now.className = 'remnow';
  if (s.funnel) {
    now.classList.add('bad');
    now.innerHTML = '<b>Public sharing (Tailscale Funnel) is on for this computer</b>, so anyone on the internet could reach it. Click <b>Turn off</b>, then <b>Turn on remote access</b> to make it private again.';
  } else if (extra.enable) {
    now.innerHTML = `<b>Tailscale needs your OK once.</b> Open ${link(extra.enable, 'this Tailscale page')}, sign in, click <b>Enable</b>, then come back and click <b>Turn on remote access</b> again.`;
  } else if (s.serving) {
    now.classList.add('on');
    now.innerHTML = `<b>Remote access is on.</b> On your iPhone, with Tailscale connected, open:<br>${link(s.url, s.url)} <button type="button" id="remCopy">Copy</button>`
      + (s.here ? '<br><span class="mute">You are using it right now.</span>' : '');
  } else if (s.state === 'not-running') {
    now.classList.add('bad');
    now.innerHTML = '<b>Tailscale is installed but the console can\'t reach it.</b> Open Tailscale from the Start menu, sign in, then click Check again.' + (s.error ? `<br><span class="mute">${esc(s.error)}</span>` : '');
  } else {
    now.innerHTML = '<b>Remote access is off.</b> Do the steps below in order; each one ticks itself when done.';
  }
  if (s.otherServe && !s.serving) now.innerHTML += '<br><span class="mute">Tailscale on this computer already shares something else at its https address. Turning on remote access replaces it.</span>';
  $('#remOn').hidden = !!s.serving && !s.funnel; $('#remOn').disabled = !running;
  $('#remOff').hidden = !(s.serving || s.funnel);
  $('#remState').textContent = '';
  const c = $('#remCopy'); if (c) c.onclick = () => navigator.clipboard?.writeText(s.url).then(() => toast('Address copied'), () => {});
}
async function load(extra) { st = await api('/api/remote'); render(extra); }
async function act(label, fn) {
  err(); $('#remState').textContent = label; $$('#remOv .zrow button').forEach(b => { b.disabled = true; });
  try { const r = await fn(); st = { ...r, here: st?.here }; render({ enable: r.enable }); if (r.error) err(new Error(r.error)); return r; }
  catch (e) { err(e); render(); } finally { $$('#remOv .zrow button').forEach(b => { b.disabled = false; }); if (st) $('#remOn').disabled = st.state !== 'running'; }
}
$('#remBtn').onclick = async () => { err(); $('#remOv').hidden = false; $('#remNow').textContent = 'Checking Tailscale…'; try { await load(); } catch (e) { err(e); } };
const close = () => { $('#remOv').hidden = true; };
$('#remX').onclick = close; $('#remClose').onclick = close;
$('#remCheck').onclick = () => act('Checking…', () => api('/api/remote'));
$('#remOn').onclick = () => act('Turning on…', () => api('/api/remote/on', { method: 'POST' })).then(r => { if (r?.serving) toast('Remote access is on'); });
$('#remOff').onclick = () => {
  if (st?.here && !confirm('You are using the remote address right now. Turning it off closes this page on this device. Turn it off?')) return;
  act('Turning off…', () => api('/api/remote/off', { method: 'POST', body: { sure: true } })).then(r => { if (r && !r.serving) toast('Remote access is off'); });
};

// ---- Settings → Add-ons ----
async function loadAddons() {
  $('#adList').innerHTML = '<p class="mute small">Checking…</p>';
  try {
    const { addons } = await api('/api/addons');
    $('#adList').innerHTML = addons.map(a => `<div><span class="st ${a.on ? 'on' : 'off'}">${a.on ? 'On' : 'Off'}</span><b>${esc(a.name)}</b><br>${esc(a.what)}<br><span class="mute">Turn on in: ${esc(a.open)}</span></div>`).join('');
  } catch (e) { $('#adList').innerHTML = `<p class="warnrow">${esc(e.message)}</p>`; }
}
$('#sTabs').addEventListener('click', e => { if (e.target.closest('[data-st="addons"]')) loadAddons(); });
})();
