// Storefront IO for publish(): the index metafield compass.quizzes and one Shopify file per quiz that needs one
// (plan in storefront.js). Files are served by Shopify's CDN, never by the app server, so a quiz opens when the app is down.
// Order: read the current index → upload new files → write the index → delete files neither this index nor the previous one points at.
// A failed upload throws before the index is written, so the storefront keeps the previous version.
import { gql } from "./gql.server.js";
import { INDEX_MAX, bytes, fillFiles, indexFiles, planStorefront } from "./storefront.js";

export const FILE_RE = /\/compass-[a-z0-9]+-[0-9a-f]{12}(_[0-9a-f-]+)?\.(json|txt)/;
export const filesTiming = { pollMs: 500, timeoutMs: 30_000, orphanMinutes: 10 };
export const SCOPE_MESSAGE = "Compass needs file access: open the app and approve the new permission";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (url) => String(url || "").split("?")[0];

// Shopify's "access denied" for the Files API → a message the admin can act on.
async function files(admin, query, variables) {
  try {
    return await gql(admin, query, variables);
  } catch (e) {
    if (/access denied|write_files|read_files|required access/i.test(e?.message || "")) throw new Error(SCOPE_MESSAGE);
    throw e;
  }
}

// A refusal Shopify gave for this file (type not accepted, processing failed): worth one retry as text/plain.
const refused = (message) => Object.assign(new Error(message), { refused: true });

