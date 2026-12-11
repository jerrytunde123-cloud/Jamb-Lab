/**
 * JAMB Quiz - collapsible feature cards.
 *
 * The homepage stacks several feature cards (bonus channels, buy points,
 * send points, sell points). Showing them all expanded makes the page very
 * long, so users may never scroll far enough to find a feature. Each card
 * marked with `data-collapsible` shows only its heading until the heading is
 * clicked; the click then reveals that card's `.card-body`.
 *
 * Markup contract (see index.html):
 *   <div class="... collapsible-card" data-collapsible>
 *     <button class="card-title card-toggle" aria-expanded="false">...</button>
 *     <div class="card-body">...</div>
 *   </div>
 */

const JAMB_COLLAPSE = (function() {
  'use strict';

  function setOpen(card, toggle, open) {
    card.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function setupCollapsibleCards() {
    const cards = document.querySelectorAll('[data-collapsible]');

    cards.forEach(function(card) {
      const toggle = card.querySelector('.card-toggle');
      const body = card.querySelector('.card-body');
      if (!toggle || !body) return;

      toggle.addEventListener('click', function() {
        const open = !card.classList.contains('is-open');
        setOpen(card, toggle, open);

        // Bring the freshly expanded card into view so its content is
        // visible without the user scrolling back up manually.
        if (open && typeof card.scrollIntoView === 'function') {
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  return {
    setupCollapsibleCards: setupCollapsibleCards
  };
})();

export default JAMB_COLLAPSE;
