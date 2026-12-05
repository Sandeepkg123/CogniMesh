import test from "node:test"
import assert from "node:assert/strict"
import {
    rateLimitFor,
    rateLimitKey,
    rateLimitLabel,
    shouldBillChat
} from "../utils/agentPolicy.js"

test("chat is not billed again after a search", () => {
    assert.equal(shouldBillChat({ agent: "search" }), false)
})

test("plain chat is still billed", () => {
    assert.equal(shouldBillChat({ agent: "chat" }), true)
    assert.equal(shouldBillChat({}), true)
})

test("image generation and image analysis have separate rate limits", () => {
    const user = "65a1b2c3d4e5f6a7b8c9d0e1"

    assert.notEqual(rateLimitKey(user, "vision"), rateLimitKey(user, "imageAnalyzer"))
    assert.equal(rateLimitFor("vision"), 5)
    assert.equal(rateLimitFor("imageAnalyzer"), 5)
    assert.equal(rateLimitLabel("imageAnalyzer"), "image analysis")
})

test("unknown agents fall back to the chat limit", () => {
    assert.equal(rateLimitFor("nope"), rateLimitFor("chat"))
})
