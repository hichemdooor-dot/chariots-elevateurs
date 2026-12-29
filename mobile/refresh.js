(function installAndroidRefresh() {
  if (window.self !== window.top || window.__sbiAndroidRefresh) return;
  window.__sbiAndroidRefresh = true;
  let start, indicator, edited = false;
  const threshold = 90;
  const options = {capture: true, passive: true};
  const dirty=new Set();
  function protect({target:el}){
    if(!el||el.type==='search'||el.matches?.('[data-select-plan],#deliveryPlanDateFrom,#deliveryPlanDateTo')||
       el.closest?.('nav,header,[role="search"],.sbi-global-searchbar,.sm-search,.sbi-draft-ui')||
       /filter|filtre|recherche|search/i.test(el.id||'')&&el.id!=='destinationSearch')return;
    dirty.add(el.form?.id||el.closest?.('#sbiReadinessModal')?.id||location.pathname.split('/').pop());
    edited=true;
  }
  document.addEventListener('input',protect,options);
  document.addEventListener('change',protect,options);
  window.addEventListener('sbi-saved',e=>{dirty.delete(e.detail);edited=dirty.size>0});

  function reset() {
    start = null;
    indicator?.remove();
    indicator = null;
  }

  document.addEventListener('touchstart', event => {
    reset();
    if (event.touches.length !== 1 || window.scrollY > 0 ||
        window.visualViewport?.scale > 1 || navigator.onLine === false) return;
    for (const el of event.composedPath()) {
      if (el.scrollTop > 0 || el.isContentEditable ||
          el.matches?.('input,textarea,select,button,a,canvas,video,dialog,[role="dialog"],[draggable="true"]')) return;
    }
    const {clientX:x, clientY:y} = event.touches[0];
    if (x > 28 && x < innerWidth - 28) start = {x, y, ready:false};
  }, options);

  document.addEventListener('touchmove', event => {
    if (!start) return;
    if (event.touches.length !== 1 || window.scrollY > 0) return reset();
    const touch = event.touches[0];
    const dy = touch.clientY - start.y;
    const dx = Math.abs(touch.clientX - start.x);
    if (dy === 0 && dx === 0 && !indicator) return;
    if (dy <= 0 || dx > dy * 0.65 || !event.cancelable) return reset();
    event.preventDefault();
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.style.cssText = 'position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483647;background:#16334b;color:white;border-radius:24px;padding:10px 16px;white-space:nowrap;font:600 14px sans-serif;pointer-events:none';
      document.body.appendChild(indicator);
    }
    start.ready = dy >= threshold;
    indicator.textContent = start.ready ? '↻ Relâchez pour actualiser' : '↓ Tirez pour actualiser';
  }, {capture:true, passive:false});

  document.addEventListener('touchcancel', reset, options);
  document.addEventListener('touchend', event => {
    const reload = start?.ready && !event.touches.length && window.scrollY <= 0;
    reset();
    if (reload && navigator.onLine !== false &&
        (!edited || window.confirm('Actualiser la page ? Les modifications non enregistrées seront perdues.'))) {
      window.location.reload();
    }
  }, options);
})();
