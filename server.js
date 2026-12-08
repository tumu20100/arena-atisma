'use strict';
/*
  Arena Atışma serveri. Heç bir xarici paket tələb etmir (Node.js 18+).
  Başlatmaq üçün:  node server.js
*/
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
// Fayllar ya "public" qovluğundadır, ya da (GitHub-a qovluqsuz yüklənibsə) birbaşa kökdədir.
const PUBLIC = fs.existsSync(path.join(__dirname, 'public', 'shared.js')) ? path.join(__dirname, 'public') : __dirname;
const FLAT = PUBLIC === __dirname;
const FLAT_FILES = new Set(['index.html', 'client.js', 'shared.js', 'mode-ffa.jpg', 'mode-tdm.jpg', 'mode-ctf.jpg', 'mode-coop.jpg', 'mode-zombie.jpg', 'mode-br.jpg']);
const S = require(path.join(PUBLIC, 'shared.js'));
const TICK = 50; // 20 Hz
const MAX_PLAYERS = 12;
const FFA_KILLS = 20;
const TDM_KILLS = 30;
const CTF_CAPS = 3, CTF_TIME_MS = 10 * 60 * 1000, CTF_RETURN_MS = 20000, CTF_GRAB_R = 2.2;
const CTF_HOME = { red: [0, -39], blue: [0, 39] };
const CTF_SPAWNS = { red: [[0, -41], [-8, -41], [8, -41], [-40, -40], [40, -40]], blue: [[0, 41], [-8, 41], [8, 41], [-40, 40], [40, 40]] };
const RESPAWN_MS = 3000;
const END_MS = 8000;
const MODES = ['ffa', 'tdm', 'coop', 'zombie', 'br', 'ctf'];
// Battle Royale: ilk qoşulandan sonra isınma, sonra daralan zona
const BR_WARM_MS = 30000, BR_REWARM_MS = 20000, BR_TOTAL = 8, BR_R0 = 345;
const BR_STAGES = [
  { hold: 50, shrink: 40, r: 210, dps: 2 },
  { hold: 40, shrink: 35, r: 130, dps: 4 },
  { hold: 35, shrink: 30, r: 70, dps: 6 },
  { hold: 30, shrink: 25, r: 30, dps: 9 },
  { hold: 20, shrink: 20, r: 6, dps: 14 }
];
const ZOMBIE_WAVES = 10, ZOMBIE_CAP = 22;
const ZPTS = [10, 12, 40, 15, 300, 25, 30];
const REVIVE_SECS = 3, REVIVE_RANGE = 2.6;
// mağaza: perk (pilləli) və dərhal alınan əşyalar
const SHOP = {
  dmg: { price: [250, 400, 600] }, mag: { price: [200, 350] }, reload: { price: [150, 250] }, regen: { price: [200] },
  grenade: { price: 60, ty: 'grenade' }, medkit: { price: 120, ty: 'medkit' }, helmet2: { price: 250, ty: 'helmet2' }, armor2: { price: 300, ty: 'armor2' },
  helmet3: { price: 500, ty: 'helmet3' }, armor3: { price: 600, ty: 'armor3' },
  mystery: { price: 950 }, pap: { price: 2500 }
};
// zombi növləri: hp, sürət, zədə, vuruş aralığı (san), məsafə, hədəf radiusu/hündürlüyü
const ZTYPES = [
  { n: 'normal', hp: 60, hpw: 7, sp: 2.5, dmg: 12, cd: 900, reach: 1.5, hr: 0.45, hh: 1.8 },
  { n: 'runner', hp: 35, hpw: 3, sp: 5.8, dmg: 8, cd: 600, reach: 1.4, hr: 0.42, hh: 1.7 },
  { n: 'tank', hp: 380, hpw: 28, sp: 2.0, dmg: 32, cd: 1400, reach: 1.9, hr: 0.7, hh: 2.2 },
  { n: 'spitter', hp: 55, hpw: 4, sp: 2.6, dmg: 9, cd: 2200, reach: 1.4, hr: 0.45, hh: 1.8, range: 20 },
  { n: 'boss', hp: 1300, hpw: 0, sp: 4.2, dmg: 34, cd: 1100, reach: 2.4, hr: 0.95, hh: 2.9 },
  { n: 'bomber', hp: 45, hpw: 3, sp: 3.7, dmg: 0, cd: 99999, reach: 1.8, hr: 0.45, hh: 1.8 },
  { n: 'toxic', hp: 95, hpw: 6, sp: 2.3, dmg: 10, cd: 1000, reach: 1.5, hr: 0.5, hh: 1.9 }
];
const MYSTERY_POOL = [['deagle', 3], ['uzi', 4], ['rifle', 4], ['akm', 3], ['dmr', 2], ['lmg', 2], ['shotgun', 3], ['sniper', 1.5], ['awm', 1]];
const LOOT_RESPAWN_MS = 45000;
const DROP_LIFE_MS = 90000;
const PICK_R = 1.4;
const RIFLE = S.WEAPON_ORDER.indexOf('rifle');
const SIDEARMS = ['pistol', 'deagle'];
const PRIMARIES = ['uzi', 'rifle', 'akm', 'dmr', 'lmg', 'shotgun', 'sniper', 'awm'];
const DEFAULT_LOADOUT = { side: 'pistol', p1: 'rifle', p2: 'shotgun' };
const PICK_WAIT_MS = 25000;
const CAR_MAX_SPEED = 34;
function cleanLoadout(m) {
  const side = SIDEARMS.includes(m.side) ? m.side : null;
  const p1 = PRIMARIES.includes(m.p1) ? m.p1 : null;
  const p2 = PRIMARIES.includes(m.p2) && m.p2 !== p1 ? m.p2 : null;
  if (!side || !p1 || !p2) return null;
  return { side, p1, p2 };
}
const NADE_FUSE = 3000, SMOKE_FUSE = 1400, SMOKE_MS = 15000, NADE_R = 8, NADE_DMG = 160;
const noWeapons = () => S.WEAPON_ORDER.map(() => false);
const allWeapons = () => S.WEAPON_ORDER.map(() => true);
function invOf(p) {
  return { pp: p.pap || {}, own: p.own, hl: p.hl, hm: Math.round(p.helmet), al: p.al, am: Math.round(p.armor), gr: p.gr, sm: p.sm, sc: p.sc, su: p.su, hp: Math.round(p.hp) };
}

/* ---------------- HTTP (statik fayllar) ---------------- */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};


