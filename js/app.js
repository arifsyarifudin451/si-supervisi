/* ============================================================================
   SI-SUPERVISI SD Sepatan Timur — js/app.js (Frontend statis · GitHub Pages · PWA)
   METODE PRO: frontend terpisah memanggil backend Google Apps Script lewat REST
   (fetch POST text/plain → tanpa preflight CORS). Tanpa google.script.run/iframe.
   Prinsip kecepatan (gas-scale-turbo2 + instant UX):
   1) SPA: seluruh data peran dimuat sekali (1 panggilan), pindah menu 0 jaringan.
   2) Optimistic UI + Outbox (localStorage): aksi langsung tampil, sinkron di latar,
      tahan sinyal lemah; respons tulis membawa patch → 1 klik = 1 perjalanan.
   3) Snapshot SWR: buka/F5 tampil instan dari perangkat, revalidasi diam-diam;
      render ulang hanya bila data berubah. Baca bersamaan digabung jadi 1 batch.
   4) Service worker (sw.js): aset statis dari cache → aplikasi terbuka instan &
      bisa dipasang di HP. Permintaan API tidak pernah di-cache SW.
   ============================================================================ */
// Dibungkus IIFE: tidak ada variabel global selain window.SV (handle debug)
(function () {
'use strict';

// ============================================================================
// 0. KONSTANTA & UTILITAS DASAR
// ============================================================================
const VERSI_APP = '2.0.0';
const LS = { TOKEN: 'sv_token', SNAP: 'sv_snap_', OUTBOX: 'sv_outbox', TEMA: 'sv_tema', DRAF: 'sv_draf_', VIEW: 'sv_view' };
const WARNA_STATUS = { 'Terjadwal': 'biru', 'Pra-Observasi': 'ungu', 'Observasi': 'kuning', 'Pasca-Observasi': 'teal', 'Selesai': 'hijau', 'Ditunda': 'abu' };
const WARNA_PRED = { 'Amat Baik': 'hijau', 'Baik': 'biru', 'Cukup': 'kuning', 'Perlu Pembinaan Intensif': 'merah' };
const WARNA_RTL = { 'Belum Mulai': 'abu', 'Berjalan': 'biru', 'Menunggu Verifikasi': 'kuning', 'Selesai': 'hijau' };
const HEX = { hijau: '#16A34A', biru: '#1E5EFF', kuning: '#F59E0B', merah: '#E11D48', ungu: '#7C3AED', teal: '#0D9488', abu: '#94A3B8' };
const SKOR_LABEL = { 1: 'Belum Tampak', 2: 'Mulai Tampak', 3: 'Tampak & Konsisten', 4: 'Berdampak' };
const SKOR_DESK = {
  1: 'Bukti pada indikator ini belum terlihat selama pengamatan/telaah.',
  2: 'Mulai terlihat, tetapi belum konsisten atau baru menjangkau sebagian kecil murid.',
  3: 'Terlihat jelas dan konsisten sesuai fokus pengamatan sepanjang pembelajaran.',
  4: 'Konsisten dan berdampak nyata pada keterlibatan serta pemahaman murid.'
};
const PREDIKAT = ['Amat Baik', 'Baik', 'Cukup', 'Perlu Pembinaan Intensif'];
const STATUS = ['Terjadwal', 'Pra-Observasi', 'Observasi', 'Pasca-Observasi', 'Selesai', 'Ditunda'];
const STATUS_RTL = ['Belum Mulai', 'Berjalan', 'Menunggu Verifikasi', 'Selesai'];
const KEYS = { sekolah: 'id_sekolah', guru: 'id_guru', pengguna: 'id_user', jadwal: 'id_supervisi', pra: 'id_supervisi', obs: 'id_supervisi', pasca: 'id_supervisi', rekap: 'id_supervisi', indikator: 'kode' };
const PERANGKAT = [
  { jenis: 'Modul Ajar/RPP', ic: 'ti-notebook', w: 'biru' }, { jenis: 'ATP', ic: 'ti-route', w: 'ungu' },
  { jenis: 'KKTP', ic: 'ti-list-check', w: 'hijau' }, { jenis: 'LKPD', ic: 'ti-file-pencil', w: 'kuning' }
];
const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BLN3 = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => (n < 10 ? '0' : '') + n;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const fmtN = (n, d = 2) => (n === '' || n === null || n === undefined || isNaN(Number(n))) ? '-' : Number(n).toFixed(d).replace('.', ',');
const lsGet = (k, def) => { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } };
const debounce = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.cancel = () => clearTimeout(t); return f; };
const uid = p => p + '-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 7).toUpperCase();
const hariIni = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const tambahHari = (s, n) => { const d = new Date(s.slice(0, 10) + 'T00:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const selisihHari = s => Math.round((new Date(String(s).slice(0, 10) + 'T00:00:00') - new Date(hariIni() + 'T00:00:00')) / 864e5);
const tgl = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[3]) + ' ' + BLN3[+m[2] - 1] + ' ' + m[1] : '-'; };
const tglPanjang = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[3]) + ' ' + BLN[+m[2] - 1] + ' ' + m[1] : '-'; };
const jam = s => { const m = String(s || '').match(/(\d{2}):(\d{2})/); return m ? m[1] + '.' + m[2] : ''; };
const inisial = n => String(n || '?').replace(/^(drs?|dra|hj|h|ir)\.?\s+/i, '').split(/[\s,]+/).filter(w => w && /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
const pill = (t, w, cls = '') => `<span class="pill p-${w || 'abu'} ${cls}">${esc(t)}</span>`;
const pillStatus = s => pill(s || '-', WARNA_STATUS[s] || 'abu');
const pillPred = p => p ? pill(p === 'Perlu Pembinaan Intensif' ? 'Perlu Pembinaan' : p, WARNA_PRED[p] || 'abu') : '<span class="text-muted">-</span>';
const pillRtl = s => s ? pill(s, WARNA_RTL[s] || 'abu') : '<span class="text-muted">-</span>';
const parseArr = v => { if (!v) return []; if (Array.isArray(v)) return v; try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return String(v).split(/\s*[\n,]\s*/).filter(Boolean).map(u => ({ id: (u.match(/[-\w]{25,}/) || [''])[0], nama: 'Berkas', url: u })); } };
const parseJson = (v, d) => { try { return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const empty = (ic, t, extra = '') => `<div class="empty"><i class="ti ${ic}"></i><div>${t}</div>${extra}</div>`;

// ============================================================================
// 1. STATE APLIKASI
// ============================================================================
const S = {
  token: null, exp: 0, db: null, idx: {}, view: 'dashboard', prev: [], charts: {},
  cal: { y: new Date().getFullYear(), m: new Date().getMonth() }, jv: 'kal',
  pg: {}, f: {}, sort: { lap: { k: 'tanggal', d: -1 } }, sel: {}, obs: { id: null, i: 0 }, lapTab: 'data',
  draf: { pra: {}, obs: {}, pas: {} }, upQ: []
};

// ============================================================================
// 2. KOMUNIKASI SERVER — REST API GAS (fetch POST text/plain, tanpa preflight CORS)
//    • 1 klik ≤ 1 perjalanan jaringan; pindah menu = 0 (seluruh data di memori)
//    • Aksi BACA & SERVER_BUSY diulang otomatis; aksi TULIS tidak pernah diulang di sini
//      (Outbox yang mengatur pengiriman ulang secara idempoten)
//    • Baca pada tik yang sama digabung menjadi 1 permintaan 'batch' (maks. 10)
//    • Token diperbarui diam-diam (sliding session) · nq → kuras antrean notifikasi
// ============================================================================
const CFG = window.SV_CONFIG || {};
const API_URL = String(CFG.GAS_URL || '').trim();
const BACA = { 'data.boot': 1, 'berkas.ambil': 1, 'sistem.log': 1, 'migrasi.pindai': 1, 'rahasia.status': 1, 'notif.pengaturan': 1, 'notif.antrean': 1, 'crm.list': 1, 'crm.interaksi': 1, 'blast.list': 1 };
/** Nama fungsi versi lama (google.script.run) → aksi REST — untuk antrean Outbox lama di perangkat. */
const AKSI_LAMA = { apiSimpanPra: 'skor.pra', apiSimpanObs: 'skor.obs', apiSimpanPasca: 'skor.pasca', apiUbahStatusJadwal: 'jadwal.status', apiStatusRtl: 'rtl.status', apiVerifikasiRtl: 'rtl.verifikasi', apiSimpanJadwal: 'jadwal.simpan', apiSimpanGuru: 'guru.simpan', apiSimpanSekolah: 'sekolah.simpan', apiHapusJadwal: 'jadwal.hapus' };
const Net = { lastMs: 0, versi: '', konfigurasi: !!API_URL };

let _prog = 0;
function prog(on) {
  const el = $('#topProg');
  _prog = Math.max(0, _prog + (on ? 1 : -1));
  if (_prog > 0) { el.classList.remove('done'); el.classList.add('on'); }
  else { el.classList.add('done'); el.classList.remove('on'); setTimeout(() => { if (!_prog) el.classList.remove('done'); }, 400); }
}
const jeda = ms => new Promise(r => setTimeout(r, ms));
const galatNet = (m, extra) => Object.assign(new Error(m), { net: true }, extra || {});

/** Kirim 1 permintaan HTTP. Ulang otomatis: aksi baca (jaringan) & SERVER_BUSY (semua aksi). */
async function kirimHttp(body, opsi = {}, coba = 0) {
  if (!API_URL) throw galatNet('URL backend belum diisi di js/config.js.', { konfigurasi: true });
  if (!navigator.onLine) throw galatNet('Perangkat sedang offline.');
  const baca = BACA[body.action] || body.action === 'batch';
  const ctrl = window.AbortController ? new AbortController() : null;
  const batas = setTimeout(() => ctrl && ctrl.abort(), opsi.batasMs || 45000);
  let r;
  try {
    const res = await fetch(API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // simple request: TANPA preflight
      body: JSON.stringify(body), redirect: 'follow', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined
    });
    clearTimeout(batas);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const t = await res.text();
    try { r = JSON.parse(t); } catch (e) { throw galatNet('Respons server bukan JSON. Periksa URL /exec dan akses deploy "Anyone".', { konfigurasi: true }); }
  } catch (e) {
    clearTimeout(batas);
    if (e.konfigurasi) throw e;
    if (baca && coba < 2) { await jeda(600 * (coba + 1)); return kirimHttp(body, opsi, coba + 1); }
    throw galatNet(e && e.name === 'AbortError' ? 'Server tidak merespons (batas waktu). Coba lagi.' : 'Tidak dapat terhubung ke server.');
  }
  if (r && !r.success && r.code === 'SERVER_BUSY' && coba < 3) { await jeda(700 * (coba + 1)); return kirimHttp(body, opsi, coba + 1); }
  return r;
}

/** Panggilan mentah: mengurus token baru, nq, statistik. Tidak melempar galat bisnis. */
async function panggil(action, payload, opsi = {}) {
  if (!opsi.silent) prog(true);
  try {
    const r = await kirimHttp({ action, token: S.token, payload: payload || {} }, opsi);
    if (!r) throw galatNet('Respons server kosong.');
    if (r.tokenBaru) perbaruiToken(r.tokenBaru, r.tokenExp);
    if (typeof r.ms === 'number') Net.lastMs = r.ms;
    if (r.v) Net.versi = r.v;
    if (r.nq > 0) kurasNotif();
    return r;
  } finally {
    if (!opsi.silent) prog(false);
  }
}
/** Kompatibel versi lama: run(aksi, ...args) → respons mentah {success, data, message}. */
function run(action, ...args) { return panggil(action, { args }); }

/** Panggil endpoint terautentikasi. silent=true → tanpa bilah progres. Melempar galat bisnis. */
async function api(fn, args = [], silent, opsi = {}) {
  const action = AKSI_LAMA[fn] || fn;
  const r = await panggil(action, Object.assign({ args }, opsi.payload || {}), Object.assign({ silent }, opsi));
  if (!r.success) {
    if (r.code === 'SESI') sesiHabis(r.message);
    throw Object.assign(new Error(r.message), { code: r.code });
  }
  return r;
}

/** Baca yang dipanggil pada tik yang sama → digabung jadi 1 'batch'. */
let _antreBaca = null;
function baca(action, args = []) {
  return new Promise((ok, gagal) => {
    if (!_antreBaca) { _antreBaca = []; setTimeout(kirimAntreBaca, 0); }
    _antreBaca.push({ action, args, ok, gagal });
  });
}
async function kirimAntreBaca() {
  const q = _antreBaca; _antreBaca = null;
  for (let i = 0; i < q.length; i += 10) {
    const paket = q.slice(i, i + 10);
    if (paket.length === 1) { const j = paket[0]; api(j.action, j.args, true).then(j.ok, j.gagal); continue; }
    try {
      const r = await panggil('batch', { calls: paket.map(j => ({ action: j.action, payload: { args: j.args } })) }, { silent: true });
      if (!r.success) throw Object.assign(new Error(r.message), { code: r.code });
      paket.forEach((j, k) => {
        const x = (r.data || [])[k] || {};
        if (x.success) j.ok(x);
        else { if (x.code === 'SESI') sesiHabis(x.message); j.gagal(Object.assign(new Error(x.message || 'Gagal memuat.'), { code: x.code })); }
      });
    } catch (e) { paket.forEach(j => j.gagal(e)); }
  }
}

function perbaruiToken(t, exp) {
  S.token = t;
  if (exp) S.exp = exp;
  if (lsGet(LS.TOKEN, null)) lsSet(LS.TOKEN, { token: S.token, exp: S.exp });
}

/** Antrean notifikasi WA/Email dikirim di latar (diam, debounce) setelah server melaporkan nq. */
const kurasNotif = debounce(() => { if (S.token) panggil('notif.kuras', { args: [] }, { silent: true }).catch(() => { }); }, 700);

/** Bangunkan mesin GAS & isi cache server selagi pengguna mengetik (maks. 1x / 4 menit). */
function hangatkan(lingkup) {
  if (!API_URL) return;
  try {
    const k = 'sv_warm_' + lingkup, t = Number(sessionStorage.getItem(k)) || 0;
    if (Date.now() - t < 240000) return;
    sessionStorage.setItem(k, String(Date.now()));
    fetch(API_URL + '?w=' + encodeURIComponent(lingkup), { mode: 'no-cors', credentials: 'omit' }).catch(() => { });
  } catch (e) { /* abaikan */ }
}

/** Terapkan hasil server (patch/hapus) ke state lokal. */
function terapkan(data) {
  if (!data) return;
  if (data.patch) Object.keys(data.patch).forEach(t => (data.patch[t] || []).forEach(rec => upsertLokal(t, rec, true)));
  if (data.hapus) Object.keys(data.hapus).forEach(t => (data.hapus[t] || []).forEach(id => hapusLokal(t, id, true)));
  if (data.pengaturan) S.db.pengaturan = data.pengaturan;
  if (data.me) S.db.me = Object.assign({}, S.db.me, data.me);
  reindex();
  simpanSnap();
  jadwalRender();
  if (data.ulangMuat) muatUlang(true);
}

function upsertLokal(t, rec, noIdx) {
  if (!S.db || !S.db[t]) return;
  const k = KEYS[t];
  const arr = S.db[t];
  const i = arr.findIndex(r => r[k] === rec[k]);
  if (i > -1) arr[i] = Object.assign({}, arr[i], rec); else arr.push(Object.assign({}, rec));
  if (!noIdx) reindex();
}
function hapusLokal(t, id, noIdx) {
  if (!S.db || !S.db[t]) return;
  const k = KEYS[t];
  S.db[t] = S.db[t].filter(r => r[k] !== id);
  if (!noIdx) reindex();
}

const simpanSnap = debounce(() => {
  if (!S.db || !S.db.me) return;
  if (!lsSet(LS.SNAP + S.db.me.id_user, S.db)) console.warn('Snapshot terlalu besar untuk localStorage.');
}, 800);

/** Sidik data (tanpa waktu server) — render ulang hanya bila benar-benar berubah. */
const sidik = d => { const s = JSON.stringify(Object.assign({}, d, { serverTime: '' })); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; };

/** Muat ulang seluruh data dari server (stale-while-revalidate). */
async function muatUlang(silent, paksa) {
  try {
    const r = await api('data.boot', [], silent, { payload: paksa ? { _fresh: true } : {} });
    S.sinkronTerakhir = Date.now();
    if (S.db && sidik(S.db) === sidik(r.data)) { if (!silent) toast('Data sudah terbaru.', 'ok'); return; }
    S.db = r.data;
    reindex();
    simpanSnap();
    isiFilterAwal();
    jadwalRender();
    if (!silent) toast('Data diperbarui.', 'ok');
  } catch (e) {
    if (!silent && !e.code) toast(e.net ? 'Offline — menampilkan data tersimpan di perangkat.' : e.message, e.net ? 'warn' : 'err');
  }
}

/** Segarkan diam saat tab kembali terlihat (>30 dtk) + polling adaptif (60/180 dtk, hanya bila terlihat). */
let _aktifTerakhir = Date.now();
['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { _aktifTerakhir = Date.now(); }, { passive: true }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.token && S.db && Date.now() - (S.sinkronTerakhir || 0) > 30000) muatUlang(true);
});
setInterval(() => {
  if (document.visibilityState !== 'visible' || !S.token || !S.db || !navigator.onLine) return;
  const batas = Date.now() - _aktifTerakhir > 120000 ? 180000 : 60000;
  if (Date.now() - (S.sinkronTerakhir || 0) >= batas) muatUlang(true);
}, 20000);

// ============================================================================
// 3. OUTBOX \u2014 antrean sinkron latar belakang (optimistic UI, idempoten)
// ============================================================================
const Outbox = {
  items: lsGet(LS.OUTBOX, []),
  busy: false,
  simpan() { lsSet(LS.OUTBOX, this.items); chipSync(); },
  /** key sama + belum terkirim \u2192 diganti (coalesce) agar hanya versi terbaru yang dikirim */
  push(key, fn, args, label) {
    const i = this.items.findIndex(x => x.key === key && !x.sending);
    if (i > -1 && this.items[i].args[0] && this.items[i].args[0].kunci && !(args[0] && args[0].kunci)) return; // jangan timpa aksi kunci dgn draf
    const it = { key, fn, args, label: label || '', ts: Date.now(), owner: S.db && S.db.me ? S.db.me.id_user : '' };
    if (i > -1) this.items[i] = it; else this.items.push(it);
    this.simpan();
    this.proses();
  },
  pending(prefix) { return this.items.some(x => x.key.indexOf(prefix) === 0); },
  async proses() {
    if (this.busy || !S.token) return;
    this.busy = true;
    chipSync();
    while (this.items.length) {
      const it = this.items[0];
      if (S.db && S.db.me && it.owner && it.owner !== S.db.me.id_user) { this.items.shift(); continue; }
      it.sending = true;
      try {
        const r = await api(it.fn, it.args, true);
        this.items.shift();
        this.simpan();
        terapkan(r.data);
        if (it.fn === 'skor.obs' || it.fn === 'skor.pra' || it.fn === 'skor.pasca') bersihDrafJikaKunci(it);
        if (r.message && it.label !== 'diam') toast(r.message, r.message.indexOf('gagal') > -1 ? 'warn' : 'ok');
      } catch (e) {
        it.sending = false;
        if (e.net) { this.simpan(); break; }                        // jaringan: coba lagi nanti
        if (e.code === 'SESI') { this.simpan(); break; }            // tunggu login ulang
        this.items.shift();                                         // galat bisnis: batalkan & pulihkan
        this.simpan();
        toast((it.label && it.label !== 'diam' ? it.label + ': ' : '') + e.message, 'err');
        muatUlang(true);
      }
    }
    this.busy = false;
    chipSync();
  }
};

function bersihDrafJikaKunci(it) {
  const p = it.args[0] || {};
  if (!p.kunci) return;
  const t = it.fn === 'skor.obs' ? 'obs' : it.fn === 'skor.pra' ? 'pra' : 'pas';
  delete S.draf[t][p.id_supervisi];
  lsDel(LS.DRAF + t + '_' + p.id_supervisi);
}

function chipSync() {
  const c = $('#netChip');
  if (!c) return;
  const n = Outbox.items.length + S.upQ.length;
  c.classList.remove('d-none', 'ok', 'lokal', 'kirim');
  if (!navigator.onLine && n) { c.classList.add('lokal'); c.innerHTML = `<i class="ti ti-cloud-off"></i><span>Tersimpan lokal (${n})</span>`; }
  else if (n) { c.classList.add('kirim'); c.innerHTML = `<span class="spinner-border spinner-border-sm" style="width:12px;height:12px;border-width:2px"></span><span>Menyinkron ${n}</span>`; }
  else { c.classList.add('ok'); c.innerHTML = `<i class="ti ti-cloud-check"></i><span class="d-none d-sm-inline">Tersinkron</span>`; }
  const ob = $('#obsSync');
  if (ob) {
    const pend = S.obs.id && (Outbox.pending('obs:' + S.obs.id) || S.upQ.some(u => u.id === S.obs.id));
    ob.className = 'sync-chip ' + (pend ? (navigator.onLine ? 'kirim' : 'lokal') : 'ok');
    ob.innerHTML = pend ? (navigator.onLine ? '<i class="ti ti-refresh"></i> Mengirim\u2026' : '<i class="ti ti-cloud-off"></i> Tersimpan lokal') : '<i class="ti ti-cloud-check"></i> Tersinkron';
  }
  const nb = $('#netBanner');
  if (nb) nb.classList.toggle('show', !navigator.onLine);
}

window.addEventListener('online', () => { chipSync(); Outbox.proses(); prosesUpQ(); });
window.addEventListener('offline', chipSync);
setInterval(() => { if (Outbox.items.length) Outbox.proses(); if (S.upQ.length) prosesUpQ(); }, 15000);

// ============================================================================
// 4. INDEKS DATA & PERHITUNGAN (cermin mesin skor server untuk pratinjau)
// ============================================================================
function reindex() {
  const d = S.db;
  if (!d) return;
  const map = (arr, k) => { const m = {}; (arr || []).forEach(r => { m[r[k]] = r; }); return m; };
  S.idx = {
    sekolah: map(d.sekolah, 'id_sekolah'), guru: map(d.guru, 'id_guru'), jadwal: map(d.jadwal, 'id_supervisi'),
    pra: map(d.pra, 'id_supervisi'), obs: map(d.obs, 'id_supervisi'), pasca: map(d.pasca, 'id_supervisi'),
    rekap: map(d.rekap, 'id_supervisi'), pengawas: map(d.pengawas, 'id_user'), ind: map(d.indikator, 'kode'),
    indTahap: { PRA: [], OBS: [], PAS: [] }
  };
  (d.indikator || []).slice().sort((a, b) => (a.kode < b.kode ? -1 : 1)).forEach(i => { (S.idx.indTahap[i.tahap] || []).push(i); });
}

const valSkor = v => { const n = Number(v); return n >= 1 && n <= 4 && Math.round(n) === n ? n : null; };
function tahap(rec, prefix, n) { let t = 0, k = 0; for (let i = 1; i <= n; i++) { const v = valSkor(rec && rec[prefix + p2(i)]); if (v) { t += v; k++; } } return { t, k }; }
const nilaiPra = r => r2(tahap(r, 'pra_', 6).t / 24 * 100);
const nilaiObs = r => r2(tahap(r, 'obs_', 12).t / 48 * 100);
const nilaiPas = r => { const h = tahap(r, 'pas_', 5); return r2(h.t / (valSkor(r && r.pas_05) ? 20 : 16) * 100); };
function bobot() { const s = S.db.pengaturan || {}; const b = [Number(s.bobot_pra) || 20, Number(s.bobot_obs) || 60, Number(s.bobot_pasca) || 20]; const t = b[0] + b[1] + b[2]; return b.map(x => x / t); }
const nilaiAkhir = (a, b, c) => { const w = bobot(); return r2(a * w[0] + b * w[1] + c * w[2]); };
function predikat(n) { n = r2(n); return n >= 91 ? 'Amat Baik' : n >= 76 ? 'Baik' : n >= 61 ? 'Cukup' : 'Perlu Pembinaan Intensif'; }
const REKOM = { 'Amat Baik': 'Guru model / narasumber KKG Kecamatan', 'Baik': 'Penguatan berkala pada indikator tertentu', 'Cukup': 'Pendampingan terarah kepala sekolah dan pengawas', 'Perlu Pembinaan Intensif': 'Prioritas pembinaan klinis oleh pengawas' };

/** Info lengkap satu supervisi. */
function sup(id) {
  const j = S.idx.jadwal[id];
  if (!j) return null;
  const pra = S.idx.pra[id] || null, obs = S.idx.obs[id] || null, pas = S.idx.pasca[id] || null, rk = S.idx.rekap[id] || null;
  return {
    j, pra, obs, pas, rk, s: S.idx.sekolah[j.id_sekolah] || { nama_sekolah: '(sekolah)' }, g: S.idx.guru[j.id_guru] || { nama_guru: '(guru)' },
    pw: S.idx.pengawas[j.id_pengawas] || { nama: '-' }
  };
}
const singkatSekolah = n => String(n || '').replace(/^SD\s*Negeri\s*/i, 'SDN ').replace(/^Sekolah Dasar\s*/i, 'SD ');
function parseCatatan(t) { const o = { per: {}, umum: '' }; String(t || '').split('\n').forEach(l => { const m = l.match(/^(OBS-\d{2}|UMUM):\s?(.*)$/); if (m) { if (m[1] === 'UMUM') o.umum = m[2]; else o.per[m[1]] = m[2]; } else if (l.trim()) o.umum += (o.umum ? ' ' : '') + l.trim(); }); return o; }

const peran = () => (S.db && S.db.me ? S.db.me.peran : '');
const isStaf = () => ['admin', 'pengawas'].indexOf(peran()) > -1;
const can = p => ({
  master: ['admin', 'pengawas'], jadwal: ['admin', 'pengawas'], skor: ['pengawas'], pengguna: ['admin'],
  agregat: ['admin', 'pengawas'], unggahPerangkat: ['guru', 'pengawas'], unggahRtl: ['guru', 'pengawas'], verifikasi: ['pengawas']
}[p] || []).indexOf(peran()) > -1;

// ============================================================================
// 5. UI DASAR: toast, modal, konfirmasi, tombol sibuk, tema
// ============================================================================
function toast(msg, type = 'ok', ms = 3600) {
  const ic = { ok: 'ti-circle-check tx-hijau', err: 'ti-alert-circle tx-merah', warn: 'ti-alert-triangle tx-kuning', info: 'ti-info-circle tx-biru' }[type] || 'ti-info-circle';
  const el = document.createElement('div');
  el.className = 'toast-sv';
  el.setAttribute('role', type === 'err' ? 'alert' : 'status');
  el.innerHTML = `<i class="ti ${ic} ic"></i><div class="fs-sm flex-grow-1">${esc(msg)}</div><button class="btn-close btn-sm" aria-label="Tutup"></button>`;
  $('#toastWrap').appendChild(el);
  const tutup = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  el.querySelector('.btn-close').onclick = tutup;
  setTimeout(tutup, type === 'err' ? ms + 2400 : ms);
}

let _mdl = null;
function modal({ title, body, foot = '', size = '', onShown }) {
  $('#mdlTitle').innerHTML = title;
  $('#mdlBody').innerHTML = body;
  $('#mdlFoot').innerHTML = foot;
  $('#mdlFoot').classList.toggle('d-none', !foot);
  $('#mdlDialog').className = 'modal-dialog modal-dialog-centered modal-dialog-scrollable sheet' + (size ? ' modal-' + size : '');
  _mdl = _mdl || new bootstrap.Modal('#mdl');
  if (onShown) $('#mdl').addEventListener('shown.bs.modal', onShown, { once: true });
  _mdl.show();
  return $('#mdl');
}
const tutupModal = () => _mdl && _mdl.hide();

let _konf = null;
function konfirmasi({ judul = 'Konfirmasi', isi = '', ok = 'Ya, Lanjutkan', bahaya = false, ikon = 'ti-alert-triangle' }) {
  return new Promise(res => {
    $('#konfJudul').textContent = judul;
    $('#konfIsi').innerHTML = isi;
    $('#konfIc').className = (bahaya ? 'ic-merah' : 'ic-biru') + ' mx-auto mb-3 d-grid';
    $('#konfIc').innerHTML = `<i class="ti ${ikon}"></i>`;
    const b = $('#konfOk');
    b.textContent = ok;
    b.className = 'btn ' + (bahaya ? 'btn-danger' : 'btn-primary');
    _konf = _konf || new bootstrap.Modal('#mdlKonf');
    let jawab = false;
    b.onclick = () => { jawab = true; _konf.hide(); };
    $('#mdlKonf').addEventListener('hidden.bs.modal', () => res(jawab), { once: true });
    _konf.show();
  });
}

function sibuk(btn, on, teks) {
  if (!btn) return;
  if (on) { btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner-border" role="status"></span> ${esc(teks || 'Memproses\u2026')}`; }
  else { btn.disabled = false; if (btn.dataset.html) btn.innerHTML = btn.dataset.html; }
}

function terapkanTema(t) {
  document.documentElement.setAttribute('data-bs-theme', t);
  lsSet(LS.TEMA, t);
  try { localStorage.setItem(LS.TEMA, t); } catch (e) { /* abaikan */ }
  $('#icTema').className = 'ti ' + (t === 'dark' ? 'ti-sun' : 'ti-moon');
  $('#txTema').textContent = t === 'dark' ? 'Mode Terang' : 'Mode Gelap';
  if (window.Chart) {
    Chart.defaults.color = t === 'dark' ? '#96A3BB' : '#6B7280';
    Chart.defaults.borderColor = t === 'dark' ? 'rgba(150,163,187,.15)' : 'rgba(107,114,128,.12)';
  }
}
const temaAktif = () => document.documentElement.getAttribute('data-bs-theme') || 'light';

// ============================================================================
// 6. NAVIGASI SPA & SHELL
// ============================================================================
const MENU_DEF = {
  dashboard: { t: 'Dashboard', i: 'ti-layout-dashboard' }, sekolah: { t: 'Sekolah Binaan', i: 'ti-school' },
  guru: { t: 'Data Guru', i: 'ti-users' }, jadwal: { t: 'Jadwal Supervisi', i: 'ti-calendar-event' },
  pra: { t: 'Pra-Observasi', i: 'ti-clipboard-text' }, observasi: { t: 'Observasi Kelas', i: 'ti-eye' },
  pasca: { t: 'Pasca-Observasi & RTL', i: 'ti-checklist' }, rtl: { t: 'Pemantauan RTL', i: 'ti-target-arrow' },
  laporan: { t: 'Pusat Laporan', i: 'ti-file-analytics' }, pengguna: { t: 'Pengguna', i: 'ti-user-cog' },
  pengaturan: { t: 'Pengaturan', i: 'ti-settings' }, detail: { t: 'Detail Supervisi', i: 'ti-file-description' },
  profil: { t: 'Profil & Keamanan', i: 'ti-user-circle' }, crm: { t: 'Notifikasi & CRM', i: 'ti-brand-whatsapp' }
};
const MENU = {
  admin: ['dashboard', 'sekolah', 'guru', 'jadwal', 'rtl', 'laporan', 'pengguna', 'crm', 'pengaturan'],
  pengawas: ['dashboard', 'sekolah', 'guru', 'jadwal', 'pra', 'observasi', 'pasca', 'rtl', 'laporan'],
  kepsek: ['dashboard', 'guru', 'jadwal', 'pra', 'rtl', 'laporan'],
  guru: ['dashboard', 'jadwal', 'pra', 'rtl', 'laporan']
};
const BOTTOM = {
  admin: ['dashboard', 'jadwal', 'rtl', 'laporan'], pengawas: ['dashboard', 'jadwal', 'observasi', 'laporan'],
  kepsek: ['dashboard', 'jadwal', 'rtl', 'laporan'], guru: ['dashboard', 'jadwal', 'pra', 'rtl']
};
function judulMenu(v) {
  const p = peran();
  if (p === 'guru') return { jadwal: 'Jadwal Saya', pra: 'Perangkat Ajar', rtl: 'RTL Saya', laporan: 'Hasil & Berita Acara' }[v] || MENU_DEF[v].t;
  if (p === 'kepsek') return { pra: 'Perangkat Ajar', sekolah: 'Sekolah' }[v] || MENU_DEF[v].t;
  return MENU_DEF[v].t;
}
const BOTTOM_LBL = { dashboard: 'Beranda', jadwal: 'Jadwal', observasi: 'Observasi', laporan: 'Laporan', rtl: 'RTL', pra: 'Perangkat' };

function renderShell() {
  const me = S.db.me;
  const menu = MENU[me.peran] || [];
  const hitung = hitungBadge();
  $('#sideNav').innerHTML = menu.map(v => `<li><a href="javascript:void(0)" data-nav="${v}" class="${S.view === v ? 'active' : ''}"><i class="ti ${MENU_DEF[v].i}"></i><span>${esc(judulMenu(v))}</span>${hitung[v] ? `<span class="count">${hitung[v]}</span>` : ''}</a></li>`).join('');
  $('#bottomNav').innerHTML = (BOTTOM[me.peran] || []).map(v => `<a href="javascript:void(0)" data-nav="${v}" class="${S.view === v ? 'active' : ''}"><i class="ti ${MENU_DEF[v].i}"></i>${BOTTOM_LBL[v]}</a>`).join('') +
    `<a href="javascript:void(0)" data-act="menu"><i class="ti ti-menu-2"></i>Menu</a>`;
  $('#userName').textContent = me.nama;
  $('#userRole').textContent = me.label_peran;
  $('#userAvatar').textContent = inisial(me.nama);
  document.body.dataset.peran = me.peran;
  $$('.only-staff').forEach(e => e.classList.toggle('d-none', !isStaf()));
  $$('.only-admin').forEach(e => e.classList.toggle('d-none', me.peran !== 'admin'));
  $$('.can-edit-master').forEach(e => e.classList.toggle('d-none', !can('master')));
  $$('.can-jadwal').forEach(e => e.classList.toggle('d-none', !can('jadwal')));
  renderNotif();
}

function hitungBadge() {
  const o = {};
  if (!S.db) return o;
  const p = peran();
  if (p === 'pengawas') {
    o.observasi = S.db.jadwal.filter(j => j.status_kunjungan === 'Observasi').length || '';
    o.pasca = S.db.jadwal.filter(j => j.status_kunjungan === 'Pasca-Observasi').length || '';
    o.rtl = S.db.pasca.filter(x => x.status_rtl === 'Menunggu Verifikasi').length || '';
  }
  if (p === 'guru') o.rtl = S.db.pasca.filter(x => x.status_rtl && x.status_rtl !== 'Selesai' && (S.idx.jadwal[x.id_supervisi] || {}).status_kunjungan === 'Selesai').length || '';
  return o;
}

const RENDER = {};
function go(v, opts = {}) {
  if (!S.db) return;
  const boleh = (MENU[peran()] || []).concat(['detail', 'profil']);
  if (boleh.indexOf(v) < 0) v = 'dashboard';
  if (S.view !== v && !opts.noHist) S.prev.push(S.view);
  if (S.prev.length > 20) S.prev.shift();
  S.view = v;
  if (opts.id) S.sel[v] = opts.id;
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'v-' + v));
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === v));
  $('#pageTitle').textContent = judulMenu(v);
  if (v !== 'detail' && v !== 'profil') lsSet(LS.VIEW, v);
  tutupSidebar();
  render();
  window.scrollTo(0, 0);
}
function kembali() { const v = S.prev.pop(); go(v || 'dashboard', { noHist: true }); }

/** Render tampilan aktif (dipanggil setelah data berubah) \u2014 dijadwalkan ke frame berikut. */
let _rq = 0, _tundaRender = false;
/** Hindari render ulang saat pengguna sedang mengetik (fokus tidak hilang). */
function jadwalRender() {
  cancelAnimationFrame(_rq);
  _rq = requestAnimationFrame(() => {
    if (!S.db) return;
    renderShell();
    if (S.view === 'observasi' && S.obs.id) { chipSync(); renderObsFoto(); return; }
    const ae = document.activeElement;
    if (ae && $('#content').contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && !/^(q|f)[A-Z]/.test(ae.id || '')) { _tundaRender = true; return; }
    render();
  });
}
function render() {
  const fn = RENDER[S.view];
  try { if (fn) fn(); } catch (e) { console.error(e); toast('Gagal menampilkan halaman: ' + e.message, 'err'); }
}

