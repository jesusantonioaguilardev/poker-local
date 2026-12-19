"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const SUIT = { s: "♠", h: "♥", d: "♦", c: "♣" };
const STAGE_NAME = { hole: "las cartas", flop: "el flop", turn: "el turn", river: "el river" };

// crypto.randomUUID() solo existe en https o localhost; por la IP de red (http) hay que generarlo a mano.
function newToken() {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch {}
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function Card({ c, size = "", delay = 0 }) {
  if (!c || c === "??") return <div className={`card back ${size}`} style={{ animationDelay: delay + "ms" }} />;
  const red = c[1] === "h" || c[1] === "d";
  return (
    <div className={`card ${red ? "red" : "blk"} ${size}`} style={{ animationDelay: delay + "ms" }}>
      <span>{c[0] === "T" ? "10" : c[0]}</span><b>{SUIT[c[1]]}</b>
    </div>
  );
}

function useGame() {
  const [s, setS] = useState(null);
  const [conn, setConn] = useState("connecting");
  const [err, setErr] = useState("");
  const [offset, setOffset] = useState(0);
  const ws = useRef(null), retry = useRef(null), closed = useRef(false);

  const send = useCallback((m) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)); }, []);
  const join = useCallback((name) => {
    let token = localStorage.getItem("poker-token");
    try {
      if (!token) { token = newToken(); localStorage.setItem("poker-token", token); }
      localStorage.setItem("poker-name", name); localStorage.setItem("poker-joined", "1");
    } catch { /* navegación privada sin almacenamiento: se juega igual, sin reconexión automática */ token = token || newToken(); }
    if (ws.current?.readyState !== 1) { setErr("Sin conexión con la mesa, espera un momento…"); return; }
    send({ t: "join", name, token });
  }, [send]);

  useEffect(() => {
    closed.current = false;
    const open = () => {
      let sock;
      try { sock = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`); }
      catch { setConn("closed"); retry.current = setTimeout(open, 2000); return; }
      ws.current = sock;
      sock.onopen = () => {
        setConn("open");
        const name = localStorage.getItem("poker-name"), joined = localStorage.getItem("poker-joined") === "1";
        if (name && joined) join(name);
      };
      sock.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === "state") { setS(m.s); setOffset(m.s.now - Date.now()); }
        if (m.t === "err") { setErr(m.msg); setTimeout(() => setErr(""), 3500); if (/ya empezó|llena|nombre|Sesión/.test(m.msg)) localStorage.removeItem("poker-joined"); }
        if (m.t === "left") localStorage.removeItem("poker-joined");
      };
      sock.onclose = () => { setConn("closed"); if (!closed.current) retry.current = setTimeout(open, 1500); };
    };
    open();
    return () => { closed.current = true; clearTimeout(retry.current); ws.current?.close(); };
  }, [join]);

  return { s, conn, err, offset, send, join, setErr };
}

function useCountdown(deadline, offset) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!deadline) { setLeft(0); return; }
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - (Date.now() + offset)) / 1000)));
    tick(); const i = setInterval(tick, 250); return () => clearInterval(i);
  }, [deadline, offset]);
  return left;
}

export default function Page() {
  const g = useGame();
  const { s } = g;
  const joined = !!s && s.players.some((p) => p.id === s.me);
  return (
    <main>
      <header className="top"><h1>♠ Póker local</h1>{joined && <button className="ghost sm" onClick={() => confirm("¿Abandonar la mesa?") && g.send({ t: "leave" })}>Salir</button>}</header>
      {g.err && <div className="toast">{g.err}</div>}
      {!s ? <Connecting g={g} />
        : !joined ? (s.phase === "lobby" ? <Join g={g} /> : <Spectate g={g} />)
        : s.phase === "lobby" ? <Lobby g={g} /> : <Game g={g} />}
      {g.conn === "closed" && <div className="offline">Sin conexión. Reintentando…</div>}
    </main>
  );
}

const Center = ({ children }) => <div className="center">{children}</div>;

function Connecting({ g }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 6000); return () => clearTimeout(t); }, []);
  return (
    <Center>
      <p>{g.conn === "open" ? "Cargando…" : "Conectando con la mesa…"}</p>
      {slow && (
        <div className="help">
          <b>No se logra conectar.</b>
          <ul>
            <li>Verifica que estés en el <b>mismo Wi‑Fi</b> (o en el punto de acceso) que quien tiene el servidor.</li>
            <li>La dirección debe ser la que muestra la consola, por ejemplo <code>http://192.168.43.1:3000</code>.</li>
            <li>Si el Wi‑Fi tiene "aislamiento de clientes", no funcionará: usa un punto de acceso del teléfono.</li>
          </ul>
          <button className="ghost sm" onClick={() => location.reload()}>Reintentar</button>
        </div>
      )}
    </Center>
  );
}

function Join({ g }) {
  const [name, setName] = useState("");
  useEffect(() => setName(localStorage.getItem("poker-name") || ""), []);
  const go = () => { if (!name.trim()) return g.setErr?.("Escribe tu nombre"); g.join(name.trim()); };
  return (
    <div className="panel">
      <h2>Siéntate a la mesa</h2>
      <p className="mut">Texas Hold'em con fichas de juego. {g.s.players.length}/{g.s.max} jugadores en la sala.</p>
      <input value={name} maxLength={16} placeholder="Tu nombre" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} autoFocus />
      <button onClick={go} disabled={g.conn !== "open"}>{g.conn === "open" ? "Entrar" : "Conectando…"}</button>
    </div>
  );
}

function Spectate({ g }) {
  return <><div className="panel"><h2>Partida en curso</h2><p className="mut">Ya empezó, así que solo puedes mirar. Cuando termine, el anfitrión puede abrir una nueva partida.</p></div><Table g={g} spectator /></>;
}

function Lobby({ g }) {
  const { s } = g;
  const [base, setBase] = useState(""), [ips, setIps] = useState([]), [port, setPort] = useState(3000), [qr, setQr] = useState("");
  useEffect(() => {
    (async () => {
      const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
      if (!local) { setBase(location.origin); return; }
      try { const i = await (await fetch("/api/info")).json(); setIps(i.ips); setPort(i.port); setBase(i.ips[0] ? `http://${i.ips[0]}:${i.port}` : location.origin); } catch { setBase(location.origin); }
    })();
  }, []);
  useEffect(() => {
    if (!base) return;
    const make = () => { try { const q = window.qrcode(0, "M"); q.addData(base); q.make(); setQr(q.createDataURL(6, 2)); } catch { setQr(""); } };
    if (window.qrcode) return make();
    const sc = document.createElement("script"); sc.src = "/qrcode.js"; sc.onload = make; document.body.appendChild(sc);
  }, [base]);
  const host = s.me === s.hostId, n = s.players.length, ready = n >= s.min;
  const isLocal = /localhost|127\./.test(base);
  return (
    <>
      <div className="panel">
        <h2>Sala de espera <span className="mut">{n}/{s.max}</span></h2>
        <ul className="plist">{s.players.map((p) => <li key={p.id} className={p.id === s.me ? "me" : ""}>{p.name}{p.id === s.hostId && <em> · anfitrión</em>}{p.id === s.me && <em> · tú</em>}</li>)}</ul>
        {host ? <button disabled={!ready} onClick={() => g.send({ t: "start" })}>{ready ? "Empezar partida" : `Faltan ${s.min - n} jugador(es) para empezar`}</button>
          : <p className="mut">Esperando a que el anfitrión empiece (mínimo {s.min} jugadores)…</p>}
      </div>
      <div className="panel invite">
        <h3>📱 Escanea para unirte</h3>
        <p className="mut">Los demás deben estar en la misma red Wi‑Fi (o conectados a tu punto de acceso).</p>
        {qr && <img src={qr} alt="Código QR para unirse" width="200" height="200" />}
        <div className="url">{base}</div>
        {ips.length > 1 && <select value={base} onChange={(e) => setBase(e.target.value)}>{ips.map((ip) => <option key={ip} value={`http://${ip}:${port}`}>{ip}</option>)}</select>}
        {isLocal && <p className="warn-t">Esa dirección solo funciona en este dispositivo. Escribe aquí la IP de tu red:</p>}
        <input className="urlin" value={base} onChange={(e) => setBase(e.target.value.trim())} placeholder="http://192.168.43.1:3000" inputMode="url" />
        <button className="ghost sm" onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(base).then(() => alert("Enlace copiado"), () => prompt("Copia el enlace:", base)) : prompt("Copia el enlace:", base))}>Copiar enlace</button>
      </div>
    </>
  );
}

