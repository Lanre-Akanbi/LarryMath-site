/* Classroom model: the teacher's browser is the hub. Students connect only to it.
   Audio: the teacher mixes, so each student hears everyone except themselves.
   Video: students see the teacher (or shared screen); the teacher sees students. */
(() => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const el = (tag, text, props) => { const e = document.createElement(tag); if (text != null) e.textContent = text; Object.assign(e, props || {}); return e; };
const MAX_FILE = 10 * 1024 * 1024, MAX_STUDENTS = 30, MAX_OPS = 20000, PREFIX = 'mathsroom-';
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const rand = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3500); }

/* ---------- site pages ---------- */
$$('[data-site]').forEach(e => e.textContent = SITE[e.dataset.site]);
document.title = SITE.name;
SITE.resources.forEach(([n, url, d]) => { const a = el('a', null, { href: url, target: '_blank', rel: 'noopener noreferrer' }); a.append(el('b', n + ' ↗'), el('br'), el('span', d)); $('#resList').append(a); });
$('#contactLine').append(SITE.email ? el('a', SITE.email, { href: 'mailto:' + SITE.email }) : document.createTextNode('Contact details are coming soon. Please use the contact your teacher gave you.'));
if (!/^https?:$/.test(location.protocol)) { $('#banner').hidden = false; $('#banner').textContent = 'You are previewing from a file. Put the folder online (see README) before inviting students.'; }

let code = store.get('roomCode');
if (!/^[a-z0-9]{12}$/.test(code || '')) { code = rand(12); store.set('roomCode', code); }
const inviteUrl = () => location.href.split('#')[0] + '#/join/' + code;
const showInvite = () => $('#inviteField').value = inviteUrl();
$('#teacherName').value = store.get('teacherName') || SITE.teacher;
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Invite link copied'); } catch { prompt('Copy this link:', t); } }
$('#copyInvite').onclick = () => copy(inviteUrl());
$('#inviteBtn').onclick = () => copy(inviteUrl());
$('#newCode').onclick = () => { if (confirm('The old link will stop working for new lessons. Continue?')) { code = rand(12); store.set('roomCode', code); showInvite(); } };

function route() {
  if (location.hash === '#main') return;
  const [, page = 'home', arg] = location.hash.split('/');
  const target = $('#p-' + page) || $('#p-home');
  $$('.page').forEach(p => p.classList.toggle('show', p === target));
  if (page === 'join' && arg) $('#joinCode').value = arg;
  if (page === 'teach') showInvite();
  $('#nav').classList.remove('open'); scrollTo(0, 0);
}
addEventListener('hashchange', route); route();
$('#menuBtn').onclick = () => $('#nav').classList.toggle('open');

/* ---------- classroom state ---------- */
let peer, isTeacher = false, myName = '', host, local = new MediaStream(), screenTrack, inRoom = false;
const students = new Map(), waiting = new Map();   // teacher side
let ops = [], docs = [], allowDraw = false, allowChat = true, handUp = false, ac, outVideo, placeholder;

const send = (c, m) => { if (c && c.open) c.send(m); };
const broadcast = (m, except) => students.forEach(s => { if (s.conn !== except) send(s.conn, m); });
const status = t => $('#status').textContent = t;