function bukaSidebar() { $('#sidebar').classList.add('open'); $('#sideBackdrop').classList.add('show'); }
function tutupSidebar() { $('#sidebar').classList.remove('open'); $('#sideBackdrop').classList.remove('show'); }
function toggleSidebar() {
  if (window.innerWidth >= 1024) document.body.classList.toggle('sidebar-collapsed');
  else ($('#sidebar').classList.contains('open') ? tutupSidebar() : bukaSidebar());
}

// ============================================================================
// 7. LOGIN, SESI, STARTUP
// ============================================================================
async function login(e) {
  e.preventDefault();
  const u = $('#lgUser').value.trim(), p = $('#lgPass').value;
  const err = $('#lgErr');
  err.classList.add('d-none');
  if (!u || !p) { err.textContent = 'Username dan kata sandi wajib diisi.'; err.classList.remove('d-none'); return; }
  const btn = $('#btnLogin');
  sibuk(btn, true, 'Memverifikasi\u2026');
  try {
    const r = await run('auth.login', u, p);
    if (!r || !r.success) throw new Error(r ? r.message : 'Gagal masuk.');
    S.token = r.data.token;
    S.exp = r.data.exp;
    if ($('#lgIngat').checked) lsSet(LS.TOKEN, { token: S.token, exp: S.exp }); else lsDel(LS.TOKEN);
    S.db = r.data.data;
    if (Outbox.items.length && Outbox.items[0].owner && Outbox.items[0].owner !== S.db.me.id_user) { Outbox.items = []; Outbox.simpan(); }
    reindex();
    simpanSnap();
    $('#lgPass').value = '';
    masukApp(r.message);
  } catch (ex) {
    err.textContent = ex.message;
    err.classList.remove('d-none');
  } finally {
    sibuk(btn, false);
  }
}

function masukApp(pesan) {
  $('#view-login').classList.remove('show');
  $('#view-app').classList.add('show');
  isiFilterAwal();
  renderShell();
  const hashV = (location.hash.match(/^#(\w+)/) || [])[1];
  const last = hashV || lsGet(LS.VIEW, 'dashboard');
  go((MENU[peran()] || []).indexOf(last) > -1 ? last : 'dashboard', { noHist: true });
  if (hashV) try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* abaikan */ }
  S.sinkronTerakhir = S.sinkronTerakhir || Date.now();
  if (peran() === 'admin') setTimeout(() => { if (window.requestIdleCallback) requestIdleCallback(() => muatCrm(), { timeout: 4000 }); }, 2500);
  sembunyiSplash();
  if (pesan) toast(pesan, 'ok');
  Outbox.proses();
}

function tampilLogin(pesan) {
  hangatkan('login');      // bangunkan server selagi pengguna mengetik
  $('#cfgWarn').classList.toggle('d-none', !!API_URL);
  $('#view-app').classList.remove('show');
  $('#view-login').classList.add('show');
  sembunyiSplash();
  if (pesan) { $('#lgErr').textContent = pesan; $('#lgErr').classList.remove('d-none'); }
  setTimeout(() => $('#lgUser').focus(), 50);
}

function sesiHabis(pesan) {
  S.token = null;
  lsDel(LS.TOKEN);
  tampilLogin(pesan || 'Sesi berakhir. Silakan masuk kembali.');
}

async function keluar() {
  const ada = Outbox.items.length;
  const ok = await konfirmasi({ judul: 'Keluar dari aplikasi?', isi: ada ? `<b>${ada} perubahan belum tersinkron</b> dan akan tetap tersimpan di perangkat ini.` : 'Anda perlu masuk kembali untuk menggunakan aplikasi.', ok: 'Keluar', ikon: 'ti-logout' });
  if (!ok) return;
  panggil('auth.logout', { args: [] }, { silent: true }).catch(() => { });
  S.crm = { kontak: [], blast: [], antrean: null, set: null, rahasia: null, t: 0, tab: 'kontak', sel: {}, muat: null };
  try { Object.keys(sessionStorage).forEach(k => { if (k.indexOf('sv_') === 0) sessionStorage.removeItem(k); }); } catch (e) { /* abaikan */ }
  if (S.db && S.db.me) lsDel(LS.SNAP + S.db.me.id_user);
  S.token = null; S.db = null;
  lsDel(LS.TOKEN);
  Object.values(S.charts).forEach(c => c && c.destroy());
  S.charts = {};
  tampilLogin();
}

function sembunyiSplash() { const s = $('#splash'); if (!s) return; s.classList.add('hide'); setTimeout(() => s.remove(), 300); }

function init() {
  $$('.thn').forEach(e => { e.textContent = new Date().getFullYear(); });
  terapkanTema(temaAktif());
  if (window.Chart) { Chart.defaults.font.family = 'Inter, system-ui, sans-serif'; Chart.defaults.font.size = 12; Chart.defaults.plugins.legend.labels.usePointStyle = true; }
  pasangEvent();
  initPwa();
  hangatkan('app');
  $$('.app-ver').forEach(e => { e.textContent = VERSI_APP; });
  const tok = lsGet(LS.TOKEN, null);
  if (tok && tok.token && tok.exp > Date.now()) {
    S.token = tok.token; S.exp = tok.exp;
    const uidTok = (() => { try { return JSON.parse(atob(tok.token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).uid; } catch (e) { return ''; } })();
    const snap = uidTok ? lsGet(LS.SNAP + uidTok, null) : null;
    if (snap && snap.me) {
      S.db = snap; reindex(); masukApp();       // tampil instan dari snapshot
      muatUlang(true);                           // segarkan di latar belakang
    } else {
      api('data.boot', []).then(r => { S.db = r.data; S.sinkronTerakhir = Date.now(); reindex(); simpanSnap(); masukApp(); })
        .catch(e => { if (e.code !== 'SESI') tampilLogin(e.message); });
    }
  } else {
    tampilLogin();
  }
  muatDrafLokal();
  chipSync();
}

function muatDrafLokal() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const m = k && k.match(/^sv_draf_(pra|obs|pas)_(.+)$/);
      if (m) S.draf[m[1]][m[2]] = lsGet(k, null);
    }
  } catch (e) { /* abaikan */ }
}
function simpanDraf(t, id) { S.draf[t][id].ts = Date.now(); lsSet(LS.DRAF + t + '_' + id, S.draf[t][id]); }

// ============================================================================
// 8. EVENT GLOBAL (delegasi \u2014 tanpa onclick inline)
// ============================================================================
function pasangEvent() {
  $('#frmLogin').addEventListener('submit', login);
  $('#btnEye').onclick = () => { const i = $('#lgPass'); i.type = i.type === 'password' ? 'text' : 'password'; $('#btnEye i').className = 'ti ' + (i.type === 'password' ? 'ti-eye' : 'ti-eye-off'); };
  $('#btnMenu').onclick = toggleSidebar;
  $('#sideBackdrop').onclick = tutupSidebar;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { tutupSidebar(); $('#searchPop').classList.remove('show'); }
    if (S.view === 'observasi' && S.obs.id && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      if (e.key === 'ArrowRight') obsPindah(1);
      if (e.key === 'ArrowLeft') obsPindah(-1);
      if (/^[1-4]$/.test(e.key)) obsSkor(Number(e.key));
    }
  });
  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]');
    if (nav) { e.preventDefault(); go(nav.dataset.nav, nav.dataset.id ? { id: nav.dataset.id } : {}); return; }
    const a = e.target.closest('[data-act]');
    if (a && !a.disabled) {
      const fn = ACT[a.dataset.act];
      if (fn) { e.preventDefault(); fn(a, e); }
      return;
    }
    if (!e.target.closest('.search')) $('#searchPop').classList.remove('show');
  });
  $('#gSearch').addEventListener('input', debounce(cariGlobal, 200));
  $('#gSearch').addEventListener('focus', cariGlobal);
  // Filter: semua input/select dengan id berawalan f atau q memicu render instan (lokal, tanpa server)
  $('#content').addEventListener('focusout', () => {
    if (!_tundaRender) return;
    setTimeout(() => { const ae = document.activeElement; if (!(ae && $('#content').contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) { _tundaRender = false; render(); } }, 60);
  });
  $('#content').addEventListener('input', e => {
    const id = e.target.id || '';
    if (/^(q|f)[A-Z]/.test(id)) { S.f[id] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; S.pg[S.view] = 1; renderDebounced(); }
  });
  $$('[data-jv]').forEach(b => b.onclick = () => { S.jv = b.dataset.jv; $$('[data-jv]').forEach(x => x.classList.toggle('on', x === b)); render(); });
  $$('[data-lt]').forEach(b => b.onclick = () => { S.lapTab = b.dataset.lt; $$('[data-lt]').forEach(x => x.classList.toggle('on', x === b)); render(); });
  $('#frmSet').addEventListener('submit', simpanPengaturan);
  $('#frmSandi').addEventListener('submit', gantiSandi);
  $('#frmProfil').addEventListener('submit', simpanProfil);
  $('#filePicker').addEventListener('change', e => { const f = e.target.files; if (_pickCb && f && f.length) _pickCb(Array.from(f)); e.target.value = ''; });
  window.addEventListener('resize', debounce(() => { if (S.view === 'dashboard') Object.values(S.charts).forEach(c => c && c.resize()); }, 200));
}
const renderDebounced = debounce(render, 120);

let _pickCb = null;
function pilihBerkas(accept, multiple, cb, capture) {
  const fp = $('#filePicker');
  fp.accept = accept || '';
  fp.multiple = !!multiple;
  if (capture) fp.setAttribute('capture', 'environment'); else fp.removeAttribute('capture');
  _pickCb = cb;
  fp.click();
}

// Peta aksi tombol [data-act]
const ACT = {
  tema: () => { terapkanTema(temaAktif() === 'dark' ? 'light' : 'dark'); if (S.db) render(); },
  keluar: keluar,
  menu: bukaSidebar,
  muatUlang: () => muatUlang(false),
  kembali: kembali,
  lupa: () => modal({ title: 'Lupa Kata Sandi', body: '<p>Demi keamanan, kata sandi hanya dapat direset oleh <b>Admin Kecamatan</b> melalui menu Pengguna \u2192 Reset Sandi.</p><p class="mb-0 text-muted fs-sm">Hubungi Admin Kecamatan Sepatan Timur dengan menyebutkan username/NIP Anda.</p>', foot: '<button class="btn btn-primary" data-bs-dismiss="modal">Mengerti</button>', size: 'sm' }),
  detail: a => go('detail', { id: a.dataset.id }),
  calPrev: () => { S.cal.m--; if (S.cal.m < 0) { S.cal.m = 11; S.cal.y--; } render(); },
  calNext: () => { S.cal.m++; if (S.cal.m > 11) { S.cal.m = 0; S.cal.y++; } render(); },
  calToday: () => { const d = new Date(); S.cal = { y: d.getFullYear(), m: d.getMonth() }; render(); },
  page: a => { S.pg[a.dataset.k] = Number(a.dataset.p); render(); },
  sort: a => { const s = S.sort.lap; if (s.k === a.dataset.k) s.d *= -1; else { s.k = a.dataset.k; s.d = 1; } render(); }
};

// ============================================================================
// 9. KOMPONEN: PAGINASI, PENCARIAN GLOBAL, NOTIFIKASI
// ============================================================================
function halaman(list, key, per = 10) {
  const total = list.length, maks = Math.max(1, Math.ceil(total / per));
  let p = Math.min(Math.max(1, S.pg[key] || 1), maks);
  S.pg[key] = p;
  return { rows: list.slice((p - 1) * per, p * per), p, maks, total, per };
}
function pager(el, h, key) {
  if (!el) return;
  if (h.total <= h.per) { el.innerHTML = h.total ? `<span>${h.total} data</span>` : ''; return; }
  const btn = (p, t, dis, on) => `<button class="btn btn-sm ${on ? 'btn-primary' : 'btn-light-soft'}" data-act="page" data-k="${key}" data-p="${p}" ${dis ? 'disabled' : ''}>${t}</button>`;
  let nums = '';
  const awal = Math.max(1, h.p - 2), akhir = Math.min(h.maks, awal + 4);
  for (let i = awal; i <= akhir; i++) nums += btn(i, i, false, i === h.p);
  el.innerHTML = `<span>Menampilkan ${(h.p - 1) * h.per + 1}\u2013${Math.min(h.p * h.per, h.total)} dari ${h.total}</span>
    <div class="d-flex gap-1">${btn(h.p - 1, '<i class="ti ti-chevron-left"></i>', h.p <= 1)}${nums}${btn(h.p + 1, '<i class="ti ti-chevron-right"></i>', h.p >= h.maks)}</div>`;
}

function cariGlobal() {
  const q = $('#gSearch').value.trim().toLowerCase();
  const pop = $('#searchPop');
  if (!S.db || q.length < 2) { pop.classList.remove('show'); return; }
  const hasil = [];
  S.db.guru.forEach(g => { if ((g.nama_guru + ' ' + g.nip).toLowerCase().indexOf(q) > -1) hasil.push({ ic: 'ti-user', w: 'biru', t: g.nama_guru, s: singkatSekolah((S.idx.sekolah[g.id_sekolah] || {}).nama_sekolah), go: () => { S.f.qGuru = g.nama_guru; $('#qGuru').value = g.nama_guru; go(peran() === 'guru' ? 'dashboard' : 'guru'); } }); });
  S.db.sekolah.forEach(s => { if ((s.nama_sekolah + ' ' + s.npsn + ' ' + s.nama_kepsek).toLowerCase().indexOf(q) > -1) hasil.push({ ic: 'ti-school', w: 'hijau', t: s.nama_sekolah, s: 'NPSN ' + s.npsn + ' \u00B7 ' + s.gugus, go: () => { S.f.qSekolah = s.nama_sekolah; $('#qSekolah').value = s.nama_sekolah; go(can('master') ? 'sekolah' : 'guru'); } }); });
  S.db.jadwal.forEach(j => { const x = sup(j.id_supervisi); if ((x.g.nama_guru + ' ' + j.mata_pelajaran + ' ' + j.topik_materi + ' ' + x.s.nama_sekolah).toLowerCase().indexOf(q) > -1) hasil.push({ ic: 'ti-calendar-event', w: WARNA_STATUS[j.status_kunjungan], t: x.g.nama_guru + ' \u2014 ' + j.mata_pelajaran, s: tgl(j.tanggal_rencana) + ' \u00B7 ' + j.status_kunjungan, go: () => go('detail', { id: j.id_supervisi }) }); });
  S._cari = hasil.slice(0, 10);
  pop.innerHTML = S._cari.length ? S._cari.map((h, i) => `<div class="it" data-i="${i}"><span class="ic-${h.w} d-grid" style="width:34px;height:34px;border-radius:9px;place-items:center"><i class="ti ${h.ic}"></i></span><div class="min-w-0"><div class="fw-600 truncate">${esc(h.t)}</div><div class="fs-xs text-muted truncate">${esc(h.s)}</div></div></div>`).join('') : '<div class="p-3 text-muted fs-sm">Tidak ada hasil.</div>';
  pop.classList.add('show');
  $$('.it', pop).forEach(el => el.onclick = () => { pop.classList.remove('show'); $('#gSearch').value = ''; S._cari[el.dataset.i].go(); });
}

/** Daftar pengingat (dipakai Papan Pengingat & lonceng notifikasi). */
function daftarPengingat() {
  if (!S.db) return [];
  const out = [];
  const p = peran();
  const hari = hariIni();
  S.db.jadwal.forEach(j => {
    if (['Selesai', 'Ditunda'].indexOf(j.status_kunjungan) > -1) return;
    const x = sup(j.id_supervisi);
    const dd = selisihHari(j.tanggal_rencana);
    if (dd >= 0 && dd <= 14) out.push({ urut: dd, ic: 'ti-speakerphone', w: 'biru', t: `${j.status_kunjungan === 'Observasi' ? 'Observasi' : 'Supervisi'} ${j.kelas} \u2014 ${singkatSekolah(x.s.nama_sekolah)}${p !== 'guru' ? ', ' + x.g.nama_guru : ''}`, s: tgl(j.tanggal_rencana) + ' ' + jam(j.tanggal_rencana) + (dd === 0 ? ' \u00B7 Hari ini' : dd === 1 ? ' \u00B7 Besok' : ' \u00B7 ' + dd + ' hari lagi'), sw: dd <= 1 ? 'merah' : 'biru', id: j.id_supervisi });
    const perangkat = parseArr((x.pra || {}).link_modul_ajar);
    if (!perangkat.length && dd >= 0 && dd <= 1 && ['Terjadwal', 'Pra-Observasi'].indexOf(j.status_kunjungan) > -1) {
      out.push({ urut: -1, ic: 'ti-file-alert', w: 'merah', t: `Perangkat ajar belum diunggah \u2014 ${x.g.nama_guru}`, s: 'Pra-Observasi \u00B7 batas H-1', sw: 'merah', id: j.id_supervisi, nav: 'pra' });
    }
  });
  S.db.pasca.forEach(ps => {
    const j = S.idx.jadwal[ps.id_supervisi];
    if (!j || j.status_kunjungan !== 'Selesai' || ps.status_rtl === 'Selesai') return;
    const x = sup(j.id_supervisi);
    const dd = ps.tenggat_rtl ? selisihHari(ps.tenggat_rtl) : 99;
    if (ps.status_rtl === 'Menunggu Verifikasi' && p === 'pengawas') out.push({ urut: -2, ic: 'ti-checks', w: 'kuning', t: `Verifikasi bukti RTL \u2014 ${x.g.nama_guru}`, s: 'Menunggu Verifikasi', sw: 'kuning', id: j.id_supervisi, nav: 'rtl' });
    else if (dd <= 7) out.push({ urut: dd, ic: 'ti-clock-exclamation', w: dd < 0 ? 'merah' : 'kuning', t: `Tenggat RTL ${p === 'guru' ? 'Anda' : x.g.nama_guru}${dd < 0 ? ' terlewat ' + (-dd) + ' hari' : dd === 0 ? ' hari ini' : ' \u2014 ' + dd + ' hari lagi'}`, s: dd < 0 ? 'Lewat tenggat' : 'Prioritas Tinggi', sw: dd < 0 ? 'merah' : 'kuning', id: j.id_supervisi, nav: 'rtl' });
  });
  void hari;
  return out.sort((a, b) => a.urut - b.urut);
}

function renderNotif() {
  const list = daftarPengingat();
  const dot = $('#notifDot');
  dot.textContent = list.length > 9 ? '9+' : list.length;
  dot.classList.toggle('d-none', !list.length);
  $('#notifList').innerHTML = `<div class="px-2 pt-1 pb-2 fw-600 font-head">Notifikasi</div>` + (list.length ? list.slice(0, 12).map(remItem).join('') : empty('ti-bell-off', 'Tidak ada pengingat.'));
}
const remItem = r => `<div class="rem" ${r.nav ? `data-nav="${r.nav}" data-id="${r.id}"` : `data-act="detail" data-id="${r.id}"`}><span class="ic ic-${r.w}"><i class="ti ${r.ic}"></i></span><div class="min-w-0"><div class="t">${esc(r.t)}</div><div class="s tx-${r.sw}">${esc(r.s)}</div></div></div>`;

// ============================================================================
// 10. FILTER BERSAMA (tahun ajaran, semester, gugus, sekolah)
// ============================================================================
function opsiTA() {
  const set = {};
  S.db.jadwal.forEach(j => { if (j.tahun_ajaran) set[j.tahun_ajaran] = true; });
  set[S.db.pengaturan.tahun_ajaran_aktif] = true;
  return Object.keys(set).sort().reverse();
}
function opsiGugus() { const s = {}; S.db.sekolah.forEach(x => { if (x.gugus) s[x.gugus] = true; }); return Object.keys(s).sort(); }
function isiSelect(id, opsi, semua, nilai) {
  const el = $('#' + id);
  if (!el) return;
  el.innerHTML = (semua ? `<option value="">${esc(semua)}</option>` : '') + opsi.map(o => typeof o === 'string' ? `<option>${esc(o)}</option>` : `<option value="${esc(o.v)}">${esc(o.t)}</option>`).join('');
  if (nilai !== undefined) el.value = nilai;
}
function isiFilterAwal() {
  const ta = S.db.pengaturan.tahun_ajaran_aktif;
  S.f.fTA = S.f.fTA || ta;
  S.f.fSem = S.f.fSem === undefined ? S.db.pengaturan.semester_aktif : S.f.fSem;
  S.f.fLapTA = S.f.fLapTA === undefined ? ta : S.f.fLapTA;
  const tas = opsiTA();
  isiSelect('fTA', tas, 'Semua Tahun Ajaran', S.f.fTA);
  $('#fSem').value = S.f.fSem;
  isiSelect('fLapTA', tas, 'Semua Tahun Ajaran', S.f.fLapTA);
  const gug = opsiGugus();
  ['fGugus', 'fLapGugus', 'fSekGugus'].forEach(id => isiSelect(id, gug, 'Semua Gugus', S.f[id] || ''));
  const skl = S.db.sekolah.slice().sort((a, b) => a.nama_sekolah.localeCompare(b.nama_sekolah)).map(s => ({ v: s.id_sekolah, t: singkatSekolah(s.nama_sekolah) }));
  ['fSekolah', 'fLapSekolah', 'fRtlSekolah', 'fGuruSekolah'].forEach(id => isiSelect(id, skl, 'Semua SD', S.f[id] || ''));
  isiSelect('fJadStatus', STATUS, 'Semua Status', S.f.fJadStatus || '');
}

/** Saring jadwal berdasar filter (prefix: '' untuk dashboard, 'Lap' untuk laporan). */
function saringJadwal(pre) {
  const f = k => S.f['f' + pre + k] || '';
  const ta = f('TA'), sem = f('Sem'), gug = f('Gugus'), skl = f('Sekolah');
  return S.db.jadwal.filter(j => {
    if (ta && j.tahun_ajaran !== ta) return false;
    if (sem && j.semester !== sem) return false;
    if (skl && j.id_sekolah !== skl) return false;
    if (gug && (S.idx.sekolah[j.id_sekolah] || {}).gugus !== gug) return false;
    return true;
  });
}

// ============================================================================
// 11. DASHBOARD
// ============================================================================
RENDER.dashboard = function () {
  const me = S.db.me, p = me.peran;
  const jd = saringJadwal('');
  const selesai = jd.filter(j => j.status_kunjungan === 'Selesai');
  const rek = selesai.map(j => S.idx.rekap[j.id_supervisi]).filter(Boolean);
  const avg = rek.length ? r2(rek.reduce((a, r) => a + Number(r.nilai_akhir || 0), 0) / rek.length) : null;

  // Banner sapaan
  const h = new Date().getHours();
  $('#heroSalam').textContent = (h < 11 ? 'Selamat Pagi' : h < 15 ? 'Selamat Siang' : h < 18 ? 'Selamat Sore' : 'Selamat Malam') + ', \uD83D\uDC4B';
  $('#heroNama').textContent = me.nama;
  $('#heroSub').textContent = { admin: 'Pantau capaian mutu pembelajaran seluruh SD Kecamatan Sepatan Timur.', pengawas: 'Pantau mutu pembelajaran SD binaan Anda hari ini.', kepsek: 'Pantau hasil supervisi dan progres RTL guru di sekolah Anda.', guru: 'Lihat jadwal, skor, umpan balik, dan RTL Anda.' }[p];

  // Kartu statistik
  const pasSel = selesai.map(j => S.idx.pasca[j.id_supervisi]).filter(Boolean);
  const rtlOk = pasSel.filter(x => x.status_rtl === 'Selesai').length;
  const rtlPct = pasSel.length ? Math.round(rtlOk / pasSel.length * 100) : 0;
  const aktif = jd.filter(j => j.status_kunjungan !== 'Ditunda');
  const terbaruGuru = {};
  selesai.slice().sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana)).forEach(j => { const r = S.idx.rekap[j.id_supervisi]; if (r) terbaruGuru[j.id_guru] = r; });
  const ppi = Object.values(terbaruGuru).filter(r => r.predikat_mutu === 'Perlu Pembinaan Intensif').length;
  const stat = (ic, w, lbl, val, sub, subw, nav) => `<div class="card-sv stat" ${nav ? `data-nav="${nav}" role="button"` : ''}><span class="ic ic-${w}"><i class="ti ${ic}"></i></span><div class="min-w-0"><div class="lbl truncate">${lbl}</div><div class="val mono">${val}</div><div class="sub tx-${subw || w} truncate">${sub}</div></div></div>`;
  let kartu;
  if (p === 'guru') {
    const mine = S.db.jadwal.filter(j => j.id_guru === me.id_guru);
    const sel = mine.filter(j => j.status_kunjungan === 'Selesai').sort((a, b) => String(b.tanggal_rencana).localeCompare(a.tanggal_rencana));
    const last = sel.length ? S.idx.rekap[sel[0].id_supervisi] : null;
    const next = mine.filter(j => ['Selesai', 'Ditunda'].indexOf(j.status_kunjungan) < 0).sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana))[0];
    const rtlAktif = S.db.pasca.filter(x => x.status_rtl !== 'Selesai' && (S.idx.jadwal[x.id_supervisi] || {}).status_kunjungan === 'Selesai').length;
    kartu = stat('ti-chart-bar', 'biru', 'Nilai Akhir Terakhir', last ? fmtN(last.nilai_akhir) : '-', last ? last.predikat_mutu : 'Belum ada', last ? WARNA_PRED[last.predikat_mutu] : 'abu', 'laporan') +
      stat('ti-calendar-check', 'hijau', 'Supervisi Diikuti', sel.length, mine.length + ' total jadwal', 'hijau', 'jadwal') +
      stat('ti-calendar-time', 'ungu', 'Jadwal Berikutnya', next ? tgl(next.tanggal_rencana).replace(/ \d{4}$/, '') : '-', next ? next.status_kunjungan : 'Tidak ada', 'ungu', 'jadwal') +
      stat('ti-target-arrow', 'kuning', 'RTL Aktif', rtlAktif, rtlAktif ? 'Unggah bukti RTL' : 'Semua beres', 'kuning', 'rtl') +
      stat('ti-alert-octagon', 'merah', 'Aspek Terlemah', last && last.aspek_terlemah ? last.aspek_terlemah.split(' \u00B7 ')[0] : '-', last && last.aspek_terlemah ? last.aspek_terlemah.split(' \u00B7 ')[1] || '' : 'Belum ada data', 'merah');
  } else {
    const nSek = p === 'kepsek' ? S.db.guru.length : S.db.sekolah.filter(s => (!S.f.fGugus || s.gugus === S.f.fGugus) && (!S.f.fSekolah || s.id_sekolah === S.f.fSekolah)).length;
    const nGug = new Set(S.db.sekolah.map(s => s.gugus)).size;
    kartu = stat('ti-chart-histogram', 'biru', 'Rata-rata Nilai ' + (p === 'kepsek' ? 'Sekolah' : 'Kecamatan'), avg === null ? '-' : fmtN(avg), avg === null ? 'Belum ada data' : 'Predikat ' + predikat(avg), 'biru', 'laporan') +
      stat(p === 'kepsek' ? 'ti-users' : 'ti-school', 'hijau', p === 'kepsek' ? 'Jumlah Guru' : 'Sekolah Binaan', nSek, p === 'kepsek' ? 'Guru terdaftar' : nGug + ' Gugus', 'hijau', p === 'kepsek' ? 'guru' : 'sekolah') +
      stat('ti-calendar-stats', 'ungu', 'Supervisi Terlaksana / Terjadwal', `${selesai.length} / ${aktif.length}`, (aktif.length ? Math.round(selesai.length / aktif.length * 100) : 0) + '% semester ini', 'ungu', 'jadwal') +
      stat('ti-alert-triangle', 'merah', 'Perlu Pembinaan Intensif', ppi, 'Guru prioritas', 'merah', 'guru') +
      stat('ti-circle-check', 'kuning', 'RTL Selesai', rtlPct + '%', `${rtlOk} dari ${pasSel.length} RTL`, rtlPct >= Number(S.db.pengaturan.target_rtl_persen || 80) ? 'hijau' : 'kuning', 'rtl');
  }
  $('#statRow').innerHTML = kartu;

  // Tabel supervisi terbaru
  // Utamakan supervisi selesai (bernilai), lalu yang sedang berjalan
  const tglJ = j => String(j.tanggal_realisasi || j.tanggal_rencana);
  const terbaru = jd.filter(j => j.status_kunjungan === 'Selesai').sort((a, b) => tglJ(b).localeCompare(tglJ(a)))
    .concat(jd.filter(j => ['Pra-Observasi', 'Observasi', 'Pasca-Observasi'].indexOf(j.status_kunjungan) > -1 && j.tanggal_realisasi).sort((a, b) => tglJ(b).localeCompare(tglJ(a)))).slice(0, 6);
  $('#tblTerbaru').innerHTML = terbaru.length ? `<thead><tr><th>Guru</th>${p === 'guru' ? '<th>Kelas / Mapel</th>' : '<th>Sekolah</th>'}<th>Tanggal</th><th>Nilai Akhir</th><th>Predikat</th><th>Status RTL</th></tr></thead><tbody>` +
    terbaru.map(j => { const x = sup(j.id_supervisi); return `<tr class="click" data-act="detail" data-id="${j.id_supervisi}"><td class="td-main" data-l="Guru">${esc(x.g.nama_guru)}</td><td data-l="${p === 'guru' ? 'Kelas' : 'Sekolah'}">${esc(p === 'guru' ? j.kelas + ' \u00B7 ' + j.mata_pelajaran : singkatSekolah(x.s.nama_sekolah))}</td><td data-l="Tanggal">${tgl(j.tanggal_realisasi || j.tanggal_rencana)}</td><td data-l="Nilai Akhir" class="mono fw-600">${x.rk ? fmtN(x.rk.nilai_akhir) : '-'}</td><td data-l="Predikat">${x.rk ? pillPred(x.rk.predikat_mutu) : pillStatus(j.status_kunjungan)}</td><td data-l="Status RTL">${x.pas && j.status_kunjungan === 'Selesai' ? pillRtl(x.pas.status_rtl) : '<span class="text-muted">-</span>'}</td></tr>`; }).join('') + '</tbody>'
    : `<tbody><tr><td>${empty('ti-clipboard-off', 'Belum ada supervisi terlaksana pada filter ini.')}</td></tr></tbody>`;

  const rem = daftarPengingat();
  $('#remList').innerHTML = rem.length ? rem.slice(0, 4).map(remItem).join('') : empty('ti-mood-happy', 'Tidak ada pengingat mendesak.');

  renderMiniCal();
  renderAksesCepat();
  renderGrafikDashboard(jd, selesai, rek);
  renderInsight(jd, selesai, rek, avg);
};

function renderMiniCal() {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  $('#miniCalLbl').textContent = BLN[m] + ' ' + y;
  const ada = {};
  S.db.jadwal.forEach(j => { const t = String(j.tanggal_rencana).slice(0, 10); ada[t] = (ada[t] || 0) + 1; });
  const first = new Date(y, m, 1), start = (first.getDay() + 6) % 7, nDay = new Date(y, m + 1, 0).getDate();
  let html = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(x => `<div class="hd">${x}</div>`).join('');
  for (let i = 0; i < start; i++) { const dd = new Date(y, m, i - start + 1); html += `<div class="d muted">${dd.getDate()}</div>`; }
  for (let i = 1; i <= nDay; i++) {
    const key = y + '-' + p2(m + 1) + '-' + p2(i), dow = new Date(y, m, i).getDay();
    html += `<div class="d ${dow === 0 ? 'sun' : ''} ${key === hariIni() ? 'today' : ''} ${ada[key] ? 'ev' : ''}" ${ada[key] ? `data-nav="jadwal" title="${ada[key]} kunjungan"` : ''}>${i}</div>`;
  }
  $('#miniCal').innerHTML = html;
}

function renderAksesCepat() {
  const Q = {
    pengawas: [['ti-calendar-plus', 'biru', 'Jadwal Baru', 'tambahJadwal'], ['ti-eye', 'hijau', 'Observasi', 'nav:observasi'], ['ti-checklist', 'ungu', 'Pasca & RTL', 'nav:pasca'], ['ti-users', 'kuning', 'Data Guru', 'nav:guru'], ['ti-download', 'biru', 'Unduh Laporan', 'nav:laporan'], ['ti-file-import', 'merah', 'Impor Excel', 'imporGuru']],
    admin: [['ti-school', 'biru', 'Tambah Sekolah', 'tambahSekolah'], ['ti-users', 'hijau', 'Data Guru', 'nav:guru'], ['ti-user-cog', 'ungu', 'Pengguna', 'nav:pengguna'], ['ti-users-plus', 'kuning', 'Akun Massal', 'akunMassal'], ['ti-download', 'biru', 'Unduh Laporan', 'nav:laporan'], ['ti-file-import', 'merah', 'Impor Excel', 'imporGuru']],
    kepsek: [['ti-calendar', 'biru', 'Jadwal', 'nav:jadwal'], ['ti-users', 'hijau', 'Data Guru', 'nav:guru'], ['ti-target-arrow', 'ungu', 'Pantau RTL', 'nav:rtl'], ['ti-clipboard-text', 'kuning', 'Perangkat Ajar', 'nav:pra'], ['ti-download', 'biru', 'Laporan Sekolah', 'nav:laporan'], ['ti-user-circle', 'merah', 'Profil', 'nav:profil']],
    guru: [['ti-calendar', 'biru', 'Jadwal Saya', 'nav:jadwal'], ['ti-upload', 'hijau', 'Unggah Perangkat', 'nav:pra'], ['ti-target-arrow', 'ungu', 'RTL Saya', 'nav:rtl'], ['ti-file-certificate', 'kuning', 'Berita Acara', 'nav:laporan'], ['ti-key', 'biru', 'Ganti Sandi', 'nav:profil'], ['ti-moon', 'merah', 'Tema', 'tema']]
  }[peran()] || [];
  $('#quickGrid').innerHTML = Q.map(q => `<button ${q[3].indexOf('nav:') === 0 ? `data-nav="${q[3].slice(4)}"` : `data-act="${q[3]}"`}><span class="ic ic-${q[1]}"><i class="ti ${q[0]}"></i></span>${q[2]}</button>`).join('');
}

/** Rata-rata skor per indikator dari daftar supervisi selesai. */
function rataIndikator(daftarJadwal) {
  const acc = {};
  daftarJadwal.forEach(j => {
    const id = j.id_supervisi;
    [['PRA', S.idx.pra[id], 'pra_', 6], ['OBS', S.idx.obs[id], 'obs_', 12], ['PAS', S.idx.pasca[id], 'pas_', 5]].forEach(([k, rec, pre, n]) => {
      if (!rec) return;
      for (let i = 1; i <= n; i++) { const v = valSkor(rec[pre + p2(i)]); if (v) { const kode = k + '-' + p2(i); acc[kode] = acc[kode] || { t: 0, n: 0 }; acc[kode].t += v; acc[kode].n++; } }
    });
  });
  return Object.keys(acc).map(k => ({ kode: k, avg: r2(acc[k].t / acc[k].n), n: acc[k].n, nama: (S.idx.ind[k] || {}).butir_indikator || k }));
}

function chart(id, cfg) {
  if (!window.Chart) return;
  if (S.charts[id]) S.charts[id].destroy();
  const el = document.getElementById(id);
  if (!el) return;
  S.charts[id] = new Chart(el, cfg);
}

const pusatTeks = {
  id: 'pusatTeks',
  afterDraw(c, args, o) {
    if (!o || !o.teks) return;
    const { ctx, chartArea: a } = c;
    const x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 22px Poppins, sans-serif'; ctx.fillStyle = temaAktif() === 'dark' ? '#E5E9F2' : '#1F2937'; ctx.fillText(o.teks, x, y - 8);
    ctx.font = '500 11px Inter, sans-serif'; ctx.fillStyle = temaAktif() === 'dark' ? '#96A3BB' : '#6B7280'; ctx.fillText(o.sub || '', x, y + 13);
    ctx.restore();
  }
};

