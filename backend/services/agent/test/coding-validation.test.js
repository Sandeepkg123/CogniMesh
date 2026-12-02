import test from "node:test"
import assert from "node:assert/strict"
import {
    ArtifactValidationError,
    validateGeneratedProject
} from "../utils/validateProject.js"

function createProject(overrides = {}) {
    return {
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
        ],
        ...overrides
    }
}

test("accepts a complete project", () => {
    const result = validateGeneratedProject(createProject())

    assert.equal(result.files.length, 3)
    assert.deepEqual(result.files.map((file) => file.name), [
        "index.html",
        "style.css",
        "script.js"
    ])
})

test("rejects the truncated CSS that caused the broken calculator", () => {
    const project = createProject()
    project.files[1].content = ".bg-image{background:url('https://images.unsplash.com/photo-1579546929518-9e396f3cc809?au.display{color:red}"

    assert.throws(
        () => validateGeneratedProject(project),
        (error) => {
            assert.ok(error instanceof ArtifactValidationError)
            assert.match(error.message, /style\.css is invalid/)
            return true
        }
    )
})

test("rejects JavaScript syntax errors", () => {
    const project = createProject()
    project.files[2].content = "const = ;"

    assert.throws(
        () => validateGeneratedProject(project),
        (error) => {
            assert.ok(error instanceof ArtifactValidationError)
            assert.match(error.message, /script\.js has a syntax error/)
            return true
        }
    )
})

test("compiles JavaScript without executing it", () => {
    const project = createProject()
    project.files[2].content = "throw new Error('must not execute during validation')"

    assert.doesNotThrow(() => validateGeneratedProject(project))
})

test("rejects missing required files", () => {
    const project = createProject()
    project.files = project.files.filter((file) => file.name !== "style.css")

    assert.throws(
        () => validateGeneratedProject(project),
        (error) => {
            assert.ok(error instanceof ArtifactValidationError)
            assert.match(error.message, /Expected exactly index\.html, style\.css, script\.js/)
            return true
        }
    )
})

test("rejects extra files outside the supported artifact shape", () => {
    const project = createProject()
    project.files.push({ name: "README.md", content: "# Extra" })

    assert.throws(
        () => validateGeneratedProject(project),
        (error) => {
            assert.ok(error instanceof ArtifactValidationError)
            assert.match(error.message, /Expected exactly/)
            return true
        }
    )
})
