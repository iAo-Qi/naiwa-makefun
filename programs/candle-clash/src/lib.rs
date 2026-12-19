//! Candle Clash — a 60-second Long/Short arena built on MagicBlock Ephemeral Rollups.
//!
//! On-chain API facts (macros, CPI builders, version pins) come from the official
//! MagicBlock docs; see `NOTES.md` for sources.  The program deliberately keeps
//! price discovery off-chain: `settle` receives an `end_price` from the caller.
//! Points are computed by the shared pure logic (see `shared/game-logic.js`) and
//! mirrored here for the on-chain `winner` field.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{delegate, ephemeral};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;

declare_id!("4wDocBKF7jxUbvJjPMu6YUodEYF9wKG8FxnRaEhjy6YG");

/// Fixed-point scale for prices (6 decimals): 1_500_000_00 => stored as i64.
pub const PRICE_SCALE: i64 = 1_000_000;

/// Side encoding, shared with the client and demo.
pub const SIDE_SHORT: u8 = 0;
pub const SIDE_LONG: u8 = 1;
/// Winner encoding stored on Arena: 0 = short, 1 = long, 2 = push.
pub const WINNER_PUSH: u8 = 2;

pub const ARENA_SEED: &[u8] = b"arena";
pub const PLAYER_SEED: &[u8] = b"player";

// Account sizes (8-byte Anchor discriminator + fields + 1 byte slack).
pub const ARENA_SPACE: usize = 8 + 8 + 32 + 8 + 8 + 8 + 8 + 1 + 8 + 8 + 1 + 1;
pub const PLAYER_SPACE: usize = 8 + 32 + 32 + 1 + 8 + 8 + 1 + 1;

/// Pure helper: resolve the winning side from scaled prices.
/// LONG wins on a strictly higher close, SHORT on strictly lower, otherwise PUSH.
pub fn winner_from_prices(start_price: i64, end_price: i64) -> u8 {
    if end_price > start_price {
        SIDE_LONG
    } else if end_price < start_price {
        SIDE_SHORT
    } else {
        WINNER_PUSH
    }
}

#[ephemeral]
#[program]
pub mod candle_clash {
    use super::*;

    /// Create a round on the base layer. `start_price`/`end_price` are i64
    /// fixed-point values scaled by `PRICE_SCALE`.
    pub fn initialize_round(
        ctx: Context<InitializeRound>,
        round_id: u64,
        start_price: i64,
        start_ts: i64,
        end_ts: i64,
    ) -> Result<()> {
        require!(end_ts > start_ts, ErrorCode::InvalidRoundWindow);
        let arena = &mut ctx.accounts.arena;
        arena.round_id = round_id;
        arena.authority = ctx.accounts.authority.key();
        arena.start_price = start_price;
        arena.end_price = 0;
        arena.start_ts = start_ts;
        arena.end_ts = end_ts;
        arena.settled = false;
        arena.total_long_taps = 0;
        arena.total_short_taps = 0;
        arena.winner = WINNER_PUSH;
        arena.bump = ctx.bumps.arena;
        Ok(())
    }

