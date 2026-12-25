#![cfg(test)]

use ed25519_dalek::SigningKey;
use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    xdr, Address, BytesN, Env, IntoVal, Symbol,
};

use crate::{Commitment, Contract, ContractClient, Error, PolicyConfig};

fn has_event_type(env: &Env, contract: &Address, event_name: &str) -> bool {
    let events = env.events().all().filter_by_contract(contract);
    let target = xdr::ScVal::Symbol(xdr::ScSymbol(
        event_name.try_into().expect("event topic fits symbol"),
    ));
    events.events().iter().any(|e| match &e.body {
        xdr::ContractEventBody::V0(body) => body.topics.first() == Some(&target),
    })
}

impl Commitment {
    fn sign(self, signing_key: &SigningKey) -> BytesN<64> {
        use ed25519_dalek::Signer;
        use soroban_sdk::xdr::ToXdr;
        let env = self.channel.env().clone();
        let payload = self.to_xdr(&env);
        let buf = payload.to_buffer::<256>();
        let sig = signing_key.sign(buf.as_slice());
        BytesN::from_array(&env, &sig.to_bytes())
    }
}

fn create_token<'a>(env: &Env) -> (Address, TokenClient<'a>, StellarAssetClient<'a>) {
    let admin = Address::generate(env);
    let contract_id = env.register_stellar_asset_contract_v2(admin.clone());
    let address = contract_id.address();
    (
        address.clone(),
        TokenClient::new(env, &address),
        StellarAssetClient::new(env, &address),
    )
}

fn baseline_policy() -> PolicyConfig {
    PolicyConfig {
        fee_bps: 0,
        fee_address: None,
        fee_sweep_min: 0,
        per_payment_cap: 0,
        period_cap: 0,
        period_duration_seconds: 0,
        merchant_cap: 0,
        session_expires_at_ledger: 0,
        recovery: None,
        recovery_delay_ledgers: 0,
    }
}

/// Settle transfers the committed amount from the channel to the recipient
/// without closing the channel.
#[test]
fn test_settle() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[1u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.settle(&300, &sig);

    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&channel_id), 200);
    assert_eq!(client.withdrawn(), 300);
}

/// Settling with increasing commitment amounts only transfers the
/// incremental difference each time.
#[test]
fn test_settle_incremental() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[2u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    // Settle 200 first.
    let sig1 = Commitment::new(channel_id.clone(), 200).sign(&auth_key);
    client.settle(&200, &sig1);
    assert_eq!(token.balance(&to), 200);
    assert_eq!(client.withdrawn(), 200);

    // Settle 300 total. only 100 more transferred.
    let sig2 = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.settle(&300, &sig2);
    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&channel_id), 200);
    assert_eq!(client.withdrawn(), 300);
}

/// Using an older commitment with a lower amount after a higher amount has
/// been settled is a no-op.
#[test]
fn test_settle_older_commitment_no_op() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[16u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    // Settle 300.
    let sig1 = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.settle(&300, &sig1);
    assert_eq!(token.balance(&to), 300);

    // Use an older commitment for 200. no additional transfer.
    let sig2 = Commitment::new(channel_id.clone(), 200).sign(&auth_key);
    client.settle(&200, &sig2);
    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&channel_id), 200);
    assert_eq!(client.withdrawn(), 300);
}

/// Close after settle only transfers the difference.
#[test]
fn test_close_after_settle() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[3u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    // Settle 200 first.
    let sig1 = Commitment::new(channel_id.clone(), 200).sign(&auth_key);
    client.settle(&200, &sig1);
    assert_eq!(token.balance(&to), 200);

    // Close with 500. only 300 more transferred, remainder refunded to funder.
    let sig2 = Commitment::new(channel_id.clone(), 500).sign(&auth_key);
    client.close(&500, &sig2);
    assert_eq!(token.balance(&to), 500);
    assert_eq!(token.balance(&channel_id), 0);
    assert_eq!(token.balance(&funder), 500);
    assert_eq!(client.withdrawn(), 500);
}

/// Close transfers the difference between committed amount and already
/// withdrawn, and refunds the remainder to the funder.
#[test]
fn test_close() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[4u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.close(&300, &sig);

    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&channel_id), 0);
    assert_eq!(token.balance(&funder), 700);
}

