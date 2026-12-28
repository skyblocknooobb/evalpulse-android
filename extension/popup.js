(function () {
  'use strict';

  const SUPPORTED = ['chess.com', 'lichess.org', 'taketaketake.com'];
  const api = (typeof browser !== 'undefined' && browser.tabs)
    ? browser
    : ((typeof chrome !== 'undefined' && chrome.tabs) ? chrome : null);

  const siteLbl = document.getElementById('site-lbl');
  const permHint = document.getElementById('perm-hint');
  const grantPermBtn = document.getElementById('btn-grant-perm');
  const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
  const toggleAnalysisBtn = document.getElementById('btn-toggle-analysis');

  let activeSite = null;
  let activeTabId = null;

  function originPatternFor(site) {
    return `https://*.${site}/*`;
  }

  function setHint(text, isOk) {
    if (!permHint) return;
    if (!text) {
      permHint.textContent = '';
      permHint.className = 'hint';
      return;
    }
    permHint.textContent = text;
    permHint.className = isOk ? 'hint vis ok' : 'hint vis';
  }

  function setActionButtonsEnabled(enabled) {
    toggleSidebarBtn.disabled = !enabled;
    toggleAnalysisBtn.disabled = !enabled;
  }

  function checkSitePermission(site) {
    if (!api || !api.permissions || typeof api.permissions.contains !== 'function') {
      grantPermBtn.classList.remove('vis');
      setActionButtonsEnabled(true);
      return;
    }
    const req = { origins: [originPatternFor(site)] };
    const handle = granted => {
      if (granted) {
        grantPermBtn.classList.remove('vis');
        setActionButtonsEnabled(true);
        setHint('', false);
      } else {
        grantPermBtn.classList.add('vis');
        grantPermBtn.textContent = `Allow on ${site}`;
        setActionButtonsEnabled(false);
        setHint(`Permission needed so EvalPulse can attach to ${site}.`, false);
      }
    };
    try {
      const maybePromise = api.permissions.contains(req, handle);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(handle).catch(() => {});
      }
    } catch {}
  }

  function requestSitePermission() {
    if (!activeSite || !api || !api.permissions || typeof api.permissions.request !== 'function') {
      setHint('Open browser add-on settings to grant site access.', false);
      return;
    }
    const req = { origins: [originPatternFor(activeSite)] };
    const handle = granted => {
      if (granted) {
        grantPermBtn.classList.remove('vis');
        setActionButtonsEnabled(true);
        setHint(`Allowed! Refresh ${activeSite} (F5) to show the EP button.`, true);
      } else {
        setHint(`Permission denied. Allow ${activeSite} to use EvalPulse.`, false);
      }
    };
    try {
      const maybePromise = api.permissions.request(req, handle);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(handle).catch(() => {
          setHint('Permission request was cancelled.', false);
        });
      }
    } catch {
      setHint('Could not open permission prompt.', false);
    }
  }

  function sendToActiveTab(action) {
    if (!api || !api.tabs) return;
    const doSend = tabId => {
      if (!tabId) return;
      const onError = () => {
        setHint('Refresh this tab (F5) so EvalPulse can attach.', false);
      };
      try {
        const res = api.tabs.sendMessage(tabId, { source: 'evalpulse-popup', action: action });
        if (res && typeof res.catch === 'function') {
          res.catch(onError);
        }
      } catch {
        onError();
      }
    };

    if (activeTabId) {
      doSend(activeTabId);
      return;
    }
    queryActiveTab(tabs => {
      const tab = tabs && tabs[0];
      if (tab && tab.id) {
        activeTabId = tab.id;
        doSend(tab.id);
      }
    });
  }

  function queryActiveTab(cb) {
    if (!api || !api.tabs) return;
    try {
      const res = api.tabs.query({ active: true, currentWindow: true }, cb);
      if (res && typeof res.then === 'function') {
        res.then(cb).catch(() => {});
      }
    } catch {}
  }

  function matchSupportedSite(rawUrl) {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return null;
      const host = (parsed.hostname || '').toLowerCase();
      return SUPPORTED.find(s => host === s || host.endsWith('.' + s)) || null;
    } catch {
      return null;
    }
  }

  queryActiveTab(tabs => {
    const tab = tabs && tabs[0];
    activeTabId = tab && tab.id ? tab.id : null;
    const url = (tab && tab.url) || '';
    const hit = matchSupportedSite(url);
    if (hit) {
      activeSite = hit;
      siteLbl.textContent = `Active: ${hit}`;
      checkSitePermission(hit);
    } else {
      siteLbl.textContent = 'Open Chess.com, Lichess, or TakeTakeTake';
      setActionButtonsEnabled(false);
    }
  });

  grantPermBtn.addEventListener('click', requestSitePermission);
  toggleSidebarBtn.addEventListener('click', () => sendToActiveTab('toggle-sidebar'));
  toggleAnalysisBtn.addEventListener('click', () => sendToActiveTab('toggle-analysis'));
})();
