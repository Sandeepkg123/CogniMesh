import { Annotation } from "@langchain/langgraph";


export const agentState=Annotation.Root({
    prompt:Annotation(),
    aiResponse:Annotation(),
    agent:Annotation(),
    conversationId:Annotation(),
    searchResults:Annotation(),
    images:Annotation(),
    artifacts:Annotation(),
    userId:Annotation(),
    file:Annotation(),
    // Set by agents when they fail. Must be declared, or LangGraph drops them
    // and failures are saved and charged as normal answers.
    failed:Annotation(),
    errorMessage:Annotation()
})  