/// The funder can start closing the channel and refund the full balance after the
/// waiting period elapses.
#[test]
fn test_close_start_and_refund() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[5u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period + 1;
    });

    client.refund();
    assert_eq!(token.balance(&funder), 1000);
    assert_eq!(token.balance(&channel_id), 0);
}

/// Refund fails if called before the refund waiting period has elapsed.
#[test]
fn test_refund_too_early() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[6u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    let result = client.try_refund();
    assert!(result.is_err());
}

/// Refund fails if close_start has never been called.
#[test]
fn test_refund_before_close_start_fails() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[7u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let result = client.try_refund();
    assert!(result.is_err());
}

/// The recipient can close during the refund waiting period, and the close
/// automatically refunds the remainder to the funder.
#[test]
fn test_close_during_close_start() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[8u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    // Funder starts close.
    client.close_start();

    // Recipient closes during the waiting period.
    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.close(&300, &sig);
    assert_eq!(token.balance(&to), 300);

    // Close automatically refunded the remainder to the funder.
    assert_eq!(token.balance(&funder), 700);
    assert_eq!(token.balance(&channel_id), 0);
}

/// Settle works during the close_start waiting period.
#[test]
fn test_settle_during_close_start() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[9u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    // Settle during the waiting period. does not close the channel.
    let sig = Commitment::new(channel_id.clone(), 200).sign(&auth_key);
    client.settle(&200, &sig);
    assert_eq!(token.balance(&to), 200);
    assert_eq!(token.balance(&channel_id), 300);

    // Funder can still refund after the waiting period (gets remainder).
    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period + 1;
    });

    client.refund();
    assert_eq!(token.balance(&funder), 800);
    assert_eq!(token.balance(&channel_id), 0);
}

/// Settle works even after the channel is closed (after close_start effective
/// ledger reached), because settle does not check closed state.
#[test]
fn test_settle_after_close_start_effective() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[10u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period + 1;
    });

    // Settle still works after the effective ledger.
    let sig = Commitment::new(channel_id.clone(), 200).sign(&auth_key);
    client.settle(&200, &sig);
    assert_eq!(token.balance(&to), 200);
    assert_eq!(token.balance(&channel_id), 300);
}

/// Close fails if the commitment signature does not match.
#[test]
fn test_invalid_signature() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[11u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let wrong_key = SigningKey::from_bytes(&[12u8; 32]);

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 200).sign(&wrong_key);
    let result = client.try_close(&200, &sig);
    assert!(result.is_err());
}

/// Close works after the close_start effective ledger has been reached,
/// as long as there is still balance.
#[test]
fn test_close_after_close_start_effective() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[13u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period + 1;
    });

    // Close still works after the effective ledger.
    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.close(&300, &sig);
    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&funder), 700);
    assert_eq!(token.balance(&channel_id), 0);
}

/// The funder can top up the channel after creation.
#[test]
fn test_top_up_after_creation() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[14u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            300i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    assert_eq!(token.balance(&channel_id), 300);
    assert_eq!(token.balance(&funder), 700);

    client.top_up(&200);
    assert_eq!(token.balance(&channel_id), 500);
    assert_eq!(token.balance(&funder), 500);
}

/// Closing with a commitment for amount 0 refunds the full balance to the funder.
#[test]
fn test_close_zero_amount() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[15u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 0).sign(&auth_key);
    client.close(&0, &sig);
    assert!(!has_event_type(&env, &channel_id, "withdraw"));
    assert_eq!(token.balance(&to), 0);
    assert_eq!(token.balance(&funder), 1000);
    assert_eq!(token.balance(&channel_id), 0);
}

/// Closing for the full balance transfers everything to the recipient and
/// does not emit a spurious Refund event.
#[test]
fn test_close_full_balance_no_refund_event() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[23u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 500).sign(&auth_key);
    client.close(&500, &sig);
    assert!(!has_event_type(&env, &channel_id, "refund"));
    assert_eq!(token.balance(&to), 500);
    assert_eq!(token.balance(&funder), 500);
    assert_eq!(token.balance(&channel_id), 0);
}

