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
    // Google's moving aliases, so the defaults keep working as models are
    // retired. Pin exact ids with GEMINI_*_MODEL if you need stable output.
    gemini: {
        chat: "gemini-flash-latest",
        router: "gemini-flash-lite-latest",
        intent: "gemini-flash-lite-latest",
        coding: "gemini-flash-latest",
        pdf: "gemini-flash-latest",
        ppt: "gemini-flash-latest",
        image: "gemini-flash-latest",
        imageAnalyzer: "gemini-flash-latest"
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

export function modelFor(provider, role, env = process.env) {
    const key = ROLES.includes(role) ? role : "chat"
    const prefix = ENV_PREFIX[provider]
    const own = clean(env[`${prefix}_${ENV_SUFFIX[key]}_MODEL`])
    if (own) return own

    const parent = INHERITS[key]
    if (parent) return modelFor(provider, parent, env)

    return DEFAULT_MODELS[provider][key] || DEFAULT_MODELS[provider].chat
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