async function getMedia(audio, video) {
  const out = new MediaStream();
  for (const [kind, want] of [['audio', audio], ['video', video]]) {
    if (!want) continue;
    try { const s = await navigator.mediaDevices.getUserMedia({ [kind]: kind === 'video' ? { width: { ideal: 640 }, frameRate: { ideal: 15 } } : { echoCancellation: true, noiseSuppression: true } }); s.getTracks().forEach(t => out.addTrack(t)); }
    catch { toast('Could not use your ' + (kind === 'audio' ? 'microphone' : 'camera') + '. You can still take part.'); }
  }
  return out;
}
function blankVideo() {
  const c = el('canvas', null, { width: 320, height: 180 }), x = c.getContext('2d');
  const paint = () => { x.fillStyle = '#10242f'; x.fillRect(0, 0, 320, 180); x.fillStyle = '#fff'; x.font = '16px sans-serif'; x.textAlign = 'center'; x.fillText('Camera off', 160, 95); };
  paint(); setInterval(paint, 1000);
  return c.captureStream(2).getVideoTracks()[0];
}
function enterRoom() {
  inRoom = true; document.body.classList.add('inroom'); document.body.classList.toggle('isTeacher', isTeacher);
  $('#room').hidden = false;
  $('#roomTitle').textContent = isTeacher ? 'Your classroom' : 'Classroom';
  $('#fileHint').textContent = isTeacher ? 'Sent to the whole class. Up to 10 MB.' : 'Hand in work: only the teacher receives it. Up to 10 MB.';
  $('#fileLabel').firstChild.textContent = isTeacher ? 'Share a file' : 'Hand in a file';
  buttons(); lockBoard(); redraw();
}
addEventListener('beforeunload', e => { if (inRoom) e.preventDefault(); });
const leave = msg => { inRoom = false; if (msg) alert(msg); location.hash = '#/home'; location.reload(); };
$('#leaveBtn').onclick = () => { if (confirm(isTeacher ? 'End the class for everyone? Save the whiteboard and any handed-in files first.' : 'Leave the class?')) { if (isTeacher) broadcast({ t: 'end' }); setTimeout(() => leave(), 300); } };

function buttons() {
  const a = local.getAudioTracks()[0], v = local.getVideoTracks()[0];
  $('#micBtn').textContent = !a ? '🎙 No mic' : a.enabled ? '🎙 Mic on' : '🔇 Mic off';
  $('#camBtn').textContent = !v ? '📷 No camera' : v.enabled ? '📷 Camera on' : '📷 Camera off';
  $('#micBtn').disabled = !a; $('#camBtn').disabled = !v;
}
$('#micBtn').onclick = () => { const a = local.getAudioTracks()[0]; a.enabled = !a.enabled; buttons(); };
$('#camBtn').onclick = () => { const v = local.getVideoTracks()[0]; v.enabled = !v.enabled; buttons(); };

function playMedia(m) { m.play().catch(() => $('#soundBtn').hidden = false); }
$('#soundBtn').onclick = () => { ac?.resume(); $$('#room video,#room audio').forEach(m => m.play().catch(() => {})); $('#soundBtn').hidden = true; };

/* ---------- teacher ---------- */
$('#startBtn').onclick = async () => {
  if (!window.Peer) return toast('Connection library failed to load. Reload the page.');
  $('#startBtn').disabled = true;
  isTeacher = true; myName = clean($('#teacherName').value, 40) || 'Teacher'; store.set('teacherName', myName);
  ac = new AudioContext(); ac.resume();
  local = await getMedia(true, true);
  const v = local.getVideoTracks()[0]; if (v) v.enabled = false;   // camera starts off
  placeholder = blankVideo(); outVideo = placeholder;
  peer = new Peer(PREFIX + code, PEER_OPTIONS);
  peer.on('open', () => { if (inRoom) return status('Class is open'); enterRoom(); status('Class is open'); showLocal(); renderPeople(); setInterval(refreshOutVideo, 500); });
  peer.on('error', e => {
    if (!inRoom) { toast(e.type === 'unavailable-id' ? 'This class is already open in another tab. Close it and wait a moment.' : 'Could not start the class (' + e.type + '). Check your internet.'); peer.destroy(); $('#startBtn').disabled = false; local.getTracks().forEach(t => t.stop()); }
    else status('Connection problem: ' + e.type);
  });
  peer.on('disconnected', () => { status('Reconnecting…'); setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000); });
  peer.on('connection', onKnock);
};
function showLocal() { $('#mainVideo').srcObject = new MediaStream([outVideo]); $('#mainVideo').muted = true; $('#mainCap').textContent = screenTrack ? 'Your screen' : 'You'; playMedia($('#mainVideo')); }
function refreshOutVideo() {
  const cam = local.getVideoTracks()[0];
  const want = screenTrack || (cam && cam.enabled ? cam : placeholder);
  if (want === outVideo) return;
  outVideo = want; showLocal();
  students.forEach(s => s.call?.peerConnection?.getSenders().find(x => x.track?.kind === 'video')?.replaceTrack(outVideo));
}
$('#shareBtn').onclick = async () => {
  if (screenTrack) return stopShare();
  try { screenTrack = (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 } })).getVideoTracks()[0]; }
  catch { return toast('Screen sharing was cancelled or is not supported on this device.'); }
  screenTrack.onended = stopShare; $('#shareBtn').textContent = '🖥 Stop sharing'; refreshOutVideo(); broadcast({ t: 'tab', tab: 'video' }); openTab('video');
};
function stopShare() { screenTrack?.stop(); screenTrack = null; $('#shareBtn').textContent = '🖥 Share screen'; refreshOutVideo(); }

