//! # Channel
//!
//! A unidirectional payment channel contract for Soroban (Stellar).
//!
//! A payment channel allows a funder to make many small payments to a recipient
//! off-chain, with only two on-chain transactions: opening the channel and
//! closing it. This avoids per-payment transaction fees and latency.
//!
//! > [!WARNING]
//! > **The contracts in this repository have not been audited.**
//!
//! ## Session budget and policy
//!
//! This fork of `stellar-experimental/one-way-channel` adds a session budget and
//! an on-chain spending policy. The deployer fixes `max_amount` and the policy
//! config when opening the channel. `settle` and `close` enforce the per-payment
//! cap, fixed-period cap, merchant cap, session key expiry, and session key
//! revoke. The fee rate, fee address, and sweep threshold are also fixed at
//! open. Fees accrue in the contract and sweep once they reach the threshold.
//! A scheduled recovery address can claim ownership after a fixed ledger delay.
//!
//! ## Participants
//!
//! - **Funder (`from`)**: Deposits tokens into the channel and signs
//!   commitments authorizing the recipient to settle or close the channel
//!   and receive a given amount.
//! - **Recipient (`to`)**: Receives commitments off-chain and can settle or
//!   close the channel on-chain at any time using a signed commitment.
//!
//! ## Expectations
//!
//! Participants have the following responsibilities to receive the funds owing
//! to them.
//!
//! ### Funder
//!
//! - Keeping the private key corresponding to `commitment_key` (the commitment signing key) secret.
//!
//! ### Recipient
//!
//! - Verifies the `refund_waiting_period` at channel creation is long
//!   enough to allow them to react to a close_start event.
//! - Verifies the `amount` in each commitment is less than the channels
//!   balance.
//! - Monitors the channel for [`event::Close`] events.
//! - Calls `settle` with a commitment promptly after seeing a close_start
//!   event, before the funder calls `refund`.
//!
//! ## State diagram
//!
//! ```mermaid
//! stateDiagram-v2
//!     [*] --> Open: __constructor
//!     Open --> Closed: close
//!     Open --> Closing: close_start
//!     Closing --> Closed: close
//!     Closing --> Closed: [after wait]
//!     Closed --> [*]: refund
//! ```
//!
//! `top_up`, `settle`, and `close` can be called in any state.
//!
//! ## Functions
//!
//! ### Lifecycle
//!
//! | Function | Description |
//! |---|---|
//! | `__constructor` | Open a channel with an initial deposit. Callable by the deployer, authorized by the funder. |
//! | `top_up` | Deposit additional tokens into the channel. |
//! | `settle` | Withdraw funds using a signed commitment without closing the channel. |
//! | `close` | Close the channel using a signed commitment, withdrawing funds to the recipient. Automatically tries to refund the funder. |
//! | `close_start` | Begin closing the channel, effective after a waiting period. |
//! | `refund` | Refund the remaining balance to the funder after the close is effective. |
//!
//! ### Helpers
//!
//! | Function | Description |
//! |---|---|
//! | `prepare_commitment` | Generate the commitment bytes to sign. |
//!
//! ### Getters (static)
//!
//! | Function | Description |
//! |---|---|
//! | `token` | Returns the token address. |
//! | `from` | Returns the funder address. |
//! | `to` | Returns the recipient address. |
//! | `refund_waiting_period` | Returns the refund waiting period in ledgers. |
//!
//! ### Getters (dynamic)
//!
//! | Function | Description |
//! |---|---|
//! | `deposited` | Returns the total amount deposited. |
//! | `balance` | Returns the current balance. |
//! | `withdrawn` | Returns the total amount already withdrawn. |
//!
//! ## Lifecycle
//!
//! ### 1. Open
//!
//! The channel is deployed with a SEP-41 token, funder address, recipient
//! address, an ed25519 `commitment_key` (public key), an initial deposit
//! amount, and a `refund_waiting_period` (in ledgers).
//!
//! The funder's tokens are transferred into the channel contract on deployment.
//! The funder can also top up the channel later using [`Contract::top_up`], or
//! by transferring the token directly to the channel contract address.
//!
//! ### 2. Off-chain payments
//!
//! The funder makes payments by signing commitments off-chain and sending them
//! to the recipient. A commitment authorizes the recipient to settle or
//! close the channel and receive a **cumulative total** amount. Each new
//! commitment replaces the previous one.
//!
//! For example:
//! - Commitment for 100: recipient can settle or close and receive 100.
//! - Commitment for 140: recipient can settle or close and receive 140
//!   (40 more if 100 was already settled).
//!
//! A commitment is an XDR serialized [`Commitment`] struct containing a domain
//! separator (`chancmmt`), the network ID, the channel contract address, and
//! the amount. The
//! funder signs the serialized bytes with the ed25519 key corresponding to the
//! `commitment_key`. Use [`Contract::prepare_commitment`] as a convenience to
//! generate the bytes to sign.
//!
//! The serialized commitment is an XDR `ScVal::Map` with four entries
//! (sorted alphabetically by key):
//!
//! ```text
//! ScVal::Map({
//!     Symbol("amount"):  I128(amount),
//!     Symbol("channel"): Address(channel_contract_address),
//!     Symbol("domain"):  Symbol("chancmmt"),
//!     Symbol("network"): BytesN<32>(network_id),
//! })
//! ```
//!
//! ### 3. Settle
//!
//! The recipient calls [`Contract::settle`] at any time with a commitment
//! amount and its signature. The contract verifies the signature, then
//! transfers the difference between the commitment amount and what has
//! already been withdrawn. If the commitment amount is less than or equal
//! to what has already been withdrawn, no transfer occurs.
//!
//! Settlement is optional. The recipient does not need to settle at all.
//! [`Contract::close`] will also settle any unsettled amount. The recipient
//! may choose to settle periodically to receive funds without closing the
//! channel.
//!
//! ### 4. Close
//!
//! The recipient calls [`Contract::close`] with a commitment amount and its
//! signature. Like `settle`, only the difference between the commitment
//! amount and what has already been withdrawn is transferred.
//!
//! After transferring the committed funds, the close function automatically
//! attempts to refund the remaining balance to the funder. This refund attempt
//! uses `try_transfer` and will silently succeed or fail without affecting the
//! withdrawal. If the automatic refund fails, the funder can call
//! [`Contract::refund`] to reclaim the remaining balance.
//!
//! Like `settle`, can be called even after the channel is closed, up until
//! the funder calls [`Contract::refund`] and the balance is drained.
//!
//! ### 5. Close Start
//!
//! The funder calls [`Contract::close_start`] to begin closing the channel.
//! The close does not take effect immediately. There is a waiting period of
//! `refund_waiting_period` ledgers.
//!
//! The recipient can still call [`Contract::settle`] or [`Contract::close`]
//! during and after the waiting period. Once the waiting period has elapsed,
//! the funder can call `refund` to reclaim the remaining balance.
//!
//! **Important:** The recipient should monitor for [`event::Close`] events and
//! settle or close before the funder calls `refund`.
//!
//! ### 6. Refund
//!
//! After the refund waiting period has elapsed, the funder calls
//! [`Contract::refund`] to reclaim whatever balance remains in the channel.
//! This transfers the **entire** remaining token balance to the funder,
//! including any amount the recipient was entitled to but did not settle or
//! close for.
//! The contract does not reserve funds for the recipient. If the recipient
//! has not closed before the funder calls refund, those funds are lost to
//! the recipient and assumed to be of no interest to the recipient.
//!
//! ## Security
//!
//! - Commitments are signed with an ed25519 key, not a Stellar account. The
//!   `commitment_key` is set at deployment and cannot be changed.
//! - The commitment includes a domain separator, the network ID, and the
//!   channel contract address, preventing signatures from being reused across
//!   networks, channels, or confused with other signed payloads.
//! - The refund waiting period protects the recipient: it gives them time to
//!   settle or close using their latest commitment before the funder can
//!   reclaim funds.

