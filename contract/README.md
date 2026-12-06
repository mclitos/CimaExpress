# CimaExpress Soroban contract

Rust contract pinned to Soroban SDK 28.0.0. The public `route_count`, `round_count`, `route`, and `round` methods expose the bounded canonical catalog; catalog reads remain available without reading funding state. Catalog IDs are 1–8 and 1–30; out-of-range reads return `None`.

## Local funding and custody (T2)

The constructor fixes one sponsor address, one issued-asset contract address, and a positive integer prize amount. These are deployment inputs, not defaults: verify an asset and its issuer on the intended network before configuring it. No real token address is selected or deployed by this repository. Amounts use the token's integer base units.

The sponsor must approve the contract with a bounded amount and ledger expiration, then call `fund(sponsor, amount)`. Funding uses the token contract's `transfer_from` with the CimaExpress contract as spender; only a successful transfer is recorded. A direct token transfer to the contract is visible in `token_balance` but never increases `available`. `withdraw_available(sponsor, amount)` requires sponsor authorization and transfers only from available funds to the configured sponsor. Both amounts must be positive.

`balance()` reports `available`, `reserved`, `pending`, and the actual configured-token balance. T2 initializes reserved and pending to zero; later lifecycle operations must update this accounting atomically. Events are emitted for successful funding and withdrawal. Failed authorization, allowance, transfer, or accounting checks roll back token and contract state under Soroban transaction atomicity.

Configuration/accounting currently use instance storage and refresh its TTL on access (threshold 100,000 ledgers, extension to 200,000). This preserves T2 state while the contract is used, not indefinitely: callers must restore instance storage before expiry if the network's TTL lifecycle allows it. T3 must choose durable persistent storage for each unresolved round/winner/claim state, refresh its TTL while live, and ensure pending winnings plus duplicate-claim protection remain recoverable across expiration; a winning liability must not be swept back to available merely because a TTL expires. The balance accounting must migrate or be extended consistently with that lifecycle.

The constructor prevents an initialization race: there is no separately callable initialize method; Soroban supplies constructor arguments atomically at registration.

## Commands

From the workspace root:

- Native SDK tests: `cargo test --locked --offline --manifest-path contract/Cargo.toml`
- Compile Soroban Wasm with Stellar CLI 25.2 or newer and the `wasm32v1-none` Rust target: `cd contract && CARGO_NET_OFFLINE=true stellar contract build --locked` (requires cached dependencies for offline mode).
- Cross-language parity check: `./contract/scripts/check-catalog-parity.js`

The parity script imports the current frontend catalog and rounds and compares them with a native dump built from the catalog shared by the contract's public methods. Run it from the complete workspace; native Rust tests do not read frontend files.