    /// Delegate the Arena PDA to the MagicBlock delegation program so it can be
    /// used as writable on the Ephemeral Rollup. Call on the base layer.
    /// Pass a specific ER validator as the first remaining account to pin it.
    pub fn delegate_arena(ctx: Context<DelegateArena>, round_id: u64) -> Result<()> {
        let round_id_bytes = round_id.to_le_bytes();
        ctx.accounts.delegate_arena(
            &ctx.accounts.payer,
            &[ARENA_SEED, round_id_bytes.as_ref()],
            DelegateConfig {
                validator: ctx.remaining_accounts.first().map(|acc| acc.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    /// Add a tap to the caller's Player PDA for `side`. Intended to be sent to
    /// the ER (zero fee, ~10ms) during the live round — this is the core loop.
    pub fn tap(ctx: Context<Tap>, side: u8) -> Result<()> {
        require!(side == SIDE_SHORT || side == SIDE_LONG, ErrorCode::InvalidSide);
        let arena = &mut ctx.accounts.arena;
        require!(!arena.settled, ErrorCode::RoundSettled);

        let player = &mut ctx.accounts.player;
        if player.taps == 0 {
            player.arena = arena.key();
            player.owner = ctx.accounts.owner.key();
            player.side = side;
            player.bump = ctx.bumps.player;
        }
        require!(player.side == side, ErrorCode::SideLocked);
        player.taps = player.taps.checked_add(1).ok_or(ErrorCode::Overflow)?;

        if side == SIDE_LONG {
            arena.total_long_taps = arena
                .total_long_taps
                .checked_add(1)
                .ok_or(ErrorCode::Overflow)?;
        } else {
            arena.total_short_taps = arena
                .total_short_taps
                .checked_add(1)
                .ok_or(ErrorCode::Overflow)?;
        }
        Ok(())
    }

    /// Finalize a round with the closing price and resolve the winner.
    /// Guarded by `settled` so a round can never be settled twice.
    pub fn settle(ctx: Context<Settle>, end_price: i64) -> Result<()> {
        require!(!ctx.accounts.arena.settled, ErrorCode::AlreadySettled);
        let arena = &mut ctx.accounts.arena;
        arena.end_price = end_price;
        arena.winner = winner_from_prices(arena.start_price, end_price);
        arena.settled = true;
        Ok(())
    }

    /// Commit the latest Arena state back to the base layer and release the PDA
    /// from delegation. Uses the official MagicIntentBundleBuilder CPI.
    pub fn commit_and_undelegate(ctx: Context<CommitAndUndelegate>) -> Result<()> {
        // Serialize the Anchor account before the CPI reads it.
        ctx.accounts.arena.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.arena.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct InitializeRound<'info> {
    #[account(
        init,
        payer = authority,
        space = ARENA_SPACE,
        seeds = [ARENA_SEED, round_id.to_le_bytes().as_ref()],
        bump
    )]
    pub arena: Account<'info, Arena>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

/// `#[delegate]` generates `delegate_arena(...)`; `del` marks the PDA to delegate.
#[delegate]
#[derive(Accounts)]
pub struct DelegateArena<'info> {
    pub payer: Signer<'info>,
    /// CHECK: the Arena PDA to delegate.
    #[account(mut, del)]
    pub arena: AccountInfo<'info>,
}

#[derive(Accounts)]
pub struct Tap<'info> {
    #[account(mut, seeds = [ARENA_SEED, arena.round_id.to_le_bytes().as_ref()], bump = arena.bump)]
    pub arena: Account<'info, Arena>,
    #[account(
        init_if_needed,
        payer = owner,
        space = PLAYER_SPACE,
        seeds = [PLAYER_SEED, arena.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub player: Account<'info, Player>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut, seeds = [ARENA_SEED, arena.round_id.to_le_bytes().as_ref()], bump = arena.bump)]
    pub arena: Account<'info, Arena>,
    pub authority: Signer<'info>,
}

/// Accounts required by the `MagicIntentBundleBuilder` CPI.
#[derive(Accounts)]
pub struct CommitAndUndelegate<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ARENA_SEED, arena.round_id.to_le_bytes().as_ref()], bump = arena.bump)]
    pub arena: Account<'info, Arena>,
    /// CHECK: MagicBlock context account (PDA of the magic program).
    pub magic_context: AccountInfo<'info>,
    /// CHECK: MagicBlock program account.
    pub magic_program: AccountInfo<'info>,
}

#[account]
pub struct Arena {
    pub round_id: u64,
    pub authority: Pubkey,
    pub start_price: i64,
    pub end_price: i64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub settled: bool,
    pub total_long_taps: u64,
    pub total_short_taps: u64,
    pub winner: u8,
    pub bump: u8,
}

#[account]
pub struct Player {
    pub arena: Pubkey,
    pub owner: Pubkey,
    pub side: u8,
    pub taps: u64,
    pub points: u64,
    pub settled: bool,
    pub bump: u8,
}

#[error_code]
pub enum ErrorCode {
    #[msg("invalid round window")]
    InvalidRoundWindow,
    #[msg("side must be 0 (short) or 1 (long)")]
    InvalidSide,
    #[msg("a player cannot switch side within a round")]
    SideLocked,
    #[msg("round is already settled")]
    RoundSettled,
    #[msg("round already settled: duplicate settle rejected")]
    AlreadySettled,
    #[msg("arithmetic overflow")]
    Overflow,
}
