import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, claudeBalance, combine, left, localDate, midnights, monday, pct, until } from "../components/quotas.ts";

test("one weekly pool weighted by plan, distinct people and spend", () => {
  const day = "2026-12-17";
  const bar = (account, share) => ({ day, account, share, estimated: false, returned: 0,
    people: [{ id: 2, name: "A", color: null, share, cost: 5 }] });
  const a = { monday: "2026-12-14", previous: true, bars: [bar("a", .3), bar("b", .15), bar("google", .7)] };
  const x = combine(a, new Map([["a", 2/3], ["b", 1/3]]), day);
  assert.equal(pct(x.share), "25%");
  assert.equal(x.cost, 10);
  assert.equal(x.people.length, 1);
  assert.equal(pct(x.people[0].share), "25%");
  assert.equal(combine(a, new Map([["b",1]]), day).share, .15);
  assert.equal(combine(a, new Map([["unknown",1]]), day).share, null);
});

test("incomplete, exhausted and expired limits", () => {
  const w = {window: "7d", reset: 100, status: "allowed", updated_at: 20, utilization: 1.02};
  assert.equal(left(w, 45), 0);
  assert.equal(left(w, 100), null);
  assert.equal(left(undefined, 20), null);
  assert.equal(left({...w, utilization: 0}, 25), 1);
  assert.equal(pct(.99997), ">99,9%");
  assert.equal(pct(.0002, true), "<0,1%");
  assert.equal(pct(.032, true), "≈3,2%");
  assert.equal(pct(1/7), "14,3%");
});

test("device timezone across midnight and daylight saving", () => {
  process.env.TZ = "America/Los_Angeles";
  const ts = Date.parse("2026-03-09T01:00Z")/1000;
  assert.equal(monday(localDate(ts)), "2026-03-02");
  const spring = midnights("2026-03-02"), fall = midnights("2026-10-26");
  assert.equal(spring[7]-spring[6], 23*3600);
  assert.equal(fall[7]-fall[6], 25*3600);
  process.env.TZ = "Asia/Kathmandu";
  assert.equal(midnights("2026-03-09")[0], Date.parse("2026-03-08T18:15Z")/1000);
  assert.equal(monday(localDate(ts)), "2026-03-09");
  assert.equal(addDays("2026-12-28", 7), "2027-01-04");
  assert.equal(until(ts+7200,ts), "через 2 ч");
});

test("combined balance is capacity-weighted, and unavailable with a missing window", () => {
  const a = { provider: "claude", status: "quota", weight: 10, estimated: true, limits: [{ window: "7d", utilization: 1 }] };
  const b = { provider: "claude", status: "ok", weight: 5, limits: [{ window: "7d", utilization: .59, reset: 100 }] };
  assert.equal(claudeBalance([a,b], 20), "≈13,7%");
  assert.equal(claudeBalance([a,b], 110), null);
  assert.equal(claudeBalance([a,{ ...b, weight: null }], 20), null);
});

test("do not turn missing quota estimates into zero-cost days or invented Pro weights", async () => {
  const { series } = await import("../components/quotas.ts");
  const people = [{id:1,cost:12,share:.3}];
  const activity = { bars: [
    {account:"A",day:"today",people,returned:0,share:.3}, {account:"B",day:"today",people,returned:0,share:null}
  ], resets:[] };
  const group=[{provider:"claude",status:"quota",id:"A",weight:10,limits:[]},{provider:"claude",status:"ok",id:"B",weight:5,limits:[]}];
  const chart = series(group, "", false, activity, ["today"]);
  assert.equal(chart.days[0].share,null);
  assert.equal(chart.days[0].cost,24);
  assert.equal(chart.partial,true);
  group[1].weight=null;
  activity.bars[1].share=.6;
  assert.equal(series(group, "", false, activity, ["today"]).days[0].share,null);
  assert.equal(series(group, "B", false, activity, ["today"]).days[0].share,.6);
  assert.equal(series(group, "", true, activity, ["today"]).total,24);
});

