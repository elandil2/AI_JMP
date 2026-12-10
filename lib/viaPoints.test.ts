import assert from 'node:assert/strict';
import test from 'node:test';
import { analysisVias } from '../types';

test('analysisVias reads the via list, falls back to the single legacy via, and is empty without one', () => {
  const a = { name: 'A', lat: 39.7, lng: 30.5 };
  const b = { name: 'B', lat: 40.1, lng: 29.0 };
  assert.deepEqual(analysisVias({ via: a, vias: [a, b] }), [a, b]);
  assert.deepEqual(analysisVias({ via: a }), [a]);
  assert.deepEqual(analysisVias({}), []);
  assert.deepEqual(analysisVias(null), []);
});