function renderGrafikDashboard(jd, selesai, rek) {
  const p = peran();
  // Donut sebaran predikat
  const cnt = PREDIKAT.map(pr => rek.filter(r => r.predikat_mutu === pr).length);
  const tot = cnt.reduce((a, b) => a + b, 0);
  const baikAtas = tot ? Math.round((cnt[0] + cnt[1]) / tot * 100) : 0;
  chart('chPredikat', {
    type: 'doughnut', plugins: [pusatTeks],
    data: { labels: PREDIKAT, datasets: [{ data: tot ? cnt : [1], backgroundColor: tot ? PREDIKAT.map(x => HEX[WARNA_PRED[x]]) : ['#E5E7EB'], borderWidth: 0, hoverOffset: 4 }] },
    options: { cutout: '72%', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { enabled: !!tot }, pusatTeks: { teks: tot ? baikAtas + '%' : '-', sub: 'Baik ke atas' } } }
  });
  $('#lgPredikat').innerHTML = PREDIKAT.map((pr, i) => `<div class="d-flex justify-content-between align-items-center mb-2 gap-2"><span class="d-flex align-items-center gap-2"><span style="width:10px;height:10px;border-radius:50%;background:${HEX[WARNA_PRED[pr]]}"></span>${pr === 'Perlu Pembinaan Intensif' ? 'Perlu Pembinaan' : pr}</span><b class="mono">${tot ? Math.round(cnt[i] / tot * 100) : 0}%</b></div>`).join('');

  // Batang rata-rata (per SD / per guru / riwayat)
  let labels = [], data = [], judul = 'Rata-rata Nilai per SD', sub = '';
  if (p === 'guru') {
    const sel = S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai' && S.idx.rekap[j.id_supervisi]).sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana));
    labels = sel.map(j => tgl(j.tanggal_rencana)); data = sel.map(j => Number(S.idx.rekap[j.id_supervisi].nilai_akhir)); judul = 'Riwayat Nilai Akhir'; sub = sel.length + ' supervisi';
  } else {
    const key = p === 'kepsek' ? 'id_guru' : 'id_sekolah';
    const g = {};
    selesai.forEach(j => { const r = S.idx.rekap[j.id_supervisi]; if (!r) return; g[j[key]] = g[j[key]] || { t: 0, n: 0 }; g[j[key]].t += Number(r.nilai_akhir); g[j[key]].n++; });
    const arr = Object.keys(g).map(k => ({ k, v: r2(g[k].t / g[k].n), nm: p === 'kepsek' ? (S.idx.guru[k] || {}).nama_guru : singkatSekolah((S.idx.sekolah[k] || {}).nama_sekolah) })).sort((a, b) => b.v - a.v);
    labels = arr.map(a => a.nm); data = arr.map(a => a.v); judul = p === 'kepsek' ? 'Rata-rata Nilai per Guru' : 'Rata-rata Nilai per SD'; sub = arr.length + (p === 'kepsek' ? ' guru' : ' sekolah');
  }
  $('#ttlBar').textContent = judul; $('#subBar').textContent = sub;
  chart('chSekolah', {
    type: p === 'guru' ? 'line' : 'bar',
    data: { labels, datasets: [{ data, backgroundColor: data.map(v => HEX[WARNA_PRED[predikat(v)]]), borderColor: '#1E5EFF', borderRadius: 6, maxBarThickness: 28, tension: .35, fill: false, pointRadius: 4 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' Nilai ' + fmtN(c.parsed.y) + ' \u00B7 ' + predikat(c.parsed.y) } } }, scales: { y: { min: 0, max: 100, ticks: { stepSize: 20 } }, x: { grid: { display: false }, ticks: { maxRotation: 50, autoSkip: true } } } }
  });

  // 5 indikator terlemah
  const ind = rataIndikator(p === 'guru' ? S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai') : selesai).sort((a, b) => a.avg - b.avg).slice(0, 5);
  $('#weakList').innerHTML = ind.length ? ind.map(i => { const w = i.avg < 2.5 ? 'merah' : i.avg < 3 ? 'kuning' : 'biru'; return `<div class="weak"><div class="top"><span class="truncate"><span class="kode me-1">${i.kode}</span>${esc(i.nama)}</span><b class="tx-${w} mono">${fmtN(i.avg, 1)}</b></div><div class="bar"><span style="width:${(i.avg / 4 * 100).toFixed(0)}%;background:${HEX[w]}"></span></div></div>`; }).join('') : empty('ti-chart-bar-off', 'Belum ada skor pada filter ini.');

  // Radar tiga tahap
  const rata = (arr, f) => { const v = arr.map(f).filter(x => x !== null && x !== '' && !isNaN(x)); return v.length ? r2(v.reduce((a, b) => a + Number(b), 0) / v.length) : 0; };
  const sumber = p === 'guru' ? S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai') : selesai;
  const tPra = rata(sumber, j => (S.idx.pra[j.id_supervisi] || {}).nilai_pra);
  const tObs = rata(sumber, j => (S.idx.obs[j.id_supervisi] || {}).nilai_obs);
  const tPas = rata(sumber, j => (S.idx.pasca[j.id_supervisi] || {}).nilai_pasca);
  chart('chTahap', {
    type: 'radar',
    data: { labels: ['Pra-Observasi', 'Observasi Kelas', 'Pasca-Observasi'], datasets: [
      { label: 'Rata-rata', data: [tPra, tObs, tPas], backgroundColor: 'rgba(30,94,255,.18)', borderColor: '#1E5EFF', pointBackgroundColor: '#1E5EFF', borderWidth: 2 },
      { label: 'Batas Baik (76)', data: [76, 76, 76], backgroundColor: 'transparent', borderColor: '#16A34A', borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5 }] },
    options: { maintainAspectRatio: false, scales: { r: { min: 0, max: 100, ticks: { stepSize: 25, backdropColor: 'transparent' }, pointLabels: { font: { size: 12, weight: '600' } } } }, plugins: { legend: { position: 'bottom' } } }
  });
  S._tahap = { tPra, tObs, tPas, ind };
}

function renderInsight(jd, selesai, rek, avg) {
  const p = peran(), out = [];
  const t = S._tahap || {};
  if (!rek.length && p !== 'guru') { $('#insightBox').innerHTML = empty('ti-sparkles', 'Insight muncul setelah ada supervisi yang selesai pada filter ini.'); return; }
  if (p === 'guru') {
    const sel = S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai' && S.idx.rekap[j.id_supervisi]).sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana));
    if (!sel.length) { $('#insightBox').innerHTML = empty('ti-sparkles', 'Insight akan muncul setelah supervisi pertama Anda selesai.'); return; }
    const a = S.idx.rekap[sel[sel.length - 1].id_supervisi];
    out.push(`Nilai akhir terakhir Anda <b>${fmtN(a.nilai_akhir)}</b> (${esc(a.predikat_mutu)}). Rekomendasi: ${esc(REKOM[a.predikat_mutu])}.`);
    if (sel.length > 1) { const b = S.idx.rekap[sel[sel.length - 2].id_supervisi]; const d = r2(a.nilai_akhir - b.nilai_akhir); out.push(`Dibanding supervisi sebelumnya nilai Anda <b class="${d >= 0 ? 'tx-hijau' : 'tx-merah'}">${d >= 0 ? 'naik' : 'turun'} ${fmtN(Math.abs(d))} poin</b>.`); }
    if (t.ind && t.ind[0]) out.push(`Fokus perbaikan: <span class="kode">${t.ind[0].kode}</span> ${esc(t.ind[0].nama)} (rata-rata ${fmtN(t.ind[0].avg, 1)}).`);
    const rtl = S.db.pasca.filter(x => x.status_rtl !== 'Selesai' && (S.idx.jadwal[x.id_supervisi] || {}).status_kunjungan === 'Selesai');
    if (rtl.length) out.push(`Ada <b>${rtl.length} RTL</b> yang belum selesai. Unggah bukti pelaksanaan sebelum tenggat agar PAS-05 dapat dinilai.`);
  } else {
    out.push(`Rata-rata nilai akhir <b>${fmtN(avg)}</b> dengan predikat <b>${predikat(avg)}</b> dari ${rek.length} supervisi selesai.`);
    // Banding semester sebelumnya
    const kunci = j => j.tahun_ajaran + ' ' + (j.semester === 'Ganjil' ? '1' : '2');
    const per = {};
    S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai' && S.idx.rekap[j.id_supervisi]).forEach(j => { const k = kunci(j); per[k] = per[k] || []; per[k].push(Number(S.idx.rekap[j.id_supervisi].nilai_akhir)); });
    const ks = Object.keys(per).sort();
    if (ks.length > 1) { const a = per[ks[ks.length - 1]], b = per[ks[ks.length - 2]]; const ra = a.reduce((x, y) => x + y, 0) / a.length, rb = b.reduce((x, y) => x + y, 0) / b.length; const d = r2(ra - rb); out.push(`Dibanding semester sebelumnya, rata-rata ${d >= 0 ? 'meningkat' : 'menurun'} <b class="${d >= 0 ? 'tx-hijau' : 'tx-merah'}">${fmtN(Math.abs(d))} poin</b>.`); }
    if (t.ind && t.ind.length) out.push(`Indikator terlemah: <span class="kode">${t.ind[0].kode}</span> ${esc(t.ind[0].nama)} (rata-rata ${fmtN(t.ind[0].avg, 1)}). Cocok dijadikan <b>tema KKG</b> berikutnya.`);
    const tahapMin = [['Pra-Observasi', t.tPra], ['Observasi Kelas', t.tObs], ['Pasca-Observasi', t.tPas]].filter(x => x[1]).sort((a, b) => a[1] - b[1])[0];
    if (tahapMin) out.push(`Tahap dengan nilai terendah adalah <b>${tahapMin[0]}</b> (${fmtN(tahapMin[1])}).`);
    const ppi = rek.filter(r => r.predikat_mutu === 'Perlu Pembinaan Intensif');
    if (ppi.length) { const bySek = {}; ppi.forEach(r => { bySek[r.id_sekolah] = (bySek[r.id_sekolah] || 0) + 1; }); const top = Object.keys(bySek).sort((a, b) => bySek[b] - bySek[a])[0]; out.push(`<b class="tx-merah">${ppi.length} hasil</b> berpredikat Perlu Pembinaan Intensif, terbanyak di ${esc(singkatSekolah((S.idx.sekolah[top] || {}).nama_sekolah))}. Prioritaskan pembinaan klinis.`); }
    const pasSel = selesai.map(j => S.idx.pasca[j.id_supervisi]).filter(Boolean);
    const target = Number(S.db.pengaturan.target_rtl_persen || 80);
    const pct = pasSel.length ? Math.round(pasSel.filter(x => x.status_rtl === 'Selesai').length / pasSel.length * 100) : 0;
    const telat = pasSel.filter(x => x.status_rtl !== 'Selesai' && x.tenggat_rtl && selisihHari(x.tenggat_rtl) < 0).length;
    out.push(`RTL selesai <b>${pct}%</b> ${pct >= target ? '\u2014 sudah memenuhi' : '\u2014 masih di bawah'} target ${target}%${telat ? `; <b class="tx-merah">${telat} RTL lewat tenggat</b>` : ''}.`);
    const belum = jd.filter(j => ['Selesai', 'Ditunda'].indexOf(j.status_kunjungan) < 0).length;
    if (belum) out.push(`${belum} supervisi masih berjalan/terjadwal pada periode ini.`);
  }
  $('#insightBox').innerHTML = `<ul>${out.map(x => `<li>${x}</li>`).join('')}</ul>`;
}

// ============================================================================
// 12. MASTER SEKOLAH & GURU
// ============================================================================
RENDER.sekolah = function () {
  const q = (S.f.qSekolah || '').toLowerCase(), gug = S.f.fSekGugus || '';
  const statGuru = {}, statNilai = {}, statSup = {};
  S.db.guru.forEach(g => { statGuru[g.id_sekolah] = (statGuru[g.id_sekolah] || 0) + 1; });
  S.db.jadwal.forEach(j => {
    statSup[j.id_sekolah] = statSup[j.id_sekolah] || { s: 0, t: 0 }; statSup[j.id_sekolah].t++;
    const r = S.idx.rekap[j.id_supervisi];
    if (j.status_kunjungan === 'Selesai') statSup[j.id_sekolah].s++;
    if (r) { statNilai[j.id_sekolah] = statNilai[j.id_sekolah] || []; statNilai[j.id_sekolah].push(Number(r.nilai_akhir)); }
  });
  const list = S.db.sekolah.filter(s => (!gug || s.gugus === gug) && (!q || (s.nama_sekolah + ' ' + s.npsn + ' ' + s.nama_kepsek).toLowerCase().indexOf(q) > -1))
    .sort((a, b) => a.nama_sekolah.localeCompare(b.nama_sekolah));
  const h = halaman(list, 'sekolah', 10);
  const ed = can('master');
  $('#tblSekolah').innerHTML = list.length ? `<thead><tr><th>Sekolah</th><th>Gugus</th><th>Kepala Sekolah</th><th>Guru</th><th>Rata-rata</th><th>Supervisi</th>${ed ? '<th class="text-end">Aksi</th>' : ''}</tr></thead><tbody>` + h.rows.map(s => {
    const nv = statNilai[s.id_sekolah], avg = nv ? r2(nv.reduce((a, b) => a + b, 0) / nv.length) : null, ss = statSup[s.id_sekolah] || { s: 0, t: 0 };
    return `<tr><td class="td-main" data-l="Sekolah"><div class="d-flex gap-2 align-items-center"><span class="ic-hijau d-grid flex-shrink-0" style="width:36px;height:36px;border-radius:10px;place-items:center"><i class="ti ti-school"></i></span><div class="min-w-0"><div class="fw-600">${esc(s.nama_sekolah)}</div><div class="fs-xs text-muted">NPSN ${esc(s.npsn)} \u00B7 ${esc(s.status_sekolah)}</div></div></div></td>
      <td data-l="Gugus">${pill(s.gugus || '-', 'biru', 'no-dot')}</td><td data-l="Kepala Sekolah"><div>${esc(s.nama_kepsek || '-')}</div><div class="fs-xs text-muted">${esc(s.nip_kepsek || '')}</div></td>
      <td data-l="Guru" class="mono">${statGuru[s.id_sekolah] || 0}</td><td data-l="Rata-rata">${avg === null ? '<span class="text-muted">-</span>' : `<b class="mono">${fmtN(avg)}</b> ${pillPred(predikat(avg))}`}</td>
      <td data-l="Supervisi" class="mono">${ss.s}/${ss.t}</td>
      ${ed ? `<td class="aksi"><button class="btn btn-icon btn-sm btn-light-soft" data-act="editSekolah" data-id="${s.id_sekolah}" aria-label="Ubah"><i class="ti ti-pencil"></i></button> <button class="btn btn-icon btn-sm btn-danger-soft" data-act="hapusSekolah" data-id="${s.id_sekolah}" aria-label="Hapus"><i class="ti ti-trash"></i></button></td>` : ''}</tr>`;
  }).join('') + '</tbody>' : `<tbody><tr><td>${empty('ti-school-off', 'Belum ada data sekolah.', can('master') ? '<button class="btn btn-primary btn-sm mt-2" data-act="tambahSekolah"><i class="ti ti-plus"></i> Tambah Sekolah</button>' : '')}</td></tr></tbody>`;
  pager($('#pgSekolah'), h, 'sekolah');
};

function formSekolah(s) {
  s = s || {};
  modal({
    title: s.id_sekolah ? 'Ubah Data Sekolah' : 'Tambah Sekolah',
    body: `<form id="frmSek" novalidate><div class="row g-3">
      <div class="col-md-5"><label class="form-label" for="sk_npsn">NPSN *</label><input class="form-control" id="sk_npsn" inputmode="numeric" maxlength="8" pattern="\\d{8}" required value="${esc(s.npsn)}"><div class="invalid-feedback">NPSN harus 8 digit angka.</div></div>
      <div class="col-md-7"><label class="form-label" for="sk_nama">Nama Sekolah *</label><input class="form-control" id="sk_nama" required value="${esc(s.nama_sekolah || 'SD Negeri ')}"><div class="invalid-feedback">Nama sekolah wajib diisi.</div></div>
      <div class="col-md-6"><label class="form-label" for="sk_status">Status</label><select class="form-select" id="sk_status"><option ${s.status_sekolah !== 'Swasta' ? 'selected' : ''}>Negeri</option><option ${s.status_sekolah === 'Swasta' ? 'selected' : ''}>Swasta</option></select></div>
      <div class="col-md-6"><label class="form-label" for="sk_gugus">Gugus *</label><input class="form-control" id="sk_gugus" list="dlGugus" required value="${esc(s.gugus)}"><datalist id="dlGugus">${opsiGugus().map(g => `<option value="${esc(g)}">`).join('')}</datalist><div class="invalid-feedback">Gugus wajib diisi.</div></div>
      <div class="col-md-7"><label class="form-label" for="sk_kepsek">Nama Kepala Sekolah</label><input class="form-control" id="sk_kepsek" value="${esc(s.nama_kepsek)}"></div>
      <div class="col-md-5"><label class="form-label" for="sk_nip">NIP Kepala Sekolah</label><input class="form-control" id="sk_nip" inputmode="numeric" maxlength="18" pattern="(\\d{18})?" value="${esc(s.nip_kepsek)}"><div class="invalid-feedback">NIP harus 18 digit.</div></div>
      <div class="col-12"><label class="form-label" for="sk_alamat">Alamat</label><textarea class="form-control" id="sk_alamat" rows="2">${esc(s.alamat)}</textarea></div></div></form>`,
    foot: `<button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-primary" id="btnSimpanSek"><i class="ti ti-device-floppy"></i> Simpan</button>`,
    size: 'lg'
  });
  $('#btnSimpanSek').onclick = () => {
    const f = $('#frmSek');
    const npsn = $('#sk_npsn').value.trim();
    $('#sk_npsn').setCustomValidity(S.db.sekolah.some(x => String(x.npsn) === npsn && x.id_sekolah !== s.id_sekolah) ? 'NPSN sudah terdaftar' : '');
    if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
    const rec = { id_sekolah: s.id_sekolah || uid('SKL'), npsn, nama_sekolah: $('#sk_nama').value.trim(), status_sekolah: $('#sk_status').value, gugus: $('#sk_gugus').value.trim(), nama_kepsek: $('#sk_kepsek').value.trim(), nip_kepsek: $('#sk_nip').value.trim(), alamat: $('#sk_alamat').value.trim() };
    upsertLokal('sekolah', rec);
    tutupModal(); isiFilterAwal(); render();
    Outbox.push('sek:' + rec.id_sekolah, 'sekolah.simpan', [rec], 'Simpan sekolah');
  };
}
ACT.tambahSekolah = () => formSekolah();
ACT.editSekolah = a => formSekolah(S.idx.sekolah[a.dataset.id]);
ACT.hapusSekolah = async a => {
  const s = S.idx.sekolah[a.dataset.id];
  if (!await konfirmasi({ judul: 'Hapus sekolah?', isi: `<b>${esc(s.nama_sekolah)}</b> akan dihapus permanen.`, ok: 'Hapus', bahaya: true, ikon: 'ti-trash' })) return;
  hapusLokal('sekolah', s.id_sekolah); render();
  Outbox.push('sekdel:' + s.id_sekolah, 'sekolah.hapus', [s.id_sekolah], 'Hapus sekolah');
};

RENDER.guru = function () {
  const q = (S.f.qGuru || '').toLowerCase(), skl = S.f.fGuruSekolah || '', pr = S.f.fGuruPred || '';
  const terakhir = {}, jumlah = {};
  S.db.jadwal.slice().sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana)).forEach(j => {
    jumlah[j.id_guru] = (jumlah[j.id_guru] || 0) + 1;
    const r = S.idx.rekap[j.id_supervisi]; if (r) terakhir[j.id_guru] = r;
  });
  const list = S.db.guru.filter(g => (!skl || g.id_sekolah === skl) && (!q || (g.nama_guru + ' ' + g.nip + ' ' + g.jabatan_kelas_mapel).toLowerCase().indexOf(q) > -1)
    && (!pr || (pr === '-' ? !terakhir[g.id_guru] : (terakhir[g.id_guru] || {}).predikat_mutu === pr))).sort((a, b) => a.nama_guru.localeCompare(b.nama_guru));
  const h = halaman(list, 'guru', 12);
  const ed = can('master'), jd = can('jadwal');
  $('#tblGuru').innerHTML = list.length ? `<thead><tr><th>Guru</th><th>Sekolah</th><th>Jabatan / Kelas</th><th>Nilai Terakhir</th><th>Predikat</th><th>Supervisi</th>${ed || jd ? '<th class="text-end">Aksi</th>' : ''}</tr></thead><tbody>` + h.rows.map(g => {
    const r = terakhir[g.id_guru];
    return `<tr><td class="td-main" data-l="Guru"><div class="d-flex gap-2 align-items-center"><span class="avatar sm">${inisial(g.nama_guru)}</span><div class="min-w-0"><div class="fw-600">${esc(g.nama_guru)}</div><div class="fs-xs text-muted">${g.nip ? 'NIP ' + esc(g.nip) : 'Non-ASN'}</div></div></div></td>
      <td data-l="Sekolah">${esc(singkatSekolah((S.idx.sekolah[g.id_sekolah] || {}).nama_sekolah))}</td><td data-l="Jabatan">${esc(g.jabatan_kelas_mapel)}</td>
      <td data-l="Nilai" class="mono fw-600">${r ? fmtN(r.nilai_akhir) : '-'}</td><td data-l="Predikat">${r ? pillPred(r.predikat_mutu) : pill('Belum disupervisi', 'abu')}</td><td data-l="Supervisi" class="mono">${jumlah[g.id_guru] || 0}</td>
      ${ed || jd ? `<td class="aksi">${jd ? `<button class="btn btn-icon btn-sm btn-soft" data-act="jadwalGuru" data-id="${g.id_guru}" aria-label="Jadwalkan" title="Jadwalkan supervisi"><i class="ti ti-calendar-plus"></i></button> ` : ''}${ed ? `<button class="btn btn-icon btn-sm btn-light-soft" data-act="editGuru" data-id="${g.id_guru}" aria-label="Ubah"><i class="ti ti-pencil"></i></button> <button class="btn btn-icon btn-sm btn-danger-soft" data-act="hapusGuru" data-id="${g.id_guru}" aria-label="Hapus"><i class="ti ti-trash"></i></button>` : ''}</td>` : ''}</tr>`;
  }).join('') + '</tbody>' : `<tbody><tr><td>${empty('ti-user-off', 'Tidak ada data guru yang cocok.')}</td></tr></tbody>`;
  pager($('#pgGuru'), h, 'guru');
};

function formGuru(g) {
  g = g || {};
  const skl = S.db.sekolah.slice().sort((a, b) => a.nama_sekolah.localeCompare(b.nama_sekolah));
  modal({
    title: g.id_guru ? 'Ubah Data Guru' : 'Tambah Guru',
    body: `<form id="frmGr" novalidate><div class="row g-3">
      <div class="col-md-7"><label class="form-label" for="gr_nama">Nama Lengkap & Gelar *</label><input class="form-control" id="gr_nama" required value="${esc(g.nama_guru)}"><div class="invalid-feedback">Nama wajib diisi.</div></div>
      <div class="col-md-5"><label class="form-label" for="gr_nip">NIP</label><input class="form-control" id="gr_nip" inputmode="numeric" maxlength="18" pattern="(\\d{18})?" value="${esc(g.nip)}" placeholder="Kosongkan jika non-ASN"><div class="invalid-feedback">NIP 18 digit & unik.</div></div>
      <div class="col-md-6"><label class="form-label" for="gr_sekolah">Sekolah *</label><select class="form-select" id="gr_sekolah" required><option value="">Pilih sekolah\u2026</option>${skl.map(s => `<option value="${s.id_sekolah}" ${s.id_sekolah === g.id_sekolah ? 'selected' : ''}>${esc(s.nama_sekolah)}</option>`).join('')}</select><div class="invalid-feedback">Pilih sekolah.</div></div>
      <div class="col-md-6"><label class="form-label" for="gr_jab">Jabatan / Kelas / Mapel *</label><input class="form-control" id="gr_jab" required value="${esc(g.jabatan_kelas_mapel)}" placeholder="Guru Kelas IV-A / Guru PJOK"><div class="invalid-feedback">Wajib diisi.</div></div>
      <div class="col-md-6"><label class="form-label" for="gr_wa">No. WhatsApp</label><input class="form-control" id="gr_wa" inputmode="tel" value="${esc(g.no_wa)}" placeholder="08xxxxxxxxxx"></div>
      <div class="col-md-6"><label class="form-label" for="gr_email">Email (untuk notifikasi)</label><input class="form-control" id="gr_email" type="email" value="${esc(g.email)}"><div class="invalid-feedback">Format email tidak valid.</div></div></div></form>`,
    foot: `<button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-primary" id="btnSimpanGr"><i class="ti ti-device-floppy"></i> Simpan</button>`,
    size: 'lg'
  });
  $('#btnSimpanGr').onclick = () => {
    const f = $('#frmGr'), nip = $('#gr_nip').value.trim();
    $('#gr_nip').setCustomValidity(nip && S.db.guru.some(x => String(x.nip) === nip && x.id_guru !== g.id_guru) ? 'NIP sudah terdaftar' : '');
    if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
    const rec = { id_guru: g.id_guru || uid('GR'), nip, nama_guru: $('#gr_nama').value.trim(), id_sekolah: $('#gr_sekolah').value, jabatan_kelas_mapel: $('#gr_jab').value.trim(), no_wa: $('#gr_wa').value.trim(), email: $('#gr_email').value.trim().toLowerCase() };
    upsertLokal('guru', rec); tutupModal(); render();
    Outbox.push('gr:' + rec.id_guru, 'guru.simpan', [rec], 'Simpan guru');
  };
}
ACT.tambahGuru = () => formGuru();
ACT.editGuru = a => formGuru(S.idx.guru[a.dataset.id]);
ACT.hapusGuru = async a => {
  const g = S.idx.guru[a.dataset.id];
  if (!await konfirmasi({ judul: 'Hapus guru?', isi: `<b>${esc(g.nama_guru)}</b> akan dihapus permanen.`, ok: 'Hapus', bahaya: true, ikon: 'ti-trash' })) return;
  hapusLokal('guru', g.id_guru); render();
  Outbox.push('grdel:' + g.id_guru, 'guru.hapus', [g.id_guru], 'Hapus guru');
};
ACT.jadwalGuru = a => formJadwal({ id_guru: a.dataset.id, id_sekolah: (S.idx.guru[a.dataset.id] || {}).id_sekolah });

// ============================================================================
// 13. IMPOR EXCEL & EKSPOR (SheetJS dimuat saat dibutuhkan)
// ============================================================================
let _xlsx = null;
function muatXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (_xlsx) return _xlsx;
  _xlsx = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './vendor/xlsx.full.min.js';
    s.onload = () => res(window.XLSX);
    s.onerror = () => { _xlsx = null; rej(new Error('Gagal memuat pustaka Excel. Periksa koneksi internet lalu coba lagi.')); };
    document.head.appendChild(s);
  });
  return _xlsx;
}

function unduhBlob(blob, nama) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nama; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function b64keBlob(b64, mime) {
  const bin = atob(b64), arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/** Ekspor beberapa sheet ke .xlsx \u2014 sheets: [{nama, kolom, baris}] */
async function eksporXlsx(namaFile, sheets) {
  try {
    prog(true);
    const X = await muatXlsx();
    const wb = X.utils.book_new();
    sheets.forEach(sh => {
      const ws = X.utils.aoa_to_sheet([sh.kolom].concat(sh.baris));
      ws['!cols'] = sh.kolom.map((k, i) => ({ wch: Math.min(48, Math.max(String(k).length, ...sh.baris.slice(0, 200).map(r => String(r[i] === undefined ? '' : r[i]).length)) + 2) }));
      X.utils.book_append_sheet(wb, ws, sh.nama.slice(0, 31));
    });
    const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
    unduhBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), namaFile);
    toast('Berkas ' + namaFile + ' diunduh.', 'ok');
  } catch (e) { toast(e.message, 'err'); } finally { prog(false); }
}

const TEMPLAT = {
  sekolah: { kolom: ['npsn', 'nama_sekolah', 'status_sekolah', 'gugus', 'nama_kepsek', 'nip_kepsek', 'alamat'], contoh: ['20603199', 'SD Negeri Contoh 1', 'Negeri', 'Gugus 1', 'Nama Kepala, S.Pd.', '197001012000031001', 'Jl. Contoh No. 1'] },
  guru: { kolom: ['nip', 'nama_guru', 'npsn_sekolah', 'jabatan_kelas_mapel', 'no_wa', 'email'], contoh: ['199001152019012001', 'Nama Guru, S.Pd.', '20603101', 'Guru Kelas IV-A', '081234567890', 'guru@belajar.id'] }
};

function validasiImpor(jenis, rows) {
  const err = [], seen = {};
  const sekNpsn = {}; S.db.sekolah.forEach(s => { sekNpsn[String(s.npsn)] = s; });
  rows.forEach((r, i) => {
    const e = [];
    if (jenis === 'sekolah') {
      if (!/^\d{8}$/.test(String(r.npsn || '').trim())) e.push('NPSN harus 8 digit');
      if (!String(r.nama_sekolah || '').trim()) e.push('nama_sekolah kosong');
      if (!String(r.gugus || '').trim()) e.push('gugus kosong');
      if (r.nip_kepsek && !/^\d{18}$/.test(String(r.nip_kepsek).trim())) e.push('NIP kepsek 18 digit');
      const k = String(r.npsn).trim(); if (seen[k]) e.push('NPSN ganda di berkas'); seen[k] = 1;
    } else {
      if (!String(r.nama_guru || '').trim()) e.push('nama_guru kosong');
      if (!sekNpsn[String(r.npsn_sekolah || '').trim()]) e.push('npsn_sekolah tidak dikenal');
      if (!String(r.jabatan_kelas_mapel || '').trim()) e.push('jabatan kosong');
      const nip = String(r.nip || '').trim();
      if (nip && !/^\d{18}$/.test(nip)) e.push('NIP harus 18 digit');
      const k = nip || (String(r.nama_guru).toLowerCase() + '|' + r.npsn_sekolah); if (seen[k]) e.push('Data ganda di berkas'); seen[k] = 1;
      if (r.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(r.email).trim())) e.push('email tidak valid');
    }
    r._baris = i + 2;
    r._err = e.join('; ');
    if (e.length) err.push(i);
  });
  return err;
}

function bukaImpor(jenis) {
  const t = TEMPLAT[jenis];
  modal({
    title: 'Impor ' + (jenis === 'sekolah' ? 'Sekolah' : 'Guru') + ' dari Excel/CSV', size: 'xl',
    body: `<ol class="fs-sm text-muted ps-3"><li>Unduh templat, isi mulai baris ke-2 (jangan ubah nama kolom).</li><li>Unggah berkas .xlsx/.csv \u2014 pratinjau & validasi dijalankan sebelum disimpan.</li><li>Data dengan ${jenis === 'sekolah' ? 'NPSN' : 'NIP'} yang sudah ada akan diperbarui (aman diulang).</li></ol>
      <div class="d-flex gap-2 mb-3"><button class="btn btn-light-soft btn-sm" id="btnTpl"><i class="ti ti-download"></i> Unduh Templat</button></div>
      <div class="drop-zone" id="dz"><i class="ti ti-file-spreadsheet" style="font-size:36px;color:var(--sv-primary)"></i><div class="fw-600 mt-2">Tarik & lepas berkas di sini atau klik untuk memilih</div><div class="fs-xs text-muted">.xlsx / .csv \u00B7 maksimal 5.000 baris</div></div>
      <div id="imPrev" class="mt-3"></div>`,
    foot: `<button class="btn btn-light-soft" data-bs-dismiss="modal">Tutup</button><button class="btn btn-primary" id="btnImpor" disabled><i class="ti ti-upload"></i> Impor</button>`
  });
  $('#btnTpl').onclick = () => eksporXlsx('Templat_Impor_' + jenis + '.xlsx', [{ nama: 'Data', kolom: t.kolom, baris: [t.contoh] }]);
  let valid = [];
  const proses = async file => {
    try {
      const X = await muatXlsx();
      const buf = await file.arrayBuffer();
      const wb = X.read(buf, { type: 'array', raw: false });
      const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false }).map(r => { const o = {}; Object.keys(r).forEach(k => { o[String(k).trim().toLowerCase()] = String(r[k]).trim(); }); return o; });
      if (!rows.length) throw new Error('Berkas kosong.');
      if (rows.length > 5000) throw new Error('Maksimal 5.000 baris per impor.');
      const kurang = t.kolom.filter(k => !(k in rows[0]) && ['alamat', 'no_wa', 'email', 'nip', 'nama_kepsek', 'nip_kepsek', 'status_sekolah'].indexOf(k) < 0);
      if (kurang.length) throw new Error('Kolom wajib tidak ditemukan: ' + kurang.join(', '));
      const errIdx = validasiImpor(jenis, rows);
      valid = rows.filter(r => !r._err);
      $('#imPrev').innerHTML = `<div class="d-flex gap-2 flex-wrap mb-2">${pill(rows.length + ' baris', 'biru')} ${pill(valid.length + ' valid', 'hijau')} ${errIdx.length ? pill(errIdx.length + ' bermasalah', 'merah') : ''}</div>
        <div class="tbl-wrap" style="max-height:340px"><table class="tbl"><thead><tr><th>#</th>${t.kolom.map(k => `<th>${k}</th>`).join('')}<th>Validasi</th></tr></thead><tbody>${rows.slice(0, 300).map(r => `<tr class="${r._err ? 'err-row' : ''}"><td>${r._baris}</td>${t.kolom.map(k => `<td>${esc(r[k])}</td>`).join('')}<td class="fs-xs">${r._err ? `<span class="tx-merah">${esc(r._err)}</span>` : '<i class="ti ti-check tx-hijau"></i>'}</td></tr>`).join('')}</tbody></table></div>${rows.length > 300 ? '<div class="fs-xs text-muted mt-1">Pratinjau 300 baris pertama.</div>' : ''}`;
      $('#btnImpor').disabled = !valid.length;
      $('#btnImpor').innerHTML = `<i class="ti ti-upload"></i> Impor ${valid.length} baris valid`;
    } catch (e) { $('#imPrev').innerHTML = `<div class="alert alert-danger fs-sm">${esc(e.message)}</div>`; }
  };
  const dz = $('#dz');
  dz.onclick = () => pilihBerkas('.xlsx,.xls,.csv', false, f => proses(f[0]));
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('drag'); };
  dz.ondragleave = () => dz.classList.remove('drag');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('drag'); if (e.dataTransfer.files[0]) proses(e.dataTransfer.files[0]); };
  $('#btnImpor').onclick = async () => {
    const btn = $('#btnImpor');
    let ins = 0, upd = 0; const errs = [];
    try {
      for (let i = 0; i < valid.length; i += 500) {
        sibuk(btn, true, `Mengimpor ${Math.min(i + 500, valid.length)}/${valid.length}\u2026`);
        const r = await api('master.impor', [jenis, valid.slice(i, i + 500).map(x => { const o = Object.assign({}, x); delete o._err; return o; })]);
        ins += r.data.inserted; upd += r.data.updated; errs.push(...r.data.errors);
        terapkan(r.data);
      }
      isiFilterAwal();
      $('#imPrev').innerHTML = `<div class="alert alert-success fs-sm mb-2"><b>Impor selesai.</b> ${ins} baru, ${upd} diperbarui.</div>` + (errs.length ? `<div class="alert alert-warning fs-sm">${errs.length} baris ditolak server:<br>${errs.slice(0, 20).map(e => 'Baris ' + e.baris + ': ' + esc(e.pesan)).join('<br>')}</div>` : '');
      btn.classList.add('d-none');
      toast(`Impor selesai: ${ins} baru, ${upd} diperbarui.`, 'ok');
    } catch (e) { toast(e.message, 'err'); } finally { sibuk(btn, false); }
  };
}
ACT.imporSekolah = () => bukaImpor('sekolah');
ACT.imporGuru = () => bukaImpor('guru');

