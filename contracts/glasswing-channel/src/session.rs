//! Agent session key rotation and revocation.

use soroban_sdk::{contractimpl, BytesN, Env};

use crate::event;
use crate::types::DataKey;
use crate::{Contract, ContractArgs, ContractClient};

#[contractimpl]
impl Contract {
    /// Rotates the agent session key and sets its expiry ledger. Zero means no expiry.
    /// Existing commitments signed by the old key stop working immediately.
    ///
    /// Callable by the funder (from).
    pub fn rotate_session_key(env: &Env, new_key: BytesN<32>, expires_at_ledger: u32) {
        let from = Self::from(env);
        from.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::CommitmentKey, &new_key);
        let mut policy = Self::policy(env);
        policy.session_expires_at_ledger = expires_at_ledger;
        env.storage().instance().set(&DataKey::Policy, &policy);
        env.storage()
            .instance()
            .set(&DataKey::SessionRevoked, &false);
        env.events().publish_event(&event::SessionKeyRotated {
            commitment_key: new_key,
            expires_at_ledger,
        });
    }

    /// Revokes the current agent session key until the funder rotates it.
    ///
    /// Callable by the funder (from).
    pub fn revoke_session_key(env: &Env) {
        let from = Self::from(env);
        from.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::SessionRevoked, &true);
        env.events().publish_event(&event::SessionKeyRevoked {
            revoked_at_ledger: env.ledger().sequence(),
        });
    }
}
