'use strict';
// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'draggable') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
function toast(msg, err) {
  const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), err ? 7000 : 3500);
}
async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: {} };
  if (opts.body !== undefined) { o.body = JSON.stringify(opts.body); o.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch(path, o); } catch (e) { toast('Network error: ' + e.message, true); throw e; }
  if (!r.ok) {
    let d = r.statusText;
    try { const j = await r.json(); d = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail || j); } catch (_) {}
    toast(`${r.status}: ${d}`, true);
    throw new Error(d);
  }
  const ct = r.headers.get('content-type') || '';
  return ct.includes('json') ? r.json() : null;
}
function upload(path, file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', path);
    x.upload.onprogress = e => e.lengthComputable && onProgress(Math.round(e.loaded / e.total * 100));
    x.onload = () => {
      let j = null; try { j = JSON.parse(x.responseText); } catch (_) {}
      if (x.status >= 200 && x.status < 300) resolve(j);
      else { toast(`${x.status}: ${(j && j.detail) || x.statusText}`, true); reject(new Error('upload failed')); }
    };
    x.onerror = () => { toast('Upload network error', true); reject(new Error('net')); };
    const fd = new FormData(); fd.append('file', file); x.send(fd);
  });
}
const bust = u => u ? u + (u.includes('?') ? '&' : '?') + 't=' + Date.now() : u;
const pad = n => String(n).padStart(2, '0');
const toLocalInput = iso => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocalInput = v => v ? new Date(v).toISOString() : undefined;
const fmtTime = iso => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
const dur = s => (s || 0).toFixed(1) + 's';
const pill = s => h('span', { class: 'pill ' + s }, s);
const dotFor = p => h('span', { class: 'dot', style: 'background:' + ((S.platforms[p] || {}).color || '#999') });
const pname = p => (S.platforms[p] || {}).name || p;

const S = { platforms: {}, settings: {}, timer: null };
function poll(fn, ms = 2000) { stopPoll(); S.timer = setInterval(fn, ms); }
function stopPoll() { clearInterval(S.timer); S.timer = null; }

function checkChips(keys, selected, onChange) {
  return h('div', { class: 'row' }, keys.map(k => {
    const cb = h('input', { type: 'checkbox', checked: selected.has(k) });
    const lab = h('label', { class: 'chk' + (selected.has(k) ? ' on' : '') }, cb, dotFor(k), pname(k));
    cb.addEventListener('change', () => { cb.checked ? selected.add(k) : selected.delete(k); lab.classList.toggle('on', cb.checked); onChange && onChange(); });
    return lab;
  }));
}
function seg(options, value, onPick) {
  const wrap = h('div', { class: 'seg' });
  options.forEach(o => {
    const b = h('button', { type: 'button', class: o === value ? 'on' : '', onclick: () => { [...wrap.children].forEach(c => c.classList.toggle('on', c === b)); onPick(o); } }, o);
    wrap.append(b);
  });
  return wrap;
}
const field = (label, input) => h('label', { class: 'f' }, label, input);

// ---------- router ----------
const routes = { videos: renderVideos, clips: renderClips, compose: renderCompose, calendar: renderCalendar };
function route() {
  stopPoll();
  const r = (location.hash.slice(1).split('?')[0]) || 'videos';
  const name = routes[r] ? r : 'videos';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.r === name));
  const v = $('#view'); v.replaceChildren();
  routes[name](v);
}
async function init() {
  try { S.platforms = await api('/api/platforms'); } catch (_) {}
  try { S.settings = await api('/api/settings'); } catch (_) {}
  const b = $('#badges');
  b.append(h('span', { class: 'badge' }, 'LLM: ' + (S.settings.llm || '?')), h('span', { class: 'badge' }, 'Publisher: ' + (S.settings.publisher || '?')));
  if (S.settings.publisher === 'manual') { const hint = $('#hint'); hint.hidden = false; hint.textContent = 'Manual mode: download clip + copy text when due'; }
  window.addEventListener('hashchange', route);
  route();
}