ACT.akunMassal = () => {
  modal({
    title: 'Buat Akun Massal', size: 'lg',
    body: `<p class="fs-sm text-muted">Membuat akun bagi data master yang <b>belum memiliki akun</b>. Username kepala sekolah = NPSN, username guru = NIP (atau nama untuk non-ASN). Sandi acak 8 karakter ditampilkan <b>sekali saja</b> \u2014 segera unduh dan bagikan.</p>
      <div class="d-flex gap-2 flex-wrap"><button class="btn btn-soft" id="amKepsek"><i class="ti ti-user-star"></i> Akun Kepala Sekolah</button><button class="btn btn-soft" id="amGuru"><i class="ti ti-users"></i> Akun Guru</button></div><div id="amHasil" class="mt-3"></div>`
  });
  const jalan = async (prn, btn) => {
    sibuk(btn, true, 'Membuat akun\u2026');
    try {
      const r = await api('pengguna.akunMassal', [prn]);
      terapkan(r.data);
      const k = r.data.kredensial;
      $('#amHasil').innerHTML = k.length ? `<div class="alert alert-success fs-sm">${k.length} akun dibuat.</div><button class="btn btn-primary btn-sm mb-2" id="amUnduh"><i class="ti ti-download"></i> Unduh Daftar Akun (.xlsx)</button><div class="tbl-wrap" style="max-height:280px"><table class="tbl"><thead><tr><th>Nama</th><th>Sekolah</th><th>Username</th><th>Sandi</th></tr></thead><tbody>${k.map(c => `<tr><td>${esc(c.nama)}</td><td>${esc(c.sekolah)}</td><td class="mono">${esc(c.username)}</td><td class="mono">${esc(c.sandi)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="alert alert-info fs-sm">Semua data sudah memiliki akun.</div>';
      if (k.length) $('#amUnduh').onclick = () => eksporXlsx('Akun_' + prn + '_' + hariIni() + '.xlsx', [{ nama: 'Akun', kolom: ['Nama', 'Sekolah', 'Peran', 'Username', 'Sandi Awal'], baris: k.map(c => [c.nama, c.sekolah, c.peran, c.username, c.sandi]) }]);
    } catch (e) { toast(e.message, 'err'); } finally { sibuk(btn, false); }
  };
  $('#amKepsek').onclick = e => jalan('kepsek', e.currentTarget);
  $('#amGuru').onclick = e => jalan('guru', e.currentTarget);
};

// ============================================================================
// 14. JADWAL SUPERVISI (kalender + daftar)
// ============================================================================
RENDER.jadwal = function () {
  $('#ttlJadwal').textContent = judulMenu('jadwal');
  $('#jvKal').classList.toggle('d-none', S.jv !== 'kal');
  $('#jvDaftar').classList.toggle('d-none', S.jv !== 'daftar');
  $('#calLegend').innerHTML = STATUS.map(s => `<span style="--c:${HEX[WARNA_STATUS[s]]}">${s}</span>`).join('');
  const { y, m } = S.cal;
  $('#calLbl').textContent = BLN[m] + ' ' + y;
  if (S.jv === 'kal') {
    const per = {};
    S.db.jadwal.forEach(j => { const k = String(j.tanggal_rencana).slice(0, 10); (per[k] = per[k] || []).push(j); });
    const first = new Date(y, m, 1), start = (first.getDay() + 6) % 7;
    const nCell = Math.ceil((start + new Date(y, m + 1, 0).getDate()) / 7) * 7;
    let html = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'].map((d, i) => `<div class="hd ${i === 6 ? 'sun' : ''}"><span class="d-none d-md-inline">${d}</span><span class="d-md-none">${d.slice(0, 3)}</span></div>`).join('');
    for (let c = 0; c < nCell; c++) {
      const d = new Date(y, m, c - start + 1);
      const key = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
      const ev = (per[key] || []).sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana));
      html += `<div class="cell ${d.getMonth() !== m ? 'out' : ''} ${key === hariIni() ? 'today' : ''} ${d.getDay() === 0 ? 'sun' : ''}" ${can('jadwal') ? `data-act="calCell" data-d="${key}"` : ''}><span class="n">${d.getDate()}</span>` +
        ev.slice(0, 3).map(j => { const x = sup(j.id_supervisi); return `<button class="ev p-${WARNA_STATUS[j.status_kunjungan]}" data-act="evJadwal" data-id="${j.id_supervisi}" title="${esc(x.g.nama_guru + ' \u00B7 ' + x.s.nama_sekolah)}">${jam(j.tanggal_rencana)} \u2022 ${esc(peran() === 'guru' ? j.kelas + ' ' + j.mata_pelajaran : singkatSekolah(x.s.nama_sekolah).replace('SDN ', ''))}</button>`; }).join('') +
        (ev.length > 3 ? `<div class="more" data-act="evHari" data-d="${key}">+${ev.length - 3} lainnya</div>` : '') + '</div>';
    }
    $('#calGrid').innerHTML = html;
  } else {
    const q = (S.f.qJadwal || '').toLowerCase(), st = S.f.fJadStatus || '';
    const list = S.db.jadwal.filter(j => { if (st && j.status_kunjungan !== st) return false; if (!q) return true; const x = sup(j.id_supervisi); return (x.g.nama_guru + ' ' + x.s.nama_sekolah + ' ' + j.mata_pelajaran + ' ' + j.kelas + ' ' + j.topik_materi).toLowerCase().indexOf(q) > -1; })
      .sort((a, b) => String(b.tanggal_rencana).localeCompare(a.tanggal_rencana));
    const h = halaman(list, 'jadwal', 12);
    $('#tblJadwal').innerHTML = list.length ? `<thead><tr><th>Tanggal</th><th>Guru</th><th>Sekolah</th><th>Kelas / Mapel</th><th>Topik</th><th>Status</th><th class="text-end">Aksi</th></tr></thead><tbody>` + h.rows.map(j => {
      const x = sup(j.id_supervisi);
      return `<tr class="click" data-act="detail" data-id="${j.id_supervisi}"><td class="td-main" data-l="Tanggal">${tgl(j.tanggal_rencana)} <span class="text-muted fs-xs">${jam(j.tanggal_rencana)}</span></td><td data-l="Guru">${esc(x.g.nama_guru)}</td><td data-l="Sekolah">${esc(singkatSekolah(x.s.nama_sekolah))}</td><td data-l="Kelas/Mapel">${esc(j.kelas)} \u00B7 ${esc(j.mata_pelajaran)}</td><td data-l="Topik" class="fs-sm">${esc(j.topik_materi || '-')}</td><td data-l="Status">${pillStatus(j.status_kunjungan)}</td><td class="aksi"><button class="btn btn-sm btn-soft" data-act="detail" data-id="${j.id_supervisi}">Detail</button></td></tr>`;
    }).join('') + '</tbody>' : `<tbody><tr><td>${empty('ti-calendar-off', 'Belum ada jadwal.')}</td></tr></tbody>`;
    pager($('#pgJadwal'), h, 'jadwal');
  }
};

ACT.calCell = (a, e) => { if (e.target.closest('.ev,.more')) return; formJadwal({ tanggal: a.dataset.d }); };
ACT.evHari = a => {
  const list = S.db.jadwal.filter(j => String(j.tanggal_rencana).slice(0, 10) === a.dataset.d);
  modal({ title: 'Kunjungan ' + tglPanjang(a.dataset.d), body: list.map(j => { const x = sup(j.id_supervisi); return `<div class="rem" data-act="detail" data-id="${j.id_supervisi}"><span class="ic ic-${WARNA_STATUS[j.status_kunjungan]}"><i class="ti ti-calendar-event"></i></span><div><div class="t">${jam(j.tanggal_rencana)} \u00B7 ${esc(x.g.nama_guru)}</div><div class="s text-muted">${esc(x.s.nama_sekolah)} \u00B7 ${esc(j.status_kunjungan)}</div></div></div>`; }).join(''), size: 'sm' });
  $('#mdl').addEventListener('click', e => { if (e.target.closest('[data-act="detail"]')) tutupModal(); }, { once: true });
};
ACT.evJadwal = a => {
  const x = sup(a.dataset.id), j = x.j;
  const lanjut = aksiTahap(j);
  modal({
    title: pillStatus(j.status_kunjungan), size: 'sm',
    body: `<h5 class="font-head mb-3">${esc(x.g.nama_guru)}</h5><div class="d-grid gap-2 fs-sm">
      <div><i class="ti ti-school me-2 text-muted"></i>${esc(x.s.nama_sekolah)}</div><div><i class="ti ti-chalkboard me-2 text-muted"></i>Kelas ${esc(j.kelas)}</div>
      <div><i class="ti ti-book me-2 text-muted"></i>${esc(j.mata_pelajaran)}${j.topik_materi ? ' \u2014 ' + esc(j.topik_materi) : ''}</div><div><i class="ti ti-clock me-2 text-muted"></i>${tglPanjang(j.tanggal_rencana)}, ${jam(j.tanggal_rencana)} WIB</div></div>`,
    foot: `${lanjut ? `<button class="btn btn-soft w-100" data-nav="${lanjut.nav}" data-id="${j.id_supervisi}">${lanjut.t}</button>` : ''}<button class="btn btn-primary w-100" data-act="detail" data-id="${j.id_supervisi}">Buka Detail</button>`
  });
  $('#mdlFoot').addEventListener('click', () => tutupModal(), { once: true });
};
ACT.tambahJadwal = () => formJadwal({});

/** Tombol lanjut sesuai tahap & peran. */
function aksiTahap(j) {
  const p = peran(), st = j.status_kunjungan;
  if (p === 'pengawas') return { 'Terjadwal': { nav: 'pra', t: 'Telaah Perangkat (Pra)' }, 'Pra-Observasi': { nav: 'pra', t: 'Lanjutkan Pra-Observasi' }, 'Observasi': { nav: 'observasi', t: 'Mulai Observasi Kelas' }, 'Pasca-Observasi': { nav: 'pasca', t: 'Lanjutkan Pasca-Observasi' } }[st] || null;
  if (p === 'guru' && ['Terjadwal', 'Pra-Observasi'].indexOf(st) > -1) return { nav: 'pra', t: 'Unggah Perangkat Ajar' };
  if (p === 'guru' && st === 'Selesai') return { nav: 'rtl', t: 'Lihat RTL Saya' };
  return null;
}

function formJadwal(d) {
  d = d || {};
  const j = d.id_supervisi ? S.idx.jadwal[d.id_supervisi] : null;
  const skl = S.db.sekolah.slice().sort((a, b) => a.nama_sekolah.localeCompare(b.nama_sekolah));
  const idSek = j ? j.id_sekolah : (d.id_sekolah || '');
  const tg = j ? String(j.tanggal_rencana).slice(0, 10) : (d.tanggal || hariIni());
  const jm = j ? String(j.tanggal_rencana).slice(11, 16) : '08:00';
  const kunciGuru = j && ['Terjadwal', 'Ditunda'].indexOf(j.status_kunjungan) < 0;
  modal({
    title: j ? 'Ubah Jadwal Supervisi' : 'Jadwalkan Supervisi', size: 'lg',
    body: `<form id="frmJd" novalidate><div class="row g-3">
      <div class="col-md-6"><label class="form-label" for="jd_sek">Sekolah *</label><select class="form-select" id="jd_sek" required ${kunciGuru ? 'disabled' : ''}><option value="">Pilih sekolah\u2026</option>${skl.map(s => `<option value="${s.id_sekolah}" ${s.id_sekolah === idSek ? 'selected' : ''}>${esc(s.nama_sekolah)}</option>`).join('')}</select><div class="invalid-feedback">Pilih sekolah.</div></div>
      <div class="col-md-6"><label class="form-label" for="jd_guru">Guru *</label><select class="form-select" id="jd_guru" required ${kunciGuru ? 'disabled' : ''}></select><div class="invalid-feedback">Pilih guru.</div></div>
      <div class="col-6 col-md-4"><label class="form-label" for="jd_tgl">Tanggal *</label><input class="form-control" type="date" id="jd_tgl" required value="${tg}"></div>
      <div class="col-6 col-md-3"><label class="form-label" for="jd_jam">Jam *</label><input class="form-control" type="time" id="jd_jam" required value="${jm}"></div>
      <div class="col-md-5"><label class="form-label" for="jd_kelas">Kelas *</label><input class="form-control" id="jd_kelas" required value="${esc(j ? j.kelas : '')}" placeholder="IV-A"><div class="invalid-feedback">Wajib diisi.</div></div>
      <div class="col-md-6"><label class="form-label" for="jd_mapel">Mata Pelajaran *</label><input class="form-control" id="jd_mapel" list="dlMapel" required value="${esc(j ? j.mata_pelajaran : '')}"><datalist id="dlMapel">${['Matematika', 'Bahasa Indonesia', 'IPAS', 'Pendidikan Pancasila', 'PJOK', 'Seni Budaya', 'Bahasa Inggris', 'Pendidikan Agama', 'Muatan Lokal'].map(x => `<option value="${x}">`).join('')}</datalist><div class="invalid-feedback">Wajib diisi.</div></div>
      <div class="col-md-6"><label class="form-label" for="jd_topik">Topik / Materi</label><input class="form-control" id="jd_topik" value="${esc(j ? j.topik_materi : '')}"></div>
      ${peran() === 'admin' ? `<div class="col-md-6"><label class="form-label" for="jd_pw">Pengawas</label><select class="form-select" id="jd_pw">${S.db.pengawas.filter(x => x.peran === 'pengawas').map(x => `<option value="${x.id_user}" ${j && j.id_pengawas === x.id_user ? 'selected' : ''}>${esc(x.nama)}</option>`).join('')}</select></div>` : ''}
      <div class="col-12"><div id="jdWarn" class="fs-sm tx-kuning"></div></div></div></form>`,
    foot: `${j && ['Terjadwal', 'Ditunda'].indexOf(j.status_kunjungan) > -1 ? '<button class="btn btn-danger-soft me-auto" id="btnHapusJd"><i class="ti ti-trash"></i> Hapus</button>' : ''}<button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-primary" id="btnSimpanJd"><i class="ti ti-calendar-check"></i> Simpan Jadwal</button>`
  });
  const isiGuru = () => {
    const s = $('#jd_sek').value;
    const gs = S.db.guru.filter(g => g.id_sekolah === s).sort((a, b) => a.nama_guru.localeCompare(b.nama_guru));
    const pilih = j ? j.id_guru : d.id_guru;
    $('#jd_guru').innerHTML = `<option value="">${s ? 'Pilih guru\u2026' : 'Pilih sekolah dulu'}</option>` + gs.map(g => `<option value="${g.id_guru}" ${g.id_guru === pilih ? 'selected' : ''}>${esc(g.nama_guru)} \u2014 ${esc(g.jabatan_kelas_mapel)}</option>`).join('');
  };
  const cekBentrok = () => {
    const g = $('#jd_guru').value, t = $('#jd_tgl').value;
    const ada = S.db.jadwal.filter(x => x.id_guru === g && String(x.tanggal_rencana).slice(0, 10) === t && (!j || x.id_supervisi !== j.id_supervisi));
    $('#jdWarn').innerHTML = ada.length ? '<i class="ti ti-alert-triangle"></i> Guru ini sudah memiliki jadwal pada tanggal yang sama.' : '';
    const kls = (S.idx.guru[g] || {}).jabatan_kelas_mapel || '';
    const m = kls.match(/Kelas\s+([IVX]+(?:-[A-Z])?|\d+[A-Z]?)/i);
    if (m && !$('#jd_kelas').value) $('#jd_kelas').value = m[1];
  };
  isiGuru();
  $('#jd_sek').onchange = () => { isiGuru(); cekBentrok(); };
  $('#jd_guru').onchange = cekBentrok;
  $('#jd_tgl').onchange = cekBentrok;
  if (j && $('#btnHapusJd')) $('#btnHapusJd').onclick = async () => {
    tutupModal();
    if (!await konfirmasi({ judul: 'Hapus jadwal?', isi: 'Jadwal yang belum dimulai akan dihapus permanen.', ok: 'Hapus', bahaya: true, ikon: 'ti-trash' })) return;
    hapusLokal('jadwal', j.id_supervisi); if (S.view === 'detail') kembali(); else render();
    Outbox.push('jddel:' + j.id_supervisi, 'jadwal.hapus', [j.id_supervisi], 'Hapus jadwal');
  };
  $('#btnSimpanJd').onclick = () => {
    const f = $('#frmJd');
    if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
    const g = S.idx.guru[$('#jd_guru').value];
    const rec = {
      id_supervisi: j ? j.id_supervisi : uid('SUP'), id_guru: g.id_guru, id_sekolah: g.id_sekolah,
      tanggal_rencana: $('#jd_tgl').value + ' ' + $('#jd_jam').value, kelas: $('#jd_kelas').value.trim(), mata_pelajaran: $('#jd_mapel').value.trim(), topik_materi: $('#jd_topik').value.trim()
    };
    if ($('#jd_pw')) rec.id_pengawas = $('#jd_pw').value;
    const lokal = Object.assign({}, rec, j ? {} : { tahun_ajaran: S.db.pengaturan.tahun_ajaran_aktif, semester: S.db.pengaturan.semester_aktif, status_kunjungan: 'Terjadwal', id_pengawas: rec.id_pengawas || S.db.me.id_user, tanggal_realisasi: '', link_bukti_hadir: '' });
    upsertLokal('jadwal', lokal);
    tutupModal(); renderShell(); render();
    Outbox.push('jd:' + rec.id_supervisi, 'jadwal.simpan', [rec], 'Simpan jadwal');
  };
}

// ============================================================================
// 15. UNGGAH BERKAS (kompres gambar di browser, antrean saat offline)
// ============================================================================
function kompresGambar(file, maks = 1600, q = 0.7) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width: w, height: h } = img;
      if (w > maks || h > maks) { const r = Math.min(maks / w, maks / h); w = Math.round(w * r); h = Math.round(h * r); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Gambar tidak dapat dibaca.')); };
    img.src = url;
  });
}
const keBase64 = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Berkas gagal dibaca.')); r.readAsDataURL(file); });
const MIME_OK = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

