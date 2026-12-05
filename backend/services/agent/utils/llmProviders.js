// Pure provider/model resolution for the LLM clients (no network imports, so
// it can be unit tested). Two OpenAI-compatible providers are supported:
//
//   omnirouter  OMNIROUTER_BASE_URL + OMNIROUTER_API_KEY, OMNIROUTER_*_MODEL
//   gemini      Google's OpenAI-compatible endpoint, GEMINI_API_KEY (or
//               GOOGLE_API_KEY), GEMINI_*_MODEL
//
// LLM_PROVIDER picks the primary: "omnirouter", "gemini" or "auto" (default:
// OmniRouter when it is configured, otherwise Gemini). When both are
// configured and LLM_FALLBACK is not "false", the other one is used as a
// fallback if a call to the primary fails.

export const GEMINI_DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"

export const ROLES = [
    "chat",
    "search",
    "router",
    "intent",
    "coding",
    "pdf",
    "pdf-rag",
    "ppt",
    "image",
    "imageAnalyzer"
]

const ENV_SUFFIX = {
    chat: "CHAT",
    search: "SEARCH",
    router: "ROUTER",
    intent: "INTENT",
    coding: "CODING",
    pdf: "PDF",
    "pdf-rag": "PDF_RAG",
    ppt: "PPT",
    image: "VISION",
    imageAnalyzer: "VISION"
}

// Roles that fall back to another role's model variable when unset.
const INHERITS = {
    search: "chat",
    "pdf-rag": "pdf"
}

const DEFAULT_MODELS = {
    omnirouter: {
        chat: "antigravity/gemini-3.5-flash-lite",
        router: "antigravity/gemini-3.1-flash-lite",
        intent: "antigravity/gemini-3.1-flash-lite",
        coding: "antigravity/claude-sonnet-4-6",
        pdf: "antigravity/gemini-3.8-flash-high",
        ppt: "antigravity/gemini-3.8-flash-high",
        image: "antigravity/gemini-3.8-flash-high",
        imageAnalyzer: "antigravity/gemini-3.8-flash-high"
    },
    // Models that answered on a free-tier key (2026-12). Each entry is a
    // fallback chain: the next model is tried if one fails or times out.
    // gemini-flash-latest is left out because it hung for >60s in testing.
    gemini: {
        chat: "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview",
        router: "gemini-3.5-flash-lite,gemini-flash-lite-latest",
        intent: "gemini-3.5-flash-lite,gemini-flash-lite-latest",
        coding: "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview",
        pdf: "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview",
        ppt: "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview",
        image: "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview",
        imageAnalyzer: "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview"
    }
}

const ENV_PREFIX = { omnirouter: "OMNIROUTER", gemini: "GEMINI" }

const clean = (value) => String(value ?? "").trim()

export function providerConfig(name, env = process.env) {
    if (name === "omnirouter") {
        const apiKey = clean(env.OMNIROUTER_API_KEY)
        const baseURL = clean(env.OMNIROUTER_BASE_URL)
        return { name, apiKey, baseURL, configured: Boolean(apiKey && baseURL) }
    }

    if (name === "gemini") {
        const apiKey = clean(env.GEMINI_API_KEY) || clean(env.GOOGLE_API_KEY)
        const baseURL = clean(env.GEMINI_BASE_URL) || GEMINI_DEFAULT_BASE_URL
        return { name, apiKey, baseURL, configured: Boolean(apiKey) }
    }

    throw new Error(`unknown LLM provider "${name}"`)
}

function rawModels(provider, role, env) {
    const key = ROLES.includes(role) ? role : "chat"
    const prefix = ENV_PREFIX[provider]
    const own = clean(env[`${prefix}_${ENV_SUFFIX[key]}_MODEL`])
    if (own) return own

    const parent = INHERITS[key]
    if (parent) return rawModels(provider, parent, env)

    return DEFAULT_MODELS[provider][key] || DEFAULT_MODELS[provider].chat
}

// A model variable may hold a comma-separated list; the first model is used
// and the rest are tried in order when it fails.
export function modelsFor(provider, role, env = process.env) {
    return [...new Set(rawModels(provider, role, env).split(",").map(clean).filter(Boolean))]
}

export function modelFor(provider, role, env = process.env) {
    return modelsFor(provider, role, env)[0]
}

const DEFAULT_TIMEOUT_MS = 60000
const CODING_TIMEOUT_MS = 180000

// Per-call timeout, so a hung model fails over instead of blocking the user.
export function timeoutFor(role, env = process.env) {
    const configured = Number(env.LLM_TIMEOUT_MS)
    const base = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_TIMEOUT_MS
    return role === "coding" ? Math.max(base, CODING_TIMEOUT_MS) : base
}

// Returns the ordered provider list: [primary] or [primary, fallback].
export function resolveProviders(env = process.env) {
    const requested = clean(env.LLM_PROVIDER).toLowerCase() || "auto"
    const omni = providerConfig("omnirouter", env)
    const gemini = providerConfig("gemini", env)

    let primary
    if (requested === "omnirouter") primary = omni
    else if (requested === "gemini") primary = gemini
    else if (requested === "auto") primary = omni.configured ? omni : gemini
    else throw new Error(`LLM_PROVIDER must be "omnirouter", "gemini" or "auto", got "${requested}"`)

    if (!primary.configured) {
        throw new Error(
            primary.name === "gemini"
                ? "No LLM provider configured. Set GEMINI_API_KEY (or OMNIROUTER_API_KEY and OMNIROUTER_BASE_URL) in backend/services/agent/.env"
                : "LLM_PROVIDER=omnirouter but OMNIROUTER_API_KEY or OMNIROUTER_BASE_URL is missing in backend/services/agent/.env"
        )
    }

    const secondary = primary.name === "omnirouter" ? gemini : omni
    const useFallback = clean(env.LLM_FALLBACK).toLowerCase() !== "false" && secondary.configured

    return useFallback ? [primary, secondary] : [primary]
}
