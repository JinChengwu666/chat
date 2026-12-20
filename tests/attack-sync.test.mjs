/* 聊聊基地 s134 互動硬化＋s136 個人房攻擊自動測試
   （本機跑，不連線、不登入）
   用法：node tests/attack-sync.test.mjs
   做法：把實際出貨的 assets/app-actions.js 載入三個獨立
   vm context，假扮攻擊者 A／被害者 B／旁觀者 C 三台電腦，
   A 用 tryAttack 出招、廣播事件物件原樣送到 B／C 的
   playAttackEvent（與 app-net onAttack 相同的對應方式），
   驗證 Z／X／C／V 三邊都收到且只播一次、重複送達不重播、
   hidden／Excel 偽裝丟棄且回來不補播、失焦但可見照常播放、
   舊 seq 與凍結舊事件丟棄、右鍵指定目標追打。
   s136 另驗個人房：自己房／參觀房內四鍵與右鍵指定都能
   打同房的人、三邊同步、不同房與大廳互打不到、追打中
   目標離房取消、房內接續出招；app-net 的同場景過濾與
   room 欄位以原始碼斷言守住（頻道本身不連線）。
   畫面／音效／場景幾何用 stub，互動判定與播放邏輯是真檔。 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(join(here, "..", "assets", "app-actions.js"), "utf8");
const NET_SRC = readFileSync(join(here, "..", "assets", "app-net.js"), "utf8");

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ FAIL " + name); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeChar(id, name, isMe, x, z) {
  return { id, name, isMe: !!isMe, remote: !isMe,
    pos: { x, y: 0, z }, face: 1, faceX: 0, faceY: 1,
    atkDirX: 0, atkDirY: 1, kbVel: { x: 0, z: 0 },
    knockVel: { x: 0, z: 0 }, knockT: 0, speed: 2.73,
    state: "idle", path: null, target: null, phase: 0,
    expr: "normal", exprT: 0, fxCool: 0, fx: [],
    hurtT: 0, hurtVisualT: 0, hurtKind: null, poopT: 0,
    waveT: 0, fightT: 0, talkT: 0, atkT: 0, atkCool: 0,
    atkFace: null, atkFaceT: 0, atkFace2: null, atkFace2T: 0,
    struggleT: 0, grabbed: false, grabbedByRemote: null,
    thrownBy: null, flyingThrow: false, throwSettleAt: 0,
    hop: null, falling: false, spin: 0, sx: 1, sy: 1,
    bubbleEl: null, inRoom: false, placedOn: null };
}

/* 一台假電腦：me 是自己、另外兩人是遠端人物。
   scene＝{mine, rooms}：mine 是我所在的 presence room 值
   （"hall"／"room:<ownerUid>"），rooms 是每個人所在的
   room 值；省略＝三人都在大廳。charVisibleInScene 與
   app-room.js 同一份判定邏輯。 */