/** Siapkan & kirim satu berkas. meta: {id_supervisi, kategori, jenis}. Mengembalikan info berkas server. */
async function unggah(file, meta) {
  if (file.size > 10 * 1024 * 1024 && String(file.type).indexOf('image/') !== 0) throw new Error(file.name + ': ukuran melebihi 10 MB.');
  let mime = file.type || (/\.docx$/i.test(file.name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : /\.pdf$/i.test(file.name) ? 'application/pdf' : '');
  if (MIME_OK.indexOf(mime) < 0) throw new Error(file.name + ': format tidak didukung (PDF, DOC/DOCX, JPG, PNG).');
  let data;
  if (String(mime).indexOf('image/') === 0) { data = await kompresGambar(file); mime = 'image/jpeg'; } else data = await keBase64(file);
  const tugas = { uid: uid('UP'), id: meta.id_supervisi, payload: Object.assign({}, meta, { nama: file.name.replace(/\.(png|webp|heic)$/i, '.jpg'), mime, base64: data }), preview: (m => String(m).indexOf('image/') === 0)(mime) ? data : '' };
  return kirimUnggah(tugas);
}
function kirimUnggah(t) {
  if (!S.upQ.find(x => x.uid === t.uid)) S.upQ.push(t);
  chipSync();
  if (S.view === 'observasi' || S.view === 'pra' || S.view === 'detail') render();
  return api('berkas.unggah', [t.payload], true).then(r => {
    S.upQ = S.upQ.filter(x => x.uid !== t.uid);
    terapkan(r.data); chipSync();
    return r.data.berkas;
  }).catch(e => {
    if (!e.net) { S.upQ = S.upQ.filter(x => x.uid !== t.uid); chipSync(); render(); throw e; }
    t.gagal = true; chipSync();
    throw Object.assign(new Error('Sinyal lemah \u2014 foto disimpan sementara dan dikirim ulang otomatis.'), { antre: true });
  });
}
function prosesUpQ() { S.upQ.filter(t => t.gagal).forEach(t => { t.gagal = false; kirimUnggah(t).catch(() => { }); }); }
window.addEventListener('beforeunload', e => { if (S.upQ.length || Outbox.items.length) { e.preventDefault(); e.returnValue = ''; } });

function unggahBanyak(files, meta, btn) {
  if (btn) sibuk(btn, true, 'Mengunggah\u2026');
  let ok = 0;
  return files.reduce((p, f) => p.then(() => unggah(f, meta).then(() => { ok++; }).catch(e => toast(e.message, e.antre ? 'warn' : 'err'))), Promise.resolve())
    .then(() => { if (ok) toast(ok + ' berkas terunggah.', 'ok'); }).finally(() => { if (btn) sibuk(btn, false); });
}

/** Tile berkas (gambar/ikon) + tombol hapus opsional. */
function tileBerkas(b, opts = {}) {
  const img = String(b.mime || '').indexOf('image/') === 0 || /Foto|Bukti_Hadir/.test(b.nama || '');
  const thumb = b.preview || (b.id ? `https:\/\/drive.google.com/thumbnail?id=${encodeURIComponent(b.id)}&sz=w400` : '');
  return `<div class="file-tile ${b.up ? 'up' : ''}" ${b.id ? `data-act="pratinjau" data-fid="${esc(b.id)}" data-nama="${esc(b.nama)}" data-mime="${esc(b.mime || '')}"` : ''} title="${esc(b.nama)}">
    ${img && thumb ? `<img src="${thumb}" alt="${esc(b.nama)}" loading="lazy" onerror="this.remove()">` : `<div><i class="ti ${/pdf/.test(b.mime || '') ? 'ti-file-type-pdf' : /word|doc/.test(b.mime || '') ? 'ti-file-type-doc' : 'ti-file'}"></i><div class="truncate" style="max-width:80px">${esc(b.nama)}</div></div>`}
    ${b.up ? '<span class="spinner-border spinner-border-sm"></span>' : ''}
    ${opts.hapus && b.id ? `<button class="x" data-act="hapusBerkas" data-sup="${esc(opts.sup)}" data-kat="${esc(opts.kat)}" data-fid="${esc(b.id)}" aria-label="Hapus berkas"><i class="ti ti-x"></i></button>` : ''}</div>`;
}
function antreLokal(id, kat) { return S.upQ.filter(t => t.id === id && t.payload.kategori === kat).map(t => ({ nama: t.payload.nama, mime: t.payload.mime, preview: t.preview, up: true, jenis: t.payload.jenis })); }

ACT.pratinjau = (a, e) => { if (e.target.closest('.x')) return; pratinjau({ id: a.dataset.fid, nama: a.dataset.nama, mime: a.dataset.mime }); };
ACT.hapusBerkas = async a => {
  if (!await konfirmasi({ judul: 'Hapus berkas?', isi: 'Berkas akan dipindahkan ke sampah Google Drive.', ok: 'Hapus', bahaya: true, ikon: 'ti-trash' })) return;
  try { const r = await api('berkas.hapus', [a.dataset.sup, a.dataset.kat, a.dataset.fid]); terapkan(r.data); toast(r.message, 'ok'); } catch (e) { toast(e.message, 'err'); }
};

let _pv = null;
function pratinjau(b) {
  const img = String(b.mime || '').indexOf('image/') === 0;
  $('#pvTitle').textContent = b.nama || 'Pratinjau';
  $('#pvInfo').textContent = b.mime || '';
  $('#pvBody').innerHTML = img ? `<div class="text-center"><img src="https:\/\/drive.google.com/thumbnail?id=${encodeURIComponent(b.id)}&sz=w1600" class="img-fluid rounded-3" style="max-height:72vh" alt="${esc(b.nama)}" onerror="this.parentNode.innerHTML='<div class=&quot;empty&quot;><i class=&quot;ti ti-photo-off&quot;></i>Pratinjau tidak tersedia. Gunakan tombol Unduh.</div>'"></div>`
    : `<iframe class="preview-frame" src="https:\/\/drive.google.com/file/d/${encodeURIComponent(b.id)}/preview" title="Pratinjau ${esc(b.nama)}" allow="autoplay"></iframe>`;
  $('#pvDownload').onclick = async e => {
    const btn = e.currentTarget; sibuk(btn, true, 'Mengunduh\u2026');
    try { const r = await api('berkas.ambil', [b.id]); unduhBlob(b64keBlob(r.data.base64, r.data.mime), r.data.nama); } catch (er) { toast(er.message, 'err'); } finally { sibuk(btn, false); }
  };
  _pv = _pv || new bootstrap.Modal('#mdlPreview');
  _pv.show();
}

// ============================================================================
// 16. KARTU SKOR RUBRIK (dipakai Pra, Observasi, Pasca, Verifikasi RTL)
// ============================================================================
function kartuSkor(t, ind, nilai, kunci) {
  const v = valSkor(nilai);
  return `<div class="card-sv ind-card h-100" id="kc-${ind.kode}">
    <div class="d-flex justify-content-between align-items-center"><span class="kode">${ind.kode}</span><span class="fs-xs ${v ? 'tx-' + ['', 'merah', 'kuning', 'biru', 'hijau'][v] : 'text-muted'} fw-600">${v ? SKOR_LABEL[v] : 'Belum dinilai'}</span></div>
    <div class="judul">${esc(ind.butir_indikator)}</div><div class="fs-sm text-muted mb-3">${esc(ind.fokus_bukti)}</div>
    <div class="skor-grid">${[1, 2, 3, 4].map(n => `<button class="skor-btn ${v === n ? 'on' : ''}" data-v="${n}" data-act="skor" data-t="${t}" data-k="${ind.kode}" ${kunci ? 'disabled' : ''} aria-label="Skor ${n} ${SKOR_LABEL[n]}" aria-pressed="${v === n}">${n}</button>`).join('')}</div>
    ${v ? `<div class="deskriptor py-2 px-3 fs-sm"><b>${v} \u2014 ${SKOR_LABEL[v]}.</b> ${SKOR_DESK[v]}</div>` : ''}</div>`;
}
ACT.skor = a => {
  const t = a.dataset.t, k = a.dataset.k, v = Number(a.dataset.v);
  if (t === 'pra') { const d = drafPra(S.sel.pra); d.skor['pra_' + k.slice(-2)] = d.skor['pra_' + k.slice(-2)] === v ? '' : v; simpanDraf('pra', S.sel.pra); $('#kc-' + k).outerHTML = kartuSkor('pra', S.idx.ind[k], d.skor['pra_' + k.slice(-2)], false); ringkasPra(); }
  if (t === 'pas') { const d = drafPas(S.sel.pasca); d.skor['pas_' + k.slice(-2)] = d.skor['pas_' + k.slice(-2)] === v ? '' : v; simpanDraf('pas', S.sel.pasca); $('#kc-' + k).outerHTML = kartuSkor('pas', S.idx.ind[k], d.skor['pas_' + k.slice(-2)], false); ringkasPas(); }
  if (t === 'obs') obsSkor(v);
  if (t === 'ver') { $$('#verSkor .skor-btn').forEach(b => { b.classList.toggle('on', b === a); b.setAttribute('aria-pressed', b === a); }); $('#verSkor').dataset.v = v; }
};

/** Daftar pilih supervisi (kolom kiri Pra & Pasca). */
function daftarPilih(el, list, sel, kosong) {
  el.innerHTML = list.length ? list.map(j => { const x = sup(j.id_supervisi); return `<div class="pick ${sel === j.id_supervisi ? 'on' : ''}" data-act="pilih" data-v="${S.view}" data-id="${j.id_supervisi}"><span class="avatar sm">${inisial(x.g.nama_guru)}</span><div class="min-w-0 flex-grow-1"><div class="fw-600 truncate">${esc(x.g.nama_guru)}</div><div class="fs-xs text-muted truncate">${esc(singkatSekolah(x.s.nama_sekolah))} \u00B7 ${tgl(j.tanggal_rencana)}</div></div>${pill(j.status_kunjungan === 'Terjadwal' ? 'Baru' : j.status_kunjungan.replace('-Observasi', ''), WARNA_STATUS[j.status_kunjungan], 'no-dot')}</div>`; }).join('') : empty('ti-inbox', kosong);
}
ACT.pilih = a => { S.sel[a.dataset.v === 'pasca' ? 'pasca' : a.dataset.v] = a.dataset.id; render(); if (window.innerWidth < 992) setTimeout(() => { const w = $('#' + (a.dataset.v === 'pasca' ? 'pasWork' : 'praWork')); if (w) w.scrollIntoView({ behavior: 'smooth' }); }, 50); };

function kepalaSup(x, extra = '') {
  return `<div class="card-sv sup-head mb-3"><div class="d-flex flex-wrap justify-content-between gap-2">
    <div class="min-w-0"><div class="d-flex flex-wrap gap-2 align-items-center">${pill('Supervisi Akademik \u00B7 Semester ' + x.j.semester, 'biru', 'no-dot')}<span class="fs-xs text-muted">\u2022 ${esc(x.s.nama_sekolah)}</span></div>
    <h3 class="font-head">${esc(x.g.nama_guru)} \u2014 Kelas ${esc(x.j.kelas)} (${esc(x.j.mata_pelajaran)})</h3><div class="fs-sm text-muted">${esc(x.j.topik_materi || 'Topik belum diisi')}</div></div>
    <div class="text-end"><div class="fs-sm text-muted"><i class="ti ti-calendar"></i> ${tglPanjang(x.j.tanggal_rencana)} \u00B7 ${jam(x.j.tanggal_rencana)}</div><div class="mt-1">${pillStatus(x.j.status_kunjungan)}</div></div></div>${extra}</div>`;
}

// ============================================================================
// 17. PRA-OBSERVASI & TELAAH PERANGKAT
// ============================================================================
function drafPra(id) {
  if (!S.draf.pra[id]) { const r = S.idx.pra[id] || {}; const skor = {}; for (let i = 1; i <= 6; i++) skor['pra_' + p2(i)] = valSkor(r['pra_' + p2(i)]) || ''; S.draf.pra[id] = { skor, catatan: r.catatan_telaah || '' }; }
  return S.draf.pra[id];
}
RENDER.pra = function () {
  const p = peran();
  $('#ttlPra').textContent = p === 'pengawas' ? 'Pra-Observasi & Telaah Perangkat' : 'Perangkat Ajar';
  $('#subPra').textContent = p === 'guru' ? 'Unggah Modul Ajar/RPP, ATP, KKTP, dan LKPD paling lambat H-1 sebelum kunjungan.' : 'Telaah Modul Ajar/RPP, ATP, KKTP, dan LKPD (PRA-01 s.d. PRA-06).';
  const aktif = ['Terjadwal', 'Pra-Observasi'];
  let list = S.db.jadwal.filter(j => aktif.indexOf(j.status_kunjungan) > -1);
  if (p !== 'pengawas') list = S.db.jadwal.filter(j => j.status_kunjungan !== 'Ditunda');
  list.sort((a, b) => (aktif.indexOf(b.status_kunjungan) > -1) - (aktif.indexOf(a.status_kunjungan) > -1) || String(a.tanggal_rencana).localeCompare(b.tanggal_rencana));
  $('#praCount').textContent = list.length + ' supervisi';
  if (!S.sel.pra || !S.idx.jadwal[S.sel.pra]) S.sel.pra = list[0] ? list[0].id_supervisi : null;
  daftarPilih($('#praPick'), list, S.sel.pra, 'Tidak ada supervisi pada tahap pra-observasi.');
  const w = $('#praWork');
  if (!S.sel.pra) { w.innerHTML = `<div class="card-sv">${empty('ti-clipboard-check', 'Pilih supervisi di daftar antrean.')}</div>`; return; }
  const x = sup(S.sel.pra), j = x.j;
  const terbuka = aktif.indexOf(j.status_kunjungan) > -1;
  const berkas = parseArr((x.pra || {}).link_modul_ajar).concat(antreLokal(j.id_supervisi, 'perangkat'));
  const bolehUnggah = can('unggahPerangkat') && terbuka;
  const dd = selisihHari(j.tanggal_rencana);
  const peringatan = !parseArr((x.pra || {}).link_modul_ajar).length && dd <= 1 && terbuka ? `<div class="alert alert-warning d-flex gap-2 align-items-center fs-sm mt-3 mb-0"><i class="ti ti-alert-triangle fs-5"></i><div><b>Perangkat ajar belum diunggah</b> \u2014 batas H-1 (${dd < 0 ? 'terlewat' : dd === 0 ? 'hari ini' : 'besok'}).</div></div>` : '';
  let html = kepalaSup(x, peringatan) +
    `<div class="card-sv mb-3"><div class="card-hd"><h3><i class="ti ti-folders me-1 tx-biru"></i>Perangkat Ajar</h3><span class="fs-xs text-muted">PDF/DOCX/gambar \u00B7 maks 10 MB per berkas</span></div><div class="card-bd">` +
    PERANGKAT.map(pk => {
      const fs = berkas.filter(b => b.jenis === pk.jenis);
      return `<div class="slot"><span class="ic ic-${pk.w}"><i class="ti ${pk.ic}"></i></span><div class="flex-grow-1 min-w-0"><div class="fw-600">${pk.jenis}</div><div class="fs-xs ${fs.length ? 'tx-hijau' : 'text-muted'}">${fs.length ? fs.length + ' berkas diunggah' : 'Belum diunggah'}</div>${fs.length ? `<div class="files mt-2">${fs.map(b => tileBerkas(b, { hapus: bolehUnggah, sup: j.id_supervisi, kat: 'perangkat' })).join('')}</div>` : ''}</div>${bolehUnggah ? `<button class="btn btn-sm btn-soft flex-shrink-0" data-act="unggahPerangkat" data-jenis="${pk.jenis}"><i class="ti ti-upload"></i> Unggah</button>` : ''}</div>`;
    }).join('') + `</div></div>`;

  if (p === 'pengawas') {
    const d = drafPra(j.id_supervisi);
    html += `<div class="d-flex justify-content-between align-items-end mb-2"><div><div class="sec-title m-0">Telaah Perencanaan</div><div class="fs-sm text-muted">Skor 1\u20134 sesuai rubrik. Draf tersimpan otomatis di perangkat.</div></div><span class="pill p-biru no-dot" id="praRingkas"></span></div>
      <div class="row g-3 mb-3">${S.idx.indTahap.PRA.map(ind => `<div class="col-md-6">${kartuSkor('pra', ind, d.skor['pra_' + ind.kode.slice(-2)], !terbuka)}</div>`).join('')}</div>
      <div class="card-sv mb-3"><div class="card-bd pt-3"><label class="form-label" for="praCatatan">Catatan Telaah</label><textarea class="form-control" id="praCatatan" rows="3" ${terbuka ? '' : 'disabled'} placeholder="Catatan untuk guru tentang perangkat ajar\u2026">${esc(d.catatan)}</textarea></div></div>
      ${terbuka ? `<div class="sticky-actions"><button class="btn btn-light-soft" data-act="simpanPra"><i class="ti ti-device-floppy"></i> Simpan Draf</button><button class="btn btn-primary" data-act="kunciPra"><i class="ti ti-lock"></i> Kunci & Lanjut Observasi</button></div>` : `<div class="alert alert-success fs-sm"><i class="ti ti-lock"></i> Pra-observasi telah dikunci. <a href="javascript:void(0)" data-act="detail" data-id="${j.id_supervisi}">Lihat detail</a></div>`}`;
  } else if (x.pra && !terbuka) {
    html += `<div class="card-sv"><div class="card-hd"><h3>Hasil Telaah</h3><span class="pill p-biru no-dot">Nilai Pra ${fmtN(x.pra.nilai_pra)}</span></div><div class="card-bd">${tabelSkor('PRA', x.pra, 'pra_')}${x.pra.catatan_telaah ? `<div class="mt-3 fs-sm"><b>Catatan pengawas:</b> ${esc(x.pra.catatan_telaah)}</div>` : ''}</div></div>`;
  }
  w.innerHTML = html;
  const ct = $('#praCatatan');
  if (ct) ct.oninput = debounce(() => { drafPra(j.id_supervisi).catatan = ct.value; simpanDraf('pra', j.id_supervisi); }, 300);
  ringkasPra();
};
function ringkasPra() {
  const el = $('#praRingkas'); if (!el || !S.sel.pra) return;
  const d = drafPra(S.sel.pra), h = tahap(d.skor, 'pra_', 6);
  el.textContent = `${h.k}/6 \u00B7 Nilai ${fmtN(r2(h.t / 24 * 100))}`;
}
ACT.unggahPerangkat = a => pilihBerkas('.pdf,.doc,.docx,image/' + '*', true, fs => unggahBanyak(fs, { id_supervisi: S.sel.pra, kategori: 'perangkat', jenis: a.dataset.jenis }, a));
function kirimPra(kunci) {
  const id = S.sel.pra, d = drafPra(id);
  const payload = { id_supervisi: id, skor: Object.assign({}, d.skor), catatan: d.catatan, kunci };
  const h = tahap(d.skor, 'pra_', 6);
  upsertLokal('pra', Object.assign({ id_supervisi: id }, d.skor, { catatan_telaah: d.catatan, total_skor_pra: h.t, nilai_pra: r2(h.t / 24 * 100) }));
  upsertLokal('jadwal', { id_supervisi: id, status_kunjungan: kunci ? 'Observasi' : 'Pra-Observasi' });
  simpanSnap();
  Outbox.push('pra:' + id, 'skor.pra', [payload], kunci ? 'Kunci pra-observasi' : 'Draf pra-observasi');
}
ACT.simpanPra = () => { kirimPra(false); toast('Draf disimpan \u2014 sinkron di latar belakang.', 'info'); render(); };
ACT.kunciPra = async () => {
  const d = drafPra(S.sel.pra), h = tahap(d.skor, 'pra_', 6);
  if (h.k < 6) { toast(`Lengkapi 6 butir terlebih dahulu (${h.k}/6).`, 'warn'); return; }
  if (!await konfirmasi({ judul: 'Kunci pra-observasi?', isi: `Nilai pra-observasi <b>${fmtN(r2(h.t / 24 * 100))}</b>. Skor tidak dapat diubah setelah dikunci.`, ok: 'Kunci', ikon: 'ti-lock' })) return;
  const id = S.sel.pra;
  kirimPra(true);
  S.obs = { id, i: 0 };
  go('observasi');
};

function tabelSkor(tahapKode, rec, prefix) {
  const list = S.idx.indTahap[tahapKode] || [];
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Indikator</th><th class="text-center">Skor</th></tr></thead><tbody>${list.map(i => { const v = valSkor((rec || {})[prefix + i.kode.slice(-2)]); return `<tr><td><span class="kode">${i.kode}</span></td><td><div class="fw-600 fs-sm">${esc(i.butir_indikator)}</div><div class="fs-xs text-muted">${esc(i.aspek)}</div></td><td class="text-center">${v ? `<span class="pill no-dot p-${['', 'merah', 'kuning', 'biru', 'hijau'][v]}">${v} \u00B7 ${SKOR_LABEL[v]}</span>` : '<span class="text-muted">-</span>'}</td></tr>`; }).join('')}</tbody></table></div>`;
}

// ============================================================================
// 18. OBSERVASI KELAS (ramah ponsel, simpan lokal + sinkron otomatis)
// ============================================================================
function drafObs(id) {
  if (!S.draf.obs[id]) {
    const r = S.idx.obs[id] || {}, c = parseCatatan(r.catatan_observasi), skor = {};
    for (let i = 1; i <= 12; i++) skor['obs_' + p2(i)] = valSkor(r['obs_' + p2(i)]) || '';
    S.draf.obs[id] = { skor, per: c.per, umum: c.umum };
  }
  return S.draf.obs[id];
}
RENDER.observasi = function () {
  const list = S.db.jadwal.filter(j => j.status_kunjungan === 'Observasi').sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana));
  if (S.sel.observasi) { S.obs = { id: S.sel.observasi, i: 0 }; S.sel.observasi = null; }
  if (S.obs.id && (!S.idx.jadwal[S.obs.id] || S.idx.jadwal[S.obs.id].status_kunjungan !== 'Observasi')) S.obs.id = null;
  $('#obsPickWrap').classList.toggle('d-none', !!S.obs.id);
  $('#obsWork').classList.toggle('d-none', !S.obs.id);
  if (!S.obs.id) {
    $('#obsPick').innerHTML = list.length ? `<div class="row g-3">${list.map(j => {
      const x = sup(j.id_supervisi), d = S.draf.obs[j.id_supervisi], n = d ? tahap(d.skor, 'obs_', 12).k : tahap(x.obs, 'obs_', 12).k;
      return `<div class="col-md-6 col-xl-4"><div class="card-sv p-3 h-100" role="button" data-act="mulaiObs" data-id="${j.id_supervisi}"><div class="d-flex gap-3 align-items-center"><span class="avatar">${inisial(x.g.nama_guru)}</span><div class="min-w-0 flex-grow-1"><div class="fw-600 truncate">${esc(x.g.nama_guru)}</div><div class="fs-xs text-muted truncate">${esc(singkatSekolah(x.s.nama_sekolah))} \u00B7 Kelas ${esc(j.kelas)} \u00B7 ${esc(j.mata_pelajaran)}</div></div></div>
        <div class="d-flex justify-content-between fs-xs mt-3 mb-1"><span class="text-muted">${tgl(j.tanggal_rencana)} ${jam(j.tanggal_rencana)}</span><b>${n}/12 terisi</b></div><div class="progress-sv"><span style="width:${n / 12 * 100}%"></span></div></div></div>`;
    }).join('')}</div>` : empty('ti-eye-off', 'Belum ada supervisi yang siap diobservasi.<br><span class="fs-xs">Kunci pra-observasi terlebih dahulu.</span>', '<button class="btn btn-soft btn-sm mt-2" data-nav="pra">Ke Pra-Observasi</button>');
    return;
  }
  renderObsWork();
};
ACT.mulaiObs = a => { const d = drafObs(a.dataset.id); const kosong = [...Array(12).keys()].find(i => !d.skor['obs_' + p2(i + 1)]); S.obs = { id: a.dataset.id, i: kosong === undefined ? 0 : kosong }; render(); };
ACT.obsTutup = () => { S.obs.id = null; render(); };

function renderObsWork() {
  const x = sup(S.obs.id), d = drafObs(S.obs.id);
  const inds = S.idx.indTahap.OBS;
  const h = tahap(d.skor, 'obs_', 12);
  const foto = parseArr((x.obs || {}).link_foto_kelas).concat(antreLokal(S.obs.id, 'foto_obs'));
  const desktop = window.innerWidth >= 1200;
  $('#obsWork').innerHTML = `<div class="${desktop ? 'row g-3' : ''}"><div class="${desktop ? 'col-xl-8' : ''}"><div class="obs-wrap">
    <div class="obs-top">
      <div class="d-flex align-items-center gap-2 mb-2"><button class="btn btn-icon btn-light-soft" data-act="obsTutup" aria-label="Kembali"><i class="ti ti-arrow-left"></i></button>
        <div class="min-w-0 flex-grow-1"><div class="font-head fw-600 truncate">Observasi Kelas ${esc(x.j.kelas)}</div><div class="fs-xs text-muted truncate">${esc(x.g.nama_guru)} \u00B7 ${esc(x.j.mata_pelajaran)}</div></div>
        <span class="sync-chip ok" id="obsSync"></span></div>
      <div class="net-banner" id="netBanner"><i class="ti ti-wifi-off fs-5"></i>Sinyal lemah \u2014 data disimpan di perangkat dan akan dikirim otomatis.</div>
      <div class="d-flex justify-content-between fs-sm mb-1"><span class="text-muted">Progres Penilaian</span><b class="tx-biru" id="obsProgTx">${h.k}/12 indikator terisi</b></div>
      <div class="progress-sv mb-2"><span id="obsProg" style="width:${h.k / 12 * 100}%"></span></div>
      <div class="fase-tabs" id="obsFase"></div>
    </div>
    <div class="swipe-area" id="obsCardWrap"></div>
    <div class="card-sv mt-3"><div class="card-bd pt-3">
      <div class="fw-600 mb-2"><i class="ti ti-camera me-1"></i>Foto Kelas</div>
      <div class="files" id="obsFoto">${foto.map(b => tileBerkas(b, { hapus: true, sup: S.obs.id, kat: 'foto_obs' })).join('')}<button class="file-tile file-add" data-act="ambilFoto" aria-label="Ambil foto"><div><i class="ti ti-camera-plus"></i><div>Foto</div></div></button></div>
      <label class="form-label mt-3" for="obsUmum">Catatan Umum Observasi</label><textarea class="form-control" id="obsUmum" rows="2" placeholder="Kesan umum pembelajaran\u2026">${esc(d.umum)}</textarea>
    </div></div>
    <div class="obs-nav"><button class="btn btn-light-soft" data-act="obsPrev"><i class="ti ti-chevron-left"></i> <span class="d-none d-sm-inline">Sebelumnya</span></button><div class="dots" id="obsDots"></div><span id="obsNextWrap"></span></div>
  </div></div>${desktop ? `<div class="col-xl-4"><div class="card-sv" style="position:sticky;top:80px"><div class="card-hd"><h3>Ringkasan 12 Indikator</h3><span class="pill p-biru no-dot" id="obsNilai"></span></div><div class="card-bd" id="obsRingkas"></div></div></div>` : ''}</div>`;
  $('#obsUmum').oninput = debounce(e => { d.umum = e.target.value; obsSimpan(); }, 500);
  const sw = $('#obsCardWrap');
  let x0 = null, y0 = null;
  sw.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  sw.addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5 && !e.target.closest('textarea')) obsPindah(dx < 0 ? 1 : -1); x0 = null; }, { passive: true });
  renderObsKartu();
  chipSync();
  void inds;
}

function renderObsKartu() {
  const d = drafObs(S.obs.id), inds = S.idx.indTahap.OBS, i = Math.max(0, Math.min(11, S.obs.i)), ind = inds[i];
  if (!ind) return;
  S.obs.i = i;
  const v = valSkor(d.skor['obs_' + p2(i + 1)]);
  const fase = ['Pendahuluan', 'Inti', 'Penutup'];
  $('#obsFase').innerHTML = fase.map(f => `<button class="${ind.aspek === f ? 'on' : ''}" data-act="obsFase" data-f="${f}">${f}</button>`).join('');
  $('#obsCardWrap').innerHTML = `<div class="card-sv ind-card">
    <div class="d-flex justify-content-between align-items-center"><span class="kode">${ind.kode}</span><span class="fs-xs text-muted fw-600">Indikator ${i + 1} dari 12</span></div>
    <div class="judul" style="font-size:17px">${esc(ind.aspek)} \u2014 ${esc(ind.butir_indikator)}</div>
    <div class="fokus"><i class="ti ti-eye fs-5 tx-biru"></i><div><b>Fokus pengamatan:</b> ${esc(ind.fokus_bukti)}</div></div>
    <div class="fs-sm text-muted mb-2">Pilih Skor Pengamatan</div>
    <div class="skor-grid big">${[1, 2, 3, 4].map(n => `<button class="skor-btn ${v === n ? 'on' : ''}" data-v="${n}" data-act="skor" data-t="obs" aria-pressed="${v === n}">${n}<span class="lb">${SKOR_LABEL[n]}</span></button>`).join('')}</div>
    <div id="obsDesk">${v ? `<div class="deskriptor"><div class="h"><i class="ti ti-info-circle"></i> Deskriptor Skor ${v} \u2014 ${SKOR_LABEL[v]}</div>${SKOR_DESK[v]} <span class="text-muted">(${esc(ind.fokus_bukti)})</span></div>` : ''}</div>
    <label class="form-label mt-3" for="obsCat">Catatan cepat</label>
    <textarea class="form-control" id="obsCat" rows="2" placeholder="Contoh: murid aktif berdiskusi saat membandingkan hasil\u2026">${esc(d.per[ind.kode] || '')}</textarea></div>`;
  $('#obsCat').oninput = debounce(e => { d.per[ind.kode] = e.target.value; obsSimpan(); }, 500);
  obsPerbaruiStatus();
}

function obsPerbaruiStatus() {
  const d = drafObs(S.obs.id), h = tahap(d.skor, 'obs_', 12), inds = S.idx.indTahap.OBS;
  $('#obsProg').style.width = (h.k / 12 * 100) + '%';
  $('#obsProgTx').textContent = h.k + '/12 indikator terisi';
  $('#obsDots').innerHTML = inds.map((ind, i) => `<button class="${d.skor['obs_' + p2(i + 1)] ? 'isi' : ''} ${i === S.obs.i ? 'cur' : ''}" data-act="obsKe" data-i="${i}" aria-label="Indikator ${i + 1}">${i + 1}</button>`).join('');
  $('#obsNextWrap').innerHTML = S.obs.i < 11 ? `<button class="btn btn-primary" data-act="obsNext"><span class="d-none d-sm-inline">Berikutnya</span> <i class="ti ti-chevron-right"></i></button>` : `<button class="btn btn-primary" data-act="obsKunci" ${h.k < 12 ? 'disabled' : ''}><i class="ti ti-lock"></i> Kunci</button>`;
  const rk = $('#obsRingkas');
  if (rk) {
    $('#obsNilai').textContent = 'Nilai ' + fmtN(r2(h.t / 48 * 100));
    rk.innerHTML = inds.map((ind, i) => { const v = valSkor(d.skor['obs_' + p2(i + 1)]); return `<div class="pick ${i === S.obs.i ? 'on' : ''}" data-act="obsKe" data-i="${i}"><span class="kode">${ind.kode}</span><span class="flex-grow-1 fs-sm truncate">${esc(ind.butir_indikator)}</span>${v ? `<span class="pill no-dot p-${['', 'merah', 'kuning', 'biru', 'hijau'][v]}">${v}</span>` : '<span class="text-muted fs-xs">\u2014</span>'}</div>`; }).join('') +
      `<button class="btn btn-primary w-100 mt-3" data-act="obsKunci" ${h.k < 12 ? 'disabled' : ''}><i class="ti ti-lock"></i> Kunci Observasi (${h.k}/12)</button>`;
  }
}

function obsSkor(v) {
  const d = drafObs(S.obs.id), key = 'obs_' + p2(S.obs.i + 1);
  d.skor[key] = d.skor[key] === v ? '' : v;
  const nv = valSkor(d.skor[key]);
  $$('#obsCardWrap .skor-btn').forEach(b => { const on = Number(b.dataset.v) === nv; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const ind = S.idx.indTahap.OBS[S.obs.i];
  $('#obsDesk').innerHTML = nv ? `<div class="deskriptor"><div class="h"><i class="ti ti-info-circle"></i> Deskriptor Skor ${nv} \u2014 ${SKOR_LABEL[nv]}</div>${SKOR_DESK[nv]} <span class="text-muted">(${esc(ind.fokus_bukti)})</span></div>` : '';
  if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* abaikan */ }
  obsPerbaruiStatus();
  obsSimpan();
}

/** Simpan lokal SETIAP perubahan, sinkron server (coalesced) setelah jeda singkat. */
function obsSimpan() {
  const id = S.obs.id;
  if (!id) return;
  simpanDraf('obs', id);
  chipSyncLokal();
  obsSinkron(id);
}
function chipSyncLokal() { const ob = $('#obsSync'); if (ob) { ob.className = 'sync-chip lokal'; ob.innerHTML = '<i class="ti ti-device-mobile"></i> Tersimpan lokal'; } }
const obsSinkron = debounce(id => {
  const d = drafObs(id);
  const h = tahap(d.skor, 'obs_', 12);
  upsertLokal('obs', Object.assign({ id_supervisi: id }, d.skor, { total_skor_obs: h.t, nilai_obs: r2(h.t / 48 * 100) }));
  Outbox.push('obs:' + id, 'skor.obs', [{ id_supervisi: id, skor: Object.assign({}, d.skor), catatanPer: Object.assign({}, d.per), catatanUmum: d.umum, kunci: false }], 'diam');
}, 1500);

function obsPindah(n) { S.obs.i = Math.max(0, Math.min(11, S.obs.i + n)); renderObsKartu(); }
ACT.obsPrev = () => obsPindah(-1);
ACT.obsNext = () => obsPindah(1);
ACT.obsKe = a => { S.obs.i = Number(a.dataset.i); renderObsKartu(); };
ACT.obsFase = a => { const i = S.idx.indTahap.OBS.findIndex(x => x.aspek === a.dataset.f); if (i > -1) { S.obs.i = i; renderObsKartu(); } };
ACT.ambilFoto = () => pilihBerkas('image/' + '*', true, fs => {
  const id = S.obs.id;
  fs.forEach(f => unggah(f, { id_supervisi: id, kategori: 'foto_obs' }).then(() => { if (S.obs.id === id) renderObsFoto(); }).catch(e => { toast(e.message, e.antre ? 'warn' : 'err'); if (S.obs.id === id) renderObsFoto(); }));
  setTimeout(renderObsFoto, 300);
}, true);
function renderObsFoto() {
  const el = $('#obsFoto'); if (!el || !S.obs.id) return;
  const x = sup(S.obs.id);
  el.innerHTML = parseArr((x.obs || {}).link_foto_kelas).concat(antreLokal(S.obs.id, 'foto_obs')).map(b => tileBerkas(b, { hapus: true, sup: S.obs.id, kat: 'foto_obs' })).join('') + `<button class="file-tile file-add" data-act="ambilFoto" aria-label="Ambil foto"><div><i class="ti ti-camera-plus"></i><div>Foto</div></div></button>`;
}
ACT.obsKunci = async () => {
  const id = S.obs.id, d = drafObs(id), h = tahap(d.skor, 'obs_', 12);
  if (h.k < 12) { toast(`Lengkapi 12 indikator (${h.k}/12).`, 'warn'); return; }
  if (!await konfirmasi({ judul: 'Kunci observasi kelas?', isi: `Nilai observasi <b>${fmtN(r2(h.t / 48 * 100))}</b>. Data dikirim walau sinyal lemah (antre otomatis).`, ok: 'Kunci & Lanjut Pasca', ikon: 'ti-lock' })) return;
  obsSinkron.cancel();
  upsertLokal('obs', Object.assign({ id_supervisi: id }, d.skor, { total_skor_obs: h.t, nilai_obs: r2(h.t / 48 * 100) }));
  upsertLokal('jadwal', { id_supervisi: id, status_kunjungan: 'Pasca-Observasi', tanggal_realisasi: (S.idx.jadwal[id] || {}).tanggal_realisasi || hariIni() + ' ' + new Date().toTimeString().slice(0, 5) });
  simpanSnap();
  Outbox.push('obs:' + id, 'skor.obs', [{ id_supervisi: id, skor: Object.assign({}, d.skor), catatanPer: Object.assign({}, d.per), catatanUmum: d.umum, kunci: true }], 'Kunci observasi');
  S.obs.id = null;
  S.sel.pasca = id;
  go('pasca');
};

// ============================================================================
// 19. PASCA-OBSERVASI & RTL
// ============================================================================
function drafPas(id) {
  if (!S.draf.pas[id]) {
    const r = S.idx.pasca[id] || {}, skor = {};
    for (let i = 1; i <= 4; i++) skor['pas_' + p2(i)] = valSkor(r['pas_' + p2(i)]) || '';
    const rtl = parseJson(r.rencana_tindak_lanjut, {}) || {};
    const k = String(r.kekuatan_guru || '').split('\n').filter(Boolean), a = String(r.area_perbaikan || '').split('\n').filter(Boolean);
    S.draf.pas[id] = { skor, kekuatan: k.length ? k : ['', ''], area: a.length ? a : ['', ''], rtl: { target: rtl.target || '', strategi: rtl.strategi || '', jadwal: rtl.jadwal || '', forum: rtl.forum || 'KKG' }, tenggat: r.tenggat_rtl || tambahHari(hariIni(), 21) };
  }
  return S.draf.pas[id];
}
RENDER.pasca = function () {
  const list = S.db.jadwal.filter(j => j.status_kunjungan === 'Pasca-Observasi').sort((a, b) => String(a.tanggal_rencana).localeCompare(b.tanggal_rencana));
  $('#pasCount').textContent = list.length + ' supervisi';
  if (!S.sel.pasca || !S.idx.jadwal[S.sel.pasca] || S.idx.jadwal[S.sel.pasca].status_kunjungan !== 'Pasca-Observasi') S.sel.pasca = list[0] ? list[0].id_supervisi : null;
  daftarPilih($('#pasPick'), list, S.sel.pasca, 'Tidak ada supervisi pada tahap pasca-observasi.');
  const w = $('#pasWork');
  if (!S.sel.pasca) { w.innerHTML = `<div class="card-sv">${empty('ti-checklist', 'Belum ada supervisi menunggu coaching.')}</div>`; return; }
  const x = sup(S.sel.pasca), d = drafPas(S.sel.pasca);
  const nPra = x.pra ? Number(x.pra.nilai_pra) : nilaiPra(x.pra), nObs = x.obs ? Number(x.obs.nilai_obs) : 0;
  const daftarIsi = (key, ph) => d[key].map((v, i) => `<div class="row-i"><span class="no">${i + 1}.</span><input class="form-control" data-li="${key}" data-i="${i}" value="${esc(v)}" placeholder="${ph}">${d[key].length > 2 ? `<button class="btn btn-icon btn-sm btn-light-soft" data-act="liHapus" data-k="${key}" data-i="${i}" aria-label="Hapus"><i class="ti ti-x"></i></button>` : ''}</div>`).join('');
  w.innerHTML = kepalaSup(x, `<div class="chips" id="pasChips"></div>`) +
    `<div class="d-flex justify-content-between align-items-end mb-2"><div><div class="sec-title m-0">Refleksi & Coaching</div><div class="fs-sm text-muted">Penilaian dialog pasca-observasi PAS-01 s.d. PAS-04 (skor 1\u20134).</div></div><span class="pill p-biru no-dot" id="pasIsi"></span></div>
    <div class="row g-3 mb-2">${S.idx.indTahap.PAS.filter(i => i.kode !== 'PAS-05').map(ind => `<div class="col-md-6">${kartuSkor('pas', ind, d.skor['pas_' + ind.kode.slice(-2)], false)}</div>`).join('')}</div>
    <div class="sec-title">Temuan</div>
    <div class="row g-3 mb-3">
      <div class="col-md-6"><div class="card-sv temuan kuat h-100"><div class="card-hd"><h3><span class="ic-hijau d-inline-grid me-2" style="width:32px;height:32px;border-radius:9px;place-items:center"><i class="ti ti-thumb-up"></i></span>Kekuatan Guru</h3><button class="btn btn-sm btn-light-soft" data-act="liTambah" data-k="kekuatan"><i class="ti ti-plus"></i> Tambah</button></div><div class="card-bd list-input">${daftarIsi('kekuatan', 'Kekuatan yang teramati\u2026')}<div class="fs-xs text-muted">Minimal 2 butir.</div></div></div></div>
      <div class="col-md-6"><div class="card-sv temuan area h-100"><div class="card-hd"><h3><span class="ic-kuning d-inline-grid me-2" style="width:32px;height:32px;border-radius:9px;place-items:center"><i class="ti ti-bulb"></i></span>Area Perbaikan</h3><button class="btn btn-sm btn-light-soft" data-act="liTambah" data-k="area"><i class="ti ti-plus"></i> Tambah</button></div><div class="card-bd list-input">${daftarIsi('area', 'Hal yang perlu ditingkatkan\u2026')}<div class="fs-xs text-muted">Minimal 2 butir.</div></div></div></div>
    </div>
    <div class="card-sv mb-3"><div class="card-hd"><h3><i class="ti ti-calendar-stats tx-biru me-1"></i>Rencana Tindak Lanjut</h3></div><div class="card-bd"><div class="row g-3">
      <div class="col-md-6"><label class="form-label" for="rtTarget">Target Perbaikan *</label><input class="form-control" id="rtTarget" value="${esc(d.rtl.target)}" placeholder="Menerapkan LKPD berdiferensiasi pada 3 pertemuan"></div>
      <div class="col-md-6"><label class="form-label" for="rtStrategi">Strategi *</label><input class="form-control" id="rtStrategi" value="${esc(d.rtl.strategi)}" placeholder="Micro-teaching & telaah bersama rekan sejawat"></div>
      <div class="col-md-6"><label class="form-label" for="rtJadwal">Jadwal Pelaksanaan *</label><input class="form-control" id="rtJadwal" value="${esc(d.rtl.jadwal)}" placeholder="Minggu ke-1 s.d. ke-3 Januari"></div>
      <div class="col-md-6"><label class="form-label" for="rtTenggat">Tenggat RTL *</label><input class="form-control" type="date" id="rtTenggat" value="${esc(d.tenggat)}" min="${hariIni()}"></div>
      <div class="col-12"><label class="form-label">Forum</label><div class="forum-chips" id="rtForum">${['Kelas', 'KKG', 'Komunitas Belajar', 'Supervisi Klinis'].map(f => `<button type="button" class="${d.rtl.forum === f ? 'on' : ''}" data-act="rtForum" data-f="${f}">${f}</button>`).join('')}</div></div>
    </div></div></div>
    <div class="card-sv lock-card mb-3"><span class="ic ic-abu"><i class="ti ti-lock"></i></span><div class="flex-grow-1"><div class="fw-600">Realisasi (PAS-05) ${pill('Terkunci', 'abu', 'no-dot')}</div><div class="fs-sm text-muted">Dinilai pengawas setelah guru mengunggah bukti RTL. Nilai akhir dihitung ulang otomatis.</div></div></div>
    <div class="sticky-actions"><button class="btn btn-light-soft" data-act="simpanPas"><i class="ti ti-device-floppy"></i> Simpan Draf</button><button class="btn btn-primary" data-act="kunciPas"><i class="ti ti-send"></i> Kunci & Kirim ke Guru</button></div>`;
  const simpanDrafPas = debounce(() => simpanDraf('pas', S.sel.pasca), 300);
  $$('[data-li]', w).forEach(inp => inp.oninput = () => { d[inp.dataset.li][Number(inp.dataset.i)] = inp.value; simpanDrafPas(); });
  [['rtTarget', 'target'], ['rtStrategi', 'strategi'], ['rtJadwal', 'jadwal']].forEach(([id, k]) => { $('#' + id).oninput = e => { d.rtl[k] = e.target.value; simpanDrafPas(); }; });
  $('#rtTenggat').onchange = e => { d.tenggat = e.target.value; simpanDrafPas(); };
  ringkasPas();
  void nPra; void nObs;
};
function ringkasPas() {
  const el = $('#pasChips'); if (!el || !S.sel.pasca) return;
  const x = sup(S.sel.pasca), d = drafPas(S.sel.pasca);
  const nPra = Number((x.pra || {}).nilai_pra) || 0, nObs = Number((x.obs || {}).nilai_obs) || 0;
  const h = tahap(d.skor, 'pas_', 4), nPas = h.k ? r2(h.t / (h.k * 4) * 100) : 0;
  const est = h.k ? nilaiAkhir(nPra, nObs, nPas) : null;
  el.innerHTML = `<span class="chip-n">Pra <b>${fmtN(nPra)}</b></span><span class="chip-n">Observasi <b>${fmtN(nObs)}</b></span><span class="chip-n ${h.k < 4 ? 'p-kuning' : ''}">Pasca <b>${h.k < 4 ? '(menunggu)' : fmtN(nPas)}</b></span><span class="chip-n akhir ms-auto">Estimasi Nilai Akhir <b>${est === null ? '\u2014' : fmtN(est) + '</b> \u00B7 ' + predikat(est) + '<b>'}</b></span>`;
  const pi = $('#pasIsi'); if (pi) pi.textContent = h.k + '/4 terisi';
}
ACT.liTambah = a => { const d = drafPas(S.sel.pasca); d[a.dataset.k].push(''); simpanDraf('pas', S.sel.pasca); render(); setTimeout(() => { const l = $$(`[data-li="${a.dataset.k}"]`).pop(); if (l) l.focus(); }, 30); };
ACT.liHapus = a => { const d = drafPas(S.sel.pasca); d[a.dataset.k].splice(Number(a.dataset.i), 1); simpanDraf('pas', S.sel.pasca); render(); };
ACT.rtForum = a => { drafPas(S.sel.pasca).rtl.forum = a.dataset.f; simpanDraf('pas', S.sel.pasca); $$('#rtForum button').forEach(b => b.classList.toggle('on', b === a)); };
function kirimPas(kunci) {
  const id = S.sel.pasca, d = drafPas(id);
  const payload = { id_supervisi: id, skor: Object.assign({}, d.skor), kekuatan: d.kekuatan.filter(s => s.trim()), area: d.area.filter(s => s.trim()), rtl: Object.assign({}, d.rtl), tenggat: d.tenggat, kunci };
  const h = tahap(d.skor, 'pas_', 4);
  upsertLokal('pasca', Object.assign({ id_supervisi: id }, d.skor, { kekuatan_guru: payload.kekuatan.join('\n'), area_perbaikan: payload.area.join('\n'), rencana_tindak_lanjut: JSON.stringify(payload.rtl), tenggat_rtl: d.tenggat, status_rtl: (S.idx.pasca[id] || {}).status_rtl || 'Belum Mulai', total_skor_pasca: h.t, nilai_pasca: h.k ? r2(h.t / 16 * 100) : '' }));
  if (kunci) {
    upsertLokal('jadwal', { id_supervisi: id, status_kunjungan: 'Selesai' });
    const x = sup(id), na = nilaiAkhir(Number((x.pra || {}).nilai_pra) || 0, Number((x.obs || {}).nilai_obs) || 0, r2(h.t / 16 * 100));
    upsertLokal('rekap', { id_supervisi: id, id_sekolah: x.j.id_sekolah, id_guru: x.j.id_guru, nilai_akhir: na, predikat_mutu: predikat(na), aspek_terlemah: '', link_pdf_berita_acara: '' });
  }
  simpanSnap();
  Outbox.push('pas:' + id, 'skor.pasca', [payload], kunci ? 'Kunci pasca-observasi' : 'Draf pasca-observasi');
}
ACT.simpanPas = () => { kirimPas(false); toast('Draf disimpan \u2014 sinkron di latar belakang.', 'info'); };
ACT.kunciPas = async () => {
  const d = drafPas(S.sel.pasca), h = tahap(d.skor, 'pas_', 4), e = [];
  if (h.k < 4) e.push(`PAS-01 s.d. PAS-04 (${h.k}/4)`);
  if (d.kekuatan.filter(s => s.trim()).length < 2) e.push('minimal 2 kekuatan');
  if (d.area.filter(s => s.trim()).length < 2) e.push('minimal 2 area perbaikan');
  if (!d.rtl.target.trim() || !d.rtl.strategi.trim() || !d.rtl.jadwal.trim()) e.push('target, strategi, jadwal RTL');
  if (!d.tenggat) e.push('tenggat RTL');
  if (e.length) { toast('Lengkapi: ' + e.join(', ') + '.', 'warn', 5000); return; }
  if (!await konfirmasi({ judul: 'Kunci & kirim ke guru?', isi: 'Nilai akhir dihitung, <b>berita acara PDF</b> diterbitkan, dan ringkasan hasil dikirim ke guru & kepala sekolah.', ok: 'Kunci & Kirim', ikon: 'ti-send' })) return;
  const id = S.sel.pasca;
  kirimPas(true);
  go('detail', { id });
};

// ============================================================================
// 20. PEMANTAUAN RTL
// ============================================================================
RENDER.rtl = function () {
  $('#ttlRtl').textContent = judulMenu('rtl');
  const q = (S.f.qRtl || '').toLowerCase(), skl = S.f.fRtlSekolah || '', telat = !!S.f.fRtlTelat;
  const items = S.db.pasca.filter(ps => { const j = S.idx.jadwal[ps.id_supervisi]; return j && j.status_kunjungan === 'Selesai'; }).map(ps => sup(ps.id_supervisi))
    .filter(x => (!skl || x.j.id_sekolah === skl) && (!q || (x.g.nama_guru + ' ' + x.s.nama_sekolah).toLowerCase().indexOf(q) > -1) && (!telat || (x.pas.status_rtl !== 'Selesai' && x.pas.tenggat_rtl && selisihHari(x.pas.tenggat_rtl) < 0)));
  const sel = items.filter(x => x.pas.status_rtl === 'Selesai').length;
  $('#rtlPersen').textContent = items.length ? `${Math.round(sel / items.length * 100)}% selesai \u00B7 ${sel}/${items.length}` : 'Belum ada RTL';
  $('#rtlBoard').innerHTML = STATUS_RTL.map(st => {
    const kol = items.filter(x => (x.pas.status_rtl || 'Belum Mulai') === st).sort((a, b) => String(a.pas.tenggat_rtl).localeCompare(b.pas.tenggat_rtl));
    return `<div class="kan-col"><h4><span>${pill(st, WARNA_RTL[st])}</span><span class="text-muted fs-xs">${kol.length}</span></h4>${kol.map(x => {
      const rtl = parseJson(x.pas.rencana_tindak_lanjut, {}) || {}, dd = x.pas.tenggat_rtl ? selisihHari(x.pas.tenggat_rtl) : null, bukti = parseArr(x.pas.link_bukti_rtl).length;
      return `<div class="kan-item" data-act="bukaRtl" data-id="${x.j.id_supervisi}"><div class="d-flex gap-2 align-items-center mb-2"><span class="avatar sm">${inisial(x.g.nama_guru)}</span><div class="min-w-0"><div class="fw-600 fs-sm truncate">${esc(x.g.nama_guru)}</div><div class="fs-xs text-muted truncate">${esc(singkatSekolah(x.s.nama_sekolah))}</div></div></div>
        <div class="fs-sm mb-2" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(rtl.target || '-')}</div>
        <div class="d-flex justify-content-between fs-xs"><span class="${dd !== null && dd < 0 && st !== 'Selesai' ? 'overdue' : 'text-muted'}"><i class="ti ti-clock"></i> ${tgl(x.pas.tenggat_rtl)}${dd !== null && dd < 0 && st !== 'Selesai' ? ' (lewat)' : ''}</span><span class="text-muted"><i class="ti ti-paperclip"></i> ${bukti}</span></div></div>`;
    }).join('') || '<div class="text-center text-muted fs-xs py-3">Kosong</div>'}</div>`;
  }).join('');
  if (S.sel.rtl && S.idx.pasca[S.sel.rtl]) { const id = S.sel.rtl; S.sel.rtl = null; setTimeout(() => bukaRtl(id), 50); }
};
ACT.bukaRtl = a => bukaRtl(a.dataset.id);
function bukaRtl(id) {
  const x = sup(id); if (!x || !x.pas) return;
  const p = peran(), ps = x.pas, rtl = parseJson(ps.rencana_tindak_lanjut, {}) || {};
  const bukti = parseArr(ps.link_bukti_rtl).concat(antreLokal(id, 'bukti_rtl'));
  const bolehUnggah = can('unggahRtl') && ps.status_rtl !== 'Selesai' && (p !== 'guru' || x.j.id_guru === S.db.me.id_guru);
  const verif = can('verifikasi') && ps.status_rtl === 'Menunggu Verifikasi';
  modal({
    title: 'Rencana Tindak Lanjut', size: 'lg',
    body: `<div class="d-flex gap-3 align-items-center mb-3"><span class="avatar">${inisial(x.g.nama_guru)}</span><div class="min-w-0 flex-grow-1"><div class="fw-600">${esc(x.g.nama_guru)}</div><div class="fs-sm text-muted">${esc(x.s.nama_sekolah)} \u00B7 Kelas ${esc(x.j.kelas)} ${esc(x.j.mata_pelajaran)}</div></div>${pillRtl(ps.status_rtl)}</div>
      <dl class="kv mb-3"><dt>Target</dt><dd>${esc(rtl.target || '-')}</dd><dt>Strategi</dt><dd>${esc(rtl.strategi || '-')}</dd><dt>Jadwal</dt><dd>${esc(rtl.jadwal || '-')}</dd><dt>Forum</dt><dd>${esc(rtl.forum || '-')}</dd><dt>Tenggat</dt><dd>${tglPanjang(ps.tenggat_rtl)}</dd><dt>Area perbaikan</dt><dd>${esc(String(ps.area_perbaikan || '-').split('\n').join(' \u2022 '))}</dd></dl>
      <div class="fw-600 mb-2">Bukti RTL</div><div class="files mb-3" id="rtlBukti">${bukti.map(b => tileBerkas(b, { hapus: bolehUnggah, sup: id, kat: 'bukti_rtl' })).join('')}${bolehUnggah ? `<button class="file-tile file-add" data-act="unggahBuktiRtl" data-id="${id}"><div><i class="ti ti-upload"></i><div>Unggah</div></div></button>` : ''}${!bukti.length && !bolehUnggah ? '<div class="text-muted fs-sm">Belum ada bukti.</div>' : ''}</div>
      ${verif ? `<div class="card-sv p-3" style="background:var(--sv-surface-2)"><div class="fw-600 mb-1"><span class="kode me-1">PAS-05</span>Realisasi Rencana Tindak Lanjut</div><div class="fs-sm text-muted mb-2">${esc((S.idx.ind['PAS-05'] || {}).fokus_bukti || '')}</div>
        <div class="skor-grid mb-2" id="verSkor">${[1, 2, 3, 4].map(n => `<button class="skor-btn" data-v="${n}" data-act="skor" data-t="ver">${n}<span class="lb">${SKOR_LABEL[n]}</span></button>`).join('')}</div>
        <label class="form-label" for="verCat">Catatan verifikasi</label><textarea class="form-control" id="verCat" rows="2" placeholder="Wajib diisi bila bukti dikembalikan"></textarea></div>` : ''}
      ${ps.status_rtl === 'Selesai' ? `<div class="alert alert-success fs-sm mb-0"><i class="ti ti-circle-check"></i> RTL terverifikasi. PAS-05 = <b>${esc(ps.pas_05)}</b>, nilai akhir ${fmtN((x.rk || {}).nilai_akhir)} (${esc((x.rk || {}).predikat_mutu || '-')}).</div>` : ''}`,
    foot: `<button class="btn btn-light-soft me-auto" data-act="detail" data-id="${id}">Detail Supervisi</button>` +
      (p === 'guru' && bolehUnggah && ps.status_rtl === 'Belum Mulai' ? `<button class="btn btn-soft" data-act="rtlStatus" data-id="${id}" data-s="Berjalan"><i class="ti ti-player-play"></i> Tandai Berjalan</button>` : '') +
      (p === 'guru' && bolehUnggah && parseArr(ps.link_bukti_rtl).length && ps.status_rtl !== 'Menunggu Verifikasi' ? `<button class="btn btn-primary" data-act="rtlStatus" data-id="${id}" data-s="Menunggu Verifikasi"><i class="ti ti-send"></i> Ajukan Verifikasi</button>` : '') +
      (verif ? `<button class="btn btn-danger-soft" data-act="rtlTolak" data-id="${id}"><i class="ti ti-arrow-back-up"></i> Kembalikan</button><button class="btn btn-primary" data-act="rtlSetuju" data-id="${id}"><i class="ti ti-checks"></i> Setujui & Nilai</button>` : '')
  });
  $('#mdlFoot').addEventListener('click', e => { if (e.target.closest('[data-act="detail"]')) tutupModal(); }, { once: true });
}
ACT.unggahBuktiRtl = a => pilihBerkas('.pdf,.doc,.docx,image/' + '*', true, fs => unggahBanyak(fs, { id_supervisi: a.dataset.id, kategori: 'bukti_rtl' }).then(() => { if ($('#mdl').classList.contains('show')) bukaRtl(a.dataset.id); }));
ACT.rtlStatus = a => {
  upsertLokal('pasca', { id_supervisi: a.dataset.id, status_rtl: a.dataset.s });
  Outbox.push('rtl:' + a.dataset.id, 'rtl.status', [a.dataset.id, a.dataset.s], 'Status RTL');
  tutupModal(); render();
};
ACT.rtlSetuju = a => {
  const v = Number(($('#verSkor') || {}).dataset ? $('#verSkor').dataset.v : 0);
  if (!v) { toast('Pilih skor PAS-05 (1\u20134).', 'warn'); return; }
  const id = a.dataset.id, x = sup(id);
  const pas = Object.assign({}, x.pas, { pas_05: v, status_rtl: 'Selesai' });
  const np = nilaiPas(pas), na = nilaiAkhir(Number((x.pra || {}).nilai_pra) || 0, Number((x.obs || {}).nilai_obs) || 0, np);
  upsertLokal('pasca', { id_supervisi: id, pas_05: v, status_rtl: 'Selesai', nilai_pasca: np });
  if (x.rk) upsertLokal('rekap', { id_supervisi: id, nilai_akhir: na, predikat_mutu: predikat(na) });
  Outbox.push('ver:' + id, 'rtl.verifikasi', [{ id_supervisi: id, setuju: true, pas_05: v, catatan: $('#verCat').value }], 'Verifikasi RTL');
  tutupModal(); render();
};
ACT.rtlTolak = a => {
  const cat = $('#verCat').value.trim();
  if (!cat) { $('#verCat').classList.add('is-invalid'); toast('Isi catatan alasan pengembalian.', 'warn'); return; }
  upsertLokal('pasca', { id_supervisi: a.dataset.id, status_rtl: 'Berjalan' });
  Outbox.push('ver:' + a.dataset.id, 'rtl.verifikasi', [{ id_supervisi: a.dataset.id, setuju: false, catatan: cat }], 'Kembalikan RTL');
  tutupModal(); render();
};

// ============================================================================
// 21. DETAIL SUPERVISI
// ============================================================================
RENDER.detail = function () {
  const id = S.sel.detail, x = id && sup(id);
  const box = $('#detailBox');
  if (!x) { box.innerHTML = `<div class="card-sv">${empty('ti-file-unknown', 'Data supervisi tidak ditemukan.', '<button class="btn btn-soft btn-sm mt-2" data-act="kembali">Kembali</button>')}</div>`; return; }
  const j = x.j, p = peran();
  const urut = ['Terjadwal', 'Pra-Observasi', 'Observasi', 'Pasca-Observasi', 'Selesai'];
  const pos = urut.indexOf(j.status_kunjungan);
  const ic = ['ti-calendar', 'ti-clipboard-text', 'ti-eye', 'ti-messages', 'ti-flag'];
  const lanjut = aksiTahap(j);
  const baPending = j.status_kunjungan === 'Selesai' && (!x.rk || !x.rk.link_pdf_berita_acara) && Outbox.pending('pas:' + id);
  const tombol = [];
  if (lanjut) tombol.push(`<button class="btn btn-primary" data-nav="${lanjut.nav}" data-id="${id}"><i class="ti ti-player-play"></i> ${lanjut.t}</button>`);
  if (j.status_kunjungan === 'Selesai') {
    if (x.rk && x.rk.link_pdf_berita_acara) tombol.push(`<button class="btn btn-primary" data-act="lihatBA" data-id="${id}"><i class="ti ti-file-type-pdf"></i> Berita Acara PDF</button>`);
    else if (baPending) tombol.push(`<button class="btn btn-primary" disabled><span class="spinner-border"></span> Menerbitkan berita acara\u2026</button>`);
    else tombol.push(`<button class="btn btn-primary" data-act="terbitBA" data-id="${id}"><i class="ti ti-file-plus"></i> Terbitkan Berita Acara</button>`);
    if (can('jadwal') && x.rk && x.rk.link_pdf_berita_acara) tombol.push(`<button class="btn btn-light-soft" data-act="terbitBA" data-id="${id}" data-paksa="1"><i class="ti ti-refresh"></i> Terbit Ulang</button>`);
    tombol.push(`<button class="btn btn-light-soft" data-act="bukaRtlDetail" data-id="${id}"><i class="ti ti-target-arrow"></i> RTL</button>`);
  }
  if (can('jadwal')) {
    if (['Terjadwal', 'Pra-Observasi', 'Observasi', 'Ditunda'].indexOf(j.status_kunjungan) > -1) tombol.push(`<button class="btn btn-light-soft" data-act="ubahJadwal" data-id="${id}"><i class="ti ti-pencil"></i> Ubah Jadwal</button>`);
    if (['Terjadwal', 'Pra-Observasi', 'Observasi'].indexOf(j.status_kunjungan) > -1) tombol.push(`<button class="btn btn-light-soft" data-act="tunda" data-id="${id}"><i class="ti ti-player-pause"></i> Tunda</button>`);
    if (j.status_kunjungan === 'Ditunda') tombol.push(`<button class="btn btn-soft" data-act="aktifkan" data-id="${id}"><i class="ti ti-player-play"></i> Aktifkan Kembali</button>`);
  }
  const nPra = x.pra ? x.pra.nilai_pra : '', nObs = x.obs ? x.obs.nilai_obs : '', nPas = x.pas ? x.pas.nilai_pasca : '';
  const hadir = parseArr(j.link_bukti_hadir).concat(antreLokal(id, 'bukti_hadir'));
  const perangkat = parseArr((x.pra || {}).link_modul_ajar), foto = parseArr((x.obs || {}).link_foto_kelas), bukti = parseArr((x.pas || {}).link_bukti_rtl);
  const cat = parseCatatan((x.obs || {}).catatan_observasi);
  const rtl = parseJson((x.pas || {}).rencana_tindak_lanjut, null);
  const blok = (judul, isi) => `<div class="card-sv mb-3"><div class="card-hd"><h3>${judul}</h3></div><div class="card-bd">${isi}</div></div>`;
  const tampilSkor = (p === 'guru' || p === 'kepsek' || isStaf());
  box.innerHTML = `<div class="d-flex align-items-center gap-2 mb-3"><button class="btn btn-icon btn-light-soft" data-act="kembali" aria-label="Kembali"><i class="ti ti-arrow-left"></i></button><span class="text-muted fs-sm">ID ${esc(id)}</span></div>` +
    kepalaSup(x, `<div class="tl mt-3">${urut.map((s, i) => `<div class="st ${j.status_kunjungan === 'Ditunda' ? '' : i < pos || j.status_kunjungan === 'Selesai' ? 'done' : i === pos ? 'cur' : ''}"><div class="b"><i class="ti ${i < pos || j.status_kunjungan === 'Selesai' ? 'ti-check' : ic[i]}"></i></div>${s}</div>`).join('')}</div>
      ${j.status_kunjungan === 'Ditunda' ? '<div class="alert alert-secondary fs-sm mt-2 mb-0"><i class="ti ti-player-pause"></i> Supervisi sedang ditunda.</div>' : ''}
      <div class="d-flex flex-wrap gap-2 mt-3">${tombol.join('')}</div>`) +
    `<div class="row g-3"><div class="col-xl-8">` +
    (tampilSkor ? blok('Rekap Nilai', `<div class="chips mt-0"><span class="chip-n">Pra <b>${fmtN(nPra)}</b></span><span class="chip-n">Observasi <b>${fmtN(nObs)}</b></span><span class="chip-n">Pasca <b>${fmtN(nPas)}</b>${x.pas && !valSkor(x.pas.pas_05) && x.pas.nilai_pasca !== '' ? ' <span class="fs-xs">(sementara)</span>' : ''}</span>${x.rk ? `<span class="chip-n akhir">Nilai Akhir <b>${fmtN(x.rk.nilai_akhir)}</b></span>` : ''}</div>
      ${x.rk ? `<dl class="kv mt-3 mb-0"><dt>Predikat</dt><dd>${pillPred(x.rk.predikat_mutu)}</dd><dt>Rekomendasi</dt><dd>${esc(REKOM[x.rk.predikat_mutu] || '-')}</dd><dt>Aspek terlemah</dt><dd>${esc(x.rk.aspek_terlemah || '-')}</dd></dl>` : '<div class="fs-sm text-muted mt-2">Nilai akhir tersedia setelah pasca-observasi dikunci.</div>'}`) : '') +
    (x.pra ? blok('Pra-Observasi \u00B7 Telaah Perencanaan', tabelSkor('PRA', x.pra, 'pra_') + (x.pra.catatan_telaah ? `<div class="mt-3 fs-sm"><b>Catatan telaah:</b> ${esc(x.pra.catatan_telaah)}</div>` : '')) : '') +
    (x.obs ? blok('Observasi Kelas', tabelSkor('OBS', x.obs, 'obs_') + (Object.keys(cat.per).length || cat.umum ? `<div class="mt-3 fs-sm"><b>Catatan observasi:</b><ul class="mb-0 mt-1">${Object.keys(cat.per).sort().map(k => `<li><span class="kode">${k}</span> ${esc(cat.per[k])}</li>`).join('')}${cat.umum ? `<li>${esc(cat.umum)}</li>` : ''}</ul></div>` : '')) : '') +
    (x.pas ? blok('Pasca-Observasi & Coaching', tabelSkor('PAS', x.pas, 'pas_') + `<div class="row g-3 mt-1"><div class="col-md-6"><div class="fw-600 tx-hijau mb-1"><i class="ti ti-thumb-up"></i> Kekuatan</div><ol class="fs-sm ps-3 mb-0">${String(x.pas.kekuatan_guru || '').split('\n').filter(Boolean).map(s => `<li>${esc(s)}</li>`).join('') || '<li class="text-muted">-</li>'}</ol></div><div class="col-md-6"><div class="fw-600 tx-kuning mb-1"><i class="ti ti-bulb"></i> Area Perbaikan</div><ol class="fs-sm ps-3 mb-0">${String(x.pas.area_perbaikan || '').split('\n').filter(Boolean).map(s => `<li>${esc(s)}</li>`).join('') || '<li class="text-muted">-</li>'}</ol></div></div>
      ${rtl ? `<div class="mt-3 p-3 rounded-3" style="background:var(--sv-surface-2)"><div class="fw-600 mb-2"><i class="ti ti-target-arrow tx-biru"></i> RTL ${pillRtl(x.pas.status_rtl)}</div><dl class="kv mb-0"><dt>Target</dt><dd>${esc(rtl.target)}</dd><dt>Strategi</dt><dd>${esc(rtl.strategi)}</dd><dt>Jadwal</dt><dd>${esc(rtl.jadwal)}</dd><dt>Forum</dt><dd>${esc(rtl.forum)}</dd><dt>Tenggat</dt><dd>${tglPanjang(x.pas.tenggat_rtl)}</dd></dl></div>` : ''}`) : '') +
    `</div><div class="col-xl-4">` +
    blok('Informasi', `<dl class="kv mb-0"><dt>Sekolah</dt><dd>${esc(x.s.nama_sekolah)}</dd><dt>Gugus</dt><dd>${esc(x.s.gugus || '-')}</dd><dt>Guru</dt><dd>${esc(x.g.nama_guru)}<div class="fs-xs text-muted">${esc(x.g.nip || 'Non-ASN')}</div></dd><dt>Pengawas</dt><dd>${esc(x.pw.nama)}</dd><dt>Tahun Ajaran</dt><dd>${esc(j.tahun_ajaran)} \u00B7 ${esc(j.semester)}</dd><dt>Rencana</dt><dd>${tglPanjang(j.tanggal_rencana)} ${jam(j.tanggal_rencana)}</dd><dt>Realisasi</dt><dd>${j.tanggal_realisasi ? tglPanjang(j.tanggal_realisasi) + ' ' + jam(j.tanggal_realisasi) : '-'}</dd></dl>`) +
    blok('Bukti Hadir Pengawas', `<div class="files">${hadir.map(b => tileBerkas(b)).join('')}${can('jadwal') && j.status_kunjungan !== 'Selesai' ? `<button class="file-tile file-add" data-act="buktiHadir" data-id="${id}"><div><i class="ti ti-camera"></i><div>Foto</div></div></button>` : ''}</div>${hadir.length ? `<div class="fs-xs text-muted mt-2">Cap waktu: ${esc(hadir[hadir.length - 1].waktu || 'mengunggah\u2026')}</div>` : !can('jadwal') ? '<div class="text-muted fs-sm">Belum ada.</div>' : ''}`) +
    blok('Berkas', `<div class="fs-sm fw-600 mb-1">Perangkat Ajar (${perangkat.length})</div><div class="files mb-3">${perangkat.map(b => tileBerkas(b)).join('') || '<span class="text-muted fs-sm">-</span>'}</div><div class="fs-sm fw-600 mb-1">Foto Observasi (${foto.length})</div><div class="files mb-3">${foto.map(b => tileBerkas(b)).join('') || '<span class="text-muted fs-sm">-</span>'}</div><div class="fs-sm fw-600 mb-1">Bukti RTL (${bukti.length})</div><div class="files">${bukti.map(b => tileBerkas(b)).join('') || '<span class="text-muted fs-sm">-</span>'}</div>`) +
    `</div></div>`;
};
ACT.ubahJadwal = a => formJadwal({ id_supervisi: a.dataset.id });
ACT.bukaRtlDetail = a => bukaRtl(a.dataset.id);
ACT.tunda = async a => {
  if (!await konfirmasi({ judul: 'Tunda supervisi?', isi: 'Status menjadi Ditunda dan dapat diaktifkan kembali kapan saja.', ok: 'Tunda', ikon: 'ti-player-pause' })) return;
  upsertLokal('jadwal', { id_supervisi: a.dataset.id, status_kunjungan: 'Ditunda' }); render();
  Outbox.push('st:' + a.dataset.id, 'jadwal.status', [a.dataset.id, 'Ditunda'], 'Tunda supervisi');
};
ACT.aktifkan = a => { Outbox.push('st:' + a.dataset.id, 'jadwal.status', [a.dataset.id, 'Aktifkan'], 'Aktifkan supervisi'); toast('Mengaktifkan kembali\u2026', 'info'); };
ACT.buktiHadir = a => pilihBerkas('image/' + '*', false, fs => unggahBanyak(fs, { id_supervisi: a.dataset.id, kategori: 'bukti_hadir' }), true);
ACT.lihatBA = a => { const rk = S.idx.rekap[a.dataset.id]; const fid = (String(rk.link_pdf_berita_acara).match(/[-\w]{25,}/) || [''])[0]; pratinjau({ id: fid, nama: 'Berita Acara \u2014 ' + sup(a.dataset.id).g.nama_guru + '.pdf', mime: 'application/pdf' }); };
ACT.terbitBA = async a => {
  sibuk(a, true, 'Menerbitkan PDF\u2026');
  try { const r = await api('dok.beritaAcara', [a.dataset.id, !!a.dataset.paksa]); terapkan(r.data); toast(r.message || 'Berita acara siap.', 'ok'); ACT.lihatBA(a); }
  catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); }
};

// ============================================================================
// 22. PUSAT LAPORAN
// ============================================================================
function barisLaporan() {
  const q = (S.f.qLap || '').toLowerCase(), pr = S.f.fLapPred || '', rt = S.f.fLapRtl || '';
  return saringJadwal('Lap').filter(j => j.status_kunjungan !== 'Ditunda').map(j => {
    const x = sup(j.id_supervisi);
    return { id: j.id_supervisi, x, tanggal: String(j.tanggal_realisasi || j.tanggal_rencana).slice(0, 10), guru: x.g.nama_guru, nip: x.g.nip || '', sekolah: x.s.nama_sekolah, gugus: x.s.gugus || '', kelas: j.kelas, mapel: j.mata_pelajaran, ta: j.tahun_ajaran, sem: j.semester,
      pra: x.pra ? Number(x.pra.nilai_pra) : null, obs: x.obs ? Number(x.obs.nilai_obs) : null, pas: x.pas && x.pas.nilai_pasca !== '' ? Number(x.pas.nilai_pasca) : null,
      akhir: x.rk ? Number(x.rk.nilai_akhir) : null, pred: x.rk ? x.rk.predikat_mutu : '', status: j.status_kunjungan, rtl: x.pas && j.status_kunjungan === 'Selesai' ? x.pas.status_rtl : '', lemah: x.rk ? x.rk.aspek_terlemah : '' };
  }).filter(r => (!pr || r.pred === pr) && (!rt || r.rtl === rt) && (!q || (r.guru + ' ' + r.sekolah + ' ' + r.mapel + ' ' + r.kelas).toLowerCase().indexOf(q) > -1));
}
RENDER.laporan = function () {
  $$('#lapTabs button').forEach(b => b.classList.toggle('on', b.dataset.lt === S.lapTab));
  ['data', 'grafik', 'arsip'].forEach(t => $('#lt-' + t).classList.toggle('d-none', S.lapTab !== t));
  if (S.lapTab === 'data') renderLapData();
  if (S.lapTab === 'grafik') renderLapGrafik();
  if (S.lapTab === 'arsip') renderLapArsip();
};
function renderLapData() {
  const rows = barisLaporan(), s = S.sort.lap;
  rows.sort((a, b) => {
    const va = a[s.k], vb = b[s.k];
    if (va === vb) return 0;
    if (va === null || va === '') return 1;           // nilai kosong selalu di bawah
    if (vb === null || vb === '') return -1;
    return (typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb))) * s.d;
  });
  const h = halaman(rows, 'laporan', 15);
  const th = (k, t) => `<th class="sortable" data-act="sort" data-k="${k}">${t} ${s.k === k ? `<i class="ti ti-arrow-${s.d > 0 ? 'up' : 'down'}"></i>` : ''}</th>`;
  const ag = can('agregat'), pdfSek = isStaf() || peran() === 'kepsek';
  $('#lapExport').innerHTML = `<span class="fs-sm text-muted align-self-center me-1">${rows.length} baris \u00B7</span>
    <div class="dropdown"><button class="btn btn-sm btn-soft dropdown-toggle" data-bs-toggle="dropdown"><i class="ti ti-file-spreadsheet"></i> Excel</button><ul class="dropdown-menu">
      <li><a class="dropdown-item" href="javascript:void(0)" data-act="xlsGuru">Rekap per Guru</a></li>${peran() !== 'guru' ? '<li><a class="dropdown-item" href="javascript:void(0)" data-act="xlsSekolah">Rekap per Sekolah</a></li>' : ''}
      ${ag ? '<li><a class="dropdown-item" href="javascript:void(0)" data-act="xlsAgregat">Agregat Kecamatan (Bulanan & Semesteran)</a></li>' : ''}<li><a class="dropdown-item" href="javascript:void(0)" data-act="xlsRtl">Daftar RTL</a></li></ul></div>
    <div class="dropdown"><button class="btn btn-sm btn-soft dropdown-toggle" data-bs-toggle="dropdown"><i class="ti ti-file-type-pdf"></i> PDF</button><ul class="dropdown-menu">
      <li><a class="dropdown-item" href="javascript:void(0)" data-act="pdfGuru">Rekap per Guru</a></li>${pdfSek ? '<li><a class="dropdown-item" href="javascript:void(0)" data-act="pdfSekolah">Rekap Mutu Sekolah</a></li>' : ''}
      ${ag ? '<li><a class="dropdown-item" href="javascript:void(0)" data-act="pdfAgregat">Agregat Kecamatan</a></li>' : ''}<li><a class="dropdown-item" href="javascript:void(0)" data-act="pdfRtl">Daftar RTL</a></li></ul></div>`;
  $('#tblLap').innerHTML = rows.length ? `<thead><tr>${th('tanggal', 'Tanggal')}${th('guru', 'Guru')}${peran() !== 'guru' ? th('sekolah', 'Sekolah') : ''}<th>Kelas/Mapel</th>${th('pra', 'Pra')}${th('obs', 'Obs')}${th('pas', 'Pasca')}${th('akhir', 'Nilai Akhir')}${th('pred', 'Predikat')}${th('rtl', 'RTL')}</tr></thead><tbody>` +
    h.rows.map(r => `<tr class="click" data-act="detail" data-id="${r.id}"><td data-l="Tanggal">${tgl(r.tanggal)}</td><td class="td-main" data-l="Guru">${esc(r.guru)}</td>${peran() !== 'guru' ? `<td data-l="Sekolah">${esc(singkatSekolah(r.sekolah))}</td>` : ''}<td data-l="Kelas/Mapel" class="fs-sm">${esc(r.kelas)} \u00B7 ${esc(r.mapel)}</td><td data-l="Pra" class="mono">${fmtN(r.pra)}</td><td data-l="Obs" class="mono">${fmtN(r.obs)}</td><td data-l="Pasca" class="mono">${fmtN(r.pas)}</td><td data-l="Nilai Akhir" class="mono fw-600">${fmtN(r.akhir)}</td><td data-l="Predikat">${r.pred ? pillPred(r.pred) : pillStatus(r.status)}</td><td data-l="RTL">${pillRtl(r.rtl)}</td></tr>`).join('') + '</tbody>'
    : `<tbody><tr><td>${empty('ti-table-off', 'Tidak ada data pada filter ini.')}</td></tr></tbody>`;
  pager($('#pgLap'), h, 'laporan');
}

function periodeTeks() { const f = S.f; return [f.fLapTA ? 'TA ' + f.fLapTA : 'Semua TA', f.fLapSem ? 'Semester ' + f.fLapSem : '', f.fLapGugus || '', f.fLapSekolah ? (S.idx.sekolah[f.fLapSekolah] || {}).nama_sekolah : ''].filter(Boolean).join(' \u00B7 '); }
const KOL_GURU = ['Tanggal', 'Guru', 'NIP', 'Sekolah', 'Gugus', 'Kelas', 'Mapel', 'Nilai Pra', 'Nilai Observasi', 'Nilai Pasca', 'Nilai Akhir', 'Predikat', 'Aspek Terlemah', 'Status RTL'];
const barisGuru = rows => rows.filter(r => r.akhir !== null).map(r => [r.tanggal, r.guru, r.nip, r.sekolah, r.gugus, r.kelas, r.mapel, r.pra, r.obs, r.pas, r.akhir, r.pred, r.lemah, r.rtl]);
function rekapSekolah(rows) {
  const g = {};
  rows.filter(r => r.akhir !== null).forEach(r => { const k = r.sekolah; g[k] = g[k] || { s: r.sekolah, gug: r.gugus, n: 0, t: 0, pred: {}, rtl: 0, rtlOk: 0 }; g[k].n++; g[k].t += r.akhir; g[k].pred[r.pred] = (g[k].pred[r.pred] || 0) + 1; if (r.rtl) { g[k].rtl++; if (r.rtl === 'Selesai') g[k].rtlOk++; } });
  return Object.values(g).sort((a, b) => b.t / b.n - a.t / a.n).map(x => [x.s, x.gug, x.n, r2(x.t / x.n), predikat(x.t / x.n), x.pred['Amat Baik'] || 0, x.pred['Baik'] || 0, x.pred['Cukup'] || 0, x.pred['Perlu Pembinaan Intensif'] || 0, x.rtl ? Math.round(x.rtlOk / x.rtl * 100) + '%' : '-']);
}
const KOL_SEK = ['Sekolah', 'Gugus', 'Jumlah Supervisi', 'Rata-rata', 'Predikat', 'Amat Baik', 'Baik', 'Cukup', 'Perlu Pembinaan', 'RTL Selesai'];
function agregat(rows, kunci) {
  const g = {};
  rows.filter(r => r.akhir !== null).forEach(r => { const k = kunci(r); g[k] = g[k] || { n: 0, t: 0, p: {} }; g[k].n++; g[k].t += r.akhir; g[k].p[r.pred] = (g[k].p[r.pred] || 0) + 1; });
  return Object.keys(g).sort().map(k => [k, g[k].n, r2(g[k].t / g[k].n), predikat(g[k].t / g[k].n)].concat(PREDIKAT.map(p => g[k].p[p] || 0)));
}
const KOL_AGR = ['Periode', 'Jumlah Supervisi', 'Rata-rata', 'Predikat', 'Amat Baik', 'Baik', 'Cukup', 'Perlu Pembinaan'];
function barisRtl(rows) { return rows.filter(r => r.rtl).map(r => { const ps = r.x.pas, rtl = parseJson(ps.rencana_tindak_lanjut, {}) || {}; return [r.guru, r.sekolah, rtl.target || '', rtl.strategi || '', rtl.jadwal || '', rtl.forum || '', ps.tenggat_rtl, r.rtl, ps.status_rtl !== 'Selesai' && ps.tenggat_rtl && selisihHari(ps.tenggat_rtl) < 0 ? 'Lewat tenggat' : '', parseArr(ps.link_bukti_rtl).length]; }); }
const KOL_RTL = ['Guru', 'Sekolah', 'Target', 'Strategi', 'Jadwal', 'Forum', 'Tenggat', 'Status', 'Keterangan', 'Jumlah Bukti'];
const blnLabel = r => { const m = r.tanggal.match(/^(\d{4})-(\d{2})/); return m ? m[1] + '-' + m[2] + ' (' + BLN[+m[2] - 1] + ')' : '-'; };

ACT.xlsGuru = () => eksporXlsx('Rekap_per_Guru_' + hariIni() + '.xlsx', [{ nama: 'Rekap Guru', kolom: KOL_GURU, baris: barisGuru(barisLaporan()) }]);
ACT.xlsSekolah = () => eksporXlsx('Rekap_per_Sekolah_' + hariIni() + '.xlsx', [{ nama: 'Rekap Sekolah', kolom: KOL_SEK, baris: rekapSekolah(barisLaporan()) }]);
ACT.xlsAgregat = () => { const r = barisLaporan(); eksporXlsx('Agregat_Kecamatan_' + hariIni() + '.xlsx', [{ nama: 'Bulanan', kolom: KOL_AGR, baris: agregat(r, blnLabel) }, { nama: 'Semesteran', kolom: KOL_AGR, baris: agregat(r, x => x.ta + ' ' + x.sem) }, { nama: 'Per Sekolah', kolom: KOL_SEK, baris: rekapSekolah(r) }, { nama: 'Detail', kolom: KOL_GURU, baris: barisGuru(r) }]); };
ACT.xlsRtl = () => eksporXlsx('Daftar_RTL_' + hariIni() + '.xlsx', [{ nama: 'RTL', kolom: KOL_RTL, baris: barisRtl(barisLaporan()) }]);

async function cetakPdf(payload, btn) {
  toast('Menyusun PDF\u2026', 'info', 2000);
  try { const r = await api('dok.laporanPdf', [payload]); unduhBlob(b64keBlob(r.data.base64, r.data.mime), r.data.nama); toast('PDF ' + r.data.nama + ' diunduh.', 'ok'); }
  catch (e) { toast(e.message, 'err'); }
  void btn;
}
ACT.pdfGuru = () => { const b = barisGuru(barisLaporan()); if (!b.length) return toast('Tidak ada data.', 'warn'); cetakPdf({ judul: 'REKAP HASIL SUPERVISI AKADEMIK PER GURU', subjudul: periodeTeks(), bagian: [{ judul: 'Daftar Nilai', kolom: ['Tgl', 'Guru', 'Sekolah', 'Kelas/Mapel', 'Pra', 'Obs', 'Pasca', 'Akhir', 'Predikat'], baris: b.map(r => [tgl(r[0]), r[1], singkatSekolah(r[3]), r[5] + ' ' + r[6], fmtN(r[7]), fmtN(r[8]), fmtN(r[9]), fmtN(r[10]), r[11]]) }] }); };
ACT.pdfSekolah = () => {
  const rows = barisLaporan().filter(r => r.akhir !== null);
  const sekIds = [...new Set(rows.map(r => r.x.j.id_sekolah))];
  if (sekIds.length !== 1) { toast('Pilih satu sekolah pada filter untuk mencetak Rekap Mutu Sekolah.', 'warn', 5000); return; }
  const s = S.idx.sekolah[sekIds[0]];
  const ind = rataIndikator(rows.map(r => r.x.j)), perAspek = {};
  ind.forEach(i => { const a = (S.idx.ind[i.kode] || {}).aspek || '-'; perAspek[a] = perAspek[a] || { t: 0, n: 0 }; perAspek[a].t += i.avg; perAspek[a].n++; });
  const lemah = ind.slice().sort((a, b) => a.avg - b.avg).slice(0, 3);
  const avg = r2(rows.reduce((a, r) => a + r.akhir, 0) / rows.length);
  cetakPdf({ judul: 'REKAP MUTU SEKOLAH \u2014 ' + s.nama_sekolah.toUpperCase(), subjudul: 'NPSN ' + s.npsn + ' \u00B7 ' + s.gugus + ' \u00B7 ' + periodeTeks(), bagian: [
    { judul: 'Ringkasan', teks: `Jumlah supervisi selesai: ${rows.length}\nRata-rata nilai akhir: ${fmtN(avg)} (${predikat(avg)})\nKepala Sekolah: ${s.nama_kepsek || '-'}` },
    { judul: 'Tabel Nilai Guru', kolom: ['Guru', 'Kelas/Mapel', 'Tanggal', 'Pra', 'Obs', 'Pasca', 'Akhir', 'Predikat', 'RTL'], baris: rows.map(r => [r.guru, r.kelas + ' ' + r.mapel, tgl(r.tanggal), fmtN(r.pra), fmtN(r.obs), fmtN(r.pas), fmtN(r.akhir), r.pred, r.rtl]) },
    { judul: 'Rata-rata per Aspek (skor 1\u20134)', kolom: ['Aspek', 'Rata-rata'], baris: Object.keys(perAspek).map(a => [a, fmtN(perAspek[a].t / perAspek[a].n)]) },
    { judul: '3 Aspek Terlemah', kolom: ['Kode', 'Indikator', 'Rata-rata'], baris: lemah.map(i => [i.kode, i.nama, fmtN(i.avg)]) }] });
};
ACT.pdfAgregat = () => { const r = barisLaporan(); cetakPdf({ judul: 'LAPORAN AGREGAT SUPERVISI AKADEMIK KECAMATAN SEPATAN TIMUR', subjudul: periodeTeks(), bagian: [{ judul: 'Agregat Semesteran', kolom: KOL_AGR, baris: agregat(r, x => x.ta + ' ' + x.sem).map(x => x.map((v, i) => i === 2 ? fmtN(v) : v)) }, { judul: 'Agregat Bulanan', kolom: KOL_AGR, baris: agregat(r, blnLabel).map(x => x.map((v, i) => i === 2 ? fmtN(v) : v)) }, { judul: 'Rekap per Sekolah', kolom: KOL_SEK, baris: rekapSekolah(r).map(x => x.map((v, i) => i === 3 ? fmtN(v) : v)) }] }); };
ACT.pdfRtl = () => { const b = barisRtl(barisLaporan()); if (!b.length) return toast('Tidak ada RTL.', 'warn'); cetakPdf({ judul: 'DAFTAR RENCANA TINDAK LANJUT (RTL)', subjudul: periodeTeks(), bagian: [{ judul: 'RTL Guru', kolom: ['Guru', 'Sekolah', 'Target', 'Tenggat', 'Status', 'Ket.'], baris: b.map(x => [x[0], singkatSekolah(x[1]), x[2], tgl(x[6]), x[7], x[8]]) }] }); };

function renderLapGrafik() {
  const rows = barisLaporan().filter(r => r.akhir !== null);
  // Tren antar-semester (abaikan filter TA/semester agar tren terlihat)
  const semua = S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai' && S.idx.rekap[j.id_supervisi] && (!S.f.fLapSekolah || j.id_sekolah === S.f.fLapSekolah) && (!S.f.fLapGugus || (S.idx.sekolah[j.id_sekolah] || {}).gugus === S.f.fLapGugus));
  const per = {};
  semua.forEach(j => { const k = j.tahun_ajaran + ' ' + j.semester; per[k] = per[k] || { t: 0, n: 0, o: j.tahun_ajaran + (j.semester === 'Ganjil' ? '1' : '2') }; per[k].t += Number(S.idx.rekap[j.id_supervisi].nilai_akhir); per[k].n++; });
  const ks = Object.keys(per).sort((a, b) => per[a].o.localeCompare(per[b].o));
  chart('chTren', { type: 'line', data: { labels: ks, datasets: [{ label: 'Rata-rata nilai akhir', data: ks.map(k => r2(per[k].t / per[k].n)), borderColor: '#1E5EFF', backgroundColor: 'rgba(30,94,255,.12)', fill: true, tension: .3, pointRadius: 5 }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { min: 0, max: 100 } } } });
  const gug = opsiGugus();
  chart('chGugus', { type: 'bar', data: { labels: gug, datasets: PREDIKAT.map(p => ({ label: p === 'Perlu Pembinaan Intensif' ? 'Perlu Pembinaan' : p, data: gug.map(g => rows.filter(r => r.gugus === g && r.pred === p).length), backgroundColor: HEX[WARNA_PRED[p]], borderRadius: 4, maxBarThickness: 46 })) }, options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, ticks: { precision: 0 } } } } });
  // Heatmap indikator \u00D7 sekolah
  const sek = [...new Set(rows.map(r => r.x.j.id_sekolah))].map(id => S.idx.sekolah[id]).filter(Boolean).sort((a, b) => a.nama_sekolah.localeCompare(b.nama_sekolah));
  const ind = (S.db.indikator || []).slice().sort((a, b) => ({ PRA: 0, OBS: 1, PAS: 2 }[a.tahap] - { PRA: 0, OBS: 1, PAS: 2 }[b.tahap]) || (a.kode < b.kode ? -1 : 1));
  const mat = {};
  sek.forEach(s => { rataIndikator(rows.filter(r => r.x.j.id_sekolah === s.id_sekolah).map(r => r.x.j)).forEach(i => { mat[s.id_sekolah + '|' + i.kode] = i.avg; }); });
  const warna = v => { if (v === undefined) return 'transparent'; const t = (v - 1) / 3; const hue = Math.round(t * 130); return `hsl(${hue} 70% 45%)`; };
  $('#heatBox').innerHTML = sek.length ? `<table class="tbl heat"><thead><tr><th class="sticky-col">Sekolah</th>${ind.map(i => `<th title="${esc(i.butir_indikator)}">${i.kode.replace('-', '<br>')}</th>`).join('')}</tr></thead><tbody>${sek.map(s => `<tr><td class="sticky-col fw-600 fs-sm">${esc(singkatSekolah(s.nama_sekolah))}</td>${ind.map(i => { const v = mat[s.id_sekolah + '|' + i.kode]; return `<td class="h" style="background:${warna(v)}" title="${esc(i.kode + ' \u00B7 ' + s.nama_sekolah)}">${v === undefined ? '<span class="text-muted">-</span>' : fmtN(v, 1)}</td>`; }).join('')}</tr>`).join('')}</tbody></table>` : empty('ti-grid-dots', 'Belum ada data pada filter ini.');
}

function renderLapArsip() {
  const q = (S.f.qArsip || '').toLowerCase();
  const list = S.db.jadwal.filter(j => j.status_kunjungan === 'Selesai').map(j => sup(j.id_supervisi)).filter(x => !q || (x.g.nama_guru + ' ' + x.s.nama_sekolah + ' ' + x.j.mata_pelajaran).toLowerCase().indexOf(q) > -1)
    .sort((a, b) => String(b.j.tanggal_rencana).localeCompare(a.j.tanggal_rencana));
  const h = halaman(list, 'arsip', 12);
  $('#tblArsip').innerHTML = list.length ? `<thead><tr><th>Guru</th><th>Sekolah</th><th>Tanggal</th><th>Nilai</th><th>Predikat</th><th class="text-end">Berita Acara</th></tr></thead><tbody>` + h.rows.map(x => `<tr><td class="td-main" data-l="Guru">${esc(x.g.nama_guru)}</td><td data-l="Sekolah">${esc(singkatSekolah(x.s.nama_sekolah))}</td><td data-l="Tanggal">${tgl(x.j.tanggal_realisasi || x.j.tanggal_rencana)}</td><td data-l="Nilai" class="mono fw-600">${x.rk ? fmtN(x.rk.nilai_akhir) : '-'}</td><td data-l="Predikat">${x.rk ? pillPred(x.rk.predikat_mutu) : '-'}</td><td class="aksi">${x.rk && x.rk.link_pdf_berita_acara ? `<button class="btn btn-sm btn-soft" data-act="lihatBA" data-id="${x.j.id_supervisi}"><i class="ti ti-file-type-pdf"></i> Lihat / Unduh</button>` : `<button class="btn btn-sm btn-light-soft" data-act="terbitBA" data-id="${x.j.id_supervisi}"><i class="ti ti-file-plus"></i> Terbitkan</button>`}</td></tr>`).join('') + '</tbody>' : `<tbody><tr><td>${empty('ti-archive-off', 'Belum ada berita acara.')}</td></tr></tbody>`;
  pager($('#pgArsip'), h, 'arsip');
}

// ============================================================================
// 23. PENGGUNA (Admin)
// ============================================================================
const LABEL_PERAN = { admin: 'Admin Kecamatan', pengawas: 'Pengawas', kepsek: 'Kepala Sekolah', guru: 'Guru' };
const WARNA_PERAN = { admin: 'merah', pengawas: 'biru', kepsek: 'ungu', guru: 'hijau' };
RENDER.pengguna = function () {
  const q = (S.f.qUser || '').toLowerCase(), pr = S.f.fUserPeran || '';
  const namaU = u => u.nama_lengkap || (u.peran === 'guru' ? (S.idx.guru[u.id_guru] || {}).nama_guru : u.peran === 'kepsek' ? (S.idx.sekolah[u.id_sekolah] || {}).nama_kepsek : '') || '-';
  const list = S.db.pengguna.filter(u => (!pr || u.peran === pr) && (!q || (u.username + ' ' + namaU(u)).toLowerCase().indexOf(q) > -1)).sort((a, b) => PERAN_URUT(a) - PERAN_URUT(b) || String(a.username).localeCompare(String(b.username)));
  const h = halaman(list, 'pengguna', 15);
  $('#tblUser').innerHTML = `<thead><tr><th>Pengguna</th><th>Peran</th><th>Lingkup</th><th>Status</th><th>Login Terakhir</th><th class="text-end">Aksi</th></tr></thead><tbody>` + h.rows.map(u => {
    const ling = u.peran === 'pengawas' ? (String(u.id_sekolah || '').split(',').filter(Boolean).length || 'Semua') + ' SD binaan' : u.peran === 'kepsek' || u.peran === 'guru' ? singkatSekolah((S.idx.sekolah[u.id_sekolah] || {}).nama_sekolah) : 'Seluruh kecamatan';
    return `<tr><td class="td-main" data-l="Pengguna"><div class="d-flex gap-2 align-items-center"><span class="avatar sm">${inisial(namaU(u))}</span><div class="min-w-0"><div class="fw-600 truncate">${esc(namaU(u))}</div><div class="fs-xs text-muted mono">@${esc(u.username)}</div></div></div></td><td data-l="Peran">${pill(LABEL_PERAN[u.peran], WARNA_PERAN[u.peran], 'no-dot')}</td><td data-l="Lingkup" class="fs-sm">${esc(ling)}</td><td data-l="Status">${String(u.status_aktif) === 'ya' ? pill('Aktif', 'hijau') : pill('Nonaktif', 'abu')}</td><td data-l="Login" class="fs-sm">${u.terakhir_login ? tgl(u.terakhir_login) + ' ' + jam(u.terakhir_login) : '-'}</td>
      <td class="aksi"><button class="btn btn-icon btn-sm btn-light-soft" data-act="editUser" data-id="${u.id_user}" aria-label="Ubah"><i class="ti ti-pencil"></i></button> <button class="btn btn-icon btn-sm btn-light-soft" data-act="resetUser" data-id="${u.id_user}" aria-label="Reset sandi" title="Reset sandi"><i class="ti ti-key"></i></button> ${u.id_user !== S.db.me.id_user ? `<button class="btn btn-icon btn-sm btn-danger-soft" data-act="hapusUser" data-id="${u.id_user}" aria-label="Hapus"><i class="ti ti-trash"></i></button>` : ''}</td></tr>`;
  }).join('') + '</tbody>';
  pager($('#pgUser'), h, 'pengguna');
};
const PERAN_URUT = u => ['admin', 'pengawas', 'kepsek', 'guru'].indexOf(u.peran);

function formUser(u) {
  u = u || { peran: 'pengawas', status_aktif: 'ya' };
  const skl = S.db.sekolah.slice().sort((a, b) => a.nama_sekolah.localeCompare(b.nama_sekolah));
  const binaan = String(u.id_sekolah || '').split(',').filter(Boolean);
  modal({
    title: u.id_user ? 'Ubah Pengguna' : 'Tambah Pengguna', size: 'lg',
    body: `<form id="frmUs" novalidate autocomplete="off"><div class="row g-3">
      <div class="col-md-6"><label class="form-label" for="us_user">Username *</label><input class="form-control" id="us_user" required pattern="[a-z0-9._\\-]{3,40}" value="${esc(u.username)}" autocapitalize="none"><div class="invalid-feedback">3\u201340 karakter huruf kecil/angka/titik/strip, unik.</div></div>
      <div class="col-md-6"><label class="form-label" for="us_peran">Peran *</label><select class="form-select" id="us_peran">${Object.keys(LABEL_PERAN).map(p => `<option value="${p}" ${u.peran === p ? 'selected' : ''}>${LABEL_PERAN[p]}</option>`).join('')}</select></div>
      <div class="col-md-6"><label class="form-label" for="us_nama">Nama Lengkap</label><input class="form-control" id="us_nama" value="${esc(u.nama_lengkap)}"></div>
      <div class="col-md-6"><label class="form-label" for="us_nip">NIP</label><input class="form-control" id="us_nip" inputmode="numeric" value="${esc(u.nip)}"></div>
      <div class="col-md-6"><label class="form-label" for="us_email">Email</label><input class="form-control" type="email" id="us_email" value="${esc(u.email)}"></div>
      <div class="col-md-6"><label class="form-label" for="us_wa">No. WhatsApp <span class="text-muted fw-normal">(notifikasi)</span></label><input class="form-control" id="us_wa" inputmode="tel" placeholder="08xxxxxxxxxx" value="${esc(u.no_wa)}"><div class="invalid-feedback">Format 08xxxxxxxxxx.</div></div>
      <div class="col-md-6"><label class="form-label" for="us_status">Status</label><select class="form-select" id="us_status"><option value="ya" ${String(u.status_aktif) === 'ya' ? 'selected' : ''}>Aktif</option><option value="tidak" ${String(u.status_aktif) !== 'ya' ? 'selected' : ''}>Nonaktif</option></select></div>
      <div class="col-12" id="us_ling"></div>
      <div class="col-md-6"><label class="form-label" for="us_pass">${u.id_user ? 'Sandi Baru (opsional)' : 'Sandi Awal *'}</label><input class="form-control" type="text" id="us_pass" minlength="6" ${u.id_user ? '' : 'required'} autocomplete="new-password"><div class="invalid-feedback">Minimal 6 karakter.</div></div></div></form>`,
    foot: `<button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-primary" id="btnSimpanUs"><i class="ti ti-device-floppy"></i> Simpan</button>`
  });
  const ling = () => {
    const p = $('#us_peran').value;
    $('#us_ling').innerHTML = p === 'pengawas' ? `<label class="form-label">SD Binaan <span class="text-muted fw-normal">(kosongkan = semua SD)</span></label><div class="row g-1" style="max-height:200px;overflow:auto">${skl.map(s => `<div class="col-md-6"><div class="form-check"><input class="form-check-input us-bin" type="checkbox" value="${s.id_sekolah}" id="b_${s.id_sekolah}" ${binaan.indexOf(s.id_sekolah) > -1 ? 'checked' : ''}><label class="form-check-label fs-sm" for="b_${s.id_sekolah}">${esc(s.nama_sekolah)}</label></div></div>`).join('')}</div>`
      : p === 'kepsek' ? `<label class="form-label" for="us_sek">Sekolah *</label><select class="form-select" id="us_sek" required><option value="">Pilih\u2026</option>${skl.map(s => `<option value="${s.id_sekolah}" ${u.id_sekolah === s.id_sekolah ? 'selected' : ''}>${esc(s.nama_sekolah)}</option>`).join('')}</select>`
        : p === 'guru' ? `<label class="form-label" for="us_guru">Data Guru *</label><select class="form-select" id="us_guru" required><option value="">Pilih\u2026</option>${S.db.guru.slice().sort((a, b) => a.nama_guru.localeCompare(b.nama_guru)).map(g => `<option value="${g.id_guru}" ${u.id_guru === g.id_guru ? 'selected' : ''}>${esc(g.nama_guru)} \u2014 ${esc(singkatSekolah((S.idx.sekolah[g.id_sekolah] || {}).nama_sekolah))}</option>`).join('')}</select>` : '';
  };
  ling();
  $('#us_peran').onchange = ling;
  $('#btnSimpanUs').onclick = async e => {
    const f = $('#frmUs'), un = $('#us_user').value.trim().toLowerCase();
    $('#us_user').setCustomValidity(S.db.pengguna.some(x => String(x.username).toLowerCase() === un && x.id_user !== u.id_user) ? 'Username sudah dipakai' : '');
    $('#us_wa').setCustomValidity($('#us_wa').value.trim() && !/^(\+?62|0)8\d{7,12}$/.test($('#us_wa').value.replace(/[\s-]/g, '')) ? 'x' : '');
    if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
    const p = $('#us_peran').value;
    const rec = { id_user: u.id_user || '', username: un, peran: p, nama_lengkap: $('#us_nama').value.trim(), nip: $('#us_nip').value.trim(), email: $('#us_email').value.trim(), no_wa: $('#us_wa').value.trim(), status_aktif: $('#us_status').value, sandi: $('#us_pass').value,
      id_sekolah: p === 'pengawas' ? $$('.us-bin:checked').map(c => c.value) : p === 'kepsek' ? $('#us_sek').value : p === 'guru' ? (S.idx.guru[$('#us_guru').value] || {}).id_sekolah : '', id_guru: p === 'guru' ? $('#us_guru').value : '' };
    const btn = e.currentTarget; sibuk(btn, true, 'Menyimpan\u2026');
    try { const r = await api('pengguna.simpan', [rec]); terapkan(r.data); tutupModal(); toast(r.message, 'ok'); } catch (er) { toast(er.message, 'err'); } finally { sibuk(btn, false); }
  };
}
ACT.tambahPengguna = () => formUser();
ACT.editUser = a => formUser(S.db.pengguna.find(u => u.id_user === a.dataset.id));
ACT.hapusUser = async a => {
  const u = S.db.pengguna.find(x => x.id_user === a.dataset.id);
  if (!await konfirmasi({ judul: 'Hapus pengguna?', isi: `Akun <b>@${esc(u.username)}</b> akan dihapus.`, ok: 'Hapus', bahaya: true, ikon: 'ti-trash' })) return;
  hapusLokal('pengguna', u.id_user); render();
  Outbox.push('usdel:' + u.id_user, 'pengguna.hapus', [u.id_user], 'Hapus pengguna');
};
ACT.resetUser = async a => {
  const u = S.db.pengguna.find(x => x.id_user === a.dataset.id);
  if (!await konfirmasi({ judul: 'Reset kata sandi?', isi: `Sandi baru acak akan dibuat untuk <b>@${esc(u.username)}</b>.`, ok: 'Reset', ikon: 'ti-key' })) return;
  try { const r = await api('pengguna.resetSandi', [u.id_user]); modal({ title: 'Sandi Baru', size: 'sm', body: `<p class="fs-sm">Berikan kepada pengguna secara pribadi. Sandi hanya ditampilkan sekali.</p><div class="cred-box">Username: <b>${esc(r.data.username)}</b><br>Sandi: <b>${esc(r.data.sandi)}</b></div>`, foot: '<button class="btn btn-primary" data-bs-dismiss="modal">Selesai</button>' }); } catch (e) { toast(e.message, 'err'); }
};