#![no_std]
// The constructor takes each channel parameter as a separate ABI argument.
#![allow(clippy::too_many_arguments)]
#[allow(unused_imports)]
use soroban_sdk::{
    assert_with_error, contract, contracterror, contractimpl, contracttype, symbol_short, token,
    xdr::ToXdr, Address, Bytes, BytesN, Env, Symbol,
};

pub mod event;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NegativeAmount = 1,
    NotClosed = 2,
    RefundWaitingPeriodNotElapsed = 3,
    AlreadyClosed = 4,
    CommitmentExceedsBudget = 5,
    PerPaymentCapExceeded = 6,
    PeriodCapExceeded = 7,
    MerchantCapExceeded = 8,
    SessionExpired = 9,
    SessionRevoked = 10,
    InvalidPolicy = 11,
    InsufficientBalanceForFee = 12,
    NoRecoveryRole = 13,
    RecoveryNotStarted = 14,
    RecoveryDelayNotElapsed = 15,
}

#[contracttype]
pub enum DataKey {
    Token,
    From,
    CommitmentKey,
    To,
    RefundWaitingPeriod,
    WithdrawnAmount,
    CloseEffectiveAtLedger,
    MaxAmount,
    Policy,
    AccruedFee,
    PeriodBucket,
    PeriodSpent,
    MerchantPaid,
    SessionRevoked,
    RecoveryEffectiveAtLedger,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyConfig {
    pub fee_bps: u32,
    pub fee_address: Option<Address>,
    pub fee_sweep_min: i128,
    pub per_payment_cap: i128,
    pub period_cap: i128,
    pub period_duration_seconds: u64,
    pub merchant_cap: i128,
    pub session_expires_at_ledger: u32,
    pub recovery: Option<Address>,
    pub recovery_delay_ledgers: u32,
}

#[contracttype]
pub struct Commitment {
    domain: Symbol,
    network: BytesN<32>,
    channel: Address,
    amount: i128,
}

impl Commitment {
    pub fn new(channel: Address, amount: i128) -> Self {
        let network = channel.env().ledger().network_id();
        Commitment {
            domain: symbol_short!("chancmmt"),
            network,
            channel,
            amount,
        }
    }

