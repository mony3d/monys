/* Chess engine: rules, SAN, game state, and a small AI. Works in browser, worker, and node. */
(function (root) {
'use strict';
var P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
var KN = [-33, -31, -18, -14, 14, 18, 31, 33];
var KG = [-17, -16, -15, -1, 1, 15, 16, 17];
var BD = [-17, -15, 15, 17];
var RD = [-16, -1, 1, 16];
var START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
var PCH = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
var LET = ' PNBRQK';
var CRM = new Int8Array(128);
for (var i0 = 0; i0 < 128; i0++) CRM[i0] = 15;
CRM[0] = 13; CRM[7] = 14; CRM[4] = 12; CRM[112] = 7; CRM[119] = 11; CRM[116] = 3;

function sqName(s) { return 'abcdefgh'[s & 7] + ((s >> 4) + 1); }
function sqFrom(str) { return (str.charCodeAt(0) - 97) + 16 * (str.charCodeAt(1) - 49); }

function Pos() {
  this.b = new Int8Array(128); this.turn = 1; this.castle = 0; this.ep = -1;
  this.half = 0; this.full = 1; this.ks = [0, 0]; this.hist = [];
}
Pos.fromFEN = function (fen) {
  var p = new Pos(), parts = fen.trim().split(/\s+/), rows = parts[0].split('/');
  for (var i = 0; i < 8; i++) {
    var rank = 7 - i, f = 0, row = rows[i];
    for (var j = 0; j < row.length; j++) {
      var c = row[j];
      if (c >= '1' && c <= '8') { f += +c; continue; }
      var col = c === c.toUpperCase() ? 1 : -1, tp = PCH[c.toLowerCase()], sq = rank * 16 + f;
      p.b[sq] = col * tp;
      if (tp === K) p.ks[col > 0 ? 0 : 1] = sq;
      f++;
    }
  }
  p.turn = parts[1] === 'b' ? -1 : 1;
  var cs = parts[2] || '-';
  p.castle = (cs.indexOf('K') >= 0 ? 1 : 0) | (cs.indexOf('Q') >= 0 ? 2 : 0) | (cs.indexOf('k') >= 0 ? 4 : 0) | (cs.indexOf('q') >= 0 ? 8 : 0);
  p.ep = parts[3] && parts[3] !== '-' ? sqFrom(parts[3]) : -1;
  p.half = +parts[4] || 0; p.full = +parts[5] || 1;
  return p;
};
Pos.prototype.toFEN = function () {
  var s = '', r, f, e, v;
  for (r = 7; r >= 0; r--) {
    e = 0;
    for (f = 0; f < 8; f++) {
      v = this.b[r * 16 + f];
      if (!v) { e++; continue; }
      if (e) { s += e; e = 0; }
      var ch = LET[v > 0 ? v : -v];
      s += v > 0 ? ch : ch.toLowerCase();
    }
    if (e) s += e;
    if (r) s += '/';
  }
  var c = (this.castle & 1 ? 'K' : '') + (this.castle & 2 ? 'Q' : '') + (this.castle & 4 ? 'k' : '') + (this.castle & 8 ? 'q' : '');
  return s + ' ' + (this.turn > 0 ? 'w' : 'b') + ' ' + (c || '-') + ' ' + (this.ep >= 0 ? sqName(this.ep) : '-') + ' ' + this.half + ' ' + this.full;
};
Pos.prototype.key = function () { return this.toFEN().split(' ').slice(0, 4).join(' '); };

Pos.prototype.attacked = function (sq, by) {
  var b = this.b, t, i, d, v;
  if (by === 1) {
    t = sq - 15; if (!(t & 0x88) && b[t] === P) return true;
    t = sq - 17; if (!(t & 0x88) && b[t] === P) return true;
  } else {
    t = sq + 15; if (!(t & 0x88) && b[t] === -P) return true;
    t = sq + 17; if (!(t & 0x88) && b[t] === -P) return true;
  }
  for (i = 0; i < 8; i++) { t = sq + KN[i]; if (!(t & 0x88) && b[t] === by * N) return true; }
  for (i = 0; i < 8; i++) { t = sq + KG[i]; if (!(t & 0x88) && b[t] === by * K) return true; }
  for (i = 0; i < 4; i++) {
    d = BD[i];
    for (t = sq + d; !(t & 0x88); t += d) { v = b[t]; if (v) { if (v === by * B || v === by * Q) return true; break; } }
    d = RD[i];
    for (t = sq + d; !(t & 0x88); t += d) { v = b[t]; if (v) { if (v === by * R || v === by * Q) return true; break; } }
  }
  return false;
};
Pos.prototype.inCheck = function () { return this.attacked(this.ks[this.turn > 0 ? 0 : 1], -this.turn); };

Pos.prototype.gen = function (capOnly) {
  var b = this.b, us = this.turn, out = [], sq, pc, tp, t, d, i, v, self = this;
  function addPawn(f, to, cap, promoR) {
    if (promoR) { out.push({ from: f, to: to, promo: Q, cap: cap }, { from: f, to: to, promo: R, cap: cap }, { from: f, to: to, promo: B, cap: cap }, { from: f, to: to, promo: N, cap: cap }); }
    else out.push({ from: f, to: to, promo: 0, cap: cap });
  }
  for (sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    pc = b[sq]; if (pc * us <= 0) continue;
    tp = pc * us;
    if (tp === P) {
      var dir = us * 16, rank = sq >> 4, startR = us === 1 ? 1 : 6, promoR = rank === (us === 1 ? 6 : 1);
      t = sq + dir;
      if (!b[t]) {
        if (promoR) addPawn(sq, t, false, true);
        else if (!capOnly) {
          out.push({ from: sq, to: t, promo: 0, cap: false });
          if (rank === startR && !b[t + dir]) out.push({ from: sq, to: t + dir, promo: 0, cap: false });
        }
      }
      for (var dx = -1; dx <= 1; dx += 2) {
        t = sq + dir + dx; if (t & 0x88) continue;
        if (b[t] * us < 0) addPawn(sq, t, true, promoR);
        else if (t === this.ep && !b[t]) out.push({ from: sq, to: t, promo: 0, cap: true, ep: true });
      }
    } else if (tp === N || tp === K) {
      var arr = tp === N ? KN : KG;
      for (i = 0; i < 8; i++) {
        t = sq + arr[i]; if (t & 0x88) continue;
        v = b[t];
        if (!v) { if (!capOnly) out.push({ from: sq, to: t, promo: 0, cap: false }); }
        else if (v * us < 0) out.push({ from: sq, to: t, promo: 0, cap: true });
      }
      if (tp === K && !capOnly) {
        var base = us === 1 ? 0 : 112;
        if (sq === base + 4) {
          if ((this.castle & (us === 1 ? 1 : 4)) && !b[base + 5] && !b[base + 6] && b[base + 7] === us * R &&
            !this.attacked(base + 4, -us) && !this.attacked(base + 5, -us) && !this.attacked(base + 6, -us))
            out.push({ from: sq, to: base + 6, promo: 0, cap: false, ck: true });
          if ((this.castle & (us === 1 ? 2 : 8)) && !b[base + 3] && !b[base + 2] && !b[base + 1] && b[base] === us * R &&
            !this.attacked(base + 4, -us) && !this.attacked(base + 3, -us) && !this.attacked(base + 2, -us))
            out.push({ from: sq, to: base + 2, promo: 0, cap: false, cq: true });
        }
      }
    } else {
      for (i = 0; i < 4; i++) {
        if (tp === B || tp === Q) {
          d = BD[i];
          for (t = sq + d; !(t & 0x88); t += d) {
            v = b[t];
            if (!v) { if (!capOnly) out.push({ from: sq, to: t, promo: 0, cap: false }); }
            else { if (v * us < 0) out.push({ from: sq, to: t, promo: 0, cap: true }); break; }
          }
        }
        if (tp === R || tp === Q) {
          d = RD[i];
          for (t = sq + d; !(t & 0x88); t += d) {
            v = b[t];
            if (!v) { if (!capOnly) out.push({ from: sq, to: t, promo: 0, cap: false }); }
            else { if (v * us < 0) out.push({ from: sq, to: t, promo: 0, cap: true }); break; }
          }
        }
      }
    }
  }
  return out;
};

Pos.prototype.make = function (m) {
  var b = this.b, us = this.turn, f = m.from, t = m.to, pc = b[f];
  var u = { m: m, pc: pc, cap: b[t], castle: this.castle, ep: this.ep, half: this.half };
  this.hist.push(u);
  b[f] = 0;
  b[t] = m.promo ? us * m.promo : pc;
  if (m.ep) { var cs = t - us * 16; u.cap = b[cs]; b[cs] = 0; }
  else if (m.ck) { b[t - 1] = b[t + 1]; b[t + 1] = 0; }
  else if (m.cq) { b[t + 1] = b[t - 2]; b[t - 2] = 0; }
  if (pc * us === K) this.ks[us > 0 ? 0 : 1] = t;
  this.castle = this.castle & CRM[f] & CRM[t];
  this.ep = (pc * us === P && (t - f === 32 || f - t === 32)) ? (f + t) >> 1 : -1;
  this.half = (pc * us === P || u.cap) ? 0 : this.half + 1;
  if (us < 0) this.full++;
  this.turn = -us;
};
Pos.prototype.unmake = function () {
  var u = this.hist.pop(), m = u.m, b = this.b, us = -this.turn, f = m.from, t = m.to;
  this.turn = us; if (us < 0) this.full--;
  b[f] = u.pc;
  if (m.ep) { b[t] = 0; b[t - us * 16] = u.cap; }
  else {
    b[t] = u.cap;
    if (m.ck) { b[t + 1] = b[t - 1]; b[t - 1] = 0; }
    else if (m.cq) { b[t - 2] = b[t + 1]; b[t + 1] = 0; }
  }
  if (u.pc * us === K) this.ks[us > 0 ? 0 : 1] = f;
  this.castle = u.castle; this.ep = u.ep; this.half = u.half;
};
Pos.prototype.makeNull = function () { this.hist.push({ nullEp: this.ep, half: this.half }); this.ep = -1; this.turn = -this.turn; this.half++; };
Pos.prototype.unmakeNull = function () { var u = this.hist.pop(); this.turn = -this.turn; this.ep = u.nullEp; this.half = u.half; };
Pos.prototype.hasPieces = function () {
  var us = this.turn, sq, v;
  for (sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } v = this.b[sq] * us; if (v > 1 && v < 6) return true; }
  return false;
};
Pos.prototype.legalMoves = function (capOnly) {
  var ms = this.gen(capOnly), out = [], us = this.turn, ci = us > 0 ? 0 : 1;
  for (var i = 0; i < ms.length; i++) {
    this.make(ms[i]);
    if (!this.attacked(this.ks[ci], -us)) out.push(ms[i]);
    this.unmake();
  }
  return out;
};
Pos.prototype.findMove = function (from, to, promo) {
  var ms = this.legalMoves();
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    if (m.from === from && m.to === to && (!m.promo || m.promo === (promo || Q))) return m;
  }
  return null;
};
Pos.prototype.insufficient = function () {
  var minors = [], sq, v, t;
  for (sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    v = this.b[sq]; if (!v) continue; t = v > 0 ? v : -v;
    if (t === K) continue;
    if (t === P || t === R || t === Q) return false;
    minors.push({ t: t, c: ((sq >> 4) + (sq & 7)) & 1 });
  }
  if (minors.length <= 1) return true;
  return minors.every(function (x) { return x.t === B && x.c === minors[0].c; });
};
function fileCh(s) { return 'abcdefgh'[s & 7]; }
Pos.prototype.san = function (m) {
  var b = this.b, pc = Math.abs(b[m.from]), s;
  if (m.ck) s = 'O-O';
  else if (m.cq) s = 'O-O-O';
  else {
    s = '';
    if (pc !== P) {
      s += LET[pc];
      var others = this.legalMoves().filter(function (x) { return x.from !== m.from && x.to === m.to && Math.abs(b[x.from]) === pc; });
      if (others.length) {
        var sf = others.some(function (x) { return (x.from & 7) === (m.from & 7); });
        var sr = others.some(function (x) { return (x.from >> 4) === (m.from >> 4); });
        if (!sf) s += fileCh(m.from); else if (!sr) s += ((m.from >> 4) + 1); else s += sqName(m.from);
      }
    } else if (m.cap) s += fileCh(m.from);
    if (m.cap) s += 'x';
    s += sqName(m.to);
    if (m.promo) s += '=' + LET[m.promo];
  }
  this.make(m);
  var chk = this.inCheck(), has = chk ? this.legalMoves().length > 0 : true;
  this.unmake();
  if (chk) s += has ? '+' : '#';
  return s;
};

