import { getModel } from "../config/llmModels.js"
import { checkCredits } from "../utils/deductCredits.js"
import { getRagConversation } from "../config/ragStore.js"

const ROUTER_AGENTS = ["chat", "search", "coding", "pdf", "ppt", "vision"]

function normalizeRouterAgent(content, prompt) {
    const text = String(content ?? "")
        .trim()
        .toLowerCase()
        .replace(/[*_`"']/g, "")
    const requested = String(prompt ?? "").toLowerCase()

    // A hallucinated PDF-chat answer is safer as normal chat than accidentally
    // generating a brand-new PDF.
    if (/\bpdf[- ]?rag\b/.test(text)) {
        return "chat"
    }

    if (
        /\bimage(s)?\b/.test(text) &&
        /\b(create|generate|generation|draw|make|render)\b/.test(`${text} ${requested}`)
    ) {
        return "vision"
    }

    return ROUTER_AGENTS.find((agent) => new RegExp(`\\b${agent}\\b`).test(text)) || "chat"
}

export const router = async (state) => {
    if (state.agent && state.agent !== "auto") {
        await checkCredits(state.userId, state.agent)

        return {
            ...state,
            agent: state.agent
        }
    }

    if (state.file) {
        if (state.file.mimetype === "application/pdf") {
            await checkCredits(state.userId, "pdfRag")

            return {
                ...state,
                agent: "pdfRag"
            }
        }

        if (state.file.mimetype.startsWith("image/")) {
            await checkCredits(state.userId, "imageAnalyzer")

            return {
                ...state,
                agent: "imageAnalyzer"
            }
        }
    }

    // A PDF is already indexed for this conversation. Send follow-up questions
    // straight to the PDF agent so the user can keep asking without reuploading.
    const activeRag = await getRagConversation(state.conversationId).catch((error) => {
        console.error("rag lookup in router failed", error.message)
        return null
    })

    if (activeRag?.collectionName && String(activeRag.userId) === String(state.userId)) {
        await checkCredits(state.userId, "pdfRag")

        return {
            ...state,
            agent: "pdfRag"
        }
    }

    const llm = await getModel("router")
    const prompt = `You are an agent router.

Available agents:

- chat
- search
- coding
- pdf
- ppt
- vision

Rules:

chat:
General conversation,
explanations,
learning,
questions.

search:
Current events,
latest information,
news,
recent developments,
internet lookup.

coding:
Generate code,
debug code,
build projects,
architecture,
API design.

pdf:
Questions that ask to create or generate a PDF document.

ppt:
Questions that ask to create or generate a slide deck.

vision:
Generate or create an image.

If the user asks about an existing or uploaded document, but no PDF is attached to this conversation, choose chat.

Return ONLY one word:

chat
search
coding
pdf
ppt
vision

User Query:
${state.prompt}
`

    const response = await llm.invoke(prompt)
    const agent = normalizeRouterAgent(response.content, state.prompt)

    await checkCredits(state.userId, agent)

    return {
        ...state,
        agent
    }
}