/* ---------------- Hesablar, qadağalar ---------------- */
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ACC_FILE = path.join(DATA_DIR, 'accounts.json');
const GIST_ID = process.env.GIST_ID || '';
const GIST_TOKEN = process.env.GITHUB_TOKEN || '';
const GIST_API = (process.env.GIST_API || 'https://api.github.com').replace(/\/$/, '');
const GIST_FILE = 'accounts.json';
let ACC = { accounts: {}, sessions: {} };
let accReady = false, accReadyWaiters = [];
function accIsReady() { return accReady; }
function setReady() { accReady = true; accReadyWaiters.forEach((f) => f()); accReadyWaiters = []; }
function whenReady() { return accReady ? Promise.resolve() : new Promise((r) => accReadyWaiters.push(r)); }
function gistReq(method, urlPath, body) {
  return new Promise((ok, no) => {
    const u = new URL(GIST_API + urlPath);
    const lib = u.protocol === 'http:' ? http : require('https');
    const data = body ? JSON.stringify(body) : null;
    const req = lib.request({ method, hostname: u.hostname, port: u.port || (u.protocol === 'http:' ? 80 : 443), path: u.pathname + u.search,
      headers: Object.assign({ 'User-Agent': 'arena-atisma', Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + GIST_TOKEN }, data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => { if (res.statusCode >= 200 && res.statusCode < 300) { try { ok(JSON.parse(b)); } catch (e) { no(new Error('bad json')); } } else no(new Error('HTTP ' + res.statusCode)); });
    });
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    req.on('error', no);
    if (data) req.write(data);
    req.end();
  });
}
function loadLocal() {
  try { ACC = Object.assign({ accounts: {}, sessions: {} }, JSON.parse(fs.readFileSync(ACC_FILE, 'utf8'))); } catch (e) {}
}
async function loadGist() {
  try {
    const g = await gistReq('GET', '/gists/' + GIST_ID);
    const f = g.files && g.files[GIST_FILE];
    let txt = f ? f.content : '';
    if (f && f.truncated && f.raw_url) { const u = new URL(f.raw_url); txt = await new Promise((ok, no) => (u.protocol === 'http:' ? http : require('https')).get(u, { headers: { 'User-Agent': 'arena-atisma', Authorization: 'Bearer ' + GIST_TOKEN } }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => ok(b)); }).on('error', no)); }
    if (txt && txt.trim()) ACC = Object.assign({ accounts: {}, sessions: {} }, JSON.parse(txt));
    gistLoaded = true;
    console.log('Hesablar GitHub Gist-dən yükləndi (' + Object.keys(ACC.accounts).length + ').');
    setReady();
  } catch (e) {
    console.log('Gist oxunmadı (' + e.message + '), 30 saniyəyə yenidən cəhd.');
    setTimeout(loadGist, +process.env.GIST_RETRY_MS || 30000).unref();
  }
}
let gistLoaded = false, gistBusy = false, gistDirty = false;
async function pushGist() {
  if (gistBusy) { gistDirty = true; return; }
  gistBusy = true; gistDirty = false;
  try { await gistReq('PATCH', '/gists/' + GIST_ID, { files: { [GIST_FILE]: { content: JSON.stringify(ACC) } } }); }
  catch (e) { console.log('Gist yazılmadı: ' + e.message); gistDirty = true; }
  gistBusy = false;
  if (gistDirty) setTimeout(pushGist, 8000).unref();
}
if (GIST_ID && GIST_TOKEN) { loadGist(); } else { loadLocal(); setReady(); }
let accTimer = null;
function accSave(now) {
  const run = () => {
    accTimer = null;
    if (GIST_ID && GIST_TOKEN) { if (gistLoaded) pushGist(); return; } // yüklənməyibsə üzərinə yazma
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); const tmp = ACC_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(ACC)); fs.renameSync(tmp, ACC_FILE); } catch (e) {}
  };
  if (now) { if (accTimer) clearTimeout(accTimer); run(); return; }
  if (!accTimer) accTimer = setTimeout(run, +process.env.ACC_SAVE_MS || (GIST_ID ? 6000 : 2000));
}
const NAME_RE = /^[\p{L}\p{N}_-]{3,14}$/u;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rateMap = new Map();
function rateOk(key, max, ms) {
  const now = Date.now();
  let r = rateMap.get(key);
  if (!r || now > r[1]) { r = [0, now + ms]; rateMap.set(key, r); }
  r[0]++;
  return r[0] <= max;
}
setInterval(() => { const now = Date.now(); for (const [k, r] of rateMap) if (now > r[1]) rateMap.delete(k); for (const [k, t] of BANS) if (now > t) BANS.delete(k); }, 60000).unref();
function ipOf(req) {
  const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return f || (req.socket && req.socket.remoteAddress) || '?';
}
const BANS = new Map(); // ip və ya hesab adı -> bitmə vaxtı
const BAN_MS = 10 * 60 * 1000;
function newRecovery() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(16); let c = '';
  for (let i = 0; i < 16; i++) { c += A[b[i] % A.length]; if (i % 4 === 3 && i < 15) c += '-'; }
  return c;
}
const normRc = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const MIGRATE_CAP = 8000, QUEST_DAY = 1200;
// Serverin gördüyü hadisələr XP üçün "büdcə" yaradır (qətl, mərhələ, matç). Müştəri bundan artıq XP yaza bilməz.
function awardAllow(p, n) {
  if (!p || p.bot || !p.acc) return;
  const a = ACC.accounts[p.acc];
  if (a) a.earn = (a.earn || 0) + n;
}
function checkXp(a, prog) {
  const now = Date.now();
  const xpIn = Math.max(0, Math.min(1000000, Math.floor(Number(prog.xp) || 0)));
  const base = a.xpOk || 0;
  let accepted;
  if (!a.mig) { a.mig = 1; accepted = Math.min(xpIn, MIGRATE_CAP); }
  else {
    const day = Math.floor(now / 86400000);
    if (a.qDay !== day) { a.qDay = day; a.qUsed = 0; }
    const earned = Math.max(0, (a.earn || 0) - (a.earnUsed || 0));
    const room = earned + Math.max(0, QUEST_DAY - (a.qUsed || 0));
    accepted = Math.min(xpIn, base + room);
    const gained = Math.max(0, accepted - base);
    const fromEarn = Math.min(gained, earned);
    a.earnUsed = (a.earnUsed || 0) + fromEarn;
    a.qUsed = (a.qUsed || 0) + (gained - fromEarn);
  }
  const fin = Math.max(base, accepted);
  a.xpOk = fin;
  return fin;
}
function scryptP(pass, salt) {
  return new Promise((ok, no) => crypto.scrypt(pass, salt, 32, { N: 8192 }, (e, k) => (e ? no(e) : ok(k))));
}
function sessionName(tok) {
  const se = ACC.sessions[sha(tok || '')];
  if (!se || Date.now() > se.exp) return null;
  return ACC.accounts[se.n] ? se.n : null;
}
function newSession(lc) {
  const tok = crypto.randomBytes(18).toString('hex');
  ACC.sessions[sha(tok)] = { n: lc, exp: Date.now() + 30 * 86400000 };
  const keys = Object.keys(ACC.sessions);
  if (keys.length > 20000) for (const k of keys.slice(0, 5000)) delete ACC.sessions[k];
  return tok;
}
function accHandle(req, res) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return send(405, { err: 'POST lazımdır' });
  const ip = ipOf(req);
  if (!rateOk('a:' + ip, 40, 60000)) return send(429, { err: 'Çox sorğu, bir az gözlə' });
  let body = '', big = false;
  req.on('data', (d) => { if (big) return; body += d; if (body.length > 20000) { big = true; body = ''; send(413, { err: 'Məlumat çox böyükdür' }); } });
  req.on('end', async () => {
    if (big) return;
    let m;
    try { m = JSON.parse(body); } catch (e) { return send(400, { err: 'Səhv sorğu' }); }
    if (!m || typeof m !== 'object') return send(400, { err: 'Səhv sorğu' });
    try {
      await whenReady();
      const op = m.op, name = String(m.name || '').trim(), pass = String(m.pass || '');
      if (op === 'reg') {
        if (!NAME_RE.test(name)) return send(400, { err: 'Ad 3-14 simvol olmalıdır (hərf, rəqəm, _ və -)' });
        if (pass.length < 6 || pass.length > 64) return send(400, { err: 'Parol 6-64 simvol olmalıdır' });
        const lc = name.toLowerCase();
        if (ACC.accounts[lc]) return send(409, { err: 'Bu ad tutulub' });
        if (Object.keys(ACC.accounts).length >= 20000) return send(503, { err: 'Qeydiyyat doludur' });
        if (!rateOk('r:' + ip, 5, 3600000)) return send(429, { err: 'Bu IP-dən çox qeydiyyat' });
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = (await scryptP(pass, salt)).toString('hex');
        const rc = newRecovery(), rsalt = crypto.randomBytes(8).toString('hex');
        ACC.accounts[lc] = { name, salt, hash, rsalt, rhash: sha(rsalt + normRc(rc)), prog: null, created: Date.now() };
        const tok = newSession(lc);
        accSave();
        return send(200, { ok: 1, tok, name, prog: null, rc });
      }
      if (op === 'login') {
        const lc = name.toLowerCase(), a = ACC.accounts[lc];
        if (!rateOk('l:' + lc + ':' + ip, 6, 600000)) return send(429, { err: 'Çox səhv cəhd, 10 dəqiqə gözlə' });
        if (!a) return send(401, { err: 'Ad və ya parol səhvdir' });
        const h = await scryptP(pass, a.salt);
        const good = Buffer.from(a.hash, 'hex');
        if (h.length !== good.length || !crypto.timingSafeEqual(h, good)) return send(401, { err: 'Ad və ya parol səhvdir' });
        const tok = newSession(lc);
        accSave();
        return send(200, { ok: 1, tok, name: a.name, prog: a.prog });
      }
      if (op === 'reset') {
        const rl = name.toLowerCase(), ra = ACC.accounts[rl];
        if (!rateOk('x:' + rl + ':' + ip, 5, 3600000)) return send(429, { err: 'Çox cəhd, 1 saat gözlə' });
        if (pass.length < 6 || pass.length > 64) return send(400, { err: 'Yeni parol 6-64 simvol olmalıdır' });
        if (!ra || !ra.rhash) return send(401, { err: 'Ad və ya bərpa kodu səhvdir' });
        const gotH = Buffer.from(sha(ra.rsalt + normRc(m.rcode)), 'hex'), wantH = Buffer.from(ra.rhash, 'hex');
        if (gotH.length !== wantH.length || !crypto.timingSafeEqual(gotH, wantH)) return send(401, { err: 'Ad və ya bərpa kodu səhvdir' });
        ra.salt = crypto.randomBytes(16).toString('hex');
        ra.hash = (await scryptP(pass, ra.salt)).toString('hex');
        const rc2 = newRecovery(); ra.rsalt = crypto.randomBytes(8).toString('hex'); ra.rhash = sha(ra.rsalt + normRc(rc2));
        for (const k of Object.keys(ACC.sessions)) if (ACC.sessions[k].n === rl) delete ACC.sessions[k];
        const tok = newSession(rl);
        accSave();
        return send(200, { ok: 1, tok, name: ra.name, prog: ra.prog, rc: rc2 });
      }
      const lc = sessionName(String(m.tok || ''));
      if (!lc) return send(401, { err: 'Sessiya bitib, yenidən daxil ol', gone: 1 });
      const a = ACC.accounts[lc];
      if (op === 'load') return send(200, { ok: 1, name: a.name, prog: a.prog, hasRc: !!a.rhash });
      if (op === 'newrc') {
        if (!rateOk('n:' + lc, 5, 3600000)) return send(429, { err: 'Çox cəhd' });
        const rc3 = newRecovery(); a.rsalt = crypto.randomBytes(8).toString('hex'); a.rhash = sha(a.rsalt + normRc(rc3));
        accSave();
        return send(200, { ok: 1, rc: rc3 });
      }
      if (op === 'save') {
        if (!rateOk('s:' + lc, 30, 60000)) return send(429, { err: 'Çox tez' });
        const pj = JSON.stringify(m.prog);
        if (!m.prog || typeof m.prog !== 'object' || pj.length > 8000) return send(400, { err: 'Məlumat səhvdir' });
        const fin = checkXp(a, m.prog);
        a.prog = Object.assign({}, m.prog, { xp: fin }); a.ts = Date.now();
        accSave();
        return send(200, { ok: 1, xp: fin });
      }
      if (op === 'logout') { delete ACC.sessions[sha(m.tok)]; accSave(); return send(200, { ok: 1 }); }
      return send(400, { err: 'Naməlum əməliyyat' });
    } catch (e) { return send(500, { err: 'Server xətası' }); }
  });
}
function kickPlayer(room, p, text) {
  const conn = p.conn;
  BANS.set(conn.ip || '?', Date.now() + BAN_MS);
  if (p.acc) BANS.set('a:' + p.acc, Date.now() + BAN_MS);
  try { conn.send({ t: 'kicked', text: text || 'Digər oyunçuların şikayəti ilə otaqdan çıxarıldın. 10 dəqiqə qoşula bilməzsən.' }); } catch (e) {}
  room.broadcast({ t: 'msg', text: p.name + ' şikayətlərlə otaqdan çıxarıldı' });
  conn.left = true;
  room.remove(p);
  conn.player = null; conn.room = null;
  setTimeout(() => { try { conn.socket.destroy(); } catch (e) {} }, 300);
}
process.on('SIGTERM', () => { accSave(true); process.exit(0); });
process.on('SIGINT', () => { accSave(true); process.exit(0); });

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch (e) { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200); return res.end('ok'); }
  if (p === '/api/acc') return accHandle(req, res);
  if (p === '/rooms') {
    const list = [];
    for (const [code, r] of rooms) {
      let live = 0;
      for (const q of r.players.values()) if (!q.ghostUntil) live++;
      if (r.isPrivate || live === 0) continue;
      const joinable = r.players.size < MAX_PLAYERS && !(r.mode === 'br' && r.br && r.br.phase === 'live');
      list.push({ c: code, m: r.mode, n: live, mx: MAX_PLAYERS, j: joinable ? 1 : 0 });
    }
    list.sort((a, b) => b.n - a.n);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(list.slice(0, 20)));
  }
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  if (FLAT && (path.dirname(file) !== PUBLIC || !FLAT_FILES.has(path.basename(file)))) { res.writeHead(404); return res.end('404'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': path.extname(file) === '.jpg' ? 'public, max-age=3600' : 'no-cache'
    });
    res.end(data);
  });
});

/* ---------------- WebSocket (əl ilə yazılmış, asılılıqsız) ---------------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

class Conn {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frag = [];
    this.player = null;
    this.room = null;
    this.onmessage = null;
    this.onclose = null;
    socket.setNoDelay(true);
    socket.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      if (this.buf.length > (1 << 20)) { socket.destroy(); return; }
      this.parse();
    });
    socket.on('close', () => { if (this.onclose) this.onclose(); });
    socket.on('error', () => {});
  }

  parse() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 0x80);
      const op = b[0] & 0x0f;
      const masked = !!(b[1] & 0x80);
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2); off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        len = Number(b.readBigUInt64BE(2)); off = 10;
      }
      if (len > 65536) { this.socket.destroy(); return; }
      const mlen = masked ? 4 : 0;
      if (b.length < off + mlen + len) return;
      let payload = b.subarray(off + mlen, off + mlen + len);
      if (masked) {
        const mask = b.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = b.subarray(off + mlen + len);
      if (op === 8) { this.socket.end(); return; }
      if (op === 9) { this.sendFrame(10, payload); continue; }
      if (op === 10) continue;
      if (op === 1 || op === 0) {
        if (op === 1) this.frag = [];
        this.frag.push(payload);
        if (fin) {
          const msg = Buffer.concat(this.frag).toString('utf8');
          this.frag = [];
          if (this.onmessage) this.onmessage(msg);
        }
      }
    }
  }

  sendFrame(op, payload) {
    if (this.socket.destroyed || !this.socket.writable) return;
    const len = payload.length;
    let header;
    if (len < 126) header = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | op; header[1] = 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | op; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
    this.socket.write(Buffer.concat([header, payload]));
  }

  sendRaw(str) { this.sendFrame(1, Buffer.from(str)); }
  send(obj) { this.sendRaw(JSON.stringify(obj)); }
  ping() { this.sendFrame(9, Buffer.alloc(0)); }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || req.url.split('?')[0] !== '/ws') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const conn = new Conn(socket);
  conn.ip = ipOf(req);
  conn.onmessage = (raw) => onMessage(conn, raw);
  conn.onclose = () => onClose(conn);
});

setInterval(() => {
  for (const room of rooms.values()) for (const p of room.players.values()) p.conn.ping();
}, 25000);

/* ---------------- Otaqlar ---------------- */
const rooms = new Map();
const GHOST_MS = 25000;
const GHOST = { send() {}, sendRaw() {}, ping() {}, close() {}, ghost: true };

function sanitizeCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
function randomCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = ''; for (let i = 0; i < 4; i++) c += a[(Math.random() * a.length) | 0]; } while (rooms.has(c));
  return c;
}
const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;

class Room {
  constructor(code, mode, mapId) {
    this.code = code;
    this.mode = mode;
    this.map = S.MAPS[mapId] || S.MAPS.arena;
    if (mode === 'coop' || mode === 'ctf') this.map = S.MAPS.arena; // botlar və bayraq yalnız arenada
    if (mode === 'zombie') this.map = S.MAPS.town;
    if (mode === 'br') this.map = S.MAPS.island;
    else if (this.map.id === 'island') this.map = S.MAPS.arena;
    this.br = this.newBr(Date.now() + BR_WARM_MS);
    this.zq = [];
    this.nextZ = 0;
    this.graves = new Map();
    this.clouds = [];
    this.toxicSrc = { id: -2, bot: true, name: 'Zəhər', kills: 0 };
    this.loot = [];
    this.nextLoot = 1;
    this.nades = [];
    this.nextNade = 1;
    this.cars = (this.map.cars || []).map((c, i) => ({ id: i + 1, x: c[0], z: c[1], yaw: c[2], sp: 0, driver: 0, lastAt: 0 }));
    if (this.map.loot) {
      for (const sp of this.map.lootSpots) {
        this.loot.push({ id: this.nextLoot++, ty: S.rollLoot(Math.random), x: sp[0], z: sp[1], alive: true, at: 0, temp: false });
      }
    }
    this.players = new Map();
    this.bots = [];
    this.nextId = 1;
    this.nextBotId = 1000;
    this.state = 'play';
    this.endAt = 0;
    this.score = { red: 0, blue: 0 };
    this.flags = this.newFlags();
    this.ctfEnd = Date.now() + CTF_TIME_MS;
    this.wave = 0;
    this.waveAt = 0;
    this.rosterDirty = false;
    this.timer = setInterval(() => this.tick(), TICK);
  }

  broadcast(obj) {
    const s = JSON.stringify(obj);
    for (const p of this.players.values()) p.conn.sendRaw(s);
  }

