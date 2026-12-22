use soroban_sdk::{contractevent, Address, BytesN};

use crate::PolicyConfig;

/// Emitted when the channel is opened via the constructor.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Open {
    /// The funder who deposited tokens into the channel.
    pub from: Address,
    /// The ed25519 public key used to verify commitment signatures.
    pub commitment_key: BytesN<32>,
    /// The recipient who can settle or close the channel using a commitment.
    pub to: Address,
    /// The SEP-41 token used for payments.
    pub token: Address,
    /// The initial deposit amount.
    pub amount: i128,
    /// The session budget: the highest cumulative commitment the channel accepts.
    pub max_amount: i128,
    /// The number of ledgers the funder has to wait before refund after close_start.
    pub refund_waiting_period: u32,
}

/// Emitted when channel close starts, either immediately via close or with
/// a waiting period via close_start.
///
/// The effective_at_ledger field indicates when the close is effective. If the
/// field indicates the current ledger then the close is immediate.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Close {
    /// The ledger sequence number at which the close becomes effective and
    /// the funder can call refund.
    pub effective_at_ledger: u32,
}

/// Emitted when the recipient receives funds via settle or close.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdraw {
    /// The recipient who received the funds.
    pub to: Address,
    /// The amount transferred to the recipient.
    pub amount: i128,
}

/// Emitted when the funder reclaims remaining funds via refund.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refund {
    /// The funder who received the refund.
    pub from: Address,
    /// The amount transferred to the funder. This is the entire remaining
    /// balance of the channel at the time of the refund.
    pub amount: i128,
}

/// Emitted when the channel opens with its fixed spending and fee policy.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicySet {
    pub policy: PolicyConfig,
}

/// Emitted when an operator fee is added to the contract accumulator.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeeAccrued {
    pub amount: i128,
    pub accrued: i128,
}

/// Emitted when the accrued operator fee is transferred to the fee address.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeeSwept {
    pub fee_address: Address,
    pub amount: i128,
}

/// Emitted when a below-threshold fee is waived on close or refund.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeeWaived {
    pub amount: i128,
}

/// Emitted when the funder rotates the agent session key.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SessionKeyRotated {
    pub commitment_key: BytesN<32>,
    pub expires_at_ledger: u32,
}

/// Emitted when the funder revokes the agent session key.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SessionKeyRevoked {
    pub revoked_at_ledger: u32,
}

/// Emitted when the recovery address starts the delayed owner handoff.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RecoveryStarted {
    pub effective_at_ledger: u32,
}

/// Emitted when the recovery address becomes the new funder.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RecoveryClaimed {
    pub from: Address,
}
