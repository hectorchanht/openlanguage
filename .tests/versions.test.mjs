// The same line in other voices: which search results count, and which line of theirs is ours. Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otherVersions, sameLine } from '../app/versions.js';
import { plainTitle } from '../app/titles.js';
import { LineLoop } from '../app/loop.js';

const row = (id, title, artist) => ({ id, title, artist });

test('versions: titles match without what a version adds', () => {
  for (const t of ['空の歌 (Live)', '空の歌（Cover 某）', '空の歌 - 某 ver.', '空の歌 feat. 某', '空の歌 cover']) assert.equal(plainTitle(t), plainTitle('空の歌'), t);
  assert.notEqual(plainTitle('空の歌2'), plainTitle('空の歌'));
  assert.equal(plainTitle('(You)'), '(you)', 'a title that is all brackets keeps them');
});

test('versions: one per other singer, human, sung', () => {
  const song = row('1', '空の歌', 'A');
  const rows = [song, row('2', '空の歌 (Live)', 'a'), row('3', '空の歌', 'B'), row('4', '空の歌 (Live)', 'B'), row('5', '別の歌', 'C'),
    row('6', '空の歌 (Off Vocal)', 'D'), row('7', '空の歌 (伴奏)', 'E'), row('8', '空の歌 (初音ミク ver.)', 'F'), row('9', '空の歌', '洛天依'), row('10', '空の歌', 'Mariana')];
  assert.deepEqual(otherVersions(song, rows).map((r) => r.id), ['3', '10']);
});

test('versions: the line is found by its sound; a different line is not offered', () => {
  const kana = (x) => x.replace('想', 'おも').replace('思', 'おも');
  const lines = [{ text: 'そらがみえる', start: 1 }, { text: '思いだすよ', start: 5 }];
  assert.equal(sameLine('想いだすよ', lines, kana).start, 5);
  assert.equal(sameLine('まったくちがう', lines, kana), null);
  assert.equal(sameLine('そらがきれい', lines, kana), null, 'half the sounds is another line');
  assert.equal(sameLine('x', [], kana), null);
});

test('loop: once round, then what comes after; a pause in between cancels it', () => {
  const on = {}, audio = { paused: true, currentTime: 0, addEventListener: (k, f) => { on[k] = f; }, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  const l = new LineLoop(audio, { onState() {}, onHeard() {}, onError() {} });
  l.select({ start: 10, end: 12 });
  let after = 0;
  l.playOnce(() => after++); audio.currentTime = 12.3; on.timeupdate();
  assert.deepEqual([after, audio.paused], [1, true]);
  l.restart(); audio.currentTime = 12.3; on.timeupdate();
  assert.deepEqual([after, audio.paused, audio.currentTime], [1, false, 9.85], 'the next play loops again');
  l.playOnce(() => after++); l.pause(); l.play(); audio.currentTime = 12.3; on.timeupdate();
  assert.equal(after, 1);
});
