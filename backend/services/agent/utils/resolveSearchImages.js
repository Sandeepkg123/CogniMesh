import { lookup as defaultLookup } from "node:dns/promises"
import net from "node:net"

const USER_AGENT = "CogniMeshImageResolver/1.0 (+https://cognimesh.me)"
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000
const DEFAULT_MAX_CANDIDATES = 12
const DEFAULT_MAX_HTML_BYTES = 512 * 1024
const MAX_CACHE_ENTRIES = 500
const MAX_IMAGE_URL_LENGTH = 2000

const defaultCache = new Map()

function parseHttpUrl(rawUrl) {
    if (typeof rawUrl !== "string") return null

    try {
        const url = new URL(rawUrl)
        if (url.protocol !== "http:" && url.protocol !== "https:") return null
        if (url.username || url.password) return null
        return url
    } catch {
        return null
    }
}

function isPrivateIpv4(address) {
    const parts = address.split(".").map((part) => Number(part))
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
        return true
    }

    const [a, b, c] = parts

    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 0 && c === 0) ||
        (a === 192 && b === 0 && c === 2) ||
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19)) ||
        (a === 198 && b === 51 && c === 100) ||
        (a === 203 && b === 0 && c === 113) ||
        a >= 224
    )
}

function isPrivateIpv6(address) {
    const normalized = address.toLowerCase().split("%")[0]

    if (normalized === "::" || normalized === "::1") return true
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true
    if (/^fe[89abcdef]/.test(normalized)) return true
    if (normalized.startsWith("ff")) return true
    if (normalized.startsWith("2001:db8:")) return true

    const mappedIpv4 = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mappedIpv4) return isPrivateIpv4(mappedIpv4[1])

    const mappedIpv4Hex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    if (mappedIpv4Hex) {
        const high = Number.parseInt(mappedIpv4Hex[1], 16)
        const low = Number.parseInt(mappedIpv4Hex[2], 16)
        return isPrivateIpv4([
            high >> 8,
            high & 255,
            low >> 8,
            low & 255
        ].join("."))
    }

    return false
}

function isPrivateIp(address) {
    if (!net.isIP(address)) return false

    return net.isIPv4(address)
        ? isPrivateIpv4(address)
        : isPrivateIpv6(address)
}

function isBlockedHostname(hostname) {
    const normalized = hostname.toLowerCase().replace(/\.$/, "")

    return (
        normalized === "localhost" ||
        normalized.endsWith(".localhost") ||
        normalized.endsWith(".local") ||
        normalized.endsWith(".internal") ||
        normalized.endsWith(".home.arpa") ||
        !normalized.includes(".")
    )
}

async function assertPublicHost(url, lookupImpl) {
    const hostname = url.hostname.replace(/^\[|\]$/g, "")

    if (net.isIP(hostname)) {
        if (isPrivateIp(hostname)) throw new Error("blocked private address")
        return
    }

    if (isBlockedHostname(hostname)) {
        throw new Error("blocked hostname")
    }

    const addresses = await lookupImpl(hostname, { all: true, verbatim: true })

    if (!Array.isArray(addresses) || addresses.length === 0) {
        throw new Error("hostname did not resolve")
    }

    if (addresses.some((entry) => isPrivateIp(entry.address))) {
        throw new Error("blocked private address")
    }
}

async function cancelBody(response) {
    try {
        await response.body?.cancel?.()
    } catch {
        // Ignore body cancellation errors; the response is being discarded.
    }
}

async function safeFetch(rawUrl, options) {
    let currentUrl = parseHttpUrl(rawUrl)
    if (!currentUrl) return null

    const {
        fetchImpl,
        lookupImpl,
        timeoutMs,
        maxRedirects
    } = options

    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
        await assertPublicHost(currentUrl, lookupImpl)

        let response

        try {
            response = await fetchImpl(currentUrl.href, {
                method: "GET",
                redirect: "manual",
                headers: {
                    accept: "image/*,text/html;q=0.9,*/*;q=0.1",
                    "accept-language": "en-US,en;q=0.9",
                    "user-agent": USER_AGENT
                },
                signal: AbortSignal.timeout(timeoutMs)
            })
        } catch {
            return null
        }

        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get("location")
            await cancelBody(response)

            if (!location) return null

            try {
                currentUrl = new URL(location, currentUrl)
            } catch {
                return null
            }

            if (!parseHttpUrl(currentUrl.href)) return null
            continue
        }

        if (!response.ok) {
            await cancelBody(response)
            return null
        }

        return { response, url: currentUrl.href }
    }

    return null
}

async function readBodyLimited(response, maxBytes) {
    if (!response.body) {
        const text = await response.text()
        return text.slice(0, maxBytes)
    }

    const reader = response.body.getReader()
    const chunks = []
    let total = 0

    try {
        while (total < maxBytes) {
            const { done, value } = await reader.read()
            if (done) break
            if (!value?.length) continue

            const remaining = maxBytes - total
            const chunk = value.length > remaining ? value.subarray(0, remaining) : value
            chunks.push(Buffer.from(chunk))
            total += chunk.length

            if (chunk.length < value.length) break
        }
    } finally {
        try {
            await reader.cancel()
        } catch {
            // Ignore cancellation errors after a partial read.
        }
    }

    return Buffer.concat(chunks).toString("utf8")
}

