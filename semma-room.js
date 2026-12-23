// Semma online rooms on Supabase Realtime.
// Rooms: presence only says who is here (set once); each player's state travels by broadcast, which is instant.
// Lobby: open tables are presence state, which Supabase batches about every 3 s; fine for a list that changes rarely.
// Gives the pages the same room API they used inside Claude: use('room') -> {presence, onPeers, join, leave}.
(() => {
  const URL = 'https://vzbtotvjlmlirrmulpds.supabase.co';
  const KEY = 'sb_publishable_cXvZXVLmxzJ2YoJxwIuU4Q_YR6-2pHA'; // publishable key: safe in the app
  window.semmaServer = Object.freeze({ URL, KEY }); // shared with semma-account.js
  const GAP = { lobby: 5000, room: 150 }; // fewest ms between sends: presence updates any faster get the channel closed

  const me = (() => { // one peer per tab, kept across reloads
    try { let k = sessionStorage.getItem('semma-peer'); if (!k) { k = (crypto.randomUUID?.() || Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 12); sessionStorage.setItem('semma-peer', k) } return k }
    catch (e) { return Math.random().toString(36).slice(2, 14) }
  })();
  let sb = null;
  try { sb = window.supabase.createClient(URL, KEY, { auth: { persistSession: false } }) } catch (e) { console.error('Semma: server client failed', e) }

  function channel(name, lobby) {
    let pres = {}, others = {}, subs = [], ready = false, timer = 0, last = 0, closed = false, tracked = false, version = 0;
    const ch = sb.channel('semma:' + name, { config: { presence: { key: me } } });
    const peer = (p, s) => Object.freeze({ peer: p, presence: s, isMe: p === me, sameTab: p === me, kind: 'viewer', guest: false });
    const snap = () => [peer(me, pres), ...Object.entries(others).map(([p, s]) => peer(p, s))];
    const fire = () => { const s = snap(); subs.forEach(f => { try { f({ peers: s, joined: [], left: [], updated: [] }) } catch (e) { console.error(e) } }) };
    const take = (k, s) => { try { const v = JSON.parse(s); if (v && typeof v === 'object' && !Array.isArray(v)) { others[k] = v; return true } } catch (e) {} return false };
    if (lobby) ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState(); others = {};
      for (const k in st) if (k !== me) take(k, st[k].reduce((a, b) => (b.v || 0) > (a.v || 0) ? b : a).s); // a key can briefly hold old and new state
      fire();
    });
    else {
      ch.on('broadcast', { event: 's' }, ({ payload }) => { const k = String(payload?.p || ''); if (!k || k === me) return; const fresh = !(k in others); if (take(k, payload.s)) { if (fresh) later(true); fire() } });
      ch.on('presence', { event: 'join' }, ({ key }) => { if (key !== me) later(true) }); // a newcomer needs everyone's current state
      ch.on('presence', { event: 'leave' }, ({ key }) => { if (key !== me && !ch.presenceState()[key]) { delete others[key]; fire() } });
    }
    const send = () => {
      timer = 0; if (!ready || closed) return;
      // in the lobby only open tables matter, so everyone else stays silent there
      if (lobby) {
        if (!pres.tbl) { if (tracked) { tracked = false; ch.untrack().catch(() => {}) } return }
        tracked = true; last = Date.now(); ch.track({ s: JSON.stringify(pres), v: ++version }).catch(() => {}); return;
      }
      if (!tracked) { tracked = true; ch.track({ v: 1 }).catch(() => {}) }
      last = Date.now();
      ch.send({ type: 'broadcast', event: 's', payload: { p: me, s: JSON.stringify(pres) } }).catch(() => {});
    };
    // jitter spreads the replies when a newcomer arrives, so a full room doesn't answer all at once
    const later = jit => { if (!timer) timer = setTimeout(send, Math.max(jit ? 50 + Math.random() * 400 : 0, (lobby ? GAP.lobby : GAP.room) - (Date.now() - last))) };
    const up = new Promise(res => {
      const t = setTimeout(() => res(false), 10000);
      ch.subscribe(status => {
        if (status === 'SUBSCRIBED') { ready = true; tracked = false; clearTimeout(t); res(true); send() } // also runs after a reconnect, so we rejoin and resend
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') ready = false;
      });
    });
    const api = {
      name,
      presence(x) {
        pres = { ...pres, ...x }; for (const k in x) if (x[k] === null) delete pres[k];
        pres = JSON.parse(JSON.stringify(pres)); later(); setTimeout(fire, 0); return Promise.resolve();
      },
      onPeers(f) { subs.push(f); setTimeout(() => f({ peers: snap(), joined: [], left: [], updated: [] }), 0); return () => { subs = subs.filter(y => y !== f) } },
      peers: snap,
      connected: () => ready,
      leave() { closed = true; clearTimeout(timer); subs = []; return sb.removeChannel(ch).then(() => {}, () => {}) },
    };
    return { api, up };
  }

  let roomP = null;
  const room = () => roomP || (roomP = (async () => {
    if (!sb) return null;
    const { api, up } = channel('lobby', true);
    if (!(await up)) { api.leave(); roomP = null; return null }
    return Object.freeze({ ...api, join: async n => { const c = channel(String(n).slice(0, 40), false); await c.up; return c.api } });
  })());
  window.claude = Object.freeze({ use: n => n === 'room' ? room() : Promise.resolve(null) });
})();
