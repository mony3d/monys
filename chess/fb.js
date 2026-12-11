/* Online play through Firebase (same project as the food app). Exposes window.FB for index.html. */
import { firebaseConfig } from '../firebase-config.js';
const SDK = 'https://www.gstatic.com/firebasejs/12.18.0/';
const FB = window.FB = { user: null, onUser: null };
let A, F, auth, db;
const ref = id => F.doc(db, 'chessGames', id);
const genCode = () => { const s = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 5; i++) c += s[Math.floor(Math.random() * s.length)]; return c; };

FB.ready = (async () => {
  const [ap, au, fs] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')]);
  A = au; F = fs;
  const app = ap.getApps().length ? ap.getApp() : ap.initializeApp(firebaseConfig);
  auth = A.getAuth(app); db = F.getFirestore(app);
  await new Promise(res => {
    let first = true;
    A.onAuthStateChanged(auth, u => { FB.user = u; if (first) { first = false; res(); } if (FB.onUser) FB.onUser(u); });
  });
  return true;
})();

FB.signIn = async () => {
  const prov = new A.GoogleAuthProvider();
  prov.setCustomParameters({ prompt: 'select_account' });
  try { await A.signInWithPopup(auth, prov); }
  catch (e) { if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) await A.signInWithRedirect(auth, prov); else throw e; }
};
FB.signOut = () => A.signOut(auth);

FB.createGame = async cfg => {
  const uid = FB.user.uid;
  for (let i = 0; i < 6; i++) {
    const id = genCode(), r = ref(id);
    const s = await F.getDoc(r);
    if (s.exists()) continue;
    const now = Date.now();
    await F.setDoc(r, {
      host: uid, hostName: cfg.name, guest: null, guestName: '', players: [uid], hostColor: cfg.color, tc: cfg.tc,
      moves: [], clocks: null, status: 'waiting', result: null, invited: cfg.invited || null, drawOffer: null,
      rematch: { h: false, g: false }, chat: [], score: { h: 0, g: 0, d: 0 }, round: 0, created: now, updated: now
    });
    return id;
  }
  throw { code: 'nocode' };
};
FB.joinGame = async (id, name) => {
  const r = ref(id), s = await F.getDoc(r);
  if (!s.exists()) throw { code: 'nodoc' };
  const d = s.data(), uid = FB.user.uid;
  if (d.host === uid || d.guest === uid) return d;
  if (d.guest || d.status !== 'waiting') throw { code: 'full' };
  await F.updateDoc(r, { guest: uid, guestName: name, players: [d.host, uid], status: 'active', updated: Date.now() });
  return d;
};
FB.watch = (id, cb, errcb) => F.onSnapshot(ref(id), s => cb(s.exists() ? s.data() : null), errcb);
FB.update = (id, patch) => F.updateDoc(ref(id), Object.assign({}, patch, { updated: Date.now() }));
FB.remove = id => F.deleteDoc(ref(id));
FB.arrayUnion = v => F.arrayUnion(v);
FB.listMine = cb => F.onSnapshot(F.query(F.collection(db, 'chessGames'), F.where('players', 'array-contains', FB.user.uid)),
  s => cb(s.docs.map(d => Object.assign({ id: d.id }, d.data()))), e => console.warn(e));
FB.listInvites = cb => F.onSnapshot(F.query(F.collection(db, 'chessGames'), F.where('invited', '==', FB.user.uid)),
  s => cb(s.docs.map(d => Object.assign({ id: d.id }, d.data()))), e => console.warn(e));
FB.getProfile = async () => { const s = await F.getDoc(F.doc(db, 'chessUsers', FB.user.uid)); return s.exists() ? s.data() : {}; };
FB.addFriend = (uid, name) => F.setDoc(F.doc(db, 'chessUsers', FB.user.uid), { friends: { [uid]: name } }, { merge: true });
