import { resolveSearchImages } from "./resolveSearchImages.js"

const CACHE_TTL_MS = 30 * 60 * 1000
const MAX_CACHE_ENTRIES = 200
const DEFAULT_TIMEOUT_MS = 9000
const DEFAULT_IMAGE_LIMIT = 6
const DEFAULT_MAX_CANDIDATES = 8

const defaultCache = new Map()

// Heuristic gate: plain Chat only pays for an image search when the question is
// about something visual. Explicit image-generation requests stay with Vision.
const IMAGE_GENERATION = /\b(?:generate|create|draw|render|make|design)\b[\s\S]{0,80}\b(?:image|images|picture|pictures|photo|photos|art|artwork|logo|poster|wallpaper|illustration|drawing)\b/i
const CREATIVE_GENERATION = /\b(?:draw|sketch|illustrate|paint)\b/i
const EXPLICIT_VISUAL = /\b(?:image|images|picture|pictures|photo|photos|pic|pics|wallpaper|wallpapers|poster|posters|logo|logos|look like|looks like|appearance)\b/i
const NON_VISUAL_TASK = /\b(?:code|coding|program|programming|function|functions|algorithm|algorithms|debug|error|errors|exception|regex|api|apis|json|sql|database|databases|math|equation|equations|integral|derivative|calculate|calculation|solve|poem|poetry|essay|story|stories|article|articles|report|reports|summary|summarize|translate|translation|grammar|syntax|bug|bugs|compile|deploy|refactor|component|components|ppt|powerpoint|presentation|presentations|slide|slides|pdf|website|websites|documentation|query|schema|server|backend|frontend|tutorial|tutorials|song|songs|lyrics|letter|letters|email|emails|joke|jokes)\b/i
const VISUAL_ENTITY = /\b(?:person|people|celebrity|actor|actress|singer|musician|band|athlete|player|cricketer|footballer|sport|sports|team|movie|film|series|character|animal|animals|bird|wildlife|snake|dog|cat|tiger|lion|panda|place|city|country|island|landmark|monument|building|temple|mosque|church|stadium|car|bike|motorcycle|phone|smartphone|laptop|gadget|product|fashion|outfit|dress|jersey|food|dish|recipe|cake|pasta|flower|tree|mountain|beach|river|ocean|sunset|space|planet|star|statue|map|flag|news|logo|wallpaper|poster|painting|artwork|art|diagram|chart|graph|meme|president|prime minister|ceo|founder|leader|king|queen|scientist|artist|writer|author)s?\b/i
const TECHNICAL_TOPIC = /\b(?:react|vue|angular|javascript|typescript|node|nodejs|python|java|docker|kubernetes|api|json|sql|database|server|backend|frontend|component|components|function|functions|code|coding|program|programming|algorithm|regex|syntax|bug|error|exception|compile|deploy|refactor|library|framework|package|module|repository|git|github|npm|terminal|command|cli|linux|windows|macos)\b/i
const WHO_IS = /\bwho (?:is|was|are)\b/i

const PROPER_NOUN_STOPWORDS = new Set([
    "i", "a", "an", "the", "this", "that", "these", "those",
    "what", "who", "when", "where", "why", "how", "which",
    "is", "are", "was", "were", "do", "does", "did",
    "can", "could", "should", "would", "will", "please",
    "tell", "explain", "write", "make", "show", "give",
    "find", "latest", "best", "top", "new", "my", "your",
    "our", "their", "his", "her", "its", "and", "or", "but",
    "for", "with", "about", "from", "in", "on", "at", "to",
    "of", "as", "by", "using", "need", "want", "know", "like"
])

function normalizePrompt(prompt) {
    return String(prompt ?? "").trim().toLowerCase().replace(/\s+/g, " ")
}

