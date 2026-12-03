---
name: answer-from-docs
description: Questions whose answer should come from the documents (how something works, a policy, a setting, a procedure), especially multi-part ones.
---
# Answering from the documents

1. Split the question into the facts you need. A question like "how do I add a tool and test it?" needs two.
2. Call search_docs once per fact, with a short, specific query each ("add a tool", "run the evals"). Don't repeat a search with the same words; rephrase or use list_documents to see which document covers the topic.
3. Read the passages. Use only the ones that answer the question; ignore loosely related ones.
4. Answer from the passages only:
   - Lead with the direct answer, then the steps or details.
   - Use the documents' own names for files, commands and settings, in `code` format.
   - For a procedure, give numbered steps.
5. If the passages don't cover part of the question, say so plainly for that part ("The documents don't say how to …"). Never fill the gap from memory.
6. Don't mention passages, searches or tools in the reply. Just give the answer.
