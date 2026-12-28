"use strict";
/* Prism Arena — core logic (loadable in Node for tests, no DOM).
 *
 * A real-time race built on the Prism Drift beam mechanic (disclosed reuse:
 * grid parsing + beam tracing). Everything competitive is new here: the AI
 * opponent, round/match flow, combo and power-play scoring.
 *
 * Colors are bit masks: R=1, G=2, B=4. Filters ADD their channel to the beam.
 * Mirrors: orientation 0 = "/" , 1 = "\" . Clicking rotates.
 * Directions: 0=E, 1=S, 2=W, 3=N.
 */
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const REFLECT = {
  0: { 0: 3, 1: 2, 2: 1, 3: 0 }, // /
  1: { 0: 1, 1: 0, 2: 3, 3: 2 }, // \
};
const COLOR_NAMES = { 0: "void", 1: "red", 2: "green", 3: "yellow", 4: "blue", 5: "magenta", 6: "cyan", 7: "white" };

/* Arena puzzles. Same text format as Prism Drift levels:
   S source (fires east), / \ mirror (initial orientation), r g b filter,
   R G B Y M C W crystal needing that exact color, # wall, . empty.
   solution: orientations for mirrors in reading order.
   Every puzzle starts unsolved and has a known solution (verified in tests). */
const PUZZLES = [
  { name: "Warm-Up", rows: ["......", "S.rgb/", ".....W"], solution: [1] },
  { name: "Red Rush", rows: [".....", "S.r./", "....R"], solution: [1] },
  { name: "Double Bend", rows: [".........", "S.rgb/...", ".........", "...../..W"], solution: [1, 1] },
  { name: "Yellow Sprint", rows: ["..........", "S.r..../..", "..........", "......./gY"], solution: [1, 1] },
  { name: "Magenta Dash", rows: ["..........", "S.b..../..", "..........", "......./rM"], solution: [1, 1] },
  { name: "Cyan Circuit", rows: ["...........", "S.g..../...", "...........", ".../...\\...", "...........", "...\\..bC..."], solution: [1, 0, 0, 1] },
  { name: "White Noise GP", rows: ["...........", "S.r.g.../..", "...........", "......../bW"], solution: [1, 1] },
  { name: "Crossfire Arena", rows: ["...........", "S.r..../...", "..#........", ".../..g\\...", "...........", "...\\....Y.."], solution: [1, 0, 0, 1] },
  { name: "Long Way Home", rows: ["...........", "S.b..../...", "...........", ".../...\\...", "...........", "...\\..B...."], solution: [1, 0, 0, 1] },
  { name: "Chroma Final", rows: [".............", "S.r...../....", "......#......", ".../g...\\...", ".............", "...\\...b.W.."], solution: [1, 0, 0, 1] },
];

function parsePuzzle(puzzle) {
  const h = puzzle.rows.length, w = puzzle.rows[0].length;
  const cells = [], mirrors = [];
  let source = null;
  const targetColor = { R: 1, G: 2, B: 4, Y: 3, M: 5, C: 6, W: 7 };
  const filterColor = { r: 1, g: 2, b: 4 };
  for (let y = 0; y < h; y++) {
    cells.push([]);
    for (let x = 0; x < w; x++) {
      const ch = puzzle.rows[y][x];
      let cell = { type: "empty" };
      if (ch === "#") cell = { type: "wall" };
      else if (ch === "S") { cell = { type: "source" }; source = { x, y, dir: 0 }; }
      else if (ch === "/" || ch === "\\") { cell = { type: "mirror", ori: ch === "/" ? 0 : 1, id: mirrors.length }; mirrors.push(cell); }
      else if (filterColor[ch]) cell = { type: "filter", color: filterColor[ch] };
      else if (targetColor[ch]) cell = { type: "target", color: targetColor[ch] };
      cells[y].push(cell);
    }
  }
  return { w, h, cells, mirrors, source, name: puzzle.name, solution: puzzle.solution.slice() };
}

