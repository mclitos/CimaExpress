# CimaExpress Soroban catalog scaffold

Rust contract scaffold pinned to Soroban SDK 28.0.0. The public `route_count`, `round_count`, `route`, and `round` methods expose the bounded canonical catalog without sponsor initialization. Catalog IDs are 1–8 and 1–30; out-of-range reads return `None`. No funding, token custody, or lifecycle behavior is implemented in T1.

## Commands

From the workspace root:

- Native SDK tests: `cargo test --locked --offline --manifest-path contract/Cargo.toml`
- Compile Soroban Wasm with Stellar CLI 25.2 or newer and the `wasm32v1-none` Rust target: `cd contract && CARGO_NET_OFFLINE=true stellar contract build --locked` (requires cached dependencies for offline mode).
- Cross-language parity check: `./contract/scripts/check-catalog-parity.js`

The parity script imports the current frontend catalog and rounds and compares them with a native dump built from the catalog shared by the contract's public methods. Run it from the complete workspace; native Rust tests do not read frontend files.
