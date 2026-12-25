//! Fixed policy getters and constructor-time policy validation.

use soroban_sdk::{assert_with_error, contractimpl, Address, BytesN, Env};

use crate::types::{DataKey, Error, PolicyConfig};
use crate::{Contract, ContractArgs, ContractClient};

#[contractimpl]
impl Contract {
    /// Returns the fixed spending and fee policy.
    pub fn policy(env: &Env) -> PolicyConfig {
        env.storage()
            .instance()
            .get(&DataKey::Policy)
            .expect("policy is set in the constructor")
    }

    /// Returns the fixed operator fee in basis points.
    pub fn fee_bps(env: &Env) -> u32 {
        Self::policy(env).fee_bps
    }

    /// Returns the fixed operator fee recipient, when set.
    pub fn fee_address(env: &Env) -> Option<Address> {
        Self::policy(env).fee_address
    }

    /// Returns the minimum accrued fee that sweeps to the fee address.
    pub fn fee_sweep_min(env: &Env) -> i128 {
        Self::policy(env).fee_sweep_min
    }

    /// Returns the accrued operator fee held by the contract.
    pub fn accrued_fee(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::AccruedFee)
            .unwrap_or(0)
    }

    /// Returns the per-payment cap in base units. Zero means no cap.
    pub fn per_payment_cap(env: &Env) -> i128 {
        Self::policy(env).per_payment_cap
    }

    /// Returns the fixed-period cap in base units. Zero means no cap.
    pub fn period_cap(env: &Env) -> i128 {
        Self::policy(env).period_cap
    }

    /// Returns the fixed period length in seconds.
    pub fn period_duration_seconds(env: &Env) -> u64 {
        Self::policy(env).period_duration_seconds
    }

    /// Returns the stored period bucket index.
    pub fn period_bucket(env: &Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::PeriodBucket)
            .unwrap_or(0)
    }

    /// Returns the amount spent in the stored period bucket.
    pub fn period_spent(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::PeriodSpent)
            .unwrap_or(0)
    }

    /// Returns the cumulative merchant cap in base units. Zero means no cap.
    pub fn merchant_cap(env: &Env) -> i128 {
        Self::policy(env).merchant_cap
    }

    /// Returns the cumulative amount paid to the recipient.
    pub fn merchant_paid(env: &Env) -> i128 {
        env.storage()
            .instance()
            .get(&DataKey::MerchantPaid)
            .unwrap_or(0)
    }

    /// Returns the current session commitment public key.
    pub fn session_key(env: &Env) -> BytesN<32> {
        env.storage()
            .instance()
            .get(&DataKey::CommitmentKey)
            .expect("session key is set in the constructor")
    }

    /// Returns the session key expiry ledger. Zero means no expiry.
    pub fn session_expires_at_ledger(env: &Env) -> u32 {
        Self::policy(env).session_expires_at_ledger
    }

    /// Returns true when the session key is revoked.
    pub fn session_revoked(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::SessionRevoked)
            .unwrap_or(false)
    }

    /// Returns the recovery address, when a recovery role is set.
    pub fn recovery(env: &Env) -> Option<Address> {
        Self::policy(env).recovery
    }

    /// Returns the pending recovery ledger, when recovery started.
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
    pub(crate) fn validate_policy(env: &Env, policy: &PolicyConfig, from: &Address, to: &Address) {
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
}
