//! Commitment encoding, signed payload, and signature verification.

use soroban_sdk::{
    assert_with_error, contracttype, symbol_short, xdr::ToXdr, Address, Bytes, BytesN, Symbol,
};

use crate::types::{DataKey, Error};
use crate::Contract;

#[contracttype]
pub struct Commitment {
    pub(crate) domain: Symbol,
    pub(crate) network: BytesN<32>,
    pub(crate) channel: Address,
    pub(crate) amount: i128,
}

impl Commitment {
    /// Builds the signed commitment payload for a cumulative amount.
    pub fn new(channel: Address, amount: i128) -> Self {
        let network = channel.env().ledger().network_id();
        Commitment {
            domain: symbol_short!("chancmmt"),
            network,
            channel,
            amount,
        }
    }

    pub(crate) fn to_bytes(&self) -> Bytes {
        let env = self.channel.env();
        self.to_xdr(env)
    }

    pub(crate) fn verify(self, sig: &BytesN<64>) {
        let env = self.channel.env().clone();
        let revoked: bool = env
            .storage()
            .instance()
            .get(&DataKey::SessionRevoked)
            .unwrap_or(false);
        assert_with_error!(&env, !revoked, Error::SessionRevoked);
        let policy = Contract::policy(&env);
        if policy.session_expires_at_ledger != 0 {
            assert_with_error!(
                &env,
                env.ledger().sequence() < policy.session_expires_at_ledger,
                Error::SessionExpired
            );
        }
        let commitment_key: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::CommitmentKey)
            .expect("commitment key set in constructor");
        let payload = self.to_bytes();
        env.crypto().ed25519_verify(&commitment_key, &payload, sig);
    }
}
