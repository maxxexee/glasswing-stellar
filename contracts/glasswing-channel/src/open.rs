//! Channel opening, initial deposit, and top ups.

use soroban_sdk::{assert_with_error, contractimpl, Address, BytesN, Env};

use crate::event;
use crate::types::{DataKey, Error, PolicyConfig};
use crate::{Contract, ContractArgs, ContractClient};

#[contractimpl]
impl Contract {
    /// Open a channel by depositing tokens from the funder to the contract.
    ///
    /// - `token`: The SEP-41 token used for payments.
    /// - `from`: The funder who deposits tokens into the channel.
    /// - `commitment_key`: The ed25519 public key used to verify commitment
    ///   signatures. See `prepare_commitment` for details on
    ///   commitments.
    /// - `to`: The recipient who can settle or close the channel using
    ///   signed commitments.
    /// - `amount`: The initial deposit amount.
    /// - `refund_waiting_period`: The number of ledgers the recipient has to
    ///   close after `close_start` is called, before `refund`
    ///   becomes available. This value should be large enough to give the
    ///   recipient time to observe a close event and submit a close,
    ///   otherwise the recipient may not accept the channel. However, it
    ///   should not be so large that the funder cannot reclaim funds in a
    ///   timely manner. Setting zero or a very low number results in
    ///   near-immediate refunds, which is almost certainly not useful for
    ///   either participant.
    ///
    /// Callable by the deployer.
    ///
    /// # Auth
    /// - `from`: required.
    /// `max_amount` is the session budget: the highest cumulative commitment
    /// that `settle` or `close` will accept. It is fixed at deploy and is
    /// independent from the deposit. `policy` fixes the per-payment cap,
    /// period cap, merchant cap, fee terms, session expiry, and recovery role.
    ///
    /// # Auth
    /// - `from`: required.
    pub fn __constructor(
        env: &Env,
        token: Address,
        from: Address,
        commitment_key: BytesN<32>,
        to: Address,
        amount: i128,
        max_amount: i128,
        refund_waiting_period: u32,
        policy: PolicyConfig,
    ) {
        assert_with_error!(env, amount >= 0, Error::NegativeAmount);
        assert_with_error!(env, max_amount >= 0, Error::NegativeAmount);
        Self::validate_policy(env, &policy, &from, &to);

        // Store channel configuration.
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::From, &from);
        env.storage()
            .instance()
            .set(&DataKey::CommitmentKey, &commitment_key);
        env.storage().instance().set(&DataKey::To, &to);
        env.storage()
            .instance()
            .set(&DataKey::MaxAmount, &max_amount);
        env.storage()
            .instance()
            .set(&DataKey::RefundWaitingPeriod, &refund_waiting_period);
        env.storage().instance().set(&DataKey::Policy, &policy);
        env.storage().instance().set(&DataKey::AccruedFee, &0i128);
        env.storage().instance().set(&DataKey::PeriodBucket, &0u64);
        env.storage().instance().set(&DataKey::PeriodSpent, &0i128);
        env.storage().instance().set(&DataKey::MerchantPaid, &0i128);
        env.storage()
            .instance()
            .set(&DataKey::SessionRevoked, &false);

        // Deposit initial funds.
        Self::top_up(env, amount);

        env.events().publish_event(&event::Open {
            from,
            commitment_key,
            to,
            token,
            amount,
            max_amount,
            refund_waiting_period,
        });
        env.events().publish_event(&event::PolicySet { policy });
    }

    /// Top up the channel by transferring the amount of the channels token from the funder (from
    /// address).
    ///
    /// Note: The funder can also top up the channel by transferring tokens
    /// directly to the channel contract address outside of this function.
    ///
    /// Callable by funder (from).
    ///
    /// # Auth
    /// - `from`: required.
    pub fn top_up(env: &Env, amount: i128) {
        assert_with_error!(env, amount >= 0, Error::NegativeAmount);
        let from = Self::from(env);
        from.require_auth();
        if amount > 0 {
            // Transfer tokens from the funder to the channel.
            Self::token_client(env).transfer(&from, env.current_contract_address(), &amount);
        }
    }
}