function makeClient(selfId, positions, scene) {
  const ids = ["mA", "mB", "mC"];
  const mine = (scene && scene.mine) || "hall";
  const rooms = (scene && scene.rooms) || {};
  const chars = ids.map(id => {
    const c = makeChar(id, id, id === selfId,
      positions[id][0], positions[id][1]);
    c.roomValue = rooms[id] || "hall";
    c.inRoom = c.roomValue.indexOf("room:") === 0;
    return c;
  });
  const charVisibleInScene = c => mine === "hall"
    ? !c.inRoom
    : (!!c.isMe || (!!c.remote && c.roomValue === mine));
  const me = chars.find(c => c.isMe);
  const state = { hidden: false, focus: true, excel: false,
    bubbles: 0, broadcasts: [] };
  const doc = { get hidden() { return state.hidden; },
    hasFocus: () => state.focus, activeElement: null,
    addEventListener() {} };
  const ctx = {
    console, performance, setTimeout, clearTimeout,
    document: doc,
    window: { addEventListener() {} },
    appDoc: () => doc, appWin: () => ctx.window,
    sceneEl: { addEventListener() {},
      classList: { add() {}, remove() {} } },
    $: sel => (sel === "#zoomIn" || sel === "#zoomOut")
      ? { onclick: null } : null,
    onDocument() {},
    ONLINE: true,
    SESSION_ID: "sess" + selfId,
    Net: {
      /* 與 app-net sendAttackEvent 相同 payload（含 room） */
      sendAttackEvent: evt => state.broadcasts.push(
        { ...evt, atkId: evt.evtId, from: selfId,
          fromUid: "uid" + selfId, room: mine }),
      sendExpr() {}, sendPos() {}, sendGrab() {},
      sendWave() {}, sendJump() {}, sendGesture() {},
    },
    me, chars, followTarget: null, floatWin: null,
    keysDown: {}, joyVec: null, reducedMotion: false,
    soundOn: false,
    ME_WALK_SPEED: 2.73, ME_CHASE_SPEED: 5.72,
    ME_KEY_SPEED: 3.51, WALK_SPEED: 2.1,
    ISO_X: .62, ISO_Y: .283,
    clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
    rand: (a, b) => a + (b - a) * .5,
    pick: a => a[0],
    worldLimit: () => 10,
    supportAt: () => ({ h: 0 }), isGroundSup: () => true,
    isFloorSpot: () => true,
    nearestFloorSpot: (x, z) => ({ x, z }),
    findPath: (c, x, z) => [{ x, z }],
    setFacing: (c, x, y) => { c.faceX = x; c.faceY = y;
      if (Math.abs(x) > .25) c.face = x > 0 ? 1 : -1; },
    showBubble: () => { state.bubbles++; },
    FX_FOR: {}, spawnFx() {}, spawnParticle() {},
    burstFx() {}, floatEmoji() {},
    SFX: new Proxy({}, { get: () => () => {} }),
    tween: (obj, props, dur, ease, cb) => {
      Object.assign(obj, props); if (cb) cb(); },
    inHall: () => true,
    inPersonalRoom: () => mine !== "hall",
    presenceRoomValue: () => mine,
    excelOpen: () => state.excel,
    charVisibleInScene,
    dropChar: c => { c.grabbed = false; c.hop = null; },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: "app-actions.js" });
  return { ctx, me, chars, state,
    char: id => chars.find(c => c.id === id),
    /* 與 app-net onAttack 相同：senderSameScene 同場景
       過濾＋目標同場景檢查，對應人物後走統一入口 */
    receive(p) {
      let a = this.char(p.from);
      const theirs = (typeof p.room === "string" && p.room)
        ? p.room : ((a && a.roomValue) || "hall");
      if (!a || theirs !== mine) a = null;
      let t = p.targetId === selfId ? me : this.char(p.targetId);
      if (t && t !== me && !charVisibleInScene(t)) t = null;
      return ctx.playAttackEvent(p,
        { role: t === me ? "victim" : "third",
          attacker: a, target: t });
    },
    step(seconds) {
      const n = Math.ceil(seconds / .05);
      for (let i = 0; i < n; i++) ctx.updateAttacks(.05);
    },
  };
}

const POS = { mA: [0, 0], mB: [.8, 0], mC: [-.8, .6] };
function trio() {
  return { A: makeClient("mA", POS), B: makeClient("mB", POS),
    C: makeClient("mC", POS) };
}

