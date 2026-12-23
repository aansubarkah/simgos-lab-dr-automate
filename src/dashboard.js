/* ============================================================
 * SIMGOS Lab Label - Dashboard
 * Mengelola:
 *   1. Daftar dokter tersimpan (>1 dokter) + 1 dokter aktif
 *      - dokter dicari dari API dokter SIMRS, dipilih user
 *      - dokter aktif dipakai untuk DOKTER/SUBMIT
 *      - daftar dokter disimpan juga sebagai CSV lokal (doctorsCsv)
 *   2. Aturan parameter CATATAN dalam bentuk tabel yang bisa diedit
 *      - disimpan sebagai CSV lokal (lab-notes.csv)
 *
 * Data disimpan lokal di chrome.storage.local (tidak ada nama dokter di repo).
 * ============================================================ */
(function () {
  'use strict';

  var STORAGE_RULES = 'simgosLabLabel.labNotesCsv';
  var STORAGE_DOCTORS = 'simgosLabLabel.doctors';
  var STORAGE_DOCTOR = 'simgosLabLabel.selectedDoctor';
  var STORAGE_DOCTORS_CSV = 'simgosLabLabel.doctorsCsv';
  var STORAGE_DOCTOR_CACHE = 'simgosLabLabel.doctorsCache';
  var DOCTOR_API = 'http://192.168.2.253/webservice/general/dokter';
  var SIMRS_TAB_PATTERN = 'http://192.168.2.253/apps/SIMpel/*';
  var DEFAULT_RULES_URL = chrome.runtime.getURL('rules/lab-notes.csv');
  var NOTASI_OPTIONS = ['>', '>=', '<', '<=', '=', '!=', 'di luar'];

  var state = {
    savedDoctors: [],      // [{ id, name, nip }]
    activeDoctorId: null,  // string id dokter aktif
    results: [],           // hasil pencarian API
    dirty: false,
    fetchSeq: 0,
    rulesRows: []          // [{ pemeriksaan, parameter, notasi, nilaiNormal, catatan }]
  };

  function $(id) { return document.getElementById(id); }

  function setStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'status' + (kind ? ' is-' + kind : '');
  }

  function cleanCsvCell(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/\|/g, '/')
      .replace(/\r?\n/g, ' ')
      .trim();
  }

  // ------------------------- Dokter -------------------------
  function buildDoctorUrl(query) {
    var url = DOCTOR_API + '?_dc=' + Date.now();
    var q = String(query || '').trim();
    if (q) url += '&QUERY=' + encodeURIComponent(q);
    url += '&RUANGAN=107060201&STATUS=1&start=0&limit=200&JENIS=5&PELAYANAN=1&page=1';
    return url;
  }

  function normalizeDoctor(row) {
    if (!row) return null;
    if (row.id !== undefined && row.name !== undefined) {
      var iid = String(row.id || '').trim();
      var inm = String(row.name || '').trim();
      if (!iid || !inm) return null;
      return { id: iid, name: inm, nip: String(row.nip || '').trim() };
    }
    var id = row.ID !== undefined && row.ID !== null ? String(row.ID).trim() : '';
    var name = row.NAMA !== undefined && row.NAMA !== null ? String(row.NAMA).trim() : '';
    if (!id || !name) return null;
    return { id: id, name: name, nip: String(row.NIP || '').trim() };
  }

  function sameDoctor(a, b) {
    if (!a || !b) return false;
    return String(a.id) === String(b.id);
  }

  function findSaved(id) {
    if (id === null || id === undefined) return null;
    for (var i = 0; i < state.savedDoctors.length; i++) {
      if (String(state.savedDoctors[i].id) === String(id)) return state.savedDoctors[i];
    }
    return null;
  }

  function activeDoctor() {
    return findSaved(state.activeDoctorId);
  }

  function normalizeSavedDoctors(rows) {
    var out = [];
    var seen = {};
    (rows || []).forEach(function (r) {
      var d = normalizeDoctor(r);
      if (!d || seen[d.id]) return;
      seen[d.id] = true;
      out.push(d);
    });
    return out;
  }

  function parseDoctorsCsv(csv) {
    var out = [];
    var lines = String(csv || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      var cols = line.split('|');
      if (cols.length < 2) continue;
      var id = cols[0].trim();
      var name = cols[1].trim();
      if (/^id$/i.test(id) && /^(nama|name)$/i.test(name)) continue;
      if (!id || !name) continue;
      out.push({ id: id, name: name, nip: '' });
    }
    return normalizeSavedDoctors(out);
  }

  function buildDoctorsCsv(doctors, active) {
    var lines = [
      '# Dokter tersimpan - SIMGOS Lab Label',
      '# Dokter aktif: ' + (active ? active.id + '|' + active.name : '-'),
      'id|nama'
    ];
    (doctors || []).forEach(function (d) {
      lines.push(cleanCsvCell(d.id) + '|' + cleanCsvCell(d.name));
    });
    return lines.join('\n') + '\n';
  }

  function markDirty() {
    state.dirty = true;
    renderAll();
    setStatus($('doctor-save-status'), 'Ada perubahan daftar dokter. Klik "Simpan Dokter" untuk menerapkan dan memperbarui CSV dokter.');
  }

  function renderActiveDoctor() {
    var nameEl = $('selected-doctor-name');
    var pillEl = $('selected-doctor-pill');
    var saveBtn = $('doctor-save');
    var clearBtn = $('doctor-clear');
    var d = activeDoctor();
    if (d) {
      nameEl.textContent = d.name + ' (ID ' + d.id + ')';
      pillEl.textContent = 'Aktif: ' + d.name;
      pillEl.className = 'pill pill-ok';
    } else {
      nameEl.textContent = 'Belum ada dokter aktif. Tambahkan dokter lalu pilih salah satu.';
      pillEl.textContent = 'Belum dipilih';
      pillEl.className = 'pill pill-muted';
    }
    saveBtn.disabled = !state.dirty;
    clearBtn.disabled = state.savedDoctors.length === 0 && !state.activeDoctorId;
    var countPill = $('saved-count');
    if (countPill) {
      var n = state.savedDoctors.length;
      countPill.textContent = n + ' dokter';
      countPill.className = 'pill ' + (n > 0 ? 'pill-ok' : 'pill-muted');
    }
  }

  function renderResults() {
    var box = $('doctor-results');
    box.innerHTML = '';
    var list = state.results || [];
    if (!list.length) return;
    list.forEach(function (doc) {
      var saved = !!findSaved(doc.id);
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'doctor-item' + (saved ? ' is-saved' : '');
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', saved ? 'true' : 'false');

      var main = document.createElement('span');
      main.className = 'doc-main';
      var nm = document.createElement('span');
      nm.className = 'doc-name';
      nm.textContent = doc.name;
      var meta = document.createElement('span');
      meta.className = 'doc-meta';
      meta.textContent = 'ID ' + doc.id + (doc.nip ? ' · NIP ' + doc.nip : '');
      main.appendChild(nm);
      main.appendChild(document.createElement('br'));
      main.appendChild(meta);

      var check = document.createElement('span');
      check.className = 'doc-check';
      check.textContent = saved ? '\u2714 Sudah ditambahkan' : '+ Tambahkan';

      item.appendChild(main);
      item.appendChild(check);
      item.addEventListener('click', function () {
        addDoctor(doc);
      });
      box.appendChild(item);
    });
  }

  function renderSavedDoctors() {
    var box = $('saved-doctors');
    box.innerHTML = '';
    if (!state.savedDoctors.length) {
      var empty = document.createElement('div');
      empty.className = 'hint';
      empty.style.margin = '0';
      empty.textContent = 'Belum ada dokter tersimpan. Cari dokter di atas lalu klik untuk menambahkan.';
      box.appendChild(empty);
      return;
    }
    state.savedDoctors.forEach(function (doc) {
      var active = String(doc.id) === String(state.activeDoctorId);
      var item = document.createElement('div');
      item.className = 'saved-item' + (active ? ' is-active' : '');

      var radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'active-doctor';
      radio.className = 'saved-radio';
      radio.value = doc.id;
      radio.checked = active;
      radio.id = 'active-doctor-' + doc.id;
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        state.activeDoctorId = doc.id;
        markDirty();
      });

      var main = document.createElement('label');
      main.className = 'saved-main';
      main.setAttribute('for', radio.id);
      var nm = document.createElement('div');
      nm.className = 'saved-name';
      nm.textContent = doc.name;
      var meta = document.createElement('div');
      meta.className = 'saved-meta';
      meta.textContent = 'ID ' + doc.id + (doc.nip ? ' · NIP ' + doc.nip : '');
      main.appendChild(nm);
      main.appendChild(meta);

      var tag = document.createElement('span');
      tag.className = 'saved-tag';
      tag.textContent = active ? 'Aktif' : 'Nonaktif';
      if (!active) tag.style.visibility = 'hidden';

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'saved-remove';
      remove.textContent = 'Hapus';
      remove.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        removeDoctor(doc.id);
      });

      item.appendChild(radio);
      item.appendChild(main);
      item.appendChild(tag);
      item.appendChild(remove);
      box.appendChild(item);
    });
  }

  function renderAll() {
    renderResults();
    renderSavedDoctors();
    renderActiveDoctor();
  }

  function addDoctor(doc) {
    if (findSaved(doc.id)) {
      setStatus($('doctor-save-status'), doc.name + ' sudah ada di Daftar Dokter Tersimpan.');
      return;
    }
    state.savedDoctors.push({ id: String(doc.id), name: doc.name, nip: doc.nip || '' });
    if (!state.activeDoctorId) state.activeDoctorId = String(doc.id);
    markDirty();
    setStatus($('doctor-save-status'), doc.name + ' ditambahkan ke daftar. Klik "Simpan Dokter" untuk menerapkan.');
  }

  function removeDoctor(id) {
    var doc = findSaved(id);
    state.savedDoctors = state.savedDoctors.filter(function (d) { return String(d.id) !== String(id); });
    if (String(state.activeDoctorId) === String(id)) {
      state.activeDoctorId = state.savedDoctors.length ? state.savedDoctors[0].id : null;
    }
    markDirty();
    setStatus($('doctor-save-status'), (doc ? doc.name : 'Dokter') + ' dihapus dari daftar. Klik "Simpan Dokter" untuk menerapkan.');
  }

  async function fetchDirect(url) {
    var res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Accept': '*/*',
        'X-Requested-With': 'XMLHttpRequest'
      }
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('Sesi login SIMRS tidak ditemukan (HTTP ' + res.status + '). Login dulu di SIMRS.');
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var text = await res.text();
    try {
      var json = JSON.parse(text);
      if (json && Array.isArray(json.data)) return json;
      throw new Error((json && (json.detail || json.message)) || 'Respon dokter tidak valid');
    } catch (e) {
      if (e && e.message && /Respon dokter|HTTP|Sesi/.test(e.message)) throw e;
      throw new Error('Respon bukan JSON (kemungkinan belum login SIMRS)');
    }
  }

  async function fetchViaSimrsTab(query) {
    if (!chrome.tabs || !chrome.tabs.query) throw new Error('Tabs API tidak tersedia');
    var tabs = await chrome.tabs.query({ url: SIMRS_TAB_PATTERN });
    if (!tabs || !tabs.length) {
      throw new Error('Tidak ada tab SIMRS yang terbuka. Buka dan login SIMRS terlebih dahulu, lalu coba lagi.');
    }
    var lastErr = null;
    for (var i = 0; i < tabs.length; i++) {
      try {
        var resp = await chrome.tabs.sendMessage(tabs[i].id, {
          type: 'SIMGOS_FETCH_DOCTORS',
          query: String(query || '').trim()
        });
        if (resp && resp.ok && resp.json && Array.isArray(resp.json.data)) return resp.json;
        if (resp && resp.error) lastErr = new Error(resp.error);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('Gagal mengambil data dokter dari tab SIMRS. Muat ulang/refresh tab SIMRS lalu coba lagi.');
  }

  async function fetchDoctors(query) {
    var url = buildDoctorUrl(query);
    try {
      return await fetchDirect(url);
    } catch (directErr) {
      try {
        return await fetchViaSimrsTab(query);
      } catch (tabErr) {
        throw new Error((directErr && directErr.message) || (tabErr && tabErr.message) || 'Gagal mengambil data dokter');
      }
    }
  }

  async function searchDoctors() {
    var query = $('doctor-search').value || '';
    var seq = ++state.fetchSeq;
    var statusEl = $('doctor-status');
    setStatus(statusEl, 'Mengambil data dokter dari SIMRS…');
    $('doctor-fetch').disabled = true;
    try {
      var json = await fetchDoctors(query);
      if (seq !== state.fetchSeq) return;
      var rows = (json && Array.isArray(json.data)) ? json.data : [];
      var list = [];
      rows.forEach(function (r) {
        var d = normalizeDoctor(r);
        if (d) list.push(d);
      });
      state.results = list;
      renderResults();
      if (!list.length) {
        setStatus(statusEl, 'Tidak ada dokter yang cocok dengan pencarian "' + String(query).trim() + '".', 'error');
      } else {
        setStatus(statusEl, 'Ditemukan ' + list.length + ' dokter. Klik dokter untuk menambahkannya ke daftar tersimpan.', 'ok');
      }
      try {
        chrome.storage.local.set({ [STORAGE_DOCTOR_CACHE]: { fetchedAt: Date.now(), query: String(query || '').trim(), data: list } });
      } catch (e) { /* abaikan */ }
    } catch (e) {
      if (seq !== state.fetchSeq) return;
      state.results = [];
      renderResults();
      setStatus(statusEl, String((e && e.message) || e), 'error');
    } finally {
      if (seq === state.fetchSeq) $('doctor-fetch').disabled = false;
    }
  }

  async function saveDoctors() {
    var docs = state.savedDoctors.map(function (d) { return { id: d.id, name: d.name, nip: d.nip || '' }; });
    var active = activeDoctor();
    var payload = {};
    payload[STORAGE_DOCTORS] = docs;
    payload[STORAGE_DOCTORS_CSV] = buildDoctorsCsv(docs, active);
    if (active) payload[STORAGE_DOCTOR] = { id: active.id, name: active.name, nip: active.nip || '' };
    await chrome.storage.local.set(payload);
    if (!active) await chrome.storage.local.remove(STORAGE_DOCTOR);
    state.dirty = false;
    renderAll();
    if (active) {
      setStatus($('doctor-save-status'), 'Tersimpan: ' + docs.length + ' dokter di daftar; dokter aktif ' + active.name + ' (ID ' + active.id + '). CSV dokter & tab SIMRS langsung diperbarui.', 'ok');
    } else {
      setStatus($('doctor-save-status'), 'Daftar dokter dikosongkan. Buka Dashboard dan pilih dokter sebelum SUBMIT.', 'ok');
    }
  }

  async function clearDoctors() {
    state.savedDoctors = [];
    state.activeDoctorId = null;
    markDirty();
    setStatus($('doctor-save-status'), 'Semua dokter dihapus dari daftar. Klik "Simpan Dokter" untuk menerapkan.');
  }

  // ------------------------- Aturan Parameter (tabel) -------------------------
  function normalizeNotasi(v) {
    var s = String(v || '').trim().toLowerCase();
    var map = {
      '>': '>', '>=': '>=', '\u2265': '>=', '=>': '>=',
      '<': '<', '<=': '<=', '\u2264': '<=', '=<': '<=',
      '=': '=', '==': '=',
      '!=': '!=', '<>': '!=', '\u2260': '!=',
      'di luar': 'di luar', 'diluar': 'di luar', 'di luar rentang': 'di luar',
      'luar rentang': 'di luar', 'outside': 'di luar'
    };
    return map[s] || String(v || '').trim();
  }

  function parseRulesCsv(csv) {
    var rows = [];
    var lines = String(csv || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      var cols = line.split('|');
      if (cols.length < 5) continue;
      var pemeriksaan = cols[0].trim();
      var parameter = cols[1].trim();
      var notasi = cols[2].trim();
      var nilaiNormal = cols[3].trim();
      var catatan = cols.slice(4).join('|').trim();
      if (/^pemeriksaan$/i.test(pemeriksaan) && /^parameter$/i.test(parameter)) continue;
      if (!pemeriksaan && !parameter && !notasi && !nilaiNormal && !catatan) continue;
      rows.push({
        pemeriksaan: pemeriksaan,
        parameter: parameter,
        notasi: normalizeNotasi(notasi),
        nilaiNormal: nilaiNormal,
        catatan: catatan
      });
    }
    return rows;
  }

  function serializeRulesCsv(rows) {
    var lines = [
      '# Aturan parameter CATATAN - diedit dari Dashboard SIMGOS Lab Label',
      '# Delimiter: | ; kolom: pemeriksaan|parameter|notasi|nilai normal|catatan',
      'pemeriksaan|parameter|notasi|nilai normal|catatan'
    ];
    (rows || []).forEach(function (r) {
      var pemeriksaan = cleanCsvCell(r.pemeriksaan);
      var parameter = cleanCsvCell(r.parameter);
      var notasi = cleanCsvCell(r.notasi);
      var nilaiNormal = cleanCsvCell(r.nilaiNormal);
      var catatan = cleanCsvCell(r.catatan);
      if (!pemeriksaan && !parameter && !notasi && !nilaiNormal && !catatan) return;
      lines.push([pemeriksaan, parameter, notasi, nilaiNormal, catatan].join('|'));
    });
    return lines.join('\n') + '\n';
  }

  function isRuleActive(row) {
    return !!(row && String(row.pemeriksaan || '').trim() && String(row.parameter || '').trim() &&
      String(row.notasi || '').trim() && String(row.catatan || '').trim());
  }

  function updateRulesCount() {
    var n = 0;
    (state.rulesRows || []).forEach(function (r) { if (isRuleActive(r)) n++; });
    var pill = $('rules-count');
    if (pill) {
      pill.textContent = n + ' aturan aktif';
      pill.className = 'pill ' + (n > 0 ? 'pill-ok' : 'pill-muted');
    }
  }

  function createCellInput(value, placeholder, cls, onInput) {
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'cell-input' + (cls ? ' ' + cls : '');
    inp.value = value || '';
    inp.placeholder = placeholder || '';
    inp.addEventListener('input', function () {
      onInput(inp.value);
      updateRulesCount();
    });
    return inp;
  }

  function renderRulesTable() {
    var tbody = $('rules-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    var showInactive = $('rules-show-inactive').checked;
    var q = String($('rules-filter').value || '').trim().toLowerCase();
    var shown = 0;

    state.rulesRows.forEach(function (row, index) {
      var active = isRuleActive(row);
      if (!showInactive && !String(row.catatan || '').trim()) return;
      if (q) {
        var hay = [row.pemeriksaan, row.parameter, row.notasi, row.nilaiNormal, row.catatan].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return;
      }
      shown++;
      var tr = document.createElement('tr');
      if (!active) tr.className = 'is-inactive';

      var td1 = document.createElement('td');
      td1.appendChild(createCellInput(row.pemeriksaan, 'mis. Glukosa Darah Sewaktu (GDS)', '', function (v) { row.pemeriksaan = v; tr.className = isRuleActive(row) ? '' : 'is-inactive'; }));
      tr.appendChild(td1);

      var td2 = document.createElement('td');
      td2.appendChild(createCellInput(row.parameter, 'mis. Glukosa Darah Sewaktu', '', function (v) { row.parameter = v; tr.className = isRuleActive(row) ? '' : 'is-inactive'; }));
      tr.appendChild(td2);

      var td3 = document.createElement('td');
      var sel = document.createElement('select');
      sel.className = 'cell-select';
      var opts = NOTASI_OPTIONS.slice();
      if (row.notasi && opts.indexOf(row.notasi) === -1) opts.push(row.notasi);
      opts.forEach(function (op) {
        var opt = document.createElement('option');
        opt.value = op;
        opt.textContent = op;
        if (op === row.notasi) opt.selected = true;
        sel.appendChild(opt);
      });
      if (!row.notasi) sel.value = '>';
      sel.addEventListener('change', function () {
        row.notasi = sel.value;
        updateRulesCount();
        tr.className = isRuleActive(row) ? '' : 'is-inactive';
      });
      td3.appendChild(sel);
      tr.appendChild(td3);

      var td4 = document.createElement('td');
      td4.appendChild(createCellInput(row.nilaiNormal, 'mis. 200 / 0 / 4.5 - 6.5', '', function (v) { row.nilaiNormal = v; tr.className = isRuleActive(row) ? '' : 'is-inactive'; }));
      tr.appendChild(td4);

      var td5 = document.createElement('td');
      td5.appendChild(createCellInput(row.catatan, 'kosong = belum aktif', 'is-catatan', function (v) {
        row.catatan = v;
        tr.className = isRuleActive(row) ? '' : 'is-inactive';
      }));
      tr.appendChild(td5);

      var td6 = document.createElement('td');
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'row-remove';
      remove.textContent = 'Hapus';
      remove.title = 'Hapus baris aturan ini';
      remove.addEventListener('click', function () {
        state.rulesRows.splice(index, 1);
        renderRulesTable();
        updateRulesCount();
        setStatus($('rules-status'), 'Baris dihapus dari tabel. Klik "Simpan Aturan" untuk memperbarui CSV.');
      });
      td6.appendChild(remove);
      tr.appendChild(td6);

      tbody.appendChild(tr);
    });

    if (!shown) {
      var emptyTr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'rules-empty';
      if (!state.rulesRows.length) {
        td.textContent = 'Belum ada aturan. Klik "+ Tambah Baris" untuk menambah aturan baru.';
      } else if (q) {
        td.textContent = 'Tidak ada baris yang cocok dengan filter "' + $('rules-filter').value.trim() + '".';
      } else {
        td.textContent = 'Semua baris bertipe template (catatan kosong). Centang "Tampilkan baris template" untuk melihat/mengisinya.';
      }
      emptyTr.appendChild(td);
      tbody.appendChild(emptyTr);
    }
  }

  async function defaultRulesCsv() {
    var res = await fetch(DEFAULT_RULES_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' saat memuat aturan default');
    return await res.text();
  }

  async function loadRules() {
    var statusEl = $('rules-status');
    try {
      var stored = await chrome.storage.local.get(STORAGE_RULES);
      var csv = stored[STORAGE_RULES];
      if (typeof csv !== 'string' || !csv.trim()) {
        csv = await defaultRulesCsv();
        setStatus(statusEl, 'Memakai aturan default dari paket ekstensi.');
      } else {
        setStatus(statusEl, 'Memakai aturan tersimpan di browser.');
      }
      state.rulesRows = parseRulesCsv(csv);
      renderRulesTable();
      updateRulesCount();
    } catch (e) {
      setStatus(statusEl, 'Gagal memuat aturan: ' + String((e && e.message) || e), 'error');
    }
  }

  async function saveRules() {
    var csv = serializeRulesCsv(state.rulesRows);
    var n = 0;
    state.rulesRows.forEach(function (r) { if (isRuleActive(r)) n++; });
    await chrome.storage.local.set({ [STORAGE_RULES]: csv });
    updateRulesCount();
    setStatus($('rules-status'), 'Aturan tersimpan ke CSV lokal (' + n + ' baris aktif dari ' + state.rulesRows.length + ' baris). Tab SIMRS yang terbuka langsung memakai aturan ini.', 'ok');
  }

  async function resetRules() {
    try {
      var csv = await defaultRulesCsv();
      state.rulesRows = parseRulesCsv(csv);
      renderRulesTable();
      updateRulesCount();
      await chrome.storage.local.remove(STORAGE_RULES);
      setStatus($('rules-status'), 'Aturan dikembalikan ke default template paket ekstensi.', 'ok');
    } catch (e) {
      setStatus($('rules-status'), 'Gagal memuat aturan default: ' + String((e && e.message) || e), 'error');
    }
  }

  function addRuleRow() {
    var showInactive = $('rules-show-inactive');
    if (!showInactive.checked) showInactive.checked = true;
    state.rulesRows.push({ pemeriksaan: '', parameter: '', notasi: '>', nilaiNormal: '', catatan: '' });
    renderRulesTable();
    updateRulesCount();
    setStatus($('rules-status'), 'Baris baru ditambahkan. Isi kolom lalu klik "Simpan Aturan".');
    var rows = $('rules-tbody').querySelectorAll('tr');
    var last = rows[rows.length - 1];
    if (last) {
      var firstInput = last.querySelector('input.cell-input');
      if (firstInput) firstInput.focus();
      if (last.scrollIntoView) last.scrollIntoView({ block: 'nearest' });
    }
  }

  function exportRules() {
    var csv = serializeRulesCsv(state.rulesRows);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'lab-notes.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setStatus($('rules-status'), 'File lab-notes.csv diunduh (dari isi tabel saat ini).', 'ok');
  }

  function importRulesFile(ev) {
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        state.rulesRows = parseRulesCsv(String(reader.result || ''));
        renderRulesTable();
        updateRulesCount();
        setStatus($('rules-status'), 'File "' + file.name + '" dimuat ke tabel (' + state.rulesRows.length + ' baris). Klik "Simpan Aturan" untuk memperbarui CSV.', 'ok');
      } catch (e) {
        setStatus($('rules-status'), 'Gagal memparse CSV: ' + String((e && e.message) || e), 'error');
      }
    };
    reader.onerror = function () {
      setStatus($('rules-status'), 'Gagal membaca file: ' + String(reader.error || ''), 'error');
    };
    reader.readAsText(file);
    ev.target.value = '';
  }

  // ------------------------- Inisialisasi -------------------------
  async function loadDoctorStorage() {
    try {
      var stored = await chrome.storage.local.get([STORAGE_DOCTORS, STORAGE_DOCTOR, STORAGE_DOCTORS_CSV]);
      var docs = normalizeSavedDoctors(stored[STORAGE_DOCTORS]);
      if (!docs.length && stored[STORAGE_DOCTORS_CSV]) {
        docs = parseDoctorsCsv(stored[STORAGE_DOCTORS_CSV]);
      }
      var active = normalizeDoctor(stored[STORAGE_DOCTOR]);
      // Migrasi dari v1.7.0 (hanya ada selectedDoctor)
      if (!docs.length && active) docs = [active];
      state.savedDoctors = docs;
      if (active && findSaved(active.id)) {
        state.activeDoctorId = String(active.id);
      } else if (state.activeDoctorId && findSaved(state.activeDoctorId)) {
        state.activeDoctorId = String(state.activeDoctorId);
      } else {
        state.activeDoctorId = docs.length ? String(docs[0].id) : null;
      }
    } catch (e) { /* abaikan */ }
  }

  async function init() {
    try {
      var manifest = chrome.runtime.getManifest();
      $('app-version').textContent = 'v' + manifest.version;
    } catch (e) { /* abaikan */ }

    $('doctor-fetch').addEventListener('click', searchDoctors);
    $('doctor-search').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); searchDoctors(); }
    });
    $('doctor-save').addEventListener('click', saveDoctors);
    $('doctor-clear').addEventListener('click', clearDoctors);

    $('rules-add').addEventListener('click', addRuleRow);
    $('rules-save').addEventListener('click', saveRules);
    $('rules-default').addEventListener('click', resetRules);
    $('rules-export').addEventListener('click', exportRules);
    $('rules-import').addEventListener('change', importRulesFile);
    $('rules-show-inactive').addEventListener('change', renderRulesTable);
    $('rules-filter').addEventListener('input', renderRulesTable);

    await loadDoctorStorage();
    state.dirty = false;
    renderAll();
    await loadRules();

    // Sinkron jika dokter aktif diubah dari dropdown sidebar SIMRS
    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== 'local') return;
        if (changes[STORAGE_DOCTOR] || changes[STORAGE_DOCTORS] || changes[STORAGE_DOCTORS_CSV]) {
          if (state.dirty && changes[STORAGE_DOCTOR] && !changes[STORAGE_DOCTORS]) {
            var newActive = normalizeDoctor(changes[STORAGE_DOCTOR].newValue);
            if (newActive && findSaved(newActive.id)) {
              state.activeDoctorId = String(newActive.id);
              renderAll();
            }
            return;
          }
          if (!state.dirty) {
            loadDoctorStorage().then(renderAll);
          }
        }
      });
    } catch (e) { /* abaikan */ }

    // Muat daftar dokter dari SIMRS bila tab SIMRS sudah login
    setStatus($('doctor-status'), 'Memuat daftar dokter dari SIMRS…');
    try {
      var json = await fetchDoctors('');
      var rows = (json && Array.isArray(json.data)) ? json.data : [];
      var list = [];
      rows.forEach(function (r) {
        var doc = normalizeDoctor(r);
        if (doc) list.push(doc);
      });
      state.results = list;
      renderResults();
      setStatus($('doctor-status'), list.length
        ? 'Ditemukan ' + list.length + ' dokter. Klik dokter untuk menambahkannya ke daftar tersimpan.'
        : 'Tidak ada dokter ditemukan.', list.length ? 'ok' : 'error');
    } catch (e) {
      setStatus($('doctor-status'), String((e && e.message) || e) + ' Klik "Cari Dokter" setelah login SIMRS.', 'error');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
