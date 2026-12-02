import test from "node:test"
import assert from "node:assert/strict"
import { buildPreviewDocument } from "../src/components/artifact/artifact-utils.js"

test("buildPreviewDocument replaces companion references with inline assets", () => {
  const files = [
    {
      name: "index.html",
      content: [
        "<!doctype html><html><head>",
        '<link rel="stylesheet" href="./style.css">',
        "</head><body><div id=\"app\"></div>",
        '<script src="script.js"></script>',
        "</body></html>"
      ].join("")
    },
    {
      name: "style.css",
      content: "body{background:linear-gradient(#000,#111)}"
    },
    {
      name: "script.js",
      content: "document.getElementById('app').textContent = 'ok'"
    }
  ]

  const document = buildPreviewDocument(files)

  assert.doesNotMatch(document, /href=["']\.?\/?style\.css/)
  assert.doesNotMatch(document, /src=["']\.?\/?script\.js/)
  assert.match(document, /<style>body\{background:linear-gradient\(#000,#111\)\}<\/style>/)
  assert.match(document, /<script>document\.getElementById\('app'\)\.textContent = 'ok'<\/script>/)
})