// ---------- Videos ----------
function renderVideos(root) {
  const list = h('div', { class: 'list mt' });
  const prog = h('div', { class: 'bar', hidden: true }, h('i', { style: 'width:0%' }));
  const progTxt = h('div', { class: 'small muted' });
  const input = h('input', { type: 'file', accept: 'video/*', hidden: true });
  const drop = h('div', { class: 'drop' }, 'Drop a long video here, or click to choose a file');
  async function send(file) {
    if (!file) return;
    prog.hidden = false;
    try {
      await upload('/api/videos', file, p => { prog.firstChild.style.width = p + '%'; progTxt.textContent = `Uploading ${file.name}: ${p}%`; });
      toast('Upload complete, processing started');
    } catch (_) {}
    prog.hidden = true; progTxt.textContent = ''; load();
  }
  drop.onclick = () => input.click();
  input.onchange = () => send(input.files[0]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); send(e.dataTransfer.files[0]); };
  root.append(h('h1', {}, 'Videos'), h('p', { class: 'sub' }, 'Upload one long video; ClipWeek finds the best moments.'), drop, input, prog, progTxt, list);

  async function load() {
    let vids; try { vids = await api('/api/videos'); } catch (_) { return; }
    list.replaceChildren(...(vids.length ? vids.map(videoCard) : [h('p', { class: 'muted' }, 'No videos yet.')]));
    if (vids.some(v => v.status !== 'ready' && v.status !== 'error')) { if (!S.timer) poll(load); } else stopPoll();
  }
  function videoCard(v) {
    const cnt = h('input', { type: 'number', value: 6, min: 1, max: 20, style: 'width:70px' });
    return h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('strong', {}, v.name), h('div', { class: 'small muted' }, `${v.clip_count || 0} clips · ${v.duration ? Math.round(v.duration) + 's' : ''}`)),
        pill(v.status),
        v.status === 'ready' ? h('a', { class: 'btn', href: '#clips?v=' + v.id }, 'Open clips') : null,
        cnt,
        h('button', { onclick: async () => { await api(`/api/videos/${v.id}/find`, { method: 'POST', body: { count: +cnt.value || 6 } }); toast('Finding moments again...'); load(); } }, 'Find again'),
        h('button', { class: 'danger', onclick: async () => { if (confirm('Delete this video and its clips?')) { await api('/api/videos/' + v.id, { method: 'DELETE' }); load(); } } }, 'Delete')),
      v.status !== 'ready' ? h('div', { class: 'bar', style: 'margin-top:10px' }, h('i', { style: `width:${v.progress || 0}%` })) : null,
      v.error ? h('div', { class: 'small', style: 'color:#b91c1c;margin-top:6px' }, v.error) : null);
  }
  load();
}

