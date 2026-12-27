// Emails a message from the contact form, or a problem report, to the person who runs the site. Nothing is stored here.
// Settings, in the Vercel project: RESEND_API_KEY, MAIL_TO (where messages go), and MAIL_FROM if the default below isn't right.
const KINDS = { fact: 'A mistake in a plant\'s facts', plant: 'A plant to add', broken: 'Something that doesn\'t work', other: 'Something else', report: 'A page broke' };
const HERE = new Set(['https://www.prairieplotter.com']), MINUTES = 10, EACH = 5, ALL = 40; // this many messages in ten minutes, from one person and from everyone
let sent = []; // [when, who], kept in memory only and dropped after ten minutes
const plain = (s, most) => (typeof s === 'string' ? s : '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, most).trim();
const say = (status, why) => Response.json(why ? { ok: false, why } : { ok: true }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request) {
  if (!HERE.has(request.headers.get('origin') || '')) return say(403, 'origin');
  if (Number(request.headers.get('content-length') || 0) > 20000) return say(413, 'long');
  let b; try { const raw = await request.text(); if (raw.length > 20000) return say(413, 'long'); b = JSON.parse(raw); } catch { return say(400, 'read'); }
  if (!b || typeof b !== 'object') return say(400, 'read');
  if (b.site) return say(200); // only a robot fills in the hidden box, and it doesn't need to know
  const kind = Object.hasOwn(KINDS, b.kind) ? b.kind : 'other', text = plain(b.text, 3000), said = plain(b.said, 1000), mail = plain(b.email, 200), page = /^[a-z0-9-]{1,40}$/.test(b.plant || '') ? b.plant : '';
  if (!text) return say(400, 'empty');
  if (mail && !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(mail)) return say(400, 'email');
  const now = Date.now(), who = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim(); sent = sent.filter(s => now - s[0] < MINUTES * 60000);
  if (sent.length >= ALL || sent.filter(s => s[1] === who).length >= EACH) return say(429, 'busy');
  const key = process.env.RESEND_API_KEY, to = process.env.MAIL_TO; if (!key || !to) { console.error('send: RESEND_API_KEY or MAIL_TO is missing'); return say(503, 'off'); }
  sent.push([now, who]);
  const lines = [text, said && 'What they were doing: ' + said, page && 'Plant: https://www.prairieplotter.com/plant.html?p=' + page, kind === 'report' ? '' : mail ? 'Reply to this email to write back to ' + mail + '.' : 'They didn\'t leave an email address.'].filter(Boolean);
  let r; try {
    r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ from: process.env.MAIL_FROM || 'PrairiePlotter <form@prairieplotter.com>', to: [to], subject: 'PrairiePlotter: ' + KINDS[kind] + (page ? ' (' + page + ')' : ''), text: lines.join('\n\n'), ...(mail ? { reply_to: mail } : {}) }) });
  } catch { console.error('send: the email service didn\'t answer'); return say(502, 'mail'); }
  if (!r.ok) { console.error('send: the email service said', r.status); return say(502, 'mail'); } // never the message itself
  return say(200);
}
