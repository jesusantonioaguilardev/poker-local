// node tests/engine.test.js — pruebas del motor
const assert = require("assert");
const { Table, bestHand, cmp, handName, START_CHIPS } = require("../lib/poker");

let ok = 0; const t = (name, fn) => { try { fn(); ok++; console.log("PASS", name); } catch (e) { console.log("FAIL", name, "\n ", e.message); process.exitCode = 1; } };
const score = (s) => bestHand(s.split(" "));

t("jerarquía de manos", () => {
  const order = ["2c 5d 9h Js Kd 3c 7h", "Ac Ad 9h Js Kd 3c 7h", "Ac Ad 9h 9s Kd 3c 7h", "Ac Ad As Js Kd 3c 7h", "5c 6d 7h 8s 9d Kc 2h", "2c 5c 9c Jc Kc 3d 7h", "Ac Ad As Ks Kd 3c 7h", "Ac Ad As Ah Kd 3c 7h", "5c 6c 7c 8c 9c Kd 2h"];
  for (let i = 1; i < order.length; i++) assert(cmp(score(order[i]), score(order[i - 1])) > 0, order[i]);
});
t("escalera rueda A-5 y real", () => {
  assert.strictEqual(handName(score("Ac 2d 3h 4s 5d Kc 9h")), "Escalera");
  assert(cmp(score("6c 2d 3h 4s 5d Kc 9h"), score("Ac 2d 3h 4s 5d Kc 9h")) > 0);
  assert.strictEqual(handName(score("Ac Kc Qc Jc Tc 2d 3h")), "Escalera real");
});
t("kickers y empates", () => {
  assert(cmp(score("Ac Ad Kh 9s 3d 2c 7h"), score("Ah As Qh 9d 3c 2d 7c")) > 0);
  assert.strictEqual(cmp(score("Ac Ad Kh Qs Jd 2c 3h"), score("Ah As Kd Qd Jc 2d 4c")), 0);
});

function mk(n) { const tb = new Table(); for (let i = 0; i < n; i++) tb.addPlayer("J" + i, "tok" + i); return tb; }

t("mínimo 4 jugadores", () => { const tb = mk(3); assert(tb.start().error); tb.addPlayer("J3", "t"); assert(!tb.start().error); });
t("máximo 8 y nombres únicos", () => { const tb = mk(8); assert(tb.addPlayer("Otro", "x").error); const t2 = mk(2); assert(t2.addPlayer("j0", "x").error); });
t("el crupier reparte, nadie más", () => {
  const tb = mk(4); tb.start();
  assert.strictEqual(tb.awaiting, "hole"); assert.strictEqual(tb.toAct, -1);
  const other = tb.players.find((p) => p !== tb.dealerPlayer);
  assert(tb.deal(other.id).error);
  assert(tb.act(tb.players[0].id, { type: "fold" }).error, "no se apuesta antes de repartir");
  assert(!tb.deal(tb.dealerPlayer.id).error);
  assert(tb.players.every((p) => p.hole.length === 2)); assert(tb.toAct >= 0);
});
t("ciegas y orden de turno preflop (4 jugadores)", () => {
  const tb = mk(4); tb.start(); const d = tb.dealer;
  assert.strictEqual(tb.players[(d + 1) % 4].bet, 10); assert.strictEqual(tb.players[(d + 2) % 4].bet, 20);
  tb.deal(tb.dealerPlayer.id); assert.strictEqual(tb.toAct, (d + 3) % 4);
});
t("heads-up: crupier = ciega pequeña y actúa primero", () => {
  const tb = mk(4); tb.start(); tb.deal(); // ahora reduzco a 2 jugadores vivos en la siguiente mano
  tb.players[2].chips = 0; tb.players[3].chips = 0; tb.players[2].out = tb.players[3].out = true;
  tb.players.filter((p) => !p.out).forEach((p) => (p.folded = false));
  tb.handOver = true; tb.startHand();
  const d = tb.dealerPlayer; assert.strictEqual(d.bet, 10);
  tb.deal(); assert.strictEqual(tb.players[tb.toAct], d);
});
t("todos se retiran → gana la ciega grande", () => {
  const tb = mk(4); tb.start(); tb.deal();
  for (let k = 0; k < 3; k++) assert(!tb.act(tb.players[tb.toAct].id, { type: "fold" }).error);
  assert(tb.handOver && tb.results.byFold);
  assert.strictEqual(tb.players.reduce((s, p) => s + p.chips, 0), 4 * START_CHIPS);
});
t("validaciones de subida", () => {
  const tb = mk(4); tb.start(); tb.deal(); const p = tb.players[tb.toAct];
  assert(tb.act(p.id, { type: "check" }).error);
  assert(tb.act(p.id, { type: "raise", amount: 25 }).error);
  assert(tb.act(p.id, { type: "raise", amount: "abc" }).error);
  assert(!tb.act(p.id, { type: "raise", amount: 60 }).error);
  assert.strictEqual(tb.currentBet, 60); assert.strictEqual(tb.minRaise, 40);
});
t("botes laterales con all-ins de distinto tamaño", () => {
  const tb = mk(4); tb.start(); tb.deal();
  const [a, b, c, d] = tb.players; a.chips = 100; b.chips = 300; c.chips = 1000; d.chips = 1000;
  // fuerza manos: a gana todo lo que pueda, b segundo, c tercero
  tb.deck = []; // no se reparte más; fijamos el tablero a mano
  a.hole = ["As", "Ad"]; b.hole = ["Ks", "Kd"]; c.hole = ["Qs", "Qd"]; d.hole = ["2s", "3d"];
  for (const p of tb.players) { p.bet = 0; p.total = 0; p.folded = false; p.allIn = false; p.acted = false; }
  tb.put(a, 100); tb.put(b, 300); tb.put(c, 500); tb.put(d, 500);
  const before = tb.players.reduce((s, p) => s + p.chips, 0) + tb.pot;
  tb.board = ["7c", "8d", "9h", "2c", "Jd"]; tb.stage = "river"; tb.showdown();
  const after = tb.players.reduce((s, p) => s + p.chips, 0);
  assert.strictEqual(after, before, "se conservan las fichas");
  assert.strictEqual(a.chips, 400, "A gana el bote principal (4×100)");
  assert.strictEqual(b.chips, 600, "B gana el lateral (3×200)");
  assert.strictEqual(c.chips, 500 + 500 - 500 + 0 + 200 + 0 === 0 ? 0 : c.chips); // se verifica abajo
  assert.strictEqual(c.chips, 1000 - 500 + 400, "C gana el segundo lateral (2×200)");
});
t("empate parte el bote", () => {
  const tb = mk(4); tb.start(); tb.deal();
  for (const p of tb.players) { p.bet = 0; p.total = 0; p.folded = false; p.allIn = false; p.chips = 1000; }
  const [a, b, c, d] = tb.players; c.folded = d.folded = true;
  a.hole = ["As", "2d"]; b.hole = ["Ah", "2c"]; tb.board = ["Kc", "Kd", "9h", "7s", "4d"];
  tb.put(a, 100); tb.put(b, 100); tb.put(c, 50); tb.put(d, 50);
  tb.showdown();
  assert.strictEqual(a.chips, 1000 - 100 + 150); assert.strictEqual(b.chips, 1000 - 100 + 150);
});

