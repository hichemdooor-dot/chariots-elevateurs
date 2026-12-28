(function () {
  "use strict";
  if (window.__SBI_PWA_BOOTED) return;
  window.__SBI_PWA_BOOTED = true;

  const head = document.head || document.getElementsByTagName("head")[0];
  if (head && !document.querySelector('link[rel="manifest"]')) {
    const manifest = document.createElement("link");
    manifest.rel = "manifest";
    manifest.href = new URL("./manifest.webmanifest", document.baseURI).href;
    head.appendChild(manifest);
  }
  if (head && !document.querySelector('meta[name="theme-color"]')) {
    const theme = document.createElement("meta");
    theme.name = "theme-color";
    theme.content = "#0b2940";
    head.appendChild(theme);
  }

  // GitHub Pages renders sbi-release.txt on every deployment, including HTML/CSS-only edits.
  // Keep the displayed build tied to this page, even while another build is downloading.
  const workers = navigator.serviceWorker;
  const canUpdate = workers && window.isSecureContext && window.top === window.self;
  const workerURL = new URL("./service-worker.js", document.baseURI);
  const releasePattern = /^\d{10,}-[a-f0-9]{0,64}$/i;
  let controller = workers?.controller;
  let currentRelease = installedRelease();
  let pending = false;
  let edited = false;
  let checking = null;
  let manualBusy = false;
  let lastActivity = Date.now();
  let retry;

  function installedRelease() {
    const value = controller && new URL(controller.scriptURL).searchParams.get("v");
    return releasePattern.test(value) ? value : "";
  }

  // Pages run 2207 was the last unnumbered 4.3 build. Use the same counter
  // for every device, including devices that skipped several deployments.
  const pagesWorkflow = 352413335;
  const versionBase = 2207;
  const versionKey = "sbi-pages-version";
  let patch = null;
  let readingVersion = false;

  function displayVersion(button) {
    const version = patch === null ? "Version 4.3" : "Version 4.3." + patch;
    const label = button.querySelector(".sm-update-label").textContent;
    button.querySelector("small").textContent = version;
    button.title = [label, version, button.nextElementSibling.textContent].filter(Boolean).join(" · ");
  }

  // A version lookup must never block installation, reload the page or
  // overwrite a message from the manual update check.
  async function loadVersion() {
    const release = currentRelease;
    const revision = release.split("-")[1];
    if (patch !== null || readingVersion || !/^[a-f0-9]{40}$/i.test(revision)) return;
    let number;
    try {
      const cached = JSON.parse(localStorage.getItem(versionKey));
      if (cached?.release === release) number = cached.number;
    } catch (_) {}
    if (!Number.isSafeInteger(number) || number < versionBase) {
      if (!navigator.onLine || document.hidden) return;
      readingVersion = true;
      try {
        const url = new URL("https://api.github.com/repos/hichemdooor-dot/chariots-elevateurs/actions/runs");
        url.searchParams.set("head_sha", revision);
        url.searchParams.set("per_page", "10");
        const response = await fetch(url, {
          credentials:"omit", referrerPolicy:"no-referrer", signal:globalThis.AbortSignal?.timeout?.(8000)
        });
        if (!response.ok) return;
        const {workflow_runs} = await response.json();
        const run = workflow_runs.find(item => item.workflow_id === pagesWorkflow
          && item.head_sha === revision && item.conclusion === "success");
        number = run?.run_number;
        if (!Number.isSafeInteger(number) || number < versionBase || release !== currentRelease) return;
        try { localStorage.setItem(versionKey, JSON.stringify({release, number})); } catch (_) {}
      } catch (_) {
        // Keep the series visible and retry on a later update check.
        return;
      } finally {
        readingVersion = false;
      }
    }
    patch = number - versionBase;
    for (const button of document.querySelectorAll(".sm-update")) displayVersion(button);
  }

  function displayStatus(message = "", state = "") {
    let label = "Vérifier les mises à jour";
    if (pending && !edited) label = "Actualiser maintenant";
    if (pending && state !== "error") {
      state = "ok";
      message = edited
        ? "Mise à jour prête. Enregistrez vos modifications puis changez de page."
        : "Mise à jour prête.";
    }
    for (const button of document.querySelectorAll(".sm-update")) {
      button.disabled = manualBusy;
      button.setAttribute("aria-busy", String(manualBusy));
      button.setAttribute("aria-label", label);
      button.querySelector(".sm-update-label").textContent = label;
      const status = button.nextElementSibling;
      status.dataset.state = state;
      status.textContent = message;
      displayVersion(button);
    }
  }

  function inUse() {
    return document.activeElement?.matches("input,textarea,select,[contenteditable]")
      || document.querySelector("dialog[open],#activeInventory:not([hidden]),[aria-busy=true]:not(.sm-update)")
      || Array.from(document.querySelectorAll('[role="dialog"],.modal,.showroom-edit-modal'))
        .some(node => node.getClientRects().length);
  }

  function applyUpdate(immediate = false) {
    clearTimeout(retry);
    if (!pending || edited || document.hidden || !navigator.onLine) return;
    if (inUse() || (!immediate && (Date.now() - lastActivity < 15000 || document.querySelector(".overlay.open")))) {
      if (immediate) displayStatus("Terminez l’opération en cours avant d’actualiser.", "error");
      retry = setTimeout(applyUpdate, 3000);
      return;
    }
    pending = false;
    location.reload();
  }

  function onControllerChange() {
    const next = workers.controller;
    if (!next || next === controller) return;
    // clients.claim() on a first installation is not an upgrade.
    if (controller) pending = true;
    controller = next;
    if (!pending) {
      currentRelease = installedRelease();
      loadVersion();
    }
    displayStatus();
    applyUpdate();
  }

  function waitForActivation(worker) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 45000);
      function finish(success) {
        clearTimeout(timer);
        worker.removeEventListener("statechange", inspect);
        if (success) resolve();
        else reject(new Error("Installation interrompue"));
      }
      function inspect() {
        if (worker.state === "activated") finish(true);
        else if (worker.state === "redundant") finish(false);
      }
      worker.addEventListener("statechange", inspect);
      inspect();
    });
  }

  async function readRelease(manual) {
    const releaseURL = new URL("./sbi-release.txt", document.baseURI);
    if (manual) releaseURL.searchParams.set("check", Date.now());
    const response = await fetch(releaseURL, {cache:"no-store", signal:globalThis.AbortSignal?.timeout?.(15000)});
    const release = response.ok ? (await response.text()).trim() : "";
    const url = new URL(workerURL);
    if (releasePattern.test(release)) {
      // Different CDN edges may briefly serve the previous deployment.
      if (parseInt(installedRelease(), 10) > parseInt(release, 10)) return false;
      url.searchParams.set("v", release);
    } else if (controller) {
      // Keep static previews working without downgrading a versioned registration.
      const registration = await workers.getRegistration();
      await registration?.update();
      return false;
    }
    if (controller?.scriptURL !== url.href) {
      const registration = await workers.register(url, {scope:"./", updateViaCache:"none"});
      const candidate = registration?.installing || registration?.waiting || registration?.active;
      if (candidate && candidate.scriptURL === url.href) await waitForActivation(candidate);
      onControllerChange();
    }
    return !!currentRelease && currentRelease === release;
  }

  // Automatic and manual requests share one network check and one installation.
  function checkForUpdate(manual = false) {
    loadVersion();
    if (document.hidden || !navigator.onLine) return Promise.resolve(false);
    if (!checking) {
      checking = readRelease(manual).catch(error => {
        console.warn("[SBI PWA] Vérification de mise à jour différée", error);
        return false;
      }).finally(() => { checking = null; });
    }
    return checking;
  }

  async function checkManually() {
    if (manualBusy) return;
    if (!canUpdate) return displayStatus("Vérification indisponible dans ce navigateur.", "error");
    if (!navigator.onLine) return displayStatus("Hors ligne. Reconnectez-vous pour vérifier.", "error");
    if (pending && !edited) return applyUpdate(true);
    manualBusy = true;
    displayStatus("Vérification en cours…");
    const current = await checkForUpdate(true);
    manualBusy = false;
    if (pending) displayStatus();
    else if (current) displayStatus("SBI est à jour.", "ok");
    else displayStatus("Vérification impossible. Réessayez.", "error");
  }

  window.SbiUpdates = {check:checkManually};
  // The shell and this script can finish in either order.
  displayStatus();
  if (document.readyState !== "complete") {
    document.addEventListener("DOMContentLoaded", () => displayStatus(), {once:true});
  }

  if (canUpdate) {
    // Never replace a draft after its field loses focus.
    function protectEdit(event) {
      if (!edited && !event.target.closest?.(".sm-search")) {
        edited = true;
        if (pending) displayStatus();
      }
    }
    document.addEventListener("input", protectEdit, true);
    document.addEventListener("change", protectEdit, true);
    for (const name of ["pointerdown", "keydown", "scroll", "submit"]) {
      document.addEventListener(name, () => { lastActivity = Date.now(); }, { capture: true, passive: true });
    }
    workers.addEventListener("controllerchange", onControllerChange);
    function resume() {
      onControllerChange();
      applyUpdate();
      checkForUpdate();
    }
    if (document.readyState === "complete") checkForUpdate();
    else {
      // Show the cached version without waiting for images or other page assets.
      loadVersion();
      window.addEventListener("load", () => checkForUpdate(), { once: true });
    }
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", event => { if (event.persisted) resume(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) resume(); });
    setInterval(checkForUpdate, 5 * 60 * 1000);
  }

  let installPrompt = null;
  let modal = null;
  const SEEN_KEY = "sbi-install-announcement-seen-v1";
  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || !!window.navigator.standalone;
  }

  // The manifest is only a hint on some Android browsers. Try the Screen
  // Orientation API while SBI is running as an installed standalone app.
  function lockPortrait() {
    if (!isStandalone() || !screen.orientation || typeof screen.orientation.lock !== "function") return;
    screen.orientation.lock("portrait").catch(error => {
      console.info("[SBI PWA] Portrait lock not available in this browser/context:", error);
    });
  }
  lockPortrait();
  window.addEventListener("pageshow", lockPortrait);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") lockPortrait();
  });
  function rememberSeen(frequency) {
    try {
      const value = frequency === "once" ? "once" : new Date().toISOString().slice(0, 10);
      localStorage.setItem(SEEN_KEY, value);
    } catch (_) {}
  }
  function wasSeen(frequency) {
    if (frequency === "always") return false;
    try {
      const value = localStorage.getItem(SEEN_KEY);
      if (!value) return false;
      return frequency === "once" ? value === "once" : value === new Date().toISOString().slice(0, 10);
    } catch (_) { return false; }
  }
  function closeModal(frequency) {
    if (frequency) rememberSeen(frequency);
    if (modal) modal.remove();
    modal = null;
  }
  function installInstructions() {
    const ua = navigator.userAgent || "";
    if (/iphone|ipad|ipod/i.test(ua)) return [
      "Ouvrez SBI dans Safari.",
      "Appuyez sur Partager (□↑).",
      "Choisissez « Sur l’écran d’accueil », puis « Ajouter »."
    ];
    if (/android/i.test(ua)) return [
      "Ouvrez le menu Chrome (⋮).",
      "Appuyez sur « Installer l’application » ou « Ajouter à l’écran d’accueil ».",
      "Confirmez, puis ouvrez SBI depuis votre écran d’accueil."
    ];
    return [
      "Ouvrez le menu de Chrome ou Edge (⋮).",
      "Choisissez « Installer SBI » ou « Installer cette application ».",
      "Confirmez pour ajouter SBI à votre ordinateur."
    ];
  }
  function showAnnouncement(config) {
    if (modal || isStandalone() || wasSeen(config.frequency)) return;
    const overlay = document.createElement("div");
    overlay.className = "sbi-install-overlay";
    overlay.setAttribute("role", "presentation");
    const dialog = document.createElement("section");
    dialog.className = "sbi-install-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "sbi-install-title");
    const close = document.createElement("button");
    close.className = "sbi-install-close";
    close.type = "button";
    close.setAttribute("aria-label", "Fermer");
    close.textContent = "×";
    close.addEventListener("click", () => closeModal(config.frequency));
    const mark = document.createElement("div");
    mark.className = "sbi-install-mark";
    mark.textContent = "SBI";
    const title = document.createElement("h2");
    title.id = "sbi-install-title";
    title.textContent = config.title;
    const message = document.createElement("p");
    message.textContent = config.message;
    const stepsTitle = document.createElement("h3");
    stepsTitle.textContent = "Comment installer ?";
    const steps = document.createElement("ol");
    installInstructions().forEach(item => {
      const li = document.createElement("li");
      li.textContent = item;
      steps.appendChild(li);
    });
    const note = document.createElement("p");
    note.className = "sbi-install-note";
    note.textContent = "L’installation est gratuite. SBI continuera à utiliser Internet pour accéder au stock et aux données.";
    const action = document.createElement("button");
    action.className = "sbi-install-action";
    action.type = "button";
    action.textContent = installPrompt ? "Installer maintenant" : "Compris";
    action.addEventListener("click", async () => {
      if (installPrompt) {
        const promptEvent = installPrompt;
        installPrompt = null;
        try {
          await promptEvent.prompt();
          await promptEvent.userChoice;
        } catch (error) {
          console.warn("[SBI PWA] Install prompt unavailable:", error);
        }
      }
      closeModal(config.frequency);
    });
    dialog.append(close, mark, title, message, stepsTitle, steps, note, action);
    overlay.appendChild(dialog);
    overlay.addEventListener("click", event => {
      if (event.target === overlay) closeModal(config.frequency);
    });
    const style = document.createElement("style");
    style.textContent = ".sbi-install-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(4,17,29,.72);box-sizing:border-box}.sbi-install-dialog{position:relative;width:min(100%,440px);max-height:calc(100dvh - 32px);overflow:auto;box-sizing:border-box;padding:25px 22px 20px;border-radius:20px;background:#fff;color:#162b3b;box-shadow:0 24px 70px rgba(0,0,0,.32);font:15px/1.5 Arial,sans-serif}.sbi-install-close{position:absolute;right:13px;top:10px;border:0;background:transparent;color:#5b6a76;font-size:29px;line-height:1;cursor:pointer}.sbi-install-mark{display:grid;place-items:center;width:54px;height:54px;border-radius:15px;background:#0b2940;color:#f5a623;font-weight:900;font-size:20px;letter-spacing:1px}.sbi-install-dialog h2{margin:16px 34px 8px 0;font-size:23px;line-height:1.2;color:#0b2940}.sbi-install-dialog p{margin:8px 0 15px;color:#435565}.sbi-install-dialog h3{margin:17px 0 8px;font-size:16px;color:#0b2940}.sbi-install-dialog ol{margin:0;padding-left:22px}.sbi-install-dialog li{padding:3px 0;color:#263d4e}.sbi-install-note{margin-top:15px!important;padding:10px 12px;border-radius:10px;background:#eef3f6;font-size:12px!important}.sbi-install-action{display:block;width:100%;margin-top:17px;padding:13px 16px;border:0;border-radius:11px;background:#f5a623;color:#0b2940;font-size:15px;font-weight:800;cursor:pointer}@media(max-width:420px){.sbi-install-dialog{padding:22px 18px 17px}.sbi-install-dialog h2{font-size:21px}}";
    if (!document.getElementById("sbi-install-announcement-style")) {
      style.id = "sbi-install-announcement-style";
      head.appendChild(style);
    }
    document.body.appendChild(overlay);
    modal = overlay;
  }
  async function loadAnnouncement(attempt) {
    if (isStandalone()) return;
    if (typeof supabaseClient === "undefined") {
      if (attempt < 20) window.setTimeout(() => loadAnnouncement(attempt + 1), 400);
      return;
    }
    try {
      const { data, error } = await supabaseClient
        .from("sbi_app_install_announcement")
        .select("enabled,title,message,frequency")
        .eq("id", "global")
        .maybeSingle();
      if (error) throw error;
      if (data && data.enabled) showAnnouncement({
        title: String(data.title || "Installez SBI sur votre téléphone !"),
        message: String(data.message || "Accédez à SBI directement depuis votre écran d’accueil."),
        frequency: ["always", "daily", "once"].includes(data.frequency) ? data.frequency : "daily"
      });
    } catch (error) {
      console.warn("[SBI PWA] Announcement settings unavailable:", error);
    }
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    if (modal) {
      const button = modal.querySelector(".sbi-install-action");
      if (button) button.textContent = "Installer maintenant";
    }
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    closeModal();
    console.info("[SBI PWA] Application installed.");
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => loadAnnouncement(0), { once: true });
  } else {
    loadAnnouncement(0);
  }
})();

// Android WebView has no browser pull-to-refresh control.
(function installAndroidRefresh() {
  if (!/Android/i.test(navigator.userAgent) || !/\bwv\b/i.test(navigator.userAgent)
      || window.self !== window.top || window.__sbiAndroidRefresh) return;
  window.__sbiAndroidRefresh = true;
  let start, indicator, edited = false;
  const threshold = 90;
  const options = {capture: true, passive: true};
  document.addEventListener('input', () => { edited = true; }, options);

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
    if (Math.max(dx, Math.abs(dy)) < 8 && !indicator) return;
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
