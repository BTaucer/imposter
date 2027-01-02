/**
 * How Sveta Trojka pays, in coins, and nothing else: pure, so that the rules can change here alone.
 * A turn is one card of three words, each with its method, in order. The team on turn earns the coins of each word it
 * guesses (by default 1, 2 and 3 for the first, second and third), and a bonus for all three. Before the turn the
 * captains of the other teams may bet how many it will guess, staking up to `maxStake` of their coins and no more than
 * they have: right wins the stake, wrong loses it. What each pays is a setting of the game (docs/game-settings.md).
 */
import type { TrioCard } from "./api"
import { DEFAULTS, type TrioCoins } from "./game-settings"

export type Method = TrioCard["words"][number]["method"]
export const METHOD_NAMES: Record<Method, string> = { explain: "Objasni", draw: "Nacrtaj", act: "Pokaži" }

/** The words of a turn. */
export const WORDS = 3
export const DEFAULT_COINS: TrioCoins = DEFAULTS.trio.coins

/** How many of the words the team on turn will guess, and the coins staked on it. */
export type Bet = { guess: number; stake: number }

/** What the team on turn earns; `hits` tells, word by word in the order they were given, which were guessed. */
export function wordsCoins(hits: boolean[], config: TrioCoins = DEFAULT_COINS): number {
  const paid = hits.reduce((sum, hit, i) => sum + (hit ? config.words[i] ?? 0 : 0), 0)
  return paid + (hits.length === WORDS && hits.every(Boolean) ? config.bonus : 0)
}

/** What all three words bring together. */
export const allCoins = (config: TrioCoins = DEFAULT_COINS) => wordsCoins(Array(WORDS).fill(true), config)

/** The most a team with these coins may stake: it cannot bet itself below nothing. */
export const maxStake = (coins: number, config: TrioCoins = DEFAULT_COINS) => Math.max(0, Math.min(config.maxStake, coins))

/** A bet as it may be placed by a team with these coins, or `null` for none. */
export function placedBet(bet: Bet | null, coins: number, config: TrioCoins = DEFAULT_COINS): Bet | null {
  if (!bet) return null
  const stake = Math.min(maxStake(coins, config), Math.max(0, Math.round(bet.stake)))
  return stake ? { guess: Math.max(0, Math.min(WORDS, Math.round(bet.guess))), stake } : null
}

/** What a bet brings the team that placed it: the stake when it guessed right, minus the stake, never below nothing, when not. */
export function betCoins(bet: Bet | null, guessed: number, coins: number): number {
  if (!bet) return 0
  return bet.guess === guessed ? bet.stake : -Math.min(bet.stake, Math.max(0, coins))
}

/** What a confirmed turn brings each team: the team on turn for its words, the others for their bets. */
export function settleTurn(coins: number[], playing: number, hits: boolean[], bets: (Bet | null)[], config: TrioCoins = DEFAULT_COINS): number[] {
  const guessed = hits.filter(Boolean).length
  return coins.map((have, i) => (i === playing ? wordsCoins(hits, config) : betCoins(bets[i] ?? null, guessed, have)))
}