/// Calling close_start again resets the waiting period.
#[test]
fn test_close_start_resets_waiting_period() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[17u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += 50;
    });

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += 60;
    });

    let result = client.try_refund();
    assert!(result.is_err());

    env.ledger().with_mut(|li| {
        li.sequence_number += 50;
    });

    client.refund();
}

/// Calling refund twice succeeds but the second transfers nothing.
#[test]
fn test_refund_twice() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[18u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period + 1;
    });

    client.refund();
    assert_eq!(token.balance(&funder), 1000);

    client.refund();
    assert!(!has_event_type(&env, &channel_id, "refund"));
    assert_eq!(token.balance(&funder), 1000);
}

/// Top up with amount 0 still requires the funder's auth.
#[test]
fn test_top_up_zero() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[19u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.top_up(&0);
    assert_eq!(
        env.auths(),
        [(
            funder.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    channel_id.clone(),
                    Symbol::new(&env, "top_up"),
                    (0i128,).into_val(&env)
                )),
                sub_invocations: [].into(),
            }
        )]
    );
    assert_eq!(client.balance(), 500);
}

/// Opening a channel with amount 0 still requires the funder's auth.
#[test]
fn test_open_zero_amount() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[27u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            0i128,
            0i128,
            100u32,
            baseline_policy(),
        ),
    );
    assert_eq!(
        env.auths(),
        [(
            funder.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    channel_id.clone(),
                    Symbol::new(&env, "__constructor"),
                    (
                        token_addr.clone(),
                        funder.clone(),
                        auth_pubkey.clone(),
                        to.clone(),
                        0i128,
                        0i128,
                        100u32,
                        baseline_policy()
                    )
                        .into_val(&env),
                )),
                sub_invocations: [].into(),
            }
        )]
    );
    assert_eq!(token.balance(&channel_id), 0);
    assert_eq!(token.balance(&funder), 1000);
}

/// Refund succeeds at exactly the effective_at_ledger.
#[test]
fn test_refund_at_exact_effective_ledger() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[20u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period;
    });

    client.refund();
    assert_eq!(token.balance(&funder), 1000);
    assert_eq!(token.balance(&channel_id), 0);
}

/// close_start fails after the close effective ledger has been reached.
#[test]
fn test_close_start_fails_after_effective() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[21u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);
    let refund_waiting_period: u32 = 100;

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            refund_waiting_period,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    client.close_start();

    env.ledger().with_mut(|li| {
        li.sequence_number += refund_waiting_period + 1;
    });

    let result = client.try_close_start();
    assert!(result.is_err());
}

/// close_start fails after close has been called.
#[test]
fn test_close_start_fails_after_close() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[22u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.close(&300, &sig);

    let result = client.try_close_start();
    assert!(result.is_err());
}

/// After close, refund succeeds immediately.
#[test]
fn test_refund_after_close() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[24u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.close(&300, &sig);

    client.refund();
    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&funder), 700);
}

/// Calling close a second time succeeds but does not transfer more than
/// the cumulative committed amount.
#[test]
fn test_close_twice() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[25u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &2000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            500i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    // First close: transfers 300, auto-refunds 200.
    let sig1 = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.close(&300, &sig1);
    assert_eq!(token.balance(&to), 300);
    assert_eq!(token.balance(&funder), 1700);

    // Top up again.
    client.top_up(&500);

    // Second close with higher commitment: transfers only the difference (200).
    let sig2 = Commitment::new(channel_id.clone(), 500).sign(&auth_key);
    client.close(&500, &sig2);
    assert_eq!(token.balance(&to), 500);
    assert_eq!(token.balance(&funder), 1500);
    assert_eq!(token.balance(&channel_id), 0);
}