function decodeHtmlEntities(value) {
    return value
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, "\"")
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&#x([0-9a-f]+);/gi, (match, code) => {
            const codePoint = Number.parseInt(code, 16)
            return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
                ? String.fromCodePoint(codePoint)
                : match
        })
        .replace(/&#(\d+);/g, (match, code) => {
            const codePoint = Number.parseInt(code, 10)
            return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
                ? String.fromCodePoint(codePoint)
                : match
        })
}

function extractMetaImage(html, pageUrl) {
    const metaTags = html.match(/<meta\b[^>]*>/gi) || []
    const candidates = []

    for (const tag of metaTags) {
        const attributes = {}
        const attributePattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
        let match

        while ((match = attributePattern.exec(tag)) !== null) {
            attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ""
        }

        const key = (attributes.property || attributes.name || "").toLowerCase()
        const content = attributes.content

        if (!content) continue

        if (
            key === "og:image" ||
            key === "og:image:secure_url" ||
            key === "twitter:image" ||
            key === "twitter:image:src"
        ) {
            candidates.push(decodeHtmlEntities(content))
        }
    }

    for (const candidate of candidates) {
        try {
            const imageUrl = new URL(candidate, pageUrl)
            const parsed = parseHttpUrl(imageUrl.href)
            if (parsed) return parsed.href
        } catch {
            // Try the next metadata candidate.
        }
    }

    return null
}

async function inspectUrl(url, options) {
    const fetched = await safeFetch(url, options)
    if (!fetched) return null

    const contentType = (fetched.response.headers.get("content-type") || "").toLowerCase()

    if (contentType.startsWith("image/")) {
        await cancelBody(fetched.response)
        return { type: "image", url: fetched.url }
    }

    if (contentType.includes("text/html") || contentType.includes("application/xhtml+xml")) {
        try {
            const html = await readBodyLimited(fetched.response, options.maxHtmlBytes)
            return { type: "html", url: fetched.url, html }
        } catch {
            return null
        }
    }

    await cancelBody(fetched.response)
    return null
}

async function resolveCandidate(candidate, options) {
    const inspected = await inspectUrl(candidate, options)
    if (!inspected) return null
    if (inspected.type === "image") return inspected.url
    if (inspected.type !== "html") return null

    const imageUrl = extractMetaImage(inspected.html, inspected.url)
    if (!imageUrl) return null

    const image = await inspectUrl(imageUrl, options)
    return image?.type === "image" ? image.url : null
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

export function clearSearchImageCache(cache = defaultCache) {
    cache.clear()
}

export async function resolveSearchImages(candidates, options = {}) {
    const limit = Math.max(0, Math.min(10, Number(options.limit) || 6))
    if (limit === 0 || !Array.isArray(candidates)) return []

    const maxCandidates = Math.max(limit, Number(options.maxCandidates) || DEFAULT_MAX_CANDIDATES)
    const concurrency = Math.max(1, Math.min(6, Number(options.concurrency) || 4))
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 5000)
    const maxHtmlBytes = Math.max(16 * 1024, Number(options.maxHtmlBytes) || DEFAULT_MAX_HTML_BYTES)
    const maxRedirects = Math.max(0, Math.min(5, Number(options.maxRedirects) || 3))
    const cacheTtlMs = options.cacheTtlMs === undefined
        ? DEFAULT_CACHE_TTL_MS
        : Math.max(0, Number(options.cacheTtlMs) || 0)
    const cache = options.cache === undefined ? defaultCache : options.cache
    const fetchImpl = options.fetchImpl || globalThis.fetch
    const lookupImpl = options.lookupImpl || defaultLookup

    if (typeof fetchImpl !== "function" || typeof lookupImpl !== "function") return []

    const seen = new Set()
    const selected = []

    for (const candidate of candidates) {
        const rawUrl = typeof candidate === "string"
            ? candidate.trim()
            : typeof candidate?.url === "string"
                ? candidate.url.trim()
                : ""

        if (!rawUrl || seen.has(rawUrl)) continue

        const parsed = parseHttpUrl(rawUrl)
        if (!parsed || parsed.href.length > MAX_IMAGE_URL_LENGTH) continue

        seen.add(rawUrl)
        selected.push(parsed.href)

        if (selected.length >= maxCandidates) break
    }

    if (selected.length === 0) return []

    const results = new Array(selected.length)
    let nextIndex = 0

    const worker = async () => {
        while (nextIndex < selected.length) {
            const index = nextIndex
            nextIndex += 1
            const candidate = selected[index]
            const cached = readCache(cache, candidate, cacheTtlMs)

            if (cached.found) {
                results[index] = cached.value
                continue
            }

            let resolved = null

            try {
                resolved = await resolveCandidate(candidate, {
                    fetchImpl,
                    lookupImpl,
                    timeoutMs,
                    maxRedirects,
                    maxHtmlBytes
                })
            } catch {
                resolved = null
            }

            if (resolved && resolved.length > MAX_IMAGE_URL_LENGTH) {
                resolved = null
            }

            writeCache(cache, candidate, resolved, cacheTtlMs)
            results[index] = resolved
        }
    }

    const workerCount = Math.min(concurrency, selected.length)
    await Promise.all(Array.from({ length: workerCount }, () => worker()))

    const unique = []
    const seenResolved = new Set()

    for (const result of results) {
        if (!result || seenResolved.has(result)) continue

        seenResolved.add(result)
        unique.push(result)

        if (unique.length >= limit) break
    }

    return unique
}