function onKnock(conn) {
  let known = false;
  const timer = setTimeout(() => { if (!known) conn.close(); }, 20000);
  conn.on('data', m => {
    if (!m || typeof m !== 'object') return;
    if (students.has(conn.peer) && students.get(conn.peer).conn === conn) return fromStudent(students.get(conn.peer), m);
    if (!known && m.t === 'hello') {
      known = true; clearTimeout(timer);
      if (waiting.size + students.size >= MAX_STUDENTS) { send(conn, { t: 'denied', why: 'The class is full.' }); return; }
      waiting.set(conn.peer, { conn, name: clean(m.name, 30) || 'Student' }); renderWaiting(); toast(waiting.get(conn.peer).name + ' is waiting to join');
    }
  });
  conn.on('close', () => drop(conn));
}
function renderWaiting() {
  const box = $('#waiting'); box.replaceChildren(); box.hidden = !waiting.size;
  waiting.forEach((w, id) => {
    const row = el('div');
    row.append(el('span', w.name + ' wants to join'), el('button', 'Admit', { onclick: () => admit(id) }), el('button', 'Decline', { onclick: () => { send(w.conn, { t: 'denied', why: 'The teacher did not admit you.' }); waiting.delete(id); renderWaiting(); setTimeout(() => w.conn.close(), 500); } }));
    box.append(row);
  });
}
function admit(id) {
  const w = waiting.get(id); if (!w) return; waiting.delete(id); renderWaiting();
  ac.resume();
  const s = { id, conn: w.conn, name: w.name, hand: false, dest: ac.createMediaStreamDestination(), src: null, call: null };
  // every student's outgoing mix gets the teacher mic and all other students
  const mic = local.getAudioTracks()[0];
  if (mic) ac.createMediaStreamSource(new MediaStream([mic])).connect(s.dest);
  students.forEach(o => o.src?.connect(s.dest));
  students.set(id, s);
  send(s.conn, { t: 'welcome', teacher: myName, ops, allowDraw, allowChat });
  docs.filter(d => d.shared).forEach(d => send(s.conn, { t: 'file', name: d.name, type: d.type, data: d.data }));
  s.call = peer.call(id, new MediaStream([s.dest.stream.getAudioTracks()[0], outVideo]));
  s.call.on('stream', stream => addStudentStream(s, stream));
  renderPeople();
}
function addStudentStream(s, stream) {
  if (s.stream) return; s.stream = stream;
  if (stream.getAudioTracks().length) {
    const a = el('audio', null, { autoplay: true, srcObject: stream }); a.dataset.id = s.id; $('#audios').append(a); playMedia(a);
    s.src = ac.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    students.forEach(o => { if (o !== s) s.src.connect(o.dest); });
  }
  if (stream.getVideoTracks().length) {
    const f = el('figure'), v = el('video', null, { autoplay: true, playsInline: true, muted: true, srcObject: new MediaStream(stream.getVideoTracks()) });
    f.dataset.id = s.id; f.append(v, el('figcaption', s.name)); $('#videos').append(f); playMedia(v);
  }
}
function drop(conn) {
  if (waiting.get(conn.peer)?.conn === conn) { waiting.delete(conn.peer); renderWaiting(); }
  const s = students.get(conn.peer); if (!s || s.conn !== conn) return;
  students.delete(s.id); try { s.src?.disconnect(); } catch {} s.call?.close();
  $$(`#room [data-id="${CSS.escape(s.id)}"]`).forEach(e => e.remove()); renderPeople();
}
function renderPeople() {
  const list = [{ name: myName + ' (teacher)' }, ...students.values()];
  const names = list.map(p => (p.hand ? '✋ ' : '') + p.name);
  $('#people').replaceChildren(...list.map((p, i) => {
    const li = el('li'); li.append(el('span', names[i]));
    if (p.conn) li.append(el('button', 'Remove', { onclick: () => { if (confirm('Remove ' + p.name + '? If they have your link they can ask again.')) { send(p.conn, { t: 'denied', why: 'You were removed from the class.' }); const c = p.conn; drop(c); setTimeout(() => c.close(), 500); } } }));
    return li;
  }));
  broadcast({ t: 'people', names });
}
function fromStudent(s, m) {
  if (m.t === 'chat' && allowChat) { const text = clean(m.text, 500); if (text) { addChat(s.name, text); broadcast({ t: 'chat', from: s.name, text }); } }
  else if (m.t === 'hand') { s.hand = !!m.up; if (s.hand) toast(s.name + ' raised a hand'); renderPeople(); }
  else if (m.t === 'op' && allowDraw) { const op = checkOp(m.op); if (op && ops.length < MAX_OPS) { op.by = s.id; applyOp(op); broadcast({ t: 'op', op }, s.conn); } }
  else if (m.t === 'undo' && allowDraw) undo(s.id);
  else if (m.t === 'file') {
    if (Date.now() - (s.lastFile || 0) < 5000 || docs.filter(d => d.owner === s.id).length >= 5) return send(s.conn, { t: 'note', text: 'File not accepted. Wait a moment, or ask your teacher (limit: 5 files).' });
    const d = readFile(m); if (!d) return; s.lastFile = Date.now(); d.owner = s.id; d.label = 'From ' + s.name; addDoc(d); send(s.conn, { t: 'note', text: 'Your teacher received ' + d.name }); toast(s.name + ' handed in a file');
  }
}
$('#allowDraw').onchange = e => { allowDraw = e.target.checked; broadcast({ t: 'perm', allowDraw, allowChat }); };
$('#allowChat').onchange = e => { allowChat = e.target.checked; broadcast({ t: 'perm', allowDraw, allowChat }); };

