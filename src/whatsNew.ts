// What's new: shown once after the app updates (the versions since the one
// you last saw, newest first), and from Settings any time. Add an entry here
// with each version you publish (package.json's version, without the .0).
// Gameplay changes are spelled out, one each; changes to how things look go
// together in one short line.

export interface Release {
  version: string; // "3.2"
  items: { icon: string; title: string; text: string }[];
}

export const RELEASES: Release[] = [
  {
    version: "3.142",
    items: [
      { icon: "eye", title: "More reasons from the coach", text: "In a game review, when a slip lost nothing, the coach now says more often what the better move would have done: attacked a piece, hit two at once, swapped pieces, castled, or played the pawn break. It also tells you when you had the right moves in the wrong order, and when they get the open file first. Tap Why? or Show best to see it on the board. When there's no clear reason, the coach still just shows you the better move." },
    ],
  },
  {
    version: "3.141",
    items: [
      { icon: "school", title: "New course: the Kan Sicilian", text: "A second Sicilian, with less to remember: pawns on e6 and a6, the queen on c7, then knight, bishops and pressure on White's pawn on e4. The same setup works against nearly everything White plays. 47 lessons: every common move for White, three tactics (how to catch a bishop on b3 is one), three middlegame plans, and games against the coach. Find it in Training, under Openings, As Black." },
      { icon: "book", title: "The Kan, by name", text: "Your Black games with pawns to c5, e6 and a6 early on are now counted as the Kan Sicilian in your statistics, apart from your other Sicilians. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.140",
    items: [
      { icon: "book", title: "Which variation you're learning", text: "Every opening course now says which variation it teaches, under its title. The Sicilian course, for example, is the Accelerated Dragon. You'll see it in My repertoire, in Other openings and on the course's own page." },
      { icon: "school", title: "Lessons by name", text: "Lessons now carry the name of the line they teach, such as Smith-Morra Gambit or Maróczy Bind, beside the move. Lines without a name of their own show just the move." },
    ],
  },
  {
    version: "3.139",
    items: [
      { icon: "target", title: "One accuracy score", text: "Accuracy is now worked out the same way everywhere: Home, your game list, each phase and every review. It's based on how much winning chance you give away per move, on average, so one blunder no longer sinks a whole game. Home's figures are lower than before: that's the new measure, not your play." },
      { icon: "eye", title: "A streamlined look", text: "Gentler colours on accuracy scores for a better experience: green for a game played well, plain for an ordinary one, and no more red." },
    ],
  },
  {
    version: "3.138",
    items: [
      { icon: "target", title: "The square you gave up", text: "When you push a pawn that was guarding a square, and their knight or bishop goes straight there for good, Why? now says so: \"You gave up the f5 square\", with the square marked and their piece landing on it." },
      { icon: "eye", title: "One tap to the better move", text: "When there's no clear reason your move was wrong, Why? now goes straight to the better move and shows what it does. You no longer have to tap twice to hear the same thing." },
    ],
  },
  {
    version: "3.137",
    items: [
      { icon: "target", title: "Only reasons you can see", text: "In a review, Why? now gives a reason only when the board shows one: a piece won or lost, two pieces attacked at once, a piece that has to move, checkmate. When there isn't one, the coach just says there was a better move. Tap Show best to see it." },
      { icon: "eye", title: "Lost means lost", text: "\"You lose a rook\" is only said when you end up behind, not when the rooks are swapped. And when a pawn goes too far forward to be held, the coach says so." },
    ],
  },
  {
    version: "3.136",
    items: [
      { icon: "target", title: "A headline first, then the board shows you", text: "In a review, tap Why? on a weak move and the coach names the idea in a few words, like \"You missed a chance to play a fork\" or \"You've allowed the opponent to develop with tempo\". Keep tapping to see the moves that prove it, one at a time." },
      { icon: "star", title: "See what the better move leads to", text: "Tap Show best, then Why?, to play the better move out: what it attacks, how they answer, and what you get from it." },
      { icon: "bulb", title: "Better reasons for quiet moves", text: "The coach now spots chances to gain a tempo, gain space, open a line for another piece, or offer a poisoned pawn: one that costs them more if they take it." },
      { icon: "eye", title: "The right piece named", text: "Sometimes the coach said a queen was free to take when it was really a pawn. It now names the piece the better move takes." },
    ],
  },
  {
    version: "3.135",
    items: [
      { icon: "school", title: "Play it out, when the moves teach you something", text: "In a review, tap Why? and then Play it out to go through the moves that show why a move was good or bad, a tap at a time. The button is only there when they lead somewhere: a piece lost, checkmate, an outpost, a passed pawn, a king that can't castle." },
      { icon: "eye", title: "Why their mistakes were mistakes", text: "Tap Why? on your opponent's weak moves for the same kind of reasons and pictures as your own, like \"They moved the guard away from their pawn\"." },
      { icon: "target", title: "Why? and Show best each tell you something different", text: "Why? now stays on the move you played: what it lets them do next, what it doesn't do, or the chance you missed. Show best tells you what the better move does." },
    ],
  },
  {
    version: "3.134",
    items: [
      { icon: "target", title: "Why? in a few words, with the board telling the story", text: "Tap Why? in a review and the coach says one short line, like \"You moved the guard away\", while arrows and coloured squares show you where. Tap once more for the full sentence. Every reason now has a drawing." },
      { icon: "flag", title: "A few moves later, a tap at a time", text: "When a piece only falls later on, the coach names it and plays the moves out as you tap." },
      { icon: "eye", title: "What you missed, not what they did", text: "When the reason is that there was something better, Why? now shows you that better move. Before, it sometimes talked about their reply instead." },
      { icon: "hazard", title: "Better reasons about your king and key squares", text: "The coach now spots when a file opens in front of a king still in the middle, and when your piece stops guarding a square they want." },
      { icon: "book", title: "Each reason said once", text: "One picture, one line. A second tap is only there when it adds something, like what you win. Play it out is gone where the picture already tells you; after Show best and Why?, Find it yourself lets you play the better move." },
      { icon: "gear", title: "The reason doesn't change while you read", text: "The coach says \"Let me see why\" until the reason is final, then sticks to it." },
    ],
  },
  {
    version: "3.133",
    items: [
      { icon: "target", title: "Why? always looks for a real reason", text: "Where the coach used to say things like \"You passed up a chance\", Why? now tells you which move, what it does, to what, why it can't be answered, and what you win or lose. The sentences are plain for now, and will sound more natural over time." },
      { icon: "eye", title: "Small differences are called small", text: "When the better move is only slightly better and nothing is won or lost, the coach now says it's a small difference." },
    ],
  },
  {
    version: "3.132",
    items: [
      { icon: "eye", title: "Mute the coach's words", text: "An experiment: review a game with arrows and drawings only, and see if the board tells the story by itself. Switch it on in Settings, Gameplay, Game reviews. Tap the empty bubble for the next picture. Switch it off and the words come straight back." },
      { icon: "target", title: "Play it out shows it's working", text: "The button now pulses while the coach gets the moves ready." },
      { icon: "flag", title: "Show best plays the move properly", text: "The move from the game is now taken back first, then the better move is played, so you can see what changes. Going back works the same way." },
      { icon: "eye", title: "Real reasons in games between two others", text: "Reviewing a game you didn't play? Why? now explains both sides' mistakes, with the same drawings as in your own games." },
      { icon: "hazard", title: "Pieces pinned to the queen", text: "The coach now spots when a piece can't run because the queen stands behind it, and shows you the move that goes after it." },
    ],
  },
  {
    version: "3.131",
    items: [
      { icon: "school", title: "What if? in the opening lessons", text: "Wondering what to do if your opponent leaves the lesson? Tap What if? at the bottom of any opening lesson and play any move for them. The coach shows your best answer with arrows, and tells you whether to carry on with your setup or change plan. Tap Play on to keep going, try an answer of your own, or go back to the lesson. Start again is now the round arrow at the top." },
      { icon: "eye", title: "Show best is easier to follow", text: "While you look at the better move, the coach says which move it replaces and the list of moves fades. The back and forward arrows and Back to my move all put your own move back first; tap again to go on through the game. Only one piece moves at a time." },
      { icon: "hazard", title: "Time to read what went wrong", text: "In a game with the coach and no clock, your opponent now waits after a mistake until you have had time to read why. Tap the words to go on sooner, or take the move back while they wait. A game that ends in checkmate no longer leaves the king lying down in the next lesson." },
    ],
  },
  {
    version: "3.130",
    items: [
      { icon: "eye", title: "The arrows tell the story", text: "Tap Why? in a review and the coach says a few words while the board shows the rest. When there's more than one picture, tap the bubble for the next." },
      { icon: "target", title: "Four new drawings", text: "A skewer, a trapped piece (with a cross on the squares it can't safely go to), a discovered attack, and removing the defender. Smaller ideas are drawn too, like guarding a piece, taking an open file or offering a trade." },
      { icon: "flag", title: "Your opponent's slips, drawn", text: "Tap Why? on one of their mistakes to see what you could have won, in green, or the chance they missed." },
      { icon: "hazard", title: "What your move lost as well", text: "When the main reason is a better move you missed, Why? now also checks if your own move lost something. The coach spots more discovered attacks too." },
      { icon: "book", title: "Your setup, judged by your position", text: "In a game's stats, the opening card now checks the position before it counts a setup move or a pawn break as missed. A cross means it was better than a move you played, and the coach names that move. A dash means your position didn't call for it." },
    ],
  },
  {
    version: "3.129",
    items: [
      { icon: "eye", title: "Reviews open straight away", text: "No more waiting for the whole game to be checked. Each move gets its grade as you reach it, and your accuracy and turning points fill in while you read. A move that looks like a slip says Checking until it's had a second look." },
      { icon: "target", title: "Why? and Show best", text: "The coach gives the grade first. Tap Why? under the board to see what the move allowed, or Show best to see the top move played, with its own Why?. Play it out goes through the moves. The better move no longer appears by itself." },
      { icon: "flag", title: "What a slip cost", text: "The coloured slice on the bar beside the board is how much of your chances the move gave away." },
      { icon: "puzzle", title: "A new icon for each grade", text: "A star for a masterstroke, a key for the key move, a crown for the top move and ticks for good moves. Then a wobble for imprecise, an arrow down for a mistake, a cross for a blunder and a target for a missed chance." },
    ],
  },
  {
    version: "3.128",
    items: [
      { icon: "eye", title: "Your move, then their reply", text: "After a better move is shown, tapping forward puts your own move back on the board for a moment, then plays their reply by itself. Tap again to skip the pause." },
      { icon: "target", title: "What if they take?", text: "When a better move can be taken, a review now shows them taking it, and the next tap shows what you do about it, like hitting their queen." },
      { icon: "flag", title: "Gaining a tempo, drawn", text: "When a better move hits a piece, that piece is marked. Tap on, and it moves away while you play your next move." },
      { icon: "book", title: "Small differences, said plainly", text: "When a move was only a little less accurate and there's no real reason to give, the coach says so instead of playing out a line. Lines it does play now carry on until the fight is over." },
      { icon: "school", title: "Which pawn?", text: "Your better option now names the pawn or piece it guards or puts pressure on, and the arrows point straight at it." },
    ],
  },
  {
    version: "3.127",
    items: [
      { icon: "eye", title: "Trades and checkmates, drawn", text: "In a game review, a bad or missed trade is now shown on the board and counted in points, like 3 points for 1. A checkmate plays out a tap at a time, and the last board has a cross on each square the king can't go to." },
      { icon: "target", title: "Guarding the square they need", text: "When a better move works because it guards the square their best move needs, the coach now says so and shows it on the board, like a queen that stops a check." },
    ],
  },
  {
    version: "3.126",
    items: [
      { icon: "eye", title: "Time to look before the better move", text: "When you reach a slip in a game review, you now see your move first, then the board as it was before it, then the better move. Tap the coach's words to go straight to the better move." },
    ],
  },
  {
    version: "3.125",
    items: [
      { icon: "book", title: "Game reviews open in seconds", text: "A review now opens as soon as every move has had a first look. Tap Full review and start reading: the closer checks carry on behind it, and the turning points appear on the summary when they're done." },
      { icon: "eye", title: "Moves still being checked", text: "A grey badge with three dots means the coach is taking a closer look before calling a move a slip. The move you're looking at goes first." },
      { icon: "puzzle", title: "Your slips are kept if you leave early", text: "Leave a review before it has finished and the slips already confirmed are saved to Your mistakes. Open the game again and the checking picks up where it stopped." },
      { icon: "target", title: "The same labels every time", text: "A game now gets the same move labels whichever phone or computer you review it on, and whether or not you read ahead while the checks are running. Games you've already reviewed keep the labels they had." },
    ],
  },
  {
    version: "3.124",
    items: [
      { icon: "eye", title: "A few moves later, however far off", text: "When a piece falls many moves after your slip, your game review now shows it in three taps: the piece to watch, the moment before it falls, and the piece falling. The moves in between play by themselves." },
      { icon: "target", title: "Clearer about what you lost", text: "The coach no longer says \"a few moves on\" when a piece can be taken straight away, or says you lost one that was only traded." },
    ],
  },
  {
    version: "3.123",
    items: [
      { icon: "eye", title: "What a move prepares, drawn", text: "When a better move gets the next one ready, your game review shows it: a yellow arrow to where the next piece is heading, and what it goes after from there. Tap the words for the full sentence." },
      { icon: "target", title: "Why their move fails", text: "When a better move stops one of theirs, that move is crossed out on the board. Tap the arrow beside the coach to play it out and see what they'd lose." },
    ],
  },
  {
    version: "3.122",
    items: [
      { icon: "eye", title: "Threats, drawn on the board", text: "When a better move would have made a threat, your game review now shows it: a green arrow to the piece it goes after, and both pieces when it's a fork. When your move lets them attack something, a red arrow shows what they hit. Tap the words for the full sentence." },
      { icon: "target", title: "Given up, not lost", text: "When a knight or bishop is given up on purpose for more than a pawn, the coach no longer says you lose it." },
    ],
  },
  {
    version: "3.121",
    items: [
      { icon: "eye", title: "A few moves later", text: "When a slip only costs you a piece later on, or a better move would have won one, your game review now plays the moves out. A ring stays on the piece to watch. Tap the words for the next move, and once more at the end for the full sentence." },
      { icon: "target", title: "The biggest loss first", text: "When a pawn falls on the way to losing a piece, the coach now talks about the piece, and names the fork that wins it." },
    ],
  },
  {
    version: "3.120",
    items: [
      { icon: "eye", title: "Free pieces, drawn on the board", text: "When you miss a free piece or pawn, your game review now goes back to the board as you had it: the piece on a green square, and a green arrow from the piece that could take it. Tap the words for the full sentence." },
      { icon: "target", title: "Count the arrows", text: "When you had more attackers on a piece than they had guards, the review draws them all: green arrows are your attackers, red arrows are their guards." },
    ],
  },
  {
    version: "3.119",
    items: [
      { icon: "eye", title: "Reasons you can see", text: "In your game reviews, the reason behind many of your slips is now drawn on the board: a hanging piece, attackers and guards counted, forks, pins, pawn breaks, prophylactic moves, holes, and gaining a tempo. The coach names the idea; tap the words for the full sentence. When a better move is shown, you see your own move first." },
      { icon: "target", title: "What the drawings mean", text: "Green is yours and red is theirs. A coloured square is the piece it's about, a dashed yellow line is a plan that gets stopped, yellow dots joined by a line are a pawn chain, and a dashed ring is a hole your pawns can no longer guard." },
      { icon: "flag", title: "Backing up works better", text: "Back up now shares a text file, which phones are happier to send. If sharing isn't possible, the backup is saved to your Downloads, and the reminder goes away either way." },
      { icon: "eye", title: "A streamlined look", text: "Analyse a game fits on one screen and shows how many games you have, one tap from the full list, for a better experience." },
    ],
  },
  {
    version: "3.118",
    items: [
      { icon: "target", title: "A clearer coach for your slips", text: "In your game reviews the coach now explains each of your slips with one clear idea, always worded the same way: a piece left hanging, a fork you missed, a chance to win a piece, a tempo lost. Each idea is checked on the board before the coach says it." },
      { icon: "book", title: "Reasons for quiet moves, in chess terms", text: "When nothing is lost but another move was better, the coach looks for the reason a player would give: developing with tempo, a pawn break, a prophylactic move, a lasting weakness, or letting them free their position. If no reason holds up, it just says the other move was a little more accurate." },
      { icon: "flag", title: "Their reply, on the board", text: "When a slip lets the other side do something, a red arrow shows the reply the coach is talking about." },
    ],
  },
  {
    version: "3.117",
    items: [
      { icon: "target", title: "Attackers and guards, counted", text: "In your game reviews the coach no longer calls a guarded pawn or piece \"free\". It counts both sides and tells you, for example \"it's attacked twice and guarded only once\", and says when nothing guards a piece at all. Rooks lined up behind each other both count." },
    ],
  },
  {
    version: "3.116",
    items: [
      { icon: "target", title: "The idea behind the win", text: "When a move wins or loses a piece in your game reviews, the coach now names how: a fork, a pin, a skewer, a discovered attack or check, a guard being taken, or a piece with nowhere to go. It also says which pawn falls, not just that a pawn does. When none of these fits, the coach keeps its plain wording." },
    ],
  },
  {
    version: "3.115",
    items: [
      { icon: "target", title: "Why the better move was better", text: "When the coach had no real reason for a better move in your game reviews, it now plays out both futures, after your move and after the better one, and tells you the difference: what falls, what it threatens, or which of their replies stops working. The reason can take a moment to appear. When nothing holds up on the board, the coach still says so plainly." },
    ],
  },
  {
    version: "3.114",
    items: [
      { icon: "target", title: "Playable: a new label for your moves", text: "Some small slips only matter if the other side finds one quiet reply. In your game reviews, these are now called Playable instead of Imprecise. The coach goes through them in four steps on the board: the verdict, their reply and what it does, what it costs you, and the better move. Use the arrows in the coach's bubble to step through. Your accuracy doesn't change. Prefer to be strict? In Settings, set Coach me on to the top move." },
    ],
  },
  {
    version: "3.113",
    items: [
      { icon: "target", title: "Reasons that pass a second test", text: "When the coach explains a quiet move in your game reviews, it now checks whether a much worse move would have done the same job. If so, that isn't the real reason, and the coach looks for another one or just names the better move." },
      { icon: "flag", title: "Right idea, wrong order", text: "The coach now spots more moves you played one move too soon, castling included. It tells you which move had to come first, and when their reply takes the square your piece wanted." },
    ],
  },
  {
    version: "3.112",
    items: [
      { icon: "book", title: "Lesson arrows like your reviews", text: "Arrows in the opening and middlegame lessons now match your game reviews: a knight's arrow bends in an L, green is what your piece does, red is what theirs does, and yellow is what's planned." },
      { icon: "target", title: "Even fewer vague answers", text: "In your game reviews, the coach can now say when a better quiet move gets a piece out of a pawn's way in time, avoids a swap, stops a pawn push or gets there first, ties one of their pieces to guard duty, or brings a knight in from the edge." },
    ],
  },
  {
    version: "3.111",
    items: [
      { icon: "target", title: "More reasons for quiet moves", text: "In your game reviews, the coach now explains trades that help the other side (they get an open file, or a new piece comes out), says when another piece should have taken, and tells you what the better quiet move was for: getting a rook behind a pawn, or challenging one of theirs. When there's no clear reason on the board, it still doesn't make one up." },
    ],
  },
  {
    version: "3.110",
    items: [
      { icon: "target", title: "New course: the Benoni", text: "A fighting answer to 1.d4: let White have the middle, then use the long diagonal, the open e-file and your queenside pawns. White is a little better with best play, but you always have a plan. 46 lessons: every common move for White, the London too, three tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As Black." },
      { icon: "book", title: "The Benoni, by name", text: "Your Black games against 1.d4 where your early c-pawn is pushed past and you hit back with the e-pawn are now counted as the Benoni in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
      { icon: "flag", title: "The opening library is complete", text: "Every opening in the app now has a full course: 34 of them. From here, new work goes into your game reviews." },
    ],
  },
  {
    version: "3.109",
    items: [
      { icon: "school", title: "New course: the Queen's Gambit Accepted", text: "A simple, active answer to 1.d4 d5 2.c4: take the pawn, then hit back in the middle while White gets it back. 42 lessons: every common move for White, three tactics, three middlegame plans (playing against a lone pawn, the bishop on b7, and games without queens), and games against the coach. Find it in Training, under Openings, As Black." },
      { icon: "book", title: "The Queen's Gambit Accepted, by name", text: "Your Black games where you take on c4 before backing up d5 are now counted as the Queen's Gambit Accepted in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.108",
    items: [
      { icon: "target", title: "New course: the King's Gambit", text: "The boldest opening for White: 1.e4 e5 2.f4 gives a pawn for the middle and an open road at Black's king. With perfect play Black is fine, but it's hard to find at the board. 48 lessons: every common answer, taking or not, three tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As White." },
      { icon: "book", title: "The King's Gambit, by name", text: "Your White games with 1.e4 e5 2.f4 are now counted as the King's Gambit in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.107",
    items: [
      { icon: "school", title: "New course: the Petroff", text: "White hits your e-pawn, and you hit back: 1.e4 e5 2.Nf3 Nf6. A level, open game where your pieces have easy squares. 42 lessons: the main lines, the knight sacrifice on f7, every other common move, three tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As Black." },
      { icon: "book", title: "The Petroff, by name", text: "Your Black games that start 1.e4 e5 2.Nf3 Nf6 are now counted as the Petroff in your statistics (not the Stafford Gambit, and not games where both sides bring out all the knights). You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.106",
    items: [
      { icon: "school", title: "New course: the Philidor", text: "A solid answer to 1.e4 and 2.Nf3: guard your e-pawn with the d-pawn, trade in the middle, and aim at White's e-pawn. 39 lessons: the main lines, the early bishop to c4 you'll meet most, every other common move, three tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As Black." },
      { icon: "book", title: "The Philidor, by name", text: "Your Black games that start 1.e4 e5 2.Nf3 d6 are now counted as the Philidor in your statistics (as the Black Lion if a knight comes to d7 behind your e-pawn). You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.105",
    items: [
      { icon: "school", title: "New course: White against the Pirc and the Modern", text: "How to meet 1...d6 and 1...g6 as White: put two pawns in the middle, bring the bishop and queen to one line, castle long, and go for Black's king. 44 lessons: the main lines after Black castles, the Modern, every other common move, three tactics, three middlegame plans, and games against the coach. Find the Anti-Pirc in Training, under Openings, As White." },
      { icon: "book", title: "The Anti-Pirc, by name", text: "Your White games against the Pirc and the Modern, with two pawns in the middle, the knight on c3 and the bishop on e3, are now counted as the Anti-Pirc in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.104",
    items: [
      { icon: "target", title: "When they slip, do you punish it?", text: "How you play (tap an accuracy figure on Home, then How you play) now counts the chances your opponents gave you, how many you took, and which kinds you miss most: checkmates, free pieces, forks, other tactics and quieter chances. Tap a kind to see the games where you missed one." },
      { icon: "flag", title: "Work on this", text: "Choose one thing to work on: any opening, or your middlegames or endgames. Tap \"Work on this\" in Training. Today's training then takes turns between your choice and what your games show, and How you play tells you how it's going since you started. Tap it again to stop, or choose something else to swap." },
      { icon: "puzzle", title: "Practice for the chances you miss", text: "Today's training can now bring you the forks, checkmates and other tactics you missed in your own games, mixed with puzzles on the same idea." },
      { icon: "target", title: "Your mistakes grows more slowly", text: "A practice set used to put every matching position from your games into Your mistakes. Now only the ones in the set are added." },
    ],
  },
  {
    version: "3.103",
    items: [
      { icon: "school", title: "Three middlegame lessons you play", text: "What to do when nothing is happening: Improve your worst piece, Stop their plan, and Choose the right pawn push. The coach talks you through a moving board, you find the moves that matter, and a wrong one gets its own explanation. At the end you can play on from there against the coach. Find them in Training, under Middlegame, Principles: they're marked \"You play\", and take the place of three reading lessons." },
    ],
  },
  {
    version: "3.102",
    items: [
      { icon: "bulb", title: "Why a quiet move was marked down", text: "Some moves lose nothing and walk into nothing, yet still make your position worse. In a game review, the coach now tells you why more often: your opponent had a plan and your move didn't stop it, your move allowed one strong answer, or it gained you nothing when there was something better to do. When it can, it also says what the better move does." },
      { icon: "target", title: "Their plan, on the board", text: "When a quiet move of yours leaves their plan on, or allows a strong answer, a red arrow shows the move they want to play. Reviews take a few seconds longer, for the extra look. When there's no clear reason to give, the coach still just says there was a better move." },
    ],
  },
  {
    version: "3.101",
    items: [
      { icon: "bulb", title: "Why it was a missed chance", text: "In a game review, when your opponent slips and you miss it, the coach now tells you more often what you could have done about it: a threat you could have made, a piece you could have gone after, a file for your rook, or the right moves in a different order. When it's clear on the board, it also says what their move left weak, such as a knight that wasn't safe or a piece that lost its guard." },
      { icon: "target", title: "More reasons for your slips", text: "The same goes for more of your other slips. When there's no reason the coach can show on the board, it still just says there was a better move." },
    ],
  },
  {
    version: "3.100",
    items: [
      { icon: "school", title: "New course: the Dutch", text: "A fighting answer when White starts with the d-pawn: the f-pawn keeps White off e4, your bishop takes the long diagonal, and you play on the kingside. 33 lessons: the main lines, the London and other quiet setups, the Staunton Gambit and other surprises, three tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As Black." },
      { icon: "book", title: "The Dutch, by name", text: "Your Black games with the f-pawn's push are now counted as the Dutch in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.99",
    items: [
      { icon: "school", title: "New course: the Advance against the Caro-Kann", text: "How to meet the Caro-Kann as White: push past, develop calmly, and open the middle while Black's king is still there. 33 lessons: the main lines with the bishop on f5, the early c-pawn, every other common move, three tactics, three middlegame plans, and games against the coach. Find the Advance Caro-Kann in Training, under Openings, As White." },
      { icon: "book", title: "The Advance Caro-Kann, by name", text: "Your White games where you push past Black's d-pawn in the Caro-Kann are now counted as the Advance Caro-Kann in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.98",
    items: [
      { icon: "school", title: "New course: White against the Scandinavian", text: "What to do when Black answers your e-pawn with the d-pawn: take, chase the queen, and get ahead. 41 lessons: every square the queen can go to, the lines where the knight takes back, three gambits, three tactics, three middlegame plans, and games against the coach. Find the Anti-Scandinavian in Training, under Openings, As White." },
      { icon: "book", title: "The Anti-Scandinavian, by name", text: "Your White games against the Scandinavian are now counted together in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.97",
    items: [
      { icon: "school", title: "New course: the Advance against the French", text: "How to meet the French as White: push past the d-pawn, take room, and hold your pawn chain. 40 lessons: Black's pressure on d4 and how to end it, every common early move, three tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As White." },
      { icon: "book", title: "The Advance French, by name", text: "Your White games where you push past Black's d-pawn in the French are now counted as the Advance French in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.96",
    items: [
      { icon: "school", title: "New course: the Vienna", text: "A sharp way to meet the e-pawn as White: bring the queen's knight out first, then push the f-pawn. 52 lessons: every common reply for Black, the queen's raid on g7, four tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As White." },
      { icon: "book", title: "The Vienna, by name", text: "Your White games that start with the e-pawn and the knight to c3 are now counted as the Vienna in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.95",
    items: [
      { icon: "target", title: "Arrows for the main point", text: "In a game review, when a good move has a clear point, the coach now says it in one line and shows it on the board. Green: what your piece guards or attacks. Red: the threat it's about. Yellow: what the move prepares or prevents, such as a knight stepping aside so the f-pawn can push. When there's nothing worth pointing out, the board stays clear." },
      { icon: "bulb", title: "Arrows on your slips too", text: "When your move leaves something to be taken, a red arrow shows what could take it." },
    ],
  },
  {
    version: "3.94",
    items: [
      { icon: "school", title: "New course: the Alapin", text: "How to meet the Sicilian as White: a small pawn move to c3, then a big middle. 48 lessons: every common second move for Black, what to do after the swap on d4, five tactics, three middlegame plans, and games against the coach. Find it in Training, under Openings, As White." },
      { icon: "book", title: "The Alapin, by name", text: "Your White games with an early c3 against the Sicilian are now counted as the Alapin in your statistics. You can add it to My repertoire, or pick it when you play the coach." },
    ],
  },
  {
    version: "3.93",
    items: [
      { icon: "bulb", title: "The coach explains more slips", text: "In a game review, the coach now tells you why more of your slips were slips: what your move let them do, such as a pawn coming forward to hit your bishop, or what the better move would have done, such as hitting a piece or taking an open file. When there's no simple reason, it still just says there was a better move." },
    ],
  },
  {
    version: "3.92",
    items: [
      { icon: "book", title: "Openings in any move order", text: "Your games now get the right opening name more often when the moves come in a different order, such as a Black Lion where White starts with the d-pawn. Some games move to another opening, so your opening scores may change a little." },
    ],
  },
  {
    version: "3.91",
    items: [
      { icon: "target", title: "Win your won games", text: "Today's training now notices when you were winning but didn't win. Tap it for 10 positions: some from your own games, at the move where the win slipped, and endgame puzzles for the rest." },
      { icon: "chart", title: "Puzzles at your level", text: "The puzzles in your training sets are now picked close to your own level. Get most of a set right and the next one is a little harder; if a set is a struggle, the next is a little easier." },
    ],
  },
  {
    version: "3.90",
    items: [
      { icon: "school", title: "New course: the Alien Gambit", text: "White gives a knight on f7 against the Caro-Kann, to pull Black's king out. 41 lessons: every common answer to the gambit, what to do when Black doesn't kick your knight, the other lines of the Caro-Kann you'll meet, four more tactics, a plan for when there's no quick win, and games against the coach. It's a gamble, and the coach says so. Find it in Training, under Openings, As White." },
      { icon: "eye", title: "Training scrolls neatly", text: "The heading and the tabs now stay together at the top, and nothing shows between them as the page scrolls." },
    ],
  },
  {
    version: "3.89",
    items: [
      { icon: "school", title: "New course: the Stafford Gambit", text: "The gambit that gives Black a pawn's worth of traps after 1.e4 e5 2.Nf3 Nf6. 48 lessons: the famous mate with two bishops and a knight, what to do against every common answer (White's best ones too, so you know when to stay calm), what to play when White doesn't take the pawn, four more tactics, a plan for the middlegame, and games against the coach. It's a gamble, and the coach says so. Find it in Training, under Openings, As Black." },
    ],
  },
  {
    version: "3.88",
    items: [
      { icon: "school", title: "New course: the Nimzo-Indian", text: "A full course for Black against the queen's pawn: pin the knight on c3, castle early and hit the middle. 50 lessons: every common fourth move for White (from the quiet ones to the queen on c2), what to do when White avoids the pin, the London and other games without c4, four tactics (one wins a queen for a bishop), two plans for the middlegame, and games against the coach. Find it in Training, under Openings, As Black." },
    ],
  },
  {
    version: "3.87",
    items: [
      { icon: "school", title: "New course: the Anti-English", text: "What to do as Black when White doesn't start with the king's or queen's pawn. 43 lessons: 1.c4 e5 against every common set-up (a Sicilian with colours swapped, four knights, small moves and an early queen), eleven lessons on 1.Nf3 with the Réti and a gambit that hopes for tricks, five tactics to play (one is mate with a single knight) and a trap to avoid, two plans for the middlegame, and games against the coach. Find it in Training, under Openings, As Black." },
    ],
  },
  {
    version: "3.86",
    items: [
      { icon: "school", title: "New course: the English", text: "Start with the c-pawn, and aim a bishop down the long diagonal. 59 lessons: twelve replies after 1…e5 and 2…Nf6, nine other second moves (one threatens mate), the mirror with 1…c5, 1…Nf6 with a quick push to e4 and e5, thirteen lessons on other first moves, four tactics to play and a mate to avoid, two plans for the middlegame, and games against the coach. Find it in Training, under Openings." },
    ],
  },
  {
    version: "3.85",
    items: [
      { icon: "school", title: "New course: the Scotch", text: "Open the middle on move three, and get free squares for your pieces. 52 lessons: 4…Bc5 and 4…Nf6 move by move, the swap on d4, ten other fourth moves such as the early 4…Qh4, what to do when Black doesn't take, four tactics to play (one is a mate with a queen given away), a mate on f2 to avoid, two plans for the middlegame, and games against the coach. Find it in Training, under Openings." },
    ],
  },
  {
    version: "3.84",
    items: [
      { icon: "school", title: "New course: the Ruy Lopez", text: "Hit the knight that guards e5, then build slowly. 45 lessons: the main line after 3…a6, the Berlin with 3…Nf6, nine other third moves such as Bird's 3…Nd4 and the Schliemann 3…f5, four tactics to play, the Noah's Ark and Fishing Pole traps to avoid, plans for the middlegame, and games against the coach. Find it in Training, under Openings." },
    ],
  },
  {
    version: "3.83",
    items: [
      { icon: "school", title: "New course: the Queen's Gambit", text: "Offer the c-pawn, then own the middle. 52 lessons: every main reply when Black guards with 2…e6, takes with 2…dxc4 or plays the Slav with 2…c6, ten other second moves such as the Albin and the Chigorin, two tactics to play and two traps to avoid (the Elephant Trap is one of them), and three middlegame plans. Then play it against the coach. Find it in Training › Openings › Other openings › White, and tap + Add to put it in your repertoire." },
    ],
  },
  {
    version: "3.82",
    items: [
      { icon: "school", title: "New course: the Italian", text: "The bishop to c4, looking at f7, then a calm centre. 44 lessons: every main reply after 3…Bc5 and 3…Nf6, a sharp way to play with the knight to g5 (the Fried Liver and the Traxler are in there), 15 other second and third moves such as the Petrov and Philidor's defence, three tactics to play and one trap to avoid, and three middlegame plans. Then play it against the coach. Find it in Training › Openings › Other openings › White, and tap + Add to put it in your repertoire." },
    ],
  },
  {
    version: "3.81",
    items: [
      { icon: "school", title: "New course: the London", text: "One setup against almost anything: the bishop to f4 first, then a triangle of pawns. 35 lessons on every main reply after 1…d5 and 1…Nf6, nine other first moves (with the Englund Gambit and the Dutch), four tactics to play and one trap to avoid, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › White, and tap + Add to put it in your repertoire." },
    ],
  },
  {
    version: "3.80",
    items: [
      { icon: "school", title: "New course: the Sicilian", text: "Answering 1.e4 with the c-pawn and putting your bishop on the long line, the Accelerated Dragon: 37 lessons on White's main tries after 3.d4, the quiet third moves, the Grand Prix, the Smith-Morra, 2.c3 and other early moves, two tactics to play and one trap to avoid, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › Black, and tap + Add to put it in your repertoire." },
      { icon: "chart", title: "New games are checked right away", text: "When you bring in new games, the app looks at them while you wait and shows your average accuracy and which openings you played. It shows how long is left, and you can tap Skip: it then carries on by itself while the menu is open." },
      { icon: "gear", title: "Reviews ready ahead of time", text: "A new switch: after an import, the app fully reviews your five latest games while the menu is open, so each opens at once. It uses more battery, so it's off until you turn it on under Settings › Gameplay › Game reviews." },
    ],
  },
  {
    version: "3.79",
    items: [
      { icon: "school", title: "New course: the French", text: "Answering 1.e4 with the e-pawn, letting White build a chain of pawns, then knocking it down with the c-pawn: 37 lessons on White's main tries (the push, the swap on d5, 3.Nc3 and the Tarrasch), the Wing Gambit and other early moves, two tactics to play and one trap to avoid, and your plans in the middlegame, with the ways out for your bishop on c8. Then play it against the coach. Find it in Training › Openings › Other openings › Black, and tap + Add to put it in your repertoire." },
      { icon: "home", title: "A streamlined look", text: "Fewer themes to choose from, for a better experience: Midnight, Lagoon and Lilac are gone, and if you were using one of them, the app is now in Violet. Pick another under Settings › Appearance." },
    ],
  },
  {
    version: "3.78",
    items: [
      { icon: "school", title: "New course: the Caro-Kann", text: "Answering 1.e4 with the c-pawn, then hitting the middle with the d-pawn and bringing your bishop out: 30 lessons on White's main tries (the push, the swap on d5, the Panov, 3.Nc3 and the Fantasy), the Two Knights and other second moves, one trap to set and two to avoid, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › Black, and tap + Add to put it in your repertoire." },
      { icon: "home", title: "A streamlined look", text: "Warm stone, Rose quartz, Classic, Classic dark, Forest club and Midnight ember are back, with their boards and pieces, softened to match the rest of the app for a better experience. Pick one under Settings › Appearance." },
    ],
  },
  {
    version: "3.77",
    items: [
      { icon: "school", title: "New course: the Slav", text: "Answering 1.d4 with 1…d5 and backing it up with the c-pawn, so your bishop on c8 stays free: 27 lessons on White's main tries, the London, the Colle, the Jobava London and other setups, two tactics to play and one trap to avoid, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › Black, and tap + Add to put it in your repertoire." },
      { icon: "chart", title: "Truer scores against 1.d4", text: "A game now counts as a Slav only if your c-pawn was first to back up the pawn on d5, and as a Queen's Gambit Declined only if your e-pawn was. Your other games with 1…d5 show as Pawn to d5 in How yours are going." },
    ],
  },
  {
    version: "3.76",
    items: [
      { icon: "school", title: "New course: the Queen's Gambit Declined", text: "Answering 1.d4 with 1…d5 and keeping your pawn in the middle: 24 lessons on every main reply to 2.c4 e6, the London, the Colle, the Jobava London and other setups, two traps to set and one to avoid, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › Black, and tap + Add to put it in your repertoire." },
      { icon: "home", title: "A streamlined look", text: "Violet is now the standard look, and every theme and board belongs to the same family as the app's logo, for a better experience. If you had picked one that's gone, you'll see the closest match. Change it under Settings › Appearance." },
    ],
  },
  {
    version: "3.75",
    items: [
      { icon: "home", title: "A streamlined look", text: "A new logo, the queen from the background art, on the app's own violet, for a better experience. On an installed app your phone changes it by itself, often within a few days." },
    ],
  },
  {
    version: "3.74",
    items: [
      { icon: "school", title: "New course: the Scandinavian", text: "Answering 1.e4 with 1…d5 and taking back with the queen: 24 lessons on where the queen goes, the setup you can play against almost anything, what to do when White pushes past, waits or gives a pawn, how to keep your queen safe, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › Black." },
      { icon: "home", title: "A streamlined look", text: "The app now opens on its background art and fades into Home, for a better experience." },
      { icon: "chart", title: "Your Scandinavian games are counted", text: "Every game where you answered 1.e4 with 1…d5 now counts as a Scandinavian, so your score with it shows on its course and in How you play." },
    ],
  },
  {
    version: "3.73",
    items: [
      { icon: "school", title: "New course: the Open Game", text: "Answering 1.e4 with 1…e5: 26 lessons on the Italian, the Ruy Lopez, the Scotch, the gambits and early queen raids, the traps worth knowing, and your plans in the middlegame. Then play it against the coach. Find it in Training › Openings › Other openings › Black, and tap + Add to put it in your repertoire." },
      { icon: "book", title: "Every opening on a board", text: "Tap any opening in Training to open its card: the setup on a board, your score with it, and a button to start. Tap the board to see all its lessons." },
    ],
  },
  {
    version: "3.72",
    items: [
      { icon: "book", title: "My repertoire", text: "Training's Openings tab has two tiles. My repertoire lists the openings you play: as White, against 1.e4 and against 1.d4. It starts with the ones from your games that have a course. Tap Edit to add or remove one, or to change the month you took it up." },
      { icon: "school", title: "Other openings", text: "The second tile has everything else. Choose White or Black, tap an opening to learn it, or tap + Add to put it in your repertoire." },
      { icon: "♟", title: "As many openings as you like", text: "You can now have several openings against the same first move. Your game reviews check each game against the one it looks most like." },
      { icon: "chart", title: "Scores that match", text: "An opening's course and How yours are going now count the same games, so the scores agree. Openings reached by a different move order are recognised too." },
    ],
  },
  {
    version: "3.71",
    items: [
      { icon: "♞", title: "Four new opening courses", text: "The Black Lion, Pirc, King's Indian and Catalan, each with six chapters like the Jobava: the idea, the main lines, the other replies, tactics, the middlegame, and games against the coach. The lines are the ones people really play on Lichess, with your own score beside each. Open Training, then Openings." },
      { icon: "book", title: "Eight more Jobava lessons", text: "For common replies the course didn't cover: 3…Bf5, 3…a6, 3…g6, 3…Bb4, 2…c5, 1…d6, 1…e5, and 1…Nf6 followed by 2…e6. Find them in chapters 2 and 3." },
      { icon: "♚", title: "Course games as Black", text: "In a Black opening's last chapter, Play it, the coach plays White: any setup, one you pick, or straight from the middlegame. Nudges and the look back work there too." },
      { icon: "school", title: "Pick up where you left off", text: "Training's Openings tab puts the course you're on at the top: Carry on goes straight to your next lesson. Tap the board to see the whole course. Learn an opening is now All openings: choose White or Black for the full courses, then the quick guides." },
      { icon: "home", title: "A streamlined look", text: "A calmer Openings tab, with a small board and your progress for each course, for a better experience." },
      { icon: "home", title: "Headings stay in view", text: "A streamlined look: the title and the Back button now stay at the top while you scroll, on every screen and in Game history, for a better experience." },
    ],
  },
  {
    version: "3.70",
    items: [
      { icon: "♞", title: "Jobava London, chapter 6: Play it", text: "Use the whole course in a game against the coach. In Training, open the Jobava course and tap Play it. Let Black surprise you, practise one reply, or start from a middlegame, and pick the coach's level." },
      { icon: "💡", title: "A nudge when a course idea slips by", text: "If you miss an idea from the lessons, the coach says where to look, never the move. Take it back, or play on. Turn Nudges off before the game if you'd rather play without them." },
      { icon: "🔎", title: "Looking back after a course game", text: "See each course idea that came up: found yourself, found after a nudge, or missed. Open its lesson, or try again from the move you missed." },
      { icon: "‹", title: "Go back a line in a lesson", text: "Tap ‹ under the board to hear the last line again, as far back as you like. The lesson then waits for you: tap › to go on a line at a time, or Carry on to let it run. Your answers are kept." },
      { icon: "↩", title: "Better choices after a practice game", text: "When a game you started from a lesson ends, play it again or go straight back to the course to pick another line. You can still look through the game." },
    ],
  },
  {
    version: "3.69",
    items: [
      { icon: "book", title: "Jobava London, chapter 5: The middlegame", text: "Six new lessons for when the opening is over: the pawn break, the bishop sacrifice on h7 (and when it fails), the knight on e5, the open h-file, what to do when Black hits d4, and how to improve when there's no tactic. Open Training, then Openings, then Jobava London." },
      { icon: "target", title: "Fairer marks in the course", text: "In the course lessons, when two moves both win easily, a tiny difference no longer costs you Best move." },
    ],
  },
  {
    version: "3.68",
    items: [
      { icon: "flag", title: "Today's training, on the Training screen", text: "Today's training takes the place of the four-week lesson plan. It's the same suggestion as on Home: the habit that costs you most in your games, and how often it happens. Tap it for a set of 10 positions, then you're back on the Training screen. Your mistakes due are beside it. Your games, mistakes, stats and course progress are all still here." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: the Openings, Middlegame and Endgame tabs on the Training screen no longer sit in a pale box." },
    ],
  },
  {
    version: "3.67",
    items: [
      { icon: "knight", title: "Jobava London: Tactics", text: "Chapter 4 of the course (Training, Openings, Jobava London) has six short lessons on the shots that keep coming up: the fork on c7, the free knight on h5, the mate on c7, the poisoned pawn on d4, the crossing bishops, and traps to avoid. The moves you already know play quickly, then the coach asks for yours. Play a wrong one and you can take it back, or play on and see what it allows." },
    ],
  },
  {
    version: "3.66",
    items: [
      { icon: "knight", title: "Jobava London: when they won't let you", text: "Four new lessons in the course (Training, Openings, Jobava London): Black's bishop comes out early to f5, a pawn hits your centre from c5, Black plays knight to f6 on move one and keeps the d-pawn back, and the Dutch (pawn to f5). The coach plays the opening with you, asks for your move at the moments that matter, and ends with a rule to remember. The course page shows your own score against each one." },
      { icon: "history", title: "Game history by time control", text: "Game history has a new row to show only your bullet, blitz, rapid, daily or untimed games. From a time control's screen (tap its accuracy on Home), See all your games now opens on that time control." },
      { icon: "back", title: "Back goes where you came from", text: "Back from Game history now returns to the screen you opened it from, not to an empty board. Back while a review is loading returns to the list you opened the game from." },
      { icon: "gear", title: "Simpler Gameplay settings", text: "There's now one choice for game reviews in Settings, Gameplay: Quick or Deep. If you've downloaded full-strength Stockfish, Deep reviews use it, and everything else uses the quick built-in one, so the three tick boxes are gone. You can download or remove it under Review depth. The ticking clock is now under Sound." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: the heading and close button of Settings, Your profile and other pop-ups stay in view while you scroll." },
    ],
  },
  {
    version: "3.65",
    items: [
      { icon: "puzzle", title: "Today's training", text: "Home now has one main button, chosen from your own games: whatever costs you most often, at any time control, with the reason under it. Tap it for 10 positions on that idea, up to 4 from your own games and the rest puzzles. Once you've trained something it rests for three days, and the next one takes its turn." },
      { icon: "knight", title: "The Jobava London, as a course", text: "Training, Openings now has a course on the Jobava London: the idea behind the setup, then a lesson on each of Black's main replies (the knight to f6 or c6, or a pawn to e6 or c6). The coach plays the opening with you and asks for your move at the moments that matter; take a move back or carry on. The course page also shows your own score against each reply. More chapters are on the way." },
      { icon: "chart", title: "Your accuracy, and what's behind it", text: "Home shows your accuracy at each time control you play. Tap one to see how it's changed over your last 50 games, and your latest games (tap one to review it). From there, How you play has your results, your accuracy in each phase, and your blunders, mistakes and missed chances a game: tap a figure for the games behind it. The question-by-question stats, your weekly test and your progress are under Go deeper." },
      { icon: "gear", title: "Your stats, sooner", text: "Your games are now checked with the built-in Stockfish, which finds the same big mistakes and is quicker, even if you've downloaded the full-strength one. To use full strength for this too, go to Settings, Gameplay and tick Checking your games. Home also opens straight away with your last figures while it brings them up to date." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: a calmer Home with a greeting, one main button, your accuracy, and bigger buttons for Play, Practice, Analyse and Training." },
    ],
  },
  {
    version: "3.64",
    items: [
      { icon: "bullet", title: "A tile for each time control", text: "Home and Your stats now have a row of tiles in place of the drop-down list: bullet, blitz (lightning), rapid (stopwatch), daily (sunrise) and no clock (infinity). Tap one to see your games at it; the ones you haven't played are faded." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: on a phone, Home now fits on one screen, with smaller figures, Play, Practice, Analyse and Training in one row, and a badge on Training for how many are due." },
    ],
  },
  {
    version: "3.63",
    items: [
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: Warm stone is now one light stone page everywhere, behind the board too, with cream cards and round buttons on soft shadows, and clean white and black pieces (Ivory and ebony). For its new flat board, pick Cream & walnut in Settings, Appearance, Board." },
    ],
  },
  {
    version: "3.62",
    items: [
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: a softer, rounder font, cards without outlines that float on soft shadows, a chess piece in each theme's colour in the background of the menus (never behind the board), and Home's phase cards now show just the figures (the coach says what they mean)." },
      { icon: "gear", title: "Moving pieces and background art", text: "Settings, Appearance has two new switches. Moving pieces: turn it off and pieces jump straight to their squares instead of gliding (it starts off if your device is set to reduce motion). Chess art in the background: turn it off for plain menus." },
      { icon: "back", title: "Screens open at the top", text: "After scrolling down Home, the screen you open (Play, Practice, Analyse, Training and the rest) now starts at its top, with its heading and Back button in view." },
    ],
  },
  {
    version: "3.61",
    items: [
      { icon: "home", title: "Home, phase by phase", text: "Home now shows your games the way a game goes. At the top, your last 50 games at one time control: won, lost and drawn, your accuracy, and your blunders, mistakes and misses a game (tap it for Your stats). Below it, the opening, the middlegame and the endgame, each with its accuracy, a dot that says how it's going, and how many of your losses it decided; the opening also shows how often you come out of it ahead, level or behind. The coach says where your games turn. The Today card is gone: training now lives in each phase." },
      { icon: "chart", title: "A screen for each phase", text: "Tap a phase on Home to open it: its figures, the losses it decided (See the games opens each one at the move that mattered), and Your stats' questions about that phase's moves only. The opening also shows how you come out of it (tap Ahead, Level or Behind for those games), which opening lets you down, and a button to practise in My openings. Train the opening, middlegame or endgame starts 10 positions on what costs you most there; the endgame's set is endgames from your games and endgame puzzles." },
    ],
  },
  {
    version: "3.60",
    items: [
      { icon: "puzzle", title: "Train sets", text: "Each question in Your stats about the board now has a Train button: 10 positions on that idea, about 4 from your own games mixed with 6 Lichess puzzles at your level. In your own positions it's the move before it went wrong: spot what they'd do and find a safe move (for free pieces, it's the other way round: take what they left). Your positions come back when they're due, like Your mistakes. At the end you see your score from your games and from the puzzles, and how long you took a position; the ones you missed come back in Your mistakes." },
      { icon: "target", title: "Today is your Train set", text: "Home's Today card now trains the question most worth working on (for example Loose bishops): tap Start for its 10 positions. Once you've trained, it says Done for today, and Train again is there if you want more." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: Your stats on Home is one dot for each question and how many need work." },
      { icon: "bulb", title: "Where a line leaves you", text: "When the coach plays a line out, the last words now say where material stands at its end. A line that only wins back what you were already down now says \"you win the material back, and it's level\" (or that you're still a pawn down), not \"you come out two pawns up\"." },
    ],
  },
  {
    version: "3.59",
    items: [
      { icon: "chart", title: "Your stats", text: "How you're doing is now Your stats: nine questions about your last 50 games at one time control (pick it at the top), each answered in a few words, with a dot that says how it's going (orange needs work, gold so-so, green fine). On the board: how you lose, which tactics catch you out, which pieces you leave loose, whether you take free material, and whether you win won games. Clock and openings: how you use your clock, and the opening that lets you down. You as a player: whether you play worse after losing, and who you lose points to. Tap a question to open it: the figures behind it, one thing to do (from your own games), and See the games, which opens each game at the move that mattered." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: Home's card now shows the one question most worth working on, and opens Your stats." },
    ],
  },
  {
    version: "3.58",
    items: [
      { icon: "target", title: "Today's game, one step at a time", text: "Start now opens today's game straight away: the coach looks at it ahead of time while Home is open, once your games are checked. Going through it, the top shows the theme, the game and the 4 steps (Opening, Find the slip, Why, Fix it), the coach says one or two short sentences, and the button for the next step is right under them. Full review (at the Why step) opens the whole review; Back takes you Home, and the game stays on your plan." },
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: nothing else on the screen while you go through today's game, and the top bar no longer stays over Home after a game's statistics." },
      { icon: "puzzle", title: "Practice without names", text: "Fix it and Your mistakes now say a position is from \"one of your games\", without your opponent's name (games against the coach still say so)." },
    ],
  },
  {
    version: "3.57",
    items: [
      { icon: "home", title: "A streamlined look", text: "A streamlined look for a better experience: a simpler Home with fewer words. Today's game is one card with a Start button (All N › lists the whole set), Play, Practice, Analyse and Training are back as four tiles, and How you're doing is three numbers (tap the card for the details)." },
      { icon: "chart", title: "Picking the time control on Home", text: "The time-control drop-down on How you're doing now stays open while your games are being checked (it used to close straight away), so you can switch between bullet, blitz and the others." },
    ],
  },
  {
    version: "3.56",
    items: [
      { icon: "target", title: "Your games to work through", text: "Home's Today is now a plan: the things that cost you most at your time control (a piece or pawn left loose, walking into a fork or a checkmate, going wrong in the opening, slips when your clock is low), worst first, with one of your games as the clearest example of each. Tap Go through game N; each one is ticked off when you've fixed it, and its rule joins Your rules so far. Show me another ... game swaps in a different game for that theme. When the set is done, or your latest games change what's most common, the coach makes a new one. Where the boards show it, the coach links the slip to your other games (\"It's the same shape as 7 of your other 15 loose-piece games\")." },
      { icon: "search", title: "Finding where it went wrong", text: "When the coach asks where a game went wrong, the arrows under the board now jump from one of your moves to the next (their reply plays in on the way), the gold button names the move on the board (\"This one lost it · Move 14 · knight to e5\"), and your moves are listed above it to tap. Not sure? Show me where it turned is just below." },
    ],
  },
  {
    version: "3.55",
    items: [
      { icon: "search", title: "Today: one of your games", text: "Home's Today card now picks a recent game you lost where one move turned it (your time control first, your most common kind of slip first) and goes through it with you in four steps. Tap Go through it: the opening and your plan (the setup you reached, a move from another plan; tap Show me to see it), then where it went wrong (you find the move first), why it happened (only when the board shows it, such as a pawn that moved off the square it guarded), and the one rule to take into your next game. Fix it then lets you play that move again and play on for 5 moves, and saves it to Your mistakes. Another game picks a different one. Your mistakes and the 4-week plan are in Training." },
    ],
  },
  {
    version: "3.54",
    items: [
      { icon: "eye", title: "The eval bar moves at once", text: "When you try a move in a review, the eval bar now moves straight away while the coach is still checking the move, and the rating follows a moment later. Stockfish also stays ready for 5 minutes after you last used it (it used to rest after 30 seconds), so trying a move after reading a review for a while no longer waits for it to load again." },
    ],
  },
  {
    version: "3.53",
    items: [
      { icon: "bullet", title: "Your clock", text: "How you're doing › Details now has Your clock, from the clock times in your games: how many losses were on time, how much of your time your first 10 moves take, how often you get down to the last seconds, your time left at moves 10, 20, 30 and 40, and (as your games are checked) your slips with time to spare against your slips when the clock is low. Games from Lichess now come in with their clocks too." },
      { icon: "target", title: "Tests aimed at your weak spots", text: "How you're doing › Details: tap Test beside what keeps happening for 6 positions on that idea, or start Your weekly test: 10 positions on your two weakest ideas, some from your own games, each against a clock at your pace (15 seconds in bullet, 30 in blitz, a minute in rapid; or Untimed). Then See how you did shows your score by idea against last time; your weakest idea comes first next time, and the ones you missed go into Your mistakes." },
    ],
  },
  {
    version: "3.52",
    items: [
      { icon: "search", title: "Where did it go wrong?", text: "Open the summary of a game you lost and the coach asks first: tap Let me find it, step through the game (the ratings and eval bar stay hidden) and tap It went wrong here on the move you think lost it. The coach then shows the move where it really turned, says why, and how close you were; tap Try move N again to find a better move yourself, or Go through the review. Just show me skips the question. Each game is asked once, and the coach keeps count of how many you spot." },
    ],
  },
  {
    version: "3.51",
    items: [
      { icon: "history", title: "Your whole history", text: "How you're doing now goes through every game you've brought in, not just the latest: your latest 30 at each time control first, then the rest, newest to oldest, while Home is open. It shows how far it has got (\"30 of 102 checked so far\"), and each game is only checked once. Your games now live in your browser's larger storage, with room for tens of thousands; they move across by themselves the first time you open this version, and backups still include them." },
      { icon: "target", title: "Auto, from your games", text: "Settings › Gameplay › Coach me on › Auto (from your games): while basic slips (a piece left loose, a fork, a free piece not taken) still show up in a quarter or more of your latest games, the coach sticks to those; once they don't, it points out the finer moves too." },
    ],
  },
  {
    version: "3.50",
    items: [
      { icon: "target", title: "Every review rated", text: "Move ratings are always on now (the switch has gone), so every game you bring in gets the coach's full review. Settings › Gameplay › The coach has the Eval bar, and Plans I suggest (attacking or positional: the other plan the coach offers when you tap Strategy)." },
      { icon: "eye", title: "A streamlined look", text: "Settings › Gameplay starts with the coach; Tick in your last 10 seconds is under Playing against the coach, then Sound and Stockfish, for a better experience." },
    ],
  },
  {
    version: "3.49",
    items: [
      { icon: "chart", title: "How you're doing", text: "Home now opens with your coach: what your latest games show, and the one thing to work on first. How you're doing keeps bullet, blitz, rapid and daily apart: tap one to see slips a game in the opening, middlegame and endgame, and Details for blunders, mistakes and tactics missed a game, what keeps happening, and how your latest 30 games compare with the ones before. Your games are checked in the background while Home is open." },
      { icon: "target", title: "Today's session", text: "On Home: your lesson plan's session, or your mistakes that are due, one tap away. No plan yet? Make one from there." },
      { icon: "eye", title: "A streamlined look", text: "Home puts your games first: Bring in your games, Training and Analyse a game, with Play a game and Practice match at the bottom, for a better experience." },
    ],
  },
  {
    version: "3.48",
    items: [
      { icon: "download", title: "Your chess.com games, a month at a time", text: "Game history › Import PGN: type your chess.com username once, pick a month and year, and tap Download. Your browser saves that month's games as a .pgn file; then tap Choose the .pgn file to bring them in. Games already here are skipped." },
      { icon: "target", title: "Practise your opening, simply", text: "My openings › an opening: one Practise now button takes you through the positions from your games where a move cost you points, and the coach tells you which one you're on (Position 1 of 5). Everything else is folded into rows: tap one to open it." },
      { icon: "play", title: "Straight in", text: "On the home screen, tap Play, Practice, Analyse or Training and you're in, with no Next to press. Training tells you when mistakes are due." },
      { icon: "eye", title: "A streamlined look", text: "Opening pages lead with your score and one line from the coach, the start button is always the big gold one at the bottom, and the top buttons are bigger, for a better experience." },
    ],
  },
  {
    version: "3.47",
    items: [
      { icon: "chart", title: "Needs work", text: "Training › Openings: Your openings now shows your main opening with White and with Black, and underneath, the opening that needs work (the one losing more than it wins, after at least 5 games). Tap the card, or All, to see them all in My openings." },
      { icon: "eye", title: "A streamlined look", text: "Training says more with fewer words: short rows with an arrow, and the lesson plan shows its week, for a better experience." },
    ],
  },
  {
    version: "3.46",
    items: [
      { icon: "target", title: "Play it yourself, any time", text: "Going through Why? when you practise a position from your games, Play it yourself now stays at the top on every step, so you can try the better move as soon as you've seen enough." },
      { icon: "eye", title: "A streamlined look", text: "Practising on a phone, the coach now talks in the space under the board, with room for every word, and its buttons sit above the board, each saying what it does, for a better experience." },
    ],
  },
  {
    version: "3.45",
    items: [
      { icon: "book", title: "When they leave your line", text: "My openings › an opening of yours now has a section for each move your opponents play to leave its main line. For each one, Stockfish plays your setups on a few moves against their best replies and the coach says Keep (your opening holds up, and in which order to play it, for example pawn to c6 and pawn to e5 before the knight goes to d7) or Switch (another setup of yours holds up better, and which of its pieces you already have). It checks each one once, in the background, while the page is open." },
      { icon: "target", title: "Practise it", text: "Tap Practise it (or Practise the switch) to play that position: the coach names the setup, you play its first move, then you spar on from there against your opponents' moves. A game review shows the same advice on its opening card when the game left your line at a position that's been checked." },
      { icon: "eye", title: "Why? when you're ready", text: "Practising a position where your game went wrong now opens with a short load screen while Stockfish checks your move, then the coach waits for you: tap Why? to see what your move let them do and what was better (it opens at once), or skip straight to playing the better move." },
      { icon: "eye", title: "A streamlined look", text: "The coach's buttons fit beside its words when practising, for a better experience." },
    ],
  },
  {
    version: "3.44",
    items: [
      { icon: "eye", title: "What your move exposes you to", text: "When you practise a position from your games, the story now opens with the idea behind the slip, for example: on c5 your knight can be chased by their pawn coming to d4, and you'd lose time moving it again. It then plays their best answer, labelled as such, with each quiet move explained (\"their queen moves to guard their pawn on e4\")." },
      { icon: "history", title: "In your game", text: "After their best answer, a new page shows what really happened in your game: they found it, it came a few moves later, they played something just as good, or they missed it (a stronger player won't, so it's worth fixing)." },
      { icon: "bulb", title: "The better move, played through", text: "The better move's line now plays on through a trade until the point is clear, so a trick like taking on e4 and forking with pawn to d5 is shown to the end instead of stopping when it looks like you've lost a piece." },
      { icon: "eye", title: "A streamlined look", text: "Clearer coach wording: centre pawns take space in the centre, no pawn storm at a king still in the middle, and no vague ideas without a reason, for a better experience." },
    ],
  },
  {
    version: "3.43",
    items: [
      { icon: "eye", title: "See why first", text: "Practising a position where your game went wrong now starts by showing you why: the move you played and what it let your opponent do, step by step, then the better move and why it's better. Tap Play it yourself and play the better move on the board." },
      { icon: "play", title: "Spar three lines, then a stronger opponent", text: "After the better move you spar five moves in up to three lines, each starting with a different reply: the ones your opponents played in your games first, then common replies at their level, from the one that suits you most to the strongest. Then a stronger opponent plays good, sound moves from the same position. At the end you see how every line went; the position comes back tomorrow so you can find the move on your own." },
      { icon: "school", title: "Every move explained, in your own time", text: "Each of your moves gets its reason, good moves too, and their replies are explained underneath, all kept in your moves list under the board. A move that wasn't the best waits for you: read why, then tap Their move, Take it back or Show me why (a costly one has Carry on instead of Their move). After a good move, its reason stays up for a few seconds before their reply." },
      { icon: "bulb", title: "Clearer reasons", text: "The coach now says what was wrong with a less accurate move when there's a plain reason (a pawn or queen move while your knights and bishops are still at home, or castling left undone), and explains the knight-takes-e5 trick properly: if the knight is taken, you win the piece back." },
      { icon: "eye", title: "A streamlined look", text: "The coach's choices sit beside the reason in your moves list, so the coach's words have room to be read, for a better experience." },
    ],
  },
  {
    version: "3.42",
    items: [
      { icon: "download", title: "Full-strength Stockfish (optional)", text: "Settings › Gameplay › Stockfish can download the full-strength Stockfish, about 100 MB, kept on this device. It sees deeper, so deep reviews and the checks behind My openings and your lesson plan are more exact. Nothing downloads until you tap Download. You can pause it, carry on using the app (everything uses the built-in Stockfish meanwhile), and if you close the app it picks up where it left off." },
      { icon: "shield", title: "Mobile data: your choice", text: "On mobile data you're asked first: Download now, or Wait for Wi-Fi (it then starts by itself on Wi-Fi). Tick Allow download on mobile data to skip the question. A download switches to paused if you move onto mobile data part-way, unless you've allowed it." },
      { icon: "target", title: "Choose what uses it", text: "Once it's here, pick what uses full strength: deep game reviews, checking your games, and quick reviews with the coach while you practise (off by default, to keep those quick). Practice games against the coach keep their usual levels. A deep review done at full strength is marked Deep · full strength. If your phone runs short of memory, the app goes back to the built-in Stockfish and tells you; Remove frees the space." },
    ],
  },
  {
    version: "3.41",
    items: [
      { icon: "play", title: "Play it out", text: "Practising a position from My openings or a game review no longer stops at one move. After the right move, the game carries on for five of your moves: your opponents' usual replies, or moves a player at your level would choose. At the end, the coach says whether you kept your edge. Next position, Play it out again, or Stop here." },
      { icon: "target", title: "Practise your opening", text: "Open an opening in My openings and Stockfish checks those games in the background. Practise your Black Lion (or Jobava...) then lists the positions where your move cost you points, most common first, marked New, Due or Learnt. Practise 5 now plays them out one after another." },
      { icon: "chart", title: "How your games go", text: "Each opening's page now shows how often you kept to your setup, how often you were still level at move 20, when things fell apart (in the opening, a middlegame tactic, the endgame, or slowly), and where you kept to the setup when the position needed something else." },
      { icon: "search", title: "Your opening in this game", text: "A game review's opening card tells the game's story: how much of your setup you got in, the move where you kept to it when you shouldn't have (Practise this), and the move where it fell apart (Play it out)." },
    ],
  },
  {
    version: "3.40",
    items: [
      { icon: "undo", title: "Back to where you started", text: "Finishing something takes you back to where you began it. Practise a position from My openings and Done returns you to that opening; practise from a game review, or try your slips, and you're taken back to your review. While sparring, the top button says Spar again, and Back returns you to the opening." },
      { icon: "target", title: "Your repertoire, in My openings", text: "Your repertoire now lives in My openings: the Your repertoire box shows what you play, and Edit opens it on its own page. Settings keeps Appearance and Gameplay." },
      { icon: "chart", title: "Training, grouped", text: "Today's lesson plan and the mistakes due sit together at the top of Training. The Openings tab starts with Your openings (each opening in your repertoire and how it's scoring), then Learn an opening, Opening traps and Principles." },
      { icon: "eye", title: "A streamlined look", text: "Settings is only as tall as each tab needs, and the lesson plan's wording is clearer (\"Win the games you're winning\"), for a better experience." },
    ],
  },
  {
    version: "3.39",
    items: [
      { icon: "play", title: "Spar against your problem lines", text: "In My openings, an opening's page has a Spar button for the reply you do worst against (say, knight to f3 against your Black Lion). The coach plays that line and your opponents' usual replies from your games, then carries on at your level. Play again replays the same line." },
    ],
  },
  {
    version: "3.38",
    items: [
      { icon: "chart", title: "My openings", text: "Training > Openings (or Settings > Repertoire): your score in every opening across all your games, your repertoire's openings first. Tap one to see which of your own moves and which of your opponents' replies cost you points, and whether you kept to its setup." },
      { icon: "target", title: "A position you meet often", text: "Each opening shows a position you keep reaching and answering in different ways. Stockfish checks which of your moves holds up, and Practise this position drills it." },
    ],
  },
  {
    version: "3.37",
    items: [
      { icon: "target", title: "Up to three White openings", text: "In Settings, Repertoire: add a second and a third opening as White. Each game is checked against the one it fits best." },
      { icon: "search", title: "Your White openings, found for you", text: "The Repertoire tab shows the openings you actually play as White, from your recent games. Tap Use these to fill them in, then change any of them to lock in one, two or three." },
      { icon: "eye", title: "A streamlined look", text: "The coach stays at the top of the Repertoire tab while the list scrolls, for a better experience." },
    ],
  },
  {
    version: "3.36",
    items: [
      { icon: "book", title: "Openings by the names you know", text: "Jobava, Black Lion, Italian, London, Pirc and the rest: short, popular names everywhere, and the opening in a review says \"Pirc\" rather than its long textbook name." },
      { icon: "book", title: "Three openings split in two", text: "The Pirc and the King's Indian, the Caro-Kann and the Slav, and the Open Game and the Queen's Gambit Declined are now separate openings, each with its own lesson, side by side in Training." },
      { icon: "target", title: "My repertoire", text: "In Settings, Repertoire: choose your opening as White, and as Black against 1.e4, 1.d4 and anything else, and since when you've played it." },
      { icon: "search", title: "Did you keep to your opening?", text: "A game review now has a card for the opening you meant to play: your setup ticked off by move 12, and if you drifted (say a Pirc move in your Black Lion), the coach says when, and Stockfish checks whether your own move was still fine there. Show me, Practise this position, or I meant a Pirc. Change picks the opening for one game." },
      { icon: "history", title: "Check my past games", text: "In Settings, Repertoire: your saved games sorted into kept to it, turned into another opening, mixed and not clear. Answer once for each group." },
      { icon: "eye", title: "A streamlined look", text: "A third Settings tab that fits small phones, for a better experience." },
    ],
  },
  {
    version: "3.35",
    items: [
      { icon: "eye", title: "See their move first", text: "Puzzles in your lesson plan open a move early: their move plays in, with the square it came from and the square it went to highlighted." },
      { icon: "quiz", title: "Whose move it is", text: "Every practice position says whether it's White or Black to move." },
    ],
  },
  {
    version: "3.34",
    items: [
      { icon: "puzzle", title: "Puzzles from your openings", text: "Drills from the opening use puzzles from the openings you actually play, and your lesson plan has a set of 10 to try any time." },
      { icon: "play", title: "Puzzles played to the end", text: "A puzzle no longer stops after your first move: their reply comes, and you find the next one until it's won." },
      { icon: "flag", title: "Endgames and quiet moves", text: "New rook, pawn and other endgame puzzles, and quiet-move puzzles (the best move isn't a check or a capture), in your plan's drills and as sets of their own." },
    ],
  },
  {
    version: "3.33",
    items: [
      { icon: "flag", title: "Your lesson plan", text: "I check your last 30 games, find what costs you the most points, and make a 4-week plan: one focus a week, five short sessions each. Or choose what to work on yourself. Find it in Training." },
      { icon: "play", title: "Today's session", text: "On Home: a warm-up of your mistakes, a lesson, a drill of positions from your own games and puzzles on the same theme, a practice game, then that game checked against the week's focus." },
      { icon: "puzzle", title: "Thousands of new puzzles", text: "Puzzles on loose pieces, forks, pins, mates and more, at every level from first steps up, for the plan's drills." },
      { icon: "book", title: "Two new lessons", text: "The blunder check (three questions before every move) and Checks, captures, threats, both from real games." },
    ],
  },
  {
    version: "3.32",
    items: [
      { icon: "flag", title: "What next, when a game ends", text: "The result comes up with your next steps: review the game, play again with the same settings, or choose another mode." },
      { icon: "back", title: "Back that goes where you expect", text: "Switching between Board, Statistics and History no longer piles up, and a game opened from Game history goes back to it." },
    ],
  },
  {
    version: "3.31",
    items: [
      { icon: "hazard", title: "Your slips, front and centre", text: "After a review, your slips come up first: how many blunders, mistakes and missed chances, each a tap away, and Go to the first slip to start learning from them." },
      { icon: "plus", title: "New, and every other mode", text: "The New button says what comes next in the mode you're in, and its arrow opens the other modes and Home." },
      { icon: "star", title: "The five turning points that mattered", text: "A review shows up to five turning points, the biggest swings, and says how many more are in the full review." },
      { icon: "eye", title: "A streamlined look", text: "A calmer move list, the players beside the board and the summary beside it on a computer, Game history by month, clearer names in the accuracy table, and About in your theme, for a better experience." },
    ],
  },
  {
    version: "3.30",
    items: [
      { icon: "eye", title: "A streamlined look", text: "A tidier Your profile, with Import PGN kept in Game history, for a better experience." },
    ],
  },
  {
    version: "3.29",
    items: [
      { icon: "history", title: "Game history in Your profile", text: "Your profile has a Your games section, with Game history one tap away." },
      { icon: "upload", title: "Import PGN", text: "Add a .pgn file of your Lichess or chess.com games from your device, straight from Game history." },
    ],
  },
  {
    version: "3.28",
    items: [
      { icon: "download", title: "Games from a file into Game history", text: "Open a .pgn file of your Lichess or chess.com games in Analyse a game and tap Add to Game history. They count in your stats and progress, and games already there aren't added twice." },
      { icon: "history", title: "Room for 2,000 games", text: "Game history now keeps up to 2,000 games brought in from other sites, as well as the games you play here." },
    ],
  },
  {
    version: "3.27",
    items: [
      { icon: "bulb", title: "Why the better move is better", text: "When your move was good but not the best, the coach now compares the two: what your move let them do and how the better move stops it, or why the better move comes first, like getting a new piece out while your king is still in the centre." },
      { icon: "star", title: "Just as good", text: "When another move was only a touch better, the coach just names it as just as good, with no card to open." },
      { icon: "shield", title: "No made-up reasons", text: "When there's no clear reason one move is better, the coach says it was a little more accurate rather than giving a reason that doesn't hold up." },
    ],
  },
  {
    version: "3.26",
    items: [
      { icon: "hazard", title: "What it costs, a few moves on", text: "The coach now looks further ahead. When a move loses something a few moves later, it says what and how it starts, like your rook falling to a bishop check. It also names what a better move would have won, checkmates a few moves away, and pawns that run through to promote." },
      { icon: "target", title: "Where your piece is heading", text: "When the better move sets a piece on its way, the coach draws its route and says why it's going there." },
      { icon: "bulb", title: "Taking back with the right piece", text: "Took back with the wrong piece? The coach shows the better one and why, such as freeing your bishop or keeping your queen safe at home." },
      { icon: "play", title: "The better move, straight away", text: "Seeing the better move now plays it in on the board from the position before, with why it's better in one line." },
      { icon: "eye", title: "A streamlined look", text: "Explanations play each move in so you see the piece go, with the arrows after, for a better experience." },
    ],
  },
  {
    version: "3.25",
    items: [
      { icon: "star", title: "Why it's the key move", text: "For a key move, the coach now shows why nothing else works: another move, and the answer that punishes it. When you miss the only good move, the coach tells you." },
      { icon: "close", title: "Clear a pasted game", text: "In Analyse a game, a Clear button empties the game box in one tap." },
    ],
  },
  {
    version: "3.24",
    items: [
      { icon: "bulb", title: "Reasons about your pieces", text: "The coach now spots the opening habits that cost you: the queen out early, the king left in the centre, the same piece moved again, a centre pawn blocked in, a knight on the edge, or a piece that does less where it went." },
      { icon: "play", title: "Faster explanations", text: "The coach gets each explanation ready while you read its comment, so it opens straight away when you tap." },
    ],
  },
  {
    version: "3.23",
    items: [
      { icon: "bulb", title: "The real reason", text: "When a move loses nothing you can see but leaves you worse placed, the coach names why: a hole in front of your king, loosened king cover, or an isolated, doubled or backward pawn, with why it matters." },
      { icon: "target", title: "Better moves, explained", text: "Your better option is said in one line, like stopping their pawn from chasing your bishop, and your next pawn ideas are drawn as arrows." },
      { icon: "shield", title: "What you got away with", text: "When they miss a strong move, the coach shows it, such as their bishop jumping into a hole in front of your king. A plain trade is no longer called a blunder or a chance." },
    ],
  },
  {
    version: "3.22",
    items: [
      { icon: "hazard", title: "Pieces left hanging", text: "When their move threatened a piece and yours didn't deal with it, the coach says so plainly, and the explanation starts from their threat on the board before your move." },
      { icon: "bulb", title: "Castling into trouble", text: "Castle beside a weak pawn and the coach tells you, then shows how their pawns attack it, your best fight back, and why blocking makes it worse." },
      { icon: "search", title: "Try moves while you learn", text: "From any explanation, try your own moves on the board, then go straight back to the coaching." },
      { icon: "eye", title: "A streamlined look", text: "On a computer the board fills the screen with everything else beside it, and explanations show each move's squares and start from the position before, for a better experience." },
    ],
  },
  {
    version: "3.21",
    items: [
      { icon: "bulb", title: "Clearer explanations", text: "A warning sign now means something can really be won from you; a move that only left you worse placed gets the bulb. The coach also names pins, pawns advancing on your king, and lines opening in front of it." },
      { icon: "home", title: "Home and back", text: "A Home button sits beside Back. On a phone, Home, your profile, Settings and the quick tour are in the menu at the top right." },
      { icon: "eye", title: "A streamlined look", text: "On a computer, explanations appear beside the board and the moves panel is roomier, plus clearer review labels, for a better experience." },
    ],
  },
  {
    version: "3.20",
    items: [
      { icon: "download", title: "Updates find you", text: "The installed app now looks for a new version whenever you come back to it, not only when it starts afresh." },
    ],
  },
  {
    version: "3.19",
    items: [
      { icon: "back", title: "Back works in Training", text: "The back button now takes you from a list of lessons to its tab, then home." },
      { icon: "eye", title: "A streamlined look", text: "Gentle transitions between screens, calmer pop-ups, and Training that stays in place as you switch tabs, for a better experience." },
    ],
  },
  {
    version: "3.18",
    items: [
      { icon: "target", title: "Coaching for your level", text: "At beginner level the coach focuses on what decides those games: pieces left loose, free pieces taken or missed, and checkmates, with the habit that would have saved each slip. Choose it in Settings, under Coach me on." },
      { icon: "flag", title: "Real turning points", text: "Only moves that swung the game for a reason you can see on the board. Jump between them with the big buttons, and step through the moves around each one." },
      { icon: "chart", title: "Tidier statistics", text: "Overall accuracy first, with Details for the rest, and Look deeper tucked in the corner." },
      { icon: "eye", title: "A streamlined look", text: "A new Classic dark theme, and tours the coach presents himself, for a better experience." },
    ],
  },
  {
    version: "3.17",
    items: [
      { icon: "chart", title: "Played like", text: "Statistics now say the level each side played at, from Beginner to Expert, instead of a rating number." },
      { icon: "eye", title: "A streamlined look", text: "The Forest theme's board is now a deep teal, for a better experience." },
    ],
  },
  {
    version: "3.16",
    items: [
      { icon: "search", title: "New names", text: "Looking back at a game is now called Analyse a game, and the moments that decided it are its Turning points." },
    ],
  },
  {
    version: "3.15",
    items: [
      { icon: "search", title: "A guide to analysing a game", text: "The first time you open Analyse a game, a short tour shows how to bring in your games: from this app, by username, or pasted as a PGN." },
      { icon: "eye", title: "A streamlined look", text: "Shorter lines from the coach on the main menu, which now stays the same size, for a better experience." },
    ],
  },
  {
    version: "3.14",
    items: [
      { icon: "chart", title: "Lighter on your phone", text: "Opens faster, gives memory back when the coach isn't thinking, and the wood board is a quarter of the size." },
    ],
  },
  {
    version: "3.13",
    items: [
      { icon: "upload", title: "Lighter updates", text: "From now on, an update downloads only what changed, not the whole app, so it uses far less of your data." },
      { icon: "chart", title: "Smoother reviews", text: "While a game is being analysed, the screen updates in calm steps, which is easier on your phone's battery." },
    ],
  },
  {
    version: "3.12",
    items: [
      { icon: "eye", title: "A streamlined look", text: "The coach now wears your theme's colour, and Rose quartz shows the last move in sage green, for a better experience." },
    ],
  },
  {
    version: "3.11",
    items: [
      { icon: "book", title: "Opening principles", text: "Six short lessons at the top of Training's Openings tab: take the centre, develop, castle early, don't waste moves, watch f7, and connect your rooks." },
    ],
  },
  {
    version: "3.10",
    items: [
      { icon: "back", title: "Back goes where you came from", text: "Leaving a lesson, puzzles or a game takes you back to the screen you started it from, not all the way Home." },
      { icon: "book", title: "Castled means castled", text: "The coach no longer calls your king castled when it has only walked over and its rook is still stuck in the corner." },
      { icon: "eye", title: "A streamlined look", text: "Clearer board coordinates, from either side of the board, for a better experience." },
    ],
  },
  {
    version: "3.9",
    items: [
      { icon: "back", title: "A back button everywhere", text: "One round button, top left, on every screen. In a review it takes you from the board back to the summary." },
      { icon: "bulb", title: "The coach talks like a coach", text: "One clear sentence per move, and every line ends with where it leaves you: level, better, or winning." },
      { icon: "book", title: "Lesson notes, one idea at a time", text: "Tap the dots on a lesson move to go through its note a sentence at a time, each with its own picture." },
      { icon: "eye", title: "A streamlined look", text: "Calmer pictures on the board and fewer labels in the coach's words, for a better experience." },
    ],
  },
  {
    version: "3.8",
    items: [
      { icon: "flag", title: "Turning points", text: "A review picks out the moments that decided your game. Go through just those or every move, and switch whenever you like." },
      { icon: "bulb", title: "Explanations that fit the move", text: "Tap a move's sign to see why. A simple take is one picture; the moves play out only when there's a real tactic." },
      { icon: "user", title: "From your side", text: "When your opponent slips, the coach says so from your point of view, and how bad it was." },
      { icon: "book", title: "Clearer opening lessons", text: "Each move is pictured with one short line, and the end of a line shows your plan, their answer and the weak spots on both sides." },
      { icon: "back", title: "Back means back", text: "Your phone's back gesture now steps back through the app instead of closing it." },
      { icon: "eye", title: "A streamlined look", text: "Move signs, a calmer board for trying moves and quicker coach words, for a better experience." },
    ],
  },
  {
    version: "3.7",
    items: [
      { icon: "bulb", title: "Why the better move is better", text: "When you open a slip in a review, I now explain what the better move does, the reply it takes away, and what your move cost." },
      { icon: "target", title: "Find it yourself", text: "At the end, step back to before your move and play the better one; I'll tell you if you've found it." },
      { icon: "eye", title: "A streamlined look", text: "Livelier move badges, matched to your theme, for a better experience." },
    ],
  },
  {
    version: "3.6",
    items: [
      { icon: "rapid", title: "Pre-moves", text: "In a timed game, set up your next move while the coach is thinking: it plays the moment the coach has moved." },
      { icon: "user", title: "Play against the coach", text: "Your opponent is now the coach, at the level you choose." },
    ],
  },
  {
    version: "3.5",
    items: [
      { icon: "chart", title: "Move ratings, renamed", text: "Masterstroke, Key move, Top move, Strong, Solid, Theory, Imprecise and Missed chance, with new badges. The ratings themselves are the same." },
      { icon: "download", title: "Games from chess.com", text: "Copy or download a game's PGN on chess.com and paste it into Analyse a game. Lichess games still come in with Get my games." },
    ],
  },
  {
    version: "3.4",
    items: [
      { icon: "user", title: "A streamlined look", text: "Your profile has its own button, and Settings keeps one size, for a better experience." },
    ],
  },
  {
    version: "3.3",
    items: [
      { icon: "puzzle", title: "Your slips, as you go", text: "I tell you once when slips are saved, point each one out in the review, and offer them as puzzles at the end." },
      { icon: "eye", title: "A streamlined look", text: "A cleaner review and settings, for a better experience." },
    ],
  },
  {
    version: "3.2",
    items: [
      { icon: "download", title: "Your Lichess games", text: "Add your Lichess username in Your profile, then Get my games. Tap any game to review it." },
      { icon: "knight", title: "Choose your promotion", text: "A pawn on the last rank can become a queen, knight, rook or bishop." },
      { icon: "eye", title: "New themes and a streamlined look", text: "Two new themes, and a fresher look for a better experience." },
    ],
  },
  {
    version: "3.1",
    items: [
      { icon: "target", title: "How the game got there", text: "Your mistakes now show the moves before the puzzle, and play their last move for you." },
      { icon: "eye", title: "A streamlined look", text: "A tidier Training screen, for a better experience." },
    ],
  },
  {
    version: "3.0",
    items: [
      { icon: "target", title: "Your mistakes, as puzzles", text: "Slips from your reviewed games come back to practise, spaced out as you get them right." },
      { icon: "chart", title: "Your progress", text: "What your reviewed games add up to: your strongest and weakest phases and habits." },
      { icon: "book", title: "Six more openings", text: "French, Scandinavian, Nimzo-Indian, English, Scotch and lines against 1.c4 and 1.Nf3." },
      { icon: "upload", title: "Back up your data", text: "Keep your games and mistakes safe in one small file, from Settings." },
    ],
  },
];

const SEEN_KEY = "chess-trainer-seen-version";

/** "3.2" from the build label "3.2 · 27 Oct 2026". */
export const shortVersion = (build: string) => build.split(" ")[0];

const newer = (a: string, b: string) => {
  const [a1, a2 = 0] = a.split(".").map(Number);
  const [b1, b2 = 0] = b.split(".").map(Number);
  return a1 !== b1 ? a1 > b1 : a2 > b2;
};

/** The releases after `seen`, up to `current`, newest first. */
export function releasesSince(seen: string, current: string): Release[] {
  return RELEASES.filter((r) => newer(r.version, seen) && !newer(r.version, current));
}

/** At start-up: what to show now (empty if nothing). The first visit shows
 *  nothing; someone who used the app before this was added last saw 3.1. */
export function newSinceLastVisit(current: string): Release[] {
  let seen: string | null = null;
  let usedBefore = false;
  try {
    seen = localStorage.getItem(SEEN_KEY);
    usedBefore = localStorage.getItem("chess-trainer-settings") !== null;
    localStorage.setItem(SEEN_KEY, current);
  } catch {
    return []; // storage blocked: no way to tell, so say nothing
  }
  if (seen === null) return usedBefore ? releasesSince("3.1", current) : [];
  return releasesSince(seen, current);
}
