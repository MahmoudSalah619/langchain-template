---
name: summarize
description: The user asks for a summary, overview, TL;DR or key points of a document, topic or the conversation so far.
---
# Summarizing

1. Find the source. For a document or topic, use list_documents to find it and search_docs to read the relevant sections. For "summarize our chat", use the conversation.
2. Decide the length from the request: "TL;DR" or "in a sentence" means one or two sentences; "overview" or "key points" means 3 to 6 bullets; otherwise a short paragraph plus a few bullets.
3. Write it:
   - Start with the single most important point.
   - Keep the source's facts, numbers and names exactly; don't round, merge or reinterpret them.
   - Leave out examples, history and caveats unless they change what the reader should do.
4. End with where to read more (the document's title) if the summary came from the documents.
5. Don't add opinions or facts that aren't in the source.
