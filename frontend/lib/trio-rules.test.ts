import { expect, it } from "vitest"
import { DEFAULT_COINS, allCoins, betCoins, maxStake, placedBet, settleTurn, wordsCoins } from "./trio-rules"

it("pays 1, 2 and 3 coins for the words in their order, and 3 more for all three", () => {
  expect(wordsCoins([false, false, false])).toBe(0)
  expect(wordsCoins([true, false, false])).toBe(1)
  expect(wordsCoins([false, true, false])).toBe(2)
  expect(wordsCoins([false, false, true])).toBe(3)
  expect(wordsCoins([true, true, false])).toBe(3)
  expect(wordsCoins([true, true, true])).toBe(6 + DEFAULT_COINS.bonus)
})

it("lets a team stake at most 10 coins, and no more than it has", () => {
  expect([maxStake(0), maxStake(4), maxStake(10), maxStake(25), maxStake(-3)]).toEqual([0, 4, 10, DEFAULT_COINS.maxStake, 0])
  expect(placedBet({ guess: 7, stake: 30 }, 25)).toEqual({ guess: 3, stake: 10 })
  expect(placedBet({ guess: -1, stake: 5 }, 3)).toEqual({ guess: 0, stake: 3 })
  // Nothing staked, or nothing to stake, is no bet.
  expect(placedBet({ guess: 2, stake: 0 }, 9)).toBeNull()
  expect(placedBet({ guess: 2, stake: 4 }, 0)).toBeNull()
  expect(placedBet(null, 9)).toBeNull()
})

it("wins the stake for the right number of words and loses it otherwise, never below nothing", () => {
  expect(betCoins({ guess: 2, stake: 4 }, 2, 9)).toBe(4)
  expect(betCoins({ guess: 2, stake: 4 }, 3, 9)).toBe(-4)
  expect(betCoins({ guess: 0, stake: 5 }, 0, 9)).toBe(5)
  // Coins corrected down after the bet was placed.
  expect(betCoins({ guess: 1, stake: 5 }, 2, 3)).toBe(-3)
  expect(betCoins(null, 2, 9)).toBe(0)
})

it("settles a turn: the team on turn for its words, each other team for its bet", () => {
  expect(settleTurn([9, 9, 9, 9], 1, [true, true, false], [{ guess: 2, stake: 3 }, { guess: 3, stake: 9 }, { guess: 1, stake: 10 }, null]))
    .toEqual([3, 3, -9, 0])
})

it("pays and limits the bets as the game's coins say", () => {
  const config = { start: 0, words: [0, 5, 10], bonus: 20, maxStake: 3 }
  expect(wordsCoins([true, false, false], config)).toBe(0)
  expect(wordsCoins([false, true, true], config)).toBe(15)
  expect(wordsCoins([true, true, true], config)).toBe(35)
  expect(allCoins(config)).toBe(35)
  expect(allCoins()).toBe(9)
  expect(maxStake(25, config)).toBe(3)
  expect(placedBet({ guess: 1, stake: 9 }, 25, config)).toEqual({ guess: 1, stake: 3 })
  expect(settleTurn([4, 4], 0, [true, true, true], [null, { guess: 2, stake: 3 }], config)).toEqual([35, -3])
})
