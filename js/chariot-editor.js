// One form for both layouts. Keep the user's expanded panels across rotations.
const refreshChariotEditor = (() => {
  const form = document.getElementById('chariotForm');
  const mobile = matchMedia('(max-width: 800px)');
  const panels = form.querySelectorAll('.ce-layout > details');
  const expanded = new Set([form.querySelector('.ce-identity')]);

  function layout() {
    for (const panel of panels) {
      panel.open = !mobile.matches || expanded.has(panel) || panel.contains(document.activeElement);
      panel.querySelector('summary').tabIndex = mobile.matches ? 0 : -1;
    }
  }
  for (const panel of panels) {
    panel.querySelector('summary').addEventListener('click', event => {
      if (!mobile.matches) event.preventDefault();
    });
    panel.addEventListener('toggle', () => {
      if (!mobile.matches) return;
      if (panel.open) expanded.add(panel);
      else expanded.delete(panel);
    });
  }
  mobile.addEventListener('change', layout);
  layout();

  const field = name => form.elements.namedItem(name);
  function refresh() {
    const specs = ['capacity', 'engine', 'mast_type', 'lifting_height']
      .map(field).filter(el => el.closest('.field').style.display !== 'none')
      .map(el => el.value).filter(Boolean);
    const count = form.querySelectorAll('[name="extra_options"]:checked').length;
    form.querySelector('.ce-spec .ce-hint').textContent = specs.join(' · ');
    form.querySelector('.ce-options .ce-hint').textContent = count || '';
    form.querySelector('.ce-assign .ce-hint').textContent = field('status_display').value;
  }
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  form.addEventListener('invalid', event => {
    const panel = event.target.closest('details');
    if (panel) panel.open = true;
  }, true);
  new MutationObserver(refresh).observe(form.querySelector('.sbi-extra-options-grid'), {childList:true});

  // Launch the existing OCR / spreadsheet flow directly from the heading.
  const card = document.getElementById('sbiBulkImportCard');
  const panel = document.getElementById('sbiBulkPanel');
  const toggle = document.getElementById('sbiBulkToggle');
  for (const button of document.querySelectorAll('.ce-tools button')) {
    button.addEventListener('click', () => {
      card.hidden = false;
      if (panel.hidden) toggle.click();
      document.getElementById(button.dataset.picker).click();
    });
  }
  toggle.addEventListener('click', () => queueMicrotask(() => {card.hidden = panel.hidden;}));
  return refresh;
})();

// Account for the bottom toolbar, including the device's safe-area inset.
document.addEventListener('DOMContentLoaded', () => {
  const nav = document.querySelector('.ip-mobile');
  if (nav && window.ResizeObserver) {
    const observer = new ResizeObserver(() => {
      document.getElementById('chariotForm').style.setProperty('--ce-nav-height', nav.offsetHeight + 'px');
    });
    observer.observe(nav, {box:'border-box'});
  }
});
