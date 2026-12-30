// The only file that talks to Firebase. Loaded when Settings is opened or someone is already signed in, not before.
const V = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
export async function connect(config) {
  const [{ initializeApp }, A, F] = await Promise.all([import(V + 'app.js'), import(V + 'auth.js'), import(V + 'firestore-lite.js')]);
  const app = initializeApp(config), auth = A.getAuth(app), db = F.getFirestore(app), at = uid => F.doc(db, 'dashboards', uid), who = u => u && { uid: u.uid, email: u.email || u.displayName || 'your Google account' };
  const google = () => { const g = new A.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return g; };
  const parse = s => s.exists() ? JSON.parse(s.data().settings) : null;
  const soon = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), 20000))]);
  return {
    watch: cb => A.onAuthStateChanged(auth, u => cb(who(u))),
    signIn: () => A.signInWithPopup(auth, google()),
    signOut: () => A.signOut(auth),
    // Reads the saved dashboard, lets decide() say what to store (null = nothing), and saves it in one step so two devices cannot overwrite each other.
    update: (uid, decide) => soon(F.runTransaction(db, async t => { const now = parse(await t.get(at(uid))), next = decide(now); if (next) t.set(at(uid), { settings: JSON.stringify(next), updated: F.serverTimestamp() }); return next || now; })),
    async remove() { const u = auth.currentUser; await A.reauthenticateWithPopup(u, new A.GoogleAuthProvider()); await F.deleteDoc(at(u.uid)); await A.deleteUser(u); },
  };
}