// ---------- Clips ----------
const C = { videoId: null, selId: null, videos: [] };
async function renderClips(root) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (q.get('v')) C.videoId = +q.get('v') || q.get('v');
  const sel = h('select', { style: 'max-width:320px' });
  const grid = h('div', { class: 'grid mt' });
  const editor = h('div');
  const plat = h('div', { class: 'card mt' });
  root.append(h('h1', {}, 'Clip Studio'), h('p', { class: 'sub' }, 'Review, trim and restyle the clips ClipWeek found.'),
    h('div', { class: 'row' }, sel, h('button', { onclick: addManual }, 'Add clip manually')), grid, editor, plat);
  try { C.videos = await api('/api/videos'); } catch (_) { return; }
  sel.append(...C.videos.map(v => h('option', { value: v.id }, v.name)));
  if (!C.videoId || !C.videos.some(v => String(v.id) === String(C.videoId))) C.videoId = C.videos[0] && C.videos[0].id;
  if (C.videoId != null) sel.value = C.videoId;
  sel.onchange = () => { C.videoId = sel.value; C.selId = null; load(true); };
  let clips = [], drawnSel = null;
  async function addManual() {
    if (C.videoId == null) return toast('Upload a video first', true);
    const c = await api('/api/clips', { method: 'POST', body: { video_id: C.videoId, start: 0, end: 30, title: 'New clip' } });
    C.selId = c.id; load(true);
  }
  async function load(redraw) {
    if (C.videoId == null) { grid.replaceChildren(h('p', { class: 'muted' }, 'No videos yet.')); return; }
    try { clips = await api('/api/clips?video_id=' + C.videoId); } catch (_) { return; }
    grid.replaceChildren(...(clips.length ? clips.map(clipCard) : [h('p', { class: 'muted' }, 'No clips yet.')]));
    const cur = clips.find(c => c.id === C.selId);
    if (!cur) { editor.replaceChildren(); plat.hidden = true; drawnSel = null; }
    else if (redraw || drawnSel !== cur.id) { drawnSel = cur.id; drawEditor(cur); }
    if (clips.some(c => c.status === 'rendering')) { if (!S.timer) poll(() => load(false)); } else stopPoll();
  }
  function clipCard(c) {
    return h('div', { class: 'card clip' + (c.id === C.selId ? ' sel' : ''), onclick: () => { C.selId = c.id; load(true); } },
      h('div', { class: 'thumb', style: c.thumb_url ? `background-image:url("${encodeURI(c.thumb_url)}")` : '' }, pill(c.status), h('span', { class: 'score' }, (c.score != null ? Number(c.score).toFixed(1) : '-'))),
      h('div', { class: 'body' }, h('div', { class: 't' }, c.title || 'Untitled'), h('div', { class: 'small muted' }, dur(c.end - c.start)), h('div', { class: 'why' }, c.reason || '')));
  }
  function drawEditor(c) {
    const vid = C.videos.find(v => String(v.id) === String(c.video_id)) || {};
    const st = { title: c.title || '', start: c.start, end: c.end, caption_style: c.caption_style, aspect: c.aspect };
    const player = h('video', { controls: true, src: bust(c.file_url) });
    const src = h('video', { controls: true, preload: 'metadata', src: vid.source_url || '' });
    const seek = () => { try { src.currentTime = st.start; } catch (_) {} };
    src.addEventListener('loadedmetadata', seek);
    const num = (k) => h('input', { type: 'number', step: 0.1, min: 0, value: st[k], oninput: e => { st[k] = parseFloat(e.target.value); if (k === 'start') seek(); } });
    const saveBtn = h('button', { class: 'primary', onclick: save }, 'Save');
    async function save() {
      saveBtn.disabled = true;
      try {
        await api('/api/clips/' + c.id, { method: 'PATCH', body: st });
        toast('Saved, re-rendering...');
        for (let i = 0; i < 150; i++) {
          await new Promise(r => setTimeout(r, 2000));
          const list = await api('/api/clips?video_id=' + C.videoId);
          const n = list.find(x => x.id === c.id);
          if (!n || n.status !== 'rendering') { if (n) { if (n.status === 'error') toast('Render failed', true); player.src = bust(n.file_url); } break; }
        }
      } catch (_) {}
      saveBtn.disabled = false; load(false);
    }
    editor.replaceChildren(h('div', { class: 'editor' },
      h('div', { class: 'col' }, h('div', { class: 'small muted' }, 'Rendered clip'), player, h('div', { class: 'small muted' }, 'Source at start'), src),
      h('div', { class: 'card col' },
        field('Title', h('input', { type: 'text', value: st.title, oninput: e => st.title = e.target.value })),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, field('Start (s)', num('start'))), h('div', { class: 'grow' }, field('End (s)', num('end')))),
        field('Caption style', seg(['normal', 'box', 'highlight', 'none'], st.caption_style, v => st.caption_style = v)),
        field('Aspect', seg(['9:16', '1:1', '16:9'], st.aspect, v => st.aspect = v)),
        c.transcript ? h('div', { class: 'small muted' }, c.transcript) : null,
        h('div', { class: 'row' }, saveBtn, h('button', { class: 'danger', onclick: async () => { if (confirm('Delete clip?')) { await api('/api/clips/' + c.id, { method: 'DELETE' }); C.selId = null; load(true); } } }, 'Delete')))));
    const chosen = new Set();
    plat.hidden = false;
    plat.replaceChildren(h('h2', {}, 'Draft posts from this clip'), checkChips(Object.keys(S.platforms), chosen),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'primary', onclick: async () => {
        if (!chosen.size) return toast('Pick at least one platform', true);
        const posts = await api(`/api/clips/${c.id}/drafts`, { method: 'POST', body: { platforms: [...chosen] } });
        const t = h('div', {}, `Created ${posts.length} draft(s). `, h('a', { href: '#calendar', style: 'color:#fff' }, 'View calendar'));
        $('#toasts').append(h('div', { class: 'toast' }, t)); setTimeout(() => $('#toasts').firstChild && $('#toasts').firstChild.remove(), 6000);
      } }, 'Draft posts')));
  }
  load(true);
}