/// Close panics if the commitment amount exceeds the channel balance.
#[test]
#[should_panic(expected = "balance is not sufficient")]
fn test_close_amount_exceeds_balance() {
    let env = Env::default();
    env.mock_all_auths();

    let auth_key = SigningKey::from_bytes(&[26u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());

    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (token_addr, _token, asset_admin) = create_token(&env);
    asset_admin.mint(&funder, &1000);

    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            600i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(&env, &channel_id);

    let sig = Commitment::new(channel_id.clone(), 600).sign(&auth_key);
    client.close(&600, &sig);
}

fn open_with_budget<'a>(
    env: &'a Env,
    auth_pubkey: &BytesN<32>,
    to: &Address,
    funder: &Address,
) -> (
    Address,
    soroban_sdk::token::TokenClient<'a>,
    ContractClient<'a>,
) {
    let (token_addr, token, asset_admin) = create_token(env);
    asset_admin.mint(funder, &1000);
    let channel_id = env.register(
        Contract,
        (
            token_addr.clone(),
            funder.clone(),
            auth_pubkey.clone(),
            to.clone(),
            500i128,
            300i128,
            100u32,
            baseline_policy(),
        ),
    );
    let client = ContractClient::new(env, &channel_id);
    (channel_id, token, client)
}

/// The session budget is stored at open and readable by anyone.
#[test]
fn test_max_amount_getter() {
    let env = Env::default();
    env.mock_all_auths();
    let auth_key = SigningKey::from_bytes(&[40u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());
    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (_channel_id, token, client) = open_with_budget(&env, &auth_pubkey, &to, &funder);

    assert_eq!(client.max_amount(), 300);
    assert_eq!(token.balance(&funder), 500);
    assert_eq!(client.balance(), 500);
}

/// A commitment at the exact session budget can settle.
#[test]
fn test_settle_at_exact_budget() {
    let env = Env::default();
    env.mock_all_auths();
    let auth_key = SigningKey::from_bytes(&[41u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());
    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (channel_id, token, client) = open_with_budget(&env, &auth_pubkey, &to, &funder);
    let sig = Commitment::new(channel_id.clone(), 300).sign(&auth_key);
    client.settle(&300, &sig);

    assert_eq!(token.balance(&to), 300);
    assert_eq!(client.withdrawn(), 300);
    assert_eq!(client.balance(), 200);
}

/// One base unit above the session budget is rejected, even with a valid signature.
#[test]
fn test_settle_rejects_commitment_above_budget() {
    let env = Env::default();
    env.mock_all_auths();
    let auth_key = SigningKey::from_bytes(&[42u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());
    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (channel_id, token, client) = open_with_budget(&env, &auth_pubkey, &to, &funder);
    let sig = Commitment::new(channel_id.clone(), 301).sign(&auth_key);
    let result = client.try_settle(&301, &sig);

    assert_eq!(
        result,
        Err(Ok(soroban_sdk::Error::from_contract_error(
            Error::CommitmentExceedsBudget as u32
        )))
    );
    assert_eq!(token.balance(&to), 0);
    assert_eq!(client.withdrawn(), 0);
}

/// Close also rejects a commitment above the session budget.
#[test]
fn test_close_rejects_commitment_above_budget() {
    let env = Env::default();
    env.mock_all_auths();
    let auth_key = SigningKey::from_bytes(&[43u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());
    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (channel_id, token, client) = open_with_budget(&env, &auth_pubkey, &to, &funder);
    let sig = Commitment::new(channel_id.clone(), 301).sign(&auth_key);
    let result = client.try_close(&301, &sig);

    assert_eq!(
        result,
        Err(Ok(soroban_sdk::Error::from_contract_error(
            Error::CommitmentExceedsBudget as u32
        )))
    );
    assert_eq!(token.balance(&to), 0);
    assert_eq!(token.balance(&channel_id), 500);
}

/// A commitment signature from another channel cannot be replayed here.
#[test]
fn test_commitment_from_other_channel_is_rejected() {
    let env = Env::default();
    env.mock_all_auths();
    let auth_key = SigningKey::from_bytes(&[44u8; 32]);
    let auth_pubkey = BytesN::from_array(&env, &auth_key.verifying_key().to_bytes());
    let to = Address::generate(&env);
    let funder = Address::generate(&env);

    let (channel_id, token, client) = open_with_budget(&env, &auth_pubkey, &to, &funder);
    let other = Address::generate(&env);
    let sig = Commitment::new(other, 100).sign(&auth_key);
    let result = client.try_settle(&100, &sig);

    assert!(result.is_err());
    assert_eq!(token.balance(&to), 0);
    assert_eq!(client.balance(), 500);
    assert_eq!(channel_id, client.address);
}

fn test_policy() -> PolicyConfig {
    baseline_policy()
}

struct PolicyFixture<'a> {
    channel_id: Address,
    token: TokenClient<'a>,
    client: ContractClient<'a>,
    funder: Address,
    to: Address,
    key: SigningKey,
}

fn open_policy<'a>(
    env: &'a Env,
    policy: PolicyConfig,
    deposit: i128,
    max_amount: i128,
) -> PolicyFixture<'a> {
    env.mock_all_auths();
    let key = SigningKey::from_bytes(&[70u8; 32]);
    let pubkey = BytesN::from_array(env, &key.verifying_key().to_bytes());
    let to = Address::generate(env);
    let funder = Address::generate(env);
    let (token_addr, token, asset_admin) = create_token(env);
    asset_admin.mint(&funder, &deposit);
    let channel_id = env.register(
        Contract,
        (
            token_addr,
            funder.clone(),
            pubkey,
            to.clone(),
            deposit,
            max_amount,
            100u32,
            policy,
        ),
    );
    let client = ContractClient::new(env, &channel_id);
    PolicyFixture {
        channel_id,
        token,
        client,
        funder,
        to,
        key,
    }
}

fn fee_policy(fee_bps: u32, fee_address: Address, sweep_min: i128) -> PolicyConfig {
    PolicyConfig {
        fee_bps,
        fee_address: Some(fee_address),
        fee_sweep_min: sweep_min,
        ..test_policy()
    }
}

fn cap_error(error: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(error as u32)
}

/// The fee accrues in the contract when it is below the sweep threshold.
#[test]
fn test_fee_accrues_below_threshold() {
    let env = Env::default();
    let fee_address = Address::generate(&env);
    let f = open_policy(&env, fee_policy(100, fee_address.clone(), 1000), 1000, 1000);

    let sig = Commitment::new(f.channel_id.clone(), 200).sign(&f.key);
    f.client.settle(&200, &sig);

    assert_eq!(f.token.balance(&f.to), 200);
    assert_eq!(f.token.balance(&fee_address), 0);
    assert_eq!(f.client.accrued_fee(), 2);
    assert_eq!(f.client.balance(), 800);
}

/// Accrued fees sweep once they reach the configured minimum.
#[test]
fn test_fee_sweeps_at_threshold() {
    let env = Env::default();
    let fee_address = Address::generate(&env);
    let f = open_policy(&env, fee_policy(1000, fee_address.clone(), 100), 1200, 1000);

    let sig_one = Commitment::new(f.channel_id.clone(), 500).sign(&f.key);
    f.client.settle(&500, &sig_one);
    assert_eq!(f.client.accrued_fee(), 50);
    assert_eq!(f.token.balance(&fee_address), 0);

    let sig_two = Commitment::new(f.channel_id.clone(), 1000).sign(&f.key);
    f.client.settle(&1000, &sig_two);
    assert_eq!(f.token.balance(&fee_address), 100);
    assert_eq!(f.client.accrued_fee(), 0);
    assert_eq!(f.client.balance(), 100);
}

/// Closing waives a below-threshold fee and refunds the remainder.
#[test]
fn test_fee_waived_on_close() {
    let env = Env::default();
    let fee_address = Address::generate(&env);
    let f = open_policy(&env, fee_policy(100, fee_address.clone(), 1000), 1000, 1000);

    let sig_one = Commitment::new(f.channel_id.clone(), 500).sign(&f.key);
    f.client.settle(&500, &sig_one);
    assert_eq!(f.client.accrued_fee(), 5);

    let sig_two = Commitment::new(f.channel_id.clone(), 1000).sign(&f.key);
    f.client.close(&1000, &sig_two);
    assert_eq!(f.token.balance(&fee_address), 0);
    assert_eq!(f.client.accrued_fee(), 0);
    assert_eq!(f.token.balance(&f.funder), 0);
}

/// Refunding an overdue channel also waives a below-threshold fee.
#[test]
fn test_fee_waived_on_refund() {
    let env = Env::default();
    let fee_address = Address::generate(&env);
    let f = open_policy(&env, fee_policy(100, fee_address.clone(), 1000), 1000, 1000);

    let sig = Commitment::new(f.channel_id.clone(), 500).sign(&f.key);
    f.client.settle(&500, &sig);
    f.client.close_start();
    env.ledger().with_mut(|li| li.sequence_number += 101);
    f.client.refund();

    assert_eq!(f.token.balance(&fee_address), 0);
    assert_eq!(f.client.accrued_fee(), 0);
    assert_eq!(f.token.balance(&f.funder), 500);
}

/// A payout above the per-payment cap is rejected and the state stays unchanged.
#[test]
fn test_per_payment_cap_rejected() {
    let env = Env::default();
    let policy = PolicyConfig {
        per_payment_cap: 300,
        ..test_policy()
    };
    let f = open_policy(&env, policy, 1000, 1000);

    let sig_one = Commitment::new(f.channel_id.clone(), 300).sign(&f.key);
    f.client.settle(&300, &sig_one);

    let sig_two = Commitment::new(f.channel_id.clone(), 601).sign(&f.key);
    let result = f.client.try_settle(&601, &sig_two);
    assert_eq!(result, Err(Ok(cap_error(Error::PerPaymentCapExceeded))));
    assert_eq!(f.client.withdrawn(), 300);
}

/// The fixed period cap resets on a new time bucket and rejects overflow.
#[test]
fn test_period_cap_and_fixed_bucket() {
    let env = Env::default();
    let policy = PolicyConfig {
        period_cap: 500,
        period_duration_seconds: 100,
        ..test_policy()
    };
    let f = open_policy(&env, policy, 2000, 2000);
    env.ledger().with_mut(|li| li.timestamp = 150);

    let sig_one = Commitment::new(f.channel_id.clone(), 400).sign(&f.key);
    f.client.settle(&400, &sig_one);
    assert_eq!(f.client.period_bucket(), 1);
    assert_eq!(f.client.period_spent(), 400);

    let sig_two = Commitment::new(f.channel_id.clone(), 501).sign(&f.key);
    let rejected = f.client.try_settle(&501, &sig_two);
    assert_eq!(rejected, Err(Ok(cap_error(Error::PeriodCapExceeded))));
    assert_eq!(f.client.period_spent(), 400);

    let sig_three = Commitment::new(f.channel_id.clone(), 500).sign(&f.key);
    f.client.settle(&500, &sig_three);
    assert_eq!(f.client.period_spent(), 500);

    env.ledger().with_mut(|li| li.timestamp = 250);
    let sig_four = Commitment::new(f.channel_id.clone(), 600).sign(&f.key);
    f.client.settle(&600, &sig_four);
    assert_eq!(f.client.period_bucket(), 2);
    assert_eq!(f.client.period_spent(), 100);
    assert_eq!(f.client.withdrawn(), 600);
}

/// The per-merchant cap rejects a cumulative commitment above it.
#[test]
fn test_merchant_cap_rejected() {
    let env = Env::default();
    let policy = PolicyConfig {
        merchant_cap: 700,
        ..test_policy()
    };
    let f = open_policy(&env, policy, 1000, 1000);

    let sig_one = Commitment::new(f.channel_id.clone(), 500).sign(&f.key);
    f.client.settle(&500, &sig_one);

    let sig_two = Commitment::new(f.channel_id.clone(), 701).sign(&f.key);
    let result = f.client.try_settle(&701, &sig_two);
    assert_eq!(result, Err(Ok(cap_error(Error::MerchantCapExceeded))));

    let sig_three = Commitment::new(f.channel_id.clone(), 700).sign(&f.key);
    f.client.settle(&700, &sig_three);
    assert_eq!(f.client.merchant_paid(), 700);
}

/// An expired session key cannot settle even with a valid signature.
#[test]
fn test_session_expiry_rejected() {
    let env = Env::default();
    let policy = PolicyConfig {
        session_expires_at_ledger: 50,
        ..test_policy()
    };
    let f = open_policy(&env, policy, 1000, 1000);

    let sig_one = Commitment::new(f.channel_id.clone(), 100).sign(&f.key);
    f.client.settle(&100, &sig_one);

    env.ledger().with_mut(|li| li.sequence_number = 50);
    let sig_two = Commitment::new(f.channel_id.clone(), 200).sign(&f.key);
    let result = f.client.try_settle(&200, &sig_two);
    assert_eq!(result, Err(Ok(cap_error(Error::SessionExpired))));
    assert_eq!(f.client.withdrawn(), 100);
}

/// The funder can rotate and revoke the agent session key.
#[test]
fn test_session_key_rotate_and_revoke() {
    let env = Env::default();
    let f = open_policy(&env, test_policy(), 1000, 1000);
    let new_key = SigningKey::from_bytes(&[71u8; 32]);
    let new_pubkey = BytesN::from_array(&env, &new_key.verifying_key().to_bytes());

    f.client.rotate_session_key(&new_pubkey, &100u32);
    assert_eq!(f.client.session_key(), new_pubkey);
    assert_eq!(f.client.session_expires_at_ledger(), 100);

    let old_sig = Commitment::new(f.channel_id.clone(), 100).sign(&f.key);
    assert!(f.client.try_settle(&100, &old_sig).is_err());

    let new_sig = Commitment::new(f.channel_id.clone(), 100).sign(&new_key);
    f.client.settle(&100, &new_sig);
    f.client.revoke_session_key();
    assert!(f.client.session_revoked());

    let revoked_sig = Commitment::new(f.channel_id.clone(), 200).sign(&new_key);
    let result = f.client.try_settle(&200, &revoked_sig);
    assert_eq!(result, Err(Ok(cap_error(Error::SessionRevoked))));

    f.client.rotate_session_key(&new_pubkey, &0u32);
    assert!(!f.client.session_revoked());
    f.client.settle(&200, &revoked_sig);
    assert_eq!(f.client.withdrawn(), 200);
}

/// The recovery address can take over only after the fixed ledger delay.
#[test]
fn test_recovery_delay() {
    let env = Env::default();
    let recovery = Address::generate(&env);
    let policy = PolicyConfig {
        recovery: Some(recovery.clone()),
        recovery_delay_ledgers: 10,
        ..test_policy()
    };
    let f = open_policy(&env, policy, 1000, 1000);

    f.client.recovery_start();
    env.ledger().with_mut(|li| li.sequence_number = 9);
    assert!(f.client.try_recovery_claim().is_err());
    assert_eq!(f.client.from(), f.funder);

    env.ledger().with_mut(|li| li.sequence_number = 10);
    f.client.recovery_claim();
    assert_eq!(f.client.from(), recovery);
    assert!(f.client.recovery().is_none());
    assert!(f.client.recovery_effective_at_ledger().is_none());
    assert!(f.client.try_recovery_start().is_err());
}

/// The current funder can cancel a pending recovery handoff.
#[test]
fn test_recovery_cancel() {
    let env = Env::default();
    let recovery = Address::generate(&env);
    let policy = PolicyConfig {
        recovery: Some(recovery),
        recovery_delay_ledgers: 10,
        ..test_policy()
    };
    let f = open_policy(&env, policy, 1000, 1000);

    f.client.recovery_start();
    f.client.recovery_cancel();
    env.ledger().with_mut(|li| li.sequence_number = 20);
    assert!(f.client.try_recovery_claim().is_err());
    assert_eq!(f.client.from(), f.funder);
}

/// Policy getters expose the fixed terms and the one-entry allowlist.
#[test]
fn test_policy_getters_and_allowlist() {
    let env = Env::default();
    let fee_address = Address::generate(&env);
    let policy = PolicyConfig {
        fee_bps: 25,
        fee_address: Some(fee_address.clone()),
        fee_sweep_min: 10_000_000,
        per_payment_cap: 300,
        period_cap: 500,
        period_duration_seconds: 86_400,
        merchant_cap: 700,
        session_expires_at_ledger: 0,
        recovery: None,
        recovery_delay_ledgers: 0,
    };
    let f = open_policy(&env, policy, 2000, 1000);
    assert_eq!(f.client.fee_bps(), 25);
    assert_eq!(f.client.fee_address(), Some(fee_address));
    assert_eq!(f.client.fee_sweep_min(), 10_000_000);
    assert_eq!(f.client.per_payment_cap(), 300);
    assert_eq!(f.client.period_cap(), 500);
    assert_eq!(f.client.period_duration_seconds(), 86_400);
    assert_eq!(f.client.merchant_cap(), 700);
    assert!(f.client.is_allowed_payee(&f.to));
    let other = Address::generate(&env);
    assert!(!f.client.is_allowed_payee(&other));
}
