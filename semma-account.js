// Semma accounts and quick match: Google sign-in through Supabase Auth, and matching with strangers
// through the quick_match database function. Uses window.semmaTable from the game page and window.semmaServer from semma-room.js.
(() => {
  const S = window.semmaServer, T = () => window.semmaTable;
  if (!S || !window.supabase) return;
  const native = !!window.Capacitor?.isNativePlatform?.(), P = window.Capacitor?.Plugins || {};
  const BACK = 'app.semma.games://login'; // must be in Supabase Auth's allowed redirect URLs
  const MATCH = { gadha: 1, rummy: 1, poker: 1, raja: 1, chess: 1, ludo: 1 }; // seats come from the server
  const WAIT = 40; // seconds a quick-match host waits for strangers before computer players fill the rest
  const sb = window.supabase.createClient(S.URL, S.KEY, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: !native, storageKey: 'semma-auth' } });
  let user = null, busy = false;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const first = u => String(u?.user_metadata?.full_name || u?.user_metadata?.name || u?.email || 'Player').trim().split(/\s+/)[0].slice(0, 16);

  // ---- small UI: an account chip on the home screen, a dialog, a status banner
  const css = document.createElement('style');
  css.textContent = `.sm-chip{position:fixed;top:calc(10px + env(safe-area-inset-top));right:12px;z-index:40;display:flex;align-items:center;gap:8px;padding:7px 12px 7px 7px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:rgba(10,40,28,.85);color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;min-height:40px}
.sm-chip .av{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:#ffd76a;color:#3a2200;font-weight:800}
.sm-chip img.av{object-fit:cover}
.sm-dlg{position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:rgba(0,0,0,.55);padding:16px}
.sm-box{background:#123d2b;color:#fff;border-radius:18px;padding:22px;max-width:360px;width:100%;font:16px/1.45 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.sm-box h2{margin:0 0 8px;font-size:20px}.sm-box p{margin:0 0 14px;opacity:.9}
.sm-box button{display:block;width:100%;margin:8px 0 0;padding:12px;border-radius:12px;border:0;font:600 16px system-ui,sans-serif;cursor:pointer;background:rgba(255,255,255,.14);color:#fff}
.sm-box button.p{background:#ffd76a;color:#3a2200}.sm-box button.bad{background:#b3261e}
.sm-ban{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));z-index:50;max-width:92vw;padding:12px 16px;border-radius:14px;background:#ffd76a;color:#3a2200;font:600 15px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4);display:flex;gap:12px;align-items:center}
.sm-join{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.sm-join input{flex:1 1 120px;min-height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.25);color:#fff;font:600 16px system-ui,sans-serif;padding:0 12px;text-transform:lowercase}
.sm-ban button{border:0;border-radius:10px;padding:8px 12px;font:700 14px system-ui,sans-serif;background:#3a2200;color:#ffd76a;cursor:pointer}`;
  document.head.appendChild(css);
  const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'sm-chip'; chip.hidden = true;
  const ban = document.createElement('div'); ban.className = 'sm-ban'; ban.hidden = true; ban.setAttribute('role', 'status');
  const dlg = document.createElement('div'); dlg.className = 'sm-dlg'; dlg.hidden = true;
  addEventListener('DOMContentLoaded', () => document.body.append(chip, ban, dlg));
  const show = html => { dlg.innerHTML = `<div class="sm-box" role="dialog" aria-modal="true">${html}</div>`; dlg.hidden = false; dlg.querySelector('button')?.focus() };
  const hide = () => { dlg.hidden = true; dlg.innerHTML = '' };
  const say = t => show(`<p>${esc(t)}</p><button type="button" data-sm="close">OK</button>`);
  const paint = () => {
    chip.innerHTML = user ? (user.user_metadata?.avatar_url ? `<img class="av" alt="" src="${esc(user.user_metadata.avatar_url)}" referrerpolicy="no-referrer">` : `<span class="av">${esc(first(user)[0])}</span>`) + `<span>${esc(first(user))}</span>`
      : '<span class="av">G</span><span>Sign in</span>';
    chip.setAttribute('aria-label', user ? 'Account: ' + first(user) : 'Sign in with Google');
  };
  // the chip belongs to the home screen only
  new MutationObserver(() => { chip.hidden = !document.querySelector('.home') }).observe(document.documentElement, { childList: true, subtree: true });

  // ---- sign-in
  async function signIn() {
    // the server lists which sign-in providers are switched on; say so plainly instead of opening an error page
    const on = await fetch(window.semmaServer.URL + '/auth/v1/settings', { headers: { apikey: window.semmaServer.KEY } }).then(r => r.json()).then(s => s.external?.google, () => null);
    if (on === false) return say('Google sign-in is not switched on yet. You can still play everything without signing in.');
    const { data, error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: native ? BACK : location.origin + location.pathname, skipBrowserRedirect: native } });
    if (error) return say('Google sign-in is not available right now. Please try again later.');
    if (native) await P.Browser.open({ url: data.url });
  }
  if (native && P.App) P.App.addListener('appUrlOpen', async ({ url }) => {
    if (!String(url).startsWith(BACK)) return;
    P.Browser?.close().catch(() => {});
    const q = new URL(url).searchParams, code = q.get('code');
    if (!code) return say('Sign-in was cancelled.');
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) say('Sign-in did not finish. Please try again.');
  });
  sb.auth.onAuthStateChange((ev, s) => {
    user = s?.user || null; paint();
    if (ev === 'SIGNED_IN' && user) setTimeout(() => T()?.setNick(first(user)), 0); // the game page may still be starting
  });
  const account = () => show(`<h2>${esc(first(user))}</h2><p>Signed in with Google${user.email ? ' as ' + esc(user.email) : ''}.</p>
<button type="button" data-sm="out">Sign out</button><button type="button" data-sm="del" class="bad">Delete my account</button><button type="button" data-sm="close">Close</button>`);

  // ---- quick match
  window.semmaSheetExtra = g => (MATCH[g] ? `<button class="btn" type="button" data-qm="${g}">Quick match with strangers</button>` : '') +
    `<span class="sm-join"><input id="sm-code" maxlength="10" placeholder="Table code" aria-label="Table code" autocapitalize="off" autocomplete="off" spellcheck="false"><button class="btn" type="button" data-smjoin="${g}">Join with code</button></span>`;
  async function quick(g, retry) {
    if (!user) return show(`<h2>Quick match</h2><p>Sign in with Google to be matched with other players. Your first name is shown to them.</p><button type="button" class="p" data-sm="in">Sign in with Google</button><button type="button" data-sm="close">Not now</button>`);
    if (busy || !T()) return; busy = true;
    const { data, error } = await sb.rpc('quick_match', { p_game: g });
    busy = false;
    const m = data?.[0];
    if (error || !m) return say('Could not find a match. Check your internet connection and try again.');
    if (m.is_host) { await T().host(g, m.code); return wait(g, m) }
    await T().join(g, m.code);
    // a host who closed the app leaves a dead table behind for a short while: try once more
    setTimeout(() => { const s = T().state(); if (!retry && (!s || s.code !== m.code)) quick(g, true) }, 11000);
  }
  function wait(g, m) {
    const end = Date.now() + WAIT * 1000;
    const done = () => { clearInterval(tick); ban.hidden = true; sb.rpc('close_match', { p_code: m.code }).then(() => {}, () => {}) };
    const go = () => { done(); T().start() };
    const tick = setInterval(() => {
      const s = T().state();
      if (!s || s.code !== m.code || s.started) return done(); // left the table, or started it by hand
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      if (s.players >= m.seats || !left) return go();
      ban.innerHTML = `<span>Finding players… ${s.players} of ${m.seats} · starts in ${left}s</span><button type="button" data-sm="go">Start now</button>`;
      ban.hidden = false; ban._go = go;
    }, 1000);
  }

  // ---- clicks (the game page ignores elements without data-a)
  addEventListener('click', e => {
    const q = e.target.closest?.('[data-qm]'); if (q) return quick(q.dataset.qm);
    const j = e.target.closest?.('[data-smjoin]');
    if (j) { const c = (document.getElementById('sm-code')?.value || '').trim().toLowerCase(); return /^[a-z0-9]{3,10}$/.test(c) ? T()?.join(j.dataset.smjoin, c) : say('Type the table code your friend sent you.') }
    if (e.target.closest?.('.sm-chip')) return user ? account() : signIn();
    const a = e.target.closest?.('[data-sm]')?.dataset.sm; if (!a) return;
    if (a === 'close') hide();
    else if (a === 'in') { hide(); signIn() }
    else if (a === 'out') { hide(); sb.auth.signOut() }
    else if (a === 'del') show(`<h2>Delete your account?</h2><p>This removes your Semma account and sign-in for good. Games on this phone are kept.</p><button type="button" class="bad" data-sm="del2">Delete for good</button><button type="button" data-sm="close">Cancel</button>`);
    else if (a === 'del2') sb.rpc('delete_my_account').then(({ error }) => { if (error) return say('Could not delete the account. Please try again.'); sb.auth.signOut({ scope: 'local' }); say('Your account has been deleted.') });
    else if (a === 'go') ban._go?.();
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !dlg.hidden) hide() });
  paint();
})();