/* ---- Z／X／C／V：三邊收到、只播一次 ---- */
const KINDS = [
  ["slap", "Z 巴頭"], ["kick", "X 踹人"],
  ["poop", "C 丟大便"], ["throw", "V 抓起來甩"],
];
for (const [kind, label] of KINDS) {
  console.log(label + "（" + kind + "）");
  const { A, B, C } = trio();
  ok(A.ctx.tryAttack(kind) === true, "A 出招判定成功");
  ok(A.me.act && A.me.act.kind === kind, "A 本機播放攻擊動作");
  ok(A.state.broadcasts.length === 1, "A 只廣播一個事件");
  const evt = A.state.broadcasts[0];
  ok(!!evt.evtId && evt.seq === 1 && evt.session === "sessmA"
    && evt.targetId === "mB" && evt.atkId === evt.evtId,
    "事件帶 evtId／seq／session／targetId（atkId 相容舊版）");

  ok(B.receive(evt) === true, "B（被害者）收到並播放");
  ok(C.receive(evt) === true, "C（旁觀者）收到並播放");
  ok(B.char("mA").act && B.char("mA").act.kind === kind,
    "B 看到 A 的攻擊動作");
  ok(C.char("mA").act && C.char("mA").act.kind === kind,
    "C 看到 A 的攻擊動作");

  /* 重複送達同一事件：兩邊都不重播 */
  const bAct = B.char("mA").act, cAct = C.char("mA").act;
  const bBubbles = B.state.bubbles;
  ok(B.receive(evt) === false && B.char("mA").act === bAct
    && B.state.bubbles === bBubbles, "B 重複送達不重播");
  ok(C.receive(evt) === false && C.char("mA").act === cAct,
    "C 重複送達不重播");

  /* 命中：A 時間軸推進、B／C 延遲命中或飛行抵達 */
  A.step(1.2); B.step(1.2); C.step(1.2);
  await sleep(400);
  if (kind === "slap") {
    ok(A.char("mB").hurtVisualT > 0
      && A.char("mB").atkFace === "dizzy", "A 看到 B 暈眩壓扁");
    ok(B.me.hurtT > 0 && B.me.atkFace === "dizzy",
      "B 被巴暈眩");
    ok(C.char("mB").hurtVisualT > 0
      && C.char("mB").atkFace === "dizzy", "C 看到 B 暈眩");
  } else if (kind === "kick") {
    ok(A.char("mB").hurtVisualT > 0
      && A.char("mB").atkFace === "surprised", "A 看到 B 驚訝飛出");
    ok(B.me.hurtT > 0 && B.me.atkFace === "surprised"
      && !!B.me.hop, "B 被踹驚訝飛出");
    ok(C.char("mB").hurtVisualT > 0
      && C.char("mB").atkFace === "surprised", "C 看到 B 驚訝飛出");
  } else if (kind === "poop") {
    ok(A.char("mB").poopT > 0
      && A.char("mB").atkFace === "angry", "A 看到 B 被丟中生氣");
    ok(B.me.poopT > 0 && B.me.atkFace === "angry",
      "B 被大便丟中生氣");
    ok(C.char("mB").poopT > 0
      && C.char("mB").atkFace === "angry",
      "C 看到 B 被丟中生氣");
  } else if (kind === "throw") {
    ok(A.char("mB").grabbed
      && A.char("mB").thrownBy === A.me, "A 抓起 B 甩圈");
    ok(B.me.grabbed && B.me.thrownBy === B.char("mA"),
      "B 被抓起甩圈");
    ok(C.char("mB").struggleT > 0
      && C.char("mB").atkFace === "surprised", "C 看到 B 掙扎");
  }
}

/* ---- seq 單調遞增、舊序號丟棄 ---- */
console.log("seq 序號");
{
  const { A, B } = trio();
  A.ctx.tryAttack("slap");
  A.step(1); /* 冷卻結束 */
  A.ctx.tryAttack("kick");
  const [e1, e2] = A.state.broadcasts;
  ok(e1.seq === 1 && e2.seq === 2, "A 每招 seq 遞增");
  ok(B.receive(e2) === true, "B 先收到 seq2 照播");
  ok(B.receive(e1) === false, "B 後到的舊 seq1 丟棄不重播");
}

/* ---- hidden／偽裝丟棄、回來不補播；失焦可見照播 ---- */
console.log("hidden／偽裝／失焦");
{
  const { A, B, C } = trio();
  A.ctx.tryAttack("slap");
  const evt = A.state.broadcasts[0];
  B.state.hidden = true;
  ok(B.receive(evt) === false && !B.char("mA").act,
    "B 分頁 hidden：丟棄不播");
  B.state.hidden = false;
  ok(B.receive(evt) === false && !B.char("mA").act,
    "B 回到分頁：同一事件不補播");
  C.state.excel = true;
  ok(C.receive(evt) === false && !C.char("mA").act,
    "C Excel 偽裝中：丟棄不播");
  C.state.excel = false;
  ok(C.receive(evt) === false && !C.char("mA").act,
    "C 退出偽裝：同一事件不補播");
  /* 失焦但畫面可見（視窗放旁邊看）：照常即時播放 */
  const t2 = trio();
  t2.A.ctx.tryAttack("kick");
  t2.B.state.focus = false; t2.C.state.focus = false;
  ok(t2.B.receive(t2.A.state.broadcasts[0]) === true
    && t2.B.char("mA").act.kind === "kick",
    "B 失焦但可見：照常播放");
  ok(t2.C.receive(t2.A.state.broadcasts[0]) === true
    && t2.C.char("mA").act.kind === "kick",
    "C 失焦但可見：照常播放");
  /* hidden 期間丟掉一招，下一招新 seq 回來照播 */
  const t3 = trio();
  t3.A.ctx.tryAttack("slap");
  t3.B.state.hidden = true;
  t3.B.receive(t3.A.state.broadcasts[0]);
  t3.A.step(1);
  t3.A.ctx.tryAttack("kick");
  t3.B.state.hidden = false;
  ok(t3.B.receive(t3.A.state.broadcasts[1]) === true
    && t3.B.char("mA").act.kind === "kick",
    "B hidden 丟掉舊招、回來新招照播");
}

