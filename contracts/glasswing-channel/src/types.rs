//! Contract errors, storage keys, and the fixed channel policy shape.

use soroban_sdk::{contracterror, contracttype, Address};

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
