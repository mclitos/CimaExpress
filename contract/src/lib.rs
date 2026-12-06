#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, token, Address, Env, String, Vec};

const INSTANCE_TTL_THRESHOLD: u32 = 100_000;
const INSTANCE_TTL_EXTEND_TO: u32 = 200_000;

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
    Available,
    Reserved,
    Pending,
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

#[contract]
pub struct CimaExpress;

#[contractimpl]
impl CimaExpress {
    pub fn __constructor(env: Env, sponsor: Address, asset: Address, prize: i128) {
        assert!(prize > 0, "prize must be positive");
        let storage = env.storage().instance();
        storage.set(&DataKey::Sponsor, &sponsor);
        storage.set(&DataKey::Asset, &asset);
        storage.set(&DataKey::Prize, &prize);
        storage.set(&DataKey::Available, &0_i128);
        storage.set(&DataKey::Reserved, &0_i128);
        storage.set(&DataKey::Pending, &0_i128);
        storage.extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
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
        env.storage().instance().set(&DataKey::Available, &updated);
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
        env.storage().instance().set(&DataKey::Available, &updated);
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

    pub fn route_count() -> u32 { 8 }
    pub fn round_count() -> u32 { 30 }

    pub fn route(env: Env, id: u32) -> Option<Route> { catalog_route(&env, id) }
    pub fn round(env: Env, id: u32) -> Option<Round> { catalog_round(&env, id) }
}

fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: DataKey) -> T {
    env.storage().instance().get(&key).expect("contract is not initialized")
}

fn touch(env: &Env) {
    env.storage().instance().extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

pub fn catalog_route(env: &Env, id: u32) -> Option<Route> {
    let (name, costs, winning): (&str, &[u32], bool) = match id {
        1 => ("Cresta Norte", &[1, 2, 1, 2, 1, 1], true),
        2 => ("Sendero del Bosque", &[1, 0, 1, 1, 1, 1, 1], true),
        3 => ("Paso de la Laguna", &[1, 1, 2, 1, 1, 1, 1], true),
        4 => ("Pared Rocosa", &[2, 3, 2, 2], false),
        5 => ("Vuelta del Valle", &[1, 0, 1, 0, 1, 1, 0, 1], false),
        6 => ("Filo del Viento", &[2, 2, 2, 1, 2, 1], false),
        7 => ("Quebrada Larga", &[1, 0, 1, 1, 0, 1, 1, 1, 1], false),
        8 => ("Atajo del Mirador", &[1, 2, 1, 1, 1, 2, 1], false),
        _ => return None,
    };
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