// ============================================================================
// 24. PENGATURAN, MIGRASI, PROFIL
// ============================================================================
RENDER.pengaturan = function () {
  const s = S.db.pengaturan;
  Object.keys(s).forEach(k => { const el = $('#s_' + k); if (el && document.activeElement !== el) el.value = s[k]; });
  $('#infoStorage').innerHTML = `Frontend v${VERSI_APP} · Backend v${esc(S.db.versi || '-')} · Respons server terakhir: ${Net.lastMs} ms${S.db.folderInduk ? ` \u00B7 Folder induk Drive: <span class="mono">${esc(S.db.folderInduk)}</span>` : ''} \u00B7 Antrean lokal: ${Outbox.items.length}`;
};
async function simpanPengaturan(e) {
  e.preventDefault();
  const f = e.currentTarget, kv = {};
  $$('[id^="s_"]', f).forEach(el => { kv[el.id.slice(2)] = el.value.trim(); });
  const tot = Number(kv.bobot_pra) + Number(kv.bobot_obs) + Number(kv.bobot_pasca);
  if (tot !== 100) { toast(`Total bobot harus 100% (sekarang ${tot}%).`, 'warn'); return; }
  if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
  const btn = f.querySelector('[type=submit]'); sibuk(btn, true, 'Menyimpan\u2026');
  try { const r = await api('sistem.pengaturan', [kv]); terapkan(r.data); isiFilterAwal(); toast(r.message, 'ok'); } catch (er) { toast(er.message, 'err'); } finally { sibuk(btn, false); }
}
function tabelMigrasi(r) {
  return `<div class="fs-sm mb-2">Sumber: <b>${esc(r.sumber)}</b> ${r.dryRun ? pill('Dry-run', 'kuning', 'no-dot') : pill('Diterapkan', 'hijau', 'no-dot')}</div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Sheet</th><th>Tambah</th><th>Perbarui</th><th>Lewati</th></tr></thead><tbody>${r.hasil.map(h => `<tr><td class="fs-sm">${esc(h.sheet)}${h.catatan ? `<div class="fs-xs text-muted">${esc(h.catatan)}</div>` : ''}</td><td class="mono tx-hijau">${h.inserted}</td><td class="mono tx-biru">${h.updated}</td><td class="mono text-muted">${h.skipped}</td></tr>`).join('')}</tbody></table></div>`;
}
ACT.migPindai = async a => { const src = $('#migSumber').value.trim(); if (!src) return toast('Isi ID/URL spreadsheet lama.', 'warn'); sibuk(a, true, 'Memindai\u2026'); try { const r = await api('migrasi.pindai', [src]); $('#migHasil').innerHTML = tabelMigrasi(r.data); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); } };
ACT.migJalan = async a => {
  const src = $('#migSumber').value.trim(); if (!src) return toast('Isi ID/URL spreadsheet lama.', 'warn');
  if (!await konfirmasi({ judul: 'Jalankan migrasi?', isi: 'Data dari spreadsheet lama akan di-upsert ke database aplikasi ini. Spreadsheet lama tidak diubah. Disarankan menjalankan <b>Pindai</b> lebih dulu.', ok: 'Jalankan', ikon: 'ti-database-import' })) return;
  sibuk(a, true, 'Migrasi berjalan\u2026');
  try { const r = await api('migrasi.jalankan', [src]); $('#migHasil').innerHTML = tabelMigrasi(r.data); toast(r.message, 'ok'); muatUlang(true); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); }
};
ACT.migSkema = async a => { sibuk(a, true, 'Memperbarui skema\u2026'); try { const r = await api('sistem.migrasiSkema', []); toast(r.message, 'ok'); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); } };
ACT.bersihCache = async a => { sibuk(a, true, 'Membersihkan\u2026'); try { const r = await api('sistem.bersihkanCache', []); toast(r.message, 'ok'); muatUlang(true); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); } };
ACT.lihatLog = async a => {
  sibuk(a, true, 'Memuat\u2026');
  try {
    const r = await api('sistem.log', [200]);
    const nm = {}; S.db.pengguna.forEach(u => { nm[u.id_user] = u.username; });
    modal({ title: 'Log Aktivitas (200 terakhir)', size: 'xl', body: `<div class="tbl-wrap" style="max-height:65vh"><table class="tbl"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Entitas</th><th>Keterangan</th></tr></thead><tbody>${r.data.map(l => `<tr><td class="fs-xs mono">${esc(l.waktu)}</td><td class="fs-sm">${esc(nm[l.id_user] || l.id_user)}</td><td>${pill(l.aksi, 'biru', 'no-dot')}</td><td class="fs-sm">${esc(l.entitas)}</td><td class="fs-sm">${esc(l.keterangan)}</td></tr>`).join('')}</tbody></table></div>` });
  } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); }
};

