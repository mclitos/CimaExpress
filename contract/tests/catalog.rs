use cimaexpress_contract::{BalanceBreakdown, CimaExpress, CimaExpressClient};
use soroban_sdk::{contract, contractimpl, contracttype, testutils::{Address as _, Events as _, Ledger as _}, token, Address, Env};

#[contracttype]
#[derive(Clone)]
enum FailingTokenKey { Balance(Address), Reject }

#[contract]
struct FailingToken;

#[contractimpl]
impl FailingToken {
    pub fn mint(env: Env, to: Address, amount: i128) {
        let key = FailingTokenKey::Balance(to.clone());
        let value: i128 = env.storage().persistent().get(&key).unwrap_or(0);
        env.storage().persistent().set(&key, &(value + amount));
    }
    pub fn reject_transfers(env: Env, reject: bool) {
        env.storage().persistent().set(&FailingTokenKey::Reject, &reject);
    }
    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage().persistent().get(&FailingTokenKey::Balance(id)).unwrap_or(0)
    }
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        assert!(!env.storage().persistent().get(&FailingTokenKey::Reject).unwrap_or(false), "payout rejected");
        let from_key = FailingTokenKey::Balance(from.clone());
        let to_key = FailingTokenKey::Balance(to.clone());
        let from_balance: i128 = env.storage().persistent().get(&from_key).unwrap_or(0);
        let to_balance: i128 = env.storage().persistent().get(&to_key).unwrap_or(0);
        assert!(from_balance >= amount);
        env.storage().persistent().set(&from_key, &(from_balance - amount));
        env.storage().persistent().set(&to_key, &(to_balance + amount));
    }
    pub fn transfer_from(env: Env, _spender: Address, from: Address, to: Address, amount: i128) {
        Self::transfer(env.clone(), from, to, amount);
    }
}

fn setup<'a>(env: &'a Env) -> (CimaExpressClient<'a>, Address, Address, token::StellarAssetClient<'a>) {
    let sponsor = Address::generate(env);
    let admin = Address::generate(env);
    let token_id = env.register_stellar_asset_contract_v2(admin);
    let token_address = token_id.address();
    let contract_id = env.register(CimaExpress, (sponsor.clone(), token_address.clone(), 25_i128, 5_i128));
    let client = CimaExpressClient::new(env, &contract_id);
    let token = token::StellarAssetClient::new(env, &token_address);
    (client, sponsor, token_address, token)
}

fn client(env: &Env) -> CimaExpressClient<'_> {
    setup(env).0
}

#[test]
fn round_ids_are_unique_catalog_is_not_round_state_and_only_sponsor_opens() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _, token) = setup(&env);
    let contract_id = client.address.clone();
    token.mint(&sponsor, &100);
    token.approve(&sponsor, &contract_id, &100, &100);
    client.fund(&sponsor, &100);
    let invited = Address::generate(&env);
    env.ledger().with_mut(|ledger| ledger.timestamp = 100);
    let before = client.balance();
    let events_before = env.events().all();
    env.set_auths(&[]);
    assert!(client.try_open_round(&sponsor, &1, &invited, &200).is_err());
    assert_eq!(client.balance(), before);
    assert_eq!(env.events().all(), events_before);
    env.mock_all_auths();

    assert!(client.try_open_round(&Address::generate(&env), &1, &invited, &200).is_err());
    assert_eq!(client.balance().available, 100);
    let first = client.open_round(&sponsor, &1, &invited, &200);
    assert_ne!(first, 1);
    assert_eq!(client.balance().available, 75);
    assert_eq!(client.balance().reserved, 25);
    assert!(client.try_withdraw_available(&sponsor, &76).is_err());
    assert!(client.try_open_round(&sponsor, &2, &invited, &200).is_err());
    assert_eq!(first, 1_000_000);
    assert_eq!(client.round_result(&first).unwrap().catalog_id, 1);
    assert_eq!(client.round(&1).unwrap().id, 1);
    assert_eq!(client.balance().reserved, 25);
}