// simulación de partidas completas con acciones aleatorias
function simulate(seed) {
  let r = seed; const rnd = () => ((r = (r * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const tb = mk(4 + Math.floor(rnd() * 5)); const total = tb.players.length * START_CHIPS; tb.start();
  let steps = 0;
  while (tb.phase === "playing") {
    if (++steps > 20000) throw new Error("partida infinita");
    if (tb.handOver) { tb.startHand(); continue; }
    if (tb.awaiting) { assert(!tb.deal(tb.dealerPlayer.id).error); continue; }
    const p = tb.players[tb.toAct], L = tb.legalFor(p), x = rnd(); let a;
    if (x < 0.15 && !L.canCheck) a = { type: "fold" };
    else if (x < 0.25) a = { type: "allin" };
    else if (x < 0.5 && L.canRaise) a = { type: "raise", amount: Math.floor(L.minRaiseTo + rnd() * (L.maxRaiseTo - L.minRaiseTo)) };
    else a = L.canCheck ? { type: "check" } : { type: "call" };
    const res = tb.act(p.id, a); if (res.error) throw new Error(res.error + " " + JSON.stringify(a) + JSON.stringify(L));
    assert.strictEqual(tb.players.reduce((s, q) => s + q.chips + q.total, 0) - (tb.handOver ? 0 : 0) >= 0, true);
    if (tb.handOver) assert.strictEqual(tb.players.reduce((s, q) => s + q.chips, 0), total, "fichas conservadas");
  }
  assert.strictEqual(tb.players.filter((p) => p.chips > 0).length, 1);
  assert.strictEqual(tb.players.find((p) => p.id === tb.winnerId).chips, total);
  return tb.handNo;
}
t("200 partidas aleatorias terminan y conservan fichas", () => { let hands = 0; for (let s = 1; s <= 200; s++) hands += simulate(s * 7919); console.log("   manos totales:", hands); });

t("abandonar en medio de la mano no la traba", () => {
  const tb = mk(4); tb.start(); tb.deal();
  tb.removePlayer(tb.players[tb.toAct].id); assert(tb.toAct >= 0 || tb.handOver);
  const left = tb.players.filter((p) => !p.folded).length; assert(left >= 1);
});
t("el crupier ve todas las cartas solo al cerrar la mano", () => {
  const tb = mk(4); tb.start(); tb.deal(); const d = tb.dealerPlayer.id, other = tb.players.find((p) => p.id !== d);
  assert.deepStrictEqual(tb.view(d).players.find((p) => p.id === other.id).hole, ["??", "??"], "a media mano no ve nada");
  for (let k = 0; k < 3; k++) tb.act(tb.players[tb.toAct].id, { type: "fold" });
  assert(tb.handOver);
  const vd = tb.view(d); assert(vd.players.every((p) => p.hole.length === 2 && !p.hole.includes("??")), "el crupier ve la mesa completa");
  const vo = tb.view(other.id); const third = vo.players.find((p) => p.id !== d && p.id !== other.id);
  assert.deepStrictEqual(third.hole, ["??", "??"], "los demás no ven cartas ajenas retiradas");
});
t("la vista oculta cartas ajenas", () => {
  const tb = mk(4); tb.start(); tb.deal(); const v = tb.view(tb.players[0].id);
  assert.deepStrictEqual(v.players[1].hole, ["??", "??"]); assert.strictEqual(v.players[0].hole.length, 2);
  assert(!JSON.stringify(v).includes("tok0"), "no filtra tokens");
});
console.log(ok + " pruebas OK");
