import { checkAgentLimit } from "../config/agentLimit.js"
import { getModel } from "../config/llmModels.js"
import { checkCredits, deductCredits } from "../utils/deductCredits.js"
import { contentToString, generateValidProject } from "../utils/generateProject.js"

const CODE_INTENTS = [
    "CODE_GENERATION",
    "CODE_REVIEW",
    "CODE_EXPLANATION",
    "DEBUGGING",
    "OPTIMIZATION",
    "CONVERSION",
    "DOCUMENTATION"
]

function normalizeIntent(content) {
    const text = contentToString(content).toUpperCase()

    return CODE_INTENTS.find((intent) => {
        return new RegExp(`\\b${intent}\\b`).test(text)
    }) || "CODE_EXPLANATION"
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

Use plain HTML, CSS, and JavaScript by default. If a framework is explicitly requested, load it from a CDN and still return exactly the three files below.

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

Use CSS gradients, inline SVG, or data URIs for decorative visuals.
Do not depend on external image hosts.
If an image is essential, use a complete URL and close every CSS value.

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
- Keep generated files concise but readable; no comments; no unused sections; no duplicate CSS
- Return exactly index.html, style.css, and script.js
- Every CSS rule, quote, url(), bracket, HTML tag, and JavaScript statement must be complete
- Do not stop until all three files are complete
- JSON string escaping must be valid; escape quotes, backslashes, and newlines inside string values

User Request:
${state.prompt}
`

            const data = await generateValidProject(llm, prompt)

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
        const message = getErrorMessage(error, "failed to generate code")

        console.error("coding agent error", { message })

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
