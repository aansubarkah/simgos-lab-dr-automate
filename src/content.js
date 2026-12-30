/* ============================================================
 * SIMGOS Lab Label
 * Menambahkan label berwarna pada daftar "Kunjungan Pasien"
 * di SIMGOS RS sesuai status hasil laboratorium kunjungan:
 *
 *   HIJAU  "✔ Hasil Lab Ada"      : semua hasil lab sudah ada
 *   HIJAU  "✔ Hasil Lab Final"    : kunjungan lab sudah final
 *   KUNING "SEBAGIAN HASIL LAB ADA": baru sebagian hasil lab ada
 *   ABU    "Belum Ada Hasil Lab"  : belum ada hasil lab
 *
 * Berjalan di MAIN world (agar bisa mengakses ExtJS) dan
 * memakai AJAX (fetch) ke webservice SIMGOS yang sama.
 * ============================================================ */
(function () {
  'use strict';

  if (window.__SIMGOS_LAB_LABEL__) return;
  window.__SIMGOS_LAB_LABEL__ = { version: '1.8.10' };

  // ------------------------- Konfigurasi -------------------------
  var CONFIG = {
    gridXType: 'kunjungan-list',          // xtype grid daftar kunjungan pasien
    menuText: 'Kunjungan Pasien',         // teks menu sidebar
    apiHasilLab: '/webservice/layanan/hasillab',
    apiOrderLab: '/webservice/layanan/orderlab',
    apiTindakanMedis: '/webservice/layanan/tindakanmedis',
    apiParamTindakan: '/webservice/general/parametertindakanlab',
    labVisitJenis: '4',                   // JENIS_KUNJUNGAN = 4 (Laboratorium)
    orderStatusSelesai: '2',              // orderlab STATUS 2 = hasil sudah ada
    orderStatusProses: '1',               // orderlab STATUS 1 = order aktif menunggu hasil
    cacheTtlMs: 30000,                    // umur cache hasil cek (ms)
    errorRetryMs: 5000,                   // jeda coba lagi bila request gagal
    pollMs: 700,                          // interval pemantauan DOM/Ext
    concurrency: 4,                       // maksimal request AJAX bersamaan
    showPending: true,                    // tampilkan label "Belum Ada Hasil Lab"
    showLoading: true,                    // tampilkan label "Memeriksa hasil lab..."
    showMenuBadge: true,                  // tampilkan jumlah hasil di menu sidebar
    statusComboRef: 'statusaktifitas',    // reference dropdown status di toolbar grid
    labFilterOptionId: 999991,            // ID angka unik untuk opsi tambahan di dropdown status
    labFilterOptionLabel: 'Hasil Lab Lengkap', // teks opsi filter di dropdown
    labFilterBaseStatus: 1,               // STATUS kunjungan dasar saat filter aktif (1 = pasien di ruangan)
    labFilterAllLimit: 500,               // limit baris saat filter "Hasil Lab Lengkap" aktif (tampilkan semua halaman)
    autoFillCatatan: true,                // auto-isi textarea CATATAN saat klik Lihat pasien hijau
    autoFillCatatanLabel: 'CATATAN',      // nama textarea target auto-isi
    autoFillNoteSuffix: '\n\n',           // 2x newline di akhir tiap catatan (antar catatan = paragraf baru)
    autoFillDefaultNote: '-',             // catatan default bila tidak ada aturan parameter yang cocok (CATATAN kosong)
    authApi: '/webservice/authentication/isAuthenticate', // akun login SIMRS (data.NAME)
    autoSelectDoctorByAccount: true,     // otomatis pilih dokter paling mirip dengan nama akun login
    doctorStorageKey: 'simgosLabLabel.doctorId', // localStorage (legacy) ID dokter terakhir
    submitButtonLabel: 'SUBMIT',          // label tombol hijau di atas textarea CATATAN
    submitEmptyCatatan: '-'               // isi CATATAN bila kosong saat SUBMIT (CATATAN wajib diisi)
  };

  var STATE = {
    ADA: 'ada',             // HIJAU  : semua hasil lab sudah ada
    FINAL: 'final',         // HIJAU  : kunjungan lab sudah final (FINAL_HASIL = 1)
    SEBAGIAN: 'sebagian',   // KUNING : baru sebagian hasil lab yang ada
    BELUM: 'belum',         // ABU    : belum ada hasil lab
    LOADING: 'loading',     // sedang dicek
    ERROR: 'error'          // gagal cek
  };

  var LABEL_TEXT = {
    ada: '\u2714 Hasil Lab Ada',
    final: '\u2714 Hasil Lab Final',
    sebagian: 'SEBAGIAN HASIL LAB ADA',
    belum: 'Belum Ada Hasil Lab',
    loading: 'Memeriksa hasil lab\u2026',
    error: 'Gagal cek hasil lab'
  };

  // ------------------------- State internal -------------------------
  var cache = new Map();        // NOMOR kunjungan -> { state, loading, ts, detail, error }
  var paramCountCache = new Map(); // kode TINDAKAN -> Promise<number> (jumlah parameter master)
  var queue = [];               // antrean pengecekan { nomor, rec }
  var activeFetches = 0;
  var tickTimer = null;
  // Filter "Hasil Lab Lengkap (Hijau)": aktif bila opsi tambahan di dropdown
  // status (statusaktifitas) sedang terpilih. true = sembunyikan baris
  // yang belum hijau (kuning/abu-abu/masih dicek).
  var onlyComplete = false;

  // Auto-isi CATATAN: aturan dari CSV rules/lab-notes.csv + status klik Lihat
  var labRules = [];
  var rulesLoaded = false;
  var rulesError = null;
  var autoFill = null; // { nomor, startedAt, fetching, computed, notes, applied, error, doctor, doctorApplied }
  var submitInProgress = false;
  var submitStep = '';

  // Panel dokter di bawah menu "Kunjungan Pasien"
  // Sumber: dokter terpilih dari Dashboard (chrome.storage.local -> rules-loader.js)
  var configuredDoctors = null; // daftar dokter dari Dashboard
  var doctorConfigLoaded = false;
  var doctorList = [];       // { id, name } dari Dashboard
  var doctorsLoading = false;
  var doctorsLoaded = false;
  var selectedDoctorId = null;
  var doctorSelectionManual = false;
  var authUserPromise = null;
  var authAutoSelectInFlight = false;
  var scriptStartedAt = Date.now();
  try {
    selectedDoctorId = window.localStorage.getItem(CONFIG.doctorStorageKey);
    if (selectedDoctorId === '') selectedDoctorId = null;
  } catch (e) { /* localStorage tidak tersedia */ }

  // ------------------------- Utilitas AJAX -------------------------
  function getJson(url) {
    return fetch(url, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest'
      }
    }).then(function (res) {
      if (res.status === 401 || res.status === 403) {
        throw new Error('Sesi login berakhir (HTTP ' + res.status + ')');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (text) {
      var json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        throw new Error('Respon bukan JSON (mungkin sesi login berakhir)');
      }
      if (json && json.success === false && !('total' in json)) {
        throw new Error(json.message || json.detail || 'Respon gagal');
      }
      return json;
    });
  }

  function dc(url) {
    return url + (url.indexOf('?') === -1 ? '?' : '&') + '_dc=' + Date.now();
  }

  /**
   * Jumlah parameter master untuk satu kode TINDAKAN lab
   * (mis. Darah Rutin = 20 parameter). Di-cache selamanya selama sesi.
   * Judul/header bagian seperti 'Makroskopis' dan 'Sedimen' di Urine Rutin
   * tidak dihitung sebagai parameter yang diharapkan hasilnya.
   */
  function isHeaderParamRow(row) {
    var name = String((row && row.PARAMETER) || '').trim().toLowerCase();
    return name === 'makroskopis' || name === 'sedimen';
  }

  function getParamCount(tindakan) {
    var key = String(tindakan);
    if (paramCountCache.has(key)) return paramCountCache.get(key);
    var url = dc(CONFIG.apiParamTindakan + '?TINDAKAN=' + encodeURIComponent(key) +
      '&STATUS=1&page=1&start=0&limit=100');
    var p = getJson(url).then(function (j) {
      var total = Number((j && j.total) || 0);
      var rows = (j && Array.isArray(j.data)) ? j.data : [];
      if (!rows.length) return total;
      var headers = rows.filter(isHeaderParamRow).length;
      return Math.max(0, total - headers);
    });
    paramCountCache.set(key, p);
    p.catch(function () {
      if (paramCountCache.get(key) === p) paramCountCache.delete(key);
    });
    return p;
  }

  function hasilUrlFor(nomor) {
    return dc(CONFIG.apiHasilLab + '?KUNJUNGAN=' + encodeURIComponent(nomor) +
      '&page=1&start=0&limit=1');
  }

  /**
   * Cek status hasil laboratorium untuk sebuah kunjungan.
   *
   * 1. Bila FINAL_HASIL = 1               -> FINAL (hijau)
   *
   * 2. Kunjungan lab (JENIS_KUNJUNGAN = 4):
   *    - Ambil daftar pemeriksaan (tindakan medis aktif) kunjungan.
   *    - Jumlah parameter yang diharapkan = total parameter master tiap
   *      pemeriksaan (parametertindakanlab).
   *    - Jumlah hasil yang sudah ada = total hasillab kunjungan.
   *    - hasil = 0                      -> BELUM
   *    - hasil >= jumlah parameter      -> ADA (semua hasil sudah ada, hijau)
   *    - 0 < hasil < jumlah parameter   -> SEBAGIAN (kuning)
   *
   * 3. Kunjungan non-lab (RJ/RI/GD/dll.):
   *    - Ambil order lab kunjungan. Order aktif = STATUS 1 (proses) / 2 (selesai).
   *    - Semua order aktif STATUS 2     -> ADA (hijau)
   *    - Sebagian STATUS 2, sisanya 1   -> SEBAGIAN (kuning)
   *    - Tidak ada STATUS 2             -> BELUM
   */
  function checkVisit(rec) {
    var nomor = String(rec.NOMOR || '');

    if (String(rec.FINAL_HASIL) === '1') {
      return Promise.resolve({
        state: STATE.FINAL,
        detail: { tanggal: rec.FINAL_HASIL_TANGGAL || null, source: 'kunjungan' }
      });
    }

    if (String(rec.JENIS_KUNJUNGAN) === CONFIG.labVisitJenis) {
      return checkLabVisit(nomor);
    }
    return checkNonLabVisit(nomor);
  }

  function checkLabVisit(nomor) {
    var cols = encodeURIComponent(JSON.stringify(['ID', 'TINDAKAN', 'STATUS']));
    var tmUrl = dc(CONFIG.apiTindakanMedis + '?KUNJUNGAN=' + encodeURIComponent(nomor) +
      '&STATUS=1&COLUMNS=' + cols + '&page=1&start=0&limit=100');

    return getJson(tmUrl).then(function (tm) {
      var daftar = (tm && Array.isArray(tm.data)) ? tm.data : [];
      var aktif = daftar.filter(function (t) { return String(t.STATUS) === '1'; });

      var hasilPromise = getJson(hasilUrlFor(nomor));
      var paramPromise = Promise.all(aktif.map(function (t) {
        return getParamCount(t.TINDAKAN).then(function (n) {
          return { expected: n };
        });
      }));

      return Promise.all([hasilPromise, paramPromise]).then(function (arr) {
        var h = arr[0];
        var params = arr[1];
        var actual = Number((h && h.total) || 0);
        var expected = params.reduce(function (sum, p) { return sum + p.expected; }, 0);
        var first = (h && h.data && h.data[0]) || null;
        var detail = {
          total: actual,
          expected: expected,
          tests: aktif.length,
          tanggal: (first && first.TANGGAL) || null,
          source: 'hasillab'
        };

        if (aktif.length === 0) {
          // Tidak ada pemeriksaan aktif; pakai jumlah hasil apa adanya
          return actual > 0
            ? { state: STATE.ADA, detail: detail }
            : { state: STATE.BELUM, detail: detail };
        }
        if (actual <= 0) {
          return { state: STATE.BELUM, detail: detail };
        }
        if (expected <= 0 || actual >= expected) {
          return { state: STATE.ADA, detail: detail };
        }
        return { state: STATE.SEBAGIAN, detail: detail };
      });
    });
  }

  function checkNonLabVisit(nomor) {
    var cols = encodeURIComponent(JSON.stringify(['NOMOR', 'STATUS', 'TANGGAL']));
    var orderUrl = dc(CONFIG.apiOrderLab + '?KUNJUNGAN=' + encodeURIComponent(nomor) +
      '&COLUMNS=' + cols + '&page=1&start=0&limit=100');

    return getJson(orderUrl).then(function (o) {
      var orders = (o && Array.isArray(o.data)) ? o.data : [];
      var aktif = orders.filter(function (x) {
        var s = String(x.STATUS);
        return s === CONFIG.orderStatusSelesai || s === CONFIG.orderStatusProses;
      });
      var selesai = aktif.filter(function (x) {
        return String(x.STATUS) === CONFIG.orderStatusSelesai;
      });
      var menunggu = aktif.length - selesai.length;

      if (aktif.length === 0) {
        // Tidak ada order aktif: cek fallback hasil lab yang tertaut langsung
        return getJson(hasilUrlFor(nomor)).then(function (h) {
          var total = Number((h && h.total) || 0);
          if (total > 0) {
            var first = (h && h.data && h.data[0]) || null;
            return {
              state: STATE.ADA,
              detail: { total: total, tanggal: (first && first.TANGGAL) || null, source: 'hasillab' }
            };
          }
          return { state: STATE.BELUM, detail: { total: 0 } };
        });
      }

      var latest = selesai.map(function (x) { return x.TANGGAL; }).sort().pop() || null;
      var detail = {
        orders: aktif.length,
        selesai: selesai.length,
        tanggal: latest,
        source: 'orderlab'
      };

      if (selesai.length === 0) {
        return { state: STATE.BELUM, detail: detail };
      }
      if (menunggu > 0) {
        return { state: STATE.SEBAGIAN, detail: detail };
      }
      return { state: STATE.ADA, detail: detail };
    });
  }

  // ------------------------- Antrean pengecekan -------------------------
  function snapshotRecord(rec) {
    return {
      NOMOR: String(rec.get('NOMOR') || ''),
      JENIS_KUNJUNGAN: String(rec.get('JENIS_KUNJUNGAN') || ''),
      FINAL_HASIL: String(rec.get('FINAL_HASIL') || '0'),
      FINAL_HASIL_TANGGAL: rec.get('FINAL_HASIL_TANGGAL') || null
    };
  }

  function shouldCheck(nomor) {
    var e = cache.get(nomor);
    if (!e) return true;
    if (e.loading) return false;
    var age = Date.now() - e.ts;
    if (e.state === STATE.ERROR) return age > CONFIG.errorRetryMs;
    return age > CONFIG.cacheTtlMs;
  }

  function enqueueCheck(rec) {
    var nomor = String(rec.NOMOR || '');
    if (!nomor) return;
    var existing = cache.get(nomor);
    if (existing && existing.loading) return;
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].nomor === nomor) return;
    }
    if (existing) {
      existing.loading = true; // tetap tampilkan state lama selama refresh
    } else {
      cache.set(nomor, { state: STATE.LOADING, loading: true, ts: 0, detail: null });
    }
    queue.push({ nomor: nomor, rec: rec });
    pumpQueue();
  }

  function pumpQueue() {
    while (activeFetches < CONFIG.concurrency && queue.length > 0) {
      (function (job) {
        activeFetches++;
        checkVisit(job.rec).then(function (result) {
          cache.set(job.nomor, {
            state: result.state,
            detail: result.detail || null,
            loading: false,
            ts: Date.now()
          });
        }).catch(function (err) {
          var prev = cache.get(job.nomor);
          var keepOld = prev && prev.ts && prev.state && prev.state !== STATE.LOADING && prev.state !== STATE.ERROR;
          if (keepOld) {
            prev.loading = false;
            prev.ts = Date.now();
            prev.error = String((err && err.message) || err);
          } else {
            cache.set(job.nomor, {
              state: STATE.ERROR,
              detail: null,
              loading: false,
              ts: Date.now(),
              error: String((err && err.message) || err)
            });
          }
        }).then(function () {
          activeFetches--;
          pumpQueue();
        });
      })(queue.shift());
    }
  }

  // ------------------------- Akses ExtJS -------------------------
  function hasExt() {
    return typeof window.Ext !== 'undefined' && window.Ext &&
      window.Ext.ComponentQuery && typeof window.Ext.ComponentQuery.query === 'function';
  }

  function getKunjunganGrids() {
    if (!hasExt()) return [];
    try {
      return window.Ext.ComponentQuery.query(CONFIG.gridXType).filter(function (g) {
        return g && !g.isDestroyed && g.getStore && g.getView && g.getView();
      });
    } catch (e) {
      return [];
    }
  }

  function isGridVisible(grid) {
    try {
      if (typeof grid.isVisible === 'function' && !grid.isVisible(true)) return false;
      var el = grid.getEl && grid.getEl();
      if (el && el.dom && el.dom.offsetParent === null && el.dom.getClientRects().length === 0) return false;
      return true;
    } catch (e) {
      return false;
    }
  }

  function hookGrid(grid) {
    try {
      var store = grid.getStore();
      if (store && !store.__simgosLabHooked) {
        store.__simgosLabHooked = true;
        store.on('load', function () {
          // Data daftar kunjungan baru dimuat (termasuk auto-refresh):
          // kosongkan cache agar status hasil lab dicek ulang.
          cache.clear();
          queue.length = 0;
        });
      }
      var view = grid.getView();
      if (view && !view.__simgosLabHooked) {
        view.__simgosLabHooked = true;
        view.on('refresh', function () {
          setTimeout(tick, 0);
        });
      }
    } catch (e) {
      // abaikan; ExtJS kadang belum siap saat pertama terlihat
    }
  }

  // ------------------------- Filter "Hasil Lab Lengkap (Hijau)" di dropdown status -------------------------
  function getStatusCombo(grid) {
    try {
      return grid.down('[reference=' + CONFIG.statusComboRef + ']');
    } catch (e) {
      return null;
    }
  }

  /**
   * Sisipkan opsi "Hasil Lab Lengkap (Hijau)" ke dropdown status
   * (Pasien berada di ruangan / Batal Kunjungan / Selesai), dan
   * pastikan controller hanya mengirim STATUS dasar (1) ke server
   * ketika opsi filter ini yang dipilih.
   */
  function ensureStatusFilter(grid) {
    var combo = getStatusCombo(grid);
    if (!combo) return;
    var store = null;
    try {
      store = combo.getStore();
    } catch (e) {
      store = null;
    }
    if (!store) return;

    // Patch controller.doFilterStatus sekali per controller
    var ctrl = grid.getController ? grid.getController() : null;
    if (ctrl && !ctrl.__simgosLabPatched && typeof ctrl.doFilterStatus === 'function') {
      (function (controller) {
        var origDoFilterStatus = controller.doFilterStatus;
        controller.doFilterStatus = function () {
          var isLabCompleteFilter = false;
          try {
            if (this.filter && this.filter.status &&
                String(this.filter.status.value) === String(CONFIG.labFilterOptionId)) {
              // Opsi filter dipilih: server tetap diminta daftar STATUS dasar
              // (pasien berada di ruangan), lalu baris non-hijau disembunyikan di klien.
              isLabCompleteFilter = true;
              this.filter.status.checked = true;
              this.filter.status.value = CONFIG.labFilterBaseStatus;
            }
          } catch (e) { /* lanjutkan saja */ }
          // Saat filter "Hasil Lab Lengkap" aktif, perbesar limit store agar
          // semua kunjungan aktif (semua halaman) ikut dicek dan disaring.
          try {
            var gridInst = null;
            var gs = (window.Ext && window.Ext.ComponentQuery) ? window.Ext.ComponentQuery.query('kunjungan-list') : [];
            for (var gi = 0; gi < gs.length; gi++) {
              if (gs[gi] && gs[gi].isVisible && gs[gi].isVisible(true)) { gridInst = gs[gi]; break; }
            }
            if (!gridInst && gs.length) gridInst = gs[0];
            var store = gridInst && gridInst.getStore ? gridInst.getStore() : null;
            if (!store) return origDoFilterStatus.apply(this, arguments);
            if (store.__simgosLabOrigPageSize === undefined) {
              var curSize = store.getPageSize ? Number(store.getPageSize()) : Number(store.pageSize || 0);
              if (curSize > 0 && curSize !== Number(CONFIG.labFilterAllLimit)) {
                store.__simgosLabOrigPageSize = curSize;
              }
            }
            if (isLabCompleteFilter) {
              if (Number(store.pageSize) !== Number(CONFIG.labFilterAllLimit)) {
                store.pageSize = Number(CONFIG.labFilterAllLimit);
              }
            } else if (store.__simgosLabOrigPageSize) {
              if (Number(store.pageSize) !== Number(store.__simgosLabOrigPageSize)) {
                store.pageSize = Number(store.__simgosLabOrigPageSize);
              }
            }
          } catch (e) { /* lanjutkan saja */ }
          return origDoFilterStatus.apply(this, arguments);
        };
        controller.__simgosLabPatched = true;
      })(ctrl);
    }

    // Tambahkan opsi filter ke store combo bila belum ada
    var option = null;
    try {
      option = store.findRecord('ID', CONFIG.labFilterOptionId);
    } catch (e) {
      option = null;
    }
    if (!option) {
      // Cek juga berdasarkan teks label (untuk menghindari duplikat)
      var all = store.getRange();
      for (var i = 0; i < all.length; i++) {
        if (String(all[i].get('DESKRIPSI')) === CONFIG.labFilterOptionLabel) {
          option = all[i];
          break;
        }
      }
    }
    if (option && String(option.get('ID')) !== String(CONFIG.labFilterOptionId)) {
      try { option.set('ID', CONFIG.labFilterOptionId); } catch (e) { /* abaikan */ }
    }
    if (!option) {
      store.add({
        ID: CONFIG.labFilterOptionId,
        JENIS: 31,
        DESKRIPSI: CONFIG.labFilterOptionLabel,
        REF_ID: '',
        TEKS: '',
        CONFIG: null,
        SCORING: '0',
        STATUS: 1,
        TABEL_ID: null
      });
    }

    // Saat opsi filter dipilih, langsung jalankan tick agar baris segera disaring
    if (!combo.__simgosLabSelectHooked) {
      combo.__simgosLabSelectHooked = true;
      combo.on('select', function () {
        window.setTimeout(function () {
          try { tick(); } catch (e) { /* abaikan */ }
        }, 0);
      });
    }
  }

  function isOnlyCompleteSelected(grid) {
    var combo = getStatusCombo(grid);
    if (!combo) return false;
    try {
      return String(combo.getValue()) === String(CONFIG.labFilterOptionId);
    } catch (e) {
      return false;
    }
  }

  // ------------------------- Dokter dari Dashboard (banyak dokter + 1 aktif) -------------------------
  function normalizeDoctorId(id) {
    var raw = String(id === undefined || id === null ? '' : id).trim();
    if (!raw) return null;
    return /^\d+$/.test(raw) ? Number(raw) : raw;
  }

  function normalizePersonName(value) {
    var text = String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!text) return '';
    var drop = {
      dr: 1, drs: 1, dra: 1, prof: 1, hj: 1, h: 1, haj: 1,
      sp: 1, pk: 1, spk: 1, spd: 1, spkk: 1, mk: 1, mkes: 1,
      mm: 1, msi: 1, ma: 1, ms: 1, phd: 1, finasim: 1, tht: 1, kl: 1
    };
    var parts = text.split(/\s+/);
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i] || drop[parts[i]]) continue;
      kept.push(parts[i]);
    }
    return kept.length ? kept.join(' ') : text;
  }

  function levenshteinDistance(a, b) {
    var s = String(a || ''), t = String(b || '');
    if (s === t) return 0;
    if (!s.length) return t.length;
    if (!t.length) return s.length;
    var prev = [];
    var cur = [];
    for (var j = 0; j <= t.length; j++) prev[j] = j;
    for (var i = 1; i <= s.length; i++) {
      cur[0] = i;
      for (var k = 1; k <= t.length; k++) {
        var cost = s.charAt(i - 1) === t.charAt(k - 1) ? 0 : 1;
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
      }
      for (var m = 0; m <= t.length; m++) prev[m] = cur[m];
    }
    return prev[t.length];
  }

  function bigramDice(a, b) {
    var s = String(a || '').replace(/\s+/g, ' ');
    var t = String(b || '').replace(/\s+/g, ' ');
    if (!s || !t) return 0;
    if (s.length < 2) s = s + ' ';
    if (t.length < 2) t = t + ' ';
    var map = {};
    var totalA = 0;
    for (var i = 0; i < s.length - 1; i++) {
      var g = s.substr(i, 2);
      map[g] = (map[g] || 0) + 1;
      totalA++;
    }
    var common = 0;
    var totalB = 0;
    for (var j = 0; j < t.length - 1; j++) {
      var h = t.substr(j, 2);
      totalB++;
      if (map[h] > 0) { common++; map[h]--; }
    }
    return (totalA + totalB) > 0 ? (2 * common) / (totalA + totalB) : 0;
  }

  function tokenDice(a, b) {
    var ta = String(a || '').split(/\s+/).filter(Boolean);
    var tb = String(b || '').split(/\s+/).filter(Boolean);
    if (!ta.length || !tb.length) return 0;
    var map = {};
    for (var i = 0; i < ta.length; i++) map[ta[i]] = (map[ta[i]] || 0) + 1;
    var common = 0;
    for (var j = 0; j < tb.length; j++) {
      if (map[tb[j]] > 0) { common++; map[tb[j]]--; }
    }
    return (2 * common) / (ta.length + tb.length);
  }

  function textSimilarity(a, b) {
    var x = normalizePersonName(a);
    var y = normalizePersonName(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    if (x.indexOf(y) !== -1 || y.indexOf(x) !== -1) return 0.95;
    var bigram = bigramDice(x, y);
    var token = tokenDice(x, y);
    var maxLen = Math.max(x.length, y.length);
    var lev = maxLen > 0 ? 1 - (levenshteinDistance(x, y) / maxLen) : 0;
    return 0.45 * bigram + 0.35 * token + 0.2 * lev;
  }

  function fetchAuthUser() {
    if (authUserPromise) return authUserPromise;
    var url = dc(CONFIG.authApi);
    authUserPromise = getJson(url).then(function (j) {
      var d = j && j.data ? j.data : null;
      if (!d || !(d.NAME || d.NAMA)) return null;
      return {
        id: d.ID !== undefined && d.ID !== null ? String(d.ID) : '',
        name: String(d.NAME || d.NAMA || '').trim(),
        nip: String(d.NIP || '').trim()
      };
    }).catch(function () {
      authUserPromise = null; // izinkan coba lagi nanti
      return null;
    });
    return authUserPromise;
  }

  function autoSelectDoctorByAccount() {
    if (!CONFIG.autoSelectDoctorByAccount) return;
    if (!doctorList.length || doctorSelectionManual) return;
    if (authAutoSelectInFlight) return;
    authAutoSelectInFlight = true;
    fetchAuthUser().then(function (account) {
      authAutoSelectInFlight = false;
      if (!account || !account.name || !doctorList.length || doctorSelectionManual) return;
      var best = null;
      var bestScore = -1;
      for (var i = 0; i < doctorList.length; i++) {
        var score = textSimilarity(account.name, doctorList[i].name);
        if (score > bestScore) { bestScore = score; best = doctorList[i]; }
      }
      if (!best) return;
      if (String(selectedDoctorId) === String(best.id)) return;
      selectedDoctorId = best.id;
      try { window.localStorage.setItem(CONFIG.doctorStorageKey, String(best.id)); } catch (e) { /* abaikan */ }
      if (window.console && console.info) {
        console.info('[SIMGOS Lab Label] dokter dipilih otomatis dari akun "' + account.name + '": ' +
          best.name + ' (ID ' + best.id + ', skor ' + bestScore.toFixed(2) + ')');
      }
      try {
        window.postMessage({
          source: 'simgos-lab-label-page',
          type: 'SET_ACTIVE_DOCTOR',
          doctorId: String(best.id)
        }, '*');
      } catch (e) { /* abaikan */ }
    });
  }

  function applyDoctorsConfig(doctors, activeDoctor) {
    var list = [];
    var seen = {};
    if (Array.isArray(doctors)) {
      doctors.forEach(function (d) {
        if (!d || d.id === undefined || d.id === null || !String(d.id).trim() || !d.name) return;
        var id = normalizeDoctorId(d.id);
        var key = String(id);
        if (!id || seen[key]) return;
        seen[key] = true;
        list.push({ id: id, name: String(d.name).trim() });
      });
    }
    configuredDoctors = list;
    doctorList = list;
    var activeId = null;
    if (activeDoctor && activeDoctor.id !== undefined && activeDoctor.id !== null) {
      var rawActive = String(activeDoctor.id).trim();
      var aid = /^\d+$/.test(rawActive) ? Number(rawActive) : rawActive;
      if (seen[String(aid)]) activeId = aid;
    }
    selectedDoctorId = activeId !== null ? activeId : (list.length ? list[0].id : null);
    doctorConfigLoaded = true;
    doctorsLoading = false;
    doctorsLoaded = true;
    try {
      if (selectedDoctorId !== null && selectedDoctorId !== undefined) {
        window.localStorage.setItem(CONFIG.doctorStorageKey, String(selectedDoctorId));
      } else {
        window.localStorage.removeItem(CONFIG.doctorStorageKey);
      }
    } catch (e) { /* localStorage tidak tersedia */ }
    if (window.console && console.info) {
      var activeDoc = null;
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(selectedDoctorId)) { activeDoc = list[i]; break; }
      }
      console.info('[SIMGOS Lab Label] daftar dokter dari Dashboard: ' +
        (list.length ? list.length + ' dokter' : 'kosong') +
        (activeDoc ? '; aktif: ' + activeDoc.name + ' (ID ' + activeDoc.id + ')' : '; belum ada dokter aktif'));
    }
    autoSelectDoctorByAccount();
  }

  function normalizeSelectedDoctor() {
    if (!doctorList.length) { selectedDoctorId = null; return; }
    var found = false;
    if (selectedDoctorId !== null && selectedDoctorId !== undefined && String(selectedDoctorId) !== '') {
      for (var i = 0; i < doctorList.length; i++) {
        if (String(doctorList[i].id) === String(selectedDoctorId)) {
          found = true;
          selectedDoctorId = doctorList[i].id;
          break;
        }
      }
    }
    if (!found) selectedDoctorId = doctorList[0].id;
  }

  function getSelectedDoctor() {
    if (!doctorList.length) return null;
    normalizeSelectedDoctor();
    for (var i = 0; i < doctorList.length; i++) {
      if (String(doctorList[i].id) === String(selectedDoctorId)) return doctorList[i];
    }
    return null;
  }

  function findKunjunganMenuRow() {
    var items = document.querySelectorAll('.x-treelist-item');
    for (var i = 0; i < items.length; i++) {
      var row = items[i].querySelector(':scope > .x-treelist-row');
      if (!row) continue;
      var textEl = row.querySelector('.x-treelist-item-text');
      if (textEl && textEl.textContent.replace(/\s+/g, ' ').trim() === CONFIG.menuText) {
        return { li: items[i], row: row };
      }
    }
    return null;
  }

  function requestOpenDashboard() {
    try {
      window.postMessage({ source: 'simgos-lab-label-page', type: 'OPEN_DASHBOARD' }, '*');
    } catch (e) { /* abaikan */ }
  }

  /**
   * Panel dropdown dokter mengambang (fixed) tepat di bawah baris menu
   * "Kunjungan Pasien" pada sidebar. Daftar dokter dari Dashboard;
   * dropdown memilih 1 dokter aktif.
   */
  function ensureDoctorPanel() {
    var found = findKunjunganMenuRow();
    var panel = document.querySelector('.simgos-lab-doctor-panel');
    if (!found) {
      if (panel) panel.style.display = 'none';
      return;
    }
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'simgos-lab-doctor-panel';
      panel.innerHTML =
        '<div class="simgos-lab-doctor-head">' +
          '<span class="simgos-lab-doctor-title">Dokter</span>' +
          '<button type="button" class="simgos-lab-doctor-open" title="Buka Dashboard untuk mengatur daftar dokter">Dashboard</button>' +
        '</div>' +
        '<select class="simgos-lab-doctor-select" aria-label="Dokter aktif"></select>';
      document.body.appendChild(panel);
      var openBtn = panel.querySelector('.simgos-lab-doctor-open');
      if (openBtn) {
        openBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          requestOpenDashboard();
        });
      }
      var selNew = panel.querySelector('.simgos-lab-doctor-select');
      if (selNew) {
        selNew.addEventListener('change', function () {
          if (!selNew.value) return;
          doctorSelectionManual = true;
          selectedDoctorId = normalizeDoctorId(selNew.value);
          try {
            window.localStorage.setItem(CONFIG.doctorStorageKey, String(selectedDoctorId));
          } catch (e) { /* localStorage tidak tersedia */ }
          try {
            window.postMessage({
              source: 'simgos-lab-label-page',
              type: 'SET_ACTIVE_DOCTOR',
              doctorId: selNew.value
            }, '*');
          } catch (e) { /* abaikan */ }
          var picked = getSelectedDoctor();
          if (window.console && console.info) {
            console.info('[SIMGOS Lab Label] dokter aktif dipilih di sidebar: ' +
              (picked ? picked.name + ' (ID ' + picked.id + ')' : String(selectedDoctorId)));
          }
        });
      }
    }
    var select = panel.querySelector('.simgos-lab-doctor-select');
    if (select) {
      var loading = !doctorConfigLoaded && Date.now() - scriptStartedAt < 2000;
      var sig = doctorList.length
        ? doctorList.map(function (d) { return d.id + '=' + d.name; }).join('|')
        : 'empty|' + (loading ? 'loading' : 'none');
      if (select.getAttribute('data-sig') !== sig) {
        select.innerHTML = '';
        if (!doctorList.length) {
          var opt0 = document.createElement('option');
          opt0.value = '';
          opt0.textContent = loading ? 'Memuat dokter\u2026' : 'Belum dipilih \u2014 buka Dashboard';
          select.appendChild(opt0);
        } else {
          doctorList.forEach(function (d) {
            var opt = document.createElement('option');
            opt.value = String(d.id);
            opt.textContent = d.name;
            select.appendChild(opt);
          });
        }
        select.setAttribute('data-sig', sig);
      }
      if (doctorList.length && String(select.value) !== String(selectedDoctorId)) {
        select.value = String(selectedDoctorId);
      }
    }
    var rect = found.row.getBoundingClientRect();
    var sideEl = found.li.closest ? found.li.closest('.x-treelist') : null;
    var sideRect = sideEl ? sideEl.getBoundingClientRect() : null;
    if (!rect.width || !rect.height || rect.bottom <= 0 || rect.top > window.innerHeight) {
      panel.style.display = 'none';
      return;
    }
    var width = Math.max(170, Math.round(Math.min(rect.width, sideRect && sideRect.width ? sideRect.width : rect.width) - 16));
    panel.style.display = 'block';
    panel.style.left = Math.max(4, Math.round(rect.left + 8)) + 'px';
    panel.style.top = Math.round(rect.bottom + 4) + 'px';
    panel.style.width = width + 'px';
  }

  // ------------------------- Tombol SUBMIT di atas textarea CATATAN -------------------------
  function sleepMs(ms) {
    return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
  }

  var BRAILLE_FRAMES = ['\u280b', '\u2819', '\u2839', '\u2838', '\u283c', '\u2834', '\u2826', '\u2827', '\u2807', '\u280f'];
  var submitOverlayEl = null;
  var submitOverlayTimer = null;

  function ensureSubmitOverlay() {
    if (submitOverlayEl && submitOverlayEl.parentNode) return submitOverlayEl;
    var overlay = document.getElementById('simgos-lab-submit-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'simgos-lab-submit-overlay';
      overlay.className = 'simgos-lab-submit-overlay';
      overlay.setAttribute('role', 'status');
      overlay.setAttribute('aria-live', 'polite');
      overlay.innerHTML =
        '<div class="simgos-lab-submit-overlay-box">' +
          '<div class="simgos-lab-braille" aria-hidden="true">' + BRAILLE_FRAMES[0] + '</div>' +
          '<div class="simgos-lab-submit-overlay-title">Memproses SUBMIT\u2026</div>' +
          '<div class="simgos-lab-submit-overlay-step"></div>' +
        '</div>';
      (document.body || document.documentElement).appendChild(overlay);
    }
    submitOverlayEl = overlay;
    return overlay;
  }

  function formatOverlayStep(step) {
    var text = String(step || '').replace(/^Langkah\s+\d+\s*:\s*/i, '').trim();
    if (!text) return '';
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function showSubmitOverlay(step) {
    var overlay = ensureSubmitOverlay();
    overlay.hidden = false;
    overlay.style.display = 'flex';
    var spinner = overlay.querySelector('.simgos-lab-braille');
    var stepEl = overlay.querySelector('.simgos-lab-submit-overlay-step');
    if (stepEl) stepEl.textContent = formatOverlayStep(step);
    if (submitOverlayTimer) {
      window.clearInterval(submitOverlayTimer);
      submitOverlayTimer = null;
    }
    var idx = 0;
    if (spinner) spinner.textContent = BRAILLE_FRAMES[0];
    submitOverlayTimer = window.setInterval(function () {
      idx = (idx + 1) % BRAILLE_FRAMES.length;
      if (spinner && spinner.parentNode) spinner.textContent = BRAILLE_FRAMES[idx];
    }, 90);
  }

  function updateSubmitOverlayStep(step) {
    if (!submitOverlayEl || submitOverlayEl.hidden) return;
    var stepEl = submitOverlayEl.querySelector('.simgos-lab-submit-overlay-step');
    if (stepEl) stepEl.textContent = formatOverlayStep(step);
  }

  function hideSubmitOverlay() {
    if (submitOverlayTimer) {
      window.clearInterval(submitOverlayTimer);
      submitOverlayTimer = null;
    }
    if (submitOverlayEl) {
      submitOverlayEl.hidden = true;
      submitOverlayEl.style.display = 'none';
    }
  }

  function setSubmitStep(step) {
    submitStep = step || '';
    updateSubmitOverlayStep(step);
    if (step && window.console && console.info) {
      console.info('[SIMGOS Lab Label] SUBMIT: ' + step);
    }
  }

  function waitUntil(condition, timeoutMs, intervalMs) {
    var deadline = Date.now() + (timeoutMs || 10000);
    return new Promise(function (resolve, reject) {
      (function check() {
        var ok = false;
        try { ok = !!condition(); } catch (e) { ok = false; }
        if (ok) { resolve(true); return; }
        if (Date.now() > deadline) {
          reject(new Error((submitStep ? submitStep + ' \u2014 ' : '') + 'Waktu tunggu habis'));
          return;
        }
        window.setTimeout(check, intervalMs || 200);
      })();
    });
  }

  function getSignedReportIds(nomor) {
    var url = dc('/webservice/plugins/request-report?limit=100&DOCUMENT_DIRECTORY_ID=4&REF_ID=' +
      encodeURIComponent(nomor) + '&page=1&start=0');
    return getJson(url).then(function (j) {
      var ids = {};
      var rows = (j && j.data) || [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r && r.ID && r.TTD_TANGGAL) ids[r.ID] = true;
      }
      return ids;
    }).catch(function () { return null; });
  }

  function hasNewSignedReport(nomor, baselineIds) {
    var url = dc('/webservice/plugins/request-report?limit=100&DOCUMENT_DIRECTORY_ID=4&REF_ID=' +
      encodeURIComponent(nomor) + '&page=1&start=0');
    return getJson(url).then(function (j) {
      var rows = (j && j.data) || [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r && r.ID && r.TTD_TANGGAL && (!baselineIds || !baselineIds[r.ID])) return true;
      }
      return false;
    }).catch(function () { return false; });
  }

  function waitNewSignedReport(nomor, baselineIds, timeoutMs) {
    var deadline = Date.now() + (timeoutMs || 20000);
    return new Promise(function (resolve, reject) {
      (function check() {
        hasNewSignedReport(nomor, baselineIds).then(function (ok) {
          if (ok) { resolve(true); return; }
          if (Date.now() > deadline) {
            reject(new Error('Laporan bertanda tangan belum tercatat di server'));
            return;
          }
          window.setTimeout(check, 400);
        });
      })();
    });
  }

  function isDomVisible(el) {
    return !!(el && el.getClientRects && el.getClientRects().length > 0);
  }

  function findVisibleWindowByTitle(title) {
    if (!hasExt()) return null;
    try {
      var wins = window.Ext.ComponentQuery.query('window');
      for (var i = 0; i < wins.length; i++) {
        var w = wins[i];
        if (!w || w.isDestroyed) continue;
        if (w.isVisible && !w.isVisible(true)) continue;
        if (String(w.title || '') === title) return w;
      }
    } catch (e) { /* abaikan */ }
    return null;
  }

  function findVisibleDomButton(root, match) {
    if (!root) return null;
    var btns = root.querySelectorAll('.x-btn');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!isDomVisible(b)) continue;
      if (match(b)) return b;
    }
    return null;
  }

  function findButtonByText(root, text) {
    return findVisibleDomButton(root, function (b) { return (b.innerText || '').trim() === text; });
  }

  function findButtonByQtip(root, qtip) {
    return findVisibleDomButton(root, function (b) { return (b.getAttribute('data-qtip') || '') === qtip; });
  }

  function findVisibleDetailForm() {
    if (!hasExt()) return null;
    try {
      var forms = window.Ext.ComponentQuery.query('form-hasil-lab-catatan');
      for (var i = 0; i < forms.length; i++) {
        var f = forms[i];
        if (f && !f.isDestroyed && f.isVisible && f.isVisible(true)) return f;
      }
    } catch (e) { /* abaikan */ }
    return null;
  }

  function findVisibleDetailWindow() {
    if (!hasExt()) return null;
    try {
      var wins = window.Ext.ComponentQuery.query('window');
      for (var i = 0; i < wins.length; i++) {
        var w = wins[i];
        if (!w || w.isDestroyed || !w.isVisible || !w.isVisible(true)) continue;
        if (w.down && w.down('form-hasil-lab-catatan')) return w;
      }
    } catch (e) { /* abaikan */ }
    return null;
  }

  function notifySubmitToast(msg) {
    try {
      if (window.Ext && typeof window.Ext.toast === 'function') {
        window.Ext.toast({ html: msg, align: 't', hideDuration: 4000 });
        return;
      }
    } catch (e) { /* lanjut ke console */ }
    if (window.console && console.info) console.info('[SIMGOS Lab Label] ' + msg);
  }

  function setSubmitBusy(busy) {
    submitInProgress = !!busy;
    var btns = document.querySelectorAll('.simgos-lab-submit-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].disabled = !!busy;
      btns[i].textContent = busy ? 'MEMPROSES...' : CONFIG.submitButtonLabel;
    }
  }

  /**
   * Otomasi SUBMIT (langkah 1-11):
   *  1. Terapkan dokter aktif ke field DOKTER; isi CATATAN bila kosong.
   *  2. Klik Simpan catatan (kanan bawah).
   *  3. Klik Perbarui Data (kanan atas).
   *  4. Preview -> Format II (kiri bawah).
   *  5. Di jendela Preview Dokumen klik Tanda Tangan.
   *  6. Pop-up konfirmasi -> Ya, lalu verifikasi tanda tangan di server.
   *  7. Tutup jendela preview.
   *  8. Klik Final di panel Hasil Laboratorium (dilewati bila tombol tidak ada).
   *  9. Pop-up Final Hasil Laboratorium -> Ya.
   * 10. Klik Final Kunjungan (kanan atas).
   * 11. Pop-up Final Kunjungan -> Ya.
   */
  function onSubmitClick() {
    if (submitInProgress) return;
    setSubmitBusy(true);
    showSubmitOverlay('Menyiapkan\u2026');
    Promise.resolve().then(runSubmitAutomation).catch(function (err) {
      var msg = String((err && err.message) || err);
      if (submitStep && msg.indexOf(submitStep) === -1) msg = submitStep + ' \u2014 ' + msg;
      if (window.console && console.warn) console.warn('[SIMGOS Lab Label] SUBMIT gagal:', msg);
      hideSubmitOverlay();
      notifySubmitToast('SUBMIT gagal: ' + msg);
    }).then(function () {
      submitStep = '';
      setSubmitBusy(false);
      hideSubmitOverlay();
    });
  }

  function runSubmitAutomation() {
    setSubmitStep('Langkah 1: siapkan dokter & CATATAN');
    var form = findVisibleDetailForm();
    if (!form) return Promise.reject(new Error('Form Catatan tidak ditemukan'));
    var rec = form.getViewModel ? form.getViewModel().get('record') : null;
    if (!rec || !rec.get) return Promise.reject(new Error('Record Catatan tidak ditemukan'));
    var nomor = String(rec.get('KUNJUNGAN') || '');
    if (!nomor) return Promise.reject(new Error('Nomor kunjungan tidak ditemukan'));
    // Catat laporan yang sudah bertanda tangan sebelum proses (untuk verifikasi langkah 6)
    var signedBaseline = null;
    var signedBaselineReady = Promise.race([
      getSignedReportIds(nomor),
      sleepMs(5000).then(function () { return null; })
    ]).then(function (ids) {
      signedBaseline = ids || null;
      return signedBaseline;
    });

    // ---- Langkah 1: pastikan dokter & CATATAN valid ----
    var doctor = getSelectedDoctor();
    if (!doctor) return Promise.reject(new Error('Dokter belum dipilih \u2014 buka Dashboard untuk memilih dokter'));
    var ta = form.down('textarea[name=' + CONFIG.autoFillCatatanLabel + ']');
    if (!ta) return Promise.reject(new Error('Textarea CATATAN tidak ditemukan'));
    applyDoctorToCatatanForm({ form: form, record: rec }, doctor);
    var expectedCatatan = String(ta.getValue() || '');
    if (expectedCatatan.trim() === '') {
      expectedCatatan = CONFIG.submitEmptyCatatan || '-';
      ta.setValue(expectedCatatan);
      if (rec.set) rec.set(CONFIG.autoFillCatatanLabel, expectedCatatan);
    }
    if (form.getForm && !form.getForm().isValid()) {
      return Promise.reject(new Error('Form Catatan belum valid (periksa CATATAN & DOKTER)'));
    }

    var detailWin = findVisibleDetailWindow();
    if (!detailWin) return Promise.reject(new Error('Jendela detail kunjungan tidak ditemukan'));
    var detailDom = detailWin.getEl().dom;

    // ---- Langkah 2: klik Simpan (kanan bawah) ----
    setSubmitStep('Langkah 2: klik Simpan');
    var simpanBtn = findButtonByText(form.getEl().dom, 'Simpan');
    if (!simpanBtn) return Promise.reject(new Error('Tombol Simpan catatan tidak ditemukan'));
    var saved = false;
    var onSaved = function () { saved = true; };
    try { form.on('save', onSaved); } catch (e) { /* abaikan */ }
    simpanBtn.click();

    return waitUntil(function () {
      if (saved) return true;
      if (document.body.innerText.indexOf('Data telah tersimpan') !== -1) return true;
      return false;
    }, 12000, 150).catch(function () {
      throw new Error('Simpan catatan tidak berhasil (timeout)');
    }).then(function () {
      try { form.un('save', onSaved); } catch (e) { /* abaikan */ }
      return sleepMs(400);
    })

    // ---- Langkah 3: klik Perbarui Data (kanan atas) ----
    .then(function () {
      setSubmitStep('Langkah 3: klik Perbarui Data');
      var refreshBtn = findButtonByQtip(detailDom, 'Perbarui Data');
      if (!refreshBtn) throw new Error('Tombol Perbarui Data tidak ditemukan');
      refreshBtn.click();
      var maskSeen = false;
      return waitUntil(function () {
        var masks = detailDom.querySelectorAll('.x-mask');
        var maskVisible = false;
        for (var i = 0; i < masks.length; i++) {
          if (isDomVisible(masks[i])) { maskVisible = true; break; }
        }
        if (maskVisible) { maskSeen = true; return false; }
        if (!maskSeen) return false;
        var f = findVisibleDetailForm();
        if (!f) return false;
        var r = f.getViewModel ? f.getViewModel().get('record') : null;
        if (!r || String(r.get('KUNJUNGAN') || '') !== nomor) return false;
        var t = f.down('textarea[name=' + CONFIG.autoFillCatatanLabel + ']');
        var d = f.down('[name=DOKTER]');
        if (!t || !d) return false;
        if (String(t.getValue() || '').trim() !== expectedCatatan.trim()) return false;
        if (String(d.getValue()) !== String(doctor.id)) return false;
        return !f.getForm || f.getForm().isValid();
      }, 12000, 150).then(function () {
        // beri waktu panel Hasil Laboratorium selesai memuat ulang setelah Perbarui Data
        return sleepMs(2500);
      });
    })

    // ---- Langkah 4: Preview -> Format II ----
    .then(function () {
      setSubmitStep('Langkah 4: Preview Format II');
      var previewBtn = null;
      try {
        var all = window.Ext.ComponentQuery.query('button');
        for (var i = 0; i < all.length; i++) {
          var b = all[i];
          if (!b || b.isDestroyed || !b.isVisible || !b.isVisible(true)) continue;
          if (b.menu && typeof b.getText === 'function' && String(b.getText()).trim() === 'Preview') {
            previewBtn = b;
            break;
          }
        }
      } catch (e) { previewBtn = null; }
      if (!previewBtn) throw new Error('Tombol Preview tidak ditemukan');
      previewBtn.el.dom.click();
      return waitUntil(function () {
        var items = document.querySelectorAll('.x-menu-item');
        for (var i = 0; i < items.length; i++) {
          if (isDomVisible(items[i]) && (items[i].innerText || '').trim() === 'Format II') return true;
        }
        return false;
      }, 4000, 100).then(function () {
        var items = document.querySelectorAll('.x-menu-item');
        for (var i = 0; i < items.length; i++) {
          if (isDomVisible(items[i]) && (items[i].innerText || '').trim() === 'Format II') {
            items[i].click();
            return null;
          }
        }
        throw new Error('Menu Format II tidak ditemukan');
      });
    })
    .then(function () {
      return waitUntil(function () {
        var pv = findVisibleWindowByTitle('Preview Dokumen');
        if (!pv) return false;
        var dom = pv.getEl().dom;
        return !!(findButtonByQtip(dom, 'Tanda Tangan') || findButtonByQtip(dom, 'Tutup'));
      }, 30000, 250);
    })

    // ---- Langkah 5 & 6: Tanda Tangan -> pop-up Ya ----
    .then(function () {
      return signedBaselineReady.then(function () {
        setSubmitStep('Langkah 5: klik Tanda Tangan');
        var pv = findVisibleWindowByTitle('Preview Dokumen');
        if (!pv) throw new Error('Jendela Preview Dokumen tidak ditemukan');
        var signBtn = findButtonByQtip(pv.getEl().dom, 'Tanda Tangan');
        if (!signBtn) throw new Error('Tombol Tanda Tangan tidak ditemukan');
        signBtn.click();
        return waitUntil(function () {
          var mb = findVisibleWindowByTitle('Tanda Tangan Dokumen');
          return !!(mb && findButtonByText(mb.getEl().dom, 'Ya'));
        }, 8000, 150);
      });
    })
    .then(function () {
      setSubmitStep('Langkah 6: konfirmasi Ya Tanda Tangan');
      var mb = findVisibleWindowByTitle('Tanda Tangan Dokumen');
      if (!mb) throw new Error('Pop-up Tanda Tangan Dokumen tidak ditemukan');
      var ya = findButtonByText(mb.getEl().dom, 'Ya');
      if (!ya) throw new Error('Tombol Ya pada pop-up Tanda Tangan tidak ditemukan');
      var pvBefore = findVisibleWindowByTitle('Preview Dokumen');
      var previewTitleBefore = pvBefore ? String(pvBefore.title || '') : '';
      ya.click();
      var signPin = false;
      var signClosed = false;
      return waitUntil(function () {
        if (findVisibleWindowByTitle('Tanda Tangan Elektronik')) { signPin = true; return true; }
        var pv = findVisibleWindowByTitle('Preview Dokumen');
        if (!pv) { signClosed = true; return true; }
        var dom = pv.getEl().dom;
        var sign = findButtonByQtip(dom, 'Tanda Tangan');
        var tutup = findButtonByQtip(dom, 'Tutup');
        return !sign && !!tutup;
      }, 30000, 250).then(function () {
        if (signPin) throw new Error('Dokumen membutuhkan PIN Tanda Tangan Elektronik');
        if (signClosed) throw new Error('Jendela Preview tertutup sebelum tanda tangan selesai');
      }).then(function () {
        if (signedBaseline !== null) {
          // Verifikasi langsung ke server: harus muncul laporan bertanda tangan baru
          // untuk kunjungan ini (mencegah jendela Preview ditutup sebelum tanda tangan tersimpan).
          setSubmitStep('Langkah 6: verifikasi tanda tangan di server');
          return waitNewSignedReport(nomor, signedBaseline, 25000).then(function () {
            return sleepMs(2500);
          });
        }
        // Fallback bila API daftar laporan tidak dapat diakses: tunggu judul Preview
        // berubah memuat ID dokumen bertanda tangan, lalu beri jeda render.
        return waitUntil(function () {
          var pv = findVisibleWindowByTitle('Preview Dokumen');
          if (!pv) return true;
          return String(pv.title || '') !== previewTitleBefore;
        }, 15000, 250).then(function () {
          return sleepMs(4000);
        });
      });
    })

    // ---- Langkah 7: tutup preview ----
    .then(function () {
      setSubmitStep('Langkah 7: tutup Preview');
      var pv = findVisibleWindowByTitle('Preview Dokumen');
      if (!pv) return null;
      var closeBtn = findButtonByQtip(pv.getEl().dom, 'Tutup');
      if (closeBtn) closeBtn.click();
      return waitUntil(function () { return !findVisibleWindowByTitle('Preview Dokumen'); }, 5000, 150).catch(function () {
        try { if (pv && !pv.isDestroyed) pv.close(); } catch (e) { /* abaikan */ }
        return waitUntil(function () { return !findVisibleWindowByTitle('Preview Dokumen'); }, 3000, 150);
      });
    })

    // ---- Langkah 8 & 9: Final Hasil Laboratorium (panel, qtip "Final") -> pop-up Ya ----
    .then(function () {
      return sleepMs(600);
    })
    .then(function () {
      setSubmitStep('Langkah 8: klik Final Hasil Laboratorium');
      var win = findVisibleDetailWindow();
      if (!win) throw new Error('Jendela detail kunjungan tidak ditemukan');
      var panelFinal = findButtonByQtip(win.getEl().dom, 'Final');
      if (!panelFinal) {
        if (window.console && console.info) {
          console.info('[SIMGOS Lab Label] SUBMIT: tombol Final Hasil Laboratorium tidak ada (mungkin hasil lab sudah final), lanjut ke Final Kunjungan');
        }
        return null;
      }
      panelFinal.click();
      return waitUntil(function () {
        var mb = findVisibleWindowByTitle('Final Hasil Laboratorium');
        return !!(mb && findButtonByText(mb.getEl().dom, 'Ya'));
      }, 8000, 150);
    })
    .then(function () {
      if (!findVisibleWindowByTitle('Final Hasil Laboratorium')) return null;
      setSubmitStep('Langkah 9: konfirmasi Ya Final Hasil Laboratorium');
      var mb = findVisibleWindowByTitle('Final Hasil Laboratorium');
      if (!mb) throw new Error('Pop-up Final Hasil Laboratorium tidak ditemukan');
      var ya = findButtonByText(mb.getEl().dom, 'Ya');
      if (!ya) throw new Error('Tombol Ya pada pop-up Final Hasil Laboratorium tidak ditemukan');
      ya.click();
      return waitUntil(function () {
        var toasts = document.querySelectorAll('.x-toast');
        for (var i = 0; i < toasts.length; i++) {
          if (isDomVisible(toasts[i]) && (toasts[i].innerText || '').indexOf('Hasil Laboratorium telah') !== -1) return true;
        }
        var win = findVisibleDetailWindow();
        if (win && !findButtonByQtip(win.getEl().dom, 'Final')) return true;
        return false;
      }, 25000, 250).then(function () {
        return sleepMs(600);
      });
    })

    // ---- Langkah 10 & 11: Final Kunjungan (kanan atas, qtip "Final Kunjungan") -> pop-up Ya ----
    .then(function () {
      setSubmitStep('Langkah 10: klik Final Kunjungan');
      var win = findVisibleDetailWindow();
      if (!win) throw new Error('Jendela detail kunjungan tidak ditemukan');
      var finalBtn = findButtonByQtip(win.getEl().dom, 'Final Kunjungan');
      if (!finalBtn) throw new Error('Tombol Final Kunjungan tidak ditemukan');
      finalBtn.click();
      return waitUntil(function () {
        var mb = findVisibleWindowByTitle('Final Kunjungan');
        return !!(mb && findButtonByText(mb.getEl().dom, 'Ya'));
      }, 8000, 150);
    })
    .then(function () {
      setSubmitStep('Langkah 11: konfirmasi Ya Final Kunjungan');
      var mb = findVisibleWindowByTitle('Final Kunjungan');
      if (!mb) throw new Error('Pop-up Final Kunjungan tidak ditemukan');
      var ya = findButtonByText(mb.getEl().dom, 'Ya');
      if (!ya) throw new Error('Tombol Ya pada pop-up Final Kunjungan tidak ditemukan');
      ya.click();
      return waitUntil(function () {
        var toasts = document.querySelectorAll('.x-toast');
        for (var i = 0; i < toasts.length; i++) {
          if (isDomVisible(toasts[i]) && (toasts[i].innerText || '').indexOf('Kunjungan telah difinalkan') !== -1) return true;
        }
        var win = findVisibleDetailWindow();
        if (win && findButtonByQtip(win.getEl().dom, 'Batalkan Final')) return true;
        return false;
      }, 25000, 250);
    })
    .then(function () {
      // beri waktu reload setelah final
      return sleepMs(3500);
    })
    .then(function () {
      setSubmitStep('Selesai');
      if (window.console && console.info) console.info('[SIMGOS Lab Label] SUBMIT selesai: hasil laboratorium & kunjungan ' + nomor + ' difinalkan');
      notifySubmitToast('SUBMIT selesai: hasil laboratorium & kunjungan telah difinalkan');
    });
  }

  function bindSubmitButton(btnEl) {
    if (!btnEl) return;
    if (submitInProgress) {
      btnEl.disabled = true;
      btnEl.textContent = 'MEMPROSES...';
    }
    if (btnEl.__simgosLabSubmitBound) return;
    btnEl.__simgosLabSubmitBound = true;
    btnEl.addEventListener('click', function (ev) {
      ev.preventDefault();
      onSubmitClick();
    });
  }

  /**
   * Tombol SUBMIT kedua di toolbar bawah form Catatan (di sebelah kanan
   * tombol Simpan). Memicu onSubmitClick() yang sama dengan tombol atas.
   */
  function ensureFooterSubmitButton(form) {
    var toolbar = null;
    try { toolbar = form.down('toolbar'); } catch (e) { toolbar = null; }
    if (!toolbar) return;
    var tbDom = null;
    try { tbDom = toolbar.getEl ? toolbar.getEl().dom : null; } catch (e) { tbDom = null; }
    if (tbDom && tbDom.querySelector('.simgos-lab-submit-btn--footer')) return;
    var simpan = null;
    try {
      var btns = toolbar.query('button');
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        if (b && !b.isDestroyed && b.getText && String(b.getText()).trim() === 'Simpan') {
          simpan = b;
          break;
        }
      }
    } catch (e) { simpan = null; }
    var index = -1;
    if (simpan) {
      try { index = toolbar.items.indexOf(simpan); } catch (e) { index = -1; }
    }
    if (index < 0) {
      try { index = toolbar.items.getCount() - 1; } catch (e) { index = -1; }
    }
    var box = toolbar.insert(index + 1, {
      xtype: 'component',
      itemId: 'simgosLabSubmitFooterBox',
      bind: null,
      width: 88,
      margin: '0 0 0 4',
      html: '<button type="button" class="simgos-lab-submit-btn simgos-lab-submit-btn--footer">' +
        CONFIG.submitButtonLabel + '</button>'
    });
    var boxEl = box && box.getEl ? box.getEl().dom : null;
    var btnEl = boxEl ? boxEl.querySelector('.simgos-lab-submit-btn--footer') : null;
    bindSubmitButton(btnEl);
  }

  /**
   * Sisipkan tombol hijau "SUBMIT" di atas textarea CATATAN dan tombol
   * SUBMIT footer di sebelah kanan tombol Simpan pada form Catatan/Saran.
   */
  function ensureSubmitButton() {
    if (!hasExt()) return;
    var forms = [];
    try {
      forms = window.Ext.ComponentQuery.query('form-hasil-lab-catatan');
    } catch (e) {
      return;
    }
    for (var i = 0; i < forms.length; i++) {
      var form = forms[i];
      if (!form || form.isDestroyed) continue;
      var ta = null;
      try {
        ta = form.down('textarea[name=' + CONFIG.autoFillCatatanLabel + ']');
      } catch (e) {
        ta = null;
      }
      if (!ta) continue;
      var formDom = null;
      try {
        formDom = form.getEl ? form.getEl().dom : null;
      } catch (e) {
        formDom = null;
      }
      if (!formDom) continue;
      if (!formDom.querySelector('.simgos-lab-submit-btn:not(.simgos-lab-submit-btn--footer)')) {
        var box = form.insert(0, {
          xtype: 'component',
          itemId: 'simgosLabSubmitBox',
          bind: null, // jangan warisi default bind readOnly dari form (komponen ini tidak punya setReadOnly)
          margin: '0 0 6 0',
          html: '<button type="button" class="simgos-lab-submit-btn">' + CONFIG.submitButtonLabel + '</button>'
        });
        var boxEl = box && box.getEl ? box.getEl().dom : null;
        var btnEl = boxEl ? boxEl.querySelector('.simgos-lab-submit-btn') : null;
        bindSubmitButton(btnEl);
      }
      try { ensureFooterSubmitButton(form); } catch (e) { /* abaikan */ }
    }
  }

  // ------------------------- Auto-isi CATATAN dari hasil lab (CSV) -------------------------
  function installRulesListener() {
    window.addEventListener('message', function (ev) {
      try {
        if (!ev.data || ev.data.source !== 'simgos-lab-label-rules') return;
        if (ev.data.type === 'RULES_CSV') {
          try {
            labRules = parseRulesCsv(ev.data.csv);
            rulesError = null;
            if (window.console && console.info) {
              console.info('[SIMGOS Lab Label] aturan CATATAN dimuat: ' + labRules.length + ' baris aktif');
            }
          } catch (e) {
            rulesError = String(e);
            if (window.console && console.warn) console.warn('[SIMGOS Lab Label] gagal memparse CSV aturan CATATAN:', e);
          }
          rulesLoaded = true;
        } else if (ev.data.type === 'RULES_ERROR') {
          rulesError = String(ev.data.error || 'gagal memuat CSV');
          rulesLoaded = true;
          if (window.console && console.warn) console.warn('[SIMGOS Lab Label] gagal memuat rules/lab-notes.csv:', rulesError);
        } else if (ev.data.type === 'DOCTORS_CONFIG') {
          applyDoctorsConfig(ev.data.doctors, ev.data.selectedDoctor);
        }
      } catch (e) { /* abaikan */ }
    });
    try {
      window.postMessage({ source: 'simgos-lab-label-page', type: 'RULES_REQUEST' }, '*');
    } catch (e) { /* abaikan */ }
  }

  function normName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function tokenMatch(hay, needle) {
    if (!hay || !needle) return false;
    if (hay === needle) return true;
    var idx = hay.indexOf(needle);
    while (idx !== -1) {
      var beforeOk = idx === 0 || hay.charAt(idx - 1) === ' ';
      var end = idx + needle.length;
      var afterOk = end === hay.length || hay.charAt(end) === ' ';
      if (beforeOk && afterOk) return true;
      idx = hay.indexOf(needle, idx + 1);
    }
    return false;
  }

  function matchNameFlexible(dataName, ruleNorm) {
    var d = normName(dataName);
    if (!d || !ruleNorm) return false;
    return tokenMatch(d, ruleNorm) || tokenMatch(ruleNorm, d);
  }

  function parseDecimal(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).trim();
    if (!s) return null;
    s = s.replace(/,/g, '.');
    var m = s.match(/^[<>]=?\s*(-?\d+(?:\.\d+)?)$/);
    if (m) return parseFloat(m[1]);
    if (/^-?\d+(?:\.\d+)?$/.test(s)) return parseFloat(s);
    return null;
  }

  /**
   * Parse rentang normal dari data hasil lab, mis. "<140", "4.5 - 6.5",
   * "0,25-5.0", ">5". Mengembalikan batas bawah/atas beserta inklusivitas
   * sudut pandang NORMAL.
   */
  function parseRange(str) {
    if (str === null || str === undefined) return null;
    var s = String(str).trim().replace(/,/g, '.').replace(/\s+/g, ' ');
    if (!s) return null;
    var m = s.match(/^(<=|<|≤)\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      return { low: null, lowInclusive: false, high: parseFloat(m[2]), highInclusive: (m[1] === '<=' || m[1] === '≤') };
    }
    m = s.match(/^(>=|>|≥)\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      return { low: parseFloat(m[2]), lowInclusive: (m[1] === '>=' || m[1] === '≥'), high: null, highInclusive: false };
    }
    m = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:-|-|-|s\/d|sd|sampai)\s*(-?\d+(?:\.\d+)?)$/i);
    if (m) {
      var a = parseFloat(m[1]);
      var b = parseFloat(m[2]);
      return { low: Math.min(a, b), lowInclusive: true, high: Math.max(a, b), highInclusive: true };
    }
    return null;
  }

  /**
   * Parse rules/lab-notes.csv (delimiter |).
   * Kolom: pemeriksaan|parameter|notasi|nilai normal|catatan
   * Baris komentar diawali #; baris dengan catatan kosong diabaikan.
   */
  function parseRulesCsv(csv) {
    var rules = [];
    if (!csv) return rules;
    var text = String(csv).replace(/^\uFEFF/, '');
    var lines = text.split(/\r?\n/);
    var opMap = {
      '>': '>', '>=': '>=', '≥': '>=', '=>': '>=',
      '<': '<', '<=': '<=', '≤': '<=', '=<': '<=',
      '=': '=', '==': '=',
      '!=': '!=', '<>': '!=', '≠': '!=',
      'di luar': 'outside', 'diluar': 'outside', 'di luar rentang': 'outside',
      'luar rentang': 'outside', 'outside': 'outside'
    };
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      var cols = line.split('|');
      if (cols.length < 5) continue;
      var pemeriksaan = cols[0].trim();
      var parameter = cols[1].trim();
      var notasi = cols[2].trim().toLowerCase();
      var nilaiNormal = cols[3].trim();
      var catatan = cols.slice(4).join('|').trim();
      if (/^pemeriksaan$/i.test(pemeriksaan) && /^parameter$/i.test(parameter)) continue; // header
      if (!pemeriksaan || !parameter || !notasi || !catatan) continue; // template belum diisi
      var op = opMap[notasi];
      if (!op) {
        if (window.console && console.warn) console.warn('[SIMGOS Lab Label] notasi tidak dikenal di baris ' + (i + 1) + ': ' + notasi);
        continue;
      }
      var rule = {
        line: i + 1,
        periksa: pemeriksaan,
        periksaNorm: normName(pemeriksaan),
        param: parameter,
        paramNorm: normName(parameter),
        op: op,
        rawNormal: nilaiNormal,
        catatan: catatan
      };
      var thrNum = parseDecimal(nilaiNormal);
      if (nilaiNormal === '' || (thrNum !== null && thrNum === 0)) {
        // nilai normal 0 -> ikuti rentang normal dari data hasil lab
        rule.useDataRange = true;
      } else {
        var rng = parseRange(nilaiNormal);
        if (rng) rule.range = rng;
        else if (thrNum !== null) rule.thresholdNum = thrNum;
        else rule.thresholdText = nilaiNormal;
      }
      rules.push(rule);
    }
    return rules;
  }

  function getHasilParameter(row) {
    var ref = (row && row.REFERENSI) ? row.REFERENSI : {};
    var pt = ref.PARAMETER_TINDAKAN ? ref.PARAMETER_TINDAKAN : {};
    return pt.PARAMETER || row.PARAMETER || row.PARAMETER_TINDAKAN || '';
  }

  function getHasilPemeriksaan(row) {
    var ref = (row && row.REFERENSI) ? row.REFERENSI : {};
    var pt = ref.PARAMETER_TINDAKAN ? ref.PARAMETER_TINDAKAN : {};
    var tm = ref.TINDAKAN_MEDIS ? ref.TINDAKAN_MEDIS : {};
    if (tm.TINDAKAN_DESKRIPSI) return tm.TINDAKAN_DESKRIPSI;
    if (pt.REFERENSI && pt.REFERENSI.TINDAKAN && pt.REFERENSI.TINDAKAN.NAMA) return pt.REFERENSI.TINDAKAN.NAMA;
    return row.TINDAKAN_DESKRIPSI || '';
  }

  function getHasilNormal(row) {
    var ref = (row && row.REFERENSI) ? row.REFERENSI : {};
    var pt = ref.PARAMETER_TINDAKAN ? ref.PARAMETER_TINDAKAN : {};
    return row.NILAI_NORMAL || pt.NILAI_RUJUKAN || '';
  }

  function evaluateRule(rule, valueRaw, normalRaw) {
    var op = rule.op;
    var textVal = String(valueRaw === null || valueRaw === undefined ? '' : valueRaw).trim();
    if (!textVal) return false;
    var numVal = parseDecimal(textVal);

    var range = null;
    if (rule.useDataRange) range = parseRange(normalRaw);
    else if (rule.range) range = rule.range;

    if (rule.useDataRange && !range) return false; // data tidak punya rentang numerik

    if (range) {
      if (numVal === null) return false;
      var highAbn = range.high !== null && range.high !== undefined &&
        (range.highInclusive ? numVal > range.high : numVal >= range.high);
      var lowAbn = range.low !== null && range.low !== undefined &&
        (range.lowInclusive ? numVal < range.low : numVal <= range.low);
      if (op === '>' || op === '>=') return highAbn;
      if (op === '<' || op === '<=') return lowAbn;
      if (op === 'outside' || op === '!=') return highAbn || lowAbn;
      return false;
    }

    // Ambang mutlak atau perbandingan teks
    if (op === 'outside') return false;
    var thrNum = rule.thresholdNum;
    if (op === '=') {
      if (numVal !== null && thrNum !== undefined) return Math.abs(numVal - thrNum) < 1e-9;
      return textVal.toLowerCase() === String(rule.thresholdText || '').trim().toLowerCase();
    }
    if (op === '!=') {
      if (numVal !== null && thrNum !== undefined) return Math.abs(numVal - thrNum) >= 1e-9;
      return textVal.toLowerCase() !== String(rule.thresholdText || '').trim().toLowerCase();
    }
    if (numVal === null || thrNum === undefined) return false;
    if (op === '>') return numVal > thrNum;
    if (op === '>=') return numVal >= thrNum;
    if (op === '<') return numVal < thrNum;
    if (op === '<=') return numVal <= thrNum;
    return false;
  }

  function computeLabNotes(rows) {
    var notes = [];
    if (!labRules.length || !rows || !rows.length) return notes;
    for (var r = 0; r < labRules.length; r++) {
      var rule = labRules[r];
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!row) continue;
        if (row.STATUS !== undefined && row.STATUS !== null && String(row.STATUS) !== '1') continue;
        var val = row.HASIL;
        if (val === null || val === undefined || String(val).trim() === '') continue;
        var exam = getHasilPemeriksaan(row);
        var param = getHasilParameter(row);
        if (!exam || !param) continue;
        if (!matchNameFlexible(exam, rule.periksaNorm)) continue;
        if (!matchNameFlexible(param, rule.paramNorm)) continue;
        if (evaluateRule(rule, val, getHasilNormal(row))) {
          if (rule.catatan && notes.indexOf(rule.catatan) === -1) notes.push(rule.catatan);
          break; // satu rule cukup sekali
        }
      }
    }
    return notes;
  }

  function fetchVisitResults(nomor) {
    var url = dc(CONFIG.apiHasilLab + '?KUNJUNGAN=' + encodeURIComponent(nomor) + '&page=1&start=0&limit=500');
    return getJson(url).then(function (h) {
      var rows = (h && Array.isArray(h.data)) ? h.data : [];
      return { nomor: nomor, rows: rows };
    });
  }

  /**
   * Pasang listener klik tombol "Lihat" pada baris grid Kunjungan Pasien.
   * Hanya bila baris berstatus hijau (ada / final) auto-isi CATATAN diaktifkan.
   */
  function installLihatListener() {
    if (window.__simgosLabLihatHooked) return;
    window.__simgosLabLihatHooked = true;
    document.addEventListener('click', function (ev) {
      try {
        if (!CONFIG.autoFillCatatan) return;
        var target = ev.target;
        if (!target || !target.closest) return;
        var btn = target.closest('.x-btn');
        if (!btn) return;
        if ((btn.innerText || '').trim() !== 'Lihat') return;
        var rowEl = btn.closest('table.x-grid-item');
        if (!rowEl) return;
        var state = rowEl.getAttribute('data-simgos-lab');
        var nomor = rowEl.getAttribute('data-simgos-lab-nomor');
        if ((state === STATE.ADA || state === STATE.FINAL) && nomor) {
          autoFill = {
            nomor: nomor,
            startedAt: Date.now(),
            fetching: false,
            computed: false,
            notes: [],
            applied: false,
            error: null,
            doctor: getSelectedDoctor(),
            doctorApplied: false
          };
        } else {
          // Bukan kunjungan berlabel hijau: jangan auto-isi
          autoFill = null;
        }
      } catch (e) { /* abaikan */ }
    }, true);
  }

  function hasVisibleDetailWindow() {
    if (!hasExt()) return false;
    try {
      var wss = window.Ext.ComponentQuery.query('layanan-workspace');
      for (var i = 0; i < wss.length; i++) {
        var w = wss[i];
        if (!w || w.isDestroyed) continue;
        if (w.isVisible && !w.isVisible(true)) continue;
        var topWin = w.up ? w.up('window') : null;
        if (!topWin || (topWin.isVisible && topWin.isVisible(true))) return true;
      }
    } catch (e) { /* abaikan */ }
    return false;
  }

  function findVisibleCatatanTarget(nomor) {
    if (!hasExt()) return null;
    var fields = [];
    try {
      fields = window.Ext.ComponentQuery.query('textarea[name=' + CONFIG.autoFillCatatanLabel + ']');
    } catch (e) {
      return null;
    }
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      try {
        if (!f || f.isDestroyed) continue;
        if (typeof f.isVisible === 'function' && !f.isVisible(true)) continue;
        var dom = f.getEl ? f.getEl().dom : null;
        if (!dom || !(dom.offsetWidth || dom.offsetHeight || dom.getClientRects().length)) continue;
        var win = f.up ? f.up('window') : null;
        if (!win || !win.isVisible || !win.isVisible(true)) continue;
        var form = (f.up ? (f.up('form-hasil-lab-catatan') || f.up('form')) : null);
        var rec = null;
        try {
          var vm = form && form.getViewModel ? form.getViewModel() : null;
          rec = vm && vm.get ? vm.get('record') : null;
        } catch (e) { rec = null; }
        if (!rec || !rec.get) continue; // form belum selesai memuat record
        if (String(rec.get('KUNJUNGAN') || '') !== String(nomor)) continue;
        return { field: f, form: form, record: rec };
      } catch (e) { /* lanjut ke field berikutnya */ }
    }
    return null;
  }

  /**
   * Isi field DOKTER (combo dokter di bawah textarea CATATAN) dengan
   * dokter yang dipilih pada Dashboard.
   */
  function applyDoctorToCatatanForm(target, doctor) {
    if (!doctor || !target || !target.form) return false;
    var form = target.form;
    var field = null;
    try {
      field = form.down('[name=DOKTER]') || form.down('dokter-combo');
    } catch (e) {
      field = null;
    }
    if (!field) return false;
    var store = null;
    try { store = field.getStore ? field.getStore() : null; } catch (e) { store = null; }
    var val = /^\d+$/.test(String(doctor.id)) ? Number(doctor.id) : doctor.id;
    var rec = null;
    if (store) {
      var all = store.getRange ? store.getRange() : [];
      for (var i = 0; i < all.length; i++) {
        if (String(all[i].get('ID')) === String(doctor.id) ||
            normName(all[i].get('NAMA')) === normName(doctor.name)) {
          rec = all[i];
          break;
        }
      }
      if (!rec && store.add) {
        try { rec = store.add({ ID: val, NAMA: doctor.name, NIP: '' })[0]; } catch (e) { rec = null; }
      }
    }
    if (rec) val = rec.get('ID');
    try {
      if (String(field.getValue()) !== String(val)) field.setValue(val);
      if (target.record && target.record.set) target.record.set('DOKTER', val);
      if (window.console && console.info) {
        console.info('[SIMGOS Lab Label] DOKTER terisi otomatis: ' + (field.getRawValue ? field.getRawValue() : doctor.name));
      }
      return true;
    } catch (e) {
      if (window.console && console.warn) console.warn('[SIMGOS Lab Label] gagal mengisi DOKTER:', e);
      return false;
    }
  }

  function processAutoNotes() {
    if (!CONFIG.autoFillCatatan || !autoFill) return;
    if (autoFill.applied) return;

    if (Date.now() - autoFill.startedAt > 2500 && !hasVisibleDetailWindow()) {
      autoFill = null; // jendela detail ditutup sebelum sempat diisi
      return;
    }
    if (!rulesLoaded) return;

    if (!autoFill.fetching && !autoFill.computed) {
      autoFill.fetching = true;
      var current = autoFill;
      fetchVisitResults(current.nomor).then(function (res) {
        if (autoFill !== current) return;
        autoFill.notes = computeLabNotes(res.rows);
        autoFill.computed = true;
        autoFill.fetching = false;
      }).catch(function (err) {
        if (autoFill !== current) return;
        autoFill.error = String((err && err.message) || err);
        autoFill.notes = [];
        autoFill.computed = true;
        autoFill.fetching = false;
        if (window.console && console.warn) console.warn('[SIMGOS Lab Label] gagal mengambil hasil lab untuk CATATAN:', autoFill.error);
      });
      return;
    }
    if (!autoFill.computed) return;

    var target = findVisibleCatatanTarget(autoFill.nomor);
    if (!target) return;

    // Isi dropdown DOKTER di bawah textarea CATATAN (jika dokter dipilih)
    if (!autoFill.doctorApplied && autoFill.doctor) {
      if (!applyDoctorToCatatanForm(target, autoFill.doctor)) return; // coba lagi tick berikutnya
      autoFill.doctorApplied = true;
    }
    if (autoFill.error) { autoFill.applied = true; return; }

    var existing = target.field.getValue ? String(target.field.getValue() || '') : '';
    var noteList = autoFill.notes || [];
    var usedDefaultNote = false;
    if (!noteList.length && existing.trim() === '' && CONFIG.autoFillDefaultNote) {
      noteList = [CONFIG.autoFillDefaultNote];
      usedDefaultNote = true;
    }
    if (noteList.length) {
      var missing = [];
      for (var i = 0; i < noteList.length; i++) {
        if (noteList[i] && existing.indexOf(noteList[i]) === -1) missing.push(noteList[i]);
      }
      if (missing.length) {
        var suffix = CONFIG.autoFillNoteSuffix || '\n\n';
        var addition = '';
        for (var j = 0; j < missing.length; j++) addition += missing[j] + suffix;
        var newVal = existing.trim() === ''
          ? addition
          : existing.replace(/\s+$/, '') + suffix + addition;
        target.field.setValue(newVal);
        if (target.record && target.record.set) target.record.set(CONFIG.autoFillCatatanLabel, newVal);
        if (window.console && console.info) {
          console.info('[SIMGOS Lab Label] CATATAN terisi otomatis' +
            (usedDefaultNote ? ' (default)' : '') + ': ' + missing.join(' | '));
        }
      }
    }
    autoFill.applied = true;
  }

  // ------------------------- Render label -------------------------
  function buildTooltip(rec, entry) {
    var nomor = String(rec.get('NOMOR') || '');
    if (!entry) return 'Memeriksa hasil laboratorium untuk kunjungan ' + nomor + '\u2026';
    var d = entry.detail || {};
    switch (entry.state) {
      case STATE.FINAL:
        return 'Hasil laboratorium sudah FINAL' +
          (d.tanggal ? ' (' + d.tanggal + ')' : '') + '.';
      case STATE.ADA:
        if (entry.error && !d.total && !d.orders) {
          return 'Hasil lab sebelumnya ada, tetapi pengecekan ulang gagal: ' + entry.error;
        }
        if (d.source === 'orderlab') {
          return 'Semua order laboratorium untuk kunjungan ini sudah memiliki hasil (' +
            (d.orders || 0) + ' order)' + (d.tanggal ? ', terakhir ' + d.tanggal : '') + '.';
        }
        return 'Semua hasil laboratorium sudah tersedia: ' + (d.total || 0) + ' dari ' +
          (d.expected || 0) + ' parameter' + (d.tests ? ' (' + d.tests + ' pemeriksaan lab)' : '') +
          (d.tanggal ? ', terakhir ' + d.tanggal : '') + '.';
      case STATE.SEBAGIAN:
        if (d.source === 'orderlab') {
          return 'Hasil laboratorium baru sebagian: ' + (d.selesai || 0) + ' dari ' +
            (d.orders || 0) + ' order laboratorium sudah memiliki hasil.';
        }
        return 'Hasil laboratorium baru sebagian: ' + (d.total || 0) + ' dari ' +
          (d.expected || 0) + ' parameter sudah terisi' + (d.tests ? ' (' + d.tests + ' pemeriksaan lab)' : '') +
          (d.tanggal ? ', terakhir ' + d.tanggal : '') + '.';
      case STATE.BELUM:
        if (d.source === 'orderlab' && d.orders) {
          return 'Belum ada hasil laboratorium: ' + d.orders + ' order laboratorium menunggu hasil.';
        }
        if (d.tests) {
          return 'Belum ada hasil laboratorium: 0 dari ' + (d.expected || 0) + ' parameter' +
            (d.tests ? ' (' + d.tests + ' pemeriksaan lab)' : '') + '.';
        }
        return 'Belum ada hasil laboratorium untuk kunjungan ' + nomor + '.';
      case STATE.ERROR:
        return 'Gagal memeriksa hasil laboratorium: ' + (entry.error || 'tidak diketahui');
      default:
        return 'Memeriksa hasil laboratorium untuk kunjungan ' + nomor + '\u2026';
    }
  }

  function setRowStateClass(rowEl, state) {
    var classes = ['simgos-lab-row--ada', 'simgos-lab-row--final', 'simgos-lab-row--sebagian',
      'simgos-lab-row--belum', 'simgos-lab-row--loading', 'simgos-lab-row--error'];
    for (var i = 0; i < classes.length; i++) rowEl.classList.remove(classes[i]);
    if (state) rowEl.classList.add('simgos-lab-row--' + state);
    if (state) rowEl.setAttribute('data-simgos-lab', state);
    else rowEl.removeAttribute('data-simgos-lab');
  }

  /**
   * Pasang / perbarui label pada satu baris grid.
   */
  function decorateRow(rowEl, rec, entry) {
    var state = entry ? entry.state : STATE.LOADING;
    var isGreen = (state === STATE.ADA || state === STATE.FINAL);
    try { rowEl.setAttribute('data-simgos-lab-nomor', String(rec.get('NOMOR') || '')); } catch (e) { /* abaikan */ }

    // Filter aktif: sembunyikan baris yang belum hijau.
    // Baris error tetap ditampilkan agar kegagalan pengecekan terlihat.
    var hiddenByFilter = onlyComplete && !isGreen && state !== STATE.ERROR;
    if (rowEl.classList.contains('simgos-lab-row--filtered') !== hiddenByFilter) {
      rowEl.classList.toggle('simgos-lab-row--filtered', hiddenByFilter);
    }

    // Tentukan apakah label perlu ditampilkan
    var visible = true;
    if (state === STATE.BELUM && !CONFIG.showPending) visible = false;
    if (state === STATE.LOADING && !CONFIG.showLoading) visible = false;
    if (!entry && !CONFIG.showLoading) visible = false;

    var cell = rowEl.querySelector('td.x-grid-cell-first') ||
      rowEl.querySelector('td.x-grid-cell');
    if (!cell) return;

    var badge = cell.querySelector('.simgos-lab-badge');
    if (!visible) {
      if (badge) badge.remove();
      setRowStateClass(rowEl, state === STATE.BELUM ? 'belum' : null);
      return;
    }

    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'simgos-lab-badge';
      badge.setAttribute('data-simgos-lab-badge', '1');
      // Titipkan ke wadah label (paragraf flex) di dalam sel pasien
      var ps = cell.querySelectorAll('.x-grid-cell-inner p');
      var container = ps.length >= 2 ? ps[1] : (ps[0] || cell.querySelector('.x-grid-cell-inner'));
      if (container) container.insertBefore(badge, container.firstChild);
    }

    badge.className = 'simgos-lab-badge simgos-lab-badge--' + state;
    badge.textContent = LABEL_TEXT[state] || LABEL_TEXT.loading;
    badge.title = buildTooltip(rec, entry);
    setRowStateClass(rowEl, state);
  }

  // ------------------------- Badge jumlah di menu sidebar -------------------------
  function updateMenuBadge(completeCount, partialCount, totalCount) {
    if (!CONFIG.showMenuBadge) return;
    var items = document.querySelectorAll('.x-treelist-item');
    for (var i = 0; i < items.length; i++) {
      var li = items[i];
      var row = li.querySelector(':scope > .x-treelist-row');
      if (!row) continue;
      var textEl = row.querySelector('.x-treelist-item-text');
      if (!textEl) continue;
      if (textEl.textContent.replace(/\s+/g, ' ').trim() !== CONFIG.menuText) continue;
      var pill = row.querySelector('.simgos-lab-menu-pill');
      var showComplete = completeCount > 0;
      var showPartial = !showComplete && partialCount > 0;
      if (showComplete || showPartial) {
        if (!pill) {
          pill = document.createElement('span');
          pill.className = 'simgos-lab-menu-pill';
          row.appendChild(pill);
        }
        if (showComplete) {
          pill.className = 'simgos-lab-menu-pill';
          pill.textContent = completeCount + ' hasil';
        } else {
          pill.className = 'simgos-lab-menu-pill simgos-lab-menu-pill--sebagian';
          pill.textContent = partialCount + ' sebagian';
        }
        pill.title = completeCount + ' kunjungan lengkap, ' + partialCount +
          ' kunjungan sebagian, dari ' + totalCount + ' kunjungan pada halaman ini.';
      } else if (pill) {
        pill.remove();
      }
      return;
    }
  }

  // ------------------------- Loop utama -------------------------
  function tick() {
    if (!hasExt()) return;
    try { processAutoNotes(); } catch (e) { /* abaikan */ }
    try { ensureDoctorPanel(); } catch (e) { /* abaikan */ }
    try { ensureSubmitButton(); } catch (e) { /* abaikan */ }

    var grids = getKunjunganGrids();
    var grid = null;
    for (var i = 0; i < grids.length; i++) {
      if (isGridVisible(grids[i])) { grid = grids[i]; break; }
    }
    if (!grid) {
      updateMenuBadge(0, 0, 0);
      return;
    }

    hookGrid(grid);
    ensureStatusFilter(grid);
    onlyComplete = isOnlyCompleteSelected(grid);

    var store = grid.getStore();
    var view = grid.getView();
    if (!store || !view) return;

    var records = store.getRange();
    var nodes = [];
    try { nodes = view.getNodes() || []; } catch (e) { nodes = []; }

    // 1. Jadwalkan pengecekan untuk record yang belum ada / kadaluarsa
    for (var r = 0; r < records.length; r++) {
      var rec = records[r];
      var nomor = String(rec.get('NOMOR') || '');
      if (!nomor) continue;
      if (shouldCheck(nomor)) enqueueCheck(snapshotRecord(rec));
    }

    // 2. Gambar / perbarui label pada baris yang sedang tampil
    for (var n = 0; n < nodes.length; n++) {
      var node = nodes[n];
      var rowRec = null;
      try { rowRec = view.getRecord(node); } catch (e) { rowRec = null; }
      if (!rowRec) {
        var idx = Number(node.getAttribute('data-recordindex'));
        if (!isNaN(idx)) rowRec = store.getAt(idx);
      }
      if (!rowRec) continue;
      var rowNomor = String(rowRec.get('NOMOR') || '');
      if (!rowNomor) continue;
      decorateRow(node, rowRec, cache.get(rowNomor));
    }

    // 3. Hitung status kunjungan di halaman aktif
    var completeCount = 0;
    var partialCount = 0;
    for (var c = 0; c < records.length; c++) {
      var cNomor = String(records[c].get('NOMOR') || '');
      var e = cache.get(cNomor);
      if (!e) continue;
      if (e.state === STATE.ADA || e.state === STATE.FINAL) completeCount++;
      else if (e.state === STATE.SEBAGIAN) partialCount++;
    }
    updateMenuBadge(completeCount, partialCount, records.length);
  }

  function start() {
    if (tickTimer) return;
    installRulesListener();
    installLihatListener();
    tickTimer = setInterval(function () {
      try { tick(); } catch (e) { /* jangan ganggu halaman */ }
    }, CONFIG.pollMs);
    // jalankan lebih cepat saat awal
    setTimeout(function () { try { tick(); } catch (e) {} }, 100);
    if (window.console && console.info) {
      console.info('[SIMGOS Lab Label] aktif \u2014 label hasil lab pada Kunjungan Pasien');
    }
  }

  start();
})();
