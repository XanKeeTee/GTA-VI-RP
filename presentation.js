export const options = {
  soporte: ['🛠️', 'Algo no funciona'],
  dudas: ['💬', 'Pregunta al equipo'],
  reporte: ['🚩', 'Cuéntanos qué ha ocurrido'],
  ck: ['📋', 'Solicita la revisión de un CK'],
  donacion: ['💜', 'Consulta sobre una aportación'],
  apelacion: ['⚖️', 'Solicita una revisión'],
};

export function channelName(ticket, pending, number, username) {
  const icon = ticket.closed ? '🔴' : pending ? '🟡' : ticket.assigned ? '🔵' : '🟢';
  const slug = username.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40);
  return [icon, ticket.category, String(number).padStart(4, '0'), slug || ticket.owner].join('-');
}

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? escape(url.href) : '';
  } catch {
    return '';
  }
}

function renderText(text) {
  const tokens = /<(a?):([\w]+):(\d{17,20})>|https:\/\/[^\s<>"']+/g;
  let html = '';
  let offset = 0;
  for (const match of text.matchAll(tokens)) {
    html += escape(text.slice(offset, match.index));
    if (match[3]) {
      html += '<img class="emoji" alt=":' + match[2] + ':" src="https://cdn.discordapp.com/emojis/'
        + match[3] + (match[1] ? '.gif' : '.webp') + '">';
    } else {
      html += renderMedia({ url: match[0], name: match[0] });
    }
    offset = match.index + match[0].length;
  }
  return html + escape(text.slice(offset));
}

function renderMedia({ url, name, type }) {
  const src = safeUrl(url);
  const label = escape(name || 'Contenido multimedia');
  if (!src) return label;
  const link = '<a href="' + src + '">' + label + '</a>';
  const path = new URL(url).pathname;
  if (/^image\/(png|jpeg|gif|webp|avif)(?:$|;)/i.test(type) || /\.(png|jpe?g|gif|webp|avif)$/i.test(path)) {
    return '<a href="' + src + '"><img class="media" loading="lazy" referrerpolicy="no-referrer" src="' + src + '" alt="' + label + '"></a>';
  }
  if (/^video\/(mp4|webm)(?:$|;)/i.test(type) || /\.(mp4|webm)$/i.test(path)) {
    return '<video class="media" controls loop playsinline preload="none" src="' + src + '"></video>' + link;
  }
  return link;
}

export function transcript(ticket, title, events, authorName) {
  const rows = events.map(event => {
    const details = JSON.parse(event.details);
    const name = details.username || authorName(event.actor) || event.actor || 'Sistema';
    const files = [...(details.attachments || []), ...(details.media || [])].map(renderMedia);
    return '<article><aside>' + escape(Array.from(name)[0]) + '</aside><section><header><b>' + escape(name)
      + '</b> · ' + escape(event.action) + '</header><time>' + escape(event.time) + '</time><p>'
      + renderText(details.content || details.description || details.reason || details.text || '') + '</p>' + files.join('<br>') + '</section></article>';
  });
  return Buffer.from('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>' + escape(title) + '</title><style>*{box-sizing:border-box}body{background:#222631;color:#edf3f9;font:16px/1.5 system-ui;max-width:850px;margin:auto;padding:32px}h1{color:#bbbaff;font-size:clamp(22px,4vw,32px)}article{display:flex;gap:14px;border-radius:8px;padding:12px 10px}article:hover{background:#2b3040}aside{background:#4b4777;color:#f0eaff;border-radius:50%;width:38px;height:38px;flex:none;text-align:center;line-height:38px}section{min-width:0}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0}time{color:#aabacb;font-size:12px}header b{color:#d0ccff}main>p{padding-bottom:20px;border-bottom:1px solid #464b5b}a{color:#8ddcff;overflow-wrap:anywhere}.emoji{width:1.45em;height:1.45em;vertical-align:middle;object-fit:contain}.media{display:block;max-width:min(100%,520px);max-height:450px;border-radius:8px;margin:8px 0}</style>'
    + '<main><h1>' + escape(title) + '</h1><p>' + escape(ticket.subject) + '</p>' + rows.join('') + '</main></html>');
}
