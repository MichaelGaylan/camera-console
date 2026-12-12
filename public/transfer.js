// Settings → Export / Import (CAM-106-108): the camera list with every setting, detection
// zones and the screen layout, in one file to set up another computer.
(() => {
const { $, $$, esc, api, toast } = window.cc;
let file = null;
const res = (id, txt, kind) => { const el = $(id); el.textContent = txt; el.className = 'chkres' + (kind ? ' ' + kind : ''); };

$('#xPw').onchange = () => { $('#xPwRow').hidden = !$('#xPw').checked; $('#xNoPw').hidden = $('#xPw').checked; };
$('#xGo').onclick = async () => {
  const withPw = $('#xPw').checked, fp = $('#xFp').value;
  if (withPw && fp.length < 8) { res('#xRes', 'Choose a file password of at least 8 characters.', 'bad'); $('#xFp').focus(); return; }
  if (withPw && fp !== $('#xFp2').value) { res('#xRes', "The two file passwords don't match.", 'bad'); $('#xFp2').focus(); return; }
  $('#xGo').disabled = true; res('#xRes', 'Exporting…');
  try {
    const r = await fetch('/api/export/cameras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passwords: withPw, filePassword: withPw ? fp : '' }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Error ' + r.status);
    const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'camera-list.json';
    const blob = await r.blob(), j = JSON.parse(await blob.text()), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    res('#xRes', `✓ Saved ${name}: ${j.cameras.length} camera${j.cameras.length === 1 ? '' : 's'}, ${j.passwords === 'locked' ? 'passwords locked with your file password' : 'no passwords'}.`, 'ok');
    $('#xFp').value = $('#xFp2').value = '';
  } catch (e) { res('#xRes', `Export failed: ${e.message}`, 'bad'); }
  $('#xGo').disabled = false;
};

function showList() {
  if (!file) return;
  const here = new Map(window.cc.cams().map(c => [String(c.name).trim().toLowerCase(), c])), rep = $('#iRep').checked;
  $('#iList').innerHTML = file.cameras.map((c, i) => {
    const z = c.motion?.zones?.length || 0, match = rep && here.get(String(c.name || '').trim().toLowerCase());
    return `<label class="chk"><input type="checkbox" value="${i}" checked><b>${esc(c.name || 'Camera')}</b>&nbsp;· ${z} zone${z === 1 ? '' : 's'} · ${match ? 'updates the camera with this name' : 'new camera'}</label>`;
  }).join('');
}
$('#iRep').onchange = showList;
$('#iFile').onchange = async () => {
  const f = $('#iFile').files[0]; file = null; $('#iOpts').hidden = true; res('#iRes', '');
  if (!f) return;
  try {
    if (f.size > 5e6) throw new Error('That file is too big to be a camera list.');
    const j = JSON.parse(await f.text());
    if (j?.type !== 'camera-console-cameras' || !Array.isArray(j.cameras)) throw new Error("That isn't a Camera Console camera list. Use Export camera list on the other computer.");
    file = j;
    $('#iInfo').innerHTML = `<p style="margin:4px 0">${j.cameras.length} camera${j.cameras.length === 1 ? '' : 's'} from <b>${esc(j.console || j.app || 'another console')}</b>`
      + `${j.exported ? ', exported ' + esc(new Date(j.exported).toLocaleString()) : ''}${j.appVersion ? ' (version ' + esc(j.appVersion) + ')' : ''}.`
      + `${j.passwords === 'locked' ? '' : ' The file has no camera passwords: type them again on each camera\'s Camera tab after importing.'}</p>`;
    $('#iFpRow').hidden = j.passwords !== 'locked'; $('#iFp').value = '';
    $('#iLayRow').hidden = !j.layout;
    showList(); $('#iOpts').hidden = false;
  } catch (e) { $('#iInfo').innerHTML = `<p class="bad">${esc(e.message.startsWith('Unexpected') ? 'That file could not be read.' : e.message)}</p>`; }
  $('#iFile').value = '';
};
$('#iGo').onclick = async () => {
  const pick = $$('#iList input:checked').map(i => file.cameras[+i.value].id);
  if (!pick.length) { res('#iRes', 'Check at least one camera.', 'bad'); return; }
  $('#iGo').disabled = true; res('#iRes', 'Importing…');
  try {
    const r = await fetch('/api/import/cameras', { method: 'POST', headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ file, filePassword: $('#iFp').value, pick, replace: $('#iRep').checked, useLayout: $('#iLay').checked }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
    window.cc.setCams(j.cams); window.ccLayout?.set(j.layout);
    const pw = j.passwords === 'unlocked' ? 'with camera passwords' : 'without camera passwords (type them on each camera\'s Camera tab)';
    res('#iRes', `✓ ${j.added} added, ${j.replaced} updated, ${pw}.`, 'ok');
    toast(`Imported ${j.added + j.replaced} camera${j.added + j.replaced === 1 ? '' : 's'}`);
    $('#iFp').value = '';
  } catch (e) { res('#iRes', e.message, 'bad'); }
  $('#iGo').disabled = false;
};
// Opening the tab starts fresh.
window.ccTransfer = { reset() { file = null; $('#iOpts').hidden = true; $('#iInfo').innerHTML = ''; res('#xRes', ''); res('#iRes', ''); $('#xPw').checked = false; $('#xPw').onchange(); $('#xFp').value = $('#xFp2').value = ''; } };
})();
