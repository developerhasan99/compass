import { useEffect, useRef, useState } from "react";
import { BlockStack, ButtonGroup, Button, InlineStack, Text } from "@shopify/polaris";
import engine from "../../../extensions/compass-theme/assets/compass-engine.js?raw";
import renderer from "../../../extensions/compass-theme/assets/compass.js?raw";
import css from "../../../extensions/compass-theme/assets/compass.css?raw";

const inline = (s) => String(s).replace(/<\/script/gi, "<\\/script");
const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

// The real storefront files in a sandboxed frame. Product data comes from the parent (Admin API),
// because /products/<handle>.js doesn't exist inside the admin. Cart calls are no-ops.
function page(def, catalog, ctx) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}</style><style>body{margin:0;font-family:system-ui,sans-serif}.again{display:block;padding:24px}</style></head><body>
<a class="again" href="#quiz">Open the quiz again</a>
<script type="application/json" id="compass-quiz">${json(def)}</script>
<script type="application/json" id="compass-catalog">${json(catalog)}</script>
<script>
window.CompassContext = ${json(ctx)};
(function () {
  var n = 0, wait = {};
  addEventListener("message", function (e) {
    var w = e.data && e.data.type === "compass-product" && wait[e.data.id];
    if (w && w.h === e.data.handle) { w.f(e.data.product); delete wait[e.data.id]; }
  });
  window.fetch = function (url) {
    var m = /products\\/([^/?]+)\\.js/.exec(String(url));
    if (!m) return Promise.resolve({ ok: true, json: function () { return Promise.resolve({}); } });
    var id = ++n;
    parent.postMessage({ type: "compass-product", id: id, handle: decodeURIComponent(m[1]) }, "*");
    return new Promise(function (resolve) {
      wait[id] = { h: decodeURIComponent(m[1]), f: function (p) { resolve({ ok: !!p, json: function () { return Promise.resolve(p); } }); } };
    });
  };
})();
</script>
<script>${inline(engine)}</script>
<script>${inline(renderer)}</script>
<script>window.Compass && window.Compass.open();</script>
</body></html>`;
}

export default function Preview({ def, catalog, startRef, answers, currency }) {
  const frame = useRef(null);
  const cache = useRef(new Map());
  const [html, setHtml] = useState("");
  const [phone, setPhone] = useState(false);

  // Rebuilt 300 ms after the last edit, opened at the question being edited.
  useEffect(() => {
    const t = setTimeout(() => {
      setHtml(page(def, catalog || {}, { quizId: "preview", preview: true, startRef, answers, locale: "en", currency, root: "/", endpoint: "about:blank" }));
    }, 300);
    return () => clearTimeout(t);
  }, [def, catalog, startRef, answers, currency]);

  useEffect(() => {
    const onMessage = async (e) => {
      if (e.source !== frame.current?.contentWindow || e.data?.type !== "compass-product") return;
      const { id, handle } = e.data;
      if (!cache.current.has(handle)) {
        cache.current.set(handle, fetch(`/app/preview-products?handle=${encodeURIComponent(handle)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
      }
      const product = await cache.current.get(handle);
      frame.current?.contentWindow?.postMessage({ type: "compass-product", id, handle, product }, "*");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <BlockStack gap="200">
      <InlineStack align="space-between" blockAlign="center">
        <Text as="h3" variant="headingSm">Preview</Text>
        <ButtonGroup variant="segmented">
          <Button pressed={!phone} onClick={() => setPhone(false)} size="slim">Desktop</Button>
          <Button pressed={phone} onClick={() => setPhone(true)} size="slim">Phone</Button>
        </ButtonGroup>
      </InlineStack>
      <div style={{ display: "flex", justifyContent: "center", background: "var(--p-color-bg-surface-secondary)", borderRadius: 12, padding: phone ? 12 : 0 }}>
        <iframe
          ref={frame}
          title="Quiz preview"
          srcDoc={html}
          sandbox="allow-scripts"
          style={{ width: phone ? 375 : "100%", height: 680, border: "1px solid var(--p-color-border)", borderRadius: 12, background: "#fff" }}
        />
      </div>
      <Text as="p" tone="subdued" variant="bodySm">Runs the same code as the storefront. Clicks here never count in analytics and nothing goes to the cart.</Text>
    </BlockStack>
  );
}