#[test]
fn constructor_rejects_nonpositive_entry_stake_without_registering_contract() {
    let env = Env::default();
    let sponsor = Address::generate(&env);
    let admin = Address::generate(&env);
    let token_id = env.register_stellar_asset_contract_v2(admin);
    let asset = token_id.address();

    for invalid_stake in [0_i128, -1_i128] {
        let attempt = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(CimaExpress, (sponsor.clone(), asset.clone(), 25_i128, invalid_stake))
        }));
        assert!(attempt.is_err(), "entry stake {invalid_stake} must be rejected");
    }

    // A valid registration after both failed constructors exposes only its own initialized state.
    let id = env.register(CimaExpress, (sponsor, asset, 25_i128, 5_i128));
    let client = CimaExpressClient::new(&env, &id);
    assert_eq!(client.entry_stake(), 5);
    assert_eq!(client.balance().available, 0);
    assert_eq!(client.balance().reserved, 0);
    assert_eq!(client.balance().pending, 0);
}

#[test]
fn unpaid_submit_rolls_back_then_correct_retry_charges_once() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _, token) = setup(&env);
    let contract_id = client.address.clone();
    let player = Address::generate(&env);
    token.mint(&sponsor, &50);
    token.approve(&sponsor, &contract_id, &50, &100);
    client.fund(&sponsor, &50);
    env.ledger().with_mut(|ledger| ledger.timestamp = 100);
    let id = client.open_round(&sponsor, &1, &player, &200);
    let open_record = client.round_result(&id).unwrap();
    let before = client.balance();
    let sponsor_tokens_before = token.balance(&sponsor);
    let player_tokens_before = token.balance(&player);
    let contract_tokens_before = token.balance(&contract_id);

    env.ledger().with_mut(|ledger| ledger.timestamp = 199);
    assert!(client.try_submit(&id, &player, &0).is_err());
    assert_eq!(client.round_result(&id).unwrap(), open_record);
    assert_eq!(client.balance(), before);
    assert_eq!(token.balance(&sponsor), sponsor_tokens_before);
    assert_eq!(token.balance(&player), player_tokens_before);
    assert_eq!(token.balance(&contract_id), contract_tokens_before);
    assert!(client.try_open_round(&sponsor, &2, &Address::generate(&env), &300).is_err(), "failed submit must leave active slot occupied");

    token.mint(&player, &5);
    client.submit(&id, &player, &0);
    assert_eq!(client.round_result(&id).unwrap().status, cimaexpress_contract::RoundStatus::Won);
    assert_eq!(client.balance().available, before.available + 5);
    assert_eq!(client.balance().reserved, 0);
    assert_eq!(client.balance().pending, 25);
    assert_eq!(token.balance(&sponsor), sponsor_tokens_before);
    assert_eq!(token.balance(&player), 0);
    assert_eq!(token.balance(&contract_id), contract_tokens_before + 5);
    let charged = client.balance();
    assert!(client.try_submit(&id, &player, &0).is_err());
    assert_eq!(client.balance(), charged);
    assert_eq!(token.balance(&contract_id), contract_tokens_before + 5);
}

