import crypto from "node:crypto"
import redis from "../../../shared/redis/redis.js"
import {
    cleanupExpiredPdfCollections,
    deletePdfCollectionsByPrefix
} from "./vectorDb.js"

const META_PREFIX = "rag:conv:"
const TTL_ZSET = "rag:ttl"
const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60
const DEFAULT_CLEANUP_INTERVAL_MS = 5 * 60 * 1000
const CLEANUP_BATCH_SIZE = 100

const metaKey = (conversationId) => `${META_PREFIX}${conversationId}`

export function ragTtlMs() {
    const seconds = Number(process.env.RAG_COLLECTION_TTL_SECONDS)
    return (Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_TTL_SECONDS) * 1000
}

function cleanupIntervalMs() {
    const configured = Number(process.env.RAG_CLEANUP_INTERVAL_MS)
    return Number.isFinite(configured) && configured > 0
        ? Math.max(10000, configured)
        : DEFAULT_CLEANUP_INTERVAL_MS
}

export function ragCollectionPrefix(conversationId) {
    return `pdf-conv-${conversationId}-`
}

export function ragCollectionName(conversationId) {
    return `${ragCollectionPrefix(conversationId)}${Date.now()}-${crypto.randomUUID()}`
}

export async function saveRagConversation({
    conversationId,
    userId,
    collectionName,
    fileName
}) {
    const now = Date.now()
    const expiresAt = now + ragTtlMs()
    const seconds = Math.max(1, Math.ceil((expiresAt - now) / 1000))
    const payload = {
        conversationId,
        userId: String(userId),
        collectionName,
        fileName: fileName || "document.pdf",
        createdAt: now,
        updatedAt: now,
        expiresAt
    }

    await redis.set(metaKey(conversationId), JSON.stringify(payload), "EX", seconds)
    await redis.zadd(TTL_ZSET, expiresAt, conversationId)

    return payload
}

export async function getRagConversation(conversationId) {
    const raw = await redis.get(metaKey(conversationId))

    if (!raw) return null

    try {
        return JSON.parse(raw)
    } catch (error) {
        console.error("rag metadata parse error", error.message)
        await redis.del(metaKey(conversationId))
        await redis.zrem(TTL_ZSET, conversationId)
        return null
    }
}

export async function touchRagConversation(conversationId) {
    const meta = await getRagConversation(conversationId)

    if (!meta) return null

    const now = Date.now()
    const expiresAt = now + ragTtlMs()
    const seconds = Math.max(1, Math.ceil((expiresAt - now) / 1000))

    meta.updatedAt = now
    meta.expiresAt = expiresAt

    await redis.set(metaKey(conversationId), JSON.stringify(meta), "EX", seconds)
    await redis.zadd(TTL_ZSET, expiresAt, conversationId)

    return meta
}

export async function deleteRagConversation(conversationId) {
    const meta = await getRagConversation(conversationId).catch((error) => {
        console.error("rag metadata lookup failed during delete", error.message)
        return null
    })

    // The conversation id is part of every collection name, so the prefix scan
    // removes all versions (including old ones left by a replaced upload).
    await deletePdfCollectionsByPrefix(ragCollectionPrefix(conversationId))

    await redis.del(metaKey(conversationId))
    await redis.zrem(TTL_ZSET, conversationId)

    return Boolean(meta)
}

async function getActiveRagCollectionNames() {
    const names = new Set()
    let cursor = "0"

    do {
        const [nextCursor, keys] = await redis.scan(
            cursor,
            "MATCH",
            `${META_PREFIX}*`,
            "COUNT",
            100
        )

        cursor = nextCursor

        if (!keys.length) continue

        const values = await redis.mget(...keys)

        for (const raw of values) {
            if (!raw) continue

            try {
                const meta = JSON.parse(raw)
                if (meta?.collectionName) {
                    names.add(meta.collectionName)
                }
            } catch {
                // Malformed metadata is ignored here; the matching key will be
                // removed by its own TTL/cleanup path.
            }
        }
    } while (cursor !== "0")

    return names
}

export async function cleanupExpiredRagConversations() {
    const now = Date.now()
    let activeCollections = null

    try {
        for (let iteration = 0; iteration < 100; iteration++) {
            const expired = await redis.zrangebyscore(
                TTL_ZSET,
                "-inf",
                now,
                "LIMIT",
                0,
                CLEANUP_BATCH_SIZE
            )

            if (!expired.length) break

            for (const conversationId of expired) {
                try {
                    await deletePdfCollectionsByPrefix(ragCollectionPrefix(conversationId))
                    await redis.del(metaKey(conversationId))
                    await redis.zrem(TTL_ZSET, conversationId)
                } catch (error) {
                    console.error(
                        `rag cleanup failed for conversation ${conversationId}`,
                        error.message || error
                    )
                    // Remove the expired entry so a broken collection cannot block
                    // the cleanup queue forever. Qdrant's age-based sweep is the
                    // second safety net.
                    await redis.zrem(TTL_ZSET, conversationId).catch(() => {})
                }
            }
        }

        activeCollections = await getActiveRagCollectionNames()
    } catch (error) {
        // Redis outages must not disable the Qdrant age-based sweep below.
        console.error("rag redis cleanup failed", error.message || error)
    }

    await cleanupExpiredPdfCollections(ragTtlMs(), activeCollections)
}

let cleanupTimer = null

export function startRagCleanup() {
    if (cleanupTimer) return cleanupTimer

    const run = () => {
        cleanupExpiredRagConversations().catch((error) => {
            console.error("rag cleanup error", error.message || error)
        })
    }

    console.log("rag cleanup started")
    run()

    cleanupTimer = setInterval(run, cleanupIntervalMs())
    cleanupTimer.unref?.()

    return cleanupTimer
}