/* ---------- student ---------- */
$('#joinForm').onsubmit = async e => {
  e.preventDefault();
  const raw = $('#joinCode').value.trim(), room = raw.split('/').pop().toLowerCase();
  if (!/^[a-z0-9]{12}$/.test(room)) return toast('That class code does not look right. Use the full invite link.');
  if (!window.Peer) return toast('Connection library failed to load. Reload the page.');
  const btn = $('#joinForm button'); btn.disabled = true;
  isTeacher = false; myName = clean($('#joinName').value, 30);
  ac = new AudioContext(); ac.resume();
  local = await getMedia($('#useMic').checked, $('#useCam').checked);
  const fail = msg => { toast(msg); peer?.destroy(); local.getTracks().forEach(t => t.stop()); btn.disabled = false; };
  peer = new Peer(PEER_OPTIONS);
  peer.on('error', err => { if (!inRoom) fail(err.type === 'peer-unavailable' ? 'The class is not open yet. Ask your teacher, then try again.' : 'Could not connect (' + err.type + ').'); });
  peer.on('open', () => {
    toast('Waiting for your teacher to let you in…'); btn.textContent = 'Waiting for teacher…';
    host = peer.connect(PREFIX + room, { reliable: true });
    host.on('open', () => host.send({ t: 'hello', name: myName }));
    host.on('data', fromTeacher);
    host.on('close', () => { if (inRoom) leave('The connection to the class has closed. Open your invite link to rejoin.'); });
  });
  peer.on('call', call => {
    if (call.peer !== PREFIX + room) return call.close();
    call.answer(local);
    call.on('stream', stream => {
      const v = $('#mainVideo'); if (v.srcObject === stream) return;
      v.srcObject = stream; v.muted = false; playMedia(v);
      if (local.getVideoTracks().length && !$('#selfFig')) { const f = el('figure', null, { id: 'selfFig' }); f.append(el('video', null, { autoplay: true, muted: true, playsInline: true, srcObject: local }), el('figcaption', 'You')); $('#videos').append(f); }
    });
  });
};
function fromTeacher(m) {
  if (m.t === 'welcome') { enterRoom(); status('Connected'); allowDraw = m.allowDraw; allowChat = m.allowChat; ops = m.ops; redraw(); lockBoard(); $('#mainCap').textContent = m.teacher; }
  else if (m.t === 'denied') { inRoom = false; leave(m.why); }
  else if (!inRoom) return;
  else if (m.t === 'op') applyOp(m.op);
  else if (m.t === 'ops') { ops = m.ops; redraw(); }
  else if (m.t === 'perm') { allowDraw = m.allowDraw; allowChat = m.allowChat; lockBoard(); }
  else if (m.t === 'chat') addChat(m.from, m.text);
  else if (m.t === 'people') $('#people').replaceChildren(...m.names.map(n => el('li', n)));
  else if (m.t === 'file') { const d = readFile(m); if (d) { d.label = 'From teacher'; addDoc(d); toast('New file: ' + d.name); } }
  else if (m.t === 'note') toast(m.text);
  else if (m.t === 'tab') openTab(m.tab);
  else if (m.t === 'end') { inRoom = false; leave('The teacher has ended the class.'); }
}
$('#handBtn').onclick = () => { handUp = !handUp; $('#handBtn').textContent = handUp ? '✋ Lower hand' : '✋ Raise hand'; send(host, { t: 'hand', up: handUp }); };