function hasProperNoun(prompt) {
    const tokens = prompt.match(/[A-Za-z][A-Za-z0-9'’-]*/g) || []

    return tokens.some((token, index) => {
        if (token.length < 2) return false
        if (!/^[A-Z]|[a-z][A-Z]/.test(token)) return false

        const isSentenceStart = index === 0 &&
            !/[a-z][A-Z]/.test(token) &&
            !/^[A-Z]{2,}$/.test(token)

        if (isSentenceStart) return false
        return !PROPER_NOUN_STOPWORDS.has(token.toLowerCase())
    })
}

export function shouldFetchChatImages(prompt) {
    const text = String(prompt ?? "").trim()
    if (!text || text.length > 1200) return false
    if (IMAGE_GENERATION.test(text)) return false
    if (CREATIVE_GENERATION.test(text)) return false
    if (NON_VISUAL_TASK.test(text)) return false
    if (EXPLICIT_VISUAL.test(text)) return true
    if (VISUAL_ENTITY.test(text)) return true
    if (TECHNICAL_TOPIC.test(text)) return false
    if (WHO_IS.test(text)) return true
    if (hasProperNoun(text)) return true
    return false
}

export function shouldFetchChatImagesForState(state = {}) {
    if (state.searchResults) return false
    if (Array.isArray(state.images) && state.images.length > 0) return false
    return shouldFetchChatImages(state.prompt)
}

function readCache(cache, key, cacheTtlMs) {
    if (!(cache instanceof Map) || cacheTtlMs <= 0) return { found: false, value: null }

    const entry = cache.get(key)
    if (!entry) return { found: false, value: null }

    if (entry.expiresAt <= Date.now()) {
        cache.delete(key)
        return { found: false, value: null }
    }

    return { found: true, value: entry.value }
}

function writeCache(cache, key, value, cacheTtlMs) {
    if (!(cache instanceof Map) || cacheTtlMs <= 0) return

    cache.set(key, { value, expiresAt: Date.now() + cacheTtlMs })

    if (cache.size > MAX_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value
        if (oldestKey !== undefined) cache.delete(oldestKey)
    }
}

function withTimeout(promise, timeoutMs) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve([]), timeoutMs)

        promise.then(
            (value) => {
                clearTimeout(timer)
                resolve(value)
            },
            (error) => {
                clearTimeout(timer)
                reject(error)
            }
        )
    })
}

async function getDefaultSearchTool() {
    const { searchTool } = await import("../config/tavily.js")
    return searchTool
}

export function clearChatImageCache(cache = defaultCache) {
    cache.clear()
}

// Fetch images once, then reuse the resolved URLs for repeated prompts. The
// caller runs this concurrently with the LLM and treats an empty result as a
// normal no-images response.
export async function fetchChatImages(prompt, options = {}) {
    const text = String(prompt ?? "").trim()
    if (!text) return []

    const cacheKey = normalizePrompt(text)
    const cache = options.cache === undefined ? defaultCache : options.cache
    const cacheTtlMs = options.cacheTtlMs === undefined
        ? CACHE_TTL_MS
        : Math.max(0, Number(options.cacheTtlMs) || 0)
    const cached = readCache(cache, cacheKey, cacheTtlMs)

    if (cached.found) return cached.value

    const timeoutMs = Math.max(100, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS)
    const imageLimit = Math.max(1, Math.min(10, Number(options.limit) || DEFAULT_IMAGE_LIMIT))
    const resolveImages = options.resolveImages || resolveSearchImages

    const work = (async () => {
        const tool = options.searchTool || await getDefaultSearchTool()
        const results = await tool.invoke({ query: text })
        const candidates = Array.isArray(results?.images) ? results.images : []

        return resolveImages(candidates, {
            limit: imageLimit,
            maxCandidates: DEFAULT_MAX_CANDIDATES,
            concurrency: 3,
            timeoutMs: Math.min(5000, timeoutMs),
            ...options.resolveOptions
        })
    })()

    let images = []

    try {
        const resolved = await withTimeout(work, timeoutMs)
        images = Array.isArray(resolved) ? resolved : []
    } catch {
        images = []
    }

    images = images
        .filter((image) => typeof image === "string")
        .slice(0, imageLimit)

    if (images.length > 0) {
        writeCache(cache, cacheKey, images, cacheTtlMs)
    }

    return images
}
