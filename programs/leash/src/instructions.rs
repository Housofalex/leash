// One file per instruction, inside the instructions/ folder.
pub mod agent_pay;
pub mod close_leash;
pub mod create_leash;
pub mod deposit;
pub mod set_paused;
pub mod update_rules;
pub mod withdraw;

pub use agent_pay::*;
pub use close_leash::*;
pub use create_leash::*;
pub use deposit::*;
pub use set_paused::*;
pub use update_rules::*;
pub use withdraw::*;
