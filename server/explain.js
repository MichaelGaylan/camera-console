// Turns ffmpeg's last error lines into a plain reason a person can act on.
// Returns { text, detail } where detail is ffmpeg's own last line (passwords hidden).

const hide = s => s.replace(/(\w+:\/\/)[^@/\s]*@/g, '$1***@');

const RULES = [
  [/\b401\b|Unauthorized/i, 'The camera refused the user name or password. Check them in this camera\'s settings (User name and Password, or the address).'],
  [/\b403\b|Forbidden/i, 'The camera said no (Forbidden). This user may not be allowed to watch this stream.'],
  [/\b453\b|Not Enough Bandwidth|\b503\b|Service Unavailable/i, 'The camera is busy: too many programs are watching it. Close iSpy or the camera\'s own viewer on this PC and it will connect.'],
  [/\b404\b|Not Found|\b454\b|Session Not Found/i, 'The camera doesn\'t have this stream address. The part after the port number is wrong.'],
  [/\b461\b|Unsupported transport|nonmatching transport/i, 'The camera doesn\'t accept this connection type (TCP or UDP). With Connection set to Automatic the console tries the other one.'],
  [/Connection refused/i, 'Nothing answered on that port. The port number may be wrong, or RTSP is turned off in the camera or recorder.'],
  [/No route to host|Network is unreachable|Host is unreachable/i, 'This PC can\'t reach that IP address. The camera may be off or its IP address may have changed.'],
  [/timed out|Connection timed out|Operation timed out|ETIMEDOUT/i, 'The camera didn\'t answer. Check that it\'s on and that the IP address is right (it may have changed).'],
  [/Name or service not known|getaddrinfo|Failed to resolve|No such host/i, 'Can\'t find that camera name on the network. Use its IP address instead.'],
  [/Invalid data found|could not find codec|Unsupported codec|no decoder|Could not find codec parameters/i, 'The camera answered but didn\'t send video ffmpeg can read. Try the other stream address.'],
  [/No such file or directory/i, 'That video file doesn\'t exist.'],
];

export function explainFfmpeg(stderr, o = {}) {
  const lines = String(stderr || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const detail = lines.length ? hide(lines[lines.length - 1]).slice(0, 300) : '';
  const all = lines.join('\n');
  for (const [re, text] of RULES) if (re.test(all)) return { text, detail };
  if (o.froze || (o.gotPicture && !lines.length)) return { text: 'Connected, but the picture stopped coming. Weak Wi-Fi or a busy camera usually causes this.', detail };
  if (o.noPicture) return {
    text: o.transport === 'udp'
      ? 'The camera answered but sent no picture over UDP. A firewall may be blocking it; Automatic will try TCP.'
      : 'The camera answered but sent no picture within 30 seconds. Check the stream address, or close other programs watching this camera.',
    detail,
  };
  return { text: lines.length ? 'ffmpeg stopped: ' + detail : 'The connection closed without an error message.', detail };
}
