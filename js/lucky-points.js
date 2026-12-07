/* =====================================================================
   Lucky Grab prize points
   - Verify players with their name and the last 4 digits of a parent's phone
   - Award points from prize names (for example, "Points 30")
   - Limit each player to one points award per day
   ===================================================================== */
(function () {
  'use strict';
  // Learning center app (Apps Script) web app
  const API = 'https://script.google.com/macros/s/AKfycbzLE3DgAa5LgBBqaZtYQB_yfwbQJJCzu-xsXlDz5lVOWZRaottCdv8_TXPNcEoY4byO/exec';
  const KEY = 'luckygrab:student';
  const $ = (id) => document.getElementById(id);

  let me = null;   // { n, t, name, already, total }
  try { me = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { me = null; }

  function call(params) {
    const q = new URLSearchParams(Object.assign({ mode: 'homeapi' }, params));
    return fetch(API + '?' + q.toString()).then((r) => r.json());
  }

  // Use explicit prize points when available, otherwise read the number from its name.
  function pointsOf(prize) {
    if (!prize) return 0;
    if (prize.points != null && !isNaN(prize.points)) return Number(prize.points);
    const name = String(prize.name || '');
    const m = name.match(/points?\s*(\d+)|(\d+)\s*(points?|P)\b|포인트\s*(\d+)|(\d+)\s*(점|포인트)/i);
    return m ? Number(m[1] || m[2] || m[3] || m[4]) : 0;
  }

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
    const t = ($('stuTel').value || '').replace(/\D/g, '');
    if (!n) return setMsg('Enter your name');
    if (t.length !== 4) return setMsg('Enter the last 4 digits of the phone number');
    const btn = $('stuBtn');
    btn.disabled = true; setMsg('Checking the player list...');
    call({ fn: 'luckycheck', n, t }).then((r) => {
      btn.disabled = false;
      if (!r || !r.match) {
        setMsg(r && r.locked ? 'Too many failed attempts. Try again in 10 minutes.' : 'Name or phone number did not match. Please check and try again.');
        return;
      }
      me = { n, t, name: r.name, already: !!r.already, total: r.total || 0 };
      try { sessionStorage.setItem(KEY, JSON.stringify(me)); } catch (e) { /* noop */ }
      $('studentOverlay').classList.remove('show');
      // 화면(태블릿)에 표시될 이름
      try { window.dispatchEvent(new CustomEvent('lucky-student', { detail: me })); } catch (e) { /* noop */ }
      const tEl = $('toast');
      if (tEl) {
        tEl.textContent = me.already
          ? `${me.name}, you already earned points today. Practice round!`
          : `Welcome, ${me.name}! You have ${me.total} points ⭐`;
        tEl.classList.add('show');
        setTimeout(() => tEl.classList.remove('show'), 3600);
      }
    }).catch(() => { btn.disabled = false; setMsg('Check your internet connection and try again'); });
  }

  function save(prize, show) {
    if (!me) return;
    const pts = pointsOf(prize);
    if (me.already) { show(`${me.name} · You already earned points today (practice round)`); return; }
    show(`${me.name} · Adding points...`);
    call({ fn: 'lucky', n: me.n, t: me.t, pts, prize: prize.name || '' }).then((r) => {
      if (r && r.saved) {
        me.already = true; me.total = r.total;
        try { sessionStorage.setItem(KEY, JSON.stringify(me)); } catch (e) { /* noop */ }
        show(pts > 0 ? `⭐ ${me.name} · +${pts} points! (Total: ${r.total})` : `${me.name} · No points this time. Try again tomorrow!`);
      } else if (r && r.already) {
        me.already = true;
        show(`${me.name} · You already earned points today`);
      } else {
        show('Could not add points. Please ask a staff member for help.');
      }
    }).catch(() => show('Could not add points. Please ask a staff member for help.'));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = $('stuBtn');
    if (btn) btn.addEventListener('click', check);
    ['stuName', 'stuTel'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
    });
  });

  window.LuckyPoints = {
    ready: () => !!me,
    name: () => (me ? me.name : ''),
    ask,
    save,
    pointsOf
  };
})();