/* Trace the beam. Returns {segments:[{x1,y1,x2,y2,color}], lit:Set("x,y")} */
function trace(state) {
  const { w, h, cells, source } = state;
  const segments = [], lit = new Set();
  let x = source.x, y = source.y, dir = source.dir, color = 0;
  const seen = new Set();
  for (let step = 0; step < 400; step++) {
    const key = `${x},${y},${dir},${color}`;
    if (seen.has(key)) break;
    seen.add(key);
    const nx = x + DIRS[dir][0], ny = y + DIRS[dir][1];
    segments.push({ x1: x, y1: y, x2: nx, y2: ny, color });
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) break;
    const cell = cells[ny][nx];
    x = nx; y = ny;
    if (cell.type === "wall") break;
    if (cell.type === "filter") color |= cell.color;
    else if (cell.type === "mirror") dir = REFLECT[cell.ori][dir];
    else if (cell.type === "target") {
      if (color === cell.color) lit.add(`${x},${y}`);
      break; // crystals absorb the beam
    }
  }
  return { segments, lit };
}

function isSolved(state) {
  const total = state.cells.flat().filter(c => c.type === "target").length;
  return total > 0 && trace(state).lit.size === total;
}

function applySolution(state) {
  state.mirrors.forEach((m, i) => { m.ori = state.solution[i]; });
  return state;
}

/* Deterministic RNG (mulberry32) so AI behaviour is testable/reproducible. */
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* AI opponent: knows the solution (it is a solver), but acts like a player —
   one mirror flip per "think" tick, with a difficulty-based delay between
   ticks and a chance to flip a wrong mirror first (then fix it next tick).
   Difficulty: {tickMs, mistakeChance} */
const DIFFICULTIES = {
  rookie: { label: "Rookie", tickMs: 2600, mistakeChance: 0.35 },
  pro: { label: "Pro", tickMs: 1700, mistakeChance: 0.18 },
  champion: { label: "Champion", tickMs: 1050, mistakeChance: 0.07 },
};

function createAi(difficultyKey, rng) {
  const diff = DIFFICULTIES[difficultyKey] || DIFFICULTIES.pro;
  return {
    diff,
    rng: rng || Math.random,
    pendingFix: null, // mirror id the AI must flip back after a mistake
    boardRef: null,   // board the pending fix belongs to
    /* One AI move on its board. Returns flipped mirror id or null if solved. */
    move(state) {
      if (state !== this.boardRef) { this.boardRef = state; this.pendingFix = null; }
      if (isSolved(state)) return null;
      if (this.pendingFix !== null) {
        const id = this.pendingFix;
        this.pendingFix = null;
        state.mirrors[id].ori ^= 1;
        return id;
      }
      const wrong = state.mirrors.filter((m, i) => m.ori !== state.solution[i]);
      if (!wrong.length) return null;
      if (this.rng() < this.diff.mistakeChance) {
        // Flip a mirror that was already correct (a visible blunder).
        const correct = state.mirrors.filter((m, i) => m.ori === state.solution[i]);
        if (correct.length) {
          const pick = correct[Math.floor(this.rng() * correct.length)];
          pick.ori ^= 1;
          this.pendingFix = pick.id;
          return pick.id;
        }
      }
      const pick = wrong[Math.floor(this.rng() * wrong.length)];
      pick.ori ^= 1;
      return pick.id;
    },
  };
}

/* Scoring.
   - Solve a crystal: 100 base.
   - Combo: consecutive solves without the opponent scoring in between add
     +25 per streak step (streak 2 => +25, 3 => +50, ... capped at +100).
   - Power play: 15 s window, points doubled, once per round per side. */
const SCORE = { base: 100, comboStep: 25, comboCap: 100, powerPlayMs: 15000, roundMs: 90000, roundsToWin: 2 };

function solvePoints(streak, powerPlayActive) {
  const combo = Math.min(Math.max(streak - 1, 0) * SCORE.comboStep, SCORE.comboCap);
  return (SCORE.base + combo) * (powerPlayActive ? 2 : 1);
}

