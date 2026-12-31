// The learning engine: readings, the Dictation Gate and the learner core. Offline, no install.
// The lyric lines here are written for the tests, except the one phrase the founder quotes on the landing page.
import { ACCOUNT_STR } from '../app/account.js';
import { STR } from '../app/strings.js';
import { toTraditional } from '../app/trad.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTables } from '../app/vendor/furigana.js';
import { hiragana, kanaOf, lineLang, readLine, romajiOf, songLang, songLines, splitWords } from '../app/reading.js';
import { align, judge, PASS_STREAK, units } from '../app/gate.js';
import * as core from '../app/core.js';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../app/vendor/${f}`, import.meta.url), 'utf8'));
const tables = loadTables(json('words.json'), json('kanji.json'), json('variants.json'));
const read = (t, pins) => readLine(t, 'ja', tables, pins);
const FOUNDING = 'あの日描いた想い消せないまま';
const DAY = 86_400_000;

test('reading: the founding line reads the way it is sung', () => {
  assert.equal(kanaOf(read(FOUNDING)), 'あのひえがいたおもいけせないまま');
  assert.equal(romajiOf(read(FOUNDING)).join(''), 'anohiegaitaomoikesenaimama');
});

test('reading: an inflected kun reading comes first and the engine readings stay on offer', () => {
  const omoi = read(FOUNDING).find((s) => s.surface === '想い');
  assert.equal(omoi.chosen, 'おもい');
  assert.ok(omoi.variants.includes('そうい'), 'the other readings are not hidden');
});

test('reading: a particle after a kanji is not eaten as an inflection', () => {
  for (const [line, kana] of [['想は', 'そうは'], ['君の手', 'きみのて']]) assert.equal(kanaOf(read(line)), kana);
});

test('reading: inflected verbs get the reading of their own word', () => {
  for (const [line, kana] of [['愛してる', 'あいしてる'], ['愛しい', 'いとしい'], ['探してる', 'さがしてる'], ['探る', 'さぐる'], ['居た', 'いた'],
    ['居る', 'いる'], ['届かない', 'とどかない'], ['届け', 'とどけ'], ['哀しい', 'かなしい'], ['変わって', 'かわって'], ['話して', 'はなして'],
    ['好きか', 'すきか'], ['来た', 'きた'], ['来ない', 'こない'], ['来て', 'きて'], ['来る', 'くる'], ['来れば', 'くれば'], ['遅かった', 'おそかった'], ['抱きしめて', 'だきしめて'], ['裂かれて', 'さかれて'], ['出逢えること', 'であえること'], ['側に居させて', 'そばにいさせて'], ['見た', 'みた'], ['高く', 'たかく'], ['会いたい', 'あいたい'], ['歩こう', 'あるこう'], ['手を', 'てを']]) {
    assert.equal(kanaOf(read(line)), kana, line);
  }
  assert.equal(read('愛してる').map((s) => s.surface).join(''), '愛してる', 'no kana is lost or doubled');
});

test('reading: the pin of the learner wins, and a pin that is no reading of the word is ignored', () => {
  assert.equal(kanaOf(read('空', { 空: 'くう' })), 'くう');
  assert.equal(kanaOf(read('空', { 空: 'ねこ' })), 'そら');
});

test('reading: particles are romanised as they are said', () => {
  assert.equal(romajiOf(read('君は空へ')).join(' '), 'kimi wa sora e');
  assert.equal(romajiOf(read('歌を')).join(' '), 'uta o');
  assert.equal(romajiOf(read('はな')).join(''), 'hana');
});

test('reading: every word can be tapped, and no letter is lost in the split', () => {
  const ja = splitWords(read('君にはただそれだけで'), 'ja');
  assert.equal(ja.map((s) => s.surface).join(''), '君にはただそれだけで');
  assert.ok(ja.length > 3);
  assert.match(romajiOf(ja).join(''), /^kiminiwa/);
  assert.deepEqual(splitWords(readLine('see the sky', 'en'), 'en').filter((s) => s.word).map((s) => s.surface), ['see', 'the', 'sky']);
});

test('reading: other languages pass through untouched', () => {
  assert.deepEqual(readLine('Hello 空', 'en', tables), [{ surface: 'Hello 空', variants: [] }]);
});

const LRC = `[ti:test]
[00:00.00] 作词 : Someone
[00:01.00]编曲 : Someone
[00:10.00]空が見える (看见天空)
[00:14.00]東京
[00:18.00]歩いて行く (走下去)
[00:22.00]`;

test('song: credits and tagged-on translations are not lines to learn', () => {
  const lines = songLines(LRC, 60);
  assert.deepEqual(lines.map((l) => l.text), ['空が見える', '東京', '歩いて行く']);
  assert.deepEqual(lines.map((l) => [l.start, l.end]), [[10, 14], [14, 18], [18, 22]]);
  assert.equal(songLang(lines), 'ja', 'the kanji-only line does not make the song Chinese');
});

test('song: stamps written with a colon are read, not dropped', () => {
  assert.deepEqual(songLines('[00:15:50]空が見える\n[00:19:00]歩く\n[00:21:00]').map((l) => [l.start, l.end]), [[15.5, 19], [19, 21]]);
});

test('song: a Chinese line in a Japanese song is not read as Japanese', () => {
  assert.equal(lineLang('空が見える', 'ja'), 'ja');
  assert.equal(lineLang('東京', 'ja'), 'ja');
  assert.equal(lineLang('我看見遠方的天空', 'ja'), 'zh');
  assert.equal(lineLang('oh yeah', 'ja'), 'en');
  assert.equal(lineLang('je vois le ciel', 'fr'), 'fr');
});

test('song: language by script', () => {
  const of = (...t) => songLang(t.map((text) => ({ text })));
  assert.equal(of('하늘이 보여', 'oh yeah'), 'ko');
  assert.equal(of('我看見天空', '走下去'), 'zh');
  assert.equal(of('I see the sky', 'walking on'), 'en');
  assert.deepEqual(songLines('no timestamps at all'), []);
});

test('gate: units are morae, not characters', () => {
  assert.deepEqual(units('きょう、ラーメン!'), ['きょ', 'う', 'ら', 'あ', 'め', 'ん']);
  assert.deepEqual(units("Don't stop"), ["don't", 'stop']);
  assert.deepEqual(units('하늘'), ['하', '늘']);
});

test('gate: homophones the recogniser writes differently still pass', () => {
  const r = judge(read(FOUNDING), 'あの日描いた思い、消せないまま', read);
  assert.equal(r.score, 1);
  assert.equal(r.passed, true);
});

test('gate: a missed sound is named, a different line fails', () => {
  const near = judge(read('空が見える'), 'そらがみえ', read);
  assert.deepEqual(near.units.filter((u) => !u.ok).map((u) => u.text), ['る']);
  assert.equal(judge(read(FOUNDING), 'おはようございます', read).passed, false);
  assert.equal(judge(read(FOUNDING), '', read).passed, false);
});

test('gate: another listed reading of a word counts', () => {
  const spans = read('空');
  assert.ok(spans[0].variants.includes('くう'));
  assert.equal(judge(spans, 'くう', read).passed, true);
});

test('gate: saying the line inside a long ramble does not pass', () => {
  assert.ok(align(units('そら'), units('そら'.padEnd(40, 'あ'))).score < 0.2);
  assert.ok(align(units('そら'), Array(1e6).fill('あ')).score < 0.2, 'a huge transcript is bounded');
});

const T0 = Date.UTC(2027, 0, 1);
const passTimes = (r, n, now) => { let ev; for (let i = 0; i < n; i++) ({ record: r, event: ev } = core.attempt(r, 'a', true, PASS_STREAK, now)); return [r, ev]; };

test('core: only a streak of passes counts, and a miss resets it', () => {
  let r = core.meet(core.emptyRecord(), 'a', { t: 1 }, T0), ev;
  [r, ev] = passTimes(r, PASS_STREAK - 1, T0);
  assert.equal(ev, 'pass');
  ({ record: r, event: ev } = core.attempt(r, 'a', false, PASS_STREAK, T0));
  assert.equal(ev, 'miss');
  [r, ev] = passTimes(r, PASS_STREAK - 1, T0);
  assert.equal(ev, 'pass');
  [r, ev] = passTimes(r, 1, T0);
  assert.equal(ev, 'recalled');
  assert.ok(r.items.a.card.due - T0 >= DAY, 'the first review is at least a day away');
});

test('core: extra practice before the due date neither postpones the review nor fades help', () => {
  let r = core.meet(core.emptyRecord(), 'a', {}, T0);
  [r] = passTimes(r, PASS_STREAK, T0);
  const { due } = r.items.a.card;
  [r] = passTimes(r, PASS_STREAK * 4, T0 + 1000);
  assert.equal(+r.items.a.card.due, +due);
  assert.equal(core.helpLevel(r.items.a), 1);
});

test('core: gaps grow with recall, help fades, forgetting brings one step back', () => {
  let r = core.meet(core.emptyRecord(), 'a', {}, T0), now = T0, gaps = [];
  assert.equal(core.helpLevel(r.items.a), 0);
  for (let i = 0; i < 3; i++) { [r] = passTimes(r, PASS_STREAK, now); gaps.push(r.items.a.card.due - now); now = +r.items.a.card.due; }
  assert.ok(gaps[0] < gaps[1] && gaps[1] < gaps[2], gaps.join());
  assert.equal(core.helpLevel(r.items.a), 2);
  r = core.forget(r, 'a', now);
  assert.ok(r.items.a.card.due - now < gaps[2]);
  assert.equal(core.helpLevel(core.forget(r, 'a', now).items.a), 1);
});

test('core: due list holds recalled items only, the longest overdue first', () => {
  let r = core.emptyRecord();
  for (const [id, at] of [['a', T0], ['b', T0 - DAY], ['c', T0]]) r = core.meet(r, id, {}, at);
  const recall = (id, at) => { for (let i = 0; i < PASS_STREAK; i++) r = core.attempt(r, id, true, PASS_STREAK, at).record; };
  recall('a', T0); recall('b', T0 - DAY);
  assert.deepEqual(core.dueItems(r, T0 + 90 * DAY).map((x) => x.id), ['b', 'a']);
  assert.deepEqual(core.dueItems(r, T0 - DAY + 1000), []);
});

test('core: minutes to the first pass are kept once', () => {
  let r = core.meet(core.emptyRecord(), 'a', {}, T0);
  r = core.addTime(r, 'a', 60_000);
  [r] = passTimes(r, PASS_STREAK, T0);
  r = core.addTime(r, 'a', 5000);
  [r] = passTimes(r, PASS_STREAK, T0 + 90 * DAY);
  assert.equal(r.items.a.firstPassMs, 60_000);
});

test('core: a record survives storage; broken parts are dropped, not the rest', () => {
  let r = core.pin(core.meet(core.emptyRecord(), 'a', { t: 'x' }, T0), '空', 'くう', T0);
  [r] = passTimes(r, PASS_STREAK, T0);
  assert.deepEqual(core.parseRecord(JSON.stringify(r)), r);
  const dirty = JSON.parse(JSON.stringify(r));
  dirty.items.b = { card: { due: 'never' } }; dirty.items.c = null; dirty.items.d = { data: {}, card: { due: 'never' } }; dirty.pins.bad = 7;
  assert.deepEqual(core.parseRecord(JSON.stringify(dirty)), r);
  for (const bad of [null, '', '{', '[]', '{"v":9}']) assert.deepEqual(core.parseRecord(bad), core.emptyRecord());
});

test('vendor: hiragana folding keeps Latin words and folds katakana', () => {
  assert.equal(hiragana('ロスト love'), 'ろすと love');
});

test('gate: two sounds in three is not a pass', () => {
  const r = judge(read(FOUNDING), 'あの日描いた想い', read);
  assert.ok(r.score > 0.5 && !r.passed, String(r.score));
});

// ---- page copy and translation script
test('copy: both languages say everything, and Chinese carries no Cantonese or Simplified', () => {
  assert.deepEqual(Object.keys(STR.zh), Object.keys(STR.en));
  assert.deepEqual(Object.keys(ACCOUNT_STR.zh), Object.keys(ACCOUNT_STR.en));
  assert.doesNotMatch(Object.values({ ...STR.zh, ...ACCOUNT_STR.zh }).map(String).join(''), /[咗嘅唔冇喺啲嘢畀撳睇这个说时间会习网络]/);
});

test('translation: Simplified becomes Traditional, longest phrase first, the rest untouched', () => {
  const dict = (f) => JSON.parse(fs.readFileSync(new URL(`../app/vendor/${f}.json`, import.meta.url), 'utf8'));
  const trad = (s) => toTraditional(s, dict('s2t-char'), dict('s2t-phrase'));
  assert.equal(trad('我不会忘记我画的梦。'), '我不會忘記我畫的夢。');
  assert.equal(trad('头发和发现, OK 𠮷'), '頭髮和發現, OK 𠮷');
});