function Game(fen) {
  this.pos = Pos.fromFEN(fen || START);
  this.keys = [this.pos.key()]; this.moves = []; this.sans = [];
}
Game.prototype.play = function (m) {
  var san = this.pos.san(m);
  this.pos.make(m); this.keys.push(this.pos.key()); this.moves.push(m); this.sans.push(san);
};
Game.prototype.undo = function () {
  if (!this.moves.length) return;
  this.pos.unmake(); this.keys.pop(); this.moves.pop(); this.sans.pop();
};
Game.prototype.result = function () {
  var pos = this.pos, ms = pos.legalMoves();
  if (!ms.length) return pos.inCheck() ? { over: true, type: 'checkmate', winner: -pos.turn } : { over: true, type: 'stalemate', winner: 0 };
  if (pos.insufficient()) return { over: true, type: 'insufficient', winner: 0 };
  if (pos.half >= 100) return { over: true, type: 'fifty', winner: 0 };
  var k = this.keys[this.keys.length - 1], n = 0;
  for (var i = 0; i < this.keys.length; i++) if (this.keys[i] === k) n++;
  if (n >= 3) return { over: true, type: 'repetition', winner: 0 };
  return { over: false };
};

/* ---------- AI ---------- */
var PV = [0, 100, 320, 330, 500, 900, 0];
var PST = [null,
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20]];
var KMID = [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20];
var KEND = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
var MATE = 100000, INF = 1000000;

