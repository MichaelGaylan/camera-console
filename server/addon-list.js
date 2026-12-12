// Every add-on in one list (Settings → Add-ons). Each has a fixed id so a license can switch
// add-ons on later (CAM-043-051). For now every add-on is included free.
export const ADDONS = [
  { id: 'ai', name: 'AI check', what: 'Alerts only when a person, vehicle or animal is really there, not for shadows, rain or trees.', open: 'AI and people → Setup' },
  { id: 'plates', name: 'Number plates', what: 'Reads number plates and matches them to people on your lists.', open: 'AI and people → Setup' },
  { id: 'faces', name: 'Face recognition', what: 'Recognises people you add, like Family, and alerts for anyone unknown. Off until you accept the privacy notice.', open: 'AI and people → Setup' },
  { id: 'gate', name: 'Gate or relay for known people', what: 'Switches a gate, light or relay when only known people or vehicles are seen.', open: 'Camera → Alerts tab → "When known (AI)"' },
  { id: 'remote', name: 'Remote access', what: 'Use the console from anywhere, like your iPhone on cell data, through your own private Tailscale network. No router changes.', open: 'Remote access (top bar)' },
];

// What's on right now. ai: the AI settings; cams: camera configs; remote: Remote access status (or null).
export function addonList({ ai, cams, remote }) {
  const known = (cams || []).some(c => (c.alerts?.actions || []).some(a => a.when === 'known' && ['relay', 'webhook'].includes(a.type)));
  const on = { ai: !!ai?.enabled, plates: !!(ai?.enabled && ai?.plates), faces: !!(ai?.enabled && ai?.faces), gate: !!(ai?.enabled && known), remote: !!remote?.serving };
  return ADDONS.map(a => ({ ...a, on: on[a.id], included: true }));
}
