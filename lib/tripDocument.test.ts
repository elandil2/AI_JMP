import assert from 'node:assert/strict';
import test from 'node:test';
import { fitMapView, parseDurationHours, pdfFileTitle } from './tripDocument';

test('map view fits the whole route: a cross-country trip zooms out more than a regional one', () => {
  const izmir = { lat: 38.62, lng: 27.12 }, van = { lat: 38.50, lng: 43.37 }, eskisehir = { lat: 39.77, lng: 30.52 };
  const long = fitMapView([izmir, { lat: 39.93, lng: 32.86 }, van], 703, 265)!;
  const short = fitMapView([izmir, eskisehir], 703, 265)!;
  assert.ok(long.zoom < short.zoom);
  assert.equal(long.zoom, 5);
  assert.ok(Math.abs(long.lng - 35.25) < 0.01);
  // Cropping the top moves the center north so the route stays in the visible part.
  const plain = fitMapView([izmir, van], 703, 265)!;
  assert.ok(fitMapView([izmir, van], 703, 265, 36, 80)!.lat > plain.lat);
  assert.equal(fitMapView([], 703, 265), undefined);
});

test('durations parse in both the current and the older format', () => {
  assert.equal(parseDurationHours('5 sa 9 dk'), 5 + 9 / 60);
  assert.equal(parseDurationHours('3s 15dk'), 3.25);
  assert.equal(parseDurationHours('45 dk'), 0.75);
  assert.equal(parseDurationHours(''), undefined);
});

test('PDF file title is "Güvenli Sürüş - destination - yyyyMMddHHmm" in Turkey time', () => {
  assert.equal(pdfFileTitle('samsun', 'ilkadım', '2026-12-11T05:30:00.000Z'), 'Güvenli Sürüş - Samsun ilkadım - 202612110830');
  assert.equal(pdfFileTitle('istanbul', '', '2026-12-31T22:05:00.000Z'), 'Güvenli Sürüş - İstanbul - 202701010105');
  assert.equal(pdfFileTitle('ankara', 'A/B: test', '2026-12-11T05:30:00.000Z'), 'Güvenli Sürüş - Ankara A B test - 202612110830');
});