/* ---------- chat ---------- */
function addChat(from, text) { const p = el('p'); p.append(el('b', from + ': '), document.createTextNode(text)); $('#chatLog').append(p); $('#chatLog').scrollTop = 1e9; }
$('#chatForm').onsubmit = e => {
  e.preventDefault(); const text = clean($('#chatInput').value, 500); if (!text) return;
  if (isTeacher) { addChat(myName, text); broadcast({ t: 'chat', from: myName, text }); }
  else { if (!allowChat) return toast('The teacher has turned chat off.'); send(host, { t: 'chat', text }); }
  $('#chatInput').value = '';
};

/* ---------- documents ---------- */
// Only these types are previewed; everything else is download-only.
const PREVIEW = { 'image/png': 1, 'image/jpeg': 1, 'image/gif': 1, 'image/webp': 1, 'application/pdf': 1 };
function readFile(m) {
  if (!m.data || !(m.data.byteLength <= MAX_FILE)) return null;
  const type = PREVIEW[m.type] ? m.type : 'application/octet-stream';
  return { name: clean(m.name, 120) || 'file', type, data: m.data };
}
function addDoc(d) {
  d.url = URL.createObjectURL(new Blob([d.data], { type: d.type }));
  docs.push(d);
  const li = el('li'); li.append(el('b', d.name), el('span', d.label, { className: 'note' }));
  if (PREVIEW[d.type]) li.append(el('button', 'View', { onclick: () => $('#preview').replaceChildren(d.type === 'application/pdf' ? el('iframe', null, { src: d.url, title: d.name }) : el('img', null, { src: d.url, alt: d.name })) }));
  li.append(el('a', 'Download', { href: d.url, download: d.name }));
  $('#docList').append(li); $('#docCount').textContent = '(' + docs.length + ')';
}
$('#fileInput').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (f.size > MAX_FILE) return toast('That file is over 10 MB.');
  const msg = { t: 'file', name: f.name, type: f.type, data: await f.arrayBuffer() };
  if (isTeacher) { const d = readFile(msg); d.shared = true; d.label = 'Shared with class'; addDoc(d); broadcast(msg); }
  else { send(host, msg); toast('Sending…'); }
};
function openTab(name) { if (!['board', 'video', 'docs'].includes(name)) return; $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name)); $$('.pane').forEach(p => p.hidden = p.id !== 'pane-' + name); }
$$('.tabs button').forEach(b => b.onclick = () => openTab(b.dataset.tab));