  isEnemy(a, b) {
    if (a === b) return false;
    if (this.mode === 'ffa' || this.mode === 'br') return true;
    if (this.mode === 'tdm' || this.mode === 'ctf') return a.team !== b.team;
    return !!a.bot !== !!b.bot; // coop: insanlar bir tərəfdə, botlar digərində
  }

  add(conn, name) {
    const p = {
      id: this.nextId++, conn, name, bot: false, team: null,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hp: 100, alive: false,
      kills: 0, deaths: 0, wi: 0, seq: 0, lastFire: {}, lastState: Date.now(),
      lastHurt: 0, respawnAt: 0, crouch: false, helmet: 0, armor: 0, hl: 0, al: 0, gr: 0, sm: 0, sc: false, su: false, lastThrow: 0,
      own: allWeapons(), loadout: null, needsPick: false, ready: false, pickDeadline: 0, car: 0,
      tok: crypto.randomBytes(8).toString('hex'), ghostUntil: 0, mvBudget: 1.5, sk: 'default', att: 'none', pap: {}, pts: 0, wk: 0, perks: { dmg: 0, mag: 0, reload: 0, regen: 0 }, regenAt: 0
    };
    if (this.mode === 'tdm' || this.mode === 'ctf') {
      let red = 0, blue = 0;
      for (const q of this.players.values()) q.team === 'red' ? red++ : blue++;
      p.team = red <= blue ? 'red' : 'blue';
    } else if (this.mode === 'coop' || this.mode === 'zombie') p.team = 'coop';
    this.players.set(p.id, p);
    conn.player = p;
    conn.room = this;
    this.sendWelcome(p, false);
    if (this.mode === 'br' && this.br.phase === 'live') {
      p.alive = false; p.respawnAt = 0;
      conn.send({ t: 'msg', text: 'Matç gedir. Növbəti matçı gözləyin' });
    } else if (this.map.loot) this.spawn(p);
    else { p.needsPick = true; p.ready = false; p.pickDeadline = Date.now() + PICK_WAIT_MS; }
    this.sendRoster();
    return p;
  }

  sendWelcome(p, re) {
    p.conn.send({ t: 'welcome', ver: S.VERSION, id: p.id, tok: p.tok, re: re ? 1 : 0, room: this.code, mode: this.mode, team: p.team, map: this.map.id, pick: re ? !!p.needsPick : !this.map.loot, cars: this.cars.map((c) => c.id),
      loot: this.loot.filter((l) => l.alive).map((l) => [l.id, l.ty, r1(l.x), r1(l.z)]) });
  }

  // Bağlantısı kəsilən oyunçunu bir müddət saxla ki, yenidən qoşula bilsin.
  hold(p) {
    if (!p || p.conn === GHOST) return;
    this.ctfDrop(p);
    p.conn = GHOST; p.ghostUntil = Date.now() + GHOST_MS; p.lastState = Date.now();
    this.sendRoster();
    setTimeout(() => { if (p.ghostUntil && this.players.get(p.id) === p) this.remove(p); }, GHOST_MS + 300);
  }

  resume(conn, p) {
    p.conn = conn; p.ghostUntil = 0; p.lastState = Date.now(); p.mvBudget = 1.5;
    conn.player = p; conn.room = this;
    this.sendWelcome(p, true);
    if (p.alive && !p.car) conn.send(Object.assign({ t: 'spawn', x: p.x, y: p.y, z: p.z, yaw: p.yaw, seq: p.seq, hp: Math.round(p.hp), re: 1 }, invOf(p)));
    this.sendRoster();
  }

  remove(p) {
    this.ctfDrop(p);
    this.freeCar(p);
    this.clearGrave(p.id);
    p.ghostUntil = 0;
    this.players.delete(p.id);
    if (this.players.size === 0) {
      clearInterval(this.timer);
      rooms.delete(this.code);
      return;
    }
    this.sendRoster();
    if ((this.mode === 'coop' || this.mode === 'zombie') && this.state === 'play') this.checkCoopDefeat();
    if (this.mode === 'br') this.brCheck();
  }

  sendRoster() {
    this.rosterDirty = false;
    const list = [];
    for (const p of this.players.values()) list.push({ id: p.id, name: p.name, team: p.team, k: p.kills, d: p.deaths, sk: p.sk });
    this.broadcast({ t: 'roster', list });
  }

  entities() {
    const all = [];
    for (const p of this.players.values()) if (p.alive) all.push(p);
    for (const b of this.bots) if (b.alive) all.push(b);
    return all;
  }

