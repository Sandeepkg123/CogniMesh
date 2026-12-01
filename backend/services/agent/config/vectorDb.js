import dotenv from "dotenv"
import { QdrantVectorStore } from "@langchain/qdrant"
import { embeddings } from "./embeddings.js"

dotenv.config()

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const DEFAULT_MIN_SCORE = 0.15
const DEFAULT_EMBED_BATCH_SIZE = 50
const MAX_MEMORY_COLLECTIONS = Number(process.env.RAG_MAX_MEMORY_COLLECTIONS) || 50
const EMBED_ATTEMPTS = 3
const memoryStores = new Map()

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function isUsableEmbedding(vector) {
    return Array.isArray(vector) &&
        vector.length > 0 &&
        vector.every((value) => typeof value === "number" && Number.isFinite(value)) &&
        vector.some((value) => value !== 0)
}

function qdrantConfigured() {
    return Boolean(String(process.env.QDRANT_URL || "").trim())
}

function cosineSimilarity(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
        return 0
    }

    let dot = 0
    let normA = 0
    let normB = 0

    for (let i = 0; i < a.length; i++) {
        const av = Number(a[i]) || 0
        const bv = Number(b[i]) || 0
        dot += av * bv
        normA += av * av
        normB += bv * bv
    }

    if (normA === 0 || normB === 0) return 0
    return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

function minScore() {
    const value = Number(process.env.RAG_MIN_SCORE)
    return Number.isFinite(value) ? value : DEFAULT_MIN_SCORE
}

function ttlMs(value) {
    const configured = Number(process.env.RAG_COLLECTION_TTL_SECONDS)
    const seconds = Number.isFinite(configured) && configured > 0
        ? configured
        : Math.floor(DEFAULT_TTL_MS / 1000)
    return Number.isFinite(value) && value > 0 ? value : seconds * 1000
}

function qdrantConfig(collectionName) {
    return {
        url: String(process.env.QDRANT_URL || "").trim(),
        apiKey: String(process.env.QDRANT_API_KEY || "").trim(),
        collectionName
    }
}

function qdrantStore(collectionName, collectionConfig) {
    return new QdrantVectorStore(embeddings, {
        ...qdrantConfig(collectionName),
        ...(collectionConfig ? { collectionConfig } : {})
    })
}

async function embedDocumentsValidated(texts) {
    const vectors = []
    const batchSize = Number(process.env.RAG_EMBED_BATCH_SIZE) || DEFAULT_EMBED_BATCH_SIZE

    for (let start = 0; start < texts.length; start += batchSize) {
        const batch = texts.slice(start, start + batchSize)
        let batchVectors = null
        let lastError = null

        for (let attempt = 1; attempt <= EMBED_ATTEMPTS; attempt++) {
            try {
                const result = await embeddings.embedDocuments(batch)
                const valid = Array.isArray(result) &&
                    result.length === batch.length &&
                    result.every(isUsableEmbedding)

                if (valid) {
                    batchVectors = result
                    break
                }

                lastError = new Error(
                    `embedding batch returned ${Array.isArray(result) ? result.filter(isUsableEmbedding).length : 0}/${batch.length} valid vectors`
                )
            } catch (error) {
                lastError = error
            }

            if (attempt < EMBED_ATTEMPTS) {
                await sleep(300 * attempt)
            }
        }

        if (!batchVectors) {
            throw new Error(`Failed to embed PDF chunks: ${lastError?.message || "invalid embedding response"}`)
        }

        vectors.push(...batchVectors)
    }

    if (!vectors.length) {
        throw new Error("Failed to embed PDF chunks")
    }

    const dimension = vectors[0].length
    if (vectors.some((vector) => vector.length !== dimension)) {
        throw new Error("Embedding dimension mismatch returned by the embedding provider")
    }

    return vectors
}

