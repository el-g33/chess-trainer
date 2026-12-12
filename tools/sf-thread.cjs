// One Stockfish in its own thread, for the batch reviewer: commands come in
// as messages, its lines go back out (like the browser's Web Worker).
const { parentPort } = require("node:worker_threads");
const engine = require("stockfish")("lite-single", (line) => parentPort.postMessage(line));
parentPort.on("message", (command) => engine.processCommand(command));