RENDER.profil = function () {
  const me = S.db.me;
  const sek = me.id_sekolah ? (S.idx.sekolah[me.id_sekolah] || {}).nama_sekolah : (me.binaan.length ? me.binaan.length + ' SD binaan' : 'Seluruh kecamatan');
  $('#profilBox').innerHTML = `<div class="d-flex gap-3 align-items-center mb-4"><span class="avatar lg">${inisial(me.nama)}</span><div><div class="font-head fw-600" style="font-size:18px">${esc(me.nama)}</div>${pill(me.label_peran, WARNA_PERAN[me.peran], 'no-dot')}</div></div>
    <dl class="kv"><dt>Username</dt><dd class="mono">@${esc(me.username)}</dd><dt>NIP</dt><dd>${esc(me.nip || '-')}</dd><dt>Email</dt><dd>${esc(me.email || '-')}</dd><dt>Lingkup</dt><dd>${esc(sek)}</dd><dt>Sesi berakhir</dt><dd>${S.exp ? new Date(S.exp).toLocaleString('id-ID') : '-'} <span class="fs-xs text-muted">(diperpanjang otomatis saat aktif)</span></dd></dl>`;
  const dar = me.id_user === 'DARURAT';
  $('#frmProfil').classList.toggle('d-none', dar);
  $('#frmSandi').classList.toggle('d-none', dar);
  if (document.activeElement !== $('#pfWa')) $('#pfWa').value = me.no_wa || '';
  if (document.activeElement !== $('#pfEmail')) $('#pfEmail').value = me.email || '';
  $('#infoPerangkat').innerHTML = `Mode: <b>${PWA.standalone ? 'Aplikasi terpasang' : 'Browser'}</b> · Antrean lokal: ${Outbox.items.length} · Server v${esc(Net.versi || '-')} (${Net.lastMs} ms)`;
  tampilPasang();
};
async function gantiSandi(e) {
  e.preventDefault();
  const f = e.currentTarget;
  $('#pwUlang').setCustomValidity($('#pwUlang').value !== $('#pwBaru').value ? 'Tidak sama' : '');
  if (!f.checkValidity()) { f.classList.add('was-validated'); toast('Periksa isian: sandi baru minimal 6 karakter dan harus sama.', 'warn'); return; }
  const btn = f.querySelector('[type=submit]'); sibuk(btn, true, 'Menyimpan\u2026');
  try { const r = await api('auth.gantiSandi', [$('#pwLama').value, $('#pwBaru').value]); toast(r.message, 'ok'); f.reset(); f.classList.remove('was-validated'); } catch (er) { toast(er.message, 'err'); } finally { sibuk(btn, false); }
}

// ============================================================================
// 24b. NOTIFIKASI WA & CRM (admin) — kontak, blast ber-batch, antrean, pengaturan
//      Data dimuat sekali per sesi lewat 1 permintaan 'batch' (4 aksi baca),
//      prefetch saat kursor/jari mendekati menu, lalu SWR 30 dtk.
// ============================================================================
S.crm = { kontak: [], blast: [], antrean: null, set: null, rahasia: null, t: 0, tab: 'kontak', sel: {}, muat: null };
const WARNA_ANT = { Antri: 'biru', Proses: 'kuning', Terkirim: 'hijau', Gagal: 'merah', Batal: 'abu' };
const WARNA_WA = { 'Terdaftar': 'hijau', 'Tidak Terdaftar': 'merah', 'Tidak Diketahui': 'kuning' };
const normWa = v => { let s = String(v || '').replace(/\D/g, ''); if (s.indexOf('62') === 0) s = '0' + s.slice(2); if (s && s[0] === '8') s = '0' + s; return s; };
const waValid = v => /^08\d{7,12}$/.test(normWa(v));
const infoK = k => parseJson(k.info, {}) || {};
const kontakAktif = () => S.crm.kontak.filter(k => !k.gabung_ke);

function muatCrm(paksa) {
  if (peran() !== 'admin') return Promise.resolve();
  if (S.crm.muat) return S.crm.muat;
  if (!paksa && S.crm.t && Date.now() - S.crm.t < 30000) return Promise.resolve();
  S.crm.muat = Promise.all([baca('crm.list'), baca('blast.list'), baca('notif.pengaturan'), baca('rahasia.status')])
    .then(([k, b, n, r]) => {
      S.crm.kontak = k.data.kontak || []; S.crm.blast = b.data || []; S.crm.set = n.data; S.crm.rahasia = r.data; S.crm.t = Date.now();
      if (!S.crm.kontak.length && (S.db.guru.length || S.db.pengguna.length > 1)) return api('crm.sinkron', [], true).then(x => crmTerapkan(x.data));
    })
    .catch(e => { if (S.view === 'crm') toast(e.message, e.net ? 'warn' : 'err'); })
    .finally(() => { S.crm.muat = null; if (S.view === 'crm') render(); });
  return S.crm.muat;
}
function crmTerapkan(d) {
  if (!d) return;
  const gabung = (arr, rows, k) => (rows || []).forEach(r => { const i = arr.findIndex(x => x[k] === r[k]); if (i > -1) arr[i] = Object.assign({}, arr[i], r); else arr.push(r); });
  if (d.patch) { gabung(S.crm.kontak, d.patch.kontak, 'id_kontak'); gabung(S.crm.blast, d.patch.blast, 'id_blast'); }
  if (d.hapus && d.hapus.kontak) S.crm.kontak = S.crm.kontak.filter(k => d.hapus.kontak.indexOf(k.id_kontak) < 0);
  S.crm.blast.sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)));
}
async function crmAksi(btn, aksi, args, teks) {
  sibuk(btn, true, teks || 'Memproses…');
  try { const r = await api(aksi, args); crmTerapkan(r.data); toast(r.message, 'ok'); render(); return r; }
  catch (e) { toast(e.message, 'err'); return null; }
  finally { sibuk(btn, false); }
}

RENDER.crm = function () {
  const box = $('#crmBox');
  if (!S.crm.t) {
    muatCrm();
    box.innerHTML = `<div class="page-head"><div><h2>Notifikasi & CRM</h2><p>Memuat kontak, blast, dan pengaturan…</p></div></div><div class="card-sv"><div class="card-bd"><div class="skel" style="height:14px;width:40%"></div><div class="skel mt-3" style="height:220px"></div></div></div>`;
    return;
  }
  muatCrm();   // revalidasi di latar bila > 30 dtk
  const set = (S.crm.set || {}).set || {}, fon = (S.crm.set || {}).fonnte || {};
  const waOn = set.notif_wa_aktif === 'ya' && fon.ada;
  const tab = S.crm.tab;
  const t = (id, ic, lb) => `<button class="${tab === id ? 'on' : ''}" data-act="crmTab" data-t="${id}"><i class="ti ${ic}"></i> ${lb}</button>`;
  box.innerHTML = `<div class="page-head"><div><h2>Notifikasi & CRM</h2><p>WhatsApp (Fonnte) + Email otomatis, kontak terpadu, dan blast ber-batch anti-blokir.</p></div>
      <div class="d-flex gap-2 flex-wrap align-items-center">${pill(waOn ? 'WA aktif' : (fon.ada ? 'WA nonaktif' : 'Token Fonnte belum diisi'), waOn ? 'hijau' : 'kuning')}${pill(set.email_aktif === 'ya' ? 'Email aktif' : 'Email nonaktif', set.email_aktif === 'ya' ? 'hijau' : 'abu')}</div></div>
    <div class="seg mb-3" role="tablist">${t('kontak', 'ti-address-book', 'Kontak')}${t('blast', 'ti-speakerphone', 'Blast WA')}${t('antrean', 'ti-list-details', 'Antrean')}${t('setel', 'ti-adjustments', 'Pengaturan')}</div>
    <div id="crmIsi"></div>`;
  ({ kontak: crmKontak, blast: crmBlast, antrean: crmAntrean, setel: crmSetel }[tab] || crmKontak)($('#crmIsi'));
};
ACT.crmTab = a => { S.crm.tab = a.dataset.t; if (a.dataset.t === 'antrean') muatAntrean(); render(); };