async function embedQueryValidated(query) {
    const text = String(query || "").trim()

    if (!text) {
        throw new Error("A question is required to search the PDF")
    }

    let lastError = null

    for (let attempt = 1; attempt <= EMBED_ATTEMPTS; attempt++) {
        try {
            const vector = await embeddings.embedQuery(text)
            if (isUsableEmbedding(vector)) {
                return vector
            }
            lastError = new Error("embedding provider returned an empty query vector")
        } catch (error) {
            lastError = error
        }

        if (attempt < EMBED_ATTEMPTS) {
            await sleep(300 * attempt)
        }
    }

    throw new Error(`Failed to embed the question: ${lastError?.message || "invalid embedding response"}`)
}

function pruneMemoryStores(now = Date.now()) {
    let removed = 0

    for (const [name, entry] of memoryStores.entries()) {
        if (!entry || entry.expiresAt <= now) {
            memoryStores.delete(name)
            removed += 1
        }
    }

    return removed
}

function setMemoryStore(name, docs, vectors, entryTtlMs) {
    pruneMemoryStores()

    if (!memoryStores.has(name) && memoryStores.size >= MAX_MEMORY_COLLECTIONS) {
        const oldest = [...memoryStores.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0]
        if (oldest) {
            memoryStores.delete(oldest[0])
        }
    }

    memoryStores.set(name, {
        docs,
        vectors,
        createdAt: Date.now(),
        expiresAt: Date.now() + ttlMs(entryTtlMs)
    })
}

function getMemoryStore(name) {
    const entry = memoryStores.get(name)

    if (!entry) return null

    if (entry.expiresAt <= Date.now()) {
        memoryStores.delete(name)
        return null
    }

    return entry
}

function searchMemory(store, queryVector, k) {
    return store.docs
        .map((doc, index) => ({
            doc,
            score: cosineSimilarity(queryVector, store.vectors[index])
        }))
        .filter(({ score }) => Number.isFinite(score) && score >= minScore())
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map(({ doc }) => doc)
}

function isNotFound(error) {
    return error?.status === 404 ||
        /not found|doesn't exist|does not exist|no such collection/i.test(String(error?.message || ""))
}

export async function listQdrantCollections() {
    const { collections } = await qdrantStore("__probe__").client.getCollections()
    return collections.map((collection) => collection.name)
}

export async function deleteQdrantCollection(name) {
    try {
        await qdrantStore(name).client.deleteCollection(name)
        return true
    } catch (error) {
        if (isNotFound(error)) {
            return false
        }
        throw error
    }
}

export async function deletePdfCollection(name) {
    if (!name) return false

    memoryStores.delete(name)

    try {
        return await deleteQdrantCollection(name)
    } catch (error) {
        console.warn(`failed to delete Qdrant collection ${name}: ${error.message || error}`)
        return false
    }
}

export async function deletePdfCollectionsByPrefix(prefix) {
    if (!prefix) return 0

    let deleted = 0

    for (const name of [...memoryStores.keys()]) {
        if (name.startsWith(prefix)) {
            memoryStores.delete(name)
            deleted += 1
        }
    }

    try {
        const names = await listQdrantCollections()

        for (const name of names) {
            if (!name.startsWith(prefix)) continue

            try {
                if (await deleteQdrantCollection(name)) {
                    deleted += 1
                }
            } catch (error) {
                console.warn(`failed to delete Qdrant collection ${name}: ${error.message || error}`)
            }
        }
    } catch (error) {
        console.warn(`failed to list Qdrant collections for cleanup: ${error.message || error}`)
    }

    return deleted
}

function collectionTimestamp(name) {
    let match = /^pdf-conv-[a-f0-9]{24}-(\d+)-/i.exec(name)

    if (match) {
        return Number(match[1])
    }

    match = /^pdf-(\d+)$/i.exec(name)

    if (match) {
        return Number(match[1])
    }

    return null
}

