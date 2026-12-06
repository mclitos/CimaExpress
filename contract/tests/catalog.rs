use cimaexpress_contract::{CimaExpress, CimaExpressClient};
use soroban_sdk::Env;

fn client(env: &Env) -> CimaExpressClient {
    let id = env.register(CimaExpress, ());
    CimaExpressClient::new(env, &id)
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
