/* ============================================================
 * SIMGOS Lab Label - background service worker
 * Membuka halaman Dashboard (options page) dari ikon ekstensi
 * atau dari tombol di panel dokter sidebar SIMRS.
 * ============================================================ */
'use strict';

function openDashboard() {
  var url = chrome.runtime.getURL('dashboard.html');
  chrome.tabs.query({ url: url }, function (tabs) {
    if (tabs && tabs.length) {
      chrome.tabs.update(tabs[0].id, { active: true });
      if (tabs[0].windowId !== undefined) {
        try { chrome.windows.update(tabs[0].windowId, { focused: true }); } catch (e) { /* abaikan */ }
      }
      return;
    }
    chrome.tabs.create({ url: url });
  });
}

if (chrome.action && chrome.action.onClicked) {
  chrome.action.onClicked.addListener(openDashboard);
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === 'OPEN_DASHBOARD') {
    openDashboard();
    sendResponse({ ok: true });
    return;
  }
});
