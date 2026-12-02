# A feedback endpoint for Ready Room

Ready Room shows a project's user feedback on its Feedback page and hands it to the crew to triage. It does not collect feedback or keep its text: your app keeps both, and serves the feedback to Ready Room from one endpoint. This document is what that endpoint has to do. Any stack can serve it.

## The request

Ready Room sends:

```http
GET https://your-app.example/api/feedback?limit=100&since=<cursor>
Authorization: Bearer <token>
Accept: application/json
```

- `limit` is the most items to answer with. Ready Room asks for 100.
- `since` is a cursor your endpoint gave out earlier. Answer with the items that come after it. Without `since`, start from your oldest item.
- The URL you give Ready Room has no query string of its own; Ready Room adds these two.

The token is a long random string you make, for example with `openssl rand -base64 32`. Your endpoint compares it with its own copy, in constant time where your language offers it, and answers `401` to any request without it. Use a token for this endpoint alone.

## The answer

Answer `200` with a JSON body:

```json
{
	"items": [
		{
			"id": "c2a7f1e0-5b1d-4f43-9b49-3cc6d1e0a7f2",
			"created_at": "2026-11-23T05:00:00Z",
			"kind": "bug",
			"message": "The review button did nothing on my phone.",
			"page": "/learn/hi/review",
			"lang": "hi",
			"user": "u_7f3a",
			"link": "https://your-app.example/admin/feedback/c2a7f1e0"
		}
	],
	"next": "eyJhdCI6IjIwMjYtMTEtMjNUMDU6MDA6MDBaIiwiaWQiOiJjMmE3In0"
}
```

| Field        | Required | What it is                                                                                                                                                                                                          |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | yes      | The item's id in your app. Unique and stable: 1 to 128 printable ASCII characters, no spaces. A UUID or a number as a string is fine.                                                                               |
| `created_at` | yes      | When it was sent, as an ISO 8601 date and time with a time zone, such as `2026-11-23T05:00:00Z`. Ready Room refuses an answer with an item whose `id`, `created_at` or `kind` it cannot read, and says which field. |
| `kind`       | yes      | A lowercase word of up to 32 letters, digits, `_` or `-`. Ready Room has names for `bug`, `feature` and `library`, and shows any other kind as you wrote it.                                                        |
| `message`    | yes      | What the person wrote. Ready Room shows the first 4,000 characters.                                                                                                                                                 |
| `page`       | no       | The page or URL it was sent from, as text. Ready Room shows the first 500 characters and never links it.                                                                                                            |
| `lang`       | no       | A language tag, such as `hi` or `pt-BR`.                                                                                                                                                                            |
| `user`       | no       | An opaque reference to the sender that means something in your app, such as an id or a username, or `null` for someone signed out. Ready Room shows the first 128 characters. Never an email address or a name.     |
| `link`       | no       | An `https` link to the item in your own admin, where you can read it in full and reply. Ready Room shows it as "Open in the project, to reply".                                                                     |

`next` is the cursor that comes after the last item of this answer. Ready Room sends it back as `since` to ask for what follows. When the answer has no items, `next` is `null`.

Leave out reply email addresses and anything else Ready Room does not need. Fields not in the table are dropped unread.

### Order and cursors

- Answer items oldest first, by `created_at` and then `id`.
- Answer exactly `limit` items while more remain. A shorter answer tells Ready Room it has reached the end.
- A cursor stays valid for good. Ready Room keeps the furthest cursor before which every item is triaged and more than 30 days old, and starts from it on later reads, months later if need be. An item sent after a cursor was given must come after that cursor.
- The simplest cursor that keeps these rules encodes the last item's `created_at` and `id`, for example as base64 of `2026-11-23T05:00:00Z|c2a7f1e0`, and the query is `where (created_at, id) > (:at, :id) order by created_at, id limit :limit`. Ready Room never reads inside a cursor.

## Limits

- Serve it over HTTPS. Ready Room refuses an `http` URL, except to `localhost` for local development.
- Do not redirect. Ready Room does not follow redirects; give it the final URL.
- Answer within a few seconds. Ready Room allows 15 seconds for all the pages of one read.
- Keep an answer under 1 MB. Ready Room refuses a larger one.
- Ready Room reads up to 20 pages each time its Feedback page loads, and stops after 5 that hold something the crew has not triaged.

Ready Room treats every field as text that a stranger wrote. It shows it as text, never as HTML, and the crew's triage run reads it with no tool that can act on it.

## Connecting it to Ready Room

1. Deploy the endpoint with its token.
2. Give Ready Room the same token as a Worker secret named `FEEDBACK_TOKEN_` and the project's key in capitals, with dashes as underscores. For the project `sunlo`:

   ```bash
   wrangler secret put FEEDBACK_TOKEN_SUNLO
   ```

3. On Ready Room's Feedback page, open the project's "Feedback source" and save the endpoint's URL.

The page then lists the project's feedback, or says why it could not read it.

## Trying it locally

`scripts/fake-feedback-endpoint.ts` in Ready Room's repository is a small endpoint that follows this document, with a few sample items. Serve it with:

```bash
node --experimental-strip-types scripts/fake-feedback-server.mjs
```

Then add `FEEDBACK_TOKEN_<KEY>=dev-feedback-token` to `.dev.vars`, start `pnpm dev`, and set the project's source to `http://127.0.0.1:8790/feedback`.

To check your own endpoint:

```bash
curl -H "Authorization: Bearer $TOKEN" "https://your-app.example/api/feedback?limit=2"
curl -H "Authorization: Bearer $TOKEN" "https://your-app.example/api/feedback?limit=2&since=<next from the first answer>"
```
