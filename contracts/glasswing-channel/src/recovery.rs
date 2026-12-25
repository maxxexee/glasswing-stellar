//! Delayed recovery handoff from the current funder to the recovery address.

use soroban_sdk::{contractimpl, Env};

use crate::event;
use crate::types::{DataKey, Error};
use crate::{Contract, ContractArgs, ContractClient};

#[contractimpl]
impl Contract {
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
    /// The recovery role is cleared once claimed.
    ///
    /// Callable by the recovery address.
    pub fn recovery_claim(env: &Env) -> Result<(), Error> {
        let mut policy = Self::policy(env);
        let recovery = policy.recovery.clone().ok_or(Error::NoRecoveryRole)?;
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
        policy.recovery = None;
        env.storage().instance().set(&DataKey::Policy, &policy);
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
}
