# Chess Trainer (web)

A chess training app that runs entirely in the browser: play and practise
against Stockfish, game reviews with a plain-English coach, training
(lessons, puzzles, opening drills), your mistakes as spaced-repetition
puzzles, and a suggestion each day for what to train, from your own games.

- **Live:** https://el-g33.github.io/chess-trainer/ (unlisted: `noindex`, keep it that way)
- **Stack:** Vite + TypeScript, [chessops](https://github.com/niklasf/chessops),
  [chessground](https://github.com/lichess-org/chessground), Stockfish 19 (lite, WASM) in a web worker.
- **Licence:** GPL-3.0-or-later. The owner has chosen to stay open source
  (Stockfish, chessground and chessops are GPL-3.0 too).
- Nothing leaves the user's device: games, reviews, mistakes and
  settings live in the browser's localStorage.

## Commands

```bash
npm ci                 # install (also copies Stockfish into public/stockfish)
npm run dev            # dev server on :5173
npx tsc --noEmit -p .  # type-check
npm test               # tests/node/run.mjs: all 6 files must pass
npm run build          # production build into dist/ (+ offline copy)
```

## Where things are

- `src/review.ts` move ratings; `src/analyser.ts` Stockfish pool (depths: quick, deep, light)
- `src/narrate.ts`, `src/tactics.ts`, `src/reasons.ts`, `src/better.ts` the coach's words
  (concrete facts only: loose pieces, forks, pins, threats, look-ahead lines)
- `src/pointArrows.ts` a good move's main point in a review: one sentence and its arrows from the same fact (green guards or
  attacks, red their threat, yellow what it prepares or prevents); drawn by `reviewShapes` in `src/app/draw.ts`
- `src/plan.ts` what each slip in your games was about (its theme), and positions to practise; `src/rateGame.ts`
  rates a whole game without the screen (shared by the app and `tools/`)
- `src/app/` the screens: `coach.ts` (views, history), `matches.ts` (games, result card),
  `openingDemos.ts` (practice / Your mistakes), `train.ts` (lessons, puzzles),
  `themePuzzles.ts` (puzzles by theme for training sets), `keyMoments.ts` (turning points),
  `backNav.ts` (Back), `sidebar.ts` (desktop layout), `onlineGames.ts` (imports)
- `src/grades.ts` a review's first word on a move: its grade and a set line for it, picked by the winning chance either side of the move (never a reason);
  the reasons wait behind Why? and Show best under the board (`gradeSays`, `whySays`, `bestSays`, `belowButtons` in `coach.ts`); what a slip cost is a slice
  of the eval bar in the grade's colour (`drawCost` in `src/app/draw.ts`); each grade's badge is one shape (`src/badge.ts`)
- Mute the coach's words (Settings, Game reviews; off by default): the owner's experiment (29 December 2026) to see if the drawings tell the story without words. CSS only
  (`body.coach-muted`, set in `drawCoachFace`); to remove it, take out `coachMuteBox` and those rules
- Show best is a step aside from the game (`aside`, `backToPlayed` in `coach.ts`): the move strip dims, and ‹, › and Back to my move all just put the played
  move back; one tap, one thing, and only one piece slides at a time: the move on the board is taken back, a beat, then the other is played (`rollBack` in `src/app/draw.ts`)
- `src/app/settling.ts` a review opens at once and grades each move as its look comes in; the closer looks (good moves close to the line too, `nearTheLine`) (a likely slip shows "Checking" until its own is in),
  then the coach's "what if" looks, go on behind it, the move on the screen first. Slips are saved and turning points shown once the labels are final;
  leaving early keeps what's found. Today's game waits for everything (`prepHooks.whole`)
  Labels don't depend on which look finishes first: a position's own look and the look at the move that led to it are kept apart (`own`, `from`,
  `isJudged` in `src/analyser.ts`), and the closer looks go in rounds (`round` in `src/app/ratings.ts`)
- In a coached game without a clock, the reply to your slip waits until you've read the coach's words (`slipRead` in `src/app/matches.ts`): a tap on the words
  goes on sooner, a card or a look back holds it, and the move can be taken back meanwhile; the words aren't typed again when the reply comes
- `src/openingSummary.ts` My openings (scores, move tables, sparring lines); `src/openingStory.ts` what checked
  games say (practice sets, how games go, one game's story); `src/app/gameChecks.ts` checks your games in the
  background; `src/app/newGames.ts` the quick check after an import (its loading screen) and full reviews ahead of time (a switch); `src/app/playOut.ts` playing a practised position on for 5 moves
- `src/app/openingCheck.ts` the opening card in a game's stats; a setup step or pawn break that never came is only a miss (a cross, not a dash) when
  Stockfish says it was better than a move you played (`judgeSetup`, `judgeBreak` in `src/repertoire.ts`; the review's own look goes first, so the two agree)
- `src/accuracy.ts` accuracy, one way everywhere (`accuracyOf`: 100 less 12 times the average winning chance given away a move, to the power 0.6; fitted on 192 real scores, 31 December 2026); `scale: 2`
  marks scores kept that way (`SavedGame`, `GameSummary`), older ones aren't shown beside them; its colours never use the blunders' red (`accuracyRating`)
- `src/app/howDoing.ts` Home (a greeting, one button for what's next, accuracy at each time control; no ratings anywhere on
  it); `src/nextUp.ts` what that button suggests (your most frequent slip; trained
  lately, the next one); `src/app/howPlay.ts` the screens behind it (one time control, How you play); figures in `src/phaseStats.ts`
- `src/chances.ts` the chances their slips gave you and whether you took them (from the background checks, no Stockfish); `src/workingOn.ts` the one
  thing you've chosen to work on (an opening, or your middlegames or endgames), taking turns with your games in Today's training (`todays` in `howDoing.ts`)
- `src/quietMove.ts` why a quiet move is marked down, from asking Stockfish "what if": what if you'd passed (the review looks at that
  position for your quiet slips), what if their best answer weren't there; said before the other reasons in `verdict`
- `src/playable.ts` Playable: your small slips that only one quiet reply troubles (nothing lost or missed, and the coach can say what the reply does),
  shown in four steps, each with its own board (`steps` in `coach.ts`); applied in `moveReviews` unless you're coached on the top move
- `src/futures.ts` why any move is better than another, by comparing the two futures (what falls, what's threatened, what no longer works, what differs on
  the board, what they're about to do next, what it prepares, what it goes after, the step it needs to come first for), each scored by how much of the slip it explains; asked when the coach's own words give no reason,
  or only a soft one, which it replaces when it has something concrete (`lacksReason`, `strong`; queued in `moveReviews`, said by `withReason` in `coach.ts`);
  words that blame a move for something that falls whichever you play are put right (`misplaced`, `putRight`); nearly level and no reason: "a little more accurate";
  `src/ledger.ts` the things on the board it weighs, worth what `tools/fitLedger.ts` learnt from Stockfish's scores
- `src/phrasebook.ts` the coach's phrasebook: every idea with its sentence (blanks for pieces and squares) and the check that must hold first;
  all the coach's words on your own slips in a review come from it (`slipSays`; what `verdict` says is only used where an idea matches it, `found`).
  Say things the way players do: tempo, pawn break, outpost, prophylactic, the exchange, backward pawn; each only when the board shows it
- `src/drawings.ts` reasons you can see: the phrasebook's idea drawn on the board (worked out again from the position; no drawing when it doesn't
  agree with the sentence), drawn by `src/app/drawMarks.ts`; the bubble names the idea and whose move it is, a tap gives the sentence (`drawnSteps` in `coach.ts`)
- Why? says a few words and lets the drawing tell it, with no sentence after it saying the same again (`whySays`, `shown`). Every drawing's title is short and names the pieces ("Fork: king and rook").
  Their slips get the same drawings, worked out for them and turned round (`src/otherSide.ts`), only when something falls or could have; `lostToo` in `phrasebook.ts` what your move lost when the reason is all in the better one
- `src/why.ts` what Why? shows (`whySteps`, shared by the screen and the check); `emptyReason` the words that are no reason. When it would say one, the formula speaks instead
- Why? opens with a coach's line for the idea ("You moved the guard away.", `src/plainWords.ts`: one to three for each idea in the phrasebook) with the pieces marked on the
  board. One picture, one line: a second tap on the same picture only says what the first left out (what it wins, why it can't be helped), and an idea the words
  "there was a threat" don't tell is said in full at once (`overPicture`); `why-check` fails when a second tap adds nothing. What falls later is played out a tap at a time. A reason that's in the better move shows the better move, never their reply.
  Play it out is only offered when the moves teach why (`src/sequence.ts`, `leadsTo`), quiet moves included: the line leads to something you can point at (a piece gone, checkmate, a passed pawn, an outpost,
  a king that can't castle, broken pawns, worth a good part of the slip) that the other move doesn't lead to, and every move on the way has a purpose to name; not when Why? plays them out itself, nor for a two-move tactic the picture shows (`worthPlaying`). Whether there's a picture has nothing to do with it. Under Show best your own slip has Find it yourself too.
  Their slips get the same reasons as yours; the looks behind them are only asked for as you come to the move (`near` in `src/app/ratings.ts`), so a review isn't kept waiting.
  A reason is only said once the looks it's built on are in ("Let me see why…", `whyPending`), and then it stays (`told` in `coach.ts`).
  An idea without a drawing of its own gets one from the pieces and squares its sentence names (`src/pictures.ts`), so nothing is said without something to see
- In a review, a slip's Why? is a headline and then the board (30 December 2026, the owner's wording: "You missed a chance to play a fork", "You've allowed the opponent to develop
  with tempo", "You lose a rook"): `storySteps` in `src/why.ts` (when it has nothing to go on, `whySteps` speaks as before; so do Playable, coached games and why-check).
  `src/coachRead.ts` reads Stockfish's two lines for what was conceded and how; `src/headline.ts` picks between it and the phrasebook's words and makes the headline;
  a reason is only given when the board shows it (`sharpen`, `shows` and `CLEAR` in `src/story.ts`, 31 December 2026: "rather a non-reason than a misleading one"); otherwise "There was a better move", and Why? goes straight to the better one (`NO_REASON`, `whySays`); a square a pawn guarded and gave up is one (`gaveUp`);
  `src/story.ts` plays the moves out, one a tap, each with what it does and its arrows, and stops when the point is made. How the rules were tested (50 new slips at a time) is in the data repo, `trial/method`
- `src/yourMove.ts` Why? is about the move you played, Show best about the better one, and they never say the same (`why-check` counts it): when the reason is all in the better
  move, Why? says what yours gives them time for (Stockfish's first reply, or its second when level with it, if it does something you can see and the better move takes that away; a missed fork, win or checkmate comes first), what it doesn't do, or else what chance was missed, on your own move's board
  Show best never credits the better move with what another piece goes on doing ("leaves your knight on e4"): it says what the move itself does, then what the other piece still does (`leftAlone` in `src/why.ts`)
- `src/formula.ts` the formula every reason has to fit: which move, what it does, to what, why, what it costs; blanks filled from the board and Stockfish's two lines, always the
  same plain sentence ("Allows pawn to e5. It attacks your knight on f6. It can't move: your queen is behind it. You lose a knight."). `soft`: true of many moves
- `node tools/why-check.mjs` runs both over the saved slips (`batch/slips.json`, in the data repo) and counts silent answers, missing drawings, answers about the wrong move and blanks, idea by idea; it fails above 1% silent.
  Run it after any change to the coach's words
- `node tools/fact-check.mjs` puts every sentence said about the saved slips to the board (`tools/factCheck.ts`, which never asks the code that wrote it): is it so, is it this move
  that does it, was it so already, is it just as true of the move you played, has it been said? Fails above 0.3% of slips. Run it with `why-check` after any change to the coach's words
  and before every publish; a new kind of sentence needs a rule there. It can't tell a true reason from the best one: read a fresh 50 slips as well
- `src/otherLines.ts` Stockfish's other lines have their say before a reason is given (31 December 2026): your best defences to their best answer (`defend`), their second answer to the better move, and how
  you go on after their first (`win`; both in `src/futures.ts`). `src/story.ts` tells the line in the middle (`typical`); the last gate (`agreed`) only lets "you lose", "you missed a chance to win", a missed
  fork or pin through when two in three of the lines bear it out to their ends
- `node tools/lines-check.mjs` puts every headline to a stronger look (depth 19, four lines; `tools/linesCheck.ts`) than the one the coach sees (depth 16, two lines, as in the app) and fails when more than 5%
  don't hold. The looks are in the data repo's `batch/` (`node tools/lines-look.mjs app`, then `exam`). Run it with `fact-check` after any change to headlines. Rules were made on slips 1 to 600 of the exam;
  601 to 900 are kept for marking (`lines-check.mjs 601 900`): don't make rules from those. The mark can't go much below 3 to 4%: a depth-22 look at 60 headlines (1 January 2027) overturned 11 of the 17
  the judge had failed, and 3 of the 43 it had passed. Judge a rule by the slips it wasn't made on: one that looked like 2% on its own slips was no better than chance on new ones
- Show best's reasons count in `lines-check` too, with the same 5% limit (2 January 2027: they were marked but never counted). In `storyOf`: a guard is only said when the piece would fall without it
  and doesn't fall anyway (`needless`), a plan when half of Stockfish's lines carry it out (`idle`), a "key square" by name and only when their piece goes there (`keySquare`), and what's as true
  of your own move (both get the piece away, any king move gets out of check) is said as "Both moves…, but f4 is a better square than h4"
- `src/similar.ts` the move played beside the better one, when nothing lost or missed can be named (1 January 2027, from 50 slips at full strength for 90 seconds a position): the other rook, the other
  capturer, the wrong square, one piece attacked instead of two, a pawn that could wait, a check that gives them a free move.
- `src/missedMove.ts` the last thing tried before "There was a better move" (2 January 2027): what the better move does that yours doesn't (attacks a piece, hits two, takes, swaps, castles,
  stops them castling, the open file, the pawn break, an exchange sacrifice), for slips of 10 points or more and only when two in three of Stockfish's lines bear it out; and, for any slip, the right moves
  in the wrong order and who gets the open file. A quiet move with none of these stays without a reason
- `src/exact.ts` the last look at a sentence before it's said ("adds another guard", "keeps attacking", "keeps up the threat"); filler ("a better square", "makes room") gives way to what the
  move does, or to "I can't point to one clear reason" (`VAGUE`, `FILLER` in `src/story.ts`)
- A game between two others gets the same reasons and drawings, for both sides' slips, worked out for the side that slipped; `nameWords` in `src/otherSide.ts` puts
  White and Black in place of "you" and "they"
- A piece pinned already, to the king or to something dearer, and a quiet move that goes after it: `hitsPinned` in `src/winIdea.ts`
- `src/later.ts` "a few moves later": what's lost or could have been won later on, played out a tap at a time with a ring on the piece
  to watch (their answer plays by itself first, `via`; so do all the moves in between when it falls much later); a step is named after an idea only when the board shows it (`playedOutSteps` in `coach.ts`);
  `failsSteps` the same for a move of theirs that no longer works after the better one
  `tacticSteps` a skewer, a trapped piece, a discovered attack, the defender removed; `tradeSteps` a trade counted in points, `nextSteps` a better move they can take, or that hits a piece: their answer, then your next move; `mateSteps` a checkmate with a cross on every square the king can't go to
- `src/winIdea.ts` how a piece gets won in a line (fork, pin, skewer, discovered attack or check, guard taken, trapped, outnumbered, unguarded), read off the moves; used by
  `lineWords` in `narrate.ts` and by `futures.ts`
- `src/trades.ts` what a trade did for the side that took back, and what a quiet move is for when it attacks nothing (used by `quietMove.ts`)
- `src/missedChance.ts` what a missed better move would have done, and what their last move left weak
- `src/fullEngine.ts` the opt-in full-strength Stockfish (~99 MB, downloaded in 8 MB checked parts into
  the browser's cache; `full.json` made by `scripts/copy-engine.mjs`; not in the offline copy) used
  for deep reviews only (everything else is Lite); `src/app/engineSettings.ts` its lines under Settings › Gameplay › Game reviews
- `src/looks.ts` the themes and boards you can pick (Violet, Slate, and six with colours of their own); colours in `src/themes.css`
- `src/stories/` story lessons as data, a file for each opening course (every coach line has an `id`, so a recording can be
  added; no notation or figures in a line, 118 letters at most); `src/storyLessons.ts` how they work and `COURSES` (an
  opening's chapters). Which replies get a lesson comes from Lichess's opening statistics, not only the owner's games
- `src/stories/answers/` Stockfish's score for every legal move at each "Your move", fetched when a course's lesson is opened
  (add new ones with `node tools/story-answers.mjs`); `src/app/storyLesson.ts` the course page, the lesson screen (its
  own board in the menu), Training's Openings tab (My repertoire: `src/repertoire.ts`, edited in `src/app/repertoireSettings.ts`; the opening you tap opens as a card with its board and Start, `openingCard`; Other openings: full courses, then `src/demos.ts` as quick guides; scores from `src/app/openingGames.ts`); `src/coursePlay.ts` + `src/app/coursePlay.ts` its last chapter: games against the coach, nudges
  when a course idea slips by (`IDEAS`, a list for each course), and the look back
- `src/lineNames.ts` which variation each course teaches (under its title everywhere) and each lesson's line by name (Smith-Morra Gambit), checked against `public/openings` by a test; a new course needs both
- `src/whatIf.ts` + `src/app/whatIf.ts` What if? in an opening lesson: play any move for the other side and see your best answer (the course's own move first, then a
  setup move that's as good as Stockfish's first choice, then that choice) and whether your setup still works ("Carry on with your setup", "Answer this, then carry on", "Change plan here")
- `src/stories/middlegame.ts` the middlegame lessons you play (`PLANS` in `src/storyLessons.ts`, not an opening course), listed in Training, Middlegame, Principles by an entry with `story` in `src/lessons.ts`; new positions mustn't repeat a course's
- `src/lessons.ts` lessons; `src/whatsNew.ts` release notes shown in the app
- `public/puzzles/` Lichess puzzles (CC0): per phase/level, `themes.json`, `by-opening.json`
- `tools/` batch reviewer and slip-theme checks (Node, run with the
  owner's games in `batch/`, which is not committed: see "Data" below)

## Publishing (a push to main publishes the site)

Always ask the owner before publishing, except for a finished opening course that passes every
check below: the owner has said to build and publish those without asking (24 December 2026).
Then, stopping on any failure:

1. Bump `package.json` to the next `3.N.0` (minor for features, patch for fixes).
2. Add a `"3.N"` entry at the top of `RELEASES` in `src/whatsNew.ts` (a test fails
   without it). Spell out each gameplay change (what it does, how to use it); fold
   all look-and-feel changes into one item: "A streamlined look ... for a better experience".
3. `set -e`; type-check, `npm test` (grep for "All 6 test files passed"), `node tools/fact-check.mjs` (with the data repo's `batch/`), `npm run build`.
4. Commit, ending the message with
   `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, and push to `main`.
   GitHub Actions (`.github/workflows/pages.yml`) tests, builds and deploys.
5. Confirm it's live: the `assets/index-*.js` name in `dist/index.html` must appear
   in the live page (`curl -s https://el-g33.github.io/chess-trainer/`).
6. Tell the owner the new version number (they check it in Settings).

From a cloud session, work on a branch and merge to `main` when the owner says
publish. There's no phone test page in the cloud: check UI changes in the
session's browser preview if there is one, otherwise publish (the site is
unlisted) and let the owner check on their phone.

## The owner's standing rules

- **Your role:** the owner won't review coach lines move by move. Act as a
  world-class chess coach: judge the coach's words against Stockfish and change
  them in code.
- **What belongs in the app** (25 December 2026): game review, of one game and of your history to spot patterns, is
  the main feature. Everything else is either theory that stands alone (opening courses, puzzles, principles: as much
  as we like) or tailored to the player: what their own games show, or what they've chosen to work on (a new opening they want to
  explore and track, say). A new idea that is none of these isn't built.
- **Coach language:** plain English one-liners; never "Stockfish would play";
  no move notation in the coach bubble (square names and "knight to e5" are fine);
  real chess terms, no engine-speak. Only concrete reasons that hold up on the
  board; a quiet engine preference is just "a little more accurate". Never invent a reason.
- **chess.com:** no chess.com references on statistics and no chess.com feature
  names; keep the "not affiliated" statement. Importing from chess.com's API stays
  off in the app (`CHESSCOM_IMPORT = false`) until chess.com gives written
  permission; users bring chess.com games in as a PGN file (Game history, Import PGN).
- **Other players' games** are for development only: never committed, never shown
  or named anywhere.
- **Pasted games:** refer to the players by colour. Use they/them for the owner.
- Never put the owner's email address in requests or User-Agent strings.
- Ask before any download. Show mockups before big UI changes.

## Data (not in this repo)

The owner's own games and their Stockfish reviews (for `tools/`), the development
notes and the chess.com fetch scripts are in the **private** repo
`el-g33/chess-trainer-data`. To use them, clone it beside this repo and copy its
`batch/` here (`batch/` is git-ignored). After each publish, add a line to its
`notes/web-version.md`. If that repo isn't reachable from your session, skip it.
