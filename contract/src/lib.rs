#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Env, String, Vec};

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
    pub fn route_count() -> u32 { 8 }
    pub fn round_count() -> u32 { 30 }

    pub fn route(env: Env, id: u32) -> Option<Route> { catalog_route(&env, id) }
    pub fn round(env: Env, id: u32) -> Option<Round> { catalog_round(&env, id) }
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
