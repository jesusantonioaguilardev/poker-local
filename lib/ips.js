const os = require("os");
// IPs de la red local, las más probables primero (192.168.x.y antes que VPN/adaptadores virtuales).
module.exports = function lanIps() {
  const rank = (ip) => {
    const [a, b, , d] = ip.split(".").map(Number);
    const priv = a === 192 && b === 168 ? 0 : a === 10 ? 1 : a === 172 && b >= 16 && b <= 31 ? 2 : 3;
    return priv + (d === 1 ? 4 : 0);
  };
  let found = [];
  try { // en Termux/Android os.networkInterfaces() puede lanzar un error
    found = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address).sort((x, y) => rank(x) - rank(y));
  } catch {}
  const manual = (process.env.HOST_IP || "").split(",").map((s) => s.trim()).filter((s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s));
  // Si no se detecta nada (típico con el punto de acceso del teléfono) se ofrecen las IP habituales del hotspot.
  const hotspot = found.length ? [] : ["192.168.43.1", "172.20.10.1", "192.168.137.1"];
  return [...new Set([...manual, ...found, ...hotspot])];
};
