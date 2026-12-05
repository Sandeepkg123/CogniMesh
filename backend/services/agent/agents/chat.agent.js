import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages"
import { getModel } from "../config/llmModels.js"
import { getMemory } from "../config/memory.js"
import { checkCredits, deductCredits } from "../utils/deductCredits.js"
import { checkAgentLimit } from "../config/agentLimit.js"
import { shouldBillChat } from "../utils/agentPolicy.js"
import { fetchChatImages, shouldFetchChatImagesForState } from "../utils/chatImages.js"

export const chatAgent = async (state) => {

   

    // A failed upstream node (search) already holds the error response.
    if (state.failed) return state

    // After a search, the search agent already limited and charged this request.
    const billChat = shouldBillChat(state)

    // Rate-limit and credit failures must propagate so the API can return 429/402.
    if (billChat) {
        await checkAgentLimit(state.userId,"chat")
        await checkCredits(state.userId,"chat")
    }

    try {

    const imageIntent = shouldFetchChatImagesForState(state)
    const imageStartedAt = Date.now()
    let imageFetchMs = 0
    const imagesPromise = imageIntent
        ? fetchChatImages(state.prompt)
            .then((images) => {
                imageFetchMs = Date.now() - imageStartedAt
                return images
            })
            .catch(() => {
                imageFetchMs = Date.now() - imageStartedAt
                return []
            })
        : null
    const hasAttachedImages = imageIntent || (
        Array.isArray(state.images) && state.images.length > 0
    )

         const llm = await getModel("chat")

    const history = await getMemory(state.userId, state.conversationId)

   const searchContext=state.searchResults?`
   Web Search Results:

${JSON.stringify(state.searchResults)}

Answer the user using only the above search results.
`:""


    const systemPrompt = `
    You are CogniMesh, an intelligent AI assistant.

 
    ${searchContext}

    If searchContext exists:

- Use search results to answer.
- Do not mention internal tools.


    Rules:

- For simple questions, greetings, and short queries, respond naturally in plain text.
- For technical, educational, coding, or detailed topics, use clean Markdown.
${hasAttachedImages ? "- The app may display relevant web images with your answer. Do not claim you cannot display images." : ""}


 Formatting:

- Use # for titles and ## for sections.
- Leave a blank line after headings.
- Use bullet points for lists.
- Use numbered lists for steps.
- Use fenced code blocks with language tags for code.
- Keep paragraphs short and readable.
- Never write headings and content on the same line.
- Never generate large walls of text.
`
    const messages = [
        new SystemMessage(systemPrompt)
    ]

    history.forEach(msg => {
        if (msg.role == "user") {
            messages.push(new HumanMessage(msg.content))
        }
        if (msg.role == "assistant") {
            messages.push(new AIMessage(msg.content))
        }
    });

    messages.push(new HumanMessage(state.prompt))





    const response = await llm.invoke(messages)
    const images = imagesPromise ? await imagesPromise : null

    if (billChat) {
        await deductCredits(state.userId,"chat")
    }

    if (imageIntent) {
        console.log(`[chat] images=${images.length} imageFetchMs=${imageFetchMs}`)
    }

    return {
        ...state,
        aiResponse: response.content,
        ...(images ? { images } : {})
    }
    } catch (error) {
        console.log(error)
         return {
            ...state,
            aiResponse:error?.data?.message || "failed to generate chat",
            failed: true
        }
        
    
    }
   
}