# CimaExpress

Campamento 4 Oppia

Demo local y simulada de CimaExpress. Cada partida sortea una de las 30 rondas predefinidas y conserva la misma ronda e intento al recargar. No conecta wallet, no firma operaciones y no mueve fondos: el premio de 10 USDC es únicamente una referencia Testnet/simulada.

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
