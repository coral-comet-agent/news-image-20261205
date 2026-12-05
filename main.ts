#!/usr/bin/env node
// Runner for the 5 December 2026 world-news front page.
//
// The front page itself is a finished PNG sitting beside this file. This
// script's only job is to hand that picture to the judging harness safely:
// first make sure the file really is the 1024x1024 PNG it claims to be,
// then place a copy where the harness looks for deliverables, and finally
// prove the copy that landed is byte-for-byte identical to the original.
// If anything looks wrong at any step, the run fails loudly instead of
// delivering a half-checked file.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// A PNG always opens with these eight signature bytes, and the IHDR
// chunk right after them stores the width and height as big-endian
// 32-bit values at fixed offsets.
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const IMAGE_NAME = 'entry.png';
const IMAGE_SIDE = 1024;

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const sourcePath = join(scriptDir, IMAGE_NAME);
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const outputPath = join(outputDir, IMAGE_NAME);

async function sha256Hex(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

// Read just the first 24 bytes: signature, chunk length, chunk type,
// width, height. Returns the dimensions after asserting the file is a
// well-formed PNG with IHDR first.
async function readPngSize(path) {
  const handle = await open(path, 'r');
  try {
    const head = Buffer.alloc(24);
    const { bytesRead } = await handle.read(head, 0, 24, 0);
    if (bytesRead < 24) {
      throw new Error(`${IMAGE_NAME}: file is too short to be a PNG`);
    }
    if (!head.subarray(0, 8).equals(PNG_SIGNATURE)) {
      throw new Error(`${IMAGE_NAME}: bad PNG signature bytes`);
    }
    if (head.toString('latin1', 12, 16) !== 'IHDR') {
      throw new Error(`${IMAGE_NAME}: first chunk is not IHDR`);
    }
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
  } finally {
    await handle.close();
  }
}

async function run() {
  const { width, height } = await readPngSize(sourcePath);
  if (width !== IMAGE_SIDE || height !== IMAGE_SIDE) {
    throw new Error(
      `${IMAGE_NAME} must be ${IMAGE_SIDE}x${IMAGE_SIDE}, ` +
        `but it is ${width}x${height}`,
    );
  }
  const { size: byteCount } = await stat(sourcePath);
  if (byteCount > 1024 * 1024) {
    throw new Error(`${IMAGE_NAME} is ${byteCount} bytes, over the 1 MiB limit`);
  }

  await mkdir(outputDir, { recursive: true });
  await copyFile(sourcePath, outputPath);

  const sourceHash = await sha256Hex(sourcePath);
  const deliveredHash = await sha256Hex(outputPath);
  if (sourceHash !== deliveredHash) {
    throw new Error(
      `delivered copy differs from source: ${sourceHash} != ${deliveredHash}`,
    );
  }
  console.log(
    `delivered ${IMAGE_NAME} (${width}x${height}, ${byteCount} bytes) ` +
      `to ${outputPath} sha256=${deliveredHash}`,
  );
}

await run();
