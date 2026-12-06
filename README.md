# CimaExpress

Campamento 4 Oppia

Demo local y simulada de CimaExpress. Cada partida sortea una de las 30 rondas predefinidas y conserva la misma ronda e intento al recargar. La partida local no conecta wallets para jugar, no firma sus acciones y no mueve fondos: el premio de 10 USDC es únicamente una referencia Testnet/simulada. La sección separada «Wallet Varial» permite verificar una conexión y la red Stellar Testnet; no activa firmas ni afecta al juego simulado.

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

Varial se conecta solo tras pulsar **Conectar Varial Testnet** y únicamente acepta el passphrase Testnet. La conexión no solicita firma. El módulo `src/testnet.js` ofrece a futuras integraciones una base inyectable para construir/simular una acción y firmar/enviar solo con invocación explícita; si el envío queda ambiguo o pendiente conserva el hash y exige consultar ese mismo hash antes de permitir otro envío. En T2 no hay operación de contrato, envío activado desde la interfaz ni llamadas a Testnet. Dependencias de red fijadas: `@stellar/varial-sdk` 7.0.0 y `@stellar/stellar-sdk` 17.4.0.
