//! Payout calculation, cap checks, and operator fee accrual and sweep.

use soroban_sdk::{assert_with_error, Env};

use crate::event;
use crate::types::{DataKey, Error, PolicyConfig};
use crate::Contract;

impl Contract {
    pub(crate) fn apply_payout(env: &Env, amount: i128, closing: bool) {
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
            payout * i128::from(policy.fee_bps) / 10_000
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

    pub(crate) fn check_caps(env: &Env, policy: &PolicyConfig, amount: i128, payout: i128) {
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

    pub(crate) fn finish_fee_on_close(env: &Env) {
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

    pub(crate) fn sweep_fee(env: &Env, policy: &PolicyConfig, accrued: i128) {
        let fee_address = policy.fee_address.as_ref().expect("fee address is checked");
        Self::token_client(env).transfer(&env.current_contract_address(), fee_address, &accrued);
        env.storage().instance().set(&DataKey::AccruedFee, &0i128);
        env.events().publish_event(&event::FeeSwept {
            fee_address: fee_address.clone(),
            amount: accrued,
        });
    }

    pub(crate) fn waive_fee(env: &Env, accrued: i128) {
        env.storage().instance().set(&DataKey::AccruedFee, &0i128);
        env.events()
            .publish_event(&event::FeeWaived { amount: accrued });
    }
}