#[test]
fn correct_submission_is_invited_before_deadline_and_claim_is_recipient_bound() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _, token) = setup(&env);
    let contract_id = client.address.clone();
    let invited = Address::generate(&env);
    let attacker = Address::generate(&env);
    token.mint(&sponsor, &50);
    token.approve(&sponsor, &contract_id, &50, &100);
    client.fund(&sponsor, &50);
    env.ledger().with_mut(|ledger| ledger.timestamp = 100);
    let id = client.open_round(&sponsor, &1, &invited, &200);
    token.mint(&invited, &5);

    assert!(client.try_submit(&id, &attacker, &0).is_err());
    assert_eq!(client.round_result(&id).unwrap().status, cimaexpress_contract::RoundStatus::Open);
    env.ledger().with_mut(|ledger| ledger.timestamp = 199);
    let result = client.submit(&id, &invited, &0);
    assert_eq!(result.selected_route, Some(1));
    assert_eq!(result.winner, Some(invited.clone()));
    assert_eq!(client.balance().reserved, 0);
    assert_eq!(client.balance().pending, 25);
    assert_eq!(client.balance().available, 30);
    assert_eq!(token.balance(&invited), 0);
    assert_eq!(token.balance(&contract_id), 55);
    let resolved = client.round_result(&id).unwrap();
    let resolved_balance = client.balance();
    let resolved_events = env.events().all();
    assert!(client.try_submit(&id, &invited, &0).is_err());
    assert_eq!(client.round_result(&id).unwrap(), resolved);
    assert_eq!(client.balance(), resolved_balance);
    assert_eq!(env.events().all(), resolved_events);
    assert!(client.try_withdraw_available(&sponsor, &31).is_err());
    assert!(client.try_claim(&id, &attacker).is_err());
    assert_eq!(client.balance().pending, 25);
    client.claim(&id, &invited);
    assert_eq!(token.balance(&invited), 25);
    assert_eq!(client.balance(), BalanceBreakdown { available: 30, reserved: 0, pending: 0, token_balance: 30 });
    assert!(client.try_claim(&id, &invited).is_err());
    assert_eq!(token.balance(&invited), 25);
}

#[test]
fn losing_submission_and_expiration_release_reservation_but_expiration_is_permissionless() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _, token) = setup(&env);
    let contract_id = client.address.clone();
    token.mint(&sponsor, &100);
    token.approve(&sponsor, &contract_id, &100, &100);
    client.fund(&sponsor, &100);
    env.ledger().with_mut(|ledger| ledger.timestamp = 100);
    let loser = Address::generate(&env);
    let lost = client.open_round(&sponsor, &1, &loser, &200);
    token.mint(&loser, &5);
    env.ledger().with_mut(|ledger| ledger.timestamp = 199);
    client.submit(&lost, &loser, &1);
    assert_eq!(client.round_result(&lost).unwrap().status, cimaexpress_contract::RoundStatus::Lost);
    assert_eq!(client.round_result(&lost).unwrap().selected_route, Some(4));
    assert_eq!(client.balance().available, 105);
    assert_eq!(client.balance().reserved, 0);
    assert_eq!(client.balance().pending, 0);
    assert_eq!(token.balance(&loser), 0);

    env.ledger().with_mut(|ledger| ledger.timestamp = 200);
    let unplayed = Address::generate(&env);
    let expired = client.open_round(&sponsor, &2, &unplayed, &300);
    env.ledger().with_mut(|ledger| ledger.timestamp = 300);
    let caller = Address::generate(&env);
    client.expire(&expired);
    assert_eq!(client.round_result(&expired).unwrap().status, cimaexpress_contract::RoundStatus::Expired);
    assert_eq!(client.round_result(&expired).unwrap().selected_route, None);
    assert_eq!(client.balance().available, 105);
    assert_eq!(client.balance().reserved, 0);
    assert_eq!(client.balance().pending, 0);
    assert_eq!(client.balance().token_balance, 105);
    assert_eq!(token.balance(&caller), 0);
}

#[test]
fn deadline_boundary_active_slot_and_pending_award_are_independent() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _, token) = setup(&env);
    let contract_id = client.address.clone();
    token.mint(&sponsor, &100);
    token.approve(&sponsor, &contract_id, &100, &100);
    client.fund(&sponsor, &100);
    env.ledger().with_mut(|ledger| ledger.timestamp = 100);
    let winner = Address::generate(&env);
    let first = client.open_round(&sponsor, &1, &winner, &200);
    token.mint(&winner, &5);
    env.ledger().with_mut(|ledger| ledger.timestamp = 200);
    let before_deadline_rejection = client.balance();
    assert!(client.try_submit(&first, &winner, &0).is_err());
    assert_eq!(client.round_result(&first).unwrap().status, cimaexpress_contract::RoundStatus::Open);
    assert_eq!(client.balance(), before_deadline_rejection);
    client.expire(&first);

    env.ledger().with_mut(|ledger| ledger.timestamp = 201);
    let winner = Address::generate(&env);
    let pending = client.open_round(&sponsor, &1, &winner, &300);
    token.mint(&winner, &5);
    env.ledger().with_mut(|ledger| ledger.timestamp = 299);
    client.submit(&pending, &winner, &0);
    env.ledger().with_mut(|ledger| ledger.timestamp = 300);
    let next = client.open_round(&sponsor, &2, &Address::generate(&env), &400);
    assert_eq!(client.balance().pending, 25);
    assert_eq!(client.balance().reserved, 25);
    assert_eq!(client.balance().available, 55);
    client.claim(&pending, &winner);
    assert_eq!(client.balance().pending, 0);
    assert_eq!(client.balance().reserved, 25);
    assert_eq!(client.round_result(&next).unwrap().status, cimaexpress_contract::RoundStatus::Open);
}

