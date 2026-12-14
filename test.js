// node test.js —— 從 index.html 抽出 core 區塊，驗規則與手感範圍
const fs = require('fs'), path = require('path'), assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf-8');
const src = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const mod = { exports: {} };
new Function('module', src)(mod);
const C = mod.exports;

const ball = (side, x, z, extra = {}) => ({ side, x, y: C.R, z, vx: 0, vy: 0, vz: 0, grip: 0.6, out: false, ...extra });
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok', name); };

test('靶位直徑是 1.1 顆球，塞不下第二顆', () => assert.strictEqual(C.TARGET_R / C.R, 1.1));

test('靶位的球可以被撞出靶圈', () => {
  const t = { x: 0, z: 0 };
  const balls = C.settle([ball(0, 0, 0), ball(1, 0, 4, { vz: -10 })]);
  assert(C.distTo(balls[0], t) > C.TARGET_R, '原本在靶內的球沒被推出去');
});

test('滾過邊線就出界，之後不計分', () => {
  const [b] = C.settle([ball(0, 9, 0, { vx: 12 })]);
  assert(b.out);
  assert.strictEqual(C.scoreRound([b], { x: 7.5, z: 0 }).side, null);
});

test('落在界外就出界；從界外投進來飛越邊線不算', () => {
  const short = C.launch(0, 'high', 0, 1.2);
  C.settle([short]);
  assert(short.out);
  const ok = C.launch(0, 'roll', 0, 0);
  C.settle([ok]);
  assert(!ok.out);
});

test('每種投法：力道越大停越遠，最小力道在界內，最大力道會滾出界', () => {
  for (const loft of Object.keys(C.LOFT)) {
    let prevZ = Infinity;
    const row = [];
    for (let p = 0; p <= 1.0001; p += 0.1) {
      const [b] = C.settle([C.launch(0, loft, p, 0)]);
      assert(b.z < prevZ, `${loft} p=${p.toFixed(1)} 不單調`);
      prevZ = b.z;
      row.push((C.THROW.z - b.z).toFixed(1));
      if (p === 0) assert(!b.out, `${loft} 最小力道就出界`);
    }
    assert(prevZ < -C.HALF, `${loft} 最大力道到不了遠端邊線`);
    console.log('   ', loft, '停球距離:', row.join(' '));
  }
});

test('25 區的靶位三種投法都打得到，且瞄準角在操作上限內', () => {
  for (const loft of Object.keys(C.LOFT)) for (let i = 0; i < 25; i++) {
    const t = C.cellCenter(i), yaw = Math.atan2(t.x - C.THROW.x, C.THROW.z - t.z);
    assert(Math.abs(yaw) <= C.YAW_MAX, `第 ${i + 1} 區需要 ${yaw.toFixed(2)}，超過上限`);
    let best = Infinity;
    for (let p = 0; p <= 1.0001; p += 0.005) {
      const [b] = C.settle([C.launch(0, loft, p, yaw)]);
      if (!b.out) best = Math.min(best, C.distTo(b, t));
    }
    assert(best <= C.TARGET_R, `${loft} 第 ${i + 1} 區最近只到 ${best.toFixed(2)}`);
  }
});

test('界內分成 25 區，點哪一格就是哪一區', () => {
  assert.strictEqual(C.GRID * C.GRID, 25);
  for (let i = 0; i < 25; i++) { const c = C.cellCenter(i); assert.strictEqual(C.cellAt(c.x, c.z), i); }
  assert.strictEqual(C.cellAt(C.HALF + 0.1, 0), null);
  assert.strictEqual(C.cellAt(0, -C.HALF - 0.1), null);
});

test('骰子比大小：比大與比小結果相反，平手重擲', () => {
  assert.strictEqual(C.diceWinner(5, 2, 'big'), 0);
  assert.strictEqual(C.diceWinner(5, 2, 'small'), 1);
  assert.strictEqual(C.diceWinner(3, 3, 'big'), null);
});

test('總分 15 分就贏，14 分還不算', () => {
  assert.strictEqual(C.matchWon([14, 3]), false);
  assert.strictEqual(C.matchWon([3, 15]), true);
});

test('計分：只算比對手更近的球，球心在靶圈內加分', () => {
  const t = { x: 0, z: 0 };
  const s = C.scoreRound([ball(0, 0.3, 0), ball(0, 2, 0), ball(1, 3, 0), ball(0, 4, 0)], t);
  assert.deepStrictEqual([s.side, s.count, s.bonus, s.points], [0, 2, C.BONUS, 2 + C.BONUS]);
  assert.strictEqual(C.scoreRound([ball(1, 1, 0)], t).bonus, 0);
});

test('投球順序：落後方續投，沒球就換人，都沒球結束', () => {
  const t = { x: 0, z: 0 }, balls = [ball(0, 1, 0), ball(1, 3, 0)];
  assert.strictEqual(C.nextThrower(balls, t, [2, 2], 0), 1);
  assert.strictEqual(C.nextThrower(balls, t, [2, 0], 1), 0);
  assert.strictEqual(C.nextThrower(balls, t, [0, 0], 1), null);
});

test('電腦會把占靶的對手球打掉或搶到更近', () => {
  const t = { x: 2.5, z: -2.5 }, balls = [ball(0, 2.5, -2.5)];
  const t0 = Date.now();
  const c = C.aiChoose(balls, t, 1, 'hard', () => 0.5);
  const after = C.settle([...balls.map(b => ({ ...b })), C.launch(1, c.loft, c.power, c.yaw)]);
  const s = C.scoreRound(after, t);
  console.log('    思考', Date.now() - t0, 'ms；選', c.loft, c.power.toFixed(2), '→ 領先方', s.side);
  assert.strictEqual(s.side, 1);
});

test('整局自動對打會結束且分數合理', () => {
  const rng = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const t = { x: -2.5, z: 2.5 }, balls = [], left = [C.BALLS, C.BALLS];
  let turn = 0;
  while (turn !== null) {
    const c = C.aiChoose(balls, t, turn, 'normal', rng);
    balls.push(C.launch(turn, c.loft, c.power, c.yaw));
    left[turn]--;
    C.settle(balls);
    assert(!C.moving(balls), '球停不下來');
    turn = C.nextThrower(balls, t, left, turn);
  }
  assert.strictEqual(balls.length, 2 * C.BALLS);
  const s = C.scoreRound(balls, t);
  assert(s.points <= C.BALLS + C.BONUS);
  console.log('    結果: side', s.side, 'points', s.points, '出界', balls.filter(b => b.out).length);
});

console.log(`\n${n} 項全過`);
