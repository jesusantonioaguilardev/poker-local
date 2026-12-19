// Motor de Texas Hold'em (sin dependencias, autoritativo en el servidor).
// Fichas de juego solamente: no hay dinero real.
const crypto = require("crypto");

const RANKS = "23456789TJQKA";
const SUITS = "shdc";
const HAND_NAMES = ["Carta alta", "Pareja", "Doble pareja", "Trío", "Escalera", "Color", "Full house", "Póker", "Escalera de color"];
const MIN_PLAYERS = 4, MAX_PLAYERS = 8, START_CHIPS = 1000, HANDS_PER_LEVEL = 6;

/* ---------- Cartas y evaluación ---------- */
function newDeck() { const d = []; for (const r of RANKS) for (const s of SUITS) d.push(r + s); return d; }
function shuffle(d) { for (let i = d.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; }
const rv = (c) => RANKS.indexOf(c[0]) + 2;

function eval5(cs) {
  const rs = cs.map(rv).sort((a, b) => b - a);
  const flush = cs.every((c) => c[1] === cs[0][1]);
  let sh = 0;
  if (new Set(rs).size === 5) { if (rs[0] - rs[4] === 4) sh = rs[0]; else if (rs[0] === 14 && rs[1] === 5) sh = 5; }
  const cnt = {}; rs.forEach((r) => (cnt[r] = (cnt[r] || 0) + 1));
  const g = Object.entries(cnt).map(([r, c]) => [c, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const tb = g.map((x) => x[1]);
  if (sh && flush) return [8, sh];
  if (g[0][0] === 4) return [7, ...tb];
  if (g[0][0] === 3 && g[1][0] === 2) return [6, ...tb];
  if (flush) return [5, ...rs];
  if (sh) return [4, sh];
  if (g[0][0] === 3) return [3, ...tb];
  if (g[0][0] === 2 && g[1][0] === 2) return [2, ...tb];
  if (g[0][0] === 2) return [1, ...tb];
  return [0, ...rs];
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
function bestHand(cards) {
  let best = null; const n = cards.length;
  for (let a = 0; a < n - 4; a++) for (let b = a + 1; b < n - 3; b++) for (let c = b + 1; c < n - 2; c++) for (let d = c + 1; d < n - 1; d++) for (let e = d + 1; e < n; e++) {
    const s = eval5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
    if (!best || cmp(s, best) > 0) best = s;
  }
  return best;
}
const handName = (s) => (s[0] === 8 && s[1] === 14 ? "Escalera real" : HAND_NAMES[s[0]]);

/* ---------- Mesa ---------- */
class Table {
  constructor() { this.reset(); }

  reset() {
    this.phase = "lobby";       // lobby | playing | ended
    this.players = [];
    this.hostId = null;
    this.handNo = 0; this.dealer = -1;
    this.board = []; this.deck = [];
    this.stage = null;          // preflop | flop | turn | river | done
    this.awaiting = null;       // null | hole | flop | turn | river  → el crupier debe repartir
    this.toAct = -1; this.currentBet = 0; this.minRaise = 0;
    this.blinds = [10, 20];
    this.handOver = false; this.results = null; this.winnerId = null;
    this.log = [];
  }

  say(msg) { this.log.push(msg); if (this.log.length > 40) this.log.shift(); }
  get n() { return this.players.length; }
  idx(id) { return this.players.findIndex((p) => p.id === id); }
  canAct(p) { return !p.folded && !p.allIn && !p.out; }
  nextIdx(from, pred) {
    for (let i = 1; i <= this.n; i++) { const k = (((from + i) % this.n) + this.n) % this.n; if (pred(this.players[k])) return k; }
    return -1;
  }
  get pot() { return this.players.reduce((s, p) => s + p.total, 0); }
  get dealerPlayer() { return this.players[this.dealer]; }

  /* --- sala --- */
  addPlayer(name, token) {
    if (this.phase !== "lobby") return { error: "La partida ya empezó" };
    if (this.n >= MAX_PLAYERS) return { error: "La mesa está llena (máx. " + MAX_PLAYERS + ")" };
    name = String(name || "").trim().slice(0, 16);
    if (!name) return { error: "Pon tu nombre" };
    if (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return { error: "Ese nombre ya está en la mesa" };
    const p = { id: crypto.randomBytes(4).toString("hex"), token, name, chips: START_CHIPS, connected: true, hole: [], bet: 0, total: 0, folded: true, allIn: false, acted: false, out: false, gone: false, place: null };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    return { player: p };
  }

  removePlayer(id) {
    const i = this.idx(id); if (i < 0) return;
    if (this.phase === "lobby") {
      this.players.splice(i, 1);
      if (this.hostId === id) this.hostId = this.players[0]?.id || null;
      return;
    }
    const p = this.players[i];
    p.gone = true; p.connected = false;
    if (this.hostId === id) this.hostId = this.players.find((x) => !x.gone)?.id || null;
    this.say(`${p.name} abandonó la mesa`);
    if (this.phase !== "playing" || this.handOver || p.out) return;
    if (!p.folded) {
      p.folded = true;
      if (this.awaiting) { if (this.players.filter((x) => !x.folded).length === 1) this.awardUncontested(); return; }
      const wasTurn = this.toAct === i;
      this.afterAction(wasTurn ? i : (this.toAct - 1 + this.n) % this.n);
    }
  }

  start() {
    if (this.phase !== "lobby") return { error: "Ya empezó" };
    if (this.n < MIN_PLAYERS) return { error: `Se necesitan al menos ${MIN_PLAYERS} jugadores` };
    this.phase = "playing"; this.say("¡Empieza la partida!");
    this.startHand(); return {};
  }

  newGame() { // vuelve a la sala con los mismos jugadores conectados
    const keep = this.players.filter((p) => !p.gone && p.connected);
    const host = this.hostId;
    this.reset(); this.players = keep.map((p) => ({ ...p, chips: START_CHIPS, hole: [], bet: 0, total: 0, folded: true, allIn: false, acted: false, out: false, place: null }));
    this.hostId = this.players.find((p) => p.id === host)?.id || this.players[0]?.id || null;
  }

  /* --- mano --- */
  blindsFor(handNo) { const sb = 10 * 2 ** Math.min(Math.floor((handNo - 1) / HANDS_PER_LEVEL), 10); return [sb, sb * 2]; }
  put(p, amt) { const a = Math.min(amt, p.chips); p.chips -= a; p.bet += a; p.total += a; if (p.chips === 0) p.allIn = true; return a; }

  startHand() {
    const alive = this.players.filter((p) => p.chips > 0 && !p.out && !p.gone);
    if (alive.length < 2) return this.endGame();
    this.handNo++; this.blinds = this.blindsFor(this.handNo);
    for (const p of this.players) { p.hole = []; p.bet = 0; p.total = 0; p.allIn = false; p.acted = false; p.folded = !alive.includes(p); }
    this.deck = shuffle(newDeck()); this.board = []; this.results = null; this.handOver = false;
    this.dealer = this.nextIdx(this.dealer, (p) => alive.includes(p));
    const heads = alive.length === 2;
    const sbI = heads ? this.dealer : this.nextIdx(this.dealer, (p) => alive.includes(p));
    const bbI = this.nextIdx(sbI, (p) => alive.includes(p));
    this.put(this.players[sbI], this.blinds[0]); this.put(this.players[bbI], this.blinds[1]);
    this.currentBet = this.blinds[1]; this.minRaise = this.blinds[1];
    this.bbI = bbI; this.heads = heads;
    this.stage = "preflop"; this.awaiting = "hole"; this.toAct = -1;
    this.say(`— Mano ${this.handNo} · ciegas ${this.blinds[0]}/${this.blinds[1]} · reparte ${this.dealerPlayer.name} —`);
  }

  /** El crupier (o el servidor por tiempo) reparte lo que toque. */
  deal(byId) {
    if (this.phase !== "playing" || !this.awaiting) return { error: "No hay nada que repartir" };
    const dp = this.dealerPlayer;
    if (byId && dp.id !== byId) return { error: "Solo el crupier reparte" };
    const what = this.awaiting; this.awaiting = null;
    if (what === "hole") {
      for (let r = 0; r < 2; r++) for (let k = 1; k <= this.n; k++) {
        const p = this.players[(this.dealer + k) % this.n];
        if (!p.folded) p.hole.push(this.deck.pop());
      }
      this.say("Se repartieron las cartas");
      const first = this.heads ? this.dealer : this.nextIdx(this.bbI, (p) => this.canAct(p));
      this.startBetting(first, true); return {};
    }
    this.deck.pop(); // quema una carta
    const k = what === "flop" ? 3 : 1;
    for (let i = 0; i < k; i++) this.board.push(this.deck.pop());
    this.say(what === "flop" ? "Flop" : what === "turn" ? "Turn" : "River");
    this.stage = what;
    this.startBetting(this.nextIdx(this.dealer, (p) => this.canAct(p)), false); return {};
  }

  startBetting(first, preflop) {
    const canActCount = this.players.filter((p) => this.canAct(p)).length;
    const pending = preflop && this.players.some((p) => this.canAct(p) && p.bet < this.currentBet);
    if (canActCount < 2 && !pending) return this.nextStage();
    this.toAct = first;
    return {};
  }

  legalFor(p) {
    const toCall = Math.max(0, this.currentBet - p.bet), max = p.bet + p.chips;
    return { toCall: Math.min(toCall, p.chips), canCheck: toCall === 0, minRaiseTo: Math.min(this.currentBet + this.minRaise, max), maxRaiseTo: max, canRaise: max > this.currentBet };
  }

  act(id, a) {
    if (this.phase !== "playing" || this.handOver || this.awaiting) return { error: "Ahora no se puede apostar" };
    const i = this.idx(id);
    if (i < 0 || i !== this.toAct) return { error: "No es tu turno" };
    const p = this.players[i], toCall = this.currentBet - p.bet;
    switch (a?.type) {
      case "fold": p.folded = true; this.say(`${p.name} se retira`); break;
      case "check":
        if (toCall > 0) return { error: "No puedes pasar: hay apuesta" };
        p.acted = true; this.say(`${p.name} pasa`); break;
      case "call": {
        if (toCall <= 0) { p.acted = true; this.say(`${p.name} pasa`); break; }
        const put = this.put(p, toCall); p.acted = true;
        this.say(`${p.name} iguala ${put}${p.allIn ? " (all-in)" : ""}`); break;
      }
      case "raise": case "allin": {
        const max = p.bet + p.chips;
        let to = a.type === "allin" ? max : Math.floor(Number(a.amount));
        if (!Number.isFinite(to)) return { error: "Cantidad no válida" };
        to = Math.min(to, max);
        if (to <= this.currentBet) { // all-in que solo iguala
          if (max > this.currentBet) return { error: "Debes subir más que la apuesta actual" };
          const put = this.put(p, toCall); p.acted = true; this.say(`${p.name} iguala ${put} (all-in)`); break;
        }
        const minTo = this.currentBet + this.minRaise;
        if (to < minTo && to < max) return { error: `La subida mínima es a ${minTo}` };
        const inc = to - this.currentBet;
        this.put(p, to - p.bet);
        if (inc >= this.minRaise) this.minRaise = inc;
        const first = this.currentBet === 0;
        this.currentBet = to; p.acted = true;
        for (const o of this.players) if (o !== p) o.acted = false;
        this.say(`${p.name} ${first ? "apuesta" : "sube a"} ${to}${p.allIn ? " (all-in)" : ""}`); break;
      }
      default: return { error: "Acción no válida" };
    }
    this.afterAction(i);
    return {};
  }

  afterAction(i) {
    const live = this.players.filter((p) => !p.folded);
    if (live.length === 1) return this.awardUncontested();
    const need = this.players.filter((p) => this.canAct(p) && (!p.acted || p.bet < this.currentBet));
    if (need.length) { this.toAct = this.nextIdx(i, (p) => need.includes(p)); return; }
    this.nextStage();
  }

  nextStage() {
    for (const p of this.players) { p.bet = 0; p.acted = false; }
    this.currentBet = 0; this.minRaise = this.blinds[1]; this.toAct = -1;
    const next = { preflop: "flop", flop: "turn", turn: "river" }[this.stage];
    if (!next) return this.showdown();
    this.awaiting = next; // el crupier reparte
    return {};
  }

  /* --- fin de mano --- */
  awardUncontested() {
    const w = this.players.find((p) => !p.folded), amount = this.pot;
    w.chips += amount;
    this.results = { byFold: true, pots: [{ amount, winners: [{ id: w.id, name: w.name }] }], hands: {} };
    this.say(`${w.name} gana ${amount} (todos se retiraron)`);
    this.finishHand();
  }

  showdown() {
    this.stage = "done"; this.toAct = -1; this.awaiting = null;
    const live = this.players.filter((p) => !p.folded);
    const score = new Map(live.map((p) => [p.id, bestHand([...p.hole, ...this.board])]));
    const hands = {}; for (const p of live) hands[p.id] = { hole: p.hole, name: handName(score.get(p.id)) };
    // botes (principal y laterales)
    const contrib = this.players.map((p) => ({ p, amt: p.total }));
    const pots = [];
    while (contrib.some((c) => c.amt > 0)) {
      const min = Math.min(...contrib.filter((c) => c.amt > 0).map((c) => c.amt));
      let amount = 0; const elig = [], payers = [];
      for (const c of contrib) if (c.amt > 0) { const t = Math.min(min, c.amt); amount += t; c.amt -= t; payers.push(c.p); if (!c.p.folded) elig.push(c.p); }
      if (!elig.length) { for (const q of payers) q.chips += amount / payers.length; continue; } // reembolso (no debería pasar)
      pots.push({ amount, elig });
    }
    const out = [];
    for (const pot of pots) {
      let best = null, ws = [];
      for (const p of pot.elig) { const s = score.get(p.id); const c = best ? cmp(s, best) : 1; if (c > 0) { best = s; ws = [p]; } else if (c === 0) ws.push(p); }
      const share = Math.floor(pot.amount / ws.length); let rest = pot.amount - share * ws.length;
      const ordered = [...ws].sort((x, y) => ((this.idx(x.id) - this.dealer + this.n) % this.n) - ((this.idx(y.id) - this.dealer + this.n) % this.n));
      for (const w of ordered) { w.chips += share + (rest > 0 ? 1 : 0); if (rest > 0) rest--; }
      out.push({ amount: pot.amount, winners: ws.map((w) => ({ id: w.id, name: w.name, hand: handName(best) })) });
      this.say(`${ws.map((w) => w.name).join(" y ")} ${ws.length > 1 ? "ganan" : "gana"} ${pot.amount} con ${handName(best)}`);
    }
    this.results = { byFold: false, pots: out, hands };
    this.finishHand();
  }

  finishHand() {
    this.stage = "done"; this.toAct = -1; this.awaiting = null; this.handOver = true;
    for (const p of this.players) p.chips = Math.round(p.chips);
    const remaining = this.players.filter((p) => p.chips > 0 && !p.gone).length;
    for (const p of this.players) if (!p.out && (p.chips === 0 || p.gone)) { p.out = true; p.folded = true; if (!p.place) p.place = remaining + 1; if (p.chips === 0) this.say(`${p.name} queda eliminado`); }
    if (remaining <= 1) this.endGame();
  }

  endGame() {
    this.phase = "ended"; this.handOver = true; this.awaiting = null; this.toAct = -1;
    const w = this.players.find((p) => p.chips > 0 && !p.gone) || this.players.find((p) => p.chips > 0);
    if (w) { w.place = 1; this.winnerId = w.id; this.say(`🏆 ${w.name} gana la partida`); }
  }

  /* --- vista por jugador (oculta cartas ajenas) --- */
  view(meId) {
    const show = this.results && !this.results.byFold;
    // El crupier ve la mesa completa (también las cartas de quien se retiró) al terminar la mano o la partida.
    const dealerSeesAll = this.phase !== "lobby" && this.dealerPlayer?.id === meId && (this.handOver || this.phase === "ended");
    return {
      phase: this.phase, hostId: this.hostId, me: meId, min: MIN_PLAYERS, max: MAX_PLAYERS,
      handNo: this.handNo, blinds: this.blinds, stage: this.stage, awaiting: this.awaiting,
      dealerId: this.phase !== "lobby" ? this.dealerPlayer?.id : null, dealerSeesAll,
      board: this.board, pot: this.pot, currentBet: this.currentBet,
      toActId: this.toAct >= 0 ? this.players[this.toAct]?.id : null,
      handOver: this.handOver, results: this.results, winnerId: this.winnerId,
      legal: this.toAct >= 0 && this.players[this.toAct]?.id === meId ? this.legalFor(this.players[this.toAct]) : null,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, chips: p.chips, bet: p.bet, folded: p.folded, allIn: p.allIn, out: p.out, gone: p.gone, connected: p.connected, place: p.place,
        hole: p.id === meId || dealerSeesAll ? p.hole : p.hole.length ? (show && !p.folded ? p.hole : ["??", "??"]) : [],
      })),
      log: this.log.slice(-14),
    };
  }
}

module.exports = { Table, bestHand, eval5, cmp, handName, newDeck, MIN_PLAYERS, MAX_PLAYERS, START_CHIPS };