async function uploadAs(admin, filename, body, mimeType, fetchImpl) {
  const staged = (await files(
    admin,
    `mutation($i:[StagedUploadInput!]!){ stagedUploadsCreate(input:$i){ stagedTargets{ url resourceUrl parameters{ name value } } userErrors{ field message } } }`,
    { i: [{ resource: "FILE", filename, mimeType, httpMethod: "POST", fileSize: String(bytes(body)) }] },
  )).stagedUploadsCreate;
  if (staged.userErrors?.length) throw refused(staged.userErrors[0].message);
  const target = staged.stagedTargets?.[0];
  if (!target?.url || !target.resourceUrl) throw new Error("Shopify gave no upload target for the quiz file");

  const form = new FormData();
  for (const p of target.parameters || []) form.append(p.name, p.value);
  form.append("file", new Blob([body], { type: mimeType }), filename);
  const res = await fetchImpl(target.url, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Shopify's file storage answered ${res.status} for ${filename}`);

  const created = (await files(
    admin,
    `mutation($f:[FileCreateInput!]!){ fileCreate(files:$f){ files{ id fileStatus ... on GenericFile { url } } userErrors{ field message code } } }`,
    { f: [{ originalSource: target.resourceUrl, contentType: "FILE", filename }] },
  )).fileCreate;
  if (created.userErrors?.length) throw refused(created.userErrors[0].message);
  const id = created.files?.[0]?.id;
  if (!id) throw new Error("Shopify created no file");

  // Files are processed asynchronously: wait until READY with a url.
  const until = Date.now() + filesTiming.timeoutMs;
  let f = created.files[0];
  for (;;) {
    if (f?.fileStatus === "READY" && f.url) return { src: f.url, fileId: id };
    if (f?.fileStatus === "FAILED") {
      // a FAILED file has no url, so the cleanup listing never finds it: delete it here
      await files(admin, "mutation($ids:[ID!]!){ fileDelete(fileIds:$ids){ deletedFileIds } }", { ids: [id] }).catch(() => {});
      throw refused((f.fileErrors || []).map((x) => x.message).join("; ") || `Shopify could not process ${filename}`);
    }
    if (Date.now() >= until) throw new Error(`Shopify is still processing ${filename}; publish again in a minute`);
    await sleep(filesTiming.pollMs);
    f = (await files(admin, `query($id:ID!){ node(id:$id){ ... on GenericFile { fileStatus url fileErrors{ message } } } }`, { id })).node;
  }
}

// file = { name, body } → { src, fileId }. JSON first; if Shopify refuses that type, the same body as .txt (the
// renderer parses the text either way).
export async function uploadFile(admin, file, fetchImpl = fetch) {
  try {
    return await uploadAs(admin, file.name, file.body, "application/json", fetchImpl);
  } catch (e) {
    if (!e.refused) throw e;
    try {
      return await uploadAs(admin, file.name.replace(/\.json$/, ".txt"), file.body, "text/plain", fetchImpl);
    } catch (e2) {
      throw new Error(`Shopify refused the quiz file ${file.name}: ${e.message}${e2.refused ? ` / ${e2.message}` : ""}`);
    }
  }
}

// Compass files in this shop's Files (name compass-<id>-<hash>…): { id, url, createdAt }.
// ponytail: 500 files, plenty for one file per quiz with a handle.
export async function listCompassFiles(admin) {
  const out = [];
  let after = null;
  for (let page = 0; page < 10; page++) {
    const d = await files(
      admin,
      `query($after:String){ files(first:50, after:$after, query:"filename:compass*"){ pageInfo{ hasNextPage endCursor } nodes{ id createdAt ... on GenericFile { url } } } }`,
      { after },
    );
    for (const n of d.files.nodes) if (n?.id && FILE_RE.test(bare(n.url))) out.push({ id: n.id, url: n.url, createdAt: n.createdAt });
    if (!d.files.pageInfo.hasNextPage) break;
    after = d.files.pageInfo.endCursor;
  }
  return out;
}

// Deletes Compass files neither the new index nor the previous one points at, once older than a few minutes: older
// generations and uploads whose publish failed. The previous generation stays until the next publish, so a page loaded
// before this publish still finds its file; young strays stay, they may belong to a publish running right now.
export async function cleanupFiles(admin, index, previous, now = Date.now()) {
  const keep = [...indexFiles(index).values(), ...indexFiles(previous).values()];
  const keepIds = new Set(keep.map((f) => f.fileId).filter(Boolean));
  const keepUrls = new Set(keep.map((f) => bare(f.src)));
  const kept = (id, url) => keepIds.has(id) || (url && keepUrls.has(bare(url)));
  const gone = new Set();
  const old = now - filesTiming.orphanMinutes * 60_000;
  for (const f of await listCompassFiles(admin)) if (!kept(f.id, f.url) && new Date(f.createdAt).getTime() < old) gone.add(f.id);
  if (!gone.size) return [];
  const d = await files(admin, `mutation($ids:[ID!]!){ fileDelete(fileIds:$ids){ deletedFileIds userErrors{ field message } } }`, { ids: [...gone] });
  if (d.fileDelete.userErrors?.length) console.error(`[compass] file cleanup: ${d.fileDelete.userErrors[0].message}`);
  return d.fileDelete.deletedFileIds || [];
}

// quizzes = [{ id, handle, marketId, isDefault, definition }] as the storefront runs them; catalog = resolveCatalog's.
export async function writeStorefront(admin, { quizzes, catalog }, fetchImpl = fetch) {
  const { shop } = await gql(admin, `{ shop { id metafield(namespace:"compass", key:"quizzes"){ jsonValue } } }`);
  const current = shop.metafield?.jsonValue ?? null;
  const plan = planStorefront({ quizzes, catalog, current });
  const uploads = plan.files.filter((f) => !f.src);
  for (const f of uploads) Object.assign(f, await uploadFile(admin, f, fetchImpl));
  const index = fillFiles(plan.index, plan.files);
  const json = JSON.stringify(index);
  if (bytes(json) > INDEX_MAX) throw new Error("Quizzes too large for the storefront index");
  const out = await gql(
    admin,
    `mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }`,
    { m: [{ ownerId: shop.id, namespace: "compass", key: "quizzes", type: "json", value: json }] },
  );
  const err = out.metafieldsSet.userErrors[0];
  if (err) throw new Error(err.message);
  // No Files call at all unless a quiz has a file now or had one before (publishing works without write_files).
  // shortcut: after the last handle is cleared, its file stays until the next publish with a handle quiz; fine for one file.
  if (plan.files.length || indexFiles(current).size)
    await cleanupFiles(admin, index, current).catch((e) => console.error(`[compass] file cleanup failed: ${e.message}`));
  return { index, bytes: bytes(json), files: plan.files.length, uploaded: uploads.length };
}
