(function (root) {
  'use strict';
  if (root.NativeStockfish && root.NativeStockfish.__isExtensionShim) return;
  try {
    const rt = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL)
      ? chrome.runtime
      : ((typeof browser !== 'undefined' && browser.runtime && browser.runtime.getURL) ? browser.runtime : null);
    if (rt && !root.__epFontUrl) {
      root.__epFontUrl = rt.getURL('fonts/InterVariable.woff2');
    }
  } catch (_) {}

  const ALLOWED_OPTIONS = new Set(['Threads', 'Hash', 'MultiPV']);
  let worker = null;
  let workerLoading = false;
  let workerBlobUrl = '';
  let workerReady = false;
  let lastWorkerError = '';
  let waitingForReady = false;
  let latestRequestId = 0;
  let activeRequestId = 0;
  let pendingRequestId = 0;
  let pendingCommands = null;

  function resolveWorkerUrl() {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
        return chrome.runtime.getURL('stockfish/stockfish.js');
      }
      if (typeof browser !== 'undefined' && browser.runtime && typeof browser.runtime.getURL === 'function') {
        return browser.runtime.getURL('stockfish/stockfish.js');
      }
    } catch {}
    return 'stockfish/stockfish.js';
  }

  function postLine(cmd) {
    if (!worker || !cmd) return;
    try {
      worker.postMessage(cmd);
    } catch {}
  }

  function handleEngineLine(raw) {
    const line = String(raw || '').trim();
    if (!line) return;

    if (line === 'uciok') {
      workerReady = true;
      return;
    }

    if (line === 'readyok') {
      if (waitingForReady && pendingCommands && pendingCommands.length) {
        waitingForReady = false;
        activeRequestId = pendingRequestId;
        const cmds = pendingCommands;
        pendingCommands = null;
        for (let i = 0; i < cmds.length; i++) {
          postLine(cmds[i]);
        }
      } else {
        waitingForReady = false;
      }
      return;
    }

    if (waitingForReady && (line.startsWith('info') || line.startsWith('bestmove'))) {
      return;
    }
    if (activeRequestId === 0 && (line.startsWith('info') || line.startsWith('bestmove'))) {
      return;
    }

    if (typeof root.onNativeSfLine === 'function') {
      root.onNativeSfLine(line, activeRequestId);
    }
  }

  function attachWorker(w) {
    worker = w;
    worker.onmessage = function (ev) {
      handleEngineLine(ev && ev.data !== undefined ? ev.data : ev);
    };
    worker.onerror = function (err) {
      workerReady = false;
      lastWorkerError = (err && err.message) ? String(err.message) : 'Failed to load stockfish/stockfish.js WASM worker';
      try { console.warn('[EvalPulse]', lastWorkerError); } catch {}
    };
    lastWorkerError = '';
    postLine('uci');
    if (waitingForReady && pendingCommands && pendingCommands.length) {
      postLine('isready');
    }
  }

  function ensureWorker() {
    if (worker) return true;
    if (workerLoading) return true;
    if (typeof Worker === 'undefined') {
      lastWorkerError = 'Web Workers are not supported in this browser.';
      return false;
    }
    const url = resolveWorkerUrl();
    const baseUrl = url.slice(0, url.lastIndexOf('/') + 1);
    const isExtUrl = /^(chrome-extension|moz-extension):/i.test(url);

    // Chrome/Edge MV3 content scripts cannot construct a cross-origin Worker directly
    // from chrome-extension:// URLs. Fetch into a same-origin Blob Worker with locateFile.
    if (isExtUrl && typeof fetch === 'function' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      workerLoading = true;
      lastWorkerError = '';
      fetch(url)
        .then(function (resp) {
          if (!resp || !resp.ok) throw new Error('HTTP ' + (resp ? resp.status : '?') + ' loading stockfish/stockfish.js');
          return resp.text();
        })
        .then(function (code) {
          const prelude = 'self.Module = Object.assign({}, self.Module || {}, { locateFile: function(p){ return ' + JSON.stringify(baseUrl) + ' + p; } });\n';
          const blob = new Blob([prelude + code], { type: 'application/javascript' });
          workerBlobUrl = URL.createObjectURL(blob);
          const w = new Worker(workerBlobUrl);
          workerLoading = false;
          attachWorker(w);
        })
        .catch(function (err) {
          workerLoading = false;
          if (workerBlobUrl) {
            try { URL.revokeObjectURL(workerBlobUrl); } catch {}
            workerBlobUrl = '';
          }
          lastWorkerError = (err && err.message) ? String(err.message) : 'Failed to fetch stockfish/stockfish.js WASM worker';
          try { console.warn('[EvalPulse]', lastWorkerError); } catch {}
        });
      return true;
    }

    try {
      attachWorker(new Worker(url));
      return true;
    } catch (err) {
      worker = null;
      lastWorkerError = (err && err.message) ? String(err.message) : 'Could not start Stockfish WASM worker';
      try { console.warn('[EvalPulse]', lastWorkerError); } catch {}
      return false;
    }
  }

  function clamp(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function buildSearchCommands(fen, elo, depth, multiPv, threads, hashMb, isMaxElo) {
    // Browser extension runs single-threaded Stockfish WASM (no SharedArrayBuffer/COOP+COEP)
    const safeThreads = 1;
    const safeHash = clamp(hashMb, 16, 512, 64);
    const safeMultiPv = clamp(multiPv, 1, 6, 3);
    const safeDepth = clamp(depth, 1, 30, 14);
    const safeElo = clamp(elo, 600, 3200, 1600);

    const cmds = [
      `setoption name Threads value ${safeThreads}`,
      `setoption name Hash value ${safeHash}`,
      `setoption name MultiPV value ${safeMultiPv}`
    ];

    if (isMaxElo || safeElo >= 3200) {
      cmds.push('setoption name UCI_LimitStrength value false');
    } else {
      cmds.push('setoption name UCI_LimitStrength value true');
      cmds.push(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, safeElo))}`);
    }

    cmds.push(`position fen ${fen}`);
    cmds.push(`go depth ${safeDepth}`);
    return cmds;
  }

  const shim = {
    __isExtensionShim: true,
    setOption(name, value) {
      const cleanName = String(name || '').trim();
      const cleanValue = String(value || '').trim();
      if (!ALLOWED_OPTIONS.has(cleanName)) return;
      if (cleanName.includes('\n') || cleanValue.includes('\n')) return;
      if (!ensureWorker()) return;
      const finalValue = cleanName === 'Threads' ? '1' : cleanValue;
      postLine(`setoption name ${cleanName} value ${finalValue}`);
    },
    analyze(fen, elo, depth, multiPv, threads, hashMb, isMaxElo) {
      const cleanFen = String(fen || '').trim();
      if (!cleanFen || cleanFen.includes('\n') || cleanFen.includes('\r')) return -1;
      if (!ensureWorker()) return -1;
      const reqId = ++latestRequestId;
      pendingCommands = buildSearchCommands(cleanFen, elo, depth, multiPv, threads, hashMb, Boolean(isMaxElo));
      pendingRequestId = reqId;
      activeRequestId = 0;
      waitingForReady = true;
      postLine('stop');
      postLine('isready');
      return reqId;
    },
    stop() {
      waitingForReady = false;
      pendingCommands = null;
      activeRequestId = 0;
      if (worker) postLine('stop');
    },
    isReady() {
      return workerReady;
    },
    getError() {
      return lastWorkerError;
    }
  };

  root.NativeStockfish = shim;

  // Listen for popup commands via chrome.runtime.onMessage (content script world)
  try {
    const rt = (typeof chrome !== 'undefined' && chrome.runtime) || (typeof browser !== 'undefined' && browser.runtime);
    if (rt && rt.onMessage && typeof rt.onMessage.addListener === 'function') {
      rt.onMessage.addListener(function (msg, _sender, sendResponse) {
        if (!msg || msg.source !== 'evalpulse-popup') return;
        root.postMessage(msg, '*');
        if (typeof sendResponse === 'function') sendResponse({ ok: true });
      });
    }
  } catch {}
})(typeof globalThis !== 'undefined' ? globalThis : this);
