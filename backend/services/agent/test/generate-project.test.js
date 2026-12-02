import test from "node:test"
import assert from "node:assert/strict"
import { generateValidProject } from "../utils/generateProject.js"

const validProject = {
    files: [
        {
            name: "index.html",
            content: "<!doctype html><html><body><div id=\"app\"></div></body></html>"
        },
        {
            name: "style.css",
            content: "body{background:linear-gradient(#0f172a,#312e81)}.calculator{width:380px}"
        },
        {
            name: "script.js",
            content: "document.getElementById('app').textContent = 'ok'"
        }
    ]
}

function response(content, finishReason = "stop") {
    return {
        content,
        response_metadata: { finish_reason: finishReason }
    }
}

test("retries once with the validation error after malformed CSS", async () => {
    const invalidProject = structuredClone(validProject)
    invalidProject.files[1].content = ".bg-image{background:url('https://images.unsplash.com/photo-1?au.display{color:red}"

    const prompts = []
    const responses = [
        response(JSON.stringify(invalidProject)),
        response(JSON.stringify(validProject))
    ]

    const llm = {
        invoke: async (prompt) => {
            prompts.push(prompt)
            return responses.shift()
        }
    }

    const result = await generateValidProject(llm, "base prompt")

    assert.equal(prompts.length, 2)
    assert.equal(prompts[0], "base prompt")
    assert.match(prompts[1], /rejected by artifact validation/)
    assert.match(prompts[1], /style\.css is invalid/)
    assert.deepEqual(result.files, validProject.files)
})

test("retries when the model reports a length finish reason", async () => {
    const responses = [
        response("", "length"),
        response(JSON.stringify(validProject))
    ]

    const llm = {
        invoke: async () => responses.shift()
    }

    const result = await generateValidProject(llm, "base prompt")

    assert.deepEqual(result.files, validProject.files)
})

test("fails after two invalid generations", async () => {
    const invalidProject = structuredClone(validProject)
    invalidProject.files[2].content = "const = ;"

    const llm = {
        invoke: async () => response(JSON.stringify(invalidProject))
    }

    await assert.rejects(
        () => generateValidProject(llm, "base prompt"),
        /script\.js has a syntax error/
    )
})
