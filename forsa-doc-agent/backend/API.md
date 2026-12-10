# Chat Agent API

## 1. Frontend → Backend (yours, suggested shape)
```json
POST /your-chat-endpoint
{ "conversation_id": "abc123", "message": "What's my order status?" }
```
Backend loads the stored history for that conversation, then calls our service.

## 2. Backend → Agent service (ours)
```
POST http://<host>:8000/chat
X-API-Key: <key>   (backend only, never the frontend)
```
```json
{
  "conversation_id": "abc123",
  "message": "What's my order status?",
  "history": [{ "role": "user", "content": "Hi" }, { "role": "assistant", "content": "Hello!" }]
}
```
Response:
```json
{ "reply": "Your order shipped yesterday.", "conversation_id": "abc123" }
```
Save the message and reply to history, then return the reply to the frontend.

## 3. Example
Request (second turn of a conversation, so `history` holds the first exchange):
```bash
curl -X POST http://localhost:8000/chat \
  -H "Content-Type: application/json" \
  -H "X-API-Key: $SERVICE_API_KEY" \
  --max-time 130 \
  -d '{
    "conversation_id": "conv_8f3a21",
    "message": "What are the installment plans and limits?",
    "history": [
      { "role": "user", "content": "What is Forsa?" },
      { "role": "assistant", "content": "Forsa is a financing service that lets you shop now and pay later through installment plans at participating merchants." }
    ]
  }'
```
Response `200 OK`:
```json
{
  "conversation_id": "conv_8f3a21",
  "reply": "Forsa offers installment plans from 3 to 61 months, with a financing limit from EGP 3,000 to EGP 250,000 depending on your eligibility and credit assessment."
}
```
The reply text comes from the LLM, so the wording will vary between calls.

Error responses all have a `detail` field:
```json
// 401 Unauthorized: missing or wrong X-API-Key
{ "detail": "Invalid API key" }

// 422 Unprocessable Entity: e.g. empty "message"
{ "detail": [{ "type": "string_too_short", "loc": ["body", "message"], "msg": "String should have at least 1 character", "input": "", "ctx": { "min_length": 1 } }] }

// 502 Bad Gateway: the LLM returned an error
{ "detail": "Agent error: ..." }

// 504 Gateway Timeout: the LLM did not answer in time
{ "detail": "Agent timed out" }
```

## 4. Shortcut buttons
The buttons shown under the welcome message. Fetch them when the chat opens instead of hardcoding them; when one is tapped, send its `label` as the `message` of a normal `/chat` call.
```
GET http://<host>:8000/shortcuts?lang=en
X-API-Key: <key>   (backend only, never the frontend)
```
`lang` is `en` (default) or `ar`: use the language the app is set to.

Example:
```bash
curl "http://localhost:8000/shortcuts?lang=ar" -H "X-API-Key: $SERVICE_API_KEY"
```
Response `200 OK`:
```json
{
  "language": "ar",
  "shortcuts": [
    { "id": "about", "label": "نبذة عن فرصة" },
    { "id": "activation", "label": "تفعيل الحساب ونقاط التفعيل" },
    { "id": "fees", "label": "الرسوم والمصروفات" },
    { "id": "installments", "label": "الأقساط وطرق السداد" },
    { "id": "documents", "label": "شهادة المخالصة وشهادة المديونية" },
    { "id": "offers", "label": "العروض والخصومات" },
    { "id": "support", "label": "الشكاوى وخدمة العملاء" },
    { "id": "shopping", "label": "الشراء والتجار" }
  ]
}
```
With `lang=en` the labels are English (`"About Forsa"`, `"Fees & Charges"`, ...). Show the buttons in the order given. `id` is stable, so use it as the button key or for analytics; the labels may change.

Errors: 401 bad key, 422 `lang` not `en` or `ar`, 500 `{ "detail": "Shortcuts not available" }` if the shortcuts file is missing or invalid.

The buttons come from `backend/shortcuts.json` (or the file `SHORTCUTS_FILE` points to). Edit it to add, remove or reorder buttons; the next request returns the change, no restart needed.

## Notes
- Stateless: send the full previous history every time, oldest first, without the new message. `history` and `conversation_id` are optional.
- `/chat` errors: 401 bad key, 422 bad body, 502/504 LLM failed or timed out.
- Set the client timeout to 130 seconds or more.
