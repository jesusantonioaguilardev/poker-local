// node tests/bots.js — arranca el servidor y juega una partida completa con bots por WebSocket
const { spawn } = require("child_process");
const WebSocket = require("ws");
const crypto = require("crypto");
const PORT = 3461;
const srv = spawn("node", ["server.js"], { cwd: require("path").resolve(__dirname, ".."), env: { ...process.env, NODE_ENV: "production", PORT: String(PORT), POKER_FAST: "1" }, stdio: ["ignore", "pipe", "inherit"] });
let ready = false; srv.stdout.on("data", (d) => { if (/listo/.test(d)) ready = true; });
const names = ["Ana", "Beto", "Cleo", "Dani", "Eli"];
const bots = [];
let last = null, dealsByDealer = 0, errors = [], hands = 0, sawAll = false, sawLeak = false;

function bot(name, i) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); const token = crypto.randomUUID(); const b = { name, ws, s: null };
  ws.on("open", () => ws.send(JSON.stringify({ t: "join", name, token })));
  ws.on("message", (raw) => {
    const m = JSON.parse(raw);
    if (m.t === "err") errors.push(name + ": " + m.msg);
    if (m.t !== "state") return; const s = (b.s = m.s); last = s;
    // privacidad: nunca ver cartas ajenas a media mano salvo que seas el crupier al cerrar
    if (!s.handOver) for (const p of s.players) if (p.id !== s.me && p.hole.some((c) => c !== "??")) sawLeak = true;
    if (s.handOver && s.dealerSeesAll && s.players.filter((p) => p.hole.length).every((p) => !p.hole.includes("??"))) sawAll = true;
    if (s.phase === "playing" && s.awaiting && s.dealerId === s.me && !b.dealing) { b.dealing = true; setTimeout(() => { ws.send(JSON.stringify({ t: "deal" })); dealsByDealer++; b.dealing = false; }, 20); }
    if (s.legal && s.toActId === s.me && !b.acting) {
      b.acting = true; const L = s.legal, x = Math.random();
      let a = L.canCheck ? { type: "check" } : { type: "call" };
      if (x < 0.12 && !L.canCheck) a = { type: "fold" }; else if (x < 0.22 && L.canRaise) a = { type: "allin" }; else if (x < 0.4 && L.canRaise) a = { type: "raise", amount: L.minRaiseTo };
      setTimeout(() => { ws.send(JSON.stringify({ t: "act", ...a })); b.acting = false; }, 10);
    }
  });
  return b;
}
const ok = (n, c) => { console.log(c ? "PASS" : "FAIL", n); if (!c) process.exitCode = 1; };
(async () => {
  while (!ready) await new Promise((r) => setTimeout(r, 200));
  // 3 jugadores no pueden empezar
  for (let i = 0; i < 3; i++) { bots.push(bot(names[i], i)); await new Promise((r) => setTimeout(r, 150)); }
  bots[0].ws.send(JSON.stringify({ t: "start" })); await new Promise((r) => setTimeout(r, 300));
  ok("no inicia con 3", last.phase === "lobby" && errors.some((e) => /al menos 4/.test(e)));
  bots.push(bot(names[3], 3)); await new Promise((r) => setTimeout(r, 300));
  bots[1].ws.send(JSON.stringify({ t: "start" })); await new Promise((r) => setTimeout(r, 300));
  ok("solo el anfitrión inicia", last.phase === "lobby");
  bots[0].ws.send(JSON.stringify({ t: "start" }));
  const t0 = Date.now();
  while (last.phase !== "ended" && Date.now() - t0 < 120000) await new Promise((r) => setTimeout(r, 200));
  ok("la partida termina", last.phase === "ended");
  const total = last.players.reduce((s, p) => s + p.chips, 0);
  ok("fichas conservadas (4000)", total === 4000);
  ok("hay ganador", !!last.winnerId && last.players.find((p) => p.id === last.winnerId).chips === 4000);
  ok("el crupier repartió", dealsByDealer > 0);
  ok("nadie vio cartas ajenas a media mano", !sawLeak);
  ok("el crupier vio la mesa completa al cerrar", sawAll);
  ok("quinto jugador no entra a partida en curso", await new Promise((res) => { const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); w.on("open", () => w.send(JSON.stringify({ t: "join", name: "Tarde", token: crypto.randomUUID() }))); w.on("message", (r) => { const m = JSON.parse(r); if (m.t === "err") res(/empez/.test(m.msg)); }); setTimeout(() => res(false), 2000); }));
  console.log("manos jugadas:", last.handNo, "· errores inesperados:", errors.filter((e) => !/al menos 4|anfitrión/.test(e)));
  bots.forEach((b) => b.ws.close()); srv.kill(); process.exit();
})();
