(function () {
  'use strict';

  const SUPPORTED = ['chess.com', 'lichess.org', 'taketaketake.com'];
  const api = (typeof chrome !== 'undefined' && chrome.tabs) ? chrome : (typeof browser !== 'undefined' ? browser : null);
  const siteLbl = document.getElementById('site-lbl');
  const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
  const toggleAnalysisBtn = document.getElementById('btn-toggle-analysis');

  function sendToActiveTab(action) {
    if (!api || !api.tabs) return;
    api.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id) return;
      try {
        api.tabs.sendMessage(tab.id, { source: 'evalpulse-popup', action: action });
      } catch {}
    });
  }

  if (api && api.tabs) {
    api.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      const url = (tabs && tabs[0] && tabs[0].url) || '';
      const hit = SUPPORTED.find(s => url.includes(s));
      if (hit) {
        siteLbl.textContent = `Active: ${hit}`;
      } else {
        siteLbl.textContent = 'Open Chess.com, Lichess, or TakeTakeTake';
        toggleSidebarBtn.disabled = true;
        toggleAnalysisBtn.disabled = true;
      }
    });
  }

  toggleSidebarBtn.addEventListener('click', () => sendToActiveTab('toggle-sidebar'));
  toggleAnalysisBtn.addEventListener('click', () => sendToActiveTab('toggle-analysis'));
})();
