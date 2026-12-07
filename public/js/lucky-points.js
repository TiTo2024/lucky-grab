/* Player name helper */
(function () {
  'use strict';
  const KEY = 'luckygrab:student';
  const $ = (id) => document.getElementById(id);

  let me = null;
  try { me = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { me = null; }

  function setMsg(t) { const el = $('stuMsg'); if (el) el.textContent = t || ''; }

  function ask() {
    const ov = $('studentOverlay');
    if (!ov) return;
    if (me) { $('stuName').value = me.n || ''; }
    ov.classList.add('show');
    setTimeout(() => { const i = $('stuName'); if (i && !i.value) i.focus(); }, 120);
  }

  function check() {
    const n = ($('stuName').value || '').trim().replace(/\s+/g, ' ');
    if (!n) return setMsg('Enter your name');
    me = { n, name: n };
    try { sessionStorage.setItem(KEY, JSON.stringify(me)); } catch (e) { /* noop */ }
    $('studentOverlay').classList.remove('show');
    try { window.dispatchEvent(new CustomEvent('lucky-student', { detail: me })); } catch (e) { /* noop */ }
    const tEl = $('toast');
    if (tEl) {
      tEl.textContent = `Welcome, ${me.name}!`;
      tEl.classList.add('show');
      setTimeout(() => tEl.classList.remove('show'), 3600);
    }
  }

  function save(prize, show) {
    if (me) show(`${me.name} · Congratulations!`);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = $('stuBtn');
    if (btn) btn.addEventListener('click', check);
    const nameInput = $('stuName');
    if (nameInput) nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
  });

  window.LuckyPoints = {
    ready: () => !!me,
    name: () => (me ? me.name : ''),
    ask,
    save
  };
})();
