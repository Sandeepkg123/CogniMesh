import { validateGeneratedProject } from "./validateProject.js"

export function contentToString(content) {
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

export function parseGeneratedProject(content) {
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

    return JSON.parse(jsonText)
}

function getFinishReason(response) {
    const reason = response?.response_metadata?.finish_reason ??
        response?.response_metadata?.finishReason ??
        response?.response_metadata?.stop_reason

    return typeof reason === "string" ? reason.toLowerCase() : ""
}

function buildRetryPrompt(prompt, error) {
    return `${prompt}

Your previous response was rejected by artifact validation:
${error.message}

Return the complete corrected project. Do not omit or truncate any file.
Use complete, readable CSS and JavaScript.`
}

export async function generateValidProject(llm, prompt) {
    const maxAttempts = 2
    const startedAt = Date.now()
    let lastError = null

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const attemptPrompt = attempt === 1
            ? prompt
            : buildRetryPrompt(prompt, lastError)

        const response = await llm.invoke(attemptPrompt)
        const finishReason = getFinishReason(response)

        if (finishReason === "length") {
            lastError = new Error("Coding model output was truncated")
            console.warn("coding generation attempt truncated", {
                attempt,
                finishReason,
                durationMs: Date.now() - startedAt
            })
            continue
        }

        try {
            return validateGeneratedProject(parseGeneratedProject(response.content))
        } catch (error) {
            lastError = error
            console.warn("coding generation validation failed", {
                attempt,
                finishReason,
                error: error.message,
                durationMs: Date.now() - startedAt
            })
        }
    }

    throw lastError || new Error("Coding model returned an invalid project")
}