/* ---- 凍結舊事件、舊版廣播相容 ---- */
console.log("舊事件／舊版相容");
{
  const { B } = trio();
  const frozen = { kind: "slap", targetId: "mB", from: "mA",
    evtId: "sessmA:9:x", seq: 9, session: "sessmA",
    at: Date.now() - 60000 };
  ok(B.receive(frozen) === false && !B.char("mA").act,
    "凍結一分鐘才送達的舊事件丟棄");
  const legacy = { kind: "slap", targetId: "mB", from: "mA",
    atkId: "oldsess:abc", at: Date.now() };
  ok(B.receive(legacy) === true
    && B.char("mA").act.kind === "slap",
    "舊版廣播（只有 atkId）照常播放");
  ok(B.receive(legacy) === false, "舊版廣播重複送達不重播");
}

/* ---- 右鍵指定目標：追過去打指定的人、不亂打最近的 ---- */
console.log("右鍵指定");
{
  const { A, B, C } = trio();
  /* C 在遠處、B 在身邊：指定 C 應追打 C */
  A.char("mC").pos.x = 4; A.char("mC").pos.z = 4;
  ok(A.ctx.tryAttack("slap", A.char("mC")) === true,
    "A 右鍵指定遠處的 C");
  ok(A.state.broadcasts.length === 0, "還沒追到不先廣播");
  A.me.pos.x = 3.4; A.me.pos.z = 3.4; /* 追到 C 身邊 */
  A.step(.2);
  ok(A.state.broadcasts.length === 1
    && A.state.broadcasts[0].targetId === "mC",
    "追到後打指定的人 C（不是最近的 B）");
  const evt = A.state.broadcasts[0];
  /* 同步三邊位置後 C 收到被打、B 旁觀 */
  for (const cl of [B, C]) {
    cl.char("mA").pos.x = 3.4; cl.char("mA").pos.z = 3.4;
    cl.char("mC").pos.x = 4; cl.char("mC").pos.z = 4;
  }
  ok(C.receive(evt) === true, "C（被指定者）收到並播放");
  ok(B.receive(evt) === true, "B（旁觀者）收到並播放");
  await sleep(400);
  ok(C.me.hurtT > 0 && C.me.atkFace === "dizzy", "C 被巴暈眩");
  ok(B.char("mC").hurtVisualT > 0, "B 看到 C 暈眩");
}

/* ---- s136 個人房：自己房內四鍵打訪客、大廳旁觀者收不到 ---- */
console.log("個人房（自己房）");
for (const [kind, label] of KINDS) {
  const rooms = { mA: "room:uidA", mB: "room:uidA", mC: "hall" };
  const A = makeClient("mA", POS, { mine: "room:uidA", rooms });
  const B = makeClient("mB", POS, { mine: "room:uidA", rooms });
  const C = makeClient("mC", POS, { mine: "hall", rooms });
  ok(A.ctx.tryAttack(kind) === true,
    "房主 A 在自己房按 " + label + " 判定成功");
  ok(A.state.broadcasts.length === 1
    && A.state.broadcasts[0].targetId === "mB"
    && A.state.broadcasts[0].room === "room:uidA",
    "廣播帶 room 值、目標是同房訪客 B");
  const evt = A.state.broadcasts[0];
  ok(B.receive(evt) === true && B.char("mA").act
    && B.char("mA").act.kind === kind,
    "訪客 B（被害者）即時看到 " + label);
  ok(C.receive(evt) === false && !C.char("mA").act,
    "大廳的 C 收不到房內攻擊");
  A.step(1.2); B.step(1.2);
  await sleep(400);
  if (kind === "slap")
    ok(B.me.hurtT > 0 && B.me.atkFace === "dizzy",
      "B 在房內被巴暈眩");
  else if (kind === "kick")
    ok(B.me.hurtT > 0 && B.me.atkFace === "surprised" && !!B.me.hop,
      "B 在房內被踹飛出");
  else if (kind === "poop")
    ok(B.me.poopT > 0 && B.me.atkFace === "angry",
      "B 在房內被大便丟中");
  else if (kind === "throw")
    ok(B.me.grabbed && B.me.thrownBy === B.char("mA"),
      "B 在房內被抓起甩圈");
}

