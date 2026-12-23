/* ============================================================
 * SIMGOS Lab Label - rules loader (ISOLATED world)
 * Membaca konfigurasi lokal dari chrome.storage.local:
 *   - simgosLabLabel.labNotesCsv     (aturan auto-isi CATATAN, fallback ke rules/lab-notes.csv)
 *   - simgosLabLabel.doctors         (daftar dokter tersimpan)
 *   - simgosLabLabel.selectedDoctor  (dokter aktif)
 * lalu mengirimnya ke content.js (MAIN world) via postMessage.
 * Juga melayani Dashboard untuk fetch daftar dokter dari sesi SIMRS.
 * ============================================================ */
(function () {
  'use strict';

  var SOURCE = 'simgos-lab-label-rules';
  var REQUEST_SOURCE = 'simgos-lab-label-page';
  var KEY_RULES = 'simgosLabLabel.labNotesCsv';
  var KEY_DOCTORS = 'simgosLabLabel.doctors';
  var KEY_DOCTOR = 'simgosLabLabel.selectedDoctor';
  var KEY_DOCTORS_CSV = 'simgosLabLabel.doctorsCsv';

  var state = {
    rulesCsv: null,
    rulesError: null,
    rulesLoaded: false,
    doctorsLoaded: false,
    doctors: [],
    selectedDoctor: null
  };

  function post(msg) {
    try { window.postMessage(msg, '*'); } catch (e) { /* abaikan */ }
  }

  function sendRules() {
    if (!state.rulesLoaded) return;
    if (state.rulesCsv !== null) {
      post({ source: SOURCE, type: 'RULES_CSV', csv: state.rulesCsv });
    } else if (state.rulesError !== null) {
      post({ source: SOURCE, type: 'RULES_ERROR', error: state.rulesError });
    }
  }

  function sendDoctorsConfig() {
    if (!state.doctorsLoaded) return;
    post({
      source: SOURCE,
      type: 'DOCTORS_CONFIG',
      doctors: state.doctors.map(function (d) { return { id: d.id, name: d.name }; }),
      selectedDoctor: state.selectedDoctor ? { id: state.selectedDoctor.id, name: state.selectedDoctor.name } : null
    });
  }

  function normalizeDoctor(d) {
    if (!d) return null;
    if (d.id === undefined || d.id === null) return null;
    var id = String(d.id).trim();
    var name = String(d.name || '').trim();
    if (!id || !name) return null;
    return { id: id, name: name, nip: String(d.nip || '').trim() };
  }

  function parseDoctorsCsv(csv) {
    var out = [];
    var seen = {};
    var lines = String(csv || '').replace(/^\uFEFF/, '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      var cols = line.split('|');
      if (cols.length < 2) continue;
      var id = cols[0].trim();
      var name = cols[1].trim();
      if (/^id$/i.test(id) && /^(nama|name)$/i.test(name)) continue;
      if (!id || !name || seen[id]) continue;
      seen[id] = true;
      out.push({ id: id, name: name, nip: '' });
    }
    return out;
  }

  function buildDoctorsCsv(doctors, active) {
    var lines = [
      '# Dokter tersimpan - SIMGOS Lab Label',
      '# Dokter aktif: ' + (active ? active.id + '|' + active.name : '-'),
      'id|nama'
    ];
    (doctors || []).forEach(function (d) {
      lines.push(String(d.id).replace(/\|/g, '/') + '|' + String(d.name).replace(/\|/g, '/'));
    });
    return lines.join('\n') + '\n';
  }

  async function defaultRulesCsv() {
    var url = chrome.runtime.getURL('rules/lab-notes.csv');
    var resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    return await resp.text();
  }

  async function loadRulesFromStorage() {
    try {
      var stored = await chrome.storage.local.get(KEY_RULES);
      var csv = stored[KEY_RULES];
      if (typeof csv !== 'string' || !csv.trim()) {
        csv = await defaultRulesCsv();
      }
      state.rulesCsv = csv;
      state.rulesError = null;
    } catch (e) {
      state.rulesCsv = null;
      state.rulesError = String((e && e.message) || e);
    }
    state.rulesLoaded = true;
    sendRules();
  }

  async function loadDoctorsFromStorage() {
    try {
      var stored = await chrome.storage.local.get([KEY_DOCTORS, KEY_DOCTOR, KEY_DOCTORS_CSV]);
      var list = [];
      var seen = {};
      var raw = stored[KEY_DOCTORS];
      if (Array.isArray(raw)) {
        raw.forEach(function (r) {
          var d = normalizeDoctor(r);
          if (!d || seen[d.id]) return;
          seen[d.id] = true;
          list.push(d);
        });
      }
      if (!list.length && typeof stored[KEY_DOCTORS_CSV] === 'string' && stored[KEY_DOCTORS_CSV].trim()) {
        list = parseDoctorsCsv(stored[KEY_DOCTORS_CSV]);
        list.forEach(function (d) { seen[d.id] = true; });
      }
      var active = normalizeDoctor(stored[KEY_DOCTOR]);
      if (!list.length && active) {
        list = [active];
        seen[active.id] = true;
      }
      if (active && !seen[active.id]) {
        active = list.length ? { id: list[0].id, name: list[0].name } : null;
      }
      if (!active && list.length) {
        active = { id: list[0].id, name: list[0].name };
      }
      state.doctors = list;
      state.selectedDoctor = active;
    } catch (e) {
      state.doctors = [];
      state.selectedDoctor = null;
    }
    state.doctorsLoaded = true;
    sendDoctorsConfig();
  }

  async function setActiveDoctor(doctorId) {
    if (doctorId === undefined || doctorId === null) return;
    var id = String(doctorId).trim();
    var found = null;
    for (var i = 0; i < state.doctors.length; i++) {
      if (String(state.doctors[i].id) === id) {
        found = state.doctors[i];
        break;
      }
    }
    if (!found) return;
    state.selectedDoctor = { id: found.id, name: found.name };
    sendDoctorsConfig();
    try {
      var payload = {};
      payload[KEY_DOCTOR] = { id: found.id, name: found.name, nip: found.nip || '' };
      payload[KEY_DOCTORS_CSV] = buildDoctorsCsv(state.doctors, found);
      await chrome.storage.local.set(payload);
    } catch (e) { /* abaikan */ }
  }

  // Teruskan permintaan dari halaman (MAIN world) ke Dashboard / background
  window.addEventListener('message', function (ev) {
    try {
      if (!ev.data || ev.data.source !== REQUEST_SOURCE) return;
      if (ev.data.type === 'RULES_REQUEST') {
        if (!state.rulesLoaded) loadRulesFromStorage(); else sendRules();
        if (!state.doctorsLoaded) loadDoctorsFromStorage(); else sendDoctorsConfig();
      } else if (ev.data.type === 'OPEN_DASHBOARD') {
        try {
          chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD' }, function () {
            void chrome.runtime.lastError;
          });
        } catch (e) { /* abaikan */ }
      } else if (ev.data.type === 'SET_ACTIVE_DOCTOR') {
        setActiveDoctor(ev.data.doctorId);
      }
    } catch (e) { /* abaikan */ }
  });

  // Pesan dari Dashboard (options page): ambil daftar dokter via sesi same-origin SIMRS
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== 'SIMGOS_FETCH_DOCTORS') return;
      var query = String(msg.query || '').trim();
      var url = '/webservice/general/dokter?_dc=' + Date.now();
      if (query) url += '&QUERY=' + encodeURIComponent(query);
      url += '&RUANGAN=107060201&STATUS=1&start=0&limit=200&JENIS=5&PELAYANAN=1&page=1';
      fetch(url, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Accept': '*/*',
          'X-Requested-With': 'XMLHttpRequest'
        }
      }).then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.text();
      }).then(function (text) {
        var json;
        try {
          json = JSON.parse(text);
        } catch (e) {
          throw new Error('Respon bukan JSON (kemungkinan sesi login SIMRS berakhir)');
        }
        sendResponse({ ok: true, json: json });
      }).catch(function (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      });
      return true; // async response
    });
  } catch (e) { /* chrome.runtime.onMessage tidak tersedia */ }

  // Sinkronisasi langsung saat Dashboard / sidebar menyimpan perubahan
  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      if (changes[KEY_RULES]) loadRulesFromStorage();
      if (changes[KEY_DOCTORS] || changes[KEY_DOCTOR] || changes[KEY_DOCTORS_CSV]) loadDoctorsFromStorage();
    });
  } catch (e) { /* abaikan */ }

  loadRulesFromStorage();
  loadDoctorsFromStorage();
})();
