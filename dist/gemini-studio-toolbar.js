(async () => {
  let host, list, detachDock, sites = [];
  const marked = () => location.hash === '#glasstab-studio' && studioSites.atOrigin(studioSites.builtIns, location.origin);
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function control(tag, name, symbol) {
    const node = element(tag);
    const icon = element('span', symbol, 'icon');
    icon.setAttribute('aria-hidden', 'true');
    node.append(icon, element('span', name, 'label'));
    node.title = name;
    if (tag === 'button') node.type = 'button';
    return node;
  }
  function renderSites() {
    const links = [...studioSites.builtIns, ...sites].map(({ name, url, mark }) => {
      const link = control('a', name, mark || Array.from(name)[0].toUpperCase());
      link.href = mark ? url + '#glasstab-studio' : url;
      if (new URL(url).origin === location.origin) link.setAttribute('aria-current', 'location');
      return link;
    });
    list.replaceChildren(...links);
  }
  function enableDockMovement(handle, form) {
    const dock = host;
    const key = 'studioDockPosition';
    const clamp = (value, max) => Math.max(0, Math.min(value, max));
    let position, drag, moved = false;
    const bounds = () => ({
      x: Math.max(0, window.innerWidth - dock.offsetWidth),
      y: Math.max(0, window.innerHeight - dock.offsetHeight),
    });
    function layout() {
      if (position) {
        const max = bounds();
        Object.assign(dock.style, { left: position.x * max.x + 'px', top: position.y * max.y + 'px', transform: 'none' });
      }
      if (form.hidden) return;
      const rect = dock.getBoundingClientRect();
      const width = form.offsetWidth, height = form.offsetHeight;
      const left = rect.right + 6 + width <= innerWidth ? rect.right + 6 : rect.left - width - 6;
      form.style.left = clamp(left, innerWidth - width) - rect.left + 'px';
      form.style.top = clamp(rect.top + (rect.height - height) / 2, innerHeight - height) - rect.top + 'px';
    }
    function move(x, y) {
      const max = bounds();
      moved = true;
      position = { x: max.x ? clamp(x, max.x) / max.x : 0, y: max.y ? clamp(y, max.y) / max.y : 0 };
      layout();
    }
    function persist() {
      chrome.storage.local.set({ [key]: position }).catch(() => {});
    }
    chrome.storage.local.get(key).then(data => {
      const stored = data[key];
      if (!moved && !drag && dock.isConnected && Number.isFinite(stored?.x) && Number.isFinite(stored?.y)) {
        position = { x: clamp(stored.x, 1), y: clamp(stored.y, 1) };
        layout();
      }
    }).catch(() => {});
    function startDrag(event) {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      handle.focus({ preventScroll: true });
      const rect = dock.getBoundingClientRect();
      drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
      handle.setPointerCapture(event.pointerId);
      window.addEventListener('pointermove', moveDrag, true);
      window.addEventListener('pointerup', endDrag, true);
      window.addEventListener('pointercancel', endDrag, true);
    }
    function moveDrag(event) {
      if (drag?.id === event.pointerId) move(event.clientX - drag.dx, event.clientY - drag.dy);
    }
    function endDrag(event) {
      if (event && drag?.id !== event.pointerId) return;
      drag = null;
      window.removeEventListener('pointermove', moveDrag, true);
      window.removeEventListener('pointerup', endDrag, true);
      window.removeEventListener('pointercancel', endDrag, true);
      if (position && moved) persist();
    }
    handle.addEventListener('pointerdown', startDrag);
    handle.addEventListener('lostpointercapture', endDrag);
    handle.onkeydown = event => {
      const step = event.shiftKey ? 48 : 12;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = dock.getBoundingClientRect();
      move(rect.left + delta[0], rect.top + delta[1]);
      persist();
    };
    const observer = new ResizeObserver(layout);
    observer.observe(dock);
    observer.observe(form);
    window.addEventListener('resize', layout);
    return () => { if (drag) endDrag(); observer.disconnect(); window.removeEventListener('resize', layout); };
  }
  function showToolbar() {
    if (host?.isConnected) return;
    host = element('div');
    host.id = 'glasstab-studio-toolbar';
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial; position: fixed; top: 50%; left: max(6px, env(safe-area-inset-left));
        transform: translateY(-50%); z-index: 2147483647; color-scheme: dark; }
      * { box-sizing: border-box; }
      nav, form { font: 500 13px/1.4 system-ui, sans-serif; color: #eaf2fa; background: #131c26;
        border: 1px solid #455566; border-radius: 16px; box-shadow: 0 6px 24px #0004; }
      nav { width: 74px; padding: 5px; display: grid; gap: 4px; max-height: 92dvh; overflow-y: auto;
        scrollbar-width: thin; }
      .sites { display: grid; gap: 2px; }
      a, button { font: inherit; color: inherit; cursor: pointer; }
      nav a, nav button { display: grid; justify-items: center; align-content: center; gap: 2px;
        width: 100%; min-height: 44px; padding: 5px 2px; text-decoration: none; text-align: center;
        border: 0; border-radius: 10px; background: transparent; }
      .icon { font-size: 18px; font-weight: 700; line-height: 1; color: #bcddf0; }
      .label { font-size: 10px; line-height: 1.25; font-weight: 600; overflow-wrap: anywhere; max-width: 100%; }
      [aria-current] { background: #243d50; box-shadow: inset 2px 0 #90d8ff; }
      nav a:hover, nav button:hover { background: #304453; }
      nav .grip { min-height: 24px; cursor: grab; touch-action: none; user-select: none; }
      .grip::before { content: ''; width: 23px; height: 10px; background:
        radial-gradient(circle, #a7bac9 1.3px, transparent 1.7px) 0 0 / 6px 5px; }
      nav .grip:active { cursor: grabbing; }
      .home { border-top: 1px solid #384653; padding-top: 4px; }
      :focus-visible { outline: 2px solid #91ddff; outline-offset: -2px; }
      form { position: absolute; left: calc(100% + 6px); top: 0;
        width: min(248px, calc(100vw - 98px)); max-height: 92dvh; overflow: auto; padding: 14px; }
      form[hidden] { display: none; }
      h2 { font: 650 16px/1.2 system-ui, sans-serif; margin: 0 0 12px; }
      label { display: grid; gap: 4px; margin-top: 8px; }
      input { font: inherit; width: 100%; color: inherit; border: 1px solid #516372;
        border-radius: 6px; background: #0d151d; padding: 7px; }
      .actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
      .actions button { border: 0; border-radius: 7px; padding: 6px 10px; background: #2c3c49; }
      .actions [type=submit] { background: #b6e5ff; color: #102735; font-weight: 650; }
      [role=alert] { color: #ffc2bd; margin-top: 8px; }
      [role=alert]:empty { display: none; }
    `);
    root.adoptedStyleSheets = [sheet];
    const nav = element('nav');
    nav.setAttribute('aria-label', 'GlassTab AI Studio');
    list = element('div', '', 'sites');
    renderSites();
    const add = control('button', 'Add AI', '+');
    const grip = element('button', '', 'grip');
    grip.type = 'button';
    grip.setAttribute('aria-label', 'Move AI dock');
    grip.title = 'Drag to move, or use the arrow keys';
    const home = element('div', '', 'home');
    const back = control('a', 'Dashboard', '⌂');
    back.setAttribute('aria-label', 'Back to dashboard');
    back.href = chrome.runtime.getURL('studio-return.html');
    home.append(back);
    nav.append(grip, list, add, home);

    const form = element('form');
    form.id = 'add-site';
    form.hidden = true;
    add.setAttribute('aria-controls', form.id);
    add.setAttribute('aria-expanded', 'false');
    const heading = element('h2', 'Add an AI site');
    function field(label, type, placeholder) {
      const wrap = element('label', label);
      const input = element('input');
      Object.assign(input, { type, placeholder, required: true });
      wrap.append(input);
      form.append(wrap);
      return input;
    }
    form.append(heading);
    const name = field('Name', 'text', 'Perplexity');
    name.maxLength = 48;
    const url = field('Website', 'url', 'https://www.perplexity.ai');
    const error = element('div');
    error.setAttribute('role', 'alert');
    const actions = element('div', '', 'actions');
    const cancel = element('button', 'Cancel');
    cancel.type = 'button';
    const save = element('button', 'Save');
    save.type = 'submit';
    actions.append(cancel, save);
    form.append(error, actions);
    function toggle(open) {
      form.hidden = !open;
      add.setAttribute('aria-expanded', String(open));
      error.textContent = '';
      (open ? name : add).focus();
    }
    add.onclick = () => toggle(form.hidden);
    cancel.onclick = () => toggle(false);
    form.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); toggle(false); }
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      const result = await chrome.runtime.sendMessage({ type: 'STUDIO_ADD_SITE', name: name.value, url: url.value.trim() }).catch(() => null);
      save.disabled = false;
      if (!result?.ok) {
        error.textContent = result?.error || 'Could not save the site. Reload GlassTab and try again.';
        return;
      }
      form.reset();
      toggle(false);
    };
    root.append(nav, form);
    document.documentElement.append(host);
    detachDock = enableDockMovement(grip, form);
  }
  async function syncToolbar() {
    if (marked()) showToolbar();
    const session = await chrome.runtime.sendMessage({ type: 'GEMINI_STUDIO_CHECK' }).catch(() => null);
    if (session?.ok || marked()) {
      showToolbar();
      if (session?.ok && marked()) history.replaceState(history.state, '', location.pathname + location.search);
      sites = await studioSites.saved();
      renderSites();
    } else {
      detachDock?.();
      host?.remove();
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[studioSites.storageKey] && host?.isConnected) {
      sites = changes[studioSites.storageKey].newValue || [];
      renderSites();
    }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) syncToolbar(); });
  window.addEventListener('hashchange', () => { if (marked()) syncToolbar(); });
  await syncToolbar();
})();