    fn to_bytes(&self) -> Bytes {
        let env = self.channel.env();
        self.to_xdr(env)
    }

    fn verify(self, sig: &BytesN<64>) {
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

#[contract]
pub struct Contract;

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

    /// Settle funds to the recipient using a signed commitment without closing
    /// the channel. The amount is the cumulative total the recipient is
    /// entitled to. Only the difference between the amount and what has already
    /// been withdrawn is transferred.
    ///
    /// The recipient does not need to settle after every commitment. They can
    /// accumulate multiple commitments and settle using only the latest
    /// (highest amount) commitment.
    ///
    /// If an older commitment with a lower amount is used after a higher amount
    /// has already been withdrawn, no funds are transferred.
    ///
    /// Can be called even after the channel is closed, up until the funder
    /// calls [`Contract::refund`] and the balance is drained.
    ///
    /// Callable by the recipient (to).
    ///
    /// # Auth
    /// - `to`: required.
    /// - Commitment signature serves as commitment_key authorization.
    pub fn settle(env: &Env, amount: i128, sig: BytesN<64>) {
        assert_with_error!(env, amount >= 0, Error::NegativeAmount);
        assert_with_error!(
            env,
            amount <= Self::max_amount(env),
            Error::CommitmentExceedsBudget
        );

        // Verify the recipient and commitment signature.
        let to = Self::to(env);
        to.require_auth();
        Commitment::new(env.current_contract_address(), amount).verify(&sig);
        Self::apply_payout(env, amount, false);
    }

    /// Close the channel using a signed commitment, withdrawing funds to the
    /// recipient. The amount is the cumulative total the recipient is entitled
    /// to. Only the difference between the amount and what has already been
    /// withdrawn is transferred.
    ///
    /// After transferring, this function automatically attempts to refund the
    /// remaining balance to the funder using `try_transfer`. This refund
    /// attempt will silently succeed or fail without affecting the withdrawal.
    /// If the automatic refund fails, the funder can call [`Contract::refund`]
    /// to reclaim the remaining balance.
    ///
    /// Can be called even after the channel is closed, up until the funder
    /// calls [`Contract::refund`] and the balance is drained.
    ///
    /// Callable by the recipient (to).
    ///
    /// # Auth
    /// - `to`: required.
    /// - Commitment signature serves as commitment_key authorization.
    pub fn close(env: &Env, amount: i128, sig: BytesN<64>) {
        assert_with_error!(env, amount >= 0, Error::NegativeAmount);
        assert_with_error!(
            env,
            amount <= Self::max_amount(env),
            Error::CommitmentExceedsBudget
        );

        // Verify the recipient and commitment signature.
        let to = Self::to(env);
        to.require_auth();
        Commitment::new(env.current_contract_address(), amount).verify(&sig);
        Self::apply_payout(env, amount, true);

        // Mark the channel as closed immediately if not already closed, or
        // resolve a pending close_start by setting the effective ledger to now.
        // If already effective, don't change it, the channel is already
        // effectively closed, and this close is just withdrawaing and
        // refunding.
        let effective_at_ledger = env.ledger().sequence();
        let already_effective =
            Self::close_effective_at_ledger(env).is_some_and(|l| l <= effective_at_ledger);
        if !already_effective {
            env.storage()
                .instance()
                .set(&DataKey::CloseEffectiveAtLedger, &effective_at_ledger);
            env.events().publish_event(&event::Close {
                effective_at_ledger,
            });
        }

        // Attempt to refund the remaining balance to the funder.
        let from = Self::from(env);
        let tc = Self::token_client(env);
        let balance = tc.balance(&env.current_contract_address());
        if balance > 0
            && tc
                .try_transfer(&env.current_contract_address(), &from, &balance)
                .is_ok()
        {
            env.events().publish_event(&event::Refund {
                from,
                amount: balance,
            });
        }
    }

    /// Begin closing the channel, effective after a waiting period. The
    /// recipient can still settle or close during and after the waiting
    /// period. After the close is effective, the funder can call refund to
    /// reclaim the remaining balance.
    ///
    /// **Important:** The recipient should settle or close whenever they see
    /// a [`event::Close`], before the funder calls `refund`.
    ///
    /// Callable by the funder (from).
    ///
    /// # Auth
    /// - `from`: required.
    pub fn close_start(env: &Env) -> Result<(), Error> {
        // Reject if the close effective ledger has already been reached.
        if let Some(effective_at_ledger) = Self::close_effective_at_ledger(env) {
            if env.ledger().sequence() >= effective_at_ledger {
                return Err(Error::AlreadyClosed);
            }
        }

        // Verify the funder.
        let from = Self::from(env);
        from.require_auth();

        // Set the close effective ledger.
        let refund_waiting_period = Self::refund_waiting_period(env);
        let effective_at_ledger = env
            .ledger()
            .sequence()
            .saturating_add(refund_waiting_period);
        env.storage()
            .instance()
            .set(&DataKey::CloseEffectiveAtLedger, &effective_at_ledger);

        env.events().publish_event(&event::Close {
            effective_at_ledger,
        });
        Ok(())
    }

    /// Refund the remaining balance to the funder after the close is effective.
    ///
    /// Can be called multiple times. This is useful if the funder accidentally
    /// deposits additional funds after closing. They can call refund
    /// again to reclaim the additional balance.
    ///
    /// Callable by the funder (from), after the close effective_at_ledger has
    /// been reached.
    ///
    /// # Auth
    /// - `from`: required.
    pub fn refund(env: &Env) -> Result<(), Error> {
        // Verify the close is effective.
        let effective_at_ledger = Self::close_effective_at_ledger(env).ok_or(Error::NotClosed)?;
        if env.ledger().sequence() < effective_at_ledger {
            return Err(Error::RefundWaitingPeriodNotElapsed);
        }

        // Verify the funder.
        let from = Self::from(env);
        from.require_auth();
        Self::finish_fee_on_close(env);

        // Transfer the remaining balance to the funder.
        let tc = Self::token_client(env);
        let balance = tc.balance(&env.current_contract_address());
        if balance > 0 {
            tc.transfer(&env.current_contract_address(), &from, &balance);
            env.events().publish_event(&event::Refund {
                from,
                amount: balance,
            });
        }
        Ok(())
    }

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

    /// Starts the delayed recovery handoff. The recovery address becomes the
    /// funder after `recovery_delay_ledgers` ledgers, unless the current funder cancels it.
    ///
    /// Callable by the recovery address.
    pub fn recovery_start(env: &Env) -> Result<(), Error> {
        let policy = Self::policy(env);
        let recovery = policy.recovery.ok_or(Error::NoRecoveryRole)?;
        recovery.require_auth();
        let effective_at_ledger = env
            .ledger()
            .sequence()
            .saturating_add(policy.recovery_delay_ledgers);
        env.storage()
            .instance()
            .set(&DataKey::RecoveryEffectiveAtLedger, &effective_at_ledger);
        env.events().publish_event(&event::RecoveryStarted {
            effective_at_ledger,
        });
        Ok(())
    }

    /// Completes the recovery handoff after the delay and makes the recovery
    /// address the new funder. The old funder loses refund and admin rights.
    ///
    /// Callable by the recovery address.
    pub fn recovery_claim(env: &Env) -> Result<(), Error> {
        let policy = Self::policy(env);
        let recovery = policy.recovery.ok_or(Error::NoRecoveryRole)?;
        recovery.require_auth();
        let effective_at_ledger =
            Self::recovery_effective_at_ledger(env).ok_or(Error::RecoveryNotStarted)?;
        if env.ledger().sequence() < effective_at_ledger {
            return Err(Error::RecoveryDelayNotElapsed);
        }
        env.storage().instance().set(&DataKey::From, &recovery);
        env.storage()
            .instance()
            .remove(&DataKey::RecoveryEffectiveAtLedger);
        env.events()
            .publish_event(&event::RecoveryClaimed { from: recovery });
        Ok(())
    }

    /// Cancels a pending recovery handoff before it is claimed.
    ///
    /// Callable by the current funder (from).
    pub fn recovery_cancel(env: &Env) {
        let from = Self::from(env);
        from.require_auth();
        env.storage()
            .instance()
            .remove(&DataKey::RecoveryEffectiveAtLedger);
    }

    /// Returns the fixed spending and fee policy.
    pub fn policy(env: &Env) -> PolicyConfig {
        env.storage()
            .instance()
            .get(&DataKey::Policy)
            .expect("policy is set in the constructor")
    }

    pub fn fee_bps(env: &Env) -> u32 {
        Self::policy(env).fee_bps
    }

    pub fn fee_address(env: &Env) -> Option<Address> {
        Self::policy(env).fee_address
    }

    pub fn fee_sweep_min(env: &Env) -> i128 {
        Self::policy(env).fee_sweep_min
    }

    pub fn accrued_fee(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::AccruedFee)
            .unwrap_or(0)
    }

