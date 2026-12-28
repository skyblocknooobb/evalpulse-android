(function () {
  'use strict';
  if (window.__epWebGlPreserved) return;
  window.__epWebGlPreserved = true;

  if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype) return;
  const orig = HTMLCanvasElement.prototype.getContext;
  if (typeof orig !== 'function') return;

  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
      this.__epIsWebGL = true;
      const merged = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
      return orig.call(this, type, merged);
    }
    return orig.apply(this, arguments);
  };
})();
