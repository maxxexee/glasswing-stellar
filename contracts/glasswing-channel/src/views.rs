//! Channel configuration and balance getters, plus commitment bytes helper.

use soroban_sdk::{assert_with_error, contractimpl, Address, Bytes, Env};

use crate::commitment::Commitment;
use crate::types::{DataKey, Error};
use crate::{Contract, ContractArgs, ContractClient};

#[contractimpl]
impl Contract {
    /// Returns the token address.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn token(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Token)
            .expect("token set in constructor")
    }

    /// Returns the funder address.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn from(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::From)
            .expect("funder set in constructor")
    }

    /// Returns the recipient address.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn to(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::To)
            .expect("recipient set in constructor")
    }

    /// Returns the refund waiting period in ledgers.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn refund_waiting_period(env: &Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::RefundWaitingPeriod)
            .expect("refund period set in constructor")
    }

    /// Returns the session budget: the highest cumulative commitment that
    /// `settle` or `close` will accept.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn max_amount(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::MaxAmount)
            .expect("MaxAmount is set in the constructor")
    }

    /// Returns the balance of the channel. This is the deposited amount
    /// minus any amount already withdrawn.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn balance(env: &Env) -> i128 {
        Self::token_client(env).balance(&env.current_contract_address())
    }

    /// Returns the total amount deposited into the channel.
    ///
    /// This is the balance plus the amount already withdrawn. Refunded
    /// amounts are considered no longer deposited.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn deposited(env: &Env) -> i128 {
        Self::balance(env) + Self::withdrawn(env)
    }

    /// Returns the total amount already withdrawn by the recipient via
    /// `settle` or `close`.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn withdrawn(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::WithdrawnAmount)
            .unwrap_or(0)
    }

    /// Returns the XDR serialized bytes of a commitment for the given amount.
    ///
    /// The returned bytes must be signed by the ed25519 key corresponding to
    /// the `commitment_key` stored in the channel. The resulting signature,
    /// along with the amount, can be passed to `settle` or `close` by the
    /// recipient.
    ///
    /// Commitments are typically prepared off-chain. This function is provided
    /// as a convenience.
    ///
    /// Callable by anyone.
    ///
    /// # Auth
    /// None.
    pub fn prepare_commitment(env: &Env, amount: i128) -> Bytes {
        assert_with_error!(env, amount >= 0, Error::NegativeAmount);
        Commitment::new(env.current_contract_address(), amount).to_bytes()
    }
}