    pub fn per_payment_cap(env: &Env) -> i128 {
        Self::policy(env).per_payment_cap
    }

    pub fn period_cap(env: &Env) -> i128 {
        Self::policy(env).period_cap
    }

    pub fn period_duration_seconds(env: &Env) -> u64 {
        Self::policy(env).period_duration_seconds
    }

    pub fn period_bucket(env: &Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::PeriodBucket)
            .unwrap_or(0)
    }

    pub fn period_spent(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::PeriodSpent)
            .unwrap_or(0)
    }

    pub fn merchant_cap(env: &Env) -> i128 {
        Self::policy(env).merchant_cap
    }

    pub fn merchant_paid(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::MerchantPaid)
            .unwrap_or(0)
    }

    pub fn session_key(env: &Env) -> BytesN<32> {
        env.storage()
            .instance()
            .get(&DataKey::CommitmentKey)
            .expect("session key is set in the constructor")
    }

    pub fn session_expires_at_ledger(env: &Env) -> u32 {
        Self::policy(env).session_expires_at_ledger
    }

    pub fn session_revoked(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::SessionRevoked)
            .unwrap_or(false)
    }

    pub fn recovery(env: &Env) -> Option<Address> {
        Self::policy(env).recovery
    }

    pub fn recovery_effective_at_ledger(env: &Env) -> Option<u32> {
        env.storage()
            .instance()
            .get(&DataKey::RecoveryEffectiveAtLedger)
    }

    /// The fixed recipient is the one-entry allowlist. Returns true only for that payee.
    pub fn is_allowed_payee(env: &Env, payee: Address) -> bool {
        payee == Self::to(env)
    }
}

