//! Settle, close, close_start, and refund lifecycle entry points.

use soroban_sdk::{assert_with_error, contractimpl, BytesN, Env};

use crate::commitment::Commitment;
use crate::event;
use crate::types::{DataKey, Error};
use crate::{Contract, ContractArgs, ContractClient};

#[contractimpl]
impl Contract {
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
}
