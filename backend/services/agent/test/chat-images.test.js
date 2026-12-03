import test from "node:test"
import assert from "node:assert/strict"
import {
    clearChatImageCache,
    fetchChatImages,
    shouldFetchChatImages,
    shouldFetchChatImagesForState
} from "../utils/chatImages.js"

test("detects visual-intent chat prompts", () => {
    const prompts = [
        "Who is Virat Kohli?",
        "Virat Kohli jersey number",
        "who is virat kohli",
        "Tell me about the Roman Empire",
        "Show me the Eiffel Tower",
        "What does a red panda look like?",
        "best cricket stadiums",
        "latest iPhone price",
        "iPhone 15 price",
        "NASA missions",
        "picture of a sunset",
        "How to make pasta",
        "What is the capital of France?",
        "Explain the Eiffel Tower",
        "What is Python snake",
        "Who is the CEO of Microsoft",
        "Who is the president",
        "latest news",
        "What is Java island",
        "What is the tallest mountain?",
        "Who won the World Cup?",
        "What is NASA?"
    ]

    for (const prompt of prompts) {
        assert.equal(shouldFetchChatImages(prompt), true, prompt)
    }
})

test("skips image search for non-visual chat prompts", () => {
    const prompts = [
        "Write a Python function to reverse a string",
        "Explain recursion",
        "Solve 2x + 3 = 11",
        "Write a poem about Virat Kohli",
        "Generate an image of a cat",
        "Draw a cat",
        "Sketch the Eiffel Tower",
        "How are you?",
        "Summarize this article",
        "Translate hello to Spanish",
        "Debug this error",
        "Write a React component",
        "Create a PowerPoint about Virat Kohli",
        "What is 2 + 2?",
        "I am feeling sad",
        "Create a PDF report",
        "Show me how to write a poem",
        "How to make a website",
        "Tell me a joke",
        "Who is the author of this code?",
        "What is React?",
        "How do I fix this bug in React",
        "Show me a code example",
        "Write an email to Virat Kohli",
        "What is quantum physics?",
        "What is the meaning of life?",
        "How does recursion work?"
    ]

    for (const prompt of prompts) {
        assert.equal(shouldFetchChatImages(prompt), false, prompt)
    }
})

test("does not fetch images twice after a search agent response", () => {
    assert.equal(
        shouldFetchChatImagesForState({ prompt: "Who is Virat Kohli?" }),
        true
    )
    assert.equal(
        shouldFetchChatImagesForState({
            prompt: "Who is Virat Kohli?",
            searchResults: { results: [] },
            images: ["https://cdn.example.com/search-image.jpg"]
        }),
        false
    )
    assert.equal(
        shouldFetchChatImagesForState({
            prompt: "Who is Virat Kohli?",
            searchResults: { results: [] },
            images: []
        }),
        false
    )
    assert.equal(
        shouldFetchChatImagesForState({
            prompt: "Who is Virat Kohli?",
            images: ["https://cdn.example.com/existing-image.jpg"]
        }),
        false
    )
})

test("fetches and resolves images from the web search tool", async () => {
    const calls = []
    const candidates = [
        "https://example.com/instagram-page",
        "https://example.com/direct.jpg"
    ]
    const cache = new Map()

    const result = await fetchChatImages("Who is Virat Kohli?", {
        cache,
        searchTool: {
            invoke: async (input) => {
                calls.push(input)
                return { images: candidates }
            }
        },
        resolveImages: async (received, options) => {
            assert.deepEqual(received, candidates)
            assert.equal(options.limit, 6)
            assert.equal(options.maxCandidates, 8)
            return ["https://cdn.example.com/kohli.jpg"]
        }
    })

    assert.deepEqual(result, ["https://cdn.example.com/kohli.jpg"])
    assert.deepEqual(calls, [{ query: "Who is Virat Kohli?" }])
})

test("filters invalid resolved images and respects the image limit", async () => {
    const result = await fetchChatImages("best cricket stadiums", {
        cache: new Map(),
        limit: 3,
        searchTool: {
            invoke: async () => ({ images: ["one", "two", "three"] })
        },
        resolveImages: async () => [
            "https://cdn.example.com/one.jpg",
            null,
            42,
            "https://cdn.example.com/two.jpg",
            "https://cdn.example.com/three.jpg",
            "https://cdn.example.com/four.jpg"
        ]
    })

    assert.deepEqual(result, [
        "https://cdn.example.com/one.jpg",
        "https://cdn.example.com/two.jpg",
        "https://cdn.example.com/three.jpg"
    ])
})

test("returns no images when the search tool fails", async () => {
    const result = await fetchChatImages("latest iPhone price", {
        cache: new Map(),
        searchTool: {
            invoke: async () => {
                throw new Error("Tavily is unavailable")
            }
        },
        resolveImages: async () => {
            throw new Error("must not run")
        }
    })

    assert.deepEqual(result, [])
})

test("returns no images when image search times out", async () => {
    const result = await fetchChatImages("Who is Virat Kohli?", {
        cache: new Map(),
        timeoutMs: 100,
        searchTool: {
            invoke: () => new Promise(() => {})
        }
    })

    assert.deepEqual(result, [])
})

test("caches successful image searches", async () => {
    const cache = new Map()
    let searchCount = 0
    let resolveCount = 0

    const options = {
        cache,
        searchTool: {
            invoke: async () => {
                searchCount += 1
                return { images: ["https://example.com/page"] }
            }
        },
        resolveImages: async () => {
            resolveCount += 1
            return ["https://cdn.example.com/image.jpg"]
        }
    }

    const first = await fetchChatImages("Virat Kohli", options)
    const second = await fetchChatImages("  virat   kohli  ", options)

    assert.deepEqual(first, ["https://cdn.example.com/image.jpg"])
    assert.deepEqual(second, first)
    assert.equal(searchCount, 1)
    assert.equal(resolveCount, 1)
})

test("does not cache failed image searches", async () => {
    const cache = new Map()
    let attempts = 0

    const options = {
        cache,
        searchTool: {
            invoke: async () => {
                attempts += 1
                if (attempts === 1) throw new Error("temporary failure")
                return { images: ["https://example.com/page"] }
            }
        },
        resolveImages: async () => ["https://cdn.example.com/image.jpg"]
    }

    assert.deepEqual(await fetchChatImages("Virat Kohli", options), [])
    assert.deepEqual(
        await fetchChatImages("Virat Kohli", options),
        ["https://cdn.example.com/image.jpg"]
    )
    assert.equal(attempts, 2)
})

test("clearChatImageCache empties an injected cache", () => {
    const cache = new Map([["key", { value: [], expiresAt: Date.now() + 1000 }]])

    clearChatImageCache(cache)

    assert.equal(cache.size, 0)
})
