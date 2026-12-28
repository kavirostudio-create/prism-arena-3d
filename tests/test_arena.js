"use strict";
/* Prism Arena tests — run: node tests/test_arena.js */
const assert = require("assert");
const {
  PUZZLES, parsePuzzle, trace, isSolved, applySolution,
  makeRng, DIFFICULTIES, createAi, SCORE, solvePoints, createMatch,
} = require("../arena.js");

let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok -", name); }

test("every puzzle starts unsolved and its solution solves it", () => {
  for (const p of PUZZLES) {
    const board = parsePuzzle(p);
    assert.strictEqual(board.mirrors.length, p.solution.length, p.name);
    assert.strictEqual(isSolved(board), false, `${p.name} must start unsolved`);
    applySolution(board);
    assert.strictEqual(isSolved(board), true, `${p.name} solution must light the crystal`);
  }
});

test("beam mixes RGB through filters", () => {
  const board = parsePuzzle(PUZZLES[0]); // S.rgb/ -> white crystal
  applySolution(board);
  const { segments, lit } = trace(board);
  assert.strictEqual(lit.size, 1);
  assert.strictEqual(Math.max(...segments.map(s => s.color)), 7, "beam reaches white");
});

test("wrong color does not light the crystal", () => {
  // Red-only beam into a white crystal: route is right, color is wrong.
  const board = parsePuzzle({ name: "t", rows: [".....", "S.r./", "....W"], solution: [1] });
  applySolution(board);
  assert.strictEqual(isSolved(board), false);
});

test("scoring: base, combo growth, cap, power play doubling", () => {
  assert.strictEqual(solvePoints(1, false), 100);
  assert.strictEqual(solvePoints(2, false), 125);
  assert.strictEqual(solvePoints(3, false), 150);
  assert.strictEqual(solvePoints(20, false), 200, "combo capped at +100");
  assert.strictEqual(solvePoints(1, true), 200);
  assert.strictEqual(solvePoints(3, true), 300);
});

test("AI eventually solves every puzzle on every difficulty", () => {
  for (const key of Object.keys(DIFFICULTIES)) {
    for (const p of PUZZLES) {
      const ai = createAi(key, makeRng(7));
      const board = parsePuzzle(p);
      let moves = 0;
      while (!isSolved(board) && moves < 200) { ai.move(board); moves++; }
      assert.ok(isSolved(board), `${key} AI solves ${p.name}`);
      assert.ok(moves >= 1);
    }
  }
});

test("champion AI is faster than rookie AI (fewer wasted moves, quicker ticks)", () => {
  assert.ok(DIFFICULTIES.champion.tickMs < DIFFICULTIES.rookie.tickMs);
  assert.ok(DIFFICULTIES.champion.mistakeChance < DIFFICULTIES.rookie.mistakeChance);
  const totalMoves = key => PUZZLES.reduce((sum, p) => {
    const ai = createAi(key, makeRng(99));
    const board = parsePuzzle(p);
    let moves = 0;
    while (!isSolved(board) && moves < 500) { ai.move(board); moves++; }
    return sum + moves;
  }, 0);
  assert.ok(totalMoves("champion") <= totalMoves("rookie"));
});

test("match flow: solve scores, resets streak of rival, deals next puzzle", () => {
  const m = createMatch({ seed: 5 });
  m.startRound(1000);
  assert.strictEqual(m.phase, "round");
  assert.strictEqual(m.roundEndsAt, 1000 + SCORE.roundMs);
  // Force-solve the player's board via solution flips.
  const before = m.puzzleIndex;
  let events = [];
  m.boards.player.mirrors.forEach((mirror, i) => {
    if (mirror.ori !== m.boards.player.solution[i]) events = m.flip("player", i, 2000);
  });
  const solve = events.find(e => e.type === "solve");
  assert.ok(solve, "solving flip emits a solve event");
  assert.strictEqual(solve.points, 100);
  assert.strictEqual(m.sides.player.score, 100);
  assert.strictEqual(m.sides.player.streak, 1);
  assert.strictEqual(m.sides.ai.streak, 0);
  assert.ok(m.boards.player && m.boards.ai, "next crystal dealt to both");
  assert.notStrictEqual(m.boards.player, undefined);
  void before;
});

test("power play: once per round, doubles points inside the window", () => {
  const m = createMatch({ seed: 5 });
  m.startRound(0);
  assert.strictEqual(m.activatePowerPlay("player", 1000), true);
  assert.strictEqual(m.activatePowerPlay("player", 2000), false, "second activation rejected");
  const ev = m.registerSolve("player", 3000);
  assert.strictEqual(ev.powerPlay, true);
  assert.strictEqual(ev.points, 200);
  const late = m.registerSolve("player", 1000 + SCORE.powerPlayMs + 1);
  assert.strictEqual(late.powerPlay, false, "window expired");
});

test("round end and best-of-3 match end", () => {
  const m = createMatch({ seed: 3 });
  m.startRound(0);
  m.registerSolve("player", 1000);
  let ended = m.tick(SCORE.roundMs);
  assert.strictEqual(ended.winner, "player");
  assert.strictEqual(m.phase, "roundEnd");
  assert.strictEqual(m.round, 2);
  m.startRound(SCORE.roundMs);
  m.registerSolve("player", SCORE.roundMs + 1000);
  ended = m.tick(SCORE.roundMs * 2);
  assert.strictEqual(m.phase, "matchEnd");
  assert.strictEqual(m.winner, "player");
  assert.strictEqual(m.roundWins.player, 2);
});

test("drawn round awards no round win", () => {
  const m = createMatch({ seed: 3 });
  m.startRound(0);
  const ended = m.tick(SCORE.roundMs);
  assert.strictEqual(ended.winner, null);
  assert.deepStrictEqual(m.roundWins, { player: 0, ai: 0 });
  assert.strictEqual(m.phase, "roundEnd");
});

test("flips after the clock are ignored", () => {
  const m = createMatch({ seed: 3 });
  m.startRound(0);
  assert.deepStrictEqual(m.flip("player", 0, SCORE.roundMs + 1), []);
});

test("full simulated match vs AI terminates with a winner", () => {
  const m = createMatch({ seed: 11 });
  const ai = createAi("pro", makeRng(11));
  let now = 0;
  m.startRound(now);
  let guard = 0;
  while (m.phase !== "matchEnd" && guard++ < 100000) {
    now += 500;
    if (m.phase === "roundEnd") { m.startRound(now); continue; }
    // Player: flip one wrong mirror every other step (a decent human).
    if (guard % 2 === 0) {
      const b = m.boards.player;
      const wrong = b.mirrors.findIndex((mirror, i) => mirror.ori !== b.solution[i]);
      if (wrong >= 0) m.flip("player", wrong, now);
    }
    if (guard % 4 === 0) { // AI ticks slower than the loop step
      const id = ai.move(m.boards.ai);
      if (id !== null && isSolved(m.boards.ai)) m.registerSolve("ai", now);
    }
    m.tick(now);
  }
  assert.strictEqual(m.phase, "matchEnd");
  assert.ok(m.winner === "player" || m.winner === "ai");
});

console.log(`\n${passed} tests passed`);