  pickSpawn() {
    const others = this.entities();
    if (this.mode === 'br') {
      // zonanın içində, maneəsiz və digərlərindən uzaq təsadüfi nöqtə
      let best = null, bestD = -1;
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 300;
        const pos = { x: Math.cos(a) * d, y: 0, z: Math.sin(a) * d };
        const q = { x: pos.x, y: 0, z: pos.z };
        S.resolve(q, this.map);
        if (Math.hypot(q.x - pos.x, q.z - pos.z) > 0.01) continue;
        let min = 1e9;
        for (const o of others) min = Math.min(min, Math.hypot(o.x - pos.x, o.z - pos.z));
        if (min > bestD) { bestD = min; best = [pos.x, pos.z]; }
        if (min > 60) break;
      }
      if (best) return best;
    }
    const scored = this.map.spawns.map((sp) => {
      let min = 1e9;
      for (const o of others) min = Math.min(min, Math.hypot(o.x - sp[0], o.z - sp[1]));
      return { sp, min: min + Math.random() * 6 };
    }).sort((a, b) => b.min - a.min);
    return scored[(Math.random() * 3) | 0].sp;
  }

  spawn(p, at) {
    const sp = at || (this.mode === 'ctf' && p.team ? CTF_SPAWNS[p.team][(Math.random() * 5) | 0] : this.pickSpawn());
    p.x = sp[0]; p.z = sp[1]; p.y = 0;
    this.clearGrave(p.id);
    p.hp = 100; p.alive = true; p.respawnAt = 0; p.needsPick = false; p.pickFromDeath = false; p.car = 0;
    if (this.map.loot) {
      p.hl = 0; p.al = 0; p.helmet = 0; p.armor = 0; p.own = noWeapons(); p.gr = 0; p.sm = 0; p.sc = false; p.su = false;
      if (this.mode === 'zombie') { p.own[0] = true; p.wi = 0; p.gr = 1; }
    } else {
      p.hl = 2; p.al = 2; p.helmet = S.HELMETS[2].hp; p.armor = S.ARMORS[2].hp; p.gr = 2; p.sm = 1; p.sc = false; p.su = false;
      p.own = noWeapons();
      const L = p.loadout || DEFAULT_LOADOUT;
      for (const id of [L.side, L.p1, L.p2]) p.own[S.WEAPON_ORDER.indexOf(id)] = true;
      p.wi = S.WEAPON_ORDER.indexOf(L.p1);
    }
    p.crouch = false;
    p.seq++; p.lastState = Date.now();
    const yaw = Math.atan2(p.x, p.z);
    p.yaw = yaw; p.pitch = 0;
    p.conn.send(Object.assign({ t: 'spawn', x: p.x, y: p.y, z: p.z, yaw, seq: p.seq }, invOf(p)));
  }

  reset() {
    this.state = 'play';
    this.score = { red: 0, blue: 0 };
    this.flags = this.newFlags();
    this.ctfEnd = Date.now() + CTF_TIME_MS;
    this.bots = [];
    this.zq = [];
    this.wave = 0;
    this.waveAt = 0;
    this.resetLoot();
    if (this.mode === 'br') this.br = this.newBr(Date.now() + BR_REWARM_MS);
    for (const p of this.players.values()) { p.kills = 0; p.deaths = 0; p.pts = 0; p.wk = 0; p.perks = { dmg: 0, mag: 0, reload: 0, regen: 0 }; p.pap = {}; this.spawn(p); }
    this.graves.clear();
    this.clouds = [];
    this.nades = [];
    this.broadcast({ t: 'reset' });
    this.sendRoster();
  }

  /* ---- bayraq tutma (CTF) ---- */
  newFlags() {
    const mk = (t) => ({ team: t, hx: CTF_HOME[t][0], hz: CTF_HOME[t][1], x: CTF_HOME[t][0], z: CTF_HOME[t][1], carrier: 0, home: true, dropAt: 0 });
    return { red: mk('red'), blue: mk('blue') };
  }

  flagMeta() {
    const out = [];
    for (const t of ['red', 'blue']) {
      const f = this.flags[t], c = f.carrier ? this.players.get(f.carrier) : null;
      out.push([f.carrier, r1(c ? c.x : f.x), r1(c ? c.z : f.z), f.home ? 1 : 0]);
    }
    return out;
  }

  ctfDrop(p) {
    if (this.mode !== 'ctf' || !p || !this.flags) return;
    for (const t of ['red', 'blue']) {
      const f = this.flags[t];
      if (f.carrier !== p.id) continue;
      f.carrier = 0; f.x = p.x; f.z = p.z; f.home = false; f.dropAt = Date.now();
      this.broadcast({ t: 'ctf', ev: 'drop', f: t, id: p.id, name: p.name });
    }
  }

  ctfReturn(f, by) {
    f.carrier = 0; f.x = f.hx; f.z = f.hz; f.home = true; f.dropAt = 0;
    this.broadcast({ t: 'ctf', ev: 'ret', f: f.team, id: by ? by.id : 0, name: by ? by.name : '' });
  }

  ctfLogic(now) {
    if (this.mode !== 'ctf' || this.state !== 'play') return;
    for (const t of ['red', 'blue']) {
      const f = this.flags[t];
      if (!f.carrier && !f.home && now - f.dropAt > CTF_RETURN_MS) this.ctfReturn(f, null);
    }
    for (const p of this.players.values()) {
      if (!p.alive || p.car || p.conn === GHOST || !p.team) continue;
      const own = this.flags[p.team], enemy = this.flags[p.team === 'red' ? 'blue' : 'red'];
      if (!enemy.carrier && Math.hypot(p.x - enemy.x, p.z - enemy.z) < CTF_GRAB_R && Math.abs(p.y - 0) < 3) {
        enemy.carrier = p.id; enemy.home = false;
        this.broadcast({ t: 'ctf', ev: 'take', f: enemy.team, id: p.id, name: p.name });
        continue;
      }
      if (!own.carrier && !own.home && Math.hypot(p.x - own.x, p.z - own.z) < CTF_GRAB_R) {
        this.ctfReturn(own, p);
        awardAllow(p, 15);
        continue;
      }
      if (enemy.carrier === p.id && own.home && Math.hypot(p.x - own.hx, p.z - own.hz) < CTF_GRAB_R + 0.8) {
        this.score[p.team]++;
        awardAllow(p, 50);
        enemy.carrier = 0; enemy.x = enemy.hx; enemy.z = enemy.hz; enemy.home = true; enemy.dropAt = 0;
        this.broadcast({ t: 'ctf', ev: 'cap', f: enemy.team, id: p.id, name: p.name, team: p.team });
        if (this.score[p.team] >= CTF_CAPS) { this.end('Qalib komanda: ' + (p.team === 'red' ? 'Qırmızı' : 'Mavi')); return; }
      }
    }
    if (now >= this.ctfEnd) {
      if (this.score.red === this.score.blue) this.end('Bərabərlik');
      else this.end('Qalib komanda: ' + (this.score.red > this.score.blue ? 'Qırmızı' : 'Mavi'));
    }
  }

  /* ---- loot ---- */
  resetLoot() {
    if (!this.map.loot) return;
    this.loot = [];
    for (const sp of this.map.lootSpots) {
      this.loot.push({ id: this.nextLoot++, ty: S.rollLoot(Math.random), x: sp[0], z: sp[1], alive: true, at: 0, temp: false });
    }
    this.broadcast({ t: 'lootall', loot: this.loot.map((l) => [l.id, l.ty, r1(l.x), r1(l.z)]) });
  }

  dropLoot(p) {
    if (!this.map.loot) return;
    const items = [];
    for (let i = S.WEAPON_ORDER.length - 1; i >= 0; i--) if (p.own[i]) items.push(S.WEAPON_ORDER[i]);
    if (p.helmet > 0 && p.hl > 0) items.push('helmet' + p.hl);
    if (p.armor > 0 && p.al > 0) items.push('armor' + p.al);
    if (p.sc) items.push('scope');
    if (p.su) items.push('supp');
    if (p.gr > 0) items.push('grenade');
    if (p.sm > 0) items.push('smoke');
    items.forEach((ty, k) => {
      const a = (k / Math.max(1, items.length)) * Math.PI * 2 + Math.random();
      const half = this.map.half;
      const l = { id: this.nextLoot++, ty, x: S.clamp(p.x + Math.cos(a) * 0.9, -half + 1, half - 1), z: S.clamp(p.z + Math.sin(a) * 0.9, -half + 1, half - 1), alive: true, at: Date.now() + DROP_LIFE_MS, temp: true };
      this.loot.push(l);
      this.broadcast({ t: 'loot', id: l.id, a: 1, ty: l.ty, x: r1(l.x), z: r1(l.z) });
    });
  }

  dropWeapon(p) {
    if (!this.map.loot || !p.alive || p.car || !p.own[p.wi]) return;
    const ty = S.WEAPON_ORDER[p.wi];
    p.own[p.wi] = false;
    const half = this.map.half, now = Date.now();
    const l = { id: this.nextLoot++, ty, x: S.clamp(p.x + Math.sin(p.yaw) * -1.8, -half + 1, half - 1), z: S.clamp(p.z + Math.cos(p.yaw) * -1.8, -half + 1, half - 1),
      alive: true, at: now + DROP_LIFE_MS, temp: true, noPick: p.id, noPickUntil: now + 2500 };
    this.loot.push(l);
    const nx = p.own.findIndex(Boolean);
    if (nx >= 0) p.wi = nx;
    this.broadcast({ t: 'loot', id: l.id, a: 1, ty: l.ty, x: r1(l.x), z: r1(l.z) });
    p.conn.send(Object.assign({ t: 'inv' }, invOf(p)));
  }

  updateLoot(now) {
    if (!this.map.loot) return;
    for (let i = this.loot.length - 1; i >= 0; i--) {
      const l = this.loot[i];
      if (!l.alive) {
        if (l.temp) { this.loot.splice(i, 1); continue; }
        if (this.mode !== 'br' && now >= l.at) {
          l.alive = true; l.ty = S.rollLoot(Math.random);
          this.broadcast({ t: 'loot', id: l.id, a: 1, ty: l.ty, x: r1(l.x), z: r1(l.z) });
        }
      } else if (l.temp && now >= l.at) {
        this.loot.splice(i, 1);
        this.broadcast({ t: 'loot', id: l.id, a: 0 });
      }
    }
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      for (const l of this.loot) {
        if (!l.alive) continue;
        if (l.noPick === p.id && now < l.noPickUntil) continue;
        if (Math.abs(p.x - l.x) > PICK_R || Math.abs(p.z - l.z) > PICK_R || Math.hypot(p.x - l.x, p.z - l.z) > PICK_R) continue;
        if (this.tryPick(p, l)) {
          l.alive = false;
          l.at = now + LOOT_RESPAWN_MS;
          this.broadcast({ t: 'loot', id: l.id, a: 0 });
        }
      }
    }
  }

  tryPick(p, l) {
    const wi = S.WEAPON_ORDER.indexOf(l.ty);
    const m = /^(helmet|armor)([123])$/.exec(l.ty);
    if (wi >= 0) {
      if (p.own[wi] || p.own.filter(Boolean).length >= S.MAX_SLOTS) return false;
      p.own[wi] = true;
    } else if (m) {
      const lv = +m[2];
      if (m[1] === 'helmet') {
        const max = S.HELMETS[lv].hp;
        if (lv < p.hl || (lv === p.hl && p.helmet >= max)) return false;
        p.hl = lv; p.helmet = max;
      } else {
        const max = S.ARMORS[lv].hp;
        if (lv < p.al || (lv === p.al && p.armor >= max)) return false;
        p.al = lv; p.armor = max;
      }
    } else if (l.ty === 'medkit') {
      if (p.hp >= 100) return false;
      p.hp = 100;
    } else if (l.ty === 'bandage') {
      if (p.hp >= 100) return false;
      p.hp = Math.min(100, p.hp + 20);
    } else if (l.ty === 'grenade') {
      if (p.gr >= S.MAX_GRENADES) return false;
      p.gr = Math.min(S.MAX_GRENADES, p.gr + 2);
    } else if (l.ty === 'smoke') {
      if (p.sm >= S.MAX_SMOKES) return false;
      p.sm++;
    } else if (l.ty === 'scope') {
      if (p.sc) return false;
      p.sc = true;
    } else if (l.ty === 'supp') {
      if (p.su) return false;
      p.su = true;
    } else return false;
    p.conn.send(Object.assign({ t: 'pick', ty: l.ty }, invOf(p)));
    return true;
  }

  /* ---- maşınlar ---- */
  freeCar(p) {
    if (!p.car) return;
    const c = this.cars.find((q) => q.id === p.car);
    if (c) { c.driver = 0; c.sp = 0; }
    p.car = 0;
  }

  enterCar(p, id) {
    if (!p.alive || p.car || this.state !== 'play') return;
    const c = this.cars.find((q) => q.id === (id | 0));
    if (!c || c.driver) return;
    if (Math.hypot(c.x - p.x, c.z - p.z) > 5) return;
    c.driver = p.id; c.sp = 0; c.lastAt = Date.now();
    p.car = c.id; p.crouch = false;
    p.conn.send({ t: 'drive', car: c.id });
  }

  exitCar(p) {
    if (!p.car) return;
    const c = this.cars.find((q) => q.id === p.car);
    if (c) {
      const pos = { x: c.x + Math.cos(c.yaw) * 2.4, y: 0, z: c.z - Math.sin(c.yaw) * 2.4 };
      S.resolve(pos, this.map);
      p.x = pos.x; p.z = pos.z; p.y = 0;
      c.driver = 0; c.sp = 0;
    }
    p.car = 0;
    p.seq++; p.lastState = Date.now();
    p.conn.send({ t: 'exited', x: r1(p.x), z: r1(p.z), seq: p.seq });
  }

  carState(p, m) {
    const c = p.car && this.cars.find((q) => q.id === p.car);
    if (!c || c.driver !== p.id || !p.alive) return;
    const now = Date.now();
    const dt = Math.min(0.5, Math.max(0.02, (now - c.lastAt) / 1000));
    c.lastAt = now;
    let x = Number(m.x), z = Number(m.z), yaw = Number(m.yaw), sp = Number(m.sp);
    if (!isFinite(x) || !isFinite(z) || !isFinite(yaw) || !isFinite(sp)) return;
    const maxd = CAR_MAX_SPEED * dt * 1.4 + 1;
    const d = Math.hypot(x - c.x, z - c.z);
    if (d > maxd) { x = c.x + (x - c.x) / d * maxd; z = c.z + (z - c.z) / d * maxd; }
    const half = this.map.half;
    c.x = S.clamp(x, -half + 1, half - 1); c.z = S.clamp(z, -half + 1, half - 1);
    c.yaw = yaw; c.sp = S.clamp(sp, -12, CAR_MAX_SPEED);
    p.x = c.x; p.z = c.z; p.y = 0; p.yaw = yaw; p.lastState = now;
  }

  updateCars(now) {
    for (const c of this.cars) {
      if (!c.driver || Math.abs(c.sp) < 6) continue;
      const driver = this.players.get(c.driver);
      if (!driver || !driver.alive) continue;
      for (const e of this.entities()) {
        if (e === driver || !this.isEnemy(driver, e) || e.car) continue;
        if (e.hitByCar && now - e.hitByCar < 700) continue;
        if (Math.hypot(e.x - c.x, e.z - c.z) > 2.0) continue;
        e.hitByCar = now;
        this.damage(e, driver, Math.min(120, Math.abs(c.sp) * 4.5), false, 'car', false);
      }
    }
  }

  /* ---- qumbaralar ---- */
  handleThrow(p, m) {
    if (!p.alive || this.state !== 'play') return;
    const kind = m.k === 'smoke' ? 'smoke' : 'frag';
    if (kind === 'frag' ? p.gr <= 0 : p.sm <= 0) return;
    const now = Date.now();
    if (now - p.lastThrow < 900) return;
    let dx = Number(m.dx), dy = Number(m.dy), dz = Number(m.dz);
    if (!isFinite(dx) || !isFinite(dy) || !isFinite(dz)) return;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;
    p.lastThrow = now;
    if (kind === 'frag') p.gr--; else p.sm--;
    const eye = p.y + (p.crouch ? S.CROUCH_EYE : S.EYE);
    let x = p.x + dx * 0.5, y = eye - 0.2 + dy * 0.5, z = p.z + dz * 0.5;
    if (S.castWorld(p.x, eye, p.z, dx, dy, dz, 0.55, this.map) < 0.55) { x = p.x; y = eye - 0.2; z = p.z; }
    this.nades.push({ id: this.nextNade++, k: kind, x, y, z, vx: dx * 15, vy: dy * 15 + 3, vz: dz * 15, owner: p, born: now, fuse: kind === 'frag' ? NADE_FUSE : SMOKE_FUSE });
    p.conn.send(Object.assign({ t: 'inv' }, invOf(p)));
  }

  updateNades(now) {
    if (!this.nades.length) return;
    const dt = TICK / 1000, R = 0.12, half = this.map.half, boxes = this.map.boxes;
    for (let i = this.nades.length - 1; i >= 0; i--) {
      const n = this.nades[i];
      for (let step = 0; step < 2; step++) {
        const h = dt / 2;
        n.vy -= 16 * h;
        n.x += n.vx * h; n.y += n.vy * h; n.z += n.vz * h;
        if (n.y < R) {
          n.y = R; n.vy = -n.vy * 0.35; n.vx *= 0.72; n.vz *= 0.72;
          if (Math.abs(n.vy) < 1) n.vy = 0;
        }
        const lim = half - 0.2;
        if (n.x > lim) { n.x = lim; n.vx *= -0.4; } else if (n.x < -lim) { n.x = -lim; n.vx *= -0.4; }
        if (n.z > lim) { n.z = lim; n.vz *= -0.4; } else if (n.z < -lim) { n.z = -lim; n.vz *= -0.4; }
        for (let k = 0; k < boxes.length; k++) {
          const b = boxes[k];
          if (n.x <= b.x0 - R || n.x >= b.x1 + R || n.z <= b.z0 - R || n.z >= b.z1 + R || n.y <= b.y0 - R || n.y >= b.y1 + R) continue;
          const ox = Math.min(n.x - (b.x0 - R), (b.x1 + R) - n.x);
          const oz = Math.min(n.z - (b.z0 - R), (b.z1 + R) - n.z);
          const oy = Math.min(n.y - (b.y0 - R), (b.y1 + R) - n.y);
          if (oy <= ox && oy <= oz) {
            if (n.y - b.y0 > b.y1 - n.y) n.y = b.y1 + R; else n.y = b.y0 - R;
            n.vy *= -0.35; n.vx *= 0.8; n.vz *= 0.8;
          } else if (ox <= oz) {
            n.x = (n.x - b.cx > 0) ? b.x1 + R : b.x0 - R; n.vx *= -0.4;
          } else {
            n.z = (n.z - b.cz > 0) ? b.z1 + R : b.z0 - R; n.vz *= -0.4;
          }
        }
      }
      if (now - n.born < n.fuse) continue;
      this.nades.splice(i, 1);
      if (n.k === 'smoke') {
        this.broadcast({ t: 'smoke', p: [r1(n.x), r1(n.y), r1(n.z)], ms: SMOKE_MS });
        continue;
      }
      this.broadcast({ t: 'boom', p: [r1(n.x), r1(n.y), r1(n.z)] });
      const owner = n.owner;
      for (const e of this.entities()) {
        if (!(e === owner || this.isEnemy(owner, e))) continue;
        const cy = e.y + 1.0;
        const d = Math.hypot(e.x - n.x, cy - n.y, e.z - n.z);
        if (d > NADE_R) continue;
        const ux = (e.x - n.x) / (d || 1), uy = (cy - n.y) / (d || 1), uz = (e.z - n.z) / (d || 1);
        if (d > 0.6 && S.castWorld(n.x, n.y + 0.1, n.z, ux, uy, uz, d, this.map) < d - 0.1) continue;
        let dmg = NADE_DMG * Math.pow(1 - d / NADE_R, 1.3);
        if (dmg < 1) continue;
        let helm = false;
        if (!e.bot && e.armor > 0 && e.al > 0) {
          const ab = Math.min(e.armor, dmg * S.ARMORS[e.al].abs);
          e.armor -= ab; dmg -= ab; helm = true;
        }
        this.damage(e, owner, dmg, false, 'grenade', helm);
      }
    }
  }

  end(text) {
    if (this.state === 'ended') return;
    this.state = 'ended';
    this.endAt = Date.now() + END_MS;
    this.waveAt = 0;
    this.broadcast({ t: 'end', text, ms: END_MS });
    for (const q of this.players.values()) awardAllow(q, 120);
  }

  /* ---- atəş ---- */
  handleShoot(p, m) {
    if (!p.alive || this.state !== 'play') return;
    if (this.mode === 'br' && this.br.phase !== 'live') return;
    const w = S.WEAPONS[m.w];
    if (!w) return;
    const now = Date.now();
    if (now - (p.lastFire[w.id] || 0) < w.rate * 0.8) return;
    const widx = S.WEAPON_ORDER.indexOf(w.id);
    if (!p.own[widx]) return;
    p.lastFire[w.id] = now;
    p.wi = widx;

    let dx = Number(m.dx), dy = Number(m.dy), dz = Number(m.dz);
    if (!isFinite(dx) || !isFinite(dy) || !isFinite(dz)) return;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;

    const ox = p.x, oy = p.y + (p.crouch ? S.CROUCH_EYE : S.EYE), oz = p.z;
    // sapma üçün perpendikulyar oxlar
    let ux, uy, uz;
    if (Math.abs(dy) < 0.99) { ux = dz; uy = 0; uz = -dx; } else { ux = 1; uy = 0; uz = 0; }
    const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;

    // dəqiqlik: ilk atəş, dayanmış və ya nişan alınmış vəziyyətdə dəqiq nöqtəyə dəyir.
    // Sapma yalnız ardıcıl atəşdə (bloom), hərəkətdə, havada artır.
    const dtb = (now - (p.bloomT || now)) / 1000;
    let bloom = Math.max(0, (p.bloom || 0) - dtb * 1.8);
    let stance = 1;
    if (m.ads === 1 || m.ads === true) stance *= 0.4;
    if (p.crouch) stance *= 0.7;
    stance *= 1 + Math.min(1, (p.spd || 0) / 6) * 1.2;
    if (p.air) stance *= 2.5;
    if ((w.id === 'sniper' || w.id === 'awm') && !(m.ads === 1 || m.ads === true)) stance *= 6;
    const pelletSpread = w.pellets > 1;
    const attMul = p.att === 'grip' ? 0.85 : (p.att === 'laser' && !(m.ads === 1 || m.ads === true)) ? 0.75 : 1;
    const effSpread = pelletSpread ? w.spread : w.spread * 0.5 * stance * bloom * attMul;
    p.bloom = Math.min(1, bloom + 0.16 + w.recoil * 2);
    p.bloomT = now;
    const lag = Math.min(250, Math.max(0, Number(m.lag) || 0));
    const tt = now - lag;
    const targets = this.entities().filter((e) => this.isEnemy(p, e));
    // geridə qalma kompensasiyası: hədəfləri oyunçunun gördüyü yerə qaytar
    const saved = [];
    if (lag > 0) for (const e of targets) {
      const h = e.hist;
      if (!h || h.length < 2) continue;
      let k = h.length - 1;
      while (k > 0 && h[k][0] > tt) k--;
      const A = h[k], B = h[Math.min(k + 1, h.length - 1)];
      const f = B[0] > A[0] ? S.clamp((tt - A[0]) / (B[0] - A[0]), 0, 1) : 0;
      saved.push([e, e.x, e.y, e.z]);
      e.x = A[1] + (B[1] - A[1]) * f; e.y = A[2] + (B[2] - A[2]) * f; e.z = A[3] + (B[3] - A[3]) * f;
    }
    const hits = new Map();
    const ends = [];
    for (let i = 0; i < w.pellets; i++) {
      const rr = effSpread * Math.sqrt(Math.random());
      const aa = Math.random() * Math.PI * 2;
      const a = Math.cos(aa) * rr, b = Math.sin(aa) * rr;
      let rx = dx + ux * a + vx * b, ry = dy + uy * a + vy * b, rz = dz + uz * a + vz * b;
      const rl = Math.hypot(rx, ry, rz); rx /= rl; ry /= rl; rz /= rl;

      let tMax = S.castWorld(ox, oy, oz, rx, ry, rz, w.range, this.map);
      let best = null, bestT = tMax;
      for (const e of targets) {
        const t = S.rayCyl(ox, oy, oz, rx, ry, rz, e.x, e.z, e.y, e.y + (e.hh || (e.crouch ? S.CROUCH_HEIGHT : S.HEIGHT)), e.hr || 0.45);
        if (t !== null && t < bestT) { bestT = t; best = e; }
      }
      if (best) {
        const hy = oy + ry * bestT;
        const headLine = best.y + (best.hh ? best.hh - 0.4 : best.crouch ? S.CROUCH_HEIGHT - 0.35 : S.HEIGHT - 0.35);
        const head = hy > headLine;
        const half = w.range * 0.5;
        const fall = bestT <= half ? 1 : Math.max(0.6, 1 - 0.4 * ((bestT - half) / half));
        let dmg = w.dmg * fall * (head ? 2 : 1);
        if (this.mode === 'zombie' && best.bot && p.perks) dmg *= 1 + 0.15 * p.perks.dmg;
        if (p.pap && p.pap[w.id]) dmg *= 1.6;
        const h = hits.get(best) || { dmg: 0, head: false, helm: false };
        if (head && !best.bot && best.helmet > 0 && best.hl > 0) {
          // kask zədənin bir hissəsini udur, dayanıqlığı bitənə qədər
          const absorbed = Math.min(best.helmet, dmg * S.HELMETS[best.hl].abs);
          best.helmet -= absorbed;
          dmg -= absorbed;
          h.helm = true;
        } else if (!head && !best.bot && best.armor > 0 && best.al > 0) {
          // bədənlik bədənə dəyən zədənin bir hissəsini udur
          const absorbed = Math.min(best.armor, dmg * S.ARMORS[best.al].abs);
          best.armor -= absorbed;
          dmg -= absorbed;
          h.helm = true;
        }
        h.dmg += dmg; h.head = h.head || head;
        hits.set(best, h);
      }
      ends.push([r1(ox + rx * bestT), r1(oy + ry * bestT), r1(oz + rz * bestT)]);
    }
    for (const [e, x, y, z] of saved) { e.x = x; e.y = y; e.z = z; }
    const shotMsg = { t: 'shot', id: p.id, w: p.wi, o: [r2(ox), r2(oy), r2(oz)], e: ends };
    if (p.su) {
      // susdurucu: atəşi yalnız yaxındakılar görür/eşidir
      shotMsg.s = 1;
      const s = JSON.stringify(shotMsg);
      for (const q of this.players.values()) if (q === p || Math.hypot(q.x - p.x, q.z - p.z) < 28) q.conn.sendRaw(s);
    } else this.broadcast(shotMsg);
    for (const [victim, h] of hits) this.damage(victim, p, h.dmg, h.head, w.id, h.helm);
  }

  damage(victim, attacker, amount, head, wid, helm) {
    if (!victim.alive) return;
    if (this.mode === 'br' && this.br.phase !== 'live') return;
    victim.hp -= amount;
    victim.lastHurt = Date.now();
    const dead = victim.hp <= 0;
    if (attacker.conn) attacker.conn.send({ t: 'hit', dmg: Math.round(amount), head, kill: dead, v: victim.id, helm: !!helm });
    if (victim.conn) victim.conn.send({ t: 'hurt', hp: Math.max(0, Math.round(victim.hp)), hm: Math.round(victim.helmet), am: Math.round(victim.armor), ax: attacker.x, az: attacker.z });
    if (dead) this.kill(victim, attacker, head, wid);
  }

  kill(victim, attacker, head, wid) {
    victim.alive = false;
    victim.hp = 0;
    this.ctfDrop(victim);
    if (!victim.bot) this.dropLoot(victim);
    else if (this.mode === 'br') this.brBotDrop(victim);
    victim.deaths++;
    if (attacker !== victim) attacker.kills++;
    if (attacker !== victim && !attacker.bot) awardAllow(attacker, victim.bot && victim.zt != null ? (victim.zt === 4 ? 50 : 4) : 15);
    if (this.mode === 'zombie' && victim.bot && !attacker.bot) { attacker.wk++; this.addPts(attacker, (ZPTS[victim.zt] || 10) + (head ? 5 : 0)); }
    if (this.mode === 'tdm' && attacker.team in this.score) this.score[attacker.team]++;
    this.broadcast({ t: 'kill', k: attacker.id, v: victim.id, w: wid, head: !!head });
    if (victim.bot) {
      this.bots = this.bots.filter((b) => b !== victim);
      if (this.mode === 'zombie') {
        this.zombieDrop(victim);
        if (victim.zt === 5 && attacker !== victim) this.zBoom(victim, 30, 4, attacker);
        if (victim.zt === 6) {
          this.clouds.push({ x: victim.x, z: victim.z, r: 3.5, until: Date.now() + 7000 });
          this.broadcast({ t: 'cloud', x: r1(victim.x), z: r1(victim.z), r: 3.5, ms: 7000 });
        }
      }
    } else {
      victim.respawnAt = (this.mode === 'coop' || this.mode === 'zombie' || this.mode === 'br') ? 0 : Date.now() + RESPAWN_MS;
      awardAllow(victim, 60);
      if (this.mode === 'br' && victim.conn) victim.conn.send({ t: 'brdead', place: this.entities().length + 1, k: attacker.kills });
      if (this.mode === 'zombie') { this.graves.set(victim.id, { x: victim.x, z: victim.z, prog: 0, last: 0 }); this.broadcast({ t: 'grave', id: victim.id, a: 1, x: r1(victim.x), z: r1(victim.z), name: victim.name }); }
      if (!this.map.loot) { victim.needsPick = true; victim.pickFromDeath = true; victim.ready = false; victim.pickDeadline = Date.now() + RESPAWN_MS + PICK_WAIT_MS; }
      this.freeCar(victim);
    }
    this.rosterDirty = true;

    if (this.mode === 'ffa' && !attacker.bot && attacker.kills >= FFA_KILLS) this.end('Qalib: ' + attacker.name);
    else if (this.mode === 'tdm' && this.score.red >= TDM_KILLS) this.end('Qalib komanda: Qırmızı');
    else if (this.mode === 'tdm' && this.score.blue >= TDM_KILLS) this.end('Qalib komanda: Mavi');
    else if (this.mode === 'coop' || this.mode === 'zombie') this.checkCoopDefeat();
    else if (this.mode === 'br') this.brCheck();
  }

  checkCoopDefeat() {
    if (this.state !== 'play') return;
    for (const p of this.players.values()) if (p.alive) return;
    this.end(this.mode === 'zombie' ? 'Zombilər qalib gəldi. Çatdığınız mərhələ: ' + this.wave + ' / ' + ZOMBIE_WAVES : 'Məğlub oldunuz. Çatdığınız dalğa: ' + this.wave);
  }

  /* ---- botlar (birgə rejim) ---- */
  coopLogic(now) {
    if (this.mode !== 'coop') return;
    if (this.bots.length === 0 && !this.waveAt) {
      this.waveAt = now + 5000;
      this.broadcast({ t: 'msg', text: 'Dalğa ' + (this.wave + 1) + ' 5 saniyəyə başlayır' });
    }
    if (this.waveAt && now >= this.waveAt) {
      this.waveAt = 0;
      this.wave++;
      for (const p of this.players.values()) { if (!p.alive) this.spawn(p); else { p.helmet = S.HELMETS[p.hl || 2].hp; p.armor = S.ARMORS[p.al || 2].hp; p.gr = Math.max(p.gr, 2); p.sm = Math.max(p.sm, 1); p.conn.send(Object.assign({ t: 'inv' }, invOf(p))); } }
      const count = Math.min(30, 3 + this.wave * 2);
      for (let i = 0; i < count; i++) this.spawnBot();
      this.broadcast({ t: 'wave', n: this.wave, bots: count });
    }
  }

  spawnBot() {
    const sp = this.pickSpawn();
    const b = {
      id: this.nextBotId++, bot: true, name: 'Bot', team: 'bot',
      x: sp[0] + (Math.random() - 0.5) * 3, y: 0, z: sp[1] + (Math.random() - 0.5) * 3,
      yaw: 0, pitch: 0, hp: Math.min(100, 50 + this.wave * 8), alive: true, wi: RIFLE,
      kills: 0, deaths: 0, nextShot: Date.now() + 1500 + Math.random() * 1500, strafe: Math.random() * 6
    };
    S.resolve(b, this.map);
    this.bots.push(b);
  }

  updateBots(now) {
    if (this.mode !== 'coop' || this.bots.length === 0) return;
    const humans = [...this.players.values()].filter((p) => p.alive);
    const dt = TICK / 1000;
    const speed = Math.min(5, 3.2 + this.wave * 0.12);
    for (const b of this.bots) {
      if (!humans.length) break;
      let target = null, best = 1e9;
      for (const h of humans) {
        const d = Math.hypot(h.x - b.x, h.z - b.z);
        if (d < best) { best = d; target = h; }
      }
      const dx = target.x - b.x, dz = target.z - b.z;
      const dist = Math.max(0.001, best);
      b.yaw = Math.atan2(-dx, -dz);
      const fx = dx / dist, fz = dz / dist;
      const sx = -fz, sz = fx;
      b.strafe += dt;
      let mx = 0, mz = 0;
      if (now < (b.detourUntil || 0)) {
        // maneəyə ilişibsə, yana doğru dolanır
        mx = sx * b.detourDir + fx * 0.3;
        mz = sz * b.detourDir + fz * 0.3;
      } else {
        if (dist > 8) { mx = fx; mz = fz; }
        else if (dist < 4) { mx = -fx * 0.6; mz = -fz * 0.6; }
        mx += sx * Math.sin(b.strafe * 1.3) * 0.5;
        mz += sz * Math.sin(b.strafe * 1.3) * 0.5;
      }
      const px = b.x, pz = b.z;
      b.x += mx * speed * dt;
      b.z += mz * speed * dt;
      for (const o of this.bots) {
        if (o === b) continue;
        const ddx = b.x - o.x, ddz = b.z - o.z, dd = Math.hypot(ddx, ddz);
        if (dd < 0.9 && dd > 0.001) { b.x += ddx / dd * 0.05; b.z += ddz / dd * 0.05; }
      }
      S.resolve(b, this.map);
      const intended = Math.hypot(mx, mz) * speed * dt;
      const moved = Math.hypot(b.x - px, b.z - pz);
      if (intended > 0.01 && moved < intended * 0.4) b.stuck = (b.stuck || 0) + dt;
      else b.stuck = Math.max(0, (b.stuck || 0) - dt);
      if (b.stuck > 0.4) {
        b.stuck = 0;
        b.detourUntil = now + 1500;
        b.detourDir = Math.random() < 0.5 ? -1 : 1;
      }

      if (now >= b.nextShot && dist < 32) {
        const ox = b.x, oy = 1.5, oz = b.z;
        const tx = target.x, ty = target.y + 1.2, tz = target.z;
        let rdx = tx - ox, rdy = ty - oy, rdz = tz - oz;
        const rl = Math.hypot(rdx, rdy, rdz);
        rdx /= rl; rdy /= rl; rdz /= rl;
        const wall = S.castWorld(ox, oy, oz, rdx, rdy, rdz, rl, this.map);
        if (wall >= rl - 0.01) {
          b.nextShot = now + 700 + Math.random() * 600;
          const chance = Math.max(0.15, 0.45 - dist * 0.008);
          const hit = Math.random() < chance;
          const ex = hit ? tx : tx + (Math.random() - 0.5) * 2.5;
          const ey = hit ? ty : ty + (Math.random() - 0.5) * 1.5;
          const ez = hit ? tz : tz + (Math.random() - 0.5) * 2.5;
          this.broadcast({ t: 'shot', id: b.id, w: RIFLE, o: [r2(ox), r2(oy), r2(oz)], e: [[r1(ex), r1(ey), r1(ez)]] });
          if (hit) this.damage(target, b, Math.min(18, 8 + this.wave), false, 'rifle');
        } else {
          b.nextShot = now + 250;
        }
      }
    }
  }

  /* ---- Battle Royale ---- */
  newBr(startAt) {
    return { phase: 'wait', startAt, stage: -1, cx: 0, cz: 0, r: BR_R0, fx: 0, fz: 0, fr: BR_R0, tx: 0, tz: 0, tr: BR_R0, sub: 'hold', subEnd: 0, subStart: 0, dps: 0, lastDmg: 0 };
  }

  brStageStart(now) {
    const b = this.br;
    b.stage++;
    const st = BR_STAGES[Math.min(b.stage, BR_STAGES.length - 1)];
    b.fx = b.cx; b.fz = b.cz; b.fr = b.r;
    const maxOff = Math.max(0, (b.r - st.r) * 0.75), a = Math.random() * Math.PI * 2, d = Math.random() * maxOff;
    b.tx = b.cx + Math.cos(a) * d; b.tz = b.cz + Math.sin(a) * d; b.tr = st.r;
    b.dps = st.dps;
    b.sub = 'hold'; b.subStart = now; b.subEnd = now + st.hold * 1000;
    this.broadcast({ t: 'msg', text: 'Zona ' + (b.stage + 1) + ': ' + st.hold + ' saniyədən sonra daralır' });
  }

  brAlive() {
    const e = this.entities();
    let humans = 0;
    for (const x of e) if (!x.bot) humans++;
    return { all: e, humans };
  }

  brStart(now) {
    const b = this.br;
    b.phase = 'live';
    const { humans } = this.brAlive();
    for (let i = humans; i < BR_TOTAL; i++) this.spawnBrBot();
    this.brStageStart(now);
    this.broadcast({ t: 'msg', text: 'MATÇ BAŞLADI! Zonadan çıxma' });
  }

  brLogic(now) {
    if (this.mode !== 'br') return;
    const b = this.br;
    if (b.phase === 'wait') {
      if (now >= b.startAt && this.brAlive().humans > 0) this.brStart(now);
      return;
    }
    // zona hərəkəti
    const st = BR_STAGES[Math.min(b.stage, BR_STAGES.length - 1)];
    if (b.sub === 'hold') {
      if (now >= b.subEnd) { b.sub = 'shrink'; b.subStart = now; b.subEnd = now + st.shrink * 1000; }
    } else {
      const f = Math.min(1, (now - b.subStart) / Math.max(1, b.subEnd - b.subStart));
      b.cx = b.fx + (b.tx - b.fx) * f; b.cz = b.fz + (b.tz - b.fz) * f; b.r = b.fr + (b.tr - b.fr) * f;
      if (f >= 1) {
        b.cx = b.tx; b.cz = b.tz; b.r = b.tr;
        if (b.stage < BR_STAGES.length - 1) this.brStageStart(now);
        else { b.sub = 'hold'; b.subEnd = now + 3600000; }
      }
    }
    // zonadan kənarda zərər (saniyədə bir)
    if (now - b.lastDmg >= 1000) {
      b.lastDmg = now;
      for (const e of this.entities()) {
        if (Math.hypot(e.x - b.cx, e.z - b.cz) <= b.r) continue;
        e.hp -= b.dps; e.lastHurt = now;
        if (e.conn) e.conn.send({ t: 'hurt', hp: Math.max(0, Math.round(e.hp)), hm: Math.round(e.helmet), am: Math.round(e.armor), ax: b.cx, az: b.cz });
        if (e.hp <= 0) this.kill(e, e, false, 'zone');
      }
    }
    this.updateBrBots(now);
  }

  brCheck() {
    if (this.mode !== 'br' || this.br.phase !== 'live' || this.state !== 'play') return;
    const { all, humans } = this.brAlive();
    if (all.length <= 1 || humans === 0) {
      const w = all[0];
      this.end(!w ? 'Heç kim sağ qalmadı' : w.bot ? 'Botlar qalib gəldi' : 'QALİB: ' + w.name);
    }
  }

  brMeta(now) {
    if (this.mode !== 'br') return undefined;
    const b = this.br, a = this.brAlive();
    return [b.phase === 'wait' ? 0 : b.sub === 'hold' ? 1 : 2, Math.max(0, Math.round(((b.phase === 'wait' ? b.startAt : b.subEnd) - now) / 1000)),
      r1(b.cx), r1(b.cz), r1(b.r), r1(b.tx), r1(b.tz), r1(b.tr), a.all.length, b.stage + 1];
  }

  brBotDrop(z) {
    if (Math.random() > 0.6) return;
    const l = { id: this.nextLoot++, ty: S.rollLoot(Math.random), x: z.x, z: z.z, alive: true, at: Date.now() + 90000, temp: true };
    this.loot.push(l);
    this.broadcast({ t: 'loot', id: l.id, a: 1, ty: l.ty, x: r1(l.x), z: r1(l.z) });
  }

  spawnBrBot() {
    const sp = this.pickSpawn();
    const bt = {
      id: this.nextBotId++, bot: true, name: 'Bot', team: 'bot',
      x: sp[0] + (Math.random() - 0.5) * 6, y: 0, z: sp[1] + (Math.random() - 0.5) * 6,
      yaw: Math.random() * 6.28, pitch: 0, hp: 100, alive: true, wi: RIFLE, helmet: 0, armor: 0,
      kills: 0, deaths: 0, nextShot: Date.now() + 2000, strafe: Math.random() * 6, wp: null, wpAt: 0
    };
    S.resolve(bt, this.map);
    this.bots.push(bt);
  }

  updateBrBots(now) {
    if (this.bots.length === 0) return;
    const dt = TICK / 1000, br = this.br;
    const all = this.entities();
    for (const b of this.bots) {
      if (!b.alive) continue;
      let target = null, best = 45;
      for (const o of all) {
        if (o === b) continue;
        const d = Math.hypot(o.x - b.x, o.z - b.z);
        if (d < best) { best = d; target = o; }
      }
      const outside = Math.hypot(b.x - br.cx, b.z - br.cz) > br.r - 6;
      let gx, gz, speed = 4;
      if (outside && !(target && best < 14)) { gx = br.cx; gz = br.cz; speed = 5; }
      else if (target) {
        gx = target.x; gz = target.z;
      } else {
        if (!b.wp || now > b.wpAt || Math.hypot(b.wp[0] - b.x, b.wp[1] - b.z) < 3) {
          const a = Math.random() * 6.28, d = Math.random() * Math.max(5, br.r * 0.8);
          b.wp = [br.cx + Math.cos(a) * d, br.cz + Math.sin(a) * d]; b.wpAt = now + 12000;
        }
        gx = b.wp[0]; gz = b.wp[1];
      }
      const dx = gx - b.x, dz = gz - b.z, dist = Math.max(0.001, Math.hypot(dx, dz));
      b.yaw = Math.atan2(-dx, -dz);
      const fx = dx / dist, fz = dz / dist, sx = -fz, sz = fx;
      b.strafe += dt;
      let mx = 0, mz = 0;
      if (now < (b.detourUntil || 0)) { mx = sx * b.detourDir + fx * 0.3; mz = sz * b.detourDir + fz * 0.3; }
      else if (target && !outside) {
        if (dist > 14) { mx = fx; mz = fz; } else if (dist < 6) { mx = -fx * 0.5; mz = -fz * 0.5; }
        mx += sx * Math.sin(b.strafe * 1.4) * 0.6; mz += sz * Math.sin(b.strafe * 1.4) * 0.6;
      } else { mx = fx; mz = fz; }
      const px = b.x, pz = b.z;
      b.x += mx * speed * dt; b.z += mz * speed * dt;
      S.resolve(b, this.map);
      const intended = Math.hypot(mx, mz) * speed * dt, moved = Math.hypot(b.x - px, b.z - pz);
      if (intended > 0.01 && moved < intended * 0.4) b.stuck = (b.stuck || 0) + dt; else b.stuck = Math.max(0, (b.stuck || 0) - dt);
      if (b.stuck > 0.4) { b.stuck = 0; b.detourUntil = now + 1500; b.detourDir = Math.random() < 0.5 ? -1 : 1; b.wp = null; }

      if (target && !outside && now >= b.nextShot && best < 38) {
        const ox = b.x, oy = 1.5, oz = b.z, tx = target.x, ty = target.y + 1.2, tz = target.z;
        let rdx = tx - ox, rdy = ty - oy, rdz = tz - oz;
        const rl = Math.hypot(rdx, rdy, rdz);
        rdx /= rl; rdy /= rl; rdz /= rl;
        const wall = S.castWorld(ox, oy, oz, rdx, rdy, rdz, rl, this.map);
        if (wall >= rl - 0.01) {
          b.nextShot = now + 900 + Math.random() * 700;
          const hit = Math.random() < Math.max(0.1, 0.38 - best * 0.008);
          const ex = hit ? tx : tx + (Math.random() - 0.5) * 3, ey = hit ? ty : ty + (Math.random() - 0.5) * 2, ez = hit ? tz : tz + (Math.random() - 0.5) * 3;
          this.broadcast({ t: 'shot', id: b.id, w: RIFLE, o: [r2(ox), r2(oy), r2(oz)], e: [[r1(ex), r1(ey), r1(ez)]] });
          if (hit) this.damage(target, b, 9 + Math.random() * 6, false, 'rifle');
        } else b.nextShot = now + 300;
      }
    }
  }

  addPts(p, n) {
    p.pts = (p.pts || 0) + n;
    if (p.conn) p.conn.send({ t: 'pts', v: p.pts, perks: p.perks });
  }

  clearGrave(id) {
    if (this.graves && this.graves.delete(id)) this.broadcast({ t: 'grave', id, a: 0 });
  }

  buy(p, k) {
    if (this.mode !== 'zombie' || !p.alive) return;
    const it = SHOP[k];
    if (!it) return;
    let price;
    if (k === 'mystery' || k === 'pap') {
      price = it.price;
      if ((p.pts || 0) < price) return;
      if (k === 'mystery') {
        const cands = MYSTERY_POOL.filter(([id]) => !p.own[S.WEAPON_ORDER.indexOf(id)]);
        if (!cands.length) { p.conn.send({ t: 'msg', text: 'Hamısı səndədir' }); return; }
        let tot = 0; for (const c of cands) tot += c[1];
        let r = Math.random() * tot, pick = cands[0][0];
        for (const c of cands) { r -= c[1]; if (r <= 0) { pick = c[0]; break; } }
        if (p.own.filter(Boolean).length >= S.MAX_SLOTS) {
          let drop = p.own[p.wi] ? p.wi : p.own.indexOf(true);
          p.own[drop] = false;
        }
        this.tryPick(p, { ty: pick });
        p.conn.send({ t: 'msg', text: 'Sirli qutu: ' + S.WEAPONS[pick].name + '!' });
      } else {
        const cur = S.WEAPON_ORDER[p.wi];
        if (!p.own[p.wi] || !cur) return;
        if (p.pap[cur]) { p.conn.send({ t: 'msg', text: 'Bu silah artıq təkmilləşdirilib' }); return; }
        p.pap[cur] = true;
        p.conn.send({ t: 'msg', text: S.WEAPONS[cur].name + ' təkmilləşdirildi ★' });
      }
      this.addPts(p, -price);
      p.conn.send(Object.assign({ t: 'inv' }, invOf(p)));
      return;
    }
    if (it.ty) {
      price = it.price;
      if ((p.pts || 0) < price) return;
      if (!this.tryPick(p, { ty: it.ty })) { p.conn.send({ t: 'msg', text: 'Bu əşya hazırda lazım deyil' }); return; }
    } else {
      const lv = p.perks[k] | 0;
      if (lv >= it.price.length) return;
      price = it.price[lv];
      if ((p.pts || 0) < price) return;
      p.perks[k] = lv + 1;
    }
    this.addPts(p, -price);
    p.conn.send(Object.assign({ t: 'inv' }, invOf(p)));
  }

  revive(p, id) {
    if (this.mode !== 'zombie' || !p.alive) return;
    const g = this.graves.get(id | 0);
    if (!g) return;
    const now = Date.now();
    if (Math.hypot(p.x - g.x, p.z - g.z) > REVIVE_RANGE) return;
    const dt = g.last ? Math.min(0.4, (now - g.last) / 1000) : 0.2;
    g.last = now;
    g.prog += dt;
    const v = this.players.get(id | 0);
    if (g.prog >= REVIVE_SECS && v) {
      this.spawn(v, [g.x, g.z]);
      v.hp = 50;
      v.conn.send({ t: 'hurt', hp: 50, hm: 0, am: 0, ax: g.x, az: g.z });
      this.broadcast({ t: 'msg', text: p.name + ' dostunu qaldırdı: ' + v.name });
      this.addPts(p, 25);
    } else p.conn.send({ t: 'rev', p: Math.min(1, g.prog / REVIVE_SECS) });
  }

  /* ---- zombilər (zombi rejimi) ---- */
  zombieComp(n) {
    const total = 6 + 3 * n;
    const q = [];
    const runners = n >= 3 ? Math.round(total * 0.25) : 0;
    const tanks = n >= 6 ? Math.round(total * 0.12) : 0;
    const spitters = n >= 7 ? Math.round(total * 0.15) : n >= 4 ? Math.round(total * 0.1) : 0;
    const bombers = n >= 3 ? Math.round(total * 0.1) : 0;
    const toxics = n >= 5 ? Math.round(total * 0.08) : 0;
    const normals = Math.max(0, total - runners - tanks - spitters - bombers - toxics);
    for (let i = 0; i < normals; i++) q.push(0);
    for (let i = 0; i < runners; i++) q.push(1);
    for (let i = 0; i < tanks; i++) q.push(2);
    for (let i = 0; i < spitters; i++) q.push(3);
    for (let i = 0; i < bombers; i++) q.push(5);
    for (let i = 0; i < toxics; i++) q.push(6);
    for (let i = q.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [q[i], q[j]] = [q[j], q[i]]; }
    if (n === 10) { for (let i = 0; i < 4; i++) q.unshift(2); }
    if (n === 5 || n === 10) q.unshift(4);
    return q;
  }

  zombieLogic(now) {
    if (this.mode !== 'zombie') return;
    if (this.bots.length === 0 && this.zq.length === 0 && !this.waveAt) {
      if (this.wave >= ZOMBIE_WAVES) { this.end('QALİB! Siz 10 mərhələni keçdiniz və şəhəri xilas etdiniz!'); return; }
      if (this.wave > 0) {
        for (const p of this.players.values()) if (p.alive) this.addPts(p, 50);
        const rows = [...this.players.values()].sort((a, b) => b.wk - a.wk).map((p) => [p.name, p.wk, p.pts | 0]);
        this.broadcast({ t: 'wavesum', n: this.wave, rows });
        for (const q of this.players.values()) awardAllow(q, 10 + 5 * this.wave);
      }
      this.waveAt = now + (this.wave === 0 ? 20000 : 18000);
      const secs = Math.round((this.waveAt - now) / 1000);
      this.broadcast({ t: 'msg', text: 'Mərhələ ' + (this.wave + 1) + ' / ' + ZOMBIE_WAVES + ' ' + secs + ' saniyəyə başlayır. Silah axtarın!' });
    }
    if (this.waveAt && now >= this.waveAt) {
      this.waveAt = 0;
      this.wave++;
      for (const p of this.players.values()) p.wk = 0;
      for (const p of this.players.values()) {
        if (!p.alive) this.spawn(p);
        else { p.hp = 100; p.gr = Math.min(S.MAX_GRENADES, p.gr + 1); p.conn.send(Object.assign({ t: 'inv' }, invOf(p))); }
      }
      if (this.wave > 1) this.resetLoot();
      this.zq = this.zombieComp(this.wave);
      this.nextZ = now + 1500;
      this.broadcast({ t: 'wave', n: this.wave, bots: this.zq.length, z: 1, max: ZOMBIE_WAVES, boss: this.zq.includes(4) });
    }
    for (const p of this.players.values()) {
      if (p.alive && p.perks.regen && p.hp < 100 && now - p.lastHurt > 5000 && now >= p.regenAt) { p.regenAt = now + 1000; p.hp = Math.min(100, p.hp + 2); p.conn.send({ t: 'hurt', hp: Math.round(p.hp), hm: Math.round(p.helmet), am: Math.round(p.armor), ax: p.x, az: p.z, quiet: 1 }); }
    }
    if (this.zq.length && now >= this.nextZ && this.bots.length < ZOMBIE_CAP) {
      this.spawnZombie(this.zq.shift());
      this.nextZ = now + 400;
    }
  }

  spawnZombie(type) {
    const T = ZTYPES[type];
    const sp = this.pickSpawn();
    const humans = [...this.players.values()].filter((p) => p.alive).length;
    const scale = 1 + 0.35 * Math.max(0, humans - 1);
    let hp = T.hp + T.hpw * this.wave;
    if (type === 4) hp = this.wave >= 10 ? 3200 : 1300;
    hp = Math.round(hp * scale);
    const z = {
      id: this.nextBotId++, bot: true, zt: type, name: 'Zombi', team: 'bot',
      x: sp[0] + (Math.random() - 0.5) * 4, y: 0, z: sp[1] + (Math.random() - 0.5) * 4,
      yaw: 0, pitch: 0, hp, maxhp: hp, alive: true, wi: RIFLE, hr: T.hr, hh: T.hh,
      sp: T.sp * (0.88 + Math.random() * 0.3) * (type === 4 && this.wave >= 10 ? 1.12 : 1) + (type === 0 ? Math.min(0.7, this.wave * 0.07) : 0),
      kills: 0, deaths: 0, nextAtk: Date.now() + 800, strafe: Math.random() * 6
    };
    S.resolve(z, this.map, T.hr);
    this.bots.push(z);
  }

  absorb(v, dmg) {
    if (v.bot) return dmg;
    if (v.armor > 0 && v.al > 0) { const a = Math.min(v.armor, dmg * S.ARMORS[v.al].abs); v.armor -= a; dmg -= a; }
    return dmg;
  }

  zombieDrop(z) {
    const r = Math.random();
    const ty = z.zt === 4 ? 'medkit' : r < 0.1 ? 'bandage' : r < 0.14 ? 'medkit' : r < 0.2 ? 'grenade' : r < 0.23 ? 'helmet1' : r < 0.26 ? 'armor1' : null;
    if (!ty) return;
    const l = { id: this.nextLoot++, ty, x: z.x, z: z.z, alive: true, at: Date.now() + 60000, temp: true };
    this.loot.push(l);
    this.broadcast({ t: 'loot', id: l.id, a: 1, ty, x: r1(l.x), z: r1(l.z) });
  }

  updateZombies(now) {
    if (this.mode !== 'zombie' || this.bots.length === 0) return;
    const humans = [...this.players.values()].filter((p) => p.alive);
    if (!humans.length) return;
    const dt = TICK / 1000;
    for (const b of this.bots) {
      const T = ZTYPES[b.zt];
      let target = null, best = 1e9;
      for (const h of humans) {
        const d = Math.hypot(h.x - b.x, h.z - b.z);
        if (d < best) { best = d; target = h; }
      }
      const dx = target.x - b.x, dz = target.z - b.z;
      const dist = Math.max(0.001, best);
      b.yaw = Math.atan2(-dx, -dz);
      const fx = dx / dist, fz = dz / dist;
      const sx = -fz, sz = fx;
      b.strafe += dt;
      let mx = 0, mz = 0;
      if (now < (b.detourUntil || 0)) {
        mx = sx * b.detourDir + fx * 0.3; mz = sz * b.detourDir + fz * 0.3;
      } else if (T.range) {
        // tüpürən: 11-16 m məsafədə dayanır
        if (dist > 16) { mx = fx; mz = fz; } else if (dist < 10) { mx = -fx * 0.7; mz = -fz * 0.7; }
        mx += sx * Math.sin(b.strafe) * 0.4; mz += sz * Math.sin(b.strafe) * 0.4;
      } else if (dist > T.reach * 0.8) {
        mx = fx; mz = fz;
        mx += sx * Math.sin(b.strafe * 1.1) * 0.12; mz += sz * Math.sin(b.strafe * 1.1) * 0.12;
      }
      const px = b.x, pz = b.z;
      const sp = b.sp * (target.car ? 1 : 1);
      b.x += mx * sp * dt; b.z += mz * sp * dt;
      for (const o of this.bots) {
        if (o === b) continue;
        const ddx = b.x - o.x, ddz = b.z - o.z, dd = Math.hypot(ddx, ddz), rr = (b.hr + o.hr) * 0.8;
        if (dd < rr && dd > 0.001) { b.x += ddx / dd * 0.06; b.z += ddz / dd * 0.06; }
      }
      S.resolve(b, this.map, b.hr);
      const intended = Math.hypot(mx, mz) * sp * dt;
      const moved = Math.hypot(b.x - px, b.z - pz);
      if (intended > 0.01 && moved < intended * 0.4) b.stuck = (b.stuck || 0) + dt; else b.stuck = Math.max(0, (b.stuck || 0) - dt);
      if (b.stuck > 0.5) { b.stuck = 0; b.detourUntil = now + 1400; b.detourDir = Math.random() < 0.5 ? -1 : 1; }

      if (b.zt === 5 && dist < 2.4 && Math.abs(target.y - b.y) < 1.8) {
        b.hp = 0;
        this.zBoom(b, 55, 5.5, null);
        this.kill(b, b, false, 'zombie');
        continue;
      }
      if (now < b.nextAtk) continue;
      if (T.range && dist < T.range) {
        const ox = b.x, oy = 1.5, oz = b.z, tx = target.x, ty = target.y + 1.2, tz = target.z;
        let rdx = tx - ox, rdy = ty - oy, rdz = tz - oz;
        const rl = Math.hypot(rdx, rdy, rdz);
        rdx /= rl; rdy /= rl; rdz /= rl;
        const wall = S.castWorld(ox, oy, oz, rdx, rdy, rdz, rl, this.map);
        if (wall >= rl - 0.01) {
          b.nextAtk = now + T.cd;
          const hit = Math.random() < 0.7;
          this.broadcast({ t: 'shot', id: b.id, w: 0, o: [r2(ox), r2(oy), r2(oz)], e: [[r1(hit ? tx : tx + 1.5), r1(ty), r1(hit ? tz : tz + 1.5)]], acid: 1 });
          if (hit) this.damage(target, b, this.absorb(target, T.dmg + this.wave * 0.5), false, 'zombie');
        } else b.nextAtk = now + 300;
      } else if (dist < T.reach + 0.5 && Math.abs(target.y - b.y) < 1.6) {
        b.nextAtk = now + T.cd;
        this.damage(target, b, this.absorb(target, T.dmg + (b.zt === 4 ? this.wave : this.wave * 0.6)), false, 'zombie');
        this.broadcast({ t: 'zhit', id: b.id });
      }
    }
  }

  zBoom(src, dmg, r, credit) {
    this.broadcast({ t: 'boom', p: [r1(src.x), r1(src.y + 0.6), r1(src.z)] });
    for (const h of [...this.players.values()]) {
      if (!h.alive) continue;
      const d = Math.hypot(h.x - src.x, h.z - src.z);
      if (d > r || Math.abs(h.y - src.y) > 3) continue;
      this.damage(h, src, this.absorb(h, dmg * (1 - 0.7 * d / r)), false, 'zombie');
    }
    if (credit) {
      for (const z of [...this.bots]) {
        if (z === src || !z.alive) continue;
        const d = Math.hypot(z.x - src.x, z.z - src.z);
        if (d <= r) this.damage(z, credit, dmg * 3 * (1 - 0.6 * d / r), false, 'grenade');
      }
    }
  }

  cloudLogic(now) {
    if (!this.clouds.length) return;
    this.clouds = this.clouds.filter((c) => c.until > now);
    if (now - (this.cloudAt || 0) < 1000) return;
    this.cloudAt = now;
    for (const c of this.clouds) {
      for (const h of [...this.players.values()]) {
        if (!h.alive || Math.hypot(h.x - c.x, h.z - c.z) > c.r) continue;
        this.damage(h, this.toxicSrc, 7, false, 'zombie');
      }
    }
  }

  /* ---- əsas dövr ---- */
  tick() {
    const now = Date.now();
    if (this.state === 'ended') {
      if (now >= this.endAt) this.reset();
    } else {
      for (const e of this.entities()) {
        const h = e.hist || (e.hist = []);
        h.push([now, e.x, e.y, e.z]);
        while (h.length && now - h[0][0] > 1000) h.shift();
      }
      this.ctfLogic(now);
      this.brLogic(now);
      this.coopLogic(now);
      this.updateBots(now);
      this.zombieLogic(now);
      this.updateZombies(now);
      this.cloudLogic(now);
      this.updateLoot(now);
      this.updateNades(now);
      this.updateCars(now);
      for (const p of this.players.values()) {
        if (p.alive) continue;
        if (p.needsPick) {
          if (this.mode === 'coop' && p.pickFromDeath) continue; // dalğa başlayanda doğulur
          if ((p.ready && now >= p.respawnAt) || now >= p.pickDeadline) this.spawn(p);
        } else if (p.respawnAt && now >= p.respawnAt) this.spawn(p);
      }
    }
    for (const p of this.players.values()) {
      if (p.alive && p.hp < 100 && now - p.lastHurt > 5000) p.hp = Math.min(100, p.hp + 0.5);
    }
    if (this.rosterDirty) this.sendRoster();

    const arr = [];
    for (const p of this.players.values()) {
      arr.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), Math.round(p.hp), p.wi, (p.alive ? 1 : 0) | (p.crouch ? 4 : 0) | (p.own.some(Boolean) ? 0 : 8) | (p.car ? 16 : 0), Math.round(p.helmet), Math.round(p.armor)]);
    }
    for (const b of this.bots) {
      arr.push(b.zt != null ? [b.id, r2(b.x), r2(b.y), r2(b.z), r2(b.yaw), 0, Math.round(b.hp), RIFLE, 3, 0, 0, b.zt, b.maxhp] : [b.id, r2(b.x), r2(b.y), r2(b.z), r2(b.yaw), 0, Math.round(b.hp), RIFLE, 3]);
    }
    const gl = this.nades.map((n) => [n.id, n.k === 'frag' ? 0 : 1, r2(n.x), r2(n.y), r2(n.z)]);
    this.broadcast({
      t: 'snap', p: arr, g: gl, c: this.cars.map((c) => [c.id, r1(c.x), r1(c.z), r2(c.yaw), r1(c.sp), c.driver]),
      m: { s: this.state, r: this.score.red, b: this.score.blue, wv: this.wave, bots: this.bots.length + this.zq.length, br: this.brMeta(now), fl: this.mode === 'ctf' ? this.flagMeta() : undefined, ct: this.mode === 'ctf' ? Math.max(0, Math.round((this.ctfEnd - now) / 1000)) : undefined }
    });
  }
}

