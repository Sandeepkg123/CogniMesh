import test from "node:test"
import assert from "node:assert/strict"
import { StateGraph } from "@langchain/langgraph"
import { agentState } from "../graph/state.js"

// LangGraph silently drops keys that are not declared on the state. Agents
// signal failure with `failed`/`errorMessage`; if those were dropped, the
// controller would save and charge failures as normal answers, and the chat
// node would run after a failed search.
test("failure flags survive graph state updates", async () => {
    let seenByNextNode

    const graph = new StateGraph(agentState)
        .addNode("fail", (state) => ({
            ...state,
            aiResponse: "boom",
            failed: true,
            errorMessage: "boom"
        }))
        .addNode("next", (state) => {
            seenByNextNode = state.failed
            return state
        })
        .addEdge("__start__", "fail")
        .addEdge("fail", "next")
        .addEdge("next", "__end__")
        .compile()

    const result = await graph.invoke({ prompt: "hi" })

    assert.equal(seenByNextNode, true)
    assert.equal(result.failed, true)
    assert.equal(result.errorMessage, "boom")
})