test("blocked accounts and unlinked spend cannot dilute the active Claude pool", async () => {
  const { series } = await import("../components/quotas.ts");
  const group = [
    {provider:"claude",id:"A",weight:10,status:"banned",limits:[]},
    {provider:"claude",id:"B",weight:5,status:"ok",limits:[]}
  ];
  const bar = account => ({account,day:"d",returned:0,people:[{id:1,cost:12,share:.3}],share:.3});
  const activity = { resets:[], bars:[bar("B")] };
  assert.equal(series(group,"",false,activity,["d"]).total,.3);
  activity.bars.push({...bar("claude-history"), share:0, people:[]});
  assert.equal(series(group,"",false,activity,["d"]).partial,false);
  activity.bars.push(bar("A"),bar("claude-history"));
  const chart = series(group,"",false,activity,["d"]);
  assert.equal(chart.total,.3);
  assert.equal(chart.partial,true);
  assert.equal(series(group,"",true,activity,["d"]).total,36);
  assert.equal(series(group,"A",false,activity,["d"]).total,.3);
});

test("the historical pool survives new tiers and temporary provider errors", async () => {
  const { series } = await import("../components/quotas.ts");
  const group = [
    {provider:"claude",id:"A",weight:10,status:"ok",limits:[]},
    {provider:"claude",id:"B",weight:5,status:"error",limits:[]}
  ];
  const activity = { resets:[], bars:[{account:"B",day:"d",returned:0,people:[],share:.6}] };
  assert.equal(pct(series(group,"",false,activity,["d"]).total),"20%");
  activity.claude_pool = [{id:"B",weight:5,plan:"Max"}];
  assert.equal(pct(series(group,"",false,activity,["d"]).total),"60%");
  assert.equal(claudeBalance(group,1),null);
});

test("Google quotas are independent and API spend can be aggregated", async () => {
  const { series } = await import("../components/quotas.ts");
  const google = [{id:"antigravity", provider:"antigravity", limits:[], google_claude:[]}];
  const a = { resets:[], bars:["antigravity", "antigravity-claude"].map((account,i) =>
    ({account,day:"d",returned:0,people:[{id:1,cost:1+i,share:.2}],share:.2})) };
  assert.equal(series(google,"",true,a,["d"]).total,3);
  assert.equal(series(google,"both",false,a,["d"]).total,.2);
  assert.equal(series(google,"antigravity-claude",true,a,["d"]).total,2);
});

test("small changes in reset timestamps do not create an extra marker", async () => {
  const { series } = await import("../components/quotas.ts");
  const a = [{id:"codex", provider:"codex", limits:[{window:"7d",reset:1781512205}]}];
  const activity = { resets:[{account:"codex",ts:1781512200}], bars:[] };
  assert.equal(series(a,"",false,activity,[]).resets.length,1);
});

test("incomplete days also mark the week, with no invented historical tariff", async () => {
  const { series, usageLabel } = await import("../components/quotas.ts");
  const google = [{id:"antigravity", provider:"antigravity", limits:[]}];
  const bar = {account:"antigravity",day:"d",returned:0,people:[{id:1,cost:12,share:.064}],share:.064,partial:true};
  const chart = series(google,"",false,{resets:[],bars:[bar]},["d"]);
  assert.equal(usageLabel(chart.total,chart.partial),"≥6,4%");
  assert.equal(chart.days[0].partial,true);
  assert.equal(usageLabel(.0001,true),">0%");
  const archive = {resets:[],claude_pool:[],bars:[{...bar,account:"claude-history"}]};
  const old = series([{id:"a",provider:"claude",limits:[]}],"",false,archive,["d"]);
  assert.equal(old.unknown,true);
  assert.deepEqual(old.notes,["Неизвестен тариф архивного аккаунта"]);
});

test("the first Claude reading belongs to the week, never to the first user or day", async () => {
  const { series } = await import("../components/quotas.ts");
  const a = [{id:"a",provider:"claude",limits:[]}];
  const bar = {account:"a",day:"d",returned:0,people:[],share:null,baseline:.09};
  const chart = series(a,"",false,{resets:[],bars:[bar]},["d"]);
  assert.equal(chart.total,.09);
  assert.equal(chart.unknown,false);
  assert.equal(chart.days[0].share,null);
  assert.deepEqual(chart.notes,["9% без разбивки по дням"]);
  const later = { ...bar, baseline:.01, share:.60, people:[{id:1,cost:12,share:.60}] };
  const data = {resets:[],bars:[later]};
  assert.equal(series(a,"",false,data,["d"]).total,.61);
  assert.equal(series(a,"",true,data,["d"]).total,12);
});

