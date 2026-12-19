// Servidor: Next.js (interfaz) + WebSocket (/ws) con la mesa de póker. Uso: npm run build && npm start
const http = require("http");
const next = require("next");
const { WebSocketServer } = require("ws");
const { Table } = require("./lib/poker");

const dev = process.env.NODE_ENV !== "production";
const port = parseInt(process.env.PORT, 10) || 3000;
const app = next({ dev, hostname: "0.0.0.0", port });
const handle = app.getRequestHandler();

const TURN_MS = 45_000;          // tiempo para jugar
const DEAL_MS = 15_000;          // tiempo para que el crupier reparta antes de que se reparta solo
const AUTO_DEAL_MS = 2_000;      // reparto automático si el crupier no está / todos están all-in
const NEXT_HAND_MS = 8_000;      // pausa entre manos

const SPEED = process.env.POKER_FAST ? 0.03 : 1; // solo para pruebas automáticas
const table = new Table();
const socks = new Map();         // ws -> playerId
let timer = null, deadline = null, mode = null;

const sockOf = (id) => [...socks].filter(([, pid]) => pid === id).map(([ws]) => ws);
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));

function broadcast() {
  for (const [ws, pid] of socks) send(ws, { t: "state", s: { ...table.view(pid), deadline, mode, now: Date.now() } });
  // espectadores sin asiento ven la mesa sin cartas privadas
  for (const ws of wss.clients) if (!socks.has(ws)) send(ws, { t: "state", s: { ...table.view(null), deadline, mode, now: Date.now() } });
}

function schedule() {
  clearTimeout(timer); timer = null; deadline = null; mode = null;
  if (table.phase !== "playing") return;
  let ms, fn;
  if (table.handOver) { mode = "next"; ms = NEXT_HAND_MS; fn = () => table.startHand(); }
  else if (table.awaiting) {
    const dp = table.dealerPlayer, away = !dp || !dp.connected || dp.out || dp.gone;
    const runout = table.stage !== "preflop" && table.players.filter((p) => table.canAct(p)).length < 2;
    mode = "deal"; ms = away || runout ? AUTO_DEAL_MS : DEAL_MS; fn = () => table.deal();
  } else if (table.toAct >= 0) {
    const p = table.players[table.toAct];
    mode = "turn"; ms = p.connected ? TURN_MS : 4000;
    fn = () => { const L = table.legalFor(p); table.act(p.id, { type: L.canCheck ? "check" : "fold" }); };
  } else return;
  ms = Math.max(30, Math.round(ms * SPEED));
  deadline = Date.now() + ms;
  timer = setTimeout(() => { fn(); update(); }, ms);
}
function update() { schedule(); broadcast(); }

/* ---------- WebSocket ---------- */
const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });

wss.on("connection", (ws) => {
  ws.isAlive = true; ws.on("pong", () => (ws.isAlive = true));
  broadcast();
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    const err = (msg) => send(ws, { t: "err", msg });
    let pid = socks.get(ws);

    if (m.t === "join") {
      const token = String(m.token || "");
      if (!/^[0-9a-f-]{36}$/.test(token)) return err("Sesión no válida");
      const prev = table.players.find((p) => p.token === token);
      if (prev) { // reconexión
        for (const old of sockOf(prev.id)) if (old !== ws) { socks.delete(old); old.close(); }
        prev.connected = true; socks.set(ws, prev.id); return update();
      }
      const r = table.addPlayer(m.name, token);
      if (r.error) return err(r.error);
      socks.set(ws, r.player.id); table.say(`${r.player.name} se sentó a la mesa`); return update();
    }
    if (!pid) return err("Únete primero");
    const me = table.players.find((p) => p.id === pid);
    if (!me) return;

    let r = {};
    switch (m.t) {
      case "start": r = me.id === table.hostId ? table.start() : { error: "Solo el anfitrión inicia" }; break;
      case "deal": r = table.deal(pid); break;
      case "act": r = table.act(pid, { type: String(m.type), amount: m.amount }); break;
      case "newgame": r = me.id === table.hostId && table.phase === "ended" ? (table.newGame(), {}) : { error: "No disponible" }; break;
      case "leave": table.removePlayer(pid); socks.delete(ws); send(ws, { t: "left" }); return update();
      default: return;
    }
    if (r?.error) return err(r.error);
    update();
  });

  ws.on("close", () => {
    const pid = socks.get(ws); socks.delete(ws);
    const p = table.players.find((x) => x.id === pid);
    if (p && !sockOf(pid).length) {
      p.connected = false;
      if (table.phase === "lobby") table.removePlayer(pid); // en la sala, al desconectar se libera el asiento
    }
    update();
  });
});

setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 20_000);

/* ---------- HTTP ---------- */
app.prepare().then(() => {
  const upgradeNext = app.getUpgradeHandler?.();
  const server = http.createServer((req, res) => handle(req, res));
  server.on("upgrade", (req, socket, head) => {
    const { pathname } = new URL(req.url, "http://x");
    if (pathname === "/ws") wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    else if (upgradeNext) upgradeNext(req, socket, head);
    else socket.destroy();
  });
  server.listen(port, "0.0.0.0", () => {
    const ips = require("./lib/ips")();
    console.log(`\n♠ Póker local listo (${dev ? "desarrollo" : "producción"})`);
    console.log("   En esta máquina:  http://localhost:" + port);
    for (const ip of ips) console.log("   Para los jugadores (misma red):  http://" + ip + ":" + port);
    console.log("   Se necesitan 4 a 8 jugadores. El primero en entrar es el anfitrión.\n");
  });
});
