const headerControls = document.querySelector('.global-nav .nav-content');
const closeButton = document.getElementById('request-menu-close');
const pageContent = document.querySelector('main');
const siteFooter = document.querySelector('footer');
const menus = [...document.querySelectorAll('.global-nav .menu-toggle')].map(toggle => ({
 toggle,
 panel: document.getElementById(toggle.getAttribute('aria-controls')),
}));
let activeMenu = null;

function setActiveMenu(next, restoreFocus = true) {
 const previous = activeMenu;
 activeMenu = next;
 for (const menu of menus) {
  const open = menu === next;
  menu.panel.inert = !open;
  menu.toggle.setAttribute('aria-expanded', String(open));
 }
 pageContent.inert = Boolean(next);
 siteFooter.inert = Boolean(next);
 headerControls.inert = Boolean(next);
 closeButton.hidden = !next;
 if (next) closeButton.focus({preventScroll:true});
 else if (restoreFocus) previous?.toggle.focus();
}

export function closeMenu() {
 if (activeMenu) setActiveMenu(null);
}

for (const menu of menus) {
 menu.toggle.onclick = () => setActiveMenu(activeMenu === menu ? null : menu);
}
closeButton.onclick = closeMenu;
document.addEventListener('keydown', event => {
 if (event.key === 'Escape') closeMenu();
});
window.addEventListener('pageshow', event => {
 if (event.persisted && activeMenu) setActiveMenu(null, false);
});

let pressedRow;
let pressedPointer;
let pressReleaseTimer;

function clearRowPress() {
 clearTimeout(pressReleaseTimer);
 pressedRow?.removeAttribute('data-row-pressed');
 pressedRow = null;
 pressedPointer = null;
}

document.addEventListener('pointerdown', event => {
 if (!event.isPrimary || event.button !== 0) return;
 clearRowPress();
 const independent = event.target.closest('button, a');
 const songRow = event.target.closest('.song-detail-row');
 const control = songRow && (!independent || independent.matches('.song-detail-trigger'))
  ? songRow
  : event.target.closest('.slot-overview-open, .request-menu-link, .playable-browse button');
 if (!control || control.matches(':disabled') || control.closest('[inert]')) return;
 const row = control.closest('.slot-overview-row') || control;
 pressedRow = row;
 pressedPointer = event.pointerId;
 row.setAttribute('data-row-pressed', '');
});
document.addEventListener('pointerup', event => {
 if (event.pointerId !== pressedPointer) return;
 // Keep fast taps visible for a frame without delaying navigation.
 pressReleaseTimer = setTimeout(clearRowPress, 100);
});
document.addEventListener('pointercancel', event => {
 if (event.pointerId === pressedPointer) clearRowPress();
});
for (const event of ['popstate', 'pagehide', 'pageshow', 'blur']) {
 window.addEventListener(event, clearRowPress);
}
