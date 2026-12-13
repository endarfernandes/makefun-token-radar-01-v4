/* NEST v4 keyboard shortcuts: the board is a working tool, not a poster.
   "/" focuses search, F/M/S filter by farm verdict, A clears the verdict
   filter, Escape returns from a detail view to the board. Shortcuts are
   ignored while typing in a form field, so search text is never eaten. */
'use strict';

function setVerdictFilter(verdict) {
  state.verdict = verdict;
  $('verdict').value = verdict;
  if (verdict !== 'all') {
    state.sort = 'net';
    $('sort').value = 'net';
  }
  state.detail = null;
  $('detail').hidden = true;
  $('boardwrap').hidden = false;
  renderBoard();
}

document.addEventListener('keydown', (event) => {
  const target = event.target;
  const typing = target && (
    target.tagName === 'INPUT' ||
    target.tagName === 'SELECT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable);
  if (event.key === 'Escape') {
    if (state.detail) location.hash = '';
    if (typing) target.blur();
    return;
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === '/') {
    event.preventDefault();
    $('q').focus();
    $('q').select();
  } else if (key === 'f') {
    setVerdictFilter('FARM');
  } else if (key === 'm') {
    setVerdictFilter('MARGINAL');
  } else if (key === 's') {
    setVerdictFilter('SKIP');
  } else if (key === 'a') {
    setVerdictFilter('all');
  }
});
