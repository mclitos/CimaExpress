# CimaExpress Soroban contract

Rust contract pinned to Soroban SDK 28.0.0. The public `route_count`, `round_count`, `route`, and `round` methods expose the bounded canonical catalog; catalog reads remain available without reading funding state. Catalog IDs are 1–8 and 1–30; out-of-range reads return `None`.

## Local funding and custody (T2)

The constructor fixes one sponsor address, one asset contract address, a positive integer prize amount, and a positive integer entry stake (all integer base units). The public `entry_stake()` read returns the immutable stake. These are deployment inputs, not defaults: verify an asset and its issuer on the intended network before configuring it. No real token address is selected or deployed by this repository. Amounts use the token's integer base units.

The sponsor must approve the contract with a bounded amount and ledger expiration, then call `fund(sponsor, amount)`. Funding uses the token contract's `transfer_from` with the CimaExpress contract as spender; only a successful transfer is recorded. A direct token transfer to the contract is visible in `token_balance` but never increases `available`. `withdraw_available(sponsor, amount)` requires sponsor authorization and transfers only from available funds to the configured sponsor. Both amounts must be positive.

`balance()` reports `available`, `reserved`, `pending`, and the actual configured-token balance. This lifecycle initializes reserved and pending to zero, updates reservations atomically, and keeps pending at zero. Events are emitted for successful funding and withdrawal. Failed authorization, allowance, transfer, or accounting checks roll back token and contract state under Soroban transaction atomicity.

All configuration, custody accounting, the monotonic round-ID counter, active-round pointer, and per-round result records use persistent storage. Access refreshes live entries to a 200,000-ledger TTL when they are within 100,000 ledgers of expiry. Round records retain `Won`, `Lost`, or `Expired` state. A win is paid directly to the invited wallet during submission; the existing reservation is consumed and the round is closed in that same atomic transaction. A loss leaves the prize in `reserved` for the entire remaining life of the round, keeping it unavailable for sponsor withdrawal while the round remains active. Anyone can expire the overdue round; expiration returns the reservation to available and pays nobody. The `pending` balance remains zero in this lifecycle. Round IDs start at 1,000,000 and are checked for overflow, separate from the 1–30 catalog IDs.

Persistent entries are still subject to Soroban archival. The contract can extend a live entry, but cannot revive an entry that has been archived or permanently pruned during an ordinary invocation. The storage provider/maintainer must monitor TTL and submit Soroban restore operations for the configuration/accounting keys, ID/active keys, and every round record before they are needed; restore archived entries before invoking contract methods. Restore preserves the stored values and does not reset round results or IDs. Do not rely on temporary storage for round state or prize entitlements. The SDK tests exercise persistent records and verify reads/updates preserve round state; the required external restore cadence is an operational responsibility.

### Local round lifecycle (T3)

`open_round(sponsor, catalog_id, invited, deadline)` is sponsor-authorized, requires one of the 30 catalog rounds, a future Unix timestamp, sufficient available funds, and no existing unresolved round. It returns a unique contract round ID, reserves exactly the configured integer prize, and leaves the canonical catalog unchanged. `round_result(id)` exposes that round's catalog ID, invitation, deadline, status, selected route, and winner for clients/UI. `submit(id, invited, position)` requires the invited wallet's authorization, accepts a position 0–2 strictly before the deadline, and computes the result from the ordered canonical catalog and route outcome. Every valid attempt charges the same fixed entry stake; wrong-player, invalid-position, expired, or otherwise rejected attempts do not charge. The player-to-contract entry transfer and all state changes are atomic. The entry is added to sponsor `available` on every valid attempt. A loss marks the last result `Lost` and keeps the original prize reservation intact while the round remains active; retries charge another fixed entry without requiring available funds to re-reserve the prize. A win marks the round `Won`, consumes the reserved prize to pay the invited wallet in the same transaction, and frees the active slot; the prize is never pending or claimable later. `expire(id)` is permissionless at or after the deadline for an unresolved round (including one with prior losses); it returns the reservation to available and frees the slot. Callers receive nothing.

Events: `fund` and `withdraw` report token movements; `reserve` records the opening reservation; `resolve` reports each selected route/result or expiration; `release` identifies the reservation returned to available on expiration; `expire` identifies expiration. A winning submission transfers both the entry from the player and the reserved prize to the player; a losing submission transfers only the entry.

The constructor prevents an initialization race: there is no separately callable initialize method; Soroban supplies sponsor, asset, prize, and entry-stake arguments atomically at registration. A deployment must supply both positive integer amounts; T8 does not deploy or select live network configuration.

## Commands

From the workspace root:

- Native SDK tests: `cargo test --locked --offline --manifest-path contract/Cargo.toml`
- Compile Soroban Wasm with Stellar CLI 25.2 or newer and the `wasm32v1-none` Rust target: `cd contract && CARGO_NET_OFFLINE=true stellar contract build --locked` (requires cached dependencies for offline mode).
- Cross-language parity check: `./contract/scripts/check-catalog-parity.js`

The parity script imports the current frontend catalog and rounds and compares them with a native dump built from the catalog shared by the contract's public methods. Run it from the complete workspace; native Rust tests do not read frontend files.
