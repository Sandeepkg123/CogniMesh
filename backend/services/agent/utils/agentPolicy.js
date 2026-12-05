// Pure billing / rate-limit policy, kept free of Redis and network imports so
// it can be unit tested.

export const RATE_LIMITS = Object.freeze({
    chat: 20,
    coding: 5,
    pdf: 5,
    pdfRag: 5,
    ppt: 5,
    vision: 5,
    imageAnalyzer: 5,
    search: 5,
    // All agent requests combined, checked before routing.
    request: 30
})

const RATE_LIMIT_LABELS = Object.freeze({
    pdfRag: "PDF chat",
    vision: "image generation",
    imageAnalyzer: "image analysis",
    request: "requests"
})

export const rateLimitFor = (agent) => RATE_LIMITS[agent] || RATE_LIMITS.chat

export const rateLimitLabel = (agent) => RATE_LIMIT_LABELS[agent] || agent

export const rateLimitKey = (userId, agent) => `rate:${userId}:${agent}`

// The search agent already rate-limited, credit-checked and charged the
// request; chat only writes the answer from the search results. Billing chat
// again would double-charge, and could fail with 402 after search took the
// user's last credits.
export const shouldBillChat = (state) => state?.agent !== "search"