// ---------- Compose ----------
const P = { clipId: '', media_path: '', media_url: '', base: '', platforms: new Set(), texts: {}, titles: {}, edited: new Set(), when: '', tab: null };
async function renderCompose(root) {
  const keys = Object.keys(S.platforms);
  const mediaBox = h('div', { class: 'col' });
  const tabs = h('div', { class: 'tabs' });
  const pane = h('div');
  const base = h('textarea', { placeholder: 'Write once...', value: P.base, oninput: e => {
    P.base = e.target.value;
    P.platforms.forEach(k => { if (!P.edited.has(k)) P.texts[k] = P.base; });
    drawPane();
  } });
  const when = h('input', { type: 'datetime-local', value: P.when, oninput: e => P.when = e.target.value });
  const file = h('input', { type: 'file', accept: 'image/*,video/*' });
  const clipSel = h('select', {}, h('option', { value: '' }, '-- or pick an existing clip --'));
  file.onchange = async () => {
    if (!file.files[0]) return;
    try { const r = await upload('/api/uploads', file.files[0], () => {}); P.media_path = r.media_path; P.media_url = r.url; P.clipId = ''; clipSel.value = ''; drawMedia(); toast('Media uploaded'); } catch (_) {}
  };
  clipSel.onchange = () => { P.clipId = clipSel.value; if (P.clipId) { P.media_path = ''; P.media_url = ''; } drawMedia(); };
  function drawMedia() {
    mediaBox.replaceChildren();
    const url = P.media_url || (P.clipId && (clipSel.selectedOptions[0] || {}).dataset.url);
    if (url) mediaBox.append(/\.(mp4|mov|webm|mkv)(\?|$)/i.test(url) ? h('video', { class: 'preview-media', controls: true, src: url }) : h('img', { class: 'preview-media', src: url }));
  }
  function drawTabs() {
    if (!P.platforms.has(P.tab)) P.tab = [...P.platforms][0] || null;
    tabs.replaceChildren(...[...P.platforms].map(k => h('button', { class: k === P.tab ? 'on' : '', onclick: () => { P.tab = k; drawTabs(); drawPane(); } }, dotFor(k), ' ', pname(k))));
  }
  function drawPane() {
    const k = P.tab; pane.replaceChildren();
    if (!k) { pane.append(h('p', { class: 'muted' }, 'Select platforms above.')); return; }
    const pf = S.platforms[k] || {};
    const counter = h('div', { class: 'counter' });
    const upd = () => { const n = (P.texts[k] || '').length; counter.textContent = `${n} / ${pf.limit}`; counter.classList.toggle('over', n > pf.limit); };
    const ta = h('textarea', { value: P.texts[k] || '', oninput: e => { P.texts[k] = e.target.value; P.edited.add(k); upd(); } });
    pane.append(pf.title_limit != null ? field(`Title (max ${pf.title_limit})`, h('input', { type: 'text', maxlength: pf.title_limit, value: P.titles[k] || '', oninput: e => P.titles[k] = e.target.value })) : null, ta, counter);
    upd();
  }
  const chips = checkChips(keys, P.platforms, () => { P.platforms.forEach(k => { if (P.texts[k] == null) P.texts[k] = P.base; }); drawTabs(); drawPane(); });
  root.append(h('h1', {}, 'Post once, reach every account'), h('p', { class: 'sub' }, 'One idea, tuned per platform.'),
    h('div', { class: 'card col' },
      h('h2', {}, '1. Media'), h('div', { class: 'row' }, file, h('div', { class: 'grow' }, clipSel)), mediaBox,
      h('h2', {}, '2. Text'), base,
      h('h2', {}, '3. Platforms'), chips, tabs, pane,
      h('h2', {}, '4. Schedule'), h('div', { style: 'max-width:260px' }, when),
      h('div', {}, h('button', { class: 'primary', onclick: saveDrafts }, 'Save drafts'))));
  async function saveDrafts() {
    if (!P.platforms.size) return toast('Pick at least one platform', true);
    let n = 0;
    for (const k of P.platforms) {
      const body = { platform: k, text: P.texts[k] != null ? P.texts[k] : P.base };
      if (P.when) body.scheduled_at = fromLocalInput(P.when);
      if (P.clipId) body.clip_id = +P.clipId || P.clipId;
      if (P.media_path) body.media_path = P.media_path;
      if (S.platforms[k].title_limit != null && P.titles[k]) body.title = P.titles[k];
      try { await api('/api/posts', { method: 'POST', body }); n++; } catch (_) {}
    }
    if (n) { const t = h('div', { class: 'toast' }, `Saved ${n} draft(s). `, h('a', { href: '#calendar', style: 'color:#fff' }, 'View calendar')); $('#toasts').append(t); setTimeout(() => t.remove(), 6000); }
  }
  try {
    const clips = await api('/api/clips');
    clips.filter(c => c.status === 'ready').forEach(c => clipSel.append(h('option', { value: c.id, 'data-url': c.file_url }, c.title || 'Clip ' + c.id)));
    clipSel.value = P.clipId; drawMedia();
  } catch (_) {}
  drawTabs(); drawPane();
}

