# CimaExpress

Campamento 4 Oppia

Demo local y simulada de CimaExpress. Cada partida sortea una de las 30 rondas predefinidas y conserva la misma ronda e intento al recargar. La partida local no conecta wallets para jugar, no firma sus acciones y no mueve fondos; sus importes son solo referencias simuladas y no representan una configuración on-chain. La sección separada «Wallet Varial» permite verificar una conexión y la red Stellar Testnet; no activa firmas ni afecta al juego simulado.

## Requisitos

- Node.js 20.19+ o 22.12+ (compatible con Vite 8)
- npm 10+
- Para `npm test`: Python 3, paquete `playwright` de Python y Google Chrome instalado

## Desarrollo y comprobaciones

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Vite muestra la URL local al iniciar `npm run dev`. La demo sortea y conserva una ronda y una sola jugada en este navegador mediante almacenamiento local. **Reiniciar demo** borra el intento y sortea una ronda nueva. Si el navegador bloquea almacenamiento, el juego sigue funcionando en la pestaña actual y avisa que el intento no sobrevivirá a una recarga. No es estado canónico de Testnet.

Varial se conecta solo tras pulsar **Conectar Varial Testnet** y únicamente acepta el passphrase Testnet. La conexión no solicita firma. El cliente Testnet/Soroban en `src/contract.js` y `src/round-client.js` requiere configuración de despliegue explícita y verificada, limita el activo al SAC nativo XLM `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`, y expresa importes en stroops. La configuración no contiene un premio predeterminado. Los reads no firman; las primitivas disponibles preparan/simulan lecturas, aprobación acotada, fondeo, apertura y cobro del ganador. La jugada del jugador queda deshabilitada hasta resolver en un cambio separado la entrada XLM por intento y su ABI de contrato. Los envíos explícitos conservan hash y expiración pendientes entre recargas y consultan el mismo hash antes de permitir otro envío. Aún no hay despliegue, llamada RPC real ni envío activado desde la interfaz. Dependencias fijadas: `@stellar/varial-sdk` 7.0.0 y `@stellar/stellar-sdk` 17.4.0.
