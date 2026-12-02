import vm from "node:vm"
import postcss from "postcss"

const REQUIRED_FILES = ["index.html", "style.css", "script.js"]
const MAX_FILE_LENGTH = 1_000_000

export class ArtifactValidationError extends Error {
    constructor(message) {
        super(message)
        this.name = "ArtifactValidationError"
    }
}

function fail(message) {
    throw new ArtifactValidationError(message)
}

function validateCss(content) {
    try {
        postcss.parse(content, { from: "style.css" })
    } catch (error) {
        const location = error.line
            ? ` at line ${error.line}:${error.column || 1}`
            : ""

        fail(`style.css is invalid: ${error.reason || error.message}${location}`)
    }
}

function validateJavaScript(content) {
    try {
        // Compile only. Never execute model-generated code on the server.
        new vm.Script(content, { filename: "script.js" })
    } catch (error) {
        fail(`script.js has a syntax error: ${error.message}`)
    }
}

export function validateGeneratedProject(data) {
    if (!data || !Array.isArray(data.files)) {
        fail("Coding model returned no files array")
    }

    const files = new Map()

    for (const file of data.files) {
        if (!file || typeof file.name !== "string" || typeof file.content !== "string") {
            fail("Every generated file must have a name and string content")
        }

        const name = file.name.trim().toLowerCase()

        if (!name) {
            fail("Generated file names must not be empty")
        }

        if (files.has(name)) {
            fail(`Duplicate generated file: ${name}`)
        }

        if (!file.content.trim()) {
            fail(`Generated file is empty: ${name}`)
        }

        if (file.content.length > MAX_FILE_LENGTH) {
            fail(`Generated file is too large: ${name}`)
        }

        files.set(name, file.content)
    }

    if (files.size !== REQUIRED_FILES.length) {
        fail(`Expected exactly ${REQUIRED_FILES.join(", ")}`)
    }

    for (const name of REQUIRED_FILES) {
        if (!files.has(name)) {
            fail(`Missing required file: ${name}`)
        }
    }

    validateCss(files.get("style.css"))
    validateJavaScript(files.get("script.js"))

    return {
        ...data,
        files: REQUIRED_FILES.map((name) => ({
            name,
            content: files.get(name)
        }))
    }
}
