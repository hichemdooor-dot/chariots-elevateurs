// SBI dropdowns. Keep the actual controls in their original forms so existing
// validation, draft recovery, dependent options and programmatic updates still work.
(() => {
  'use strict';
  if (!window.HTMLDialogElement?.prototype.showModal) return;
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const emit = field => {
    field.dispatchEvent(new Event('input', {bubbles:true}));
    field.dispatchEvent(new Event('change', {bubbles:true}));
  };
  const make = (tag, name, text) => {
    const el = document.createElement(tag);
    el.className = name;
    if (text != null) el.textContent = text;
    return el;
  };
  function button(name, text) {
    const el = make('button', name, text);
    el.type = 'button';
    return el;
  }

  function titleFor(field) {
    const label = field.labels?.[0] || field.parentElement.querySelector(':scope > label:only-of-type');
    const caption = label?.cloneNode(true);
    caption?.querySelectorAll('select, input, button, svg, small').forEach(node => node.remove());
    const explicit = field.getAttribute('aria-label') || caption?.textContent.trim() ||
      field.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ');
    if (explicit) return explicit.replace(/\s*\*$/, '').trim();
    const cell = field.closest('td');
    const header = cell?.closest('table')?.tHead?.rows[0]?.cells[cell.cellIndex]?.textContent.trim();
    if (header) return header;
    const first = field.options[0]?.label || '';
    if (first.includes(':')) return first.split(':')[0].trim();
    if (field.matches('[data-inv-status]')) return 'Statut';
    if (field.matches('[data-destination-qr],[data-group-destination]')) return 'Showroom destinataire';
    if (/capacity/i.test(field.id)) return 'Capacité';
    if (/role/i.test(field.id)) return 'Rôle';
    if (field.id === 'qrSelect') return 'Chariot';
    return field.title || (!field.options[0]?.value && first) || 'Sélectionner';
  }

  function choicesFor(field) {
    const rows = [];
    for (const option of field.options) {
      const group = option.closest('optgroup');
      if (option.hidden || group?.hidden || option.style.display === 'none' || group?.style.display === 'none') continue;
      const label = option.label.trim() || '—';
      const match = label.match(/^(\d+(?:[.,]\d+)?)\s*T(\s*\(TT\))?$/i);
      rows.push({option, group, label:match ? match[1] + ' T' + (match[2] || '') : label,
        tons:match ? Number(match[1].replace(',', '.')) : null,
        disabled:option.disabled || !!group?.disabled});
    }
    // Sort tonnages only. Keep filters such as “Toutes” and manual-entry actions.
    const weights = rows.filter(row => row.tons !== null && !row.group);
    if (weights.length > 1) {
      weights.sort((a,b) => a.tons - b.tons);
      let index = 0;
      return rows.map(row => row.tons !== null && !row.group ? weights[index++] : row);
    }
    return rows;
  }

  function openPicker(field) {
    if (!field.isConnected || field.matches(':disabled') || document.querySelector('dialog.sbi-picker[open]')) return;
    field.focus({preventScroll:true});
    if (!field.isConnected || field.matches(':disabled')) return;
    const dialog = make('dialog','sbi-picker');
    dialog.setAttribute('data-no-draft','');
    dialog.setAttribute('aria-labelledby','sbi-picker-title');
    dialog.innerHTML = `
      <div class="sp-panel">
        <div class="sp-head">
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
            <path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>
          </svg>
          <h2 id="sbi-picker-title"></h2>
          <button type="button" class="sp-close" aria-label="Fermer">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </div>
        <input class="sp-search" type="search" autocomplete="off" aria-label="Rechercher dans la liste" placeholder="Rechercher…" hidden>
        <div class="sp-options"></div>
      </div>`;
    const search = dialog.querySelector('input');
    const options = dialog.querySelector('.sp-options');
    const close = dialog.querySelector('.sp-close');
    const title = titleFor(field);
    dialog.querySelector('h2').textContent = title;
    const rows = choicesFor(field);
    if (rows.some(row => row.tons !== null) || /capacit/i.test(title)) {
      dialog.querySelector('.sp-head svg').innerHTML = '<circle cx="12" cy="5" r="3"/><path d="M6 8h12l3 13H3z"/>';
    }
    const placeholder = rows.find(row => row.option.value === '' && /^(?:—\s*)?(?:choisir|sélectionner|selectionner)(?:[ .…—]|$)/i.test(row.label));
    const choices = rows.filter(row => row !== placeholder);
    const compact = choices.every(row => row.label.length <= 15);
    options.classList.toggle('sp-wide', !compact);
    search.hidden = choices.length <= 12 && (compact || choices.length <= 6);

    function choose(row) {
      const option = row.option;
      dialog.close();
      if (!field.isConnected || field.matches(':disabled') || !field.contains(option) ||
          option.matches(':disabled') || option.hidden || option.selected) return;
      field.selectedIndex = option.index;
      emit(field);
    }
    function render() {
      const term = normalize(search.value.trim());
      const matches = choices.filter(row => !term || normalize(row.label + ' ' + (row.group?.label || '')).includes(term));
      const fragment = document.createDocumentFragment();
      let group = null;
      for (const row of matches) {
        if (row.group && group !== row.group) {
          fragment.append(make('div','sp-group',row.group.label));
        }
        group = row.group;
        const choice = button('sp-choice',row.label);
        choice.disabled = row.disabled;
        choice.setAttribute('aria-pressed',String(row.option.selected));
        choice.onclick = () => choose(row);
        fragment.append(choice);
      }
      if (!matches.length) {
        const status = make('div','sp-empty',term ? 'Aucun résultat' : 'Aucune option disponible');
        status.setAttribute('role','status');
        fragment.append(status);
      }
      if (!term && placeholder && !placeholder.disabled && field.value && choices.length) {
        const clear = button('sp-clear','Effacer la sélection');
        clear.onclick = () => choose(placeholder);
        fragment.append(clear);
      }
      options.replaceChildren(fragment);
      options.scrollTop = 0;
    }

    search.oninput = render;
    close.onclick = () => dialog.close();
    dialog.onclick = event => {
      if (event.target === dialog) dialog.close();
      event.stopPropagation();
    };
    dialog.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        dialog.close();
        return;
      }
      if (event.target === search && event.key === 'Enter') {
        event.preventDefault();
        options.querySelector('.sp-choice:enabled')?.click();
        return;
      }
      if (event.target === search && event.key !== 'ArrowDown') return;
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
      const items = Array.from(options.querySelectorAll('button:enabled'));
      const index = items.indexOf(event.target);
      const step = compact ? 2 : 1;
      const next = {ArrowLeft:index-1,ArrowRight:index+1,ArrowDown:index<0?0:index+step,
        ArrowUp:index-step,Home:0,End:items.length-1}[event.key];
      if (typeof next !== 'number' || !items.length) return;
      event.preventDefault();
      if (next < 0 && !search.hidden) search.focus();
      else items[Math.max(0,Math.min(next,items.length-1))].focus();
    };
    // Close an outdated list if a background refresh replaces its options.
    const observer = new MutationObserver(() => dialog.close());
    observer.observe(field,{childList:true,subtree:true,attributeFilter:['disabled','hidden','value','label']});
    dialog.onclose = () => { observer.disconnect(); dialog.remove(); };
    render();
    const initial = options.querySelector('[aria-pressed=true]:enabled') || options.querySelector('button:enabled') || close;
    initial.autofocus = true;
    document.body.append(dialog);
    dialog.showModal();
    initial.scrollIntoView({block:'nearest'});
  }

  // Delegate to the document so controls created in imports, dialogs and rows
  // work immediately. Keep listboxes and disabled controls native.
  function dropdown(event) {
    const field = event.target;
    return !event.defaultPrevented && field instanceof HTMLSelectElement &&
      !field.multiple && field.size <= 1 && !field.matches(':disabled') && field;
  }
  document.addEventListener('mousedown', event => {
    if (event.button === 0 && dropdown(event)) event.preventDefault();
  }, true);
  document.addEventListener('click', event => {
    const field = dropdown(event);
    if (!field || event.button !== 0) return;
    event.preventDefault();
    openPicker(field);
  }, true);
  document.addEventListener('keydown', event => {
    const field = dropdown(event);
    if (!field || !['Enter',' ','F4','ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    openPicker(field);
  }, true);

  // Android can open the system menu on tap before click. Cancel only a tap,
  // leaving drags, multi-touch, long presses and pull-to-refresh untouched.
  let tap;
  document.addEventListener('touchstart', event => {
    const field = dropdown(event);
    const point = event.touches[0];
    tap = field && event.touches.length === 1 ? {field,x:point.clientX,y:point.clientY,time:event.timeStamp} : null;
  }, {capture:true,passive:true});
  document.addEventListener('touchmove', event => {
    if (!tap) return;
    const point = event.touches[0];
    if (event.touches.length !== 1 || Math.hypot(point.clientX-tap.x,point.clientY-tap.y)>10) tap = null;
  }, {capture:true,passive:true});
  document.addEventListener('touchcancel', () => { tap = null; }, true);
  document.addEventListener('touchend', event => {
    const start = tap;
    tap = null;
    if (!start || !event.cancelable || start.field !== dropdown(event) || event.timeStamp-start.time>600) return;
    event.preventDefault();
    openPicker(start.field);
  }, {capture:true,passive:false});

  // Agenda chassis and delivery client names use editable datalists. Keep
  // free typing and the original value (a QR ID can differ from its caption).
  document.addEventListener('focus', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.readOnly || !input.list) return;
    const source = input.list;
    const popup = make('div','sbi-suggestions');
    popup.id = 'sbi-suggestions';
    popup.setAttribute('role','listbox');
    popup.setAttribute('aria-label',input.getAttribute('aria-label') || input.placeholder || 'Suggestions');
    const original = new Map(['list','role','aria-controls','aria-expanded','aria-autocomplete','aria-activedescendant']
      .map(key => [key,input.getAttribute(key)]));
    input.removeAttribute('list');
    input.setAttribute('role','combobox');
    input.setAttribute('aria-controls',popup.id);
    input.setAttribute('aria-autocomplete','list');
    document.body.append(popup);
    const listeners = new AbortController();
    // Agenda rerenders can remove the focused row without firing blur.
    const removal = new MutationObserver(() => { if (!input.isConnected) dispose(); });
    removal.observe(input.closest('table')?.parentElement || input.parentElement, {childList:true,subtree:true});
    const signal = listeners.signal;
    let active = -1;

    function position() {
      if (!input.isConnected) return dispose();
      if (popup.hidden) return;
      const rect = input.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop || 0;
      const bottom = top + (viewport?.height || innerHeight);
      const width = Math.min(420,innerWidth - 20,Math.max(rect.width,310));
      const above = rect.top - top;
      const below = bottom - rect.bottom;
      if (above < 0 || below < 0) return hide();
      const flip = below < 170 && above > below;
      popup.style.width = width + 'px';
      popup.style.left = Math.max(10,Math.min(rect.left,innerWidth - width - 10)) + 'px';
      popup.style.maxHeight = Math.min(300,Math.max(70,(flip ? above : below) - 14)) + 'px';
      popup.style.top = (flip ? rect.top - popup.offsetHeight - 6 : rect.bottom + 6) + 'px';
    }
    function hide() {
      popup.hidden = true;
      input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    }
    function renderSuggestions() {
      hide();
      popup.replaceChildren();
      const term = normalize(input.value.trim());
      for (const option of source.options) {
        if (option.disabled || option.hidden || !option.value ||
            !normalize(option.value + ' ' + option.label).includes(term)) continue;
        const item = button('sp-suggestion',option.value);
        if (option.label && option.label !== option.value) item.append(make('small','',option.label));
        item.tabIndex = -1;
        item.id = popup.id + '-' + popup.childElementCount;
        item.setAttribute('role','option');
        item.onclick = () => {
          if (input.value !== option.value) {
            input.value = option.value;
            emit(input);
          }
          hide();
        };
        popup.append(item);

      }
      if (!popup.childElementCount) return;
      popup.hidden = false;
      popup.scrollTop = 0;
      input.setAttribute('aria-expanded','true');
      position();
    }
    function dispose() {
      removal.disconnect();
      listeners.abort();
      popup.remove();
      for (const [key,value] of original) {
        if (value == null) input.removeAttribute(key);
        else input.setAttribute(key,value);
      }
    }
    popup.onmousedown = e => e.preventDefault();
    input.addEventListener('blur', dispose, {signal});
    input.addEventListener('input', renderSuggestions, {signal});
    input.addEventListener('click', renderSuggestions, {signal});
    input.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (popup.hidden && e.key === 'ArrowDown') renderSuggestions();
      if (popup.hidden) return;
      if (e.key === 'Escape' || (e.key === 'Enter' && active >= 0)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter') popup.children[active].click();
        else hide();
        return;
      }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      popup.children[active]?.setAttribute('aria-selected','false');
      active = Math.max(0,Math.min(popup.childElementCount-1,active+(e.key === 'ArrowDown'?1:-1)));
      const item = popup.children[active];
      item.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',item.id);
      item.scrollIntoView({block:'nearest'});
    }, {signal});
    window.addEventListener('resize',position,{signal});
    window.visualViewport?.addEventListener('resize',position,{signal});
    document.addEventListener('scroll',e => { if (e.target !== popup) position(); },{capture:true,passive:true,signal});
    renderSuggestions();
  }, true);
})();