/* ---- s136 參觀他人房：訪客打房主、另一訪客旁觀 ---- */
console.log("個人房（參觀他人房）");
{
  const rooms = { mA: "room:uidB", mB: "room:uidB", mC: "room:uidB" };
  const A = makeClient("mA", POS, { mine: "room:uidB", rooms });
  const B = makeClient("mB", POS, { mine: "room:uidB", rooms });
  const C = makeClient("mC", POS, { mine: "room:uidB", rooms });
  /* 訪客 A 用 V 抓房主 B，訪客 C 旁觀 */
  ok(A.ctx.tryAttack("throw") === true, "訪客 A 在別人房按 V 判定成功");
  const evt = A.state.broadcasts[0];
  ok(evt.targetId === "mB" && evt.room === "room:uidB",
    "目標是房主 B、room 指向房主");
  ok(B.receive(evt) === true && B.me.grabbed, "房主 B 被抓起");
  ok(C.receive(evt) === true && C.char("mB").struggleT > 0
    && C.char("mA").act.kind === "throw",
    "同房訪客 C 看到抓甩與掙扎");
  /* 房主回打訪客（等 B 冷卻無關，B 直接出招） */
  B.me.grabbed = false; B.me.thrownBy = null;
  ok(B.ctx.tryAttack("slap", B.char("mA")) === true,
    "房主 B 右鍵指定回打訪客 A");
  const evt2 = B.state.broadcasts[0];
  ok(A.receive(evt2) === true && A.char("mB").act.kind === "slap",
    "訪客 A 收到房主的巴頭");
  await sleep(400);
  ok(A.me.hurtT > 0 && A.me.atkFace === "dizzy", "A 被巴暈眩");
}

/* ---- s136 不同場景打不到：別間房／大廳對房內 ---- */
console.log("不同場景隔離");
{
  /* A 在自己房、B 在 B 的房、C 在大廳：A 附近沒人 */
  const rooms = { mA: "room:uidA", mB: "room:uidB", mC: "hall" };
  const A = makeClient("mA", POS, { mine: "room:uidA", rooms });
  ok(A.ctx.tryAttack("slap") === false
    && A.state.broadcasts.length === 0,
    "A 獨處自己房：按鍵判定附近沒人、不廣播");
  ok(A.ctx.tryAttack("slap", A.char("mB")) === false
    && A.ctx.tryAttack("slap", A.char("mC")) === false,
    "右鍵指定別間房／大廳的人：擋掉");
  /* A 在大廳、B 在房內、C 在大廳：只打得到 C */
  const rooms2 = { mA: "hall", mB: "room:uidB", mC: "hall" };
  const A2 = makeClient("mA", POS, { mine: "hall", rooms: rooms2 });
  ok(A2.ctx.tryAttack("slap", A2.char("mB")) === false,
    "大廳右鍵指定房內的人：擋掉");
  ok(A2.ctx.tryAttack("slap") === true
    && A2.state.broadcasts[0].targetId === "mC",
    "大廳鍵盤攻擊跳過房內的人、打大廳的 C（大廳行為不變）");
  /* 房內攻擊廣播誤送到別間房的人：不播 */
  const rooms3 = { mA: "room:uidA", mB: "room:uidA", mC: "room:uidC" };
  const A3 = makeClient("mA", POS, { mine: "room:uidA", rooms: rooms3 });
  const C3 = makeClient("mC", POS, { mine: "room:uidC", rooms: rooms3 });
  A3.ctx.tryAttack("kick");
  ok(C3.receive(A3.state.broadcasts[0]) === false
    && !C3.char("mA").act, "別間房的 C 不播房內攻擊");
  /* 舊版大廳廣播（沒帶 room）送到房內：不播；
     送到大廳照播（版本過渡相容） */
  const legacy = { kind: "slap", targetId: "mB", from: "mA",
    atkId: "oldsess:room1", at: Date.now() };
  const BRoom = makeClient("mB", POS,
    { mine: "room:uidB", rooms: rooms2 });
  ok(BRoom.receive(legacy) === false && !BRoom.char("mA").act,
    "房內不誤收舊版大廳攻擊");
}

