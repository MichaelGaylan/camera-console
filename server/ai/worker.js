// The AI worker thread: takes pictures from the console, answers with what it saw.
import { parentPort } from 'node:worker_threads';
import { analyze, enrollPhoto } from './engine.js';

parentPort.on('message', async ({ id, op, args }) => {
  try {
    const result = op === 'enroll' ? await enrollPhoto(args.jpeg) : await analyze(args);
    parentPort.postMessage({ id, result });
  } catch (e) { parentPort.postMessage({ id, error: e.message || String(e) }); }
});
