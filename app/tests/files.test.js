// files.server.js against a fake Admin API + fake upload target: upload, retry as text, reuse, cleanup, index write.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCOPE_MESSAGE, cleanupFiles, filesTiming, uploadFile, writeStorefront } from "../services/files.server.js";

filesTiming.pollMs = 0;
const sweden = JSON.parse(readFileSync(new URL("./fixtures/sweden.json", import.meta.url)));
const SHOP = "gid://shopify/Shop/1";
const CDN = "https://cdn.shopify.com/s/files/1/0001/files/";

// opts: index (current metafield), refuse ("json" → Shopify refuses application/json), fail ("FAILED" status),
// denied (no write_files), pending (polls before READY), files (existing Compass files for the cleanup listing).
function fakeShop(opts = {}) {
  const calls = [], posts = [];
  let n = 0, metafield = opts.index ?? null;
  const created = new Map();
  const admin = {
    graphql: async (query, { variables } = {}) => {
      calls.push({ query, variables });
      const ok = (data) => ({ json: async () => ({ data }) });
      if (opts.denied && /stagedUploadsCreate|fileCreate|files\(|fileDelete/.test(query))
        return { json: async () => ({ errors: [{ message: "Access denied for stagedUploadsCreate field. Required access: `write_files` access scope." }] }) };
      if (query.includes("metafield(namespace")) return ok({ shop: { id: SHOP, metafield: metafield ? { jsonValue: metafield } : null } });
      if (query.includes("stagedUploadsCreate")) {
        const i = variables.i[0];
        if (opts.refuse === "json" && i.mimeType === "application/json") return ok({ stagedUploadsCreate: { stagedTargets: [], userErrors: [{ field: ["input"], message: "File type not supported" }] } });
        return ok({ stagedUploadsCreate: { stagedTargets: [{ url: "https://upload.test/", resourceUrl: `https://upload.test/tmp/${i.filename}`, parameters: [{ name: "key", value: `tmp/${i.filename}` }] }], userErrors: [] } });
      }
      if (query.includes("fileCreate")) {
        const f = variables.f[0];
        const id = `gid://shopify/GenericFile/${++n}`;
        created.set(id, { name: f.filename, polls: opts.pending ?? 1 });
        return ok({ fileCreate: { files: [{ id, fileStatus: "UPLOADED", url: null }], userErrors: [] } });
      }
      if (query.includes("node(id")) {
        const f = created.get(variables.id);
        if (opts.fail) return ok({ node: { fileStatus: "FAILED", url: null, fileErrors: [{ message: "Unsupported file" }] } });
        if (f.polls-- > 0) return ok({ node: { fileStatus: "PROCESSING", url: null, fileErrors: [] } });
        return ok({ node: { fileStatus: "READY", url: `${CDN}${f.name}?v=17`, fileErrors: [] } });
      }
      if (query.includes("metafieldsSet")) {
        metafield = JSON.parse(variables.m[0].value);
        return ok({ metafieldsSet: { userErrors: [] } });
      }
      if (query.includes("files(") && opts.listFails) return { json: async () => ({ errors: [{ message: "Internal error" }] }) };
      // the listing: opts.files + what this fake created (an hour old, READY ones with their url)
      if (query.includes("files(")) return ok({ files: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...(opts.files || []),
        ...[...created].map(([id, f]) => ({ id, createdAt: new Date(Date.now() - 3_600_000).toISOString(), url: opts.fail ? null : `${CDN}${f.name}?v=17` }))] } });
      if (query.includes("fileDelete")) {
        variables.ids.forEach((id) => created.delete(id));
        return ok({ fileDelete: { deletedFileIds: variables.ids, userErrors: [] } });
      }
      throw new Error("unexpected query " + query.slice(0, 60));
    },
  };
  const fetch = async (url, init) => {
    posts.push({ url, form: init.body });
    return { ok: !opts.storageDown, status: opts.storageDown ? 503 : 204 };
  };
  return { admin, fetch, calls, posts, index: () => metafield, ops: () => calls.map((c) => c.query.match(/(stagedUploadsCreate|fileCreate|node\(id|metafieldsSet|fileDelete|files\(|metafield\(namespace)/)?.[1]) };
}

const giftQuiz = { id: "giftsv", handle: "doftguide", definition: { name: "Doftguide", questions: [{ ref: "q", blocks: [] }], results: [] } };
const marketQuiz = { id: "sweden1", isDefault: true, marketId: "gid://shopify/Market/1", definition: sweden };

test("upload: staged target → multipart POST (parameters, then the file) → fileCreate FILE → poll until READY", async () => {
  const s = fakeShop({ pending: 2 });
  const out = await uploadFile(s.admin, { name: "compass-a-0123456789ab.json", body: '{"å":1}' }, s.fetch);
  assert.deepEqual(out, { src: `${CDN}compass-a-0123456789ab.json?v=17`, fileId: "gid://shopify/GenericFile/1" });
  const staged = s.calls[0].variables.i[0];
  assert.deepEqual(staged, { resource: "FILE", filename: "compass-a-0123456789ab.json", mimeType: "application/json", httpMethod: "POST", fileSize: "8" }, "size in UTF-8 bytes (7 characters)");
  const form = s.posts[0].form;
  assert.deepEqual([...form.keys()], ["key", "file"]);
  assert.equal(await form.get("file").text(), '{"å":1}');
  assert.deepEqual(s.calls[1].variables.f[0], { originalSource: "https://upload.test/tmp/compass-a-0123456789ab.json", contentType: "FILE", filename: "compass-a-0123456789ab.json" });
  assert.equal(s.ops().filter((o) => o === "node(id").length, 3);
});

test("Shopify refuses JSON → the same body once more as .txt / text/plain", async () => {
  const s = fakeShop({ refuse: "json" });
  const out = await uploadFile(s.admin, { name: "compass-a-0123456789ab.json", body: "{}" }, s.fetch);
  assert.equal(out.src, `${CDN}compass-a-0123456789ab.txt?v=17`);
  assert.equal(s.calls[1].variables.i[0].mimeType, "text/plain");
});

test("processing FAILED twice, storage down, timeout, missing scope: all throw", async () => {
  const failed = fakeShop({ fail: true });
  await assert.rejects(uploadFile(failed.admin, { name: "compass-a-0123456789ab.json", body: "{}" }, failed.fetch), /refused the quiz file.*Unsupported file/);
  assert.deepEqual(failed.calls.filter((c) => c.query.includes("fileDelete")).map((c) => c.variables.ids),
    [["gid://shopify/GenericFile/1"], ["gid://shopify/GenericFile/2"]], "each FAILED file (.json, then .txt) is deleted, the listing can't find it");
  const down = fakeShop({ storageDown: true });
  await assert.rejects(uploadFile(down.admin, { name: "compass-a-0123456789ab.json", body: "{}" }, down.fetch), /answered 503/);
  const slow = fakeShop({ pending: 1e9 });
  filesTiming.timeoutMs = 5;
  filesTiming.pollMs = 2;
  await assert.rejects(uploadFile(slow.admin, { name: "compass-a-0123456789ab.json", body: "{}" }, slow.fetch), /still processing/);
  filesTiming.timeoutMs = 30_000;
  filesTiming.pollMs = 0;
  const denied = fakeShop({ denied: true });
  await assert.rejects(uploadFile(denied.admin, { name: "compass-a-0123456789ab.json", body: "{}" }, denied.fetch), (e) => e.message === SCOPE_MESSAGE);
});

test("writeStorefront without a handle quiz: no Files call at all (works before write_files is granted)", async () => {
  const s = fakeShop({ denied: true });
  const out = await writeStorefront(s.admin, { quizzes: [marketQuiz], catalog: { collections: {}, products: {} } }, s.fetch);
  assert.deepEqual(s.ops(), ["metafield(namespace", "metafieldsSet"]);
  assert.equal(s.index().version, 2);
  assert.equal(s.index().quizzes.sweden1.questions.length, sweden.questions.length);
  assert.equal(out.uploaded, 0);
});

test("writeStorefront with a handle quiz: upload, index with the url, then nothing uploaded on an unchanged republish", async () => {
  const s = fakeShop();
  await writeStorefront(s.admin, { quizzes: [marketQuiz, giftQuiz], catalog: { collections: {}, products: {} } }, s.fetch);
  const link = s.index().links[0];
  assert.equal(link.handle, "doftguide");
  assert.match(link.src, /^https:\/\/cdn\.shopify\.com\/s\/files\/.*\/compass-giftsv-[0-9a-f]{12}\.json\?v=17$/);
  assert.equal(link.fileId, "gid://shopify/GenericFile/1");
  assert.ok(s.ops().indexOf("fileCreate") < s.ops().indexOf("metafieldsSet"), "upload before the index write");

  const again = await writeStorefront(s.admin, { quizzes: [marketQuiz, giftQuiz], catalog: { collections: {}, products: {} } }, s.fetch);
  assert.equal(again.uploaded, 0);
  assert.ok(!s.ops().slice(-4).includes("fileDelete"), "the file in use is never deleted");
});

test("failed upload: the index is not written, the storefront keeps the previous version", async () => {
  const s = fakeShop({ storageDown: true, index: { version: 1, quizzes: { sweden1: sweden } } });
  await assert.rejects(writeStorefront(s.admin, { quizzes: [marketQuiz, giftQuiz], catalog: { collections: {}, products: {} } }, s.fetch), /503/);
  assert.equal(s.index().version, 1);
  assert.ok(!s.ops().includes("metafieldsSet"));
});

test("changed quiz: new file, the previous one kept one more publish (open pages), older ones deleted after the index write", async () => {
  const s = fakeShop();
  const deletes = () => s.calls.filter((c) => c.query.includes("fileDelete")).map((c) => c.variables.ids);
  const pub = (q) => writeStorefront(s.admin, { quizzes: [q], catalog: { collections: {}, products: {} } }, s.fetch);
  await pub(giftQuiz);
  const v2 = { ...giftQuiz, definition: { ...giftQuiz.definition, name: "Ny" } };
  await pub(v2);
  assert.deepEqual(deletes(), [], "file 1 = previous generation, still served");
  await pub({ ...giftQuiz, definition: { ...giftQuiz.definition, name: "Ny 2" } });
  assert.deepEqual(deletes(), [["gid://shopify/GenericFile/1"]]);
  assert.ok(s.ops().lastIndexOf("metafieldsSet") < s.ops().lastIndexOf("fileDelete"));
  // rollback: no handle any more → no links at once; the last file goes one publish later
  await pub({ ...v2, handle: null });
  assert.equal(s.index().links, undefined);
  assert.deepEqual(deletes().at(-1), ["gid://shopify/GenericFile/2"]);
  // shortcut: with no file now or before, publish makes no Files call, so file 3 waits for the next publish with a handle quiz
  await pub({ ...v2, handle: null });
  assert.equal(deletes().length, 2);
  await pub(giftQuiz);
  assert.deepEqual(deletes().at(-1), ["gid://shopify/GenericFile/3"]);
});

test("cleanup: strays older than 10 minutes go, young strays and other files stay, errors never throw", async () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const s = fakeShop({
    files: [
      { id: "gid://shopify/GenericFile/10", createdAt: "2026-12-18T11:00:00Z", url: `${CDN}compass-abc123-0123456789ab_4f1d2c3b-aaaa.json?v=1` },
      { id: "gid://shopify/GenericFile/11", createdAt: "2026-12-18T11:58:00Z", url: `${CDN}compass-abc123-ba9876543210.json?v=1` },
      { id: "gid://shopify/GenericFile/12", createdAt: "2026-12-18T11:00:00Z", url: `${CDN}compass-logo.png?v=1` },
      { id: "gid://shopify/GenericFile/13", createdAt: "2026-12-18T11:00:00Z", url: `${CDN}compass-keep11-aaaaaaaaaaaa.txt?v=3` },
    ],
  });
  const index = { version: 2, quizzes: {}, links: [{ handle: "k", id: "keep11", src: `${CDN}compass-keep11-aaaaaaaaaaaa.txt?v=3`, hash: "aaaaaaaaaaaa" }] };
  assert.deepEqual(await cleanupFiles(s.admin, index, null, now), ["gid://shopify/GenericFile/10"]);
  // the listing fails after the index was written: publish still succeeds
  const f = fakeShop({ listFails: true });
  const err = console.error;
  console.error = () => {};
  try {
    const out = await writeStorefront(f.admin, { quizzes: [giftQuiz], catalog: {} }, f.fetch);
    assert.equal(out.uploaded, 1);
    assert.equal(f.index().links[0].id, "giftsv");
  } finally {
    console.error = err;
  }
});
