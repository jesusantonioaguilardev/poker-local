# ♠ Póker local

Texas Hold'em multijugador (4 a 8 jugadores) para jugar en **tu red local**. Tú levantas el servidor (Next.js + WebSocket) en tu computadora; los demás entran desde el celular a tu IP. Fichas de juego, sin dinero real.

## Levantarlo en Linux

Necesitas Node.js 18.18 o superior.

```bash
git clone <URL-de-este-repo> poker-local && cd poker-local
npm install
npm run build
npm start
```

La consola imprime algo como:

```
♠ Póker local listo (producción)
   En esta máquina:  http://localhost:3000
   Para los jugadores (misma red):  http://192.168.1.20:3000
```

Cada jugador abre esa dirección (o escanea el QR que sale en la sala de espera) y escribe su nombre. Cambiar el puerto: `PORT=4000 npm start`.

> Usa `npm run build && npm start` (producción). `npm run dev` también funciona, pero Next en modo desarrollo puede avisar de accesos desde otra IP.

Si los celulares no conectan: revisa que estén en la misma red y abre el puerto en el firewall (`sudo ufw allow 3000/tcp`).

## Cómo se juega

1. El primero en entrar es el **anfitrión**. Cuando hay **al menos 4** jugadores, pulsa *Empezar partida*.
2. Todos empiezan con 1000 fichas. Las ciegas empiezan en 10/20 y **suben cada 6 manos** para que la partida termine.
3. **El crupier reparte.** El jugador con el botón **D** es quien pulsa *Repartir* para dar las cartas a todos y luego el flop, el turn y el river. El botón de crupier rota cada mano. Si tarda más de 15 s (o está desconectado), se reparte solo.
4. Apuestas: retirarse, pasar, igualar, subir (con deslizador, ½ bote, bote) y all-in. 45 s por turno; si se acaba el tiempo, pasa o se retira solo.
5. Al terminar cada mano **el crupier ve las cartas de todos** (también las de quien se retiró), como si tuviera la mesa completa. El resto ve solo las manos que llegan al showdown.
6. Gana quien se quede con todas las fichas. El anfitrión puede abrir una *Nueva partida*.

Incluye botes laterales (all-ins de distinto tamaño), empates, reconexión automática si se cae el Wi‑Fi, y espectadores si alguien entra con la partida ya empezada.

## Pruebas

```bash
npm test                 # motor: manos, botes laterales, 200 partidas simuladas
node tests/bots.js       # partida completa con 4 bots por WebSocket (requiere npm run build)
```

## Seguridad

- El servidor es el único que conoce el mazo; a cada jugador solo le llegan sus cartas.
- Es HTTP/WS sin cifrar dentro de tu red local: úsalo en una red de confianza.
- No hay contraseñas ni cuentas; la identidad de cada jugador es un token guardado en su navegador.
