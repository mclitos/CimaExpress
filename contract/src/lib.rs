#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, token, Address, Env, String, Vec};

const STATE_TTL_THRESHOLD: u32 = 100_000;
const STATE_TTL_EXTEND_TO: u32 = 200_000;
const FIRST_ROUND_ID: u32 = 1_000_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BalanceBreakdown {
    pub available: i128,
    pub reserved: i128,
    pub pending: i128,
    pub token_balance: i128,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Sponsor,
    Asset,
    Prize,
    EntryStake,
    Available,
    Reserved,
    Pending,
    NextRound,
    ActiveRound,
    Round(u32),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Route {
    pub id: u32,
    pub name: String,
    pub costs: Vec<u32>,
    pub winning: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Round {
    pub id: u32,
    pub routes: Vec<u32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RoundStatus { Open, Lost, Won, Expired, Claimed }

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RoundResult {
    pub id: u32,
    pub catalog_id: u32,
    pub invited: Address,
    pub deadline: u64,
    pub status: RoundStatus,
    pub selected_route: Option<u32>,
    pub winner: Option<Address>,
}

#[contract]
pub struct CimaExpress;

#[contractimpl]
impl CimaExpress {
    pub fn __constructor(env: Env, sponsor: Address, asset: Address, prize: i128, entry_stake: i128) {
        assert!(prize > 0, "prize must be positive");
        assert!(entry_stake > 0, "entry stake must be positive");
        let storage = env.storage().persistent();
        storage.set(&DataKey::Sponsor, &sponsor);
        storage.set(&DataKey::Asset, &asset);
        storage.set(&DataKey::Prize, &prize);
        storage.set(&DataKey::EntryStake, &entry_stake);
        storage.set(&DataKey::Available, &0_i128);
        storage.set(&DataKey::Reserved, &0_i128);
        storage.set(&DataKey::Pending, &0_i128);
        storage.set(&DataKey::NextRound, &FIRST_ROUND_ID);
        storage.set(&DataKey::ActiveRound, &0_u32);
        touch(&env);
    }

    pub fn fund(env: Env, sponsor: Address, amount: i128) {
        sponsor.require_auth();
        assert!(amount > 0, "amount must be positive");
        touch(&env);
        assert_eq!(sponsor, get::<Address>(&env, DataKey::Sponsor), "unauthorized sponsor");
        let current = get::<i128>(&env, DataKey::Available);
        let updated = current.checked_add(amount).expect("available balance overflow");
        let asset = get::<Address>(&env, DataKey::Asset);
        token::Client::new(&env, &asset).transfer_from(
            &env.current_contract_address(), &sponsor, &env.current_contract_address(), &amount,
        );
        env.storage().persistent().set(&DataKey::Available, &updated);
        env.events().publish((symbol_short!("fund"), sponsor), amount);
    }

    pub fn withdraw_available(env: Env, sponsor: Address, amount: i128) {
        sponsor.require_auth();
        assert!(amount > 0, "amount must be positive");
        touch(&env);
        assert_eq!(sponsor, get::<Address>(&env, DataKey::Sponsor), "unauthorized sponsor");
        let available = get::<i128>(&env, DataKey::Available);
        assert!(amount <= available, "insufficient available balance");
        let updated = available.checked_sub(amount).expect("available balance underflow");
        env.storage().persistent().set(&DataKey::Available, &updated);
        let asset = get::<Address>(&env, DataKey::Asset);
        token::Client::new(&env, &asset).transfer(&env.current_contract_address(), &sponsor, &amount);
        env.events().publish((symbol_short!("withdraw"), sponsor), amount);
    }

    pub fn balance(env: Env) -> BalanceBreakdown {
        touch(&env);
        let asset = get::<Address>(&env, DataKey::Asset);
        BalanceBreakdown {
            available: get(&env, DataKey::Available),
            reserved: get(&env, DataKey::Reserved),
            pending: get(&env, DataKey::Pending),
            token_balance: token::Client::new(&env, &asset).balance(&env.current_contract_address()),
        }
    }

    pub fn entry_stake(env: Env) -> i128 {
        touch(&env);
        get(&env, DataKey::EntryStake)
    }

    pub fn route_count() -> u32 { 8 }
    pub fn round_count() -> u32 { 30 }

    pub fn route(env: Env, id: u32) -> Option<Route> { catalog_route(&env, id) }
    pub fn round(env: Env, id: u32) -> Option<Round> { catalog_round(&env, id) }

    pub fn open_round(env: Env, sponsor: Address, catalog_id: u32, invited: Address, deadline: u64) -> u32 {
        sponsor.require_auth();
        touch(&env);
        assert_eq!(sponsor, get::<Address>(&env, DataKey::Sponsor), "unauthorized sponsor");
        assert_eq!(get::<u32>(&env, DataKey::ActiveRound), 0, "an active round already exists");
        assert!(catalog_round(&env, catalog_id).is_some(), "invalid catalog round");
        assert!(deadline > env.ledger().timestamp(), "deadline must be in the future");
        let prize = get::<i128>(&env, DataKey::Prize);
        let available = get::<i128>(&env, DataKey::Available);
        assert!(available >= prize, "insufficient available balance");
        let id = get::<u32>(&env, DataKey::NextRound);
        let next = id.checked_add(1).expect("round ID overflow");
        let reserved = get::<i128>(&env, DataKey::Reserved).checked_add(prize).expect("reserved balance overflow");
        env.storage().persistent().set(&DataKey::Available, &(available - prize));
        env.storage().persistent().set(&DataKey::Reserved, &reserved);
        env.storage().persistent().set(&DataKey::NextRound, &next);
        env.storage().persistent().set(&DataKey::ActiveRound, &id);
        let record = RoundResult { id, catalog_id, invited, deadline, status: RoundStatus::Open, selected_route: None, winner: None };
        put_round(&env, &record);
        env.events().publish((symbol_short!("reserve"), id), (catalog_id, prize));
        id
    }

    pub fn round_result(env: Env, id: u32) -> Option<RoundResult> {
        touch(&env);
        let key = DataKey::Round(id);
        let storage = env.storage().persistent();
        let result = storage.get(&key);
        if result.is_some() { storage.extend_ttl(&key, STATE_TTL_THRESHOLD, STATE_TTL_EXTEND_TO); }
        result
    }

    pub fn submit(env: Env, id: u32, invited: Address, position: u32) -> RoundResult {
        invited.require_auth();
        touch(&env);
        let mut record = read_round(&env, id);
        assert_eq!(record.status, RoundStatus::Open, "round is not open");
        assert_eq!(record.invited, invited, "unauthorized invited wallet");
        assert!(env.ledger().timestamp() < record.deadline, "submission deadline passed");
        assert!(position < 3, "position must be 0, 1, or 2");
        let catalog = catalog_round(&env, record.catalog_id).expect("catalog round missing");
        let route_id = catalog.routes.get(position).expect("catalog position missing");
        let winning = catalog_route(&env, route_id).expect("catalog route missing").winning;
        let prize = get::<i128>(&env, DataKey::Prize);
        let stake = get::<i128>(&env, DataKey::EntryStake);
        let available = get::<i128>(&env, DataKey::Available).checked_add(stake)
            .expect("available balance overflow");
        let reserved = get::<i128>(&env, DataKey::Reserved).checked_sub(prize)
            .expect("reserved balance underflow");
        // The player is the token transfer source; the contract is the destination.
        // This token invocation is nested under the explicit invited-wallet auth.
        let asset = get::<Address>(&env, DataKey::Asset);
        token::Client::new(&env, &asset).transfer(&invited, &env.current_contract_address(), &stake);
        record.selected_route = Some(route_id);
        env.storage().persistent().set(&DataKey::Available, &available);
        env.storage().persistent().set(&DataKey::Reserved, &reserved);
        if winning {
            record.status = RoundStatus::Won;
            record.winner = Some(invited.clone());
            let pending = get::<i128>(&env, DataKey::Pending).checked_add(prize).expect("pending balance overflow");
            env.storage().persistent().set(&DataKey::Pending, &pending);
        } else {
            record.status = RoundStatus::Lost;
            let available = get::<i128>(&env, DataKey::Available).checked_add(prize).expect("available balance overflow");
            env.storage().persistent().set(&DataKey::Available, &available);
        }
        env.storage().persistent().set(&DataKey::ActiveRound, &0_u32);
        put_round(&env, &record);
        env.events().publish((symbol_short!("resolve"), id), (route_id, winning));
        if !winning { env.events().publish((symbol_short!("release"), id), prize); }
        record
    }

    pub fn expire(env: Env, id: u32) {
        touch(&env);
        let mut record = read_round(&env, id);
        assert_eq!(record.status, RoundStatus::Open, "round is not open");
        assert!(env.ledger().timestamp() >= record.deadline, "round has not expired");
        assert_eq!(get::<u32>(&env, DataKey::ActiveRound), id, "round is not active");
        let prize = get::<i128>(&env, DataKey::Prize);
        let reserved = get::<i128>(&env, DataKey::Reserved).checked_sub(prize).expect("reserved balance underflow");
        let available = get::<i128>(&env, DataKey::Available).checked_add(prize).expect("available balance overflow");
        env.storage().persistent().set(&DataKey::Reserved, &reserved);
        env.storage().persistent().set(&DataKey::Available, &available);
        env.storage().persistent().set(&DataKey::ActiveRound, &0_u32);
        record.status = RoundStatus::Expired;
        put_round(&env, &record);
        env.events().publish((symbol_short!("resolve"), id), (0_u32, false));
        env.events().publish((symbol_short!("release"), id), prize);
        env.events().publish((symbol_short!("expire"), id), prize);
    }

    pub fn claim(env: Env, id: u32, winner: Address) {
        winner.require_auth();
        touch(&env);
        let mut record = read_round(&env, id);
        assert_eq!(record.status, RoundStatus::Won, "round has no unclaimed prize");
        assert_eq!(record.winner, Some(winner.clone()), "unauthorized winner");
        let prize = get::<i128>(&env, DataKey::Prize);
        let pending = get::<i128>(&env, DataKey::Pending).checked_sub(prize).expect("pending balance underflow");
        env.storage().persistent().set(&DataKey::Pending, &pending);
        record.status = RoundStatus::Claimed;
        put_round(&env, &record);
        let asset = get::<Address>(&env, DataKey::Asset);
        token::Client::new(&env, &asset).transfer(&env.current_contract_address(), &winner, &prize);
        env.events().publish((symbol_short!("claim"), id), (winner, prize));
    }
}

fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: DataKey) -> T {
    let storage = env.storage().persistent();
    let value = storage.get(&key).expect("contract is not initialized");
    storage.extend_ttl(&key, STATE_TTL_THRESHOLD, STATE_TTL_EXTEND_TO);
    value
}

fn touch(env: &Env) {
    let storage = env.storage().persistent();
    for key in [DataKey::Sponsor, DataKey::Asset, DataKey::Prize, DataKey::EntryStake, DataKey::Available, DataKey::Reserved, DataKey::Pending, DataKey::NextRound, DataKey::ActiveRound] {
        storage.extend_ttl(&key, STATE_TTL_THRESHOLD, STATE_TTL_EXTEND_TO);
    }
}

fn read_round(env: &Env, id: u32) -> RoundResult {
    let key = DataKey::Round(id);
    let storage = env.storage().persistent();
    let record = storage.get(&key).expect("unknown round ID");
    storage.extend_ttl(&key, STATE_TTL_THRESHOLD, STATE_TTL_EXTEND_TO);
    record
}

fn put_round(env: &Env, record: &RoundResult) {
    let key = DataKey::Round(record.id);
    let storage = env.storage().persistent();
    storage.set(&key, record);
    storage.extend_ttl(&key, STATE_TTL_THRESHOLD, STATE_TTL_EXTEND_TO);
}

pub fn catalog_route(env: &Env, id: u32) -> Option<Route> {
    const MAX_MOVES: usize = 7;
    const MAX_ENERGY: u32 = 8;
    let (name, costs): (&str, &[u32]) = match id {
        1 => ("Cresta Norte", &[1, 2, 1, 2, 1, 1]),
        2 => ("Sendero del Bosque", &[1, 0, 1, 1, 1, 1, 1]),
        3 => ("Paso de la Laguna", &[1, 1, 2, 1, 1, 1, 1]),
        4 => ("Pared Rocosa", &[2, 3, 2, 2]),
        5 => ("Vuelta del Valle", &[1, 0, 1, 0, 1, 1, 0, 1]),
        6 => ("Filo del Viento", &[2, 2, 2, 1, 2, 1]),
        7 => ("Quebrada Larga", &[1, 0, 1, 1, 0, 1, 1, 1, 1]),
        8 => ("Atajo del Mirador", &[1, 2, 1, 1, 1, 2, 1]),
        _ => return None,
    };
    let winning = costs.len() <= MAX_MOVES && costs.iter().copied().sum::<u32>() <= MAX_ENERGY;
    Some(Route {
        id,
        name: String::from_str(env, name),
        costs: costs.iter().fold(Vec::new(env), |mut values, cost| {
            values.push_back(*cost);
            values
        }),
        winning,
    })
}

pub fn catalog_round(env: &Env, id: u32) -> Option<Round> {
    let routes: [u32; 3] = match id {
        1 => [1,4,5], 2 => [4,2,5], 3 => [4,5,3], 4 => [4,1,6], 5 => [4,6,2],
        6 => [3,4,6], 7 => [4,7,1], 8 => [2,4,7], 9 => [4,3,7], 10 => [1,4,8],
        11 => [4,2,8], 12 => [4,8,3], 13 => [5,1,6], 14 => [5,6,2], 15 => [3,5,6],
        16 => [5,7,1], 17 => [2,5,7], 18 => [5,3,7], 19 => [1,5,8], 20 => [5,2,8],
        21 => [5,8,3], 22 => [6,1,7], 23 => [6,7,2], 24 => [3,6,7], 25 => [6,8,1],
        26 => [2,6,8], 27 => [6,3,8], 28 => [1,7,8], 29 => [7,2,8], 30 => [7,8,3],
        _ => return None,
    };
    Some(Round { id, routes: Vec::from_array(env, routes) })
}

#[cfg(test)]
mod storage_lifecycle_tests {
    use super::*;
    use soroban_sdk::testutils::{storage::Persistent as _, Address as _, Ledger as _};

    #[test]
    fn persistent_winning_record_survives_and_refreshes_ttl_on_query() {
        let env = Env::default();
        env.mock_all_auths();
        let sponsor = Address::generate(&env);
        let admin = Address::generate(&env);
        let token_id = env.register_stellar_asset_contract_v2(admin);
        let token_address = token_id.address();
        let contract_id = env.register(CimaExpress, (sponsor.clone(), token_address.clone(), 25_i128, 5_i128));
        let client = CimaExpressClient::new(&env, &contract_id);
        let token = soroban_sdk::token::StellarAssetClient::new(&env, &token_address);
        token.mint(&sponsor, &50);
        token.approve(&sponsor, &contract_id, &50, &100);
        client.fund(&sponsor, &50);
        env.ledger().with_mut(|ledger| ledger.timestamp = 10);
        let invited = Address::generate(&env);
        token.mint(&invited, &5);
        let id = client.open_round(&sponsor, &1, &invited, &1_000_000);
        client.submit(&id, &invited, &0);
        let key = DataKey::Round(id);
        let before = env.as_contract(&contract_id, || env.storage().persistent().get_ttl(&key));
        env.ledger().with_mut(|ledger| ledger.sequence_number += STATE_TTL_THRESHOLD + 50_001);
        assert_eq!(client.round_result(&id).unwrap().status, RoundStatus::Won);
        let after = env.as_contract(&contract_id, || env.storage().persistent().get_ttl(&key));
        assert_eq!(after, STATE_TTL_EXTEND_TO, "query must restore the live record to its configured TTL (before={before})");
        assert_eq!(client.entry_stake(), 5);
        assert_eq!(client.balance().pending, 25);
    }
}
