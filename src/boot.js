import './style.css';

/* ===========================================================================
   Entrée du site
   L'expérience 3D n'est chargée que si le navigateur peut la tenir. Sans
   WebGL — ou si son code ne se charge pas — le site affiche une version
   statique : même contenu, même navigation, aucune scène.
   =========================================================================== */

const html = document.documentElement;

function webglAvailable() {
  try {
    const probe = document.createElement('canvas');
    const context = probe.getContext('webgl2');
    if (!context) return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function loadStaticVersion() {
  if (html.classList.contains('no-webgl')) return;

  html.classList.remove('is-loading');
  html.classList.add('is-ready', 'no-webgl');
  document.body.classList.add('is-ready');
  document.querySelector('#loader')?.remove();

  const panels = Array.from(document.querySelectorAll('.panel'));
  const dots = Array.from(document.querySelectorAll('.dot'));
  const progressEl = document.querySelector('#progress');
  const yearEl = document.querySelector('#year');

  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  let active = 0;

  const activate = (index) => {
    panels.forEach((panel, i) => panel.classList.toggle('is-active', i === index));
    dots.forEach((dot, i) => {
      dot.classList.toggle('is-active', i === index);
      if (i === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  };

  /* Les pages font un écran de haut : celle qui occupe le centre de la
     fenêtre est la page courante. */
  const track = () => {
    const center = window.scrollY + window.innerHeight / 2;
    let closest = 0;
    let best = Infinity;

    panels.forEach((panel, i) => {
      const distance = Math.abs(panel.offsetTop + panel.offsetHeight / 2 - center);
      if (distance < best) {
        best = distance;
        closest = i;
      }
    });

    if (closest !== active) {
      active = closest;
      activate(active);
    }

    if (progressEl) {
      const max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
      progressEl.style.transform = `scaleX(${Math.min(window.scrollY / max, 1)})`;
    }
  };

  activate(0);
  track();

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        track();
      });
    },
    { passive: true }
  );

  window.addEventListener('resize', track);

  dots.forEach((dot) => {
    dot.addEventListener('click', () => {
      panels[Number(dot.dataset.index)]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

if (webglAvailable()) {
  import('./main.js').catch((error) => {
    console.warn('Scène 3D indisponible, version statique affichée.', error);
    loadStaticVersion();
  });
} else {
  loadStaticVersion();
}
