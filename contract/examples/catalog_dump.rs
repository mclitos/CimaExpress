use cimaexpress_contract::{CimaExpress, CimaExpressClient};
use soroban_sdk::Env;

fn main() {
    let env = Env::default();
    // The catalog remains read-only; these inert values mirror the fixed 5 XLM prize / 0.5 XLM entry configuration.
    let sponsor = soroban_sdk::Address::from_string(&soroban_sdk::String::from_str(&env, "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"));
    let asset = soroban_sdk::Address::from_string(&soroban_sdk::String::from_str(&env, "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"));
    let id = env.register(CimaExpress, (sponsor, asset, 50_000_000_i128, 5_000_000_i128));
    let client = CimaExpressClient::new(&env, &id);

    for id in 1..=client.route_count() {
        let route = client.route(&id).expect("bounded route");
        let costs = route.costs.iter().map(|cost| cost.to_string()).collect::<Vec<_>>().join(",");
        println!("ROUTE\t{}\t{}\t{}\t{}", route.id, route.name, costs, route.winning);
    }
    for id in 1..=client.round_count() {
        let round = client.round(&id).expect("bounded round");
        let routes = round.routes.iter().map(|route| route.to_string()).collect::<Vec<_>>().join(",");
        println!("ROUND\t{}\t{}", round.id, routes);
    }
}