/* ---------- whiteboard (fixed 1600 x 900 coordinates) ---------- */
const cv = $('#board'), ctx = cv.getContext('2d');
let tool = 'pen', drawing = null, grid = false;
const canDraw = () => isTeacher || allowDraw;
function lockBoard() { cv.classList.toggle('locked', !canDraw()); }
function checkOp(o) {
  if (!o || !['pen', 'erase', 'line', 'rect', 'oval', 'text'].includes(o.k)) return null;
  if (!Array.isArray(o.p) || !o.p.length || o.p.length > 200 || !o.p.every(q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]))) return null;
  return { k: o.k, p: o.p.map(q => [q[0], q[1]]), c: /^#[0-9a-f]{6}$/i.test(o.c) ? o.c : '#17324d', w: Math.min(40, Math.max(1, +o.w || 4)), g: clean(o.g, 20), text: clean(o.text, 120) };
}
function paint(x, o) {
  x.save(); x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = o.c; x.lineWidth = o.w;
  if (o.k === 'erase') { x.globalCompositeOperation = 'destination-out'; x.lineWidth = o.w * 6; }
  const [a, b = a] = o.p; x.beginPath();
  if (o.k === 'pen' || o.k === 'erase') { x.moveTo(a[0], a[1]); o.p.forEach(q => x.lineTo(q[0], q[1])); x.stroke(); }
  else if (o.k === 'line') { x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); }
  else if (o.k === 'rect') x.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  else if (o.k === 'oval') { x.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, 7); x.stroke(); }
  else { x.font = (20 + o.w * 4) + 'px system-ui,sans-serif'; x.fillText(o.text, a[0], a[1]); }
  x.restore();
}
function redraw() { ctx.clearRect(0, 0, 1600, 900); ops.forEach(o => paint(ctx, o)); }
function applyOp(o) { ops.push(o); paint(ctx, o); }
function emit(o) {
  if (ops.length >= MAX_OPS) return toast('The board is full. Save it, then clear it.');
  if (isTeacher) { o.by = 'teacher'; applyOp(o); broadcast({ t: 'op', op: o }); }
  else { applyOp({ ...o, by: peer.id }); send(host, { t: 'op', op: o }); }
}
const pos = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 1600 / r.width), Math.round((e.clientY - r.top) * 900 / r.height)]; };
const mk = (p, g) => ({ k: tool, p, c: $('#color').value, w: +$('#size').value, g });
cv.onpointerdown = e => {
  if (!canDraw() || e.button) return;
  const p = pos(e);
  if (tool === 'text') { const t = prompt('Text to add:'); if (t) emit({ ...mk([p], rand(8)), text: clean(t, 120) }); return; }
  cv.setPointerCapture(e.pointerId); drawing = { g: rand(8), start: p, last: p };
  if (tool === 'pen' || tool === 'erase') emit(mk([p, p], drawing.g));
};
cv.onpointermove = e => {
  if (!drawing || !canDraw()) return; const p = pos(e);
  if (tool === 'pen' || tool === 'erase') { if (Math.hypot(p[0] - drawing.last[0], p[1] - drawing.last[1]) < 4) return; emit(mk([drawing.last, p], drawing.g)); drawing.last = p; }
  else { redraw(); paint(ctx, mk([drawing.start, p], drawing.g)); }
};
cv.onpointerup = e => { if (drawing && canDraw() && !['pen', 'erase'].includes(tool)) { redraw(); emit(mk([drawing.start, pos(e)], drawing.g)); } drawing = null; };
cv.onpointercancel = () => { drawing = null; redraw(); };
$$('[data-tool]').forEach(b => b.onclick = () => { tool = b.dataset.tool; $$('[data-tool]').forEach(x => x.classList.toggle('on', x === b)); });
function undo(by) { const last = [...ops].reverse().find(o => o.by === by); if (!last) return; ops = ops.filter(o => !(o.by === by && o.g === last.g)); redraw(); broadcast({ t: 'ops', ops }); }
$('#undoBtn').onclick = () => { if (!canDraw()) return; if (isTeacher) undo('teacher'); else send(host, { t: 'undo' }); };
$('#clearBtn').onclick = () => { if (confirm('Clear the board for everyone?')) { ops = []; redraw(); broadcast({ t: 'ops', ops }); } };
$('#gridBtn').onclick = () => {   // each person's own view
  grid = !grid; $('#gridBtn').classList.toggle('on', grid);
  const x = $('#gridLayer').getContext('2d'); x.clearRect(0, 0, 1600, 900); if (!grid) return;
  x.strokeStyle = '#cfe0ea'; x.beginPath();
  for (let i = 0; i <= 1600; i += 50) { x.moveTo(i, 0); x.lineTo(i, 900); }
  for (let i = 0; i <= 900; i += 50) { x.moveTo(0, i); x.lineTo(1600, i); }
  x.stroke();
};
$('#saveBtn').onclick = () => {
  const c = el('canvas', null, { width: 1600, height: 900 }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 1600, 900); if (grid) x.drawImage($('#gridLayer'), 0, 0); x.drawImage(cv, 0, 0);
  el('a', null, { href: c.toDataURL('image/png'), download: 'whiteboard.png' }).click();
};
})();