export async function cleanupExpiredPdfCollections(entryTtlMs, activeCollectionNames = null) {
    pruneMemoryStores()

    const cutoff = Date.now() - ttlMs(entryTtlMs)
    const protectedNames = activeCollectionNames instanceof Set ? activeCollectionNames : null

    try {
        const names = await listQdrantCollections()

        for (const name of names) {
            const timestamp = collectionTimestamp(name)

            if (!timestamp || timestamp >= cutoff) continue

            // A conversation's metadata TTL can slide forward while it stays
            // active, so never age-delete a live collection. Without a reliable
            // active set (e.g. Redis is down), skip new-style names entirely and
            // let the next successful Redis-backed sweep handle them.
            if (/^pdf-conv-/i.test(name)) {
                if (!protectedNames || protectedNames.has(name)) continue
            }

            try {
                await deleteQdrantCollection(name)
                console.log(`deleted expired RAG collection ${name}`)
            } catch (error) {
                console.warn(`failed to delete expired RAG collection ${name}: ${error.message || error}`)
            }
        }
    } catch (error) {
        console.warn(`RAG Qdrant cleanup skipped: ${error.message || error}`)
    }
}

export async function indexPdfChunks(docs, collectionName, { ttlMs: entryTtlMs } = {}) {
    const safeDocs = Array.isArray(docs)
        ? docs.filter((doc) => doc && typeof doc.pageContent === "string" && doc.pageContent.trim())
        : []

    if (!safeDocs.length) {
        const error = new Error("No readable text found in this PDF.")
        error.status = 422
        error.data = { message: error.message }
        throw error
    }

    const vectors = await embedDocumentsValidated(safeDocs.map((doc) => doc.pageContent))
    const dimension = vectors[0].length

    try {
        // The collection name is conversation/version specific, but delete first
        // so a retry can never append to a partially written collection.
        await deleteQdrantCollection(collectionName)

        const store = qdrantStore(collectionName, {
            vectors: {
                size: dimension,
                distance: "Cosine"
            }
        })

        await store.ensureCollection()
        await store.addVectors(vectors, safeDocs)
        memoryStores.delete(collectionName)

        return { backend: "qdrant" }
    } catch (error) {
        await deleteQdrantCollection(collectionName).catch(() => {})

        // When Qdrant is configured, fail loudly instead of silently keeping
        // PDF text in process memory. The in-memory path is only a local-dev
        // fallback for an intentionally unconfigured Qdrant.
        if (qdrantConfigured()) {
            console.error("Qdrant PDF indexing failed", error)

            const wrapped = new Error("PDF indexing is temporarily unavailable. Please try again.")
            wrapped.status = 503
            wrapped.data = { message: wrapped.message }
            throw wrapped
        }

        console.warn(`Qdrant is not configured; using in-memory PDF fallback: ${error.message || error}`)
        setMemoryStore(collectionName, safeDocs, vectors, entryTtlMs)

        return { backend: "memory" }
    }
}

export async function searchPdfChunks(collectionName, query, k = 5) {
    if (!collectionName) {
        const error = new Error("No PDF is attached to this conversation. Please upload a PDF first.")
        error.status = 404
        error.data = { message: error.message }
        throw error
    }

    const queryVector = await embedQueryValidated(query)
    const memory = getMemoryStore(collectionName)

    if (memory) {
        return searchMemory(memory, queryVector, k)
    }

    try {
        const store = qdrantStore(collectionName)
        const { collections } = await store.client.getCollections()

        if (!collections.some((collection) => collection.name === collectionName)) {
            const error = new Error("No PDF context was found for this conversation. Please upload the PDF again.")
            error.status = 404
            error.data = { message: error.message }
            throw error
        }

        const results = await store.similaritySearchVectorWithScore(queryVector, k)

        return results
            .filter(([, score]) => Number.isFinite(score) && score >= minScore())
            .map(([doc]) => doc)
    } catch (error) {
        if (error.status === 404) {
            throw error
        }

        console.warn(`Qdrant search unavailable: ${error.message || error}`)

        const retryMemory = getMemoryStore(collectionName)

        if (retryMemory) {
            return searchMemory(retryMemory, queryVector, k)
        }

        const wrapped = new Error("PDF search is temporarily unavailable. Please try again.")
        wrapped.status = 503
        wrapped.data = { message: wrapped.message }
        throw wrapped
    }
}

export function pruneExpiredMemoryStores() {
    return pruneMemoryStores()
}
