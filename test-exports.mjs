import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import MCN, { DIRS, create, register, use } from './public/mcn.js';

const require = createRequire(import.meta.url);
assert.equal(require('.'), MCN);
assert.deepEqual({ DIRS, create, register, use }, MCN);
console.log('CommonJS and ESM exports match.');