/* ---- s136 房內右鍵追打、追打中目標離房、接續出招 ---- */
console.log("個人房追打與接續");
{
  const rooms = { mA: "room:uidA", mB: "room:uidA", mC: "room:uidA" };
  const A = makeClient("mA", POS, { mine: "room:uidA", rooms });
  const B = makeClient("mB", POS, { mine: "room:uidA", rooms });
  /* 右鍵指定遠處訪客 C：追過去打 */
  A.char("mC").pos.x = 4; A.char("mC").pos.z = 4;
  ok(A.ctx.tryAttack("kick", A.char("mC")) === true
    && A.state.broadcasts.length === 0,
    "房內右鍵指定遠處的 C：先追打不廣播");
  A.me.pos.x = 3.4; A.me.pos.z = 3.4;
  A.step(.2);
  ok(A.state.broadcasts.length === 1
    && A.state.broadcasts[0].targetId === "mC",
    "追到後踹指定的人 C");
  /* 追打中目標離房回大廳：取消、不亂打別人 */
  const A2 = makeClient("mA", POS, { mine: "room:uidA", rooms });
  A2.char("mC").pos.x = 4; A2.char("mC").pos.z = 4;
  A2.ctx.tryAttack("slap", A2.char("mC"));
  A2.char("mC").roomValue = "hall"; A2.char("mC").inRoom = false;
  A2.step(.3);
  A2.me.pos.x = 3.4; A2.me.pos.z = 3.4; /* 就算走到他原位也不打 */
  A2.step(.5);
  ok(A2.state.broadcasts.length === 0,
    "追打中目標離房：取消追打、不廣播");
  /* 房內接續出招：Z 出招中先按 X，空下來自動接續 */
  const A3 = makeClient("mA", POS, { mine: "room:uidA", rooms });
  const B3 = makeClient("mB", POS, { mine: "room:uidA", rooms });
  A3.ctx.tryAttack("slap");
  ok(A3.ctx.tryAttack("kick") === true, "房內 Z 中先按 X 被記下");
  A3.step(1.2);
  ok(A3.state.broadcasts.length === 2
    && A3.state.broadcasts[1].kind === "kick"
    && A3.state.broadcasts[1].targetId === "mB",
    "空下來自動接續踹同房的 B");
  ok(B3.receive(A3.state.broadcasts[0]) === true
    && B3.receive(A3.state.broadcasts[1]) === true,
    "B 兩招都即時收到");
  void B;
}

/* ---- s136 app-net 原始碼守門：同場景過濾與 room 欄位 ---- */
console.log("app-net 原始碼守門");
{
  ok(NET_SRC.includes("const a=senderSameScene(p);"),
    "onAttack 改用 senderSameScene 同場景過濾");
  ok(!NET_SRC.includes("senderVisible"),
    "大廳限定的 senderVisible 已移除");
  ok(NET_SRC.includes("room:presenceRoomValue()}); },")
    && !NET_SRC.includes("if(!inPersonalRoom()&&evt)"),
    "sendAttackEvent 房內也送且帶 room 值");
  ok(/ROOM_PRIVATE_EVENTS=\{[^}]*attack:1[,}]/.test(NET_SRC),
    "attack 列入個人房隱私事件（獨處不外流）");
  ok(!SRC.includes("個人房裡先休息") && !SRC.includes("個人房裡沒有攻擊目標"),
    "app-actions 個人房攻擊禁令已移除");
}


