/**
 * How Sveta Trojka pays, in coins, and nothing else: pure, so that the rules can change here alone.
 * A turn is one card of three words, each with its method, in order. The team on turn earns 1, 2 and 3 coins for
 * the first, second and third, and 3 more for all three. Before the turn the captains of the other teams may bet how
 * many it will guess, staking up to 10 of their coins and no more than they have: right wins the stake, wrong loses it.
 */
import type { TrioCard } from "./api"

export type Method = TrioCard["words"][number]["method"]
export const METHOD_NAMES: Record<Method, string> = { explain: "Objasni", draw: "Nacrtaj", act: "Pokaži" }

/** The words of a turn. */
export const WORDS = 3
export const START_COINS = 9
/** What the first, second and third word of a turn pays when it is guessed. */
export const WORD_COINS = [1, 2, 3]
/** Paid on top when all of them are guessed. */
export const ALL_BONUS = 3
export const MAX_STAKE = 10

/** How many of the words the team on turn will guess, and the coins staked on it. */
export type Bet = { guess: number; stake: number }

/** What the team on turn earns; `hits` tells, word by word in the order they were given, which were guessed. */
export function wordsCoins(hits: boolean[]): number {
  const paid = hits.reduce((sum, hit, i) => sum + (hit ? WORD_COINS[i] ?? 0 : 0), 0)
  return paid + (hits.length === WORDS && hits.every(Boolean) ? ALL_BONUS : 0)
}

/** The most a team with these coins may stake: it cannot bet itself below nothing. */
export const maxStake = (coins: number) => Math.max(0, Math.min(MAX_STAKE, coins))

/** A bet as it may be placed by a team with these coins, or `null` for none. */
export function placedBet(bet: Bet | null, coins: number): Bet | null {
  if (!bet) return null
  const stake = Math.min(maxStake(coins), Math.max(0, Math.round(bet.stake)))
  return stake ? { guess: Math.max(0, Math.min(WORDS, Math.round(bet.guess))), stake } : null
}

/** What a bet brings the team that placed it: the stake when it guessed right, minus the stake, never below nothing, when not. */
export function betCoins(bet: Bet | null, guessed: number, coins: number): number {
  if (!bet) return 0
  return bet.guess === guessed ? bet.stake : -Math.min(bet.stake, Math.max(0, coins))
}

/** What a confirmed turn brings each team: the team on turn for its words, the others for their bets. */
export function settleTurn(coins: number[], playing: number, hits: boolean[], bets: (Bet | null)[]): number[] {
  const guessed = hits.filter(Boolean).length
  return coins.map((have, i) => (i === playing ? wordsCoins(hits) : betCoins(bets[i] ?? null, guessed, have)))
}