function createSide() {
  return { score: 0, streak: 0, solves: 0, powerPlayUntil: 0, powerPlayUsed: false };
}

/* Match state machine. Pure logic; the UI drives it with timestamps (ms).
   Phases: "round" -> "roundEnd" -> "round" ... -> "matchEnd".
   A round is 90 s of solving as many crystals as possible; both sides get
   the same puzzle sequence. Higher round score wins the round; first to
   win 2 rounds takes the match (best of 3). */
function createMatch(options) {
  const opts = options || {};
  const rng = makeRng(opts.seed != null ? opts.seed : 1);
  // Deterministic puzzle order, reshuffled when exhausted.
  let order = [];
  function nextPuzzleIndex() {
    if (!order.length) {
      order = PUZZLES.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    return order.pop();
  }
  return {
    phase: "round",
    round: 1,
    roundWins: { player: 0, ai: 0 },
    sides: { player: createSide(), ai: createSide() },
    boards: { player: null, ai: null },
    puzzleIndex: -1,
    roundEndsAt: 0,
    winner: null,
    lastRoundWinner: null,
    startRound(now) {
      this.phase = "round";
      this.sides = { player: createSide(), ai: createSide() };
      this.roundEndsAt = now + SCORE.roundMs;
      this.dealPuzzle();
    },
    dealPuzzle() {
      this.puzzleIndex = nextPuzzleIndex();
      this.boards.player = parsePuzzle(PUZZLES[this.puzzleIndex]);
      this.boards.ai = parsePuzzle(PUZZLES[this.puzzleIndex]);
    },
    /* Flip a mirror for a side. Returns events: [] or [{type:"solve",...}] */
    flip(sideKey, mirrorId, now) {
      if (this.phase !== "round" || now >= this.roundEndsAt) return [];
      const board = this.boards[sideKey];
      if (!board || !board.mirrors[mirrorId]) return [];
      board.mirrors[mirrorId].ori ^= 1;
      if (!isSolved(board)) return [{ type: "flip", side: sideKey, mirrorId }];
      return [this.registerSolve(sideKey, now)];
    },
    /* Called when a side's board is solved (player flip or AI move). */
    registerSolve(sideKey, now) {
      const side = this.sides[sideKey];
      const otherKey = sideKey === "player" ? "ai" : "player";
      side.streak += 1;
      this.sides[otherKey].streak = 0;
      const pp = now < side.powerPlayUntil;
      const points = solvePoints(side.streak, pp);
      side.score += points;
      side.solves += 1;
      const event = { type: "solve", side: sideKey, points, streak: side.streak, powerPlay: pp };
      this.dealPuzzle(); // next crystal for both — race continues
      return event;
    },
    activatePowerPlay(sideKey, now) {
      const side = this.sides[sideKey];
      if (this.phase !== "round" || side.powerPlayUsed) return false;
      side.powerPlayUsed = true;
      side.powerPlayUntil = now + SCORE.powerPlayMs;
      return true;
    },
    /* Advance time; ends the round when the clock runs out. */
    tick(now) {
      if (this.phase !== "round" || now < this.roundEndsAt) return null;
      const p = this.sides.player.score, a = this.sides.ai.score;
      this.lastRoundWinner = p === a ? null : (p > a ? "player" : "ai");
      if (this.lastRoundWinner) this.roundWins[this.lastRoundWinner] += 1;
      if (this.roundWins.player >= SCORE.roundsToWin || this.roundWins.ai >= SCORE.roundsToWin) {
        this.phase = "matchEnd";
        this.winner = this.roundWins.player > this.roundWins.ai ? "player" : "ai";
      } else {
        this.phase = "roundEnd";
        this.round += 1;
      }
      return { type: "roundEnd", winner: this.lastRoundWinner, matchWinner: this.winner };
    },
  };
}

if (typeof module !== "undefined") {
  module.exports = {
    PUZZLES, parsePuzzle, trace, isSolved, applySolution,
    makeRng, DIFFICULTIES, createAi, SCORE, solvePoints, createMatch, COLOR_NAMES,
  };
}