impl Contract {
    fn token_client(env: &Env) -> token::Client<'_> {
        token::Client::new(env, &Self::token(env))
    }

    fn close_effective_at_ledger(env: &Env) -> Option<u32> {
        env.storage()
            .instance()
            .get(&DataKey::CloseEffectiveAtLedger)
    }

    fn validate_policy(env: &Env, policy: &PolicyConfig, from: &Address, to: &Address) {
        assert_with_error!(env, policy.fee_bps <= 10_000, Error::InvalidPolicy);
        assert_with_error!(env, policy.fee_sweep_min >= 0, Error::InvalidPolicy);
        assert_with_error!(env, policy.per_payment_cap >= 0, Error::InvalidPolicy);
        assert_with_error!(env, policy.period_cap >= 0, Error::InvalidPolicy);
        assert_with_error!(env, policy.merchant_cap >= 0, Error::InvalidPolicy);
        if policy.fee_bps > 0 {
            assert_with_error!(env, policy.fee_address.is_some(), Error::InvalidPolicy);
            if let Some(fee_address) = &policy.fee_address {
                assert_with_error!(
                    env,
                    *fee_address != *to && *fee_address != env.current_contract_address(),
                    Error::InvalidPolicy
                );
            }
        }
        if policy.period_cap > 0 {
            assert_with_error!(
                env,
                policy.period_duration_seconds > 0,
                Error::InvalidPolicy
            );
        }
        if let Some(recovery) = &policy.recovery {
            assert_with_error!(env, *recovery != *from, Error::InvalidPolicy);
            assert_with_error!(env, policy.recovery_delay_ledgers > 0, Error::InvalidPolicy);
        }
    }

    fn apply_payout(env: &Env, amount: i128, closing: bool) {
        let withdrawn = Self::withdrawn(env);
        let payout = amount - withdrawn;
        if payout <= 0 {
            if closing {
                Self::finish_fee_on_close(env);
            }
            return;
        }

        let policy = Self::policy(env);
        Self::check_caps(env, &policy, amount, payout);

        let fee = if policy.fee_bps > 0 {
            payout * (policy.fee_bps as i128) / 10_000
        } else {
            0
        };
        let accrued_after = Self::accrued_fee(env) + fee;
        let can_sweep = policy.fee_address.is_some()
            && policy.fee_sweep_min > 0
            && accrued_after >= policy.fee_sweep_min;
        let keep_accrued = !closing || can_sweep;
        let needed = payout + if keep_accrued { accrued_after } else { 0 };
        let balance = Self::token_client(env).balance(&env.current_contract_address());
        if accrued_after > 0 {
            assert_with_error!(env, balance >= needed, Error::InsufficientBalanceForFee);
        }

        env.storage()
            .instance()
            .set(&DataKey::WithdrawnAmount, &amount);
        env.storage()
            .instance()
            .set(&DataKey::MerchantPaid, &amount);
        Self::token_client(env).transfer(&env.current_contract_address(), Self::to(env), &payout);
        env.events().publish_event(&event::Withdraw {
            to: Self::to(env),
            amount: payout,
        });
        env.storage()
            .instance()
            .set(&DataKey::AccruedFee, &accrued_after);
        if fee > 0 {
            env.events().publish_event(&event::FeeAccrued {
                amount: fee,
                accrued: accrued_after,
            });
        }
        if can_sweep {
            Self::sweep_fee(env, &policy, accrued_after);
        } else if closing {
            Self::waive_fee(env, accrued_after);
        }
    }

    fn check_caps(env: &Env, policy: &PolicyConfig, amount: i128, payout: i128) {
        if policy.per_payment_cap > 0 {
            assert_with_error!(
                env,
                payout <= policy.per_payment_cap,
                Error::PerPaymentCapExceeded
            );
        }
        if policy.merchant_cap > 0 {
            assert_with_error!(
                env,
                amount <= policy.merchant_cap,
                Error::MerchantCapExceeded
            );
        }
        if policy.period_cap == 0 {
            return;
        }
        let bucket = env.ledger().timestamp() / policy.period_duration_seconds;
        let stored_bucket: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PeriodBucket)
            .unwrap_or(0);
        let stored_spent: i128 = env
            .storage()
            .instance()
            .get(&DataKey::PeriodSpent)
            .unwrap_or(0);
        let spent = if stored_bucket == bucket {
            stored_spent
        } else {
            0
        };
        let new_spent = spent + payout;
        assert_with_error!(
            env,
            new_spent <= policy.period_cap,
            Error::PeriodCapExceeded
        );
        env.storage()
            .instance()
            .set(&DataKey::PeriodBucket, &bucket);
        env.storage()
            .instance()
            .set(&DataKey::PeriodSpent, &new_spent);
    }

    fn finish_fee_on_close(env: &Env) {
        let accrued = Self::accrued_fee(env);
        if accrued <= 0 {
            return;
        }
        let policy = Self::policy(env);
        let can_sweep = policy.fee_address.is_some()
            && policy.fee_sweep_min > 0
            && accrued >= policy.fee_sweep_min;
        if can_sweep {
            let balance = Self::token_client(env).balance(&env.current_contract_address());
            assert_with_error!(env, balance >= accrued, Error::InsufficientBalanceForFee);
            Self::sweep_fee(env, &policy, accrued);
        } else {
            Self::waive_fee(env, accrued);
        }
    }

    fn sweep_fee(env: &Env, policy: &PolicyConfig, accrued: i128) {
        let fee_address = policy.fee_address.as_ref().expect("fee address is checked");
        Self::token_client(env).transfer(&env.current_contract_address(), fee_address, &accrued);
        env.storage().instance().set(&DataKey::AccruedFee, &0i128);
        env.events().publish_event(&event::FeeSwept {
            fee_address: fee_address.clone(),
            amount: accrued,
        });
    }

    fn waive_fee(env: &Env, accrued: i128) {
        env.storage().instance().set(&DataKey::AccruedFee, &0i128);
        env.events()
            .publish_event(&event::FeeWaived { amount: accrued });
    }
}

mod test;
