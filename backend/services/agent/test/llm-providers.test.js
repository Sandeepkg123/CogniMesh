import test from "node:test"
import assert from "node:assert/strict"
import { GEMINI_DEFAULT_BASE_URL, modelFor, modelsFor, resolveProviders, timeoutFor } from "../utils/llmProviders.js"

const OMNI = { OMNIROUTER_API_KEY: "omni-key", OMNIROUTER_BASE_URL: "https://omni.example/v1" }
const GEMINI = { GEMINI_API_KEY: "gem-key" }
const names = (list) => list.map((p) => p.name)

test("auto prefers OmniRouter and falls back to Gemini", () => {
    assert.deepEqual(names(resolveProviders({ ...OMNI, ...GEMINI })), ["omnirouter", "gemini"])
})

test("auto uses Gemini alone when OmniRouter is not configured", () => {
    const [gemini, ...rest] = resolveProviders(GEMINI)
    assert.equal(gemini.name, "gemini")
    assert.equal(gemini.baseURL, GEMINI_DEFAULT_BASE_URL)
    assert.equal(rest.length, 0)
})

test("GOOGLE_API_KEY works as the Gemini key", () => {
    assert.equal(resolveProviders({ GOOGLE_API_KEY: "g" })[0].apiKey, "g")
})

test("LLM_PROVIDER=gemini makes Gemini primary with OmniRouter fallback", () => {
    assert.deepEqual(
        names(resolveProviders({ ...OMNI, ...GEMINI, LLM_PROVIDER: "gemini" })),
        ["gemini", "omnirouter"]
    )
})

test("LLM_FALLBACK=false disables the fallback", () => {
    assert.deepEqual(names(resolveProviders({ ...OMNI, ...GEMINI, LLM_FALLBACK: "false" })), ["omnirouter"])
})

test("errors clearly when the chosen provider is missing", () => {
    assert.throws(() => resolveProviders({}), /No LLM provider configured/)
    assert.throws(() => resolveProviders({ ...GEMINI, LLM_PROVIDER: "omnirouter" }), /OMNIROUTER_API_KEY/)
    assert.throws(() => resolveProviders({ ...GEMINI, LLM_PROVIDER: "openai" }), /LLM_PROVIDER must be/)
})

test("each provider reads its own model variables", () => {
    const env = { OMNIROUTER_CHAT_MODEL: "omni-chat", GEMINI_CHAT_MODEL: "gemini-x" }
    assert.equal(modelFor("omnirouter", "chat", env), "omni-chat")
    assert.equal(modelFor("gemini", "chat", env), "gemini-x")
    assert.equal(modelFor("gemini", "router", {}), "gemini-3.5-flash-lite")
    assert.equal(modelFor("omnirouter", "coding", {}), "antigravity/claude-sonnet-4-6")
})

test("search and pdf-rag inherit chat and pdf models", () => {
    const env = { GEMINI_CHAT_MODEL: "c", GEMINI_PDF_MODEL: "p" }
    assert.equal(modelFor("gemini", "search", env), "c")
    assert.equal(modelFor("gemini", "pdf-rag", env), "p")
    assert.equal(modelFor("gemini", "imageAnalyzer", { GEMINI_VISION_MODEL: "v" }), "v")
})

test("model variables accept a comma-separated fallback list", () => {
    const env = { GEMINI_CODING_MODEL: " a , b,,a, c " }
    assert.deepEqual(modelsFor("gemini", "coding", env), ["a", "b", "c"])
    assert.equal(modelFor("gemini", "coding", env), "a")
})

test("Gemini defaults chain several working models and skip gemini-flash-latest", () => {
    const chat = modelsFor("gemini", "chat", {})
    assert.ok(chat.length >= 2)
    assert.ok(!chat.includes("gemini-flash-latest"))
})

test("timeouts default to 60s, with more time for coding", () => {
    assert.equal(timeoutFor("chat", {}), 60000)
    assert.equal(timeoutFor("coding", {}), 180000)
    assert.equal(timeoutFor("chat", { LLM_TIMEOUT_MS: "20000" }), 20000)
})
