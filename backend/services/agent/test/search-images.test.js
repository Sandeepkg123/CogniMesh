import test from "node:test"
import assert from "node:assert/strict"
import {
    clearSearchImageCache,
    resolveSearchImages
} from "../utils/resolveSearchImages.js"

const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }]

function imageResponse() {
    return new Response("image-bytes", {
        status: 200,
        headers: { "content-type": "image/jpeg" }
    })
}

function htmlResponse(html) {
    return new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
    })
}

test("resolves direct image URLs and removes duplicates", async () => {
    const urls = [
        "https://images.example.com/one.jpg",
        "https://images.example.com/two.jpg",
        "https://images.example.com/one.jpg"
    ]

    const result = await resolveSearchImages(urls, {
        fetchImpl: async () => imageResponse(),
        lookupImpl: publicLookup,
        cacheTtlMs: 0
    })

    assert.deepEqual(result, [
        "https://images.example.com/one.jpg",
        "https://images.example.com/two.jpg"
    ])
})

test("turns an Instagram lookaside page into its og:image URL", async () => {
    const pageUrl = "https://www.instagram.com/p/example/"
    const imageUrl = "https://scontent.cdninstagram.com/v/example.webp?a=1&b=2"
    const html = [
        "<!doctype html><html><head>",
        '<meta property="og:image" content="https://scontent.cdninstagram.com/v/example.webp?a=1&amp;b=2">',
        "</head><body>Instagram</body></html>"
    ].join("")

    const requested = []
    const result = await resolveSearchImages([pageUrl], {
        fetchImpl: async (url) => {
            requested.push(url)
            if (url === pageUrl) return htmlResponse(html)
            if (url === imageUrl) return imageResponse()
            throw new Error(`unexpected URL: ${url}`)
        },
        lookupImpl: publicLookup,
        cacheTtlMs: 0
    })

    assert.deepEqual(result, [imageUrl])
    assert.deepEqual(requested, [pageUrl, imageUrl])
})

test("follows a safe image redirect and keeps the final URL", async () => {
    const startUrl = "https://images.example.com/start.jpg"
    const finalUrl = "https://cdn.example.com/final.jpg"

    const result = await resolveSearchImages([startUrl], {
        fetchImpl: async (url) => {
            if (url === startUrl) {
                return new Response(null, {
                    status: 302,
                    headers: { location: finalUrl }
                })
            }
            if (url === finalUrl) return imageResponse()
            throw new Error(`unexpected URL: ${url}`)
        },
        lookupImpl: publicLookup,
        cacheTtlMs: 0
    })

    assert.deepEqual(result, [finalUrl])
})

test("drops HTML pages without a usable image", async () => {
    const result = await resolveSearchImages(["https://news.example.com/story"], {
        fetchImpl: async () => htmlResponse("<html><head><title>Story</title></head></html>"),
        lookupImpl: publicLookup,
        cacheTtlMs: 0
    })

    assert.deepEqual(result, [])
})

test("does not fetch private or unsafe URLs", async () => {
    let fetchCount = 0
    const result = await resolveSearchImages(
        [
            "http://127.0.0.1/image.jpg",
            "http://169.254.169.254/latest/meta-data",
            "file:///C:/secret.jpg"
        ],
        {
            fetchImpl: async () => {
                fetchCount += 1
                return imageResponse()
            },
            lookupImpl: publicLookup,
            cacheTtlMs: 0
        }
    )

    assert.deepEqual(result, [])
    assert.equal(fetchCount, 0)
})

test("does not follow redirects to private hosts", async () => {
    let fetchCount = 0
    const result = await resolveSearchImages(["https://images.example.com/redirect"], {
        fetchImpl: async () => {
            fetchCount += 1
            return new Response(null, {
                status: 302,
                headers: { location: "http://127.0.0.1/private.jpg" }
            })
        },
        lookupImpl: publicLookup,
        cacheTtlMs: 0
    })

    assert.deepEqual(result, [])
    assert.equal(fetchCount, 1)
})

test("returns no images when a source fails", async () => {
    const result = await resolveSearchImages(["https://images.example.com/broken.jpg"], {
        fetchImpl: async () => {
            throw new Error("network down")
        },
        lookupImpl: publicLookup,
        cacheTtlMs: 0
    })

    assert.deepEqual(result, [])
})

test("caches resolved URLs", async () => {
    const cache = new Map()
    let fetchCount = 0
    const options = {
        fetchImpl: async () => {
            fetchCount += 1
            return imageResponse()
        },
        lookupImpl: publicLookup,
        cache,
        cacheTtlMs: 60_000
    }

    const first = await resolveSearchImages(["https://images.example.com/cached.jpg"], options)
    const second = await resolveSearchImages(["https://images.example.com/cached.jpg"], options)

    assert.deepEqual(first, ["https://images.example.com/cached.jpg"])
    assert.deepEqual(second, first)
    assert.equal(fetchCount, 1)

    clearSearchImageCache(cache)
})
