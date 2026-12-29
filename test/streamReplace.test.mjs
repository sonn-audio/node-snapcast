import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { SnapcastCore } from '../dist/index.js';

const OUTPUT = { sampleRate: 48000, channels: 2, pcmBitDepth: 16 };
const CHUNK_BYTES = 3840; // 20 ms
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

/** A core with one client always listening; `sent` collects the audio that goes out. */
function createCore() {
  const core = new SnapcastCore({ defaultOutput: OUTPUT });
  const sent = [];
  core.hasActiveClient = () => true;
  core.broadcastWireChunk = (_streamId, payload) => void sent.push(payload);
  return { core, sent };
}

const REPLACEMENTS = {
  'registered over it': () => undefined,
  'registered right after a clear': (core) => core.clearStream(3),
  'registered a microtask after a clear': async (core) => {
    core.clearStream(3);
    await Promise.resolve();
  },
};

for (const [name, letGo] of Object.entries(REPLACEMENTS)) {
  test(`a closing stream leaves its replacement alone: ${name}`, async () => {
    const { core, sent } = createCore();
    const first = new PassThrough();
    const second = new PassThrough();
    core.setStream('3', 3, OUTPUT, first, ['client']);
    await settle();

    const pending = letGo(core);
    if (pending) await pending;
    core.setStream('3', 3, OUTPUT, second, ['client']);
    await settle();

    assert.equal(first.destroyed, true);
    assert.equal(second.destroyed, false);
    second.write(Buffer.alloc(CHUNK_BYTES, 2));
    await settle();
    assert.equal(sent.length, 1, 'the new stream is heard');
    assert.equal(core.clientToStream.get('client'), '3');
    core.close();
  });
}

test('a stream that ends by itself is cleared', async () => {
  const { core } = createCore();
  const stream = new PassThrough();
  core.setStream('3', 3, OUTPUT, stream, ['client']);
  stream.end(Buffer.alloc(CHUNK_BYTES));
  await settle();
  assert.equal(core.streams.has('3'), false);
  assert.equal(core.clientToStream.has('client'), false);
  core.close();
});
