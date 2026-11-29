/* ===========================================================================
   Palette de commandes — ⌘K / Ctrl+K
   Sans dépendance. Filtrage insensible aux accents, navigation clavier
   complète, rôle combobox/listbox, focus rendu à l'élément déclencheur.
   =========================================================================== */

const normalize = (value) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function initCommandPalette({ commands = [], getCheckedId = () => null } = {}) {
  const root = document.querySelector('#cmdk');
  if (!root) return { open() {}, close() {}, isOpen: () => false };

  const input = root.querySelector('#cmdk-input');
  const list = root.querySelector('#cmdk-list');
  const closeButton = root.querySelector('#cmdk-close');
  const backdrop = root.querySelector('[data-cmdk-close]');
  const openers = Array.from(document.querySelectorAll('[data-cmdk-open]'));

  let opened = false;
  let visible = [];
  let active = 0;
  let lastFocus = null;

  function run(index) {
    const command = visible[index];
    if (!command) return;
    closePalette();
    command.run?.();
  }

  function paint() {
    const checked = getCheckedId();
    list.textContent = '';

    if (!visible.length) {
      const empty = document.createElement('li');
      empty.className = 'cmdk__empty';
      empty.textContent = 'Aucune commande pour cette recherche.';
      list.append(empty);
      input.removeAttribute('aria-activedescendant');
      return;
    }

    visible.forEach((command, index) => {
      const item = document.createElement('li');
      item.className = `cmdk__item${index === active ? ' is-active' : ''}`;
      item.id = `cmdk-opt-${command.id}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(index === active));

      const label = document.createElement('span');
      label.className = 'cmdk__label';
      label.textContent = command.label;
      item.append(label);

      if (command.group) {
        const group = document.createElement('span');
        group.className = 'cmdk__group';
        group.textContent = command.group;
        item.append(group);
      }

      if (command.hint) {
        const hint = document.createElement('span');
        hint.className = 'cmdk__hint';
        hint.textContent = command.hint;
        item.append(hint);
      }

      if (command.id === checked) {
        const check = document.createElement('span');
        check.className = 'cmdk__check';
        check.textContent = '✓';
        check.setAttribute('aria-hidden', 'true');
        item.append(check);
      }

      item.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        run(index);
      });

      list.append(item);
    });

    const current = list.children[active];
    if (current) input.setAttribute('aria-activedescendant', current.id);
  }

  function filter() {
    const query = normalize(input.value.trim());
    const tokens = query ? query.split(/\s+/) : [];

    visible = commands.filter((command) => {
      if (!tokens.length) return true;
      const haystack = normalize(
        `${command.label} ${command.hint || ''} ${command.keywords || ''} ${command.group || ''}`
      );
      return tokens.every((token) => haystack.includes(token));
    });

    active = 0;
    paint();
  }

  function openPalette() {
    if (opened) return;
    opened = true;
    lastFocus = document.activeElement;
    input.value = '';
    filter();
    root.hidden = false;
    document.documentElement.classList.add('is-cmdk');
    input.focus();
  }

  function closePalette() {
    if (!opened) return;
    opened = false;
    root.hidden = true;
    document.documentElement.classList.remove('is-cmdk');
    if (lastFocus instanceof HTMLElement) lastFocus.focus();
    lastFocus = null;
  }

  input.addEventListener('input', filter);

  root.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!visible.length) return;
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
      paint();
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      run(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePalette();
    } else if (event.key === 'Tab') {
      event.preventDefault();
    }
  });

  backdrop?.addEventListener('click', closePalette);
  closeButton?.addEventListener('click', closePalette);
  openers.forEach((button) => button.addEventListener('click', openPalette));

  window.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (opened) closePalette();
      else openPalette();
    } else if (event.key === 'Escape' && opened) {
      closePalette();
    }
  });

  return { open: openPalette, close: closePalette, isOpen: () => opened };
}