// ---------------------------------------------------------------- KONTAK
function saringKontak() {
  const q = String(S.f.qKtk || '').toLowerCase(), seg = S.f.fKtkSeg || '', wa = S.f.fKtkWa || '', tag = S.f.fKtkTag || '';
  return kontakAktif().filter(k => {
    if (seg && k.segmen !== seg) return false;
    if (wa === 'belum' ? (k.status_wa || !waValid(k.no_wa)) : wa === 'tanpa' ? waValid(k.no_wa) : wa === 'optout' ? k.opt_out !== 'ya' : (wa && k.status_wa !== wa)) return false;
    if (tag && String(k.tag || '').split(',').indexOf(tag) < 0) return false;
    if (q && (k.nama + ' ' + k.no_wa + ' ' + k.email + ' ' + (infoK(k).sekolah || '') + ' ' + k.tag).toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).sort((a, b) => String(a.nama).localeCompare(String(b.nama)));
}
function crmKontak(el) {
  const semua = kontakAktif();
  const segmen = [...new Set(semua.map(k => k.segmen))].sort();
  const tags = [...new Set(semua.flatMap(k => String(k.tag || '').split(',').filter(Boolean)))].sort();
  const list = saringKontak();
  const h = halaman(list, 'ktk', 15);
  const nSel = Object.keys(S.crm.sel).length;
  const stat = (n, l, w) => `<div class="col-6 col-md-3"><div class="stat-mini"><div class="fs-xs text-muted">${l}</div><div class="fw-700 tx-${w}" style="font-size:20px">${n}</div></div></div>`;
  el.innerHTML = `<div class="row g-2 mb-3">${stat(semua.length, 'Total kontak', 'biru')}${stat(semua.filter(k => k.status_wa === 'Terdaftar').length, 'Terdaftar WA', 'hijau')}${stat(semua.filter(k => waValid(k.no_wa) && !k.status_wa).length, 'Belum dicek', 'kuning')}${stat(semua.filter(k => k.opt_out === 'ya').length, 'Opt-out', 'merah')}</div>
    <div class="card-sv"><div class="card-bd pt-3">
      <div class="toolbar">
        <input class="form-control grow" id="qKtk" placeholder="Cari nama, nomor, sekolah, tag…" value="${esc(S.f.qKtk || '')}" aria-label="Cari kontak">
        <select class="form-select" id="fKtkSeg" aria-label="Segmen"><option value="">Semua Segmen</option>${segmen.map(s => `<option ${S.f.fKtkSeg === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select class="form-select" id="fKtkWa" aria-label="Status WhatsApp"><option value="">Semua Status WA</option>${[['Terdaftar', 'Terdaftar WA'], ['Tidak Terdaftar', 'Tidak terdaftar'], ['belum', 'Belum dicek'], ['tanpa', 'Tanpa nomor'], ['optout', 'Opt-out']].map(o => `<option value="${o[0]}" ${S.f.fKtkWa === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>
        <select class="form-select" id="fKtkTag" aria-label="Tag"><option value="">Semua Tag</option>${tags.map(t => `<option ${S.f.fKtkTag === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      </div>
      <div class="d-flex gap-2 flex-wrap mb-3">
        <button class="btn btn-light-soft btn-sm" data-act="crmSinkron"><i class="ti ti-refresh"></i> Sinkron dari Guru & Pengguna</button>
        <button class="btn btn-light-soft btn-sm" data-act="crmCekWa"><i class="ti ti-brand-whatsapp"></i> Cek Nomor WA</button>
        <button class="btn btn-light-soft btn-sm" data-act="crmDuplikat"><i class="ti ti-copy"></i> Duplikat</button>
        <button class="btn btn-light-soft btn-sm" data-act="crmEkspor"><i class="ti ti-file-spreadsheet"></i> Ekspor</button>
        <div class="flex-grow-1"></div>
        <button class="btn btn-light-soft btn-sm" data-act="crmPilihSemua">${nSel ? 'Batal pilih (' + nSel + ')' : 'Pilih semua hasil (' + list.length + ')'}</button>
        <button class="btn btn-success btn-sm" data-act="crmKirim" ${nSel ? '' : 'disabled'}><i class="ti ti-send"></i> Kirim Pesan${nSel ? ' (' + nSel + ')' : ''}</button>
        <button class="btn btn-primary btn-sm" data-act="crmTambah"><i class="ti ti-user-plus"></i> Kontak</button>
      </div>
      <div class="tbl-wrap"><table class="tbl cardify"><thead><tr><th style="width:34px"></th><th>Kontak</th><th>WhatsApp</th><th>Email</th><th>Tag</th><th>Interaksi</th><th></th></tr></thead><tbody>
      ${h.rows.map(k => {
        const i = infoK(k);
        return `<tr><td data-l="Pilih"><input class="form-check-input" type="checkbox" data-act="crmPilih" data-id="${k.id_kontak}" ${S.crm.sel[k.id_kontak] ? 'checked' : ''} aria-label="Pilih ${esc(k.nama)}"></td>
          <td class="td-main" data-l="Kontak"><div class="fw-600">${esc(k.nama)}</div><div class="fs-xs text-muted">${esc(k.segmen)}${i.sekolah ? ' · ' + esc(singkatSekolah(i.sekolah)) : ''}${k.sumber === 'manual' ? ' · manual' : ''}</div></td>
          <td data-l="WhatsApp">${k.no_wa ? `<span class="mono fs-sm">${esc(k.no_wa)}</span> ${k.status_wa ? pill(k.status_wa === 'Tidak Terdaftar' ? 'Tidak terdaftar' : k.status_wa, WARNA_WA[k.status_wa], 'no-dot') : ''}` : '<span class="text-muted fs-sm">-</span>'}${k.opt_out === 'ya' ? ' ' + pill('Opt-out', 'merah', 'no-dot') : ''}</td>
          <td data-l="Email" class="fs-sm">${esc(k.email || '-')}</td>
          <td data-l="Tag">${String(k.tag || '').split(',').filter(Boolean).map(t => `<span class="tag-chip">${esc(t)}</span>`).join(' ') || '<span class="text-muted fs-sm">-</span>'}</td>
          <td data-l="Interaksi" class="fs-sm">${Number(k.jumlah_pesan) || 0}×${k.terakhir_dihubungi ? `<div class="fs-xs text-muted">${tgl(k.terakhir_dihubungi)}</div>` : ''}</td>
          <td data-l="Aksi" class="text-nowrap"><button class="btn btn-icon btn-sm btn-light-soft" data-act="crmEdit" data-id="${k.id_kontak}" aria-label="Ubah ${esc(k.nama)}"><i class="ti ti-pencil"></i></button> <button class="btn btn-icon btn-sm btn-light-soft" data-act="crmRiwayat" data-id="${k.id_kontak}" aria-label="Riwayat ${esc(k.nama)}"><i class="ti ti-history"></i></button></td></tr>`;
      }).join('') || `<tr><td colspan="7">${empty('ti-address-book', 'Belum ada kontak. Klik <b>Sinkron dari Guru & Pengguna</b>.')}</td></tr>`}
      </tbody></table></div><div class="pager" id="pgKtk"></div></div></div>`;
  pager($('#pgKtk'), h, 'ktk');
}
ACT.crmPilih = a => { if (a.checked) S.crm.sel[a.dataset.id] = 1; else delete S.crm.sel[a.dataset.id]; render(); };
ACT.crmPilihSemua = () => { if (Object.keys(S.crm.sel).length) S.crm.sel = {}; else saringKontak().forEach(k => { S.crm.sel[k.id_kontak] = 1; }); render(); };
ACT.crmSinkron = a => crmAksi(a, 'crm.sinkron', [], 'Menyinkron…');
ACT.crmCekWa = async a => {
  const fon = (S.crm.set || {}).fonnte || {};
  if (!fon.ada) { toast('Isi token Fonnte di tab Pengaturan terlebih dahulu.', 'warn'); S.crm.tab = 'setel'; render(); return; }
  const ids = Object.keys(S.crm.sel);
  const r = await crmAksi(a, 'crm.cekWa', [{ ids }], 'Mengecek nomor…');
  if (r && r.data.sisa > 0) toast(r.data.sisa + ' nomor lagi belum dicek — klik Cek Nomor WA lagi (maks. 50 per kali).', 'info', 6000);
};
ACT.crmEkspor = () => eksporXlsx('Kontak_CRM_' + hariIni() + '.xlsx', [{ nama: 'Kontak', kolom: ['Nama', 'Segmen', 'Sekolah', 'No WA', 'Status WA', 'Email', 'Tag', 'Opt-out', 'Jumlah Pesan', 'Terakhir Dihubungi', 'Catatan'], baris: saringKontak().map(k => [k.nama, k.segmen, infoK(k).sekolah || '', k.no_wa, k.status_wa, k.email, k.tag, k.opt_out, Number(k.jumlah_pesan) || 0, k.terakhir_dihubungi, k.catatan]) }]);
ACT.crmTambah = () => formKontak({});
ACT.crmEdit = a => formKontak(S.crm.kontak.find(k => k.id_kontak === a.dataset.id));

function formKontak(k) {
  const manual = !k.id_kontak || k.sumber === 'manual';
  const segmen = [...new Set(S.crm.kontak.map(x => x.segmen).concat(['Dinas', 'Operator Sekolah', 'Komite', 'Lainnya']))].filter(s => s.indexOf('(nonaktif)') < 0);
  const dis = manual ? '' : 'disabled';
  modal({
    title: k.id_kontak ? 'Ubah Kontak' : 'Tambah Kontak Manual', size: 'lg',
    body: `<form id="frmKtk" novalidate autocomplete="off">${manual ? '' : `<div class="alert alert-info fs-sm py-2"><i class="ti ti-info-circle"></i> Kontak ini berasal dari data <b>${k.sumber === 'guru' ? 'Guru' : 'Pengguna'}</b>. Nama, nomor, dan email diubah di menu ${k.sumber === 'guru' ? 'Data Guru' : 'Pengguna'} lalu klik Sinkron.</div>`}
      <div class="row g-3">
        <div class="col-md-6"><label class="form-label" for="kt_nama">Nama *</label><input class="form-control" id="kt_nama" required minlength="2" value="${esc(k.nama)}" ${dis}></div>
        <div class="col-md-6"><label class="form-label" for="kt_seg">Segmen</label><input class="form-control" id="kt_seg" list="dlSeg" value="${esc(k.segmen || 'Lainnya')}" ${dis}><datalist id="dlSeg">${segmen.map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>
        <div class="col-md-6"><label class="form-label" for="kt_wa">No. WhatsApp</label><input class="form-control" id="kt_wa" inputmode="tel" placeholder="08xxxxxxxxxx" value="${esc(k.no_wa)}" ${dis}><div class="invalid-feedback">Format 08xxxxxxxxxx.</div></div>
        <div class="col-md-6"><label class="form-label" for="kt_email">Email</label><input class="form-control" type="email" id="kt_email" value="${esc(k.email)}" ${dis}></div>
        ${manual ? `<div class="col-12"><label class="form-label" for="kt_sek">Instansi / Sekolah</label><input class="form-control" id="kt_sek" value="${esc(infoK(k).sekolah || '')}"></div>` : ''}
        <div class="col-md-8"><label class="form-label" for="kt_tag">Tag <span class="text-muted fw-normal">(pisahkan koma)</span></label><input class="form-control" id="kt_tag" value="${esc(k.tag)}" placeholder="kkg, gugus1, narasumber"></div>
        <div class="col-md-4 d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" id="kt_opt" ${k.opt_out === 'ya' ? 'checked' : ''}><label class="form-check-label" for="kt_opt">Opt-out (tidak menerima blast)</label></div></div>
        <div class="col-12"><label class="form-label" for="kt_cat">Catatan</label><textarea class="form-control" id="kt_cat" rows="2">${esc(k.catatan)}</textarea></div>
      </div></form>`,
    foot: `${k.id_kontak && manual ? '<button class="btn btn-outline-danger me-auto" id="btnHapusKtk"><i class="ti ti-trash"></i> Hapus</button>' : ''}<button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-primary" id="btnSimpanKtk"><i class="ti ti-device-floppy"></i> Simpan</button>`
  });
  $('#btnSimpanKtk').onclick = async e => {
    const f = $('#frmKtk');
    if (manual) $('#kt_wa').setCustomValidity($('#kt_wa').value.trim() && !waValid($('#kt_wa').value) ? 'x' : '');
    if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
    const rec = { id_kontak: k.id_kontak || '', nama: $('#kt_nama').value.trim(), segmen: $('#kt_seg').value.trim(), no_wa: $('#kt_wa').value.trim(), email: $('#kt_email').value.trim(), sekolah: manual ? $('#kt_sek').value.trim() : '', tag: $('#kt_tag').value, opt_out: $('#kt_opt').checked ? 'ya' : 'tidak', catatan: $('#kt_cat').value.trim() };
    if (await crmAksi(e.currentTarget, 'crm.simpan', [rec], 'Menyimpan…')) tutupModal();
  };
  if ($('#btnHapusKtk')) $('#btnHapusKtk').onclick = async e => {
    if (!await konfirmasi({ judul: 'Hapus kontak?', isi: esc(k.nama) + ' akan dihapus dari CRM.', ok: 'Hapus', bahaya: true, ikon: 'ti-trash' })) return;
    if (await crmAksi(e.currentTarget, 'crm.hapus', [k.id_kontak], 'Menghapus…')) tutupModal();
  };
}

ACT.crmRiwayat = async a => {
  const k = S.crm.kontak.find(x => x.id_kontak === a.dataset.id);
  modal({ title: 'Riwayat Interaksi — ' + esc(k.nama), size: 'lg', body: '<div id="rwIsi"><div class="skel" style="height:160px"></div></div>' });
  const tampil = list => {
    $('#rwIsi').innerHTML = `<form class="row g-2 mb-3" id="frmInt"><div class="col-6 col-md-3"><select class="form-select" id="in_kanal" aria-label="Kanal">${['Telepon', 'WA', 'Email', 'Kunjungan', 'Rapat', 'Lainnya'].map(x => `<option>${x}</option>`).join('')}</select></div>
      <div class="col-6 col-md-2"><select class="form-select" id="in_arah" aria-label="Arah"><option>Keluar</option><option>Masuk</option></select></div>
      <div class="col-md-5"><input class="form-control" id="in_ring" placeholder="Ringkasan interaksi…" required minlength="3" aria-label="Ringkasan"></div>
      <div class="col-md-2 d-grid"><button class="btn btn-primary" type="submit"><i class="ti ti-plus"></i> Catat</button></div></form>
      <div class="timeline">${list.map(x => `<div class="tl-it"><span class="ic-${x.kanal === 'WA' ? 'hijau' : x.kanal === 'EMAIL' || x.kanal === 'Email' ? 'biru' : 'ungu'} tl-ic"><i class="ti ${x.kanal === 'WA' ? 'ti-brand-whatsapp' : x.kanal === 'EMAIL' || x.kanal === 'Email' ? 'ti-mail' : x.kanal === 'Telepon' ? 'ti-phone' : 'ti-notes'}"></i></span><div class="min-w-0"><div class="fs-sm">${esc(x.ringkasan)}</div><div class="fs-xs text-muted">${esc(x.tanggal)} · ${esc(x.arah)} · ${esc(x.oleh)}</div></div></div>`).join('') || empty('ti-history', 'Belum ada interaksi.')}</div>`;
    $('#frmInt').onsubmit = async ev => {
      ev.preventDefault();
      if (!ev.currentTarget.checkValidity()) return toast('Isi ringkasan interaksi.', 'warn');
      const r = await crmAksi(ev.currentTarget.querySelector('button'), 'crm.catat', [{ id_kontak: k.id_kontak, kanal: $('#in_kanal').value, arah: $('#in_arah').value, ringkasan: $('#in_ring').value.trim() }], 'Mencatat…');
      if (r) { list.unshift(r.data.interaksi); tampil(list); }
    };
  };
  try { const r = await baca('crm.interaksi', [k.id_kontak]); tampil(r.data || []); } catch (e) { $('#rwIsi').innerHTML = empty('ti-alert-triangle', esc(e.message)); }
};

ACT.crmKirim = () => {
  const ids = Object.keys(S.crm.sel);
  const dipilih = S.crm.kontak.filter(k => S.crm.sel[k.id_kontak]);
  const nWa = dipilih.filter(k => waValid(k.no_wa) && k.opt_out !== 'ya').length, nEm = dipilih.filter(k => k.email && k.opt_out !== 'ya').length;
  modal({
    title: 'Kirim Pesan ke ' + ids.length + ' Kontak', size: 'lg',
    body: `<div class="seg mb-3" id="kmKanal"><button class="on" data-k="WA" type="button"><i class="ti ti-brand-whatsapp"></i> WhatsApp (${nWa})</button><button data-k="EMAIL" type="button"><i class="ti ti-mail"></i> Email (${nEm})</button></div>
      <div class="mb-2"><label class="form-label" for="km_judul">Judul / Subjek</label><input class="form-control" id="km_judul" value="Informasi ${esc(S.db.pengaturan.nama_aplikasi || 'SI-SUPERVISI')}"></div>
      <label class="form-label" for="km_pesan">Pesan</label><textarea class="form-control" id="km_pesan" rows="6" placeholder="Yth. {nama}, …"></textarea>
      <div class="fs-xs text-muted mt-1">Variabel: <code>{nama}</code> <code>{sekolah}</code> <code>{link}</code> <code>{aplikasi}</code> · Kontak opt-out otomatis dilewati.</div>`,
    foot: `<button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-success" id="btnKm"><i class="ti ti-send"></i> Masukkan ke Antrean</button>`
  });
  let kanal = 'WA';
  $$('#kmKanal button').forEach(b => b.onclick = () => { kanal = b.dataset.k; $$('#kmKanal button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#btnKm').onclick = async e => {
    const r = await crmAksi(e.currentTarget, 'notif.kirim', [{ ids, kanal, judul: $('#km_judul').value.trim(), pesan: $('#km_pesan').value.trim() }], 'Mengantrekan…');
    if (r) { tutupModal(); S.crm.sel = {}; render(); }
  };
};

ACT.crmDuplikat = () => {
  const grup = {};
  kontakAktif().forEach(k => {
    if (waValid(k.no_wa)) (grup['W' + normWa(k.no_wa)] = grup['W' + normWa(k.no_wa)] || []).push(k);
    else if (k.email) (grup['E' + k.email.toLowerCase()] = grup['E' + k.email.toLowerCase()] || []).push(k);
  });
  const ganda = Object.keys(grup).filter(g => grup[g].length > 1).map(g => ({ kunci: g.slice(1), list: grup[g] }));
  modal({
    title: 'Kontak Ganda (' + ganda.length + ' kelompok)', size: 'lg',
    body: ganda.length ? ganda.map((g, i) => `<div class="card-sv mb-2"><div class="card-bd py-2"><div class="fs-xs text-muted mb-1">Nomor/email sama: <span class="mono">${esc(g.kunci)}</span> — pilih kontak utama:</div>${g.list.map((k, j) => `<div class="form-check"><input class="form-check-input" type="radio" name="dup${i}" id="dup${i}_${j}" value="${k.id_kontak}" ${j === 0 ? 'checked' : ''}><label class="form-check-label fs-sm" for="dup${i}_${j}"><b>${esc(k.nama)}</b> · ${esc(k.segmen)} · ${esc(k.sumber)}</label></div>`).join('')}<button class="btn btn-sm btn-primary mt-2" data-dup="${i}"><i class="ti ti-git-merge"></i> Gabungkan</button></div></div>`).join('')
      : empty('ti-circle-check', 'Tidak ada kontak ganda.')
  });
  $$('[data-dup]').forEach(b => b.onclick = async () => {
    const g = ganda[Number(b.dataset.dup)];
    const utama = $(`input[name="dup${b.dataset.dup}"]:checked`).value;
    if (await crmAksi(b, 'crm.gabung', [{ utama, lain: g.list.map(k => k.id_kontak).filter(id => id !== utama) }], 'Menggabung…')) b.closest('.card-sv').remove();
  });
};

// ---------------------------------------------------------------- BLAST
function sasaranLokal(s) {
  const sudah = {};
  return kontakAktif().filter(k => {
    if (k.opt_out === 'ya' || !waValid(k.no_wa) || k.status_wa === 'Tidak Terdaftar' || String(k.segmen).indexOf('(nonaktif)') > -1) return false;
    if (s.segmen.length && s.segmen.indexOf(k.segmen) < 0) return false;
    if (s.tag && String(k.tag || '').split(',').indexOf(s.tag) < 0) return false;
    if (s.id_sekolah && infoK(k).id_sekolah !== s.id_sekolah) return false;
    const n = normWa(k.no_wa); if (sudah[n]) return false; sudah[n] = 1;
    return true;
  });
}
function crmBlast(el) {
  const set = (S.crm.set || {}).set || {};
  const segmen = [...new Set(kontakAktif().map(k => k.segmen))].filter(s => s.indexOf('(nonaktif)') < 0).sort();
  const tags = [...new Set(kontakAktif().flatMap(k => String(k.tag || '').split(',').filter(Boolean)))].sort();
  const d = S.crm.drafBlast = S.crm.drafBlast || { judul: '', pesan: 'Yth. {nama},\n\n\n— {aplikasi}', segmen: [], tag: '', id_sekolah: '', batch: Number(set.wa_batch) || 20, jmin: Number(set.wa_jeda_min) || 3, jmaks: Number(set.wa_jeda_maks) || 8 };
  el.innerHTML = `<div class="row g-3"><div class="col-xl-6"><form class="card-sv" id="frmBlast" novalidate><div class="card-hd"><h3><i class="ti ti-speakerphone tx-biru me-1"></i>Blast WhatsApp Baru</h3></div><div class="card-bd">
      <div class="mb-2"><label class="form-label" for="bl_judul">Judul (arsip internal) *</label><input class="form-control" id="bl_judul" required minlength="3" value="${esc(d.judul)}" placeholder="Undangan KKG Gugus 1"></div>
      <label class="form-label" for="bl_pesan">Isi Pesan *</label><textarea class="form-control" id="bl_pesan" rows="6" required>${esc(d.pesan)}</textarea>
      <div class="fs-xs text-muted mt-1 mb-3">Variabel: <code>{nama}</code> <code>{sekolah}</code> <code>{link}</code> <code>{aplikasi}</code> · *teks* = tebal di WhatsApp.</div>
      <label class="form-label">Sasaran segmen <span class="text-muted fw-normal">(kosong = semua)</span></label>
      <div class="d-flex flex-wrap gap-2 mb-2">${segmen.map(s => `<label class="chk-chip"><input type="checkbox" class="bl-seg" value="${esc(s)}" ${d.segmen.indexOf(s) > -1 ? 'checked' : ''}> ${esc(s)}</label>`).join('')}</div>
      <div class="row g-2 mb-2"><div class="col-md-6"><label class="form-label" for="bl_tag">Tag</label><select class="form-select" id="bl_tag"><option value="">Semua tag</option>${tags.map(t => `<option ${d.tag === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="col-md-6"><label class="form-label" for="bl_sek">Sekolah</label><select class="form-select" id="bl_sek"><option value="">Semua sekolah</option>${S.db.sekolah.map(s => `<option value="${s.id_sekolah}" ${d.id_sekolah === s.id_sekolah ? 'selected' : ''}>${esc(singkatSekolah(s.nama_sekolah))}</option>`).join('')}</select></div></div>
      <div class="row g-2 mb-3"><div class="col-4"><label class="form-label" for="bl_batch">Pesan / menit</label><select class="form-select" id="bl_batch">${[10, 20, 50].map(n => `<option ${d.batch === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="col-4"><label class="form-label" for="bl_jmin">Jeda min (dtk)</label><input class="form-control" type="number" min="1" max="60" id="bl_jmin" value="${d.jmin}"></div>
        <div class="col-4"><label class="form-label" for="bl_jmaks">Jeda maks (dtk)</label><input class="form-control" type="number" min="1" max="60" id="bl_jmaks" value="${d.jmaks}"></div></div>
      <div class="alert alert-light border fs-sm mb-3" id="blInfo"></div>
      <button class="btn btn-success w-100" type="submit"><i class="ti ti-send"></i> Jadwalkan Blast</button>
    </div></form></div>
    <div class="col-xl-6"><div class="card-sv"><div class="card-hd d-flex justify-content-between align-items-center"><h3>Riwayat Blast</h3><button class="btn btn-sm btn-light-soft" data-act="blastSegarkan"><i class="ti ti-refresh"></i></button></div><div class="card-bd">
      ${S.crm.blast.map(b => { const sel = (Number(b.terkirim) || 0) + (Number(b.gagal) || 0), pct = b.total ? Math.round(sel / b.total * 100) : 0; return `<div class="blast-it"><div class="d-flex justify-content-between gap-2"><div class="min-w-0"><div class="fw-600 truncate">${esc(b.judul)}</div><div class="fs-xs text-muted">${esc(b.tanggal)} · ${esc(b.dibuat_oleh)} · ${b.ukuran_batch}/menit</div></div>${pill(b.status, { Berjalan: 'biru', Selesai: 'hijau', Dihentikan: 'abu' }[b.status] || 'abu')}</div>
        <div class="progress my-2" style="height:6px" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${pct}%"></div></div>
        <div class="d-flex justify-content-between fs-xs"><span>${b.terkirim || 0} terkirim · <span class="tx-merah">${b.gagal || 0} gagal</span> · ${b.total} total</span>${b.status === 'Berjalan' ? `<button class="btn btn-sm btn-outline-danger py-0" data-act="blastStop" data-id="${b.id_blast}">Hentikan</button>` : ''}</div></div>`; }).join('') || empty('ti-speakerphone', 'Belum ada blast.')}
    </div></div></div></div>`;
  const info = () => {
    d.judul = $('#bl_judul').value; d.pesan = $('#bl_pesan').value; d.segmen = $$('.bl-seg:checked').map(c => c.value); d.tag = $('#bl_tag').value; d.id_sekolah = $('#bl_sek').value;
    d.batch = Number($('#bl_batch').value); d.jmin = Number($('#bl_jmin').value); d.jmaks = Number($('#bl_jmaks').value);
    const s = sasaranLokal({ segmen: d.segmen, tag: d.tag, id_sekolah: d.id_sekolah });
    const contoh = s[0] ? d.pesan.replace(/\{nama\}/g, s[0].nama).replace(/\{sekolah\}/g, infoK(s[0]).sekolah || '').replace(/\{aplikasi\}/g, S.db.pengaturan.nama_aplikasi || '').replace(/\{link\}/g, set.app_url || '') : '';
    $('#blInfo').innerHTML = `<b>${s.length}</b> penerima (nomor valid, bukan opt-out, bukan "tidak terdaftar") · estimasi ±${Math.max(1, Math.ceil(s.length / d.batch))} menit${contoh ? `<div class="wa-bubble mt-2">${esc(contoh).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</div>` : ''}`;
  };
  info();
  $('#frmBlast').addEventListener('input', info);
  $('#frmBlast').addEventListener('change', info);
  $('#frmBlast').onsubmit = async e => {
    e.preventDefault();
    const f = e.currentTarget;
    if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
    const n = sasaranLokal({ segmen: d.segmen, tag: d.tag, id_sekolah: d.id_sekolah }).length;
    if (!n) return toast('Tidak ada penerima yang memenuhi sasaran.', 'warn');
    if (!await konfirmasi({ judul: 'Jadwalkan blast?', isi: `Pesan akan dikirim ke <b>${n} kontak</b>, ${d.batch} pesan per menit dengan jeda acak ${d.jmin}–${d.jmaks} detik.`, ok: 'Jadwalkan', ikon: 'ti-send' })) return;
    const r = await crmAksi(f.querySelector('[type=submit]'), 'blast.buat', [{ judul: d.judul, pesan: d.pesan, sasaran: { segmen: d.segmen, tag: d.tag, id_sekolah: d.id_sekolah }, ukuran_batch: d.batch, jeda_min: d.jmin, jeda_maks: d.jmaks }], 'Menjadwalkan…');
    if (r) { S.crm.drafBlast = null; render(); }
  };
}
ACT.blastSegarkan = async a => { sibuk(a, true, ''); try { const r = await baca('blast.list'); S.crm.blast = r.data || []; render(); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); } };
ACT.blastStop = async a => { if (await konfirmasi({ judul: 'Hentikan blast?', isi: 'Pesan yang belum terkirim akan dibatalkan.', ok: 'Hentikan', bahaya: true, ikon: 'ti-player-stop' })) crmAksi(a, 'blast.hentikan', [a.dataset.id], 'Menghentikan…'); };

// ---------------------------------------------------------------- ANTREAN
function muatAntrean() {
  return baca('notif.antrean', [{ batas: 300 }]).then(r => { S.crm.antrean = r.data; if (S.view === 'crm' && S.crm.tab === 'antrean') render(); }).catch(e => toast(e.message, 'err'));
}
function crmAntrean(el) {
  const a = S.crm.antrean;
  if (!a) { el.innerHTML = '<div class="card-sv"><div class="card-bd"><div class="skel" style="height:200px"></div></div></div>'; return; }
  const st = S.f.fAntSt || '';
  const list = a.items.filter(i => !st || i.status === st);
  const h = halaman(list, 'ant', 20);
  el.innerHTML = `<div class="d-flex gap-2 flex-wrap mb-3">${['Antri', 'Proses', 'Terkirim', 'Gagal', 'Batal'].map(s => `<span class="chip-n">${pill(s, WARNA_ANT[s], 'no-dot')}<b>${a.ringkas[s] || 0}</b></span>`).join('')}</div>
    <div class="card-sv"><div class="card-bd pt-3"><div class="toolbar">
      <select class="form-select" id="fAntSt" aria-label="Filter status"><option value="">Semua Status</option>${['Antri', 'Proses', 'Terkirim', 'Gagal', 'Batal'].map(s => `<option ${st === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <div class="flex-grow-1"></div>
      <button class="btn btn-light-soft btn-sm" data-act="antSegarkan"><i class="ti ti-refresh"></i> Muat Ulang</button>
      <button class="btn btn-light-soft btn-sm" data-act="antKuras"><i class="ti ti-player-play"></i> Proses Sekarang</button>
      <button class="btn btn-light-soft btn-sm" data-act="antUlang" ${a.ringkas.Gagal ? '' : 'disabled'}><i class="ti ti-rotate"></i> Ulangi yang Gagal</button>
      <button class="btn btn-outline-danger btn-sm" data-act="antBatal" ${a.ringkas.Antri ? '' : 'disabled'}><i class="ti ti-ban"></i> Batalkan Antrean</button>
    </div>
    <p class="fs-xs text-muted">Pesan dikirim otomatis tiap menit oleh pemicu server (dan segera setelah ada kejadian baru). Menampilkan 300 baris terbaru.</p>
    <div class="tbl-wrap"><table class="tbl cardify"><thead><tr><th>Waktu</th><th>Kanal</th><th>Penerima</th><th>Kejadian / Subjek</th><th>Status</th><th>Respon</th></tr></thead><tbody>
    ${h.rows.map(i => `<tr><td data-l="Waktu" class="fs-xs mono">${esc(i.dibuat)}</td><td data-l="Kanal"><i class="ti ${i.kanal === 'WA' ? 'ti-brand-whatsapp tx-hijau' : 'ti-mail tx-biru'}" aria-label="${esc(i.kanal)}"></i></td>
      <td class="td-main" data-l="Penerima"><div class="fw-600 fs-sm">${esc(i.nama || '-')}</div><div class="fs-xs text-muted mono">${esc(i.tujuan)}</div></td>
      <td data-l="Kejadian" class="fs-sm"><div>${esc(i.subjek)}</div><div class="fs-xs text-muted">${esc(i.event)}${i.id_blast ? ' · blast' : ''}</div></td>
      <td data-l="Status">${pill(i.status, WARNA_ANT[i.status])}${Number(i.percobaan) > 1 ? `<div class="fs-xs text-muted">${i.percobaan}×</div>` : ''}</td><td data-l="Respon" class="fs-xs text-muted">${esc(i.respon)}</td></tr>`).join('') || `<tr><td colspan="6">${empty('ti-inbox', 'Antrean kosong.')}</td></tr>`}
    </tbody></table></div><div class="pager" id="pgAnt"></div></div></div>`;
  pager($('#pgAnt'), h, 'ant');
}
ACT.antSegarkan = async a => { sibuk(a, true, 'Memuat…'); await muatAntrean(); sibuk(a, false); };
ACT.antKuras = async a => { sibuk(a, true, 'Mengirim…'); try { const r = await api('notif.kuras', []); toast(r.data && r.data.diproses ? r.data.terkirim + ' terkirim, ' + r.data.gagal + ' gagal.' : 'Tidak ada pesan kejadian yang menunggu (blast diproses tiap menit).', 'info'); await muatAntrean(); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); } };
ACT.antUlang = async a => { if (await crmAksi(a, 'notif.ulang', [{}], 'Mengulang…')) muatAntrean(); };
ACT.antBatal = async a => { if (await konfirmasi({ judul: 'Batalkan semua antrean?', isi: 'Semua pesan berstatus Antri tidak akan dikirim.', ok: 'Batalkan', bahaya: true, ikon: 'ti-ban' }) && await crmAksi(a, 'notif.batal', [{}], 'Membatalkan…')) muatAntrean(); };

// ---------------------------------------------------------------- PENGATURAN NOTIFIKASI
function crmSetel(el) {
  const n = S.crm.set || {}, set = n.set || {}, fon = n.fonnte || {}, mat = n.matriks || {};
  const sw = (id, on, lb) => `<div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="${id}" ${on ? 'checked' : ''}><label class="form-check-label" for="${id}">${lb}</label></div>`;
  el.innerHTML = `<div class="row g-3"><div class="col-xl-5">
    <form class="card-sv mb-3" id="frmNs"><div class="card-hd"><h3><i class="ti ti-toggle-right tx-biru me-1"></i>Saklar Kanal</h3></div><div class="card-bd">
      ${sw('ns_wa', set.notif_wa_aktif === 'ya', 'Notifikasi WhatsApp (Fonnte)')}${sw('ns_em', set.email_aktif === 'ya', 'Notifikasi Email (kuota harian: ' + (n.kuotaEmail === null || n.kuotaEmail === undefined ? '-' : n.kuotaEmail) + ')')}
      <div class="mt-3"><label class="form-label" for="ns_url">URL Aplikasi (dicantumkan di pesan sebagai {link})</label><input class="form-control" id="ns_url" type="url" placeholder="https://username.github.io/si-supervisi/" value="${esc(set.app_url || '')}"></div>
      <div class="row g-2 mt-1"><div class="col-4"><label class="form-label" for="ns_batch">Batch blast</label><select class="form-select" id="ns_batch">${[10, 20, 50].map(x => `<option ${Number(set.wa_batch) === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="col-4"><label class="form-label" for="ns_jmin">Jeda min (dtk)</label><input class="form-control" type="number" min="1" max="60" id="ns_jmin" value="${esc(set.wa_jeda_min || 3)}"></div>
        <div class="col-4"><label class="form-label" for="ns_jmaks">Jeda maks (dtk)</label><input class="form-control" type="number" min="1" max="60" id="ns_jmaks" value="${esc(set.wa_jeda_maks || 8)}"></div></div>
      <button class="btn btn-primary mt-3" type="submit"><i class="ti ti-device-floppy"></i> Simpan</button></div></form>
    <div class="card-sv"><div class="card-hd"><h3><i class="ti ti-key tx-biru me-1"></i>Token Fonnte</h3></div><div class="card-bd">
      <p class="fs-sm text-muted">Token disimpan di <b>Script Properties</b> server (tidak di spreadsheet atau kode) dan hanya ditampilkan tersamar.</p>
      <div class="mb-2 fs-sm">Status: ${fon.ada ? pill('Tersimpan', 'hijau', 'no-dot') + ` <span class="mono">${esc(fon.samar)}</span>` : pill('Belum diisi', 'kuning', 'no-dot')}</div>
      <div class="input-group mb-2"><input class="form-control" type="password" id="ns_token" placeholder="Tempel token baru dari dashboard Fonnte" autocomplete="off" aria-label="Token Fonnte baru"><button class="btn btn-primary" data-act="nsToken">Simpan</button></div>
      ${fon.ada ? '<div class="mb-3"><button class="btn btn-sm btn-outline-danger" data-act="nsHapusToken"><i class="ti ti-trash"></i> Hapus token</button></div>' : ''}
      <label class="form-label" for="ns_tes">Kirim pesan uji</label><div class="input-group"><input class="form-control" id="ns_tes" inputmode="tel" placeholder="08xxxxxxxxxx" value="${esc(S.db.me.no_wa || '')}"><button class="btn btn-light-soft" data-act="nsTes" ${fon.ada ? '' : 'disabled'}><i class="ti ti-send"></i> Tes</button></div>
    </div></div></div>
    <div class="col-xl-7"><div class="card-sv"><div class="card-hd d-flex justify-content-between align-items-center"><h3><i class="ti ti-bell-cog tx-biru me-1"></i>Matriks Kejadian</h3><button class="btn btn-primary btn-sm" data-act="nsMatriks"><i class="ti ti-device-floppy"></i> Simpan Matriks</button></div><div class="card-bd">
      <p class="fs-sm text-muted">Pilih kanal per kejadian. Pesan otomatis hanya diantrekan; pengiriman berjalan di latar sehingga aplikasi tetap instan.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kejadian</th><th>Penerima</th><th class="text-center">WA</th><th class="text-center">Email</th><th></th></tr></thead><tbody>
      ${(n.events || []).map(ev => `<tr><td class="fs-sm fw-600">${esc(ev.label)}</td><td class="fs-xs text-muted">${esc(ev.ke)}</td>
        <td class="text-center"><input class="form-check-input mx-wa" type="checkbox" data-k="${ev.kode}" ${(mat[ev.kode] || {}).wa ? 'checked' : ''} aria-label="WA ${esc(ev.label)}"></td>
        <td class="text-center"><input class="form-check-input mx-em" type="checkbox" data-k="${ev.kode}" ${(mat[ev.kode] || {}).email ? 'checked' : ''} aria-label="Email ${esc(ev.label)}"></td>
        <td><button class="btn btn-sm btn-light-soft" data-act="nsTemplat" data-k="${ev.kode}"><i class="ti ti-pencil"></i> Templat</button></td></tr>`).join('')}
      </tbody></table></div></div></div></div></div>`;
  $('#frmNs').onsubmit = async e => {
    e.preventDefault();
    const r = await crmAksi(e.currentTarget.querySelector('[type=submit]'), 'notif.simpanPengaturan', [{ set: { notif_wa_aktif: $('#ns_wa').checked ? 'ya' : 'tidak', email_aktif: $('#ns_em').checked ? 'ya' : 'tidak', app_url: $('#ns_url').value.trim(), wa_batch: Number($('#ns_batch').value), wa_jeda_min: Number($('#ns_jmin').value), wa_jeda_maks: Number($('#ns_jmaks').value) } }], 'Menyimpan…');
    if (r) { S.crm.set.set = Object.assign({}, S.crm.set.set, r.data.pengaturan); S.db.pengaturan = Object.assign({}, S.db.pengaturan, r.data.pengaturan); delete S.db.pengaturan.notif_matriks; render(); }
  };
}
function matriksForm() {
  const m = JSON.parse(JSON.stringify(S.crm.set.matriks || {}));
  $$('.mx-wa').forEach(c => { m[c.dataset.k].wa = c.checked; });
  $$('.mx-em').forEach(c => { m[c.dataset.k].email = c.checked; });
  return m;
}
async function simpanMatriks(btn, m) {
  const r = await crmAksi(btn, 'notif.simpanPengaturan', [{ matriks: m }], 'Menyimpan…');
  if (r) { S.crm.set.matriks = r.data.matriks; render(); }
  return r;
}
ACT.nsMatriks = a => simpanMatriks(a, matriksForm());
ACT.nsTemplat = a => {
  const k = a.dataset.k, ev = S.crm.set.events.find(x => x.kode === k), m = matriksForm()[k];
  modal({
    title: 'Templat — ' + esc(ev.label), size: 'lg',
    body: `<div class="mb-2"><label class="form-label" for="tp_subjek">Subjek (email)</label><input class="form-control" id="tp_subjek" value="${esc(m.subjek)}"></div>
      <label class="form-label" for="tp_pesan">Isi pesan (WA & email)</label><textarea class="form-control mono fs-sm" id="tp_pesan" rows="9">${esc(m.pesan)}</textarea>
      <div class="fs-xs text-muted mt-2">Variabel: ${(S.crm.set.variabel || []).map(v => `<code>${esc(v)}</code>`).join(' ')}</div>`,
    foot: `<button class="btn btn-light-soft me-auto" id="tpReset">Kembalikan bawaan</button><button class="btn btn-light-soft" data-bs-dismiss="modal">Batal</button><button class="btn btn-primary" id="tpSimpan"><i class="ti ti-device-floppy"></i> Simpan</button>`
  });
  $('#tpReset').onclick = () => { $('#tp_subjek').value = ev.subjek; $('#tp_pesan').value = ev.pesan; };
  $('#tpSimpan').onclick = async e => {
    const all = matriksForm();
    all[k].subjek = $('#tp_subjek').value.trim() || ev.subjek; all[k].pesan = $('#tp_pesan').value.trim() || ev.pesan;
    if (await simpanMatriks(e.currentTarget, all)) tutupModal();
  };
};
ACT.nsToken = async a => {
  const v = $('#ns_token').value.trim();
  if (v.length < 10) return toast('Tempel token Fonnte yang valid.', 'warn');
  const r = await crmAksi(a, 'rahasia.simpan', [{ FONNTE_TOKEN: v }], 'Menyimpan…');
  if (r) { S.crm.set.fonnte = { ada: r.data.FONNTE_TOKEN.ada, samar: r.data.FONNTE_TOKEN.samar }; render(); }
};
ACT.nsHapusToken = async a => {
  if (!await konfirmasi({ judul: 'Hapus token Fonnte?', isi: 'Notifikasi WhatsApp akan berhenti sampai token baru diisi.', ok: 'Hapus', bahaya: true, ikon: 'ti-key-off' })) return;
  const r = await crmAksi(a, 'rahasia.simpan', [{ FONNTE_TOKEN: '__HAPUS__' }], 'Menghapus…');
  if (r) { S.crm.set.fonnte = { ada: false, samar: '' }; render(); }
};
ACT.nsTes = async a => {
  const no = $('#ns_tes').value.trim();
  if (!waValid(no)) return toast('Nomor WhatsApp tidak valid.', 'warn');
  sibuk(a, true, 'Mengirim…');
  try { const r = await api('notif.tes', [{ no_wa: no }]); toast(r.message, 'ok'); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); }
};

// Prefetch niat: kursor/jari mendekati menu CRM → data dimuat sebelum diklik
['mouseover', 'touchstart', 'focusin'].forEach(ev => document.addEventListener(ev, e => {
  const a = e.target.closest && e.target.closest('[data-nav="crm"]');
  if (a && S.db && peran() === 'admin') muatCrm();
}, { passive: true }));

// ============================================================================
// 24c. PWA — pasang ke layar utama HP & pembaruan versi
// ============================================================================
const PWA = {
  prompt: null, mintaReload: false,
  standalone: (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true,
  ios: /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream
};
function initPwa() {
  const aman = location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if ('serviceWorker' in navigator && aman) {
    navigator.serviceWorker.register('./sw.js').then(reg => {
      if (!reg) return;
      if (reg.waiting && navigator.serviceWorker.controller) tawarkanPembaruan(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) tawarkanPembaruan(w); });
      });
      setInterval(() => { if (document.visibilityState === 'visible') reg.update().catch(() => { }); }, 30 * 60 * 1000);
    }).catch(e => console.warn('Service worker gagal:', e));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (PWA.mintaReload) { PWA.mintaReload = false; location.reload(); } });
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.prompt = e; tampilPasang(); });
  window.addEventListener('appinstalled', () => { PWA.prompt = null; PWA.standalone = true; tampilPasang(); toast('Aplikasi terpasang di perangkat Anda.', 'ok'); });
  tampilPasang();
}
function tampilPasang() {
  const bisa = !PWA.standalone && (!!PWA.prompt || PWA.ios);
  $$('.pwa-pasang').forEach(e => e.classList.toggle('d-none', !bisa));
  $$('.pwa-terpasang').forEach(e => e.classList.toggle('d-none', !PWA.standalone));
}
function tawarkanPembaruan(worker) {
  toastAksi('Versi baru aplikasi tersedia.', 'Perbarui', () => {
    if (Outbox.items.length || S.upQ.length) toast('Menunggu sinkronisasi selesai sebelum memperbarui…', 'info');
    const lanjut = () => { PWA.mintaReload = true; worker.postMessage({ tipe: 'SKIP_WAITING' }); };
    if (!Outbox.items.length && !S.upQ.length) lanjut(); else { const t = setInterval(() => { if (!Outbox.items.length && !S.upQ.length) { clearInterval(t); lanjut(); } }, 1000); }
  });
}
ACT.pasangApp = async () => {
  if (PWA.prompt) {
    PWA.prompt.prompt();
    const pilihan = await PWA.prompt.userChoice.catch(() => ({}));
    PWA.prompt = null; tampilPasang();
    if (pilihan.outcome === 'accepted') toast('Memasang aplikasi…', 'ok');
    return;
  }
  modal({
    title: 'Pasang Aplikasi di HP', size: 'sm',
    body: PWA.ios ? `<ol class="fs-sm ps-3 mb-0"><li>Buka halaman ini di <b>Safari</b>.</li><li>Ketuk tombol <b>Bagikan</b> <i class="ti ti-share"></i> di bagian bawah.</li><li>Pilih <b>Tambah ke Layar Utama</b>, lalu ketuk <b>Tambah</b>.</li></ol>`
      : `<ol class="fs-sm ps-3 mb-0"><li>Buka di <b>Google Chrome</b> (Android) atau Chrome/Edge (laptop).</li><li>Ketuk menu <b>⋮</b> di pojok kanan atas.</li><li>Pilih <b>Instal aplikasi</b> / <b>Tambahkan ke layar utama</b>.</li></ol>`,
    foot: '<button class="btn btn-primary" data-bs-dismiss="modal">Mengerti</button>'
  });
};

/** Toast dengan tombol aksi (mis. Perbarui). */
function toastAksi(msg, label, fn) {
  const el = document.createElement('div');
  el.className = 'toast-sv';
  el.setAttribute('role', 'status');
  el.innerHTML = `<i class="ti ti-sparkles tx-biru ic"></i><div class="fs-sm flex-grow-1">${esc(msg)}</div><button class="btn btn-sm btn-primary">${esc(label)}</button><button class="btn-close btn-sm" aria-label="Tutup"></button>`;
  $('#toastWrap').appendChild(el);
  el.querySelector('.btn-primary').onclick = () => { el.remove(); fn(); };
  el.querySelector('.btn-close').onclick = () => el.remove();
}

// ============================================================================
// 24d. PROFIL: nomor WhatsApp & email notifikasi, keluar dari semua perangkat
// ============================================================================
async function simpanProfil(e) {
  e.preventDefault();
  const f = e.currentTarget;
  const wa = $('#pfWa').value.trim();
  $('#pfWa').setCustomValidity(wa && !waValid(wa) ? 'x' : '');
  if (!f.checkValidity()) { f.classList.add('was-validated'); return; }
  const btn = f.querySelector('[type=submit]'); sibuk(btn, true, 'Menyimpan…');
  try { const r = await api('profil.simpan', [{ no_wa: wa, email: $('#pfEmail').value.trim() }]); terapkan(r.data); toast(r.message, 'ok'); } catch (er) { toast(er.message, 'err'); } finally { sibuk(btn, false); }
}
ACT.keluarSemua = async a => {
  if (!await konfirmasi({ judul: 'Keluar dari semua perangkat lain?', isi: 'Sesi di HP/laptop lain akan berakhir. Perangkat ini tetap masuk.', ok: 'Akhiri Sesi Lain', ikon: 'ti-devices-off' })) return;
  sibuk(a, true, 'Memproses…');
  try { const r = await api('auth.keluarSemua', []); toast(r.message, 'ok'); } catch (e) { toast(e.message, 'err'); } finally { sibuk(a, false); }
};

// ============================================================================
// 25. MULAI
// ============================================================================
function mulaiAman() {
  try {
    init();
  } catch (e) {
    console.error(e);
    (window.__svErr || []).push('init: ' + e.message);
    if (window.__svTampilErr) window.__svTampilErr();
    try { tampilLogin('Terjadi galat saat memulai: ' + e.message); } catch (e2) { /* biarkan pesan di splash */ }
  }
}
window.SV = { S, Outbox, go, api, baca, parseArr, Net, PWA, versi: VERSI_APP };   // handle debug (konsol)
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulaiAman); else mulaiAman();
})();