#[test]
fn rejected_payout_rolls_back_claim_state_and_all_balances() {
    let env = Env::default();
    env.mock_all_auths();
    let sponsor = Address::generate(&env);
    let token_id = env.register(FailingToken, ());
    let client_id = env.register(CimaExpress, (sponsor.clone(), token_id.clone(), 25_i128, 5_i128));
    let client = CimaExpressClient::new(&env, &client_id);
    let token = token::Client::new(&env, &token_id);
    FailingTokenClient::new(&env, &token_id).mint(&sponsor, &50);
    client.fund(&sponsor, &50);
    env.ledger().with_mut(|ledger| ledger.timestamp = 100);
    let winner = Address::generate(&env);
    let id = client.open_round(&sponsor, &1, &winner, &200);
    FailingTokenClient::new(&env, &token_id).mint(&winner, &5);
    env.ledger().with_mut(|ledger| ledger.timestamp = 199);
    client.submit(&id, &winner, &0);
    // Reject token transfers to force the pending payout transfer to reject.
    FailingTokenClient::new(&env, &token_id).reject_transfers(&true);
    let before = client.balance();
    let sponsor_before = token.balance(&sponsor);
    let events_before = env.events().all();
    assert!(client.try_withdraw_available(&sponsor, &1).is_err());
    assert_eq!(client.balance(), before);
    assert_eq!(env.events().all(), events_before);
    assert_eq!(token.balance(&sponsor), sponsor_before);

    let winner_before = token.balance(&winner);
    let events_before = env.events().all();
    assert!(client.try_claim(&id, &winner).is_err());
    assert_eq!(client.balance(), before);
    assert_eq!(env.events().all(), events_before);
    assert_eq!(token.balance(&winner), winner_before);
    assert_eq!(client.round_result(&id).unwrap().status, cimaexpress_contract::RoundStatus::Won);
}

#[test]
fn funding_uses_sponsor_allowance_and_reports_only_accounted_balance() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _token_address, token) = setup(&env);
    let contract_id = client.address.clone();
    token.mint(&sponsor, &100);
    token.approve(&sponsor, &contract_id, &60, &100);

    client.fund(&sponsor, &40);

    assert_eq!(token.balance(&contract_id), 40);
    assert_eq!(client.balance(), BalanceBreakdown { available: 40, reserved: 0, pending: 0, token_balance: 40 });
    token.transfer(&sponsor, &contract_id, &10);
    assert_eq!(client.balance().available, 40);
    assert_eq!(client.balance().token_balance, 50);
}

#[test]
fn unauthorized_funding_and_missing_allowance_leave_state_unchanged() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _token_address, token) = setup(&env);
    let contract_id = client.address.clone();
    token.mint(&sponsor, &100);
    token.approve(&sponsor, &contract_id, &10, &100);
    client.fund(&sponsor, &10);
    let before = client.balance();

    env.set_auths(&[]);
    assert!(client.try_fund(&Address::generate(&env), &1).is_err());
    assert_eq!(client.balance(), before);
    env.mock_all_auths();
    assert!(client.try_fund(&sponsor, &1).is_err());
    assert_eq!(client.balance(), before);
}

