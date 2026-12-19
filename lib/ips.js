const os = require("os");
// IPs de la red local, las más probables primero (192.168.x.y antes que VPN/adaptadores virtuales).
module.exports = function lanIps() {
  const rank = (ip) => {
    const [a, b, , d] = ip.split(".").map(Number);
    const priv = a === 192 && b === 168 ? 0 : a === 10 ? 1 : a === 172 && b >= 16 && b <= 31 ? 2 : 3;
    return priv + (d === 1 ? 4 : 0);
  };
  try {
    return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address).sort((x, y) => rank(x) - rank(y));
  } catch { return []; }
};
