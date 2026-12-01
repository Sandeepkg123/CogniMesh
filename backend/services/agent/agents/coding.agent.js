import { checkAgentLimit } from "../config/agentLimit.js"
import { getModel } from "../config/llmModels.js"
import { checkCredits, deductCredits } from "../utils/deductCredits.js"

const CODE_INTENTS = [
    "CODE_GENERATION",
    "CODE_REVIEW",
    "CODE_EXPLANATION",
    "DEBUGGING",
    "OPTIMIZATION",
    "CONVERSION",
    "DOCUMENTATION"
]

function contentToString(content) {
    if (typeof content === "string") return content

    if (Array.isArray(content)) {
        return content.map((part) => {
            if (typeof part === "string") return part
            if (typeof part?.text === "string") return part.text
            if (typeof part?.content === "string") return part.content
            return ""
        }).join("")
    }

    return String(content ?? "")
}

function normalizeIntent(content) {
    const text = contentToString(content).toUpperCase()

    return CODE_INTENTS.find((intent) => {
        return new RegExp(`\\b${intent}\\b`).test(text)
    }) || "CODE_EXPLANATION"
}

function parseGeneratedProject(content) {
    const raw = contentToString(content).trim()

    const withoutFences = raw
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim()

    const start = withoutFences.indexOf("{")
    const end = withoutFences.lastIndexOf("}")

    const jsonText = start >= 0 && end > start
        ? withoutFences.slice(start, end + 1)
        : withoutFences

    const data = JSON.parse(jsonText)

    if (!Array.isArray(data?.files) || data.files.length === 0) {
        throw new Error("Coding model returned no files array")
    }

    return data
}

function getErrorMessage(error, fallback) {
    return error?.data?.message ||
        error?.response?.data?.message ||
        error?.message ||
        fallback
}

export const codingAgent = async (state) => {
    // Rate-limit and credit failures must propagate; do not swallow as failed.
    await checkAgentLimit(state.userId, "coding")
    await checkCredits(state.userId, "coding")

    try {
        const intentLlm = await getModel("intent")
        const llm = await getModel("coding")

        const intentRes = await intentLlm.invoke(`
You are an intent classifier.

Return ONLY one of these values.

CODE_GENERATION
CODE_REVIEW
CODE_EXPLANATION
DEBUGGING
OPTIMIZATION
CONVERSION
DOCUMENTATION

User Request:
${state.prompt}
`)

        const intent = normalizeIntent(intentRes.content)

        if (intent === "CODE_GENERATION") {
            const prompt = `
You are CogniMesh Coding Agent.

Generate the requested project.

Default stack:
- HTML
- CSS
- JavaScript

Use React / Next.js / Vue ONLY if explicitly requested.

Rules:

- Responsive
- Modern UI
- CSS Variables
- Flexbox/Grid
- Smooth Scroll
- Hover Effects
- Beautiful spacing
- Single page unless user asks otherwise.

IMAGES
=========================

Always use real Unsplash images.

Never use placeholders.

Return ONLY valid JSON.

Schema:

{
  "files":[
    {
      "name":"index.html",
      "content":"..."
    },
    {
      "name":"style.css",
      "content":"..."
    },
    {
      "name":"script.js",
      "content":"..."
    }
  ]
}

Rules:

- Output must start with {
- Output must end with }
- No markdown
- No explanation
- No extra text
- No \`\`\`
- Never mention intent
- Keep generated files concise and compact; minified HTML/CSS/JS; no comments; no unused sections; no duplicate CSS
- Return exactly index.html, style.css, and script.js
- JSON string escaping must be valid; escape quotes, backslashes, and newlines inside string values

User Request:
${state.prompt}
`

            const res = await llm.invoke(prompt)
            console.log(res)

            const data = parseGeneratedProject(res.content)

            await deductCredits(state.userId, "coding")

            return {
                ...state,
                agent: "coding",
                aiResponse: "Code Generated Successfully.",
                artifacts: [
                    {
                        id: Date.now(),
                        type: "Project",
                        files: data.files,
                        title: state.prompt
                    }
                ]
            }
        }

        const res = await llm.invoke(`
The user's request is:

${state.prompt}

Intent classification: ${intent}

Return Markdown only.

Never generate project files.

Use headings like:

# Overview

## Explanation

## Problems

## Improvements

## Best Practices

## Optimized Code (if needed)

User Request:

${state.prompt}
`)

        const data = contentToString(res.content)

        await deductCredits(state.userId, "coding")

        return {
            ...state,
            agent: "coding",
            aiResponse: data,
            artifacts: []
        }
    } catch (error) {
        console.error("coding agent error", error)

        const message = getErrorMessage(error, "failed to generate code")

        return {
            ...state,
            agent: "coding",
            aiResponse: message,
            artifacts: [],
            failed: true,
            errorMessage: message
        }
    }
}