/* ---- s143 抓取權威：hidden 被抓者舊 pos 不拉回原位 ----
   情境：A 抓 B，B 視窗縮小到工具列（hidden，rAF 凍結、
   位置計時器節流），B 送出的 pos 還是抓取前舊座標。
   抓取期間與放下等 ack 期間，A 不套用 B 的舊 pos，
   netPos 維持拖曳／放下位置；B 處理完 drop 帶 ackGrab
   送 pos 後才恢復。純判定函數抽自 app-net 真檔。 */
console.log("s143 抓取權威（hidden 被抓者舊 pos）");
{
  const m = NET_SRC.match(
    /\/\* s143 pure:start[\s\S]*?\*\/([\s\S]*?)\/\* s143 pure:end \*\//);
  ok(!!m, "app-net 有 s143 純判定段可抽測");
  const decide = new Function(
    (m ? m[1] : "") + ";return grabStalePosDecision;")();
  const t0 = 1000000;
  /* A 畫面中的 B：原位 (0,0)，被拖到滑鼠位置 (3,2) */
  const bInA = { pos: { x: 3, y: .55, z: 2 },
    netPos: { x: 0, y: 0, z: 0 },
    grabAuth: { id: "sessA:grab1", holderId: "mA",
      until: Infinity } };
  /* 抓取中 B hidden 心跳送舊原位 (0,0)、無 ack：忽略，
     netPos 改跟拖曳位置（onPos 同步），不跳回原位 */
  ok(decide(bInA.grabAuth, null, t0) === "ignore",
    "抓取中 hidden 被抓者舊 pos 被忽略");
  bInA.netPos = { x: bInA.pos.x, y: bInA.pos.y, z: bInA.pos.z };
  ok(bInA.netPos.x === 3 && bInA.netPos.z === 2,
    "netPos 維持滑鼠拖曳位置，不回原本位置");
  /* 放下：netPos 定在放下位置、進 4 秒等 ack 寬限；
     B 節流心跳又送舊原位，仍忽略，人站放下位置 */
  bInA.grabAuth.until = t0 + 4000;
  bInA.netPos = { x: 3, y: 0, z: 2 };
  ok(decide(bInA.grabAuth, null, t0 + 1000) === "ignore"
    && bInA.netPos.x === 3 && bInA.netPos.z === 2,
    "放下後寬限內舊 pos 不把人拉回原位");
  /* B 處理完 drop、pos 帶 ackGrab：恢復套用並清權威 */
  ok(decide(bInA.grabAuth, "sessA:grab1", t0 + 1200)
    === "accept-clear", "ackGrab 對上 grabId 後恢復套用 B 的 pos");
  /* 別的 grab 的 ack 不能解鎖 */
  ok(decide(bInA.grabAuth, "sessA:grab99", t0 + 1200)
    === "ignore", "不相干的 ack 不解除權威");
  /* 舊版 B 沒 ack：寬限過後自動恢復，不凍結位置 */
  ok(decide(bInA.grabAuth, null, t0 + 4001)
    === "accept-clear", "舊版無 ack 寬限過後自動恢復");
  ok(decide(null, null, t0) === "accept",
    "沒被抓的人 pos 照常套用");
  /* 原始碼接線守門 */
  ok(NET_SRC.includes("grabStalePosDecision(c.grabAuth,p.ackGrab"),
    "onPos 用權威判定決定是否套用寄件者 pos");
  ok(NET_SRC.includes("held.netPos={x:clampNum(p.grab.x"),
    "旁觀者以抓取者拖曳座標更新被抓者 netPos");
  ok(NET_SRC.includes("ackGrab:lastGrabAck")
    && NET_SRC.includes("grabId:held.grabAuth?held.grabAuth.id:null"),
    "pos 帶 ackGrab 與 grab 的 grabId");
  ok(NET_SRC.includes("if(p.grabId) lastGrabAck=p.grabId;")
    && /lastGrabAck=p\.grabId;[\s\S]{0,200}sendPos\(true\);/
      .test(NET_SRC),
    "被放下處理完立刻 ack＋強制送 pos（不等節流計時器）");
  ok(NET_SRC.includes('c.grabAuth.until=Date.now()+4000;')
    && NET_SRC.includes("c.netPos={x:c.pos.x,"),
    "drop 時 netPos 定在放下位置並進等 ack 寬限");
}

console.log("\n結果：" + pass + " 通過、" + fail + " 失敗");
process.exit(fail ? 1 : 0);
