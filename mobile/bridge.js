// This script is included only in the packaged pages, before the site scripts.
(() => {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform() || window.top !== window) return;
  const { App, BarcodeScanner, SbiDocuments } = cap.Plugins;
  // Set the layout before the first paint, including on offline starts.
  if (location.pathname.endsWith('/dashboard.html') &&
      new URL(location.href).searchParams.get('vue') !== 'complete') {
    document.documentElement.classList.add('apk-home');
  }

  App.addListener('backButton', ({ canGoBack }) => {
    // A detail page may itself contain the edit form. Dismiss the innermost
    // picker before closing the fiche or navigating back.
    let page = document;
    while (page.activeElement?.tagName === 'IFRAME' && page.activeElement.contentDocument) {
      page = page.activeElement.contentDocument;
    }
    const modal = page.querySelector('dialog.sbi-picker[open]') || document.querySelector('dialog[open]');
    if (modal) return modal.close();
    const close = document.querySelector('#sbiMobileFichePopup.sbi-popup-open #sbiMobileFichePopupClose');
    if (close) return close.click();
    if (document.body?.classList.contains('menu-open')) return window.closeMobileMenu?.();
    if (!canGoBack || ['/', '/index.html', '/dashboard.html'].includes(location.pathname)) {
      return App.minimizeApp();
    }
    history.back();
  });

  // The normal scanner retains photo and manual entry. Inventory uses continuous scanning.
  let busy = false;
  document.addEventListener('click', async event => {
    const button = event.target.closest?.('[data-scan]');
    if (!button || !BarcodeScanner || typeof sbiQr === 'undefined') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy) return;
    busy = true;
    try {
      const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
      if (available) {
        const { barcodes } = await BarcodeScanner.scan({ formats: ['QR_CODE'], autoZoom: true });
        const key = sbiQr.keyFor(barcodes[0]?.rawValue);
        if (key) return location.assign('chariot.html?id=' + encodeURIComponent(key));
      }
    } catch (error) {
      if (/cancel/i.test(error.message)) return;
    } finally {
      busy = false;
    }
    // Invoke the existing handler directly, avoiding a second native request.
    button.onclick?.();
  }, true);

  window.addEventListener('pagehide', () => {
    document.querySelectorAll('video').forEach(v => v.srcObject?.getTracks().forEach(t => t.stop()));
  });

  if (!SbiDocuments) return;
  window.print = () => SbiDocuments.print().catch(() => alert('Impression indisponible.'));
  // WebView cannot download blob: URLs. Read the blob before the page revokes its URL.
  const dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  const click = HTMLAnchorElement.prototype.click;
  const handled = new WeakSet();
  function save(link) {
    if (!link.hasAttribute('download') || !['blob:', 'data:'].includes(link.protocol)) return false;
    if (handled.has(link)) return true;
    handled.add(link);
    fetch(link.href).then(r => r.blob()).then(blob => {
      if (blob.size > 24 * 1024 * 1024) throw Error('size');
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }).then(data => SbiDocuments.save({ name: link.download, data }))
      .catch(() => alert('Export impossible. Utilisez la version web pour les fichiers volumineux.'))
      .finally(() => handled.delete(link));
    return true;
  }
  HTMLAnchorElement.prototype.click = function() {
    if (!save(this)) return click.call(this);
  };
  HTMLAnchorElement.prototype.dispatchEvent = function(event) {
    if (event.type === 'click' && save(this)) return false;
    return dispatch.call(this, event);
  };
})();