function pidx(sq, c) { return c > 0 ? (((7 - (sq >> 4)) << 3) | (sq & 7)) : (((sq >> 4) << 3) | (sq & 7)); }
function evaluate(pos) {
  var b = pos.b, score = 0, mat = 0, sq, v, t, c;
  for (sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    v = b[sq]; if (!v) continue;
    t = v > 0 ? v : -v; c = v > 0 ? 1 : -1;
    if (t === K) continue;
    score += c * (PV[t] + PST[t][pidx(sq, c)]);
    if (t > 1) mat += PV[t];
  }
  var tbl = mat < 2600 ? KEND : KMID;
  score += tbl[pidx(pos.ks[0], 1)] - tbl[pidx(pos.ks[1], -1)];
  return pos.turn * score;
}
function orderMoves(pos, ms, pvm, S, ply) {
  var b = pos.b, k1 = null, k2 = null;
  if (S && S.killers[ply]) { k1 = S.killers[ply][0]; k2 = S.killers[ply][1]; }
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i], s = 0;
    if (pvm && m.from === pvm.from && m.to === pvm.to && m.promo === pvm.promo) s = 1e7;
    else {
      if (m.cap) { var vic = m.ep ? P : Math.abs(b[m.to]); s = 10000 + 10 * PV[vic] - PV[Math.abs(b[m.from])] / 10; }
      else if (S) {
        if (k1 && k1.from === m.from && k1.to === m.to) s = 9000;
        else if (k2 && k2.from === m.from && k2.to === m.to) s = 8900;
        else s = S.hist[(m.from << 7) | m.to] / 100;
      }
      if (m.promo) s += PV[m.promo] * 10;
    }
    m._s = s;
  }
  ms.sort(function (a, c) { return c._s - a._s; });
}
function qs(pos, alpha, beta, qd, S) {
  if ((++S.nodes & 2047) === 0 && Date.now() > S.deadline) S.stop = true;
  if (S.stop) return 0;
  var stand = evaluate(pos);
  if (qd > 6) return stand;
  if (stand >= beta) return stand;
  if (stand > alpha) alpha = stand;
  var ms = pos.legalMoves(true);
  orderMoves(pos, ms, null, null, 0);
  for (var i = 0; i < ms.length; i++) {
    pos.make(ms[i]);
    var sc = -qs(pos, -beta, -alpha, qd + 1, S);
    pos.unmake();
    if (S.stop) return 0;
    if (sc >= beta) return sc;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}
function nm(pos, depth, alpha, beta, ply, S, noNull) {
  if ((++S.nodes & 2047) === 0 && Date.now() > S.deadline) S.stop = true;
  if (S.stop) return 0;
  var inChk = pos.inCheck();
  if (inChk && ply < 14) depth++;
  if (depth <= 0) return qs(pos, alpha, beta, 0, S);
  if (ply > 0 && pos.half >= 100) return 0;
  if (!inChk && !noNull && depth >= 3 && ply > 0 && beta < MATE - 200 && pos.hasPieces()) {
    pos.makeNull();
    var ns = -nm(pos, depth - 3, -beta, -beta + 1, ply + 1, S, true);
    pos.unmakeNull();
    if (S.stop) return 0;
    if (ns >= beta) return beta;
  }
  var ms = pos.legalMoves();
  if (!ms.length) return inChk ? -MATE + ply : 0;
  orderMoves(pos, ms, ply === 0 ? S.rootPV : null, S, ply);
  var best = -INF;
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i], quiet = !m.cap && !m.promo, sc;
    pos.make(m);
    if (i >= 4 && depth >= 3 && quiet && !inChk) {
      sc = -nm(pos, depth - 2, -alpha - 1, -alpha, ply + 1, S);
      if (sc > alpha) sc = -nm(pos, depth - 1, -beta, -alpha, ply + 1, S);
    } else sc = -nm(pos, depth - 1, -beta, -alpha, ply + 1, S);
    pos.unmake();
    if (S.stop) return 0;
    if (sc > best) { best = sc; if (ply === 0) S.best = m; }
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) {
      if (quiet) {
        var kk = S.killers[ply] || (S.killers[ply] = [null, null]);
        if (!(kk[0] && kk[0].from === m.from && kk[0].to === m.to)) { kk[1] = kk[0]; kk[0] = m; }
        S.hist[(m.from << 7) | m.to] += depth * depth;
      }
      break;
    }
  }
  return best;
}
var CFG = {
  1: { d: 1, t: 500, rand: 150, blunder: 0.25 },
  2: { d: 2, t: 900, rand: 40, blunder: 0 },
  3: { d: 6, t: 2000, rand: 0, blunder: 0 },
  4: { d: 12, t: 5000, rand: 0, blunder: 0 }
};
function search(pos, level) {
  var cfg = CFG[level] || CFG[2], S = { nodes: 0, stop: false, deadline: Date.now() + cfg.t, best: null, rootPV: null, killers: [], hist: new Int32Array(16384) };
  var rootMoves = pos.legalMoves();
  if (!rootMoves.length) return null;
  if (rootMoves.length === 1) return rootMoves[0];
  if (cfg.blunder && Math.random() < cfg.blunder) return rootMoves[(Math.random() * rootMoves.length) | 0];
  if (cfg.rand) {
    var scored = [], i, best = -INF;
    for (i = 0; i < rootMoves.length; i++) {
      pos.make(rootMoves[i]);
      var s = -nm(pos, cfg.d - 1, -INF, INF, 1, S);
      pos.unmake();
      scored.push({ m: rootMoves[i], s: s });
      if (s > best) best = s;
    }
    var pool = scored.filter(function (x) { return x.s >= best - cfg.rand; });
    return pool[(Math.random() * pool.length) | 0].m;
  }
  var bestMove = rootMoves[0], pvm = null;
  for (var d = 1; d <= cfg.d; d++) {
    S.rootPV = pvm; S.best = null;
    var sc = nm(pos, d, -INF, INF, 0, S);
    if (S.stop) break;
    if (S.best) { bestMove = S.best; pvm = S.best; }
    if (Math.abs(sc) > MATE - 100) break;
  }
  return bestMove;
}
function bestFromFEN(fen, level) {
  var m = search(Pos.fromFEN(fen), level);
  return m ? { from: m.from, to: m.to, promo: m.promo } : null;
}

root.Chess = { Pos: Pos, Game: Game, START: START, sqName: sqName, sqFrom: sqFrom, search: search, CFG: CFG, bestFromFEN: bestFromFEN, evaluate: evaluate, P: P, N: N, B: B, R: R, Q: Q, K: K };
if (typeof module !== 'undefined' && module.exports) module.exports = root.Chess;
})(typeof self !== 'undefined' ? self : this);