function Game({ g }) {
  const { s } = g;
  return <Table g={g} />;
}

function Table({ g, spectator }) {
  const { s, send } = g;
  const left = useCountdown(s.deadline, g.offset);
  const meIdx = s.players.findIndex((p) => p.id === s.me);
  const me = s.players[meIdx];
  const order = spectator || meIdx < 0 ? s.players : [...s.players.slice(meIdx), ...s.players.slice(0, meIdx)];
  const n = order.length;
  const dealer = s.players.find((p) => p.id === s.dealerId);
  const imDealer = s.me === s.dealerId;
  const res = s.results;

  return (
    <>
      <div className="info">
        <span>Mano {s.handNo}</span><span>Ciegas {s.blinds[0]}/{s.blinds[1]}</span>
        <span>{dealer ? `🃏 Crupier: ${dealer.name}${imDealer ? " (tú)" : ""}` : ""}</span>
      </div>

      <div className="felt">
        <div className="center-board">
          <div className="pot">Bote <b>{s.pot}</b></div>
          <div className="board">{[0, 1, 2, 3, 4].map((i) => s.board[i] ? <Card key={s.stage + i} c={s.board[i]} delay={(i < 3 ? i : 0) * 140} /> : <div key={i} className="card slot" />)}</div>
          {s.awaiting && !s.handOver && (
            <div className="deal-box">
              {imDealer
                ? <button className="deal" onClick={() => send({ t: "deal" })}>🃏 Repartir {STAGE_NAME[s.awaiting]}{left ? ` (${left})` : ""}</button>
                : <span className="mut">Esperando a que {dealer?.name} reparta {STAGE_NAME[s.awaiting]}…{left ? ` (${left})` : ""}</span>}
            </div>
          )}
        </div>
        {order.map((p, k) => {
          const a = Math.PI / 2 + (k * 2 * Math.PI) / n;
          const x = 50 + 41 * Math.cos(a), y = 50 + 43 * Math.sin(a);
          const turn = s.toActId === p.id, isD = s.dealerId === p.id, mine = p.id === s.me;
          const win = res && res.pots.some((pt) => pt.winners.some((w) => w.id === p.id));
          const shown = p.hole.length > 0 && !p.hole.includes("??") && !mine;
          return (
            <div key={p.id} className={`seat ${turn ? "turn" : ""} ${p.folded || p.out ? "fold" : ""} ${win ? "win" : ""} ${mine ? "mine" : ""}`} style={{ left: x + "%", top: y + "%" }}>
              {!mine && p.hole.length > 0 && <div className="mini">{p.hole.map((c, i) => <Card key={i} c={c} size="xs" delay={i * 120} />)}</div>}
              <div className="nm">{isD && <i className="btn-d">D</i>}{p.name}{!p.connected && " 📴"}</div>
              <div className="ch">{p.out ? (p.place ? `#${p.place}` : "fuera") : p.chips}{p.allIn && !p.out ? " · ALL-IN" : ""}</div>
              {p.bet > 0 && <div className="bet">{p.bet}</div>}
              {turn && left > 0 && <div className="clock">{left}</div>}
              {shown && res && res.hands[p.id] && <div className="hn">{res.hands[p.id].name}</div>}
            </div>
          );
        })}
      </div>

      {s.dealerSeesAll && <p className="mut c">Como crupier ves todas las cartas de la mesa.</p>}

      {s.handOver && res && s.phase === "playing" && <ResultBanner s={s} left={left} />}
      {s.phase === "ended" && <EndScreen g={g} />}

      {me && !me.out && s.phase === "playing" && (
        <div className="dock">
          <div className="hand">{me.hole.map((c, i) => <Card key={c + i} c={c} size="lg" delay={i * 160} />)}{!me.hole.length && <span className="mut">Aún sin cartas</span>}</div>
          <div className="mychips">Tus fichas: <b>{me.chips}</b>{me.bet > 0 && <> · apostado: <b>{me.bet}</b></>}</div>
          {s.legal ? <Actions s={s} send={send} left={left} /> :
            <div className="wait mut">{me.folded ? "Te retiraste de esta mano" : s.handOver ? "" : s.toActId ? `Turno de ${s.players.find((p) => p.id === s.toActId)?.name}…` : ""}</div>}
        </div>
      )}
      {me?.out && s.phase === "playing" && <p className="mut c">Quedaste eliminado (puesto #{me.place}). Puedes seguir mirando.</p>}
      <Log lines={s.log} />
    </>
  );
}

function Actions({ s, send, left }) {
  const L = s.legal;
  const [to, setTo] = useState(L.minRaiseTo);
  useEffect(() => setTo(L.minRaiseTo), [L.minRaiseTo, s.handNo, s.stage]);
  const me = s.players.find((p) => p.id === s.me);
  const clamp = (v) => Math.max(L.minRaiseTo, Math.min(L.maxRaiseTo, Math.round(v)));
  const pot = s.pot;
  return (
    <div className="actions">
      <div className="row3">
        <button className="ghost" onClick={() => send({ t: "act", type: "fold" })}>Retirarse</button>
        {L.canCheck ? <button onClick={() => send({ t: "act", type: "check" })}>Pasar</button>
          : <button onClick={() => send({ t: "act", type: "call" })}>Igualar {L.toCall}{L.toCall >= me.chips ? " (all-in)" : ""}</button>}
        {L.canRaise && <button className="warn" onClick={() => send({ t: "act", type: "allin" })}>All-in {L.maxRaiseTo}</button>}
      </div>
      {L.canRaise && L.maxRaiseTo > L.minRaiseTo && (
        <div className="raise">
          <div className="quick">
            <button className="ghost sm" onClick={() => setTo(clamp(s.currentBet + pot / 2))}>½ bote</button>
            <button className="ghost sm" onClick={() => setTo(clamp(s.currentBet + pot))}>Bote</button>
            <button className="ghost sm" onClick={() => setTo(L.minRaiseTo)}>Mín.</button>
          </div>
          <input type="range" min={L.minRaiseTo} max={L.maxRaiseTo} step={s.blinds[0]} value={to} onChange={(e) => setTo(clamp(+e.target.value))} />
          <button onClick={() => send({ t: "act", type: "raise", amount: to })}>{s.currentBet ? "Subir a" : "Apostar"} {to}</button>
        </div>
      )}
      {left > 0 && <div className="mut c">Te quedan {left}s</div>}
    </div>
  );
}

function ResultBanner({ s, left }) {
  const r = s.results;
  return (
    <div className="result">
      {r.byFold ? <div><b>{r.pots[0].winners[0].name}</b> gana {r.pots[0].amount} · todos se retiraron</div>
        : r.pots.map((p, i) => <div key={i}>{r.pots.length > 1 && <small>{i === 0 ? "Bote principal" : `Lateral ${i}`} ({p.amount}): </small>}<b>{p.winners.map((w) => w.name).join(" y ")}</b> · {p.winners[0].hand}</div>)}
      <div className="mut">Siguiente mano en {left}s…</div>
    </div>
  );
}

function EndScreen({ g }) {
  const { s, send } = g;
  const rank = [...s.players].sort((a, b) => (a.place || 99) - (b.place || 99));
  const w = s.players.find((p) => p.id === s.winnerId);
  return (
    <div className="panel end">
      <h2>🏆 {w ? `${w.name} gana la partida` : "Fin de la partida"}</h2>
      <ol>{rank.map((p) => <li key={p.id}>{p.name} <span className="mut">{p.place === 1 ? `· ${p.chips} fichas` : ""}</span></li>)}</ol>
      {s.me === s.hostId ? <button onClick={() => send({ t: "newgame" })}>Nueva partida</button> : <p className="mut">El anfitrión puede abrir una nueva partida.</p>}
    </div>
  );
}

function Log({ lines }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="log">
      <button className="ghost sm" onClick={() => setOpen(!open)}>{open ? "Ocultar historial" : "Historial"}</button>
      {open && <ul>{[...lines].reverse().map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}