// ---------- Calendar ----------
const K = { mode: 'week', anchor: new Date() };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function renderCalendar(root) {
  const title = h('h2', {});
  const body = h('div');
  let posts = [], range = [];
  function bounds() {
    if (K.mode === 'week') { const s = monday(K.anchor); return { from: s, to: addDays(s, 7) }; }
    const first = new Date(K.anchor.getFullYear(), K.anchor.getMonth(), 1);
    const s = monday(first); return { from: s, to: addDays(s, 42) };
  }
  const shift = n => { if (K.mode === 'week') K.anchor = addDays(K.anchor, 7 * n); else K.anchor = new Date(K.anchor.getFullYear(), K.anchor.getMonth() + n, 1); load(); };
  root.append(h('h1', {}, 'Your whole week, at a glance'), h('p', { class: 'sub' }, 'Drag posts between days to reschedule.'),
    h('div', { class: 'cal-head' },
      h('button', { onclick: () => shift(-1) }, '‹'), h('button', { onclick: () => { K.anchor = new Date(); load(); } }, 'Today'), h('button', { onclick: () => shift(1) }, '›'), title,
      h('div', { class: 'grow' }),
      seg(['week', 'month'], K.mode, m => { K.mode = m; load(); }),
      h('button', { onclick: approveAll }, 'Approve all drafts this week')),
    body);
  async function load() {
    const b = bounds();
    title.textContent = K.mode === 'week' ? `${b.from.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${addDays(b.to, -1).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}` : K.anchor.toLocaleDateString([], { month: 'long', year: 'numeric' });
    try { posts = await api(`/api/posts?from=${encodeURIComponent(b.from.toISOString())}&to=${encodeURIComponent(b.to.toISOString())}`); } catch (_) { posts = []; }
    draw(b);
  }
  function draw(b) {
    const n = K.mode === 'week' ? 7 : 42;
    const wrap = h('div', { class: K.mode });
    if (K.mode === 'month') DOW.forEach(d => wrap.append(h('div', { class: 'small muted' }, d)));
    for (let i = 0; i < n; i++) {
      const day = addDays(b.from, i);
      const cell = h('div', { class: 'day' + (sameDay(day, new Date()) ? ' today' : '') + (K.mode === 'month' && day.getMonth() !== K.anchor.getMonth() ? ' other' : '') },
        h('h4', {}, K.mode === 'week' ? `${DOW[i]} ${day.getDate()}` : day.getDate()));
      cell.ondragover = e => { e.preventDefault(); cell.classList.add('drop-over'); };
      cell.ondragleave = () => cell.classList.remove('drop-over');
      cell.ondrop = async e => {
        e.preventDefault(); cell.classList.remove('drop-over');
        const p = posts.find(x => String(x.id) === e.dataTransfer.getData('text/plain'));
        if (!p) return;
        const old = new Date(p.scheduled_at);
        const nd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), old.getHours(), old.getMinutes());
        try { await api('/api/posts/' + p.id, { method: 'PATCH', body: { scheduled_at: nd.toISOString() } }); } catch (_) {}
        load();
      };
      posts.filter(p => p.scheduled_at && sameDay(new Date(p.scheduled_at), day)).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)).forEach(p => cell.append(chip(p)));
      wrap.append(cell);
    }
    body.replaceChildren(wrap);
  }
  function chip(p) {
    const c = h('div', { class: 'chip', draggable: true, onclick: () => postModal(p, load) },
      h('div', { class: 'top' }, dotFor(p.platform), h('strong', {}, pname(p.platform)), h('span', { class: 'muted' }, fmtTime(p.scheduled_at)), pill(p.status)),
      p.thumb_url ? h('img', { src: p.thumb_url, alt: '' }) : null,
      h('div', { class: 'tx' }, (p.text || '').split('\n')[0]));
    c.addEventListener('dragstart', e => e.dataTransfer.setData('text/plain', String(p.id)));
    return c;
  }
  async function approveAll() {
    const b = bounds();
    const drafts = posts.filter(p => p.status === 'draft' && p.scheduled_at && new Date(p.scheduled_at) >= b.from && new Date(p.scheduled_at) < b.to);
    let ok = 0, skipped = 0;
    for (const p of drafts) {
      if (p.issues && p.issues.length) { skipped++; continue; }
      try { await api(`/api/posts/${p.id}/approve`, { method: 'POST' }); ok++; } catch (_) { skipped++; }
    }
    toast(`Approved ${ok} draft(s)` + (skipped ? `, skipped ${skipped} with issues` : ''));
    load();
  }
  load();
}

