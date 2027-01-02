import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

// The server modules run here without Next: its imports are replaced, "@/" and missing extensions are resolved.
const stubs = {
  "server-only": "",
  "next/headers": `export const headers = async () => new Headers(globalThis.browser.headers);
    export const cookies = async () => ({ get: (name) => globalThis.browser.cookies[name] && { value: globalThis.browser.cookies[name] } });`,
  "next/server": "export const NextResponse = Response;",
};
registerHooks({
  resolve(name, context, next) {
    if (name in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[name]), shortCircuit: true };
    if (name.startsWith("@/")) return next(new URL(`../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name, context);
  },
});
process.env.HUB_URL = "https://hub.test";
process.env.HUB_ADMIN_KEY = "service";

const admin = await import("../app/api/hub/admin/[...path]/route.ts");
const avatar = await import("../app/api/avatar/[username]/route.ts");

/** Requests that left the site, as "METHOD url bearer". */
let sent;
let answers;
beforeEach(() => {
  sent = [];
  answers = {};
  globalThis.browser = { headers: {}, cookies: { hubkey: "mine" } };
  globalThis.fetch = async (url, init = {}) => {
    const bearer = new Headers(init.headers).get("authorization")?.slice(7) ?? "-";
    sent.push(`${init.method ?? "GET"} ${url} ${bearer}`);
    const answer = answers[url];
    if (!answer) throw new TypeError("fetch failed");
    return answer();
  };
});

const ACCESS = "https://hub.test/hub/access";
const KEYS = "https://hub.test/hub/admin/keys";
const json = (body, status = 200) => () => Response.json(body, { status });
const create = () =>
  admin.POST(new Request("https://site.test/api/hub/admin/keys", { method: "POST", body: '{"name":"Laptop","telegram":""}' }), {
    params: Promise.resolve({ path: ["keys"] }),
  });
const photo = (username) => avatar.GET(new Request("https://site.test"), { params: Promise.resolve({ username }) });

test("an admin call checks access without the usage report", async () => {
  answers = { [ACCESS]: json({ admin: true }), [KEYS]: json({ name: "Laptop", key: "new" }, 201) };
  const res = await create();
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { name: "Laptop", key: "new" });
  assert.deepEqual(sent, [`GET ${ACCESS} mine`, `POST ${KEYS} service`]);
});

test("without a confirmed admin key nothing reaches the admin API", async () => {
  const refusals = [
    json({ admin: false }),
    json({ admin: "true" }),
    json({}),
    json({ error: "unknown or revoked key" }, 401),
    json({ admin: true }, 503),
    () => new Response("<html>"),
    undefined,
  ];
  for (const answer of refusals) {
    sent = [];
    answers = { [ACCESS]: answer, [KEYS]: json({}, 201) };
    assert.equal((await create()).status, 401);
    assert.deepEqual(sent, [`GET ${ACCESS} mine`]);
  }
  sent = [];
  browser.cookies = {};
  assert.equal((await create()).status, 401);
  assert.deepEqual(sent, []);
});

test("avatars are served only for usernames of hub keys", async () => {
  const known = (name) => `https://hub.test/hub/admin/telegram/${name}`;
  answers = {
    [known("Some_User")]: json({ known: true }),
    [known("stranger")]: json({ known: false }),
    [known("oldhub")]: json({ error: "not found" }, 404),
    "https://t.me/Some_User": () => new Response('<meta property="og:image" content="https://cdn.test/a.jpg">'),
    "https://cdn.test/a.jpg": () => new Response("photo", { headers: { "content-type": "image/jpeg" } }),
  };
  const res = await photo("Some_User");
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "photo");
  assert.deepEqual(sent, [`GET ${known("Some_User")} service`, "GET https://t.me/Some_User -", "GET https://cdn.test/a.jpg -"]);
  for (const name of ["stranger", "oldhub", "offline"]) {
    sent = [];
    assert.equal((await photo(name)).status, 404);
    assert.deepEqual(sent, [`GET ${known(name)} service`]);
  }
  sent = [];
  for (const name of ["a/b?c", "keys/../x", "", "abc"]) assert.equal((await photo(name)).status, 404);
  assert.deepEqual(sent, []);
});