/* ---------------- Mesaj emalı ---------------- */
function onMessage(conn, raw) {
  if (raw.length > 2000) return;
  let m;
  try { m = JSON.parse(raw); } catch (e) { return; }
  if (!m || typeof m.t !== 'string') return;

  if (m.t === 'join') {
    if (conn.player) return;
    if (m.rt) {
      const rr = rooms.get(sanitizeCode(m.room));
      let gp = null;
      if (rr) for (const q of rr.players.values()) if (!q.bot && q.tok === String(m.rt)) gp = q;
      if (!gp) { conn.send({ t: 'error', text: 'Sessiya bitdi, otaq tapılmadı.', gone: 1 }); return; }
      if (gp.conn !== GHOST && gp.conn !== conn) { const old = gp.conn; old.player = null; old.room = null; try { old.socket.destroy(); } catch (e) {} }
      rr.resume(conn, gp);
      return;
    }
    let name = String(m.name || '').trim().slice(0, 14) || 'Oyunçu';
    const banT = Math.max(BANS.get(conn.ip || '?') || 0, 0);
    if (banT > Date.now()) { conn.send({ t: 'error', text: 'Şikayətlərə görə müvəqqəti qadağansan (' + Math.ceil((banT - Date.now()) / 60000) + ' dəq).' }); return; }
    let accLc = m.at ? sessionName(String(m.at)) : null;
    if (accLc) name = ACC.accounts[accLc].name;
    else if (ACC.accounts[name.toLowerCase()]) { conn.send({ t: 'error', text: 'Bu ad qeydiyyatlı hesabındır. Daxil ol və ya başqa ad seç.' }); return; }
    if (accLc && (BANS.get('a:' + accLc) || 0) > Date.now()) { conn.send({ t: 'error', text: 'Hesabın müvəqqəti qadağandır.' }); return; }
    let code = sanitizeCode(m.room);
    let room = code ? rooms.get(code) : null;
    if (!room) {
      if (!code) code = randomCode();
      const mode = MODES.includes(m.mode) ? m.mode : 'ffa';
      room = new Room(code, mode, String(m.map || 'arena'));
      room.isPrivate = !!sanitizeCode(m.room);
      rooms.set(code, room);
    }
    if (room.players.size >= MAX_PLAYERS) {
      conn.send({ t: 'error', text: 'Otaq doludur (maksimum ' + MAX_PLAYERS + ' oyunçu).' });
      return;
    }
    const np = room.add(conn, name);
    if (np) {
      np.acc = accLc;
      const sk = String(m.sk || 'default').replace(/[^a-z]/g, '').slice(0, 12) || 'default';
      np.sk = sk;
      np.att = ['none', 'grip', 'mag', 'laser'].includes(m.att) ? m.att : 'none';
      room.sendRoster();
    }
    return;
  }

  const p = conn.player;
  const room = conn.room;
  if (!p || !room) return;
  if (m.t === 'bye') { conn.left = true; return; }

  if (m.t === 'state') {
    if (!p.alive || m.seq !== p.seq || p.car) return;
    const now = Date.now();
    if (now - p.lastState < 25) return; // saniyədə ~40-dan çox hərəkət mesajı qəbul edilmir
    const dt = Math.min(0.5, (now - p.lastState) / 1000);
    p.lastState = now;
    let x = Number(m.x), y = Number(m.y), z = Number(m.z);
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return;
    // sürət büdcəsi: uzunmüddətli orta sürət 10.6 m/s-dən çox ola bilməz (mesaj tezliyini artırmaq kömək etmir)
    p.mvBudget = Math.min(1.5, (p.mvBudget == null ? 1.5 : p.mvBudget) + 8.5 * 1.25 * dt);
    const d = Math.hypot(x - p.x, z - p.z);
    p.spd = (p.spd || 0) * 0.6 + (d / dt) * 0.4;
    p.air = Math.abs(y - p.y) / dt > 1.5;
    if (d > p.mvBudget) { x = p.x + (x - p.x) / d * p.mvBudget; z = p.z + (z - p.z) / d * p.mvBudget; p.mvBudget = 0; p.cheatN = (p.cheatN || 0) + 1; }
    else p.mvBudget -= d;
    const half = room.map.half;
    if (y > p.y + 14 * dt + 0.5) y = p.y + 14 * dt + 0.5; // uçmaq yoxdur
    p.x = S.clamp(x, -half + 0.4, half - 0.4);
    p.z = S.clamp(z, -half + 0.4, half - 0.4);
    p.y = S.clamp(y, 0, 6);
    S.resolve(p, room.map); // divarın içindən keçmək yoxdur
    const yaw = Number(m.yaw), pitch = Number(m.pitch);
    if (isFinite(yaw)) p.yaw = yaw;
    if (isFinite(pitch)) p.pitch = S.clamp(pitch, -1.6, 1.6);
    const wi = m.wi | 0;
    if (wi >= 0 && wi < S.WEAPON_ORDER.length && p.own[wi]) p.wi = wi;
    p.crouch = m.c === 1;
  } else if (m.t === 'loadout') {
    const L = cleanLoadout(m);
    if (L) p.loadout = L;
    p.ready = true;
  } else if (m.t === 'buy') {
    room.buy(p, String(m.k));
  } else if (m.t === 'revive') {
    room.revive(p, m.id);
  } else if (m.t === 'drop') {
    room.dropWeapon(p);
  } else if (m.t === 'ping') {
    const now = Date.now();
    if (!p.alive || now - (p.pingAt || 0) < 1000) return;
    const k = m.k | 0, x = Number(m.x), y = Number(m.y), z = Number(m.z);
    if (k < 0 || k > 5 || !isFinite(x) || !isFinite(y) || !isFinite(z) || Math.abs(x) > 800 || Math.abs(z) > 800) return;
    p.pingAt = now;
    const msg = { t: 'ping', id: p.id, k, x: r1(x), y: r1(Math.max(-5, Math.min(60, y))), z: r1(z) };
    for (const q of room.players.values()) {
      const ally = (room.mode === 'tdm' || room.mode === 'ctf') ? q.team === p.team : (room.mode === 'coop' || room.mode === 'zombie') ? true : q === p;
      if (ally) q.conn.send(msg);
    }
  } else if (m.t === 'enter') {
    room.enterCar(p, m.car);
  } else if (m.t === 'exit') {
    room.exitCar(p);
  } else if (m.t === 'car') {
    room.carState(p, m);
  } else if (m.t === 'throw') {
    room.handleThrow(p, m);
  } else if (m.t === 'shoot') {
    room.handleShoot(p, m);
  } else if (m.t === 'chat') {
    const now = Date.now();
    p.chatT = (p.chatT || []).filter((t) => now - t < 10000);
    if (p.chatT.length >= 5) { p.conn.send({ t: 'msg', text: 'Çox tez yazırsan, bir az gözlə' }); return; }
    const text = String(m.text || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
    if (!text) return;
    p.chatT.push(now);
    room.broadcast({ t: 'chat', id: p.id, name: p.name, text });
  } else if (m.t === 'report') {
    const tg = room.players.get(m.id | 0);
    if (!tg || tg === p || tg.bot || tg.ghostUntil) return;
    tg.reports = tg.reports || new Set();
    if (tg.reports.has(p.id)) return;
    tg.reports.add(p.id);
    p.conn.send({ t: 'msg', text: 'Şikayət göndərildi: ' + tg.name });
    let humans = 0;
    for (const q of room.players.values()) if (!q.bot && !q.ghostUntil) humans++;
    if (tg.reports.size >= Math.max(3, Math.ceil(humans * 0.5))) kickPlayer(room, tg);
  }
}

function onClose(conn) {
  if (conn.room && conn.player && conn.player.conn === conn) {
    if (conn.left) conn.room.remove(conn.player); else conn.room.hold(conn.player);
  }
  conn.room = null;
  conn.player = null;
}

/* ---------------- Başlat ---------------- */
server.listen(PORT, '0.0.0.0', () => {
  console.log('Arena Atışma serveri işləyir.\n');
  console.log('  Bu kompüterdə:   http://localhost:' + PORT);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) console.log('  Eyni Wi-Fi-da:   http://' + ni.address + ':' + PORT);
    }
  }
  console.log('\nİnternet üzərindən dostlarla oynamaq üçün README.md faylına baxın.');
});

module.exports = { server, rooms, ACC, BANS, awardAllow, accIsReady };
