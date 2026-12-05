import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import dotenv from "dotenv"
dotenv.config()

export const embeddings = new GoogleGenerativeAIEmbeddings({
  model: "gemini-embedding-001",
  // GOOGLE_API_KEY is the original name; GEMINI_API_KEY works too.
  apiKey: process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
});