# CimaExpress

Campamento 4 Oppia · Reto de rutas sobre Stellar Testnet.

CimaExpress es un juego corto para hacer en vivo: el sponsor fondea un premio en XLM de prueba, abre una ronda con tres rutas posibles y la persona invitada elige una. Si la ruta elegida llega a la cima dentro de los límites, el premio se paga **en la misma transacción** a su wallet. Si falla, puede volver a intentarlo pagando otra entrada.

Todo ocurre en **Stellar Testnet**. Los XLM no tienen valor real.

## Jugar, paso a paso

1. **Abrí el juego** en el navegador donde tengas la extensión **Varial** instalada.
2. En Varial, elegí la red **Stellar Testnet**. Sin Testnet el juego no conecta: no se acepta Mainnet.
3. Pulsá **Conectar Varial Testnet**, en la tarjeta *Wallet Varial*. Solo comparte tu dirección pública; no firma nada todavía.
4. Como sponsor, pulsá **Preparar la próxima ronda**. Ese botón hace tres cosas: autoriza al contrato para usar tus XLM, lo fondea con **100 XLM** la primera vez, y **abre una ronda** con una combinación sorteada, vos como wallet invitada y **30 minutos** de plazo. Vas a firmar en Varial los pasos que la app te indique. Mientras haya una ronda abierta, el botón queda deshabilitado y muestra **«Ronda abierta · ID …»**.
5. **Elegí una ruta** entre las tres que aparecen y pulsá **Confirmar ruta**. Esa firma cobra la entrada de **0,5 XLM** y envía tu jugada al contrato.
6. **Resultado:** si la ruta llega a la cima, el contrato te transfiere el premio de **5 XLM** en la misma transacción y el modal muestra el premio acreditado con su hash. Si falla, el modal dice **«Perdiste»** y podés volver a intentarlo confirmando otra ruta: cada intento vuelve a costar 0,5 XLM.
7. **Una ronda por vez.** La ronda sigue abierta hasta que alguien gana o vencen los 30 minutos. Cuando termina, el botón del sponsor se habilita para abrir la siguiente.

La entrada siempre queda en el fondo del contrato, ganes o pierdas. El premio reservado se paga solo al ganador, y si la ronda vence sin ganador vuelve al saldo disponible del sponsor.

## Cómo funciona el dinero

| Paso | Quién firma | Qué pasa en la cadena |
|---|---|---|
| Fondear | Sponsor | Autoriza el gasto al contrato y lo fondea con `approve` + `transfer_from`. El contrato guarda el saldo disponible |
| Abrir ronda | Sponsor | Reserva el premio de 5 XLM para esa ronda y la deja abierta 30 minutos |
| Jugar | Jugador invitado | Paga la entrada de 0,5 XLM y el contrato valida la ruta en la misma invocación |
| Ganar | — | El contrato transfiere el premio de 5 XLM a la wallet del jugador y cierra la ronda |
| Perder | — | La entrada queda en el fondo y el premio sigue reservado para otro intento |
| Vencer | Cualquiera | La ronda vencida no acepta jugadas y el premio vuelve al saldo disponible del sponsor |

Reglas fijadas al desplegar: premio de **50 000 000 stroops** (5 XLM) y entrada de **5 000 000 stroops** (0,5 XLM) por intento, sin aumentos ni acumulación. Solo la wallet invitada puede jugar, y solo una vez por firma.

## Contrato desplegado

- **Red:** Stellar Testnet
- **Contrato:** [`CB5M3VIWWFNV3FDOC6JL6CCGGYOUX34YLR3D4HFSUVOUFJSQCE5EOHGA`](https://stellar.expert/explorer/testnet/contract/CB5M3VIWWFNV3FDOC6JL6CCGGYOUX34YLR3D4HFSUVOUFJSQCE5EOHGA)
- **Sponsor:** `GDHQANRPHLMO4444YQZC46JY7EM4FDSOU6UICLGWTFCILGBGH2LRUPIW`
- **Activo:** XLM nativo de Testnet (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`)
- **Código:** `contract/` en este repositorio

Evidencia de una ronda real: la ronda `1000000` quedó en estado `Won`, con el premio pagado a la wallet ganadora en la misma transacción de la jugada.

La creación del contrato y todas sus transacciones se pueden revisar en la página del contrato en Stellar Expert, enlazada arriba. El saldo y el historial de movimientos confirmados también están en [la página de transparencia](https://mclitos.github.io/CimaExpress/transparencia.html), que los lee de Testnet sin conectar wallet.

## Ejecutar en local

Requisitos: Node.js 22.12 o superior, npm y la extensión Varial con Stellar Testnet.

```sh
npm ci
VITE_CIMA_TESTNET_VERIFIED=true \
VITE_CIMA_CONTRACT_ID=CB5M3VIWWFNV3FDOC6JL6CCGGYOUX34YLR3D4HFSUVOUFJSQCE5EOHGA \
VITE_CIMA_SPONSOR=GDHQANRPHLMO4444YQZC46JY7EM4FDSOU6UICLGWTFCILGBGH2LRUPIW \
VITE_CIMA_PRIZE_STROOPS=50000000 \
VITE_CIMA_ENTRY_STROOPS=5000000 \
npm run dev
```

Sin esas variables la aplicación no inventa datos: muestra qué configuración falta y no permite operar.

Para preparar un despliegue nuevo, `deploy.html` sube el Wasm verificado y crea el contrato pidiendo las firmas en Varial.

## Transparencia

El enlace **Ver transparencia del contrato** abre una página de solo lectura: no pide conectar una wallet, no firma y no envía transacciones. Consulta el saldo nativo XLM en el SAC, el desglose `available` / `reserved` / `pending` del método `balance()` y los movimientos directamente de los eventos del contrato `fund`, `withdraw`, `reserve`, `resolve`, `release` y `expire`. No depende de que el SAC emita eventos `transfer`. Cada movimiento incluye su ledger, el ID de ronda cuando el evento lo trae y un enlace al hash de transacción en Stellar Expert Testnet; importes y stroops se leen de los valores emitidos por el contrato. `resolve` no emite un importe monetario y se muestra como tal, sin inferirlo.

El historial consulta los últimos 3 000 ledgers disponibles en el RPC de Testnet; no es el historial completo. Sin configuración verificada del contrato, o si falla una lectura, la página muestra un error en lugar de inventar saldos o movimientos.

## Comprobar

```sh
npm test        # pruebas de Node y del navegador con dobles locales
npm run build
cargo test --locked --offline --manifest-path contract/Cargo.toml
./contract/scripts/check-parity.js 2>/dev/null || ./contract/scripts/check-catalog-parity.js
```

Las pruebas del contrato cubren el cobro de la entrada, la devolución cuando la jugada falla, el pago inmediato del premio, el vencimiento y el rechazo de jugadas no autorizadas. Las del navegador usan dobles: no firman ni envían transacciones reales.

## Cómo se juega

El mapa del Chirripó es el tablero. Cada ruta muestra el costo de sus tramos y nada más: los totales y la respuesta correcta permanecen ocultos hasta firmar. Una ruta gana si llega a la cima con **hasta 7 movimientos y hasta 8 de energía**.

Al terminar, la aplicación muestra el resultado solo cuando Stellar lo confirma: si gana, el premio acreditado y el hash; si pierde, el tramo donde se quedó sin margen.

## Estado

El juego y la página de transparencia están preparados para Stellar Testnet con configuración explícita. La página pública refleja el contrato configurado en tiempo de build; su historial de eventos está limitado a los últimos 5 000 ledgers consultados.