test("weekly pace only uses a fresh active Claude week", async () => {
  const { weeklyPace } = await import("../components/quotas.ts");
  const now = 2000000;
  const w = {window:"7d",updated_at:now,reset:now+302400,utilization:.47};
  const a = {provider:"claude",status:"ok",limits:[w]};
  assert.deepEqual(weeklyPace(a,now),{elapsed:.5,onTrack:true});
  assert.equal(weeklyPace({...a,limits:[{...w,utilization:.71}]},now).onTrack,false);
  for (const status of ["auth","billing","denied","banned","quota"]) {
    assert.equal(weeklyPace({...a,status},now),null);
  }
  for (const patch of [{reset:now},{reset:null},{utilization:null},{updated_at:now-3601}]) {
    assert.equal(weeklyPace({...a,limits:[{...w,...patch}]},now),null);
  }
});

test("inaccessible subscriptions add no spendable quota", () => {
  const ok = {provider:"claude",status:"ok",weight:5,limits:[{window:"7d",utilization:.2}]};
  for (const status of ["billing","denied","banned"]) {
    assert.equal(claudeBalance([ok,ok,{...ok,status,limits:[]}],20),"80%");
  }
});

test("hiding a banned account removes its selector but keeps historical totals", async () => {
  const { series } = await import("../components/quotas.ts");
  const accounts = ["ok","ok","banned"].map((status,i) => ({provider:"claude",status,id:String(i),weight:5,limits:[]}));
  const activity = {resets:[],bars:[{day:"d",account:"2",share:.3,returned:0,people:[{id:1,cost:12,share:.3}]}]};
  const chart = series(accounts,"2",true,activity,["d"],true);
  assert.equal(chart.selected,"");
  assert.equal(chart.choices.some(([id]) => id === "2"),false);
  assert.equal(chart.total,12);
});

test("hiding the second account keeps the first selected and removes hidden reset markers", async () => {
  const { series } = await import("../components/quotas.ts");
  const accounts = ["ok","banned"].map((status,i) => ({provider:"claude",status,id:String(i),name:status,weight:5,limits:[]}));
  const activity = {
    resets: [{account:"1",ts:1781512200}], claude_pool: accounts,
    bars: [5,20].map((cost,i) => ({day:"d",account:String(i),share:.2,returned:0,people:[{id:1,cost,share:.2}]})),
  };
  const selected = series(accounts,"0",true,activity,["d"],true);
  assert.equal(selected.selected,"0");
  assert.equal(selected.total,5);
  const all = series(accounts,"",true,activity,["d"],true);
  assert.equal(all.total,25);
  assert.deepEqual(all.resets,[]);
  assert.equal(series(accounts,"",true,activity,["d"]).resets.length,1);
});

test("archived cards leave active capacity and reset markers while past costs remain", async () => {
  const { series } = await import("../components/quotas.ts");
  const base = {provider:"claude",status:"ok",weight:5,limits:[{window:"7d",utilization:.2}]};
  const cards = [{...base,id:"a"}, {...base,id:"b"}, {...base,id:"c",status:"auth",archived:true}];
  const activity = {
    resets: [{account:"c",ts:1781512200}],
    bars: cards.map(({id}) => ({day:"d",account:id,share:.2,returned:0,people:[{id:1,cost:8,share:.2}]})),
  };
  assert.equal(claudeBalance(cards,20),"80%");
  const current = series(cards,"c",true,activity,["d"]);
  assert.equal(current.selected,"");
  assert.equal(current.choices.some(([id]) => id === "c"),false);
  assert.deepEqual(current.resets,[]);
  assert.equal(current.total,24);
  const old = series(cards,"",false,{...activity,claude_pool:cards},["d"]);
  assert.equal(pct(old.total),"20%");
});
