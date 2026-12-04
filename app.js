'use strict';
(function () {
  var URL_ = 'https://zmxmhxxvqtpbylcrmijv.supabase.co';
  var KEY = 'sb_publishable_qCco1RPSq1C-wT16U0Z4Dw_NadCRJq0'; // public (publishable) key by design
  var sb = supabase.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, storage: window.localStorage }, realtime: { params: { eventsPerSecond: 10 } } });
  var app = document.getElementById('app');
  var state = { uid: null, name: localStorage.getItem('zr_name') || '', rooms: [], counters: {}, ready: false };
  var blocked = JSON.parse(localStorage.getItem('zr_blocked') || '[]');
  var cleanup = [];

  var ERR = { bad_name: 'الاسم لازم يكون من ٢ إلى ٢٠ حرف.', not_allowed: 'الكلام ده مش مسموح هنا. كلام طيب بس، من غير روابط أو أرقام.', slow_down: 'هدّي شوية وابعت تاني.', banned: 'الحساب ده موقوف.', room_off: 'الغرفة مقفولة دلوقتي.', bad_len: 'الرسالة لازم تكون من ١ إلى ٢٠٠ حرف.', auth: 'مشكلة في الدخول، جرّب تاني.' };
  function errText(e) { var m = (e && e.message) || ''; return ERR[m] || 'حصلت مشكلة في الاتصال. جرّب تاني.'; }
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { if (k === 'text') n.textContent = props[k]; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), props[k]); else n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function ar(n) { return Number(n).toLocaleString('ar-EG'); }
  function toast(t) { var x = el('div', { class: 'toast', text: t }); document.body.appendChild(x); setTimeout(function () { x.remove(); }, 3200); }
  function runCleanup() { cleanup.forEach(function (f) { try { f(); } catch (e) {} }); cleanup = []; }

  async function boot() {
    var s = (await sb.auth.getSession()).data.session;
    if (!s) { var r = await sb.auth.signInAnonymously(); if (r.error) throw r.error; s = r.data.session; }
    state.uid = s.user.id;
    var me = await sb.rpc('me');
    if (!me.error && me.data) { state.name = me.data.name; if (me.data.banned) state.banned = true; }
    var rr = await sb.from('rooms').select('*').eq('enabled', true).order('sort');
    state.rooms = rr.data || [];
    var cc = await sb.from('counters').select('*');
    (cc.data || []).forEach(function (c) { state.counters[c.room_id] = Number(c.total); });
    state.ready = true;
  }

  function nameSheet(first, done) {
    var inp = el('input', { type: 'text', maxlength: '20', placeholder: 'اسمك (من غير رقم أو رابط)', value: state.name && state.name !== 'ضيف' ? state.name : '' });
    var err = el('div', { class: 'err' });
    var ok = el('button', { class: 'btn', text: 'تمام', type: 'button', onclick: async function () {
      var r = await sb.rpc('set_name', { p_name: inp.value });
      if (r.error) { err.textContent = errText(r.error); return; }
      state.name = r.data; localStorage.setItem('zr_name', state.name); sheet.remove(); if (done) done();
    } });
    var kids = [ok]; if (!first) kids.push(el('button', { class: 'btn alt', text: 'إلغاء', type: 'button', style: 'margin-inline-start:8px', onclick: function () { sheet.remove(); } }));
    var sheet = el('div', { class: 'sheet' }, [el('div', { class: 'box' }, [el('b', { text: first ? 'أهلًا بيك في غرف الذكر' : 'غيّر اسمك' }), el('div', { class: 'rules', text: 'من غير تسجيل. اكتب أي اسم يظهر للناس في الغرفة.' }), inp, err, el('div', {}, kids)])]);
    document.body.appendChild(sheet); inp.focus();
  }

  function home() {
    runCleanup(); app.textContent = '';
    var me = el('button', { class: 'me', text: (state.name || 'ضيف') + ' ✎', onclick: function () { nameSheet(false, home); } });
    app.appendChild(el('header', {}, [el('h1', { text: 'ذكّر · غرف الذكر' }), me]));
    app.appendChild(el('div', { class: 'rules', text: 'ادخل غرفة واذكر الله مع الناس، والعدّاد بيتحرك لحظيًا لكل اللي في الغرفة. كلام طيب بس.' }));
    state.rooms.forEach(function (r) {
      var n = el('span', { class: 'n', text: ar(state.counters[r.id] || 0) });
      app.appendChild(el('button', { class: 'card room', onclick: function () { location.hash = '#/r/' + r.id; } }, [el('span', {}, [el('b', { text: r.title }), el('small', { text: 'اضغط للدخول' })]), n]));
    });
    if (!state.rooms.length) app.appendChild(el('div', { class: 'card', text: 'مفيش غرف مفتوحة دلوقتي.' }));
    app.appendChild(el('footer', { text: 'صنعه أسامة محمد' }));
  }

  function room(id) {
    runCleanup(); app.textContent = '';
    var r = state.rooms.filter(function (x) { return x.id === id; })[0];
    if (!r) { location.hash = '#/'; return; }
    var total = state.counters[id] || 0, pending = 0, mine = 0, seen = {}, lastId = 0, flushing = false;
    var totalEl = el('div', { class: 'total', text: ar(total) });
    var hereEl = el('div', { class: 'here', text: '' });
    var mineEl = el('div', { class: 'mine', text: '' });
    var msgs = el('div', { id: 'msgs' });
    function shown() { totalEl.textContent = ar(total + pending); }
    var tapBtn = el('button', { class: 'tap', type: 'button', text: r.title, onclick: function () { pending++; mine++; mineEl.textContent = 'ذكرك أنت: ' + ar(mine); shown(); if (navigator.vibrate) navigator.vibrate(8); } });
    async function flush() {
      if (flushing || pending <= 0) return; flushing = true; var n = Math.min(pending, 30);
      var res = await sb.rpc('tap', { p_room: id, p_n: n }); flushing = false;
      if (!res.error) { pending -= n; if (pending < 0) pending = 0; total = Math.max(total, Number(res.data)); shown(); }
      else if (res.error.message === 'banned' || res.error.message === 'room_off') { pending = 0; toast(errText(res.error)); }
    }
    function addMsg(m) {
      if (seen[m.id] || m.hidden) return; seen[m.id] = 1; if (m.id > lastId) lastId = m.id;
      if (blocked.indexOf(m.uid) >= 0) return;
      var who = el('span', { text: m.name });
      var acts = el('span', {});
      if (m.uid !== state.uid) {
        acts.appendChild(el('button', { type: 'button', text: 'إبلاغ', onclick: async function () { var x = await sb.rpc('report_message', { p_id: m.id }); toast(x.error ? errText(x.error) : 'تم الإبلاغ، شكرًا.'); } }));
        acts.appendChild(el('button', { type: 'button', text: 'حظر', onclick: function () { if (blocked.indexOf(m.uid) < 0) { blocked.push(m.uid); localStorage.setItem('zr_blocked', JSON.stringify(blocked)); } node.remove(); toast('تم حظر الشخص ده عندك.'); } }));
      }
      var node = el('div', { class: 'm' + (m.uid === state.uid ? ' mine2' : '') }, [el('div', { class: 'w' }, [who, acts]), el('div', { text: m.body })]);
      var atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 60;
      msgs.appendChild(node); if (atBottom) msgs.scrollTop = msgs.scrollHeight;
    }
    async function pull() {
      var c = await sb.from('counters').select('total').eq('room_id', id).single();
      if (!c.error) { total = Math.max(total, Number(c.data.total)); state.counters[id] = total; shown(); }
      var q = await sb.from('messages').select('*').eq('room_id', id).gt('id', lastId).order('id', { ascending: true }).limit(100);
      if (!q.error) q.data.forEach(addMsg);
    }
    var input = el('input', { type: 'text', maxlength: '200', placeholder: 'اكتب رسالة طيبة...', autocomplete: 'off' });
    var form = el('form', { class: 'send', onsubmit: async function (e) {
      e.preventDefault(); var t = input.value.trim(); if (!t) return; input.value = '';
      var x = await sb.rpc('send_message', { p_room: id, p_body: t });
      if (x.error) { input.value = t; toast(errText(x.error)); } else pull();
    } }, [input, el('button', { type: 'submit', text: 'إرسال' })]);

    app.appendChild(el('header', {}, [el('button', { class: 'back', text: '‹ الغرف', onclick: function () { location.hash = '#/'; } }), el('h1', { text: r.title })]));
    app.appendChild(el('div', { class: 'rules', text: r.rules }));
    app.appendChild(el('div', { class: 'card big' }, [el('div', { class: 'lbl', text: 'إجمالي الذكر في الغرفة' }), totalEl, hereEl, tapBtn, mineEl]));
    app.appendChild(msgs); app.appendChild(form);
    app.appendChild(el('footer', { text: 'صنعه أسامة محمد' }));

    pull();
    var live = false;
    var ch = sb.channel('room:' + id, { config: { presence: { key: state.uid } } });
    ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'counters', filter: 'room_id=eq.' + id }, function (p) { total = Math.max(total, Number(p.new.total)); shown(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'room_id=eq.' + id }, function (p) { addMsg(p.new); })
      .on('presence', { event: 'sync' }, function () { var n = Object.keys(ch.presenceState()).length; hereEl.textContent = n <= 1 ? 'أنت هنا دلوقتي' : n === 2 ? 'شخصين هنا دلوقتي' : ar(n) + (n <= 10 ? ' أشخاص هنا دلوقتي' : ' شخص هنا دلوقتي'); })
      .subscribe(function (st) { live = st === 'SUBSCRIBED'; if (live) ch.track({ t: Date.now() }); });
    var t1 = setInterval(flush, 1200);
    var t2 = setInterval(function () { if (!live) pull(); else if (Math.random() < 0.15) pull(); }, 4000);
    cleanup.push(function () { clearInterval(t1); clearInterval(t2); flush(); sb.removeChannel(ch); });
  }

  function route() {
    if (!state.ready) return;
    var m = location.hash.match(/^#\/r\/([a-z]+)$/);
    if (m) room(m[1]); else home();
  }
  window.addEventListener('hashchange', route);
  app.appendChild(el('div', { class: 'card', text: 'جارٍ التحميل...' }));
  boot().then(function () {
    route();
    if (!state.name || state.name === 'ضيف') nameSheet(true, route);
  }).catch(function () { app.textContent = ''; app.appendChild(el('div', { class: 'card err', text: 'مش قادر أتصل دلوقتي. اتأكد من النت وحدّث الصفحة.' })); });
  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('./sw.js').catch(function () {}); });
})();
