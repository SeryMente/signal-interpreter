import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("extension/action-router.js", "utf8");

function harness(initialTabs = [], customQuery) {
  let listener = null;
  let nextId = 500;
  const state = {
    tabs: [...initialTabs],
    created: [],
    updated: [],
    focusedWindows: [],
    imports: [],
    queryCount: 0
  };
  const chrome = {
    runtime: {
      getURL(path) { return "chrome-extension://signal-test/" + path; }
    },
    action: {
      onClicked: {
        addListener(fn) { listener = fn; }
      }
    },
    tabs: {
      async query(query) {
        state.queryCount += 1;
        assert.equal(Object.keys(query).length, 0);
        return customQuery ? customQuery(state) : state.tabs;
      },
      async create(options) {
        const tab = { id: nextId++, windowId: 1, active: true, url: options.url };
        state.created.push(options);
        state.tabs.push(tab);
        return tab;
      },
      async update(id, options) {
        state.updated.push({ id, options });
        const tab = state.tabs.find(item => item.id === id) || { id };
        Object.assign(tab, options);
        return tab;
      }
    },
    windows: {
      async update(id, options) {
        state.focusedWindows.push({ id, options });
        return { id, focused: true };
      }
    }
  };
  const context = {
    chrome,
    URL,
    Promise,
    Number,
    console: { error() {} },
    importScripts(path) { state.imports.push(path); }
  };
  vm.runInNewContext(source, context, { filename: "action-router.js" });
  assert.equal(typeof listener, "function", "action click listener must register");
  return { click: tab => listener(tab || {}), state };
}

const first = harness();
const opened = await first.click({ windowId: 1 });
assert.equal(first.state.imports.length, 1);
assert.equal(first.state.imports[0], "background.js");
assert.equal(first.state.created.length, 1);
assert.equal(first.state.created[0].url, "chrome-extension://signal-test/extension/ui/popup.html");
assert.equal(opened.id, 500);

const reused = await first.click({ windowId: 1 });
assert.equal(first.state.created.length, 1, "second click must not create a second dashboard tab");
assert.equal(first.state.updated[0].id, 500);
assert.equal(first.state.updated[0].options.active, true);
assert.equal(first.state.focusedWindows[0].id, 1);
assert.equal(first.state.focusedWindows[0].options.focused, true);
assert.equal(reused.id, 500);

const pending = harness([{ id: 77, windowId: 9, pendingUrl: "chrome-extension://signal-test/extension/ui/popup.html", active: false }]);
await pending.click({ windowId: 2 });
assert.equal(pending.state.created.length, 0, "a dashboard tab still loading must be reused");
assert.equal(pending.state.updated[0].id, 77);

let resolveQuery;
const concurrent = harness([], () => new Promise(resolve => { resolveQuery = resolve; }));
const one = concurrent.click({ windowId: 1 });
const two = concurrent.click({ windowId: 2 });
assert.equal(concurrent.state.queryCount, 1, "concurrent icon clicks share one open operation");
resolveQuery([]);
const [oneResult, twoResult] = await Promise.all([one, two]);
assert.equal(concurrent.state.created.length, 1);
assert.equal(oneResult.id, twoResult.id);

console.log("ACTION_ROUTER_TEST=PASS");
console.log("Existing worker import, create-once, focus/reuse, pending-tab reuse, concurrent-click lock=PASS");
