// Optional accounts: keeps one person's dashboard the same on all their devices. Without a sign-in everything stays in this browser.
// app.js gives init() four hooks: get() the settings, set(o) replaces them, defaults(), redraw() the account box.
window.Account = (() => {
'use strict';
const KEY = 'water-wow-account'; // { uid, base }: whose dashboard this browser holds, and how it looked when last saved to the account
const M = Lib.mergeSettings, same = Lib.sameSettings, copy = o => JSON.parse(JSON.stringify(o));
const mem = { get() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }, set(o) { try { o ? localStorage.setItem(KEY, JSON.stringify(o)) : localStorage.removeItem(KEY); } catch (e) {} } };
let h = null, be = null, loading = null, user = null, known = false, msg = '', bad = false, choice = null, timer = 0, busy = null, asked = '', leaving = false;
const say = (t, b = false) => { msg = t; bad = b; if (h) h.redraw(); };
const plain = e => { const c = String(e && e.code || ''); return /popup-blocked/.test(c) ? 'Your browser blocked the sign-in window. Allow pop-ups for this page and try again.' : /popup-closed|cancelled-popup/.test(c) ? 'Sign-in was cancelled.' : /network|unavailable/.test(c) || !navigator.onLine ? 'No connection. Changes are kept here and will be saved to your account later.' : /resource-exhausted|quota/.test(c) ? 'Accounts are busy today. Changes are kept here and will be saved to your account later.' : 'Could not reach your account. Changes are kept here and will be tried again.'; };

function init(hooks) { h = hooks;
  addEventListener('online', () => sync()); document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); else if (timer) sync(); });
  if (mem.get()) load(); }
const on = () => !!(be || window.ACCOUNT_CONFIG);
function load() { if (be || loading || !window.ACCOUNT_CONFIG) return loading; return loading = import('./account-firebase.js').then(m => m.connect(window.ACCOUNT_CONFIG)).then(use).catch(() => { loading = null; say('Sign-in could not be loaded. Your dashboard still works on this device.', true); }); }
function use(b) { be = b; b.watch(u => { seen(u).catch(e => say(plain(e), true)); }); h.redraw(); }

async function seen(u) { const was = user; user = u; known = true; if (u && was && was.uid === u.uid && !mem.get()) return; choice = null;
  if (!u) { if (leaving) return; if (mem.get()) return say('You are signed out. Sign in again to keep saving to your account.', true); return h.redraw(); }
  const m = mem.get(); if (m && m.uid === u.uid) return sync();
  if (m) { mem.set(null); h.set(h.defaults()); } // this browser held someone else's dashboard: never mix it into this account
  say('Loading your dashboard…'); await join(); }
// First sign-in on this browser: nothing saved yet -> save this one; this one untouched -> take the saved one; otherwise ask.
async function join(pick) { const u = user, mine = copy(h.get()), fresh = same(mine, h.defaults()); let ask = null;
  const got = await be.update(u.uid, theirs => { ask = null; if (!theirs || pick === 'mine') return mine; if (!pick && !fresh && !same(theirs, mine)) ask = theirs; return null; });
  if (user !== u) return; if (ask) { choice = true; return say(''); }
  choice = null; mem.set({ uid: u.uid, base: got }); const cur = copy(h.get()), next = pick === 'theirs' ? got : M(mine, cur, got); if (!same(next, cur)) h.set(next); say('Saved to your account.'); if (!same(next, got)) changed(); }

function changed() { if (!user || !mem.get()) return; clearTimeout(timer); timer = setTimeout(sync, 1500); }
async function sync() { const m = mem.get(); if (!be || !user || !m || m.uid !== user.uid || choice) return; if (busy) { await busy; if (!timer) return; } clearTimeout(timer); timer = 0; const u = user;
  busy = (async () => { try { const mine = copy(h.get()); let gone = false;
    const got = await be.update(u.uid, theirs => { gone = !theirs; if (gone) return null; const x = M(m.base, mine, theirs); return same(x, theirs) ? null : x; });
    if (user !== u || !mem.get()) return true;
    if (gone) { mem.set(null); leaving = true; try { await be.signOut(); } finally { leaving = false; } say('The dashboard in your account was deleted, so you were signed out. This device keeps its copy.', true); return true; }
    mem.set({ uid: u.uid, base: got }); const cur = copy(h.get()), next = M(mine, cur, got); if (!same(next, cur)) h.set(next); if (!same(next, got)) changed(); say('Saved to your account.'); return true;
  } catch (e) { say(plain(e), true); return false; } })(); const ok = await busy; busy = null; return ok; }

async function signOut(force) { if (!force && !choice && mem.get() && !same(mem.get().base, h.get()) && (await sync(), mem.get() && !same(mem.get().base, h.get()))) { asked = 'out'; return h.redraw(); }
  asked = ''; clearTimeout(timer); timer = 0; leaving = true; const undecided = choice; try { await be.signOut(); if (!undecided) { mem.set(null); h.set(h.defaults(), true); } choice = null; user = null; say('Signed out.'); } catch (e) { say('Could not sign out. Try again.', true); } finally { leaving = false; } }
async function remove() { asked = ''; const u = user; clearTimeout(timer); timer = 0; leaving = true; try { await be.remove(); mem.set(null); user = null; choice = null; say('Your account and its saved dashboard are deleted. This device keeps its copy.'); } catch (e) { user = u; say(/popup/.test(String(e && e.code)) ? plain(e) : 'Your account could not be fully deleted. Try again.', true); } finally { leaving = false; } }

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), b = (k, t, main) => `<button class="btn${main ? ' main' : ''}" type="button" data-acct="${k}">${t}</button>`;
function html() { if (!on()) return ''; const m = msg ? `<p class="sm${bad ? ' warn' : ' mute'}" role="status">${esc(msg)}</p>` : '<p role="status"></p>', wrap = s => `<h3>Your account</h3>${s}`;
  if (!user) return wrap(`<p class="mute sm">Sign in to have the same dashboard on all your devices. You can also use everything without an account.</p><p>${be && known ? b('in', 'Sign in with Google', 1) : '<span class="mute sm">Loading sign-in…</span>'}</p>${m}<p class="mute sm">Your account stores your email, your name and picture from Google, and your dashboard settings, including your chosen location. Other visitors cannot see or change them. The person who runs this site can see them.</p>`);
  const who = `<p class="sm">Signed in as <b>${esc(user.email)}</b></p>`;
  if (choice) return wrap(`${who}<p>Your account already has a dashboard, and this device has a different one. Which one do you want to keep?</p><p class="acts">${b('theirs', 'The one in my account', 1)}${b('mine', 'The one on this device')}</p><p class="mute sm">The other one is replaced and cannot be brought back.</p>${m}<p>${b('out', 'Cancel and sign out')}</p>`);
  if (asked === 'out') return wrap(`${who}<p class="warn">Your latest changes are not saved to your account yet. If you sign out now, they are lost.</p><p class="acts">${b('stay', 'Stay signed in', 1)}${b('force', 'Sign out anyway')}</p>`);
  if (asked === 'del') return wrap(`${who}<p class="warn">Delete your account and the dashboard saved in it? This cannot be undone. Google will ask you to sign in once more.</p><p class="acts">${b('stay', 'Keep my account', 1)}${b('del2', 'Delete it')}</p>`);
  return wrap(`${who}${m}<p class="acts">${b('out', 'Sign out')}${b('del', 'Delete account')}</p><p class="mute sm">Signing out clears your dashboard from this device. It stays in your account.</p>`); }
function wire(el) { el.querySelectorAll('[data-acct]').forEach(x => x.onclick = () => { const k = x.dataset.acct, run = p => p.catch(e => say(plain(e), true)); if (k !== 'in') el.querySelectorAll('button').forEach(q => q.disabled = true);
  if (k === 'in') run(be.signIn()); else if (k === 'out') run(signOut()); else if (k === 'force') run(signOut(true)); else if (k === 'del2') run(remove()); else if (k === 'mine' || k === 'theirs') run(join(k)); else { asked = k === 'del' ? 'del' : ''; h.redraw(); } }); }
return { init, load, use, changed, sync, html, wire, get on() { return on(); }, get signedIn() { return !!(user && mem.get()); } };
})();
