const frame = document.getElementById("preview-frame")
const empty = document.getElementById("empty")
const emptyMessage = document.getElementById("empty-message")

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
  const padding = (4 - (base64.length % 4)) % 4
  const binary = atob(base64 + "=".repeat(padding))
  const bytes = Uint8Array.from(binary, (character) =>
    character.charCodeAt(0)
  )

  return new TextDecoder().decode(bytes)
}

function renderFromHash() {
  const encoded = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : ""

  if (!encoded) {
    frame.hidden = true
    frame.removeAttribute("srcdoc")
    empty.hidden = false
    emptyMessage.textContent = "Generate an artifact, then open its preview again."
    return
  }

  try {
    frame.srcdoc = decodeBase64Url(encoded)
    frame.hidden = false
    empty.hidden = true
  } catch {
    frame.hidden = true
    frame.removeAttribute("srcdoc")
    empty.hidden = false
    emptyMessage.textContent = "The generated preview could not be decoded."
  }
}

window.addEventListener("hashchange", renderFromHash)
renderFromHash()