#[test]
fn withdrawal_is_sponsor_only_and_cannot_exceed_available() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, sponsor, _token_address, token) = setup(&env);
    let contract_id = client.address.clone();
    token.mint(&sponsor, &50);
    token.approve(&sponsor, &contract_id, &50, &100);
    client.fund(&sponsor, &50);
    client.withdraw_available(&sponsor, &20);
    assert_eq!(token.balance(&sponsor), 20);
    assert_eq!(client.balance().available, 30);

    let before = client.balance();
    let sponsor_before = token.balance(&sponsor);
    env.set_auths(&[]);
    assert!(client.try_withdraw_available(&Address::generate(&env), &1).is_err());
    assert_eq!(client.balance(), before);
    assert_eq!(token.balance(&sponsor), sponsor_before);
    env.mock_all_auths();
    assert!(client.try_withdraw_available(&sponsor, &31).is_err());
    assert_eq!(client.balance(), before);
    assert_eq!(token.balance(&sponsor), sponsor_before);
}

#[test]
fn public_catalog_is_readable_without_sponsor_initialization() {
    let env = Env::default();
    let client = client(&env);
    assert_eq!(client.route_count(), 8);
    assert_eq!(client.round_count(), 30);
    assert_eq!(client.route(&0), None);
    assert_eq!(client.route(&9), None);
    assert_eq!(client.round(&0), None);
    assert_eq!(client.round(&31), None);
}

#[test]
fn routes_expose_canonical_names_costs_and_outcomes() {
    let env = Env::default();
    let client = client(&env);
    let expected: [(&str, &[u32], bool); 8] = [
        ("Cresta Norte", &[1, 2, 1, 2, 1, 1], true),
        ("Sendero del Bosque", &[1, 0, 1, 1, 1, 1, 1], true),
        ("Paso de la Laguna", &[1, 1, 2, 1, 1, 1, 1], true),
        ("Pared Rocosa", &[2, 3, 2, 2], false),
        ("Vuelta del Valle", &[1, 0, 1, 0, 1, 1, 0, 1], false),
        ("Filo del Viento", &[2, 2, 2, 1, 2, 1], false),
        ("Quebrada Larga", &[1, 0, 1, 1, 0, 1, 1, 1, 1], false),
        ("Atajo del Mirador", &[1, 2, 1, 1, 1, 2, 1], false),
    ];
    for (index, (name, costs, winning)) in expected.iter().enumerate() {
        let route = client.route(&((index + 1) as u32)).unwrap();
        assert_eq!(route.id, (index + 1) as u32);
        assert_eq!(route.name.to_string(), *name);
        assert_eq!(route.costs.iter().collect::<std::vec::Vec<_>>(), costs.to_vec());
        assert_eq!(route.winning, *winning);
    }
}

#[test]
fn all_ordered_rounds_match_canonical_catalog_and_balance_winners() {
    let env = Env::default();
    let client = client(&env);
    let expected: [[u32; 3]; 30] = [
        [1,4,5],[4,2,5],[4,5,3],[4,1,6],[4,6,2],[3,4,6],[4,7,1],[2,4,7],[4,3,7],[1,4,8],
        [4,2,8],[4,8,3],[5,1,6],[5,6,2],[3,5,6],[5,7,1],[2,5,7],[5,3,7],[1,5,8],[5,2,8],
        [5,8,3],[6,1,7],[6,7,2],[3,6,7],[6,8,1],[2,6,8],[6,3,8],[1,7,8],[7,2,8],[7,8,3],
    ];
    let mut winner_positions = [0; 3];
    for (index, slots) in expected.iter().enumerate() {
        let round = client.round(&((index + 1) as u32)).unwrap();
        assert_eq!(round.id, (index + 1) as u32);
        assert_eq!(round.routes.iter().collect::<std::vec::Vec<_>>(), slots.to_vec());
        let winners = slots.iter().filter(|id| **id <= 3).count();
        assert_eq!(winners, 1);
        for (slot, id) in slots.iter().enumerate() {
            if *id <= 3 { winner_positions[slot] += 1; }
        }
    }
    assert_eq!(winner_positions, [10, 10, 10]);
}
