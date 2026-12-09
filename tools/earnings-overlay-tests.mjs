import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";

const root = new URL("../", import.meta.url).pathname.replaceAll("%20", " ");
const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const content = read("../extension/content.js");
const background = read("../extension/background.js");
const manifest = JSON.parse(read("../manifest.json"));

assert.equal(manifest.version, "0.10.64");
assert.match(content, /location\.pathname\.match\(\/\^\\\/call\\/);
assert.match(content, /signal-interpreter-earnings-overlay/);
assert.match(content, /var routeCallId = currentCallId\(\);[\s\S]*?if \(!routeCallId\)/);
assert.match(content, /overlayPeriod = "today"/);
assert.match(content, /data-period="today"/);
assert.match(content, /data-period="currentMonth"/);
assert.match(content, /data-period="previousMonth"/);
assert.match(content, /data-period="year"/);
assert.match(content, /EFFECTIF_EARNINGS_CHART/);
assert.match(content, /renderCurrentMonthChart\(container\)/);
assert.match(content, /renderYearChart\(container\)/);
assert.match(content, /polyline class=\"trend\"/);
assert.match(content, /income-bar/);
assert.match(content, /minute-bar/);
assert.match(content, /callStatsForPeriod\(overlayPeriod\)/);
assert.match(content, /Completadas/);
assert.match(content, /No terminadas/);
assert.match(content, /Perdidas/);
assert.match(content, /data-currency="MXN"/);
assert.match(content, /data-currency="USD"/);
assert.match(content, /EFFECTIF_EARNINGS_RANGE/);
assert.match(content, /effectifCallEarnings/);
assert.match(content, /activeCallEarnings && activeCallEarnings\.callId === state\.callId/);
assert.match(content, /reconcileOverlayDateRollover\(\)/);
assert.match(content, /EFFECTIF_REFRESH_EXCHANGE_RATE/);
assert.match(content, /totalUsd = baseUsd \+ \(activePeriod \? liveUsd : 0\)/);
assert.match(content, /setInterval\(renderOverlay, 100\)/);

const historicalFn = background.match(/async function syncOfficialEarningsRangeUnsafe\(period\)\{[\s\S]*?\n  \}\n  function syncOfficialPlatformData/);
assert(historicalFn, "syncOfficialEarningsRangeUnsafe no encontrado");
assert.doesNotMatch(historicalFn[0], /tabs\.(create|update|reload)\(/);
assert.doesNotMatch(historicalFn[0], /windows\.create\(/);
assert.match(historicalFn[0], /readOfficialStatsViaTrpc\(targetTab\.id,range\.startIso,range\.endIso\)/);
assert.match(background, /async function readOfficialStatsViaTrpc\(tabId, startIso, endIso\)/);
assert.match(background, /dateSince:start\.toISOString\(\),dateTill:end\.toISOString\(\)/);
assert.match(background, /syncOfficialEarningsRange\("currentMonth"\)/);
assert.match(background, /refreshExchangeRate\("call-start"\)/);
assert.match(background, /period === "previousMonth"/);
assert.match(background, /period === "currentMonth"/);
assert.match(background, /var earningsSyncQueue = Promise\.resolve\(\)/);
assert.match(background, /function enqueueEarningsSync\(operation, task\)/);
assert.match(background, /function syncOfficialPlatformData\(\)\{\s*return enqueueEarningsSync\("official-today"/);
assert.match(background, /function syncOfficialEarningsRange\(period\)\{\s*return enqueueEarningsSync/);
assert.match(background, /effectifCallEarnings/);
assert.match(background, /CALL_EARNINGS_BASELINE_CAPTURED/);
assert.match(background, /baselines:\s*\{\s*today:\s*baseline\("today"\),\s*currentMonth:\s*baseline\("currentMonth"\)/);
assert.match(background, /baselines:Object\.assign\(\{today:null,currentMonth:null\},callEarnings\.baselines\|\|\{\}\)/);
assert.match(background, /reconcileOfficialEarningsAfterCall\(callId\)/);
assert.match(background, /CALL_END_EARNINGS_SYNC_ERROR/);
assert.match(background, /chrome\.storage\.local\.remove\(\["effectifCallEarnings"\]\)/);
assert.match(background, /enqueueEarningsSync\("platform-snapshot:"/);
assert.match(background, /refreshExchangeRate\(message\.reason \|\| "manual"\)/);
assert.match(background, /function dailyRange\(date\)/);
assert.match(background, /23, 59, 59, 999/);
assert.match(background, /function monthlyRange\(year, month\)/);
assert.match(background, /day <= now\.getDate\(\)/);
assert.match(background, /month < 12/);
assert.match(background, /syncEarningsChart\(period\)/);
assert.match(background, /source: "fetchInterpreterLogs"/);
assert.match(background, /successfulCompletion = source === "rating-route"/);
assert.match(background, /state\.unfinishedCalls/);
assert.match(background, /endSignal === "rating-stars-confirmed"/);
// OBS-003/05: only a positive dated official notice counts as a missed call.
// R54 separately executes the exact monitor, including duplicate rejection.
// Validate the existing presentation contract, not a new statistics denominator.
const missed=read("../extension/missed-call-observation.js");
assert.match(missed,/Object\.values\(s\.notices\)\.filter\(x=>x\.confirmed\)/);
assert.match(missed,/st\.missedCalls=records\.length/);
assert.match(background,/state\.totalCalls\s*=\s*Number\(state\.totalCalls\s*\|\|\s*0\)\s*\+\s*1;/);
assert.match(background,/record\("INCOMING_ATTEMPT_UNCONFIRMED", missed/);
assert.doesNotMatch(background,/state\.missedCalls\s*=\s*Number\(state\.missedCalls\s*\|\|\s*0\)\s*\+\s*1/);
function extract(name){
  const begin=content.indexOf("  function "+name+"("),end=content.indexOf("\n  function ",begin+5);
  assert(begin>=0&&end>begin,name);return content.slice(begin,end);
}
class FixtureDate extends Date{
  constructor(...args){super(...(args.length?args:["2026-12-08T12:00:00"]));}
  static now(){return new FixtureDate().getTime();}
}
const ctx={Date:FixtureDate,state:{
 completedCalls:[{startedAt:"2026-12-08T10:00:00"},{endedAt:"2026-12-07T10:00:00"}],
 unfinishedCalls:[{endedAt:"2026-12-08T10:30:00"}],
 missedCallRecords:[{official:true,platformDay:"2026-12-08"},{official:true,platformDay:"2026-12-07"},{official:true,platformDay:"2026-11-30"},{official:false,platformDay:"2026-12-08"},{official:true,platformDay:null,detectedAt:"2026-12-08T11:00:00"}],
 callId:"synthetic",callStartedAt:"2026-12-08T11:30:00",totalCalls:77
}};
vm.createContext(ctx);
vm.runInContext(extract("localDay")+"\n"+extract("overlayCallInPeriod")+"\n"+extract("callStatsForPeriod"),ctx);
for(const [period,want] of [["today",[1,1,1,1,4]],["currentMonth",[2,1,2,1,6]],["previousMonth",[0,0,1,0,1]],["year",[2,1,3,1,7]]]){
 const x=ctx.callStatsForPeriod(period);
 assert.deepEqual([x.completed,x.unfinished,x.missed,x.active,x.total],want,period);
}
assert.equal(ctx.state.totalCalls,77);
assert.equal(ctx.state.missedCallRecords.length,5);
assert.match(content, /scheduleRatingCompletionConfirmation/);
assert.match(content, /rating-stars-visible/);
assert.match(content, /rating-stars-timeout/);

const chartStart = background.indexOf("async function syncEarningsChart(period)");
const chartEnd = background.indexOf("function mirrorEarningBaseline", chartStart);
assert(chartStart >= 0 && chartEnd > chartStart, "syncEarningsChart no encontrado");
const chartFn = background.slice(chartStart, chartEnd);
assert.doesNotMatch(chartFn, /tabs\.(create|update|reload)\(/);
assert.doesNotMatch(chartFn, /windows\.create\(/);

const syncFn = background.match(/async function syncOfficialPlatformDataUnsafe\(\)\{[\s\S]*?\n  \}\n  async function syncOfficialEarningsRangeUnsafe/);
assert(syncFn, "syncOfficialPlatformData no encontrado");
assert.doesNotMatch(syncFn[0], /tabs\.(create|update|reload)\(/);
assert.doesNotMatch(syncFn[0], /windows\.create\(/);

console.log("EARNINGS OVERLAY TESTS: PASS");
console.log("Manifest:", manifest.version);
console.log("Call route gating, live earnings, period controls, currency controls, date-ranged silent tRPC and no-navigation policy verified.");