function postModal(p, done) {
  const root = $('#modal-root');
  const close = () => root.replaceChildren();
  const st = { text: p.text || '', title: p.title || '', when: toLocalInput(p.scheduled_at), account_id: p.account_id || '' };
  const pf = S.platforms[p.platform] || {};
  const accts = (S.settings.accounts || []).filter(a => a.platform === p.platform);
  const act = (label, fn, cls) => h('button', { class: cls || '', onclick: async () => { try { await fn(); close(); done(); } catch (_) {} } }, label);
  const patch = () => {
    const body = { text: st.text, title: st.title };
    if (st.when) body.scheduled_at = fromLocalInput(st.when);
    if (accts.length && st.account_id !== '') body.account_id = st.account_id;
    return api('/api/posts/' + p.id, { method: 'PATCH', body });
  };
  const counter = h('div', { class: 'counter' });
  const upd = () => { counter.textContent = `${st.text.length} / ${pf.limit}`; counter.classList.toggle('over', st.text.length > pf.limit); };
  const manual = S.settings.publisher === 'manual';
  const modal = h('div', { class: 'modal' },
    h('div', { class: 'row' }, dotFor(p.platform), h('strong', { class: 'grow' }, pname(p.platform)), pill(p.status), h('button', { onclick: close }, '×')),
    p.thumb_url ? h('img', { class: 'preview-media', src: p.thumb_url, alt: '', style: 'margin-top:12px' }) : null,
    h('div', { class: 'col', style: 'margin-top:12px' },
      p.issues && p.issues.length ? h('ul', { class: 'issues' }, p.issues.map(i => h('li', {}, i))) : null,
      p.error ? h('div', { class: 'small', style: 'color:#b91c1c' }, p.error) : null,
      pf.title_limit != null ? field('Title', h('input', { type: 'text', value: st.title, oninput: e => st.title = e.target.value })) : null,
      field('Text', h('textarea', { value: st.text, oninput: e => { st.text = e.target.value; upd(); } })), counter,
      field('Scheduled time', h('input', { type: 'datetime-local', value: st.when, oninput: e => st.when = e.target.value })),
      accts.length ? field('Account', h('select', { onchange: e => st.account_id = e.target.value }, h('option', { value: '' }, '(default)'), accts.map(a => h('option', { value: a.id, selected: String(a.id) === String(p.account_id) }, a.name)))) : null,
      p.external_url ? h('a', { href: p.external_url, target: '_blank', rel: 'noopener' }, 'View published post') : null,
      manual ? h('div', { class: 'row' },
        p.media_url ? h('a', { class: 'btn', href: p.media_url, download: '' }, 'Download clip') : null,
        h('button', { onclick: () => navigator.clipboard.writeText(st.text).then(() => toast('Text copied'), () => toast('Copy failed', true)) }, 'Copy text')) : null,
      h('div', { class: 'row' },
        act('Save', patch, 'primary'),
        p.status === 'draft' ? act('Approve', async () => { await patch(); await api(`/api/posts/${p.id}/approve`, { method: 'POST' }); }) : null,
        p.status === 'scheduled' ? act('Unapprove', () => api(`/api/posts/${p.id}/unapprove`, { method: 'POST' })) : null,
        act(S.settings.publisher === 'manual' ? 'Mark as posted' : 'Publish now', async () => { await patch(); await api(`/api/posts/${p.id}/publish_now`, { method: 'POST' }); }),
        act('Delete', () => api('/api/posts/' + p.id, { method: 'DELETE' }), 'danger'))));
  upd();
  const back = h('div', { class: 'back', onmousedown: e => e.target === back && close() }, modal);
  root.replaceChildren(back);
}

init();
