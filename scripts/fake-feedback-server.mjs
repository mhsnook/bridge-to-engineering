// Serves scripts/fake-feedback-endpoint.ts on http://127.0.0.1:8790/feedback,
// for trying the Feedback page with `pnpm dev`. Run it with
// `node --experimental-strip-types scripts/fake-feedback-server.mjs`, set the
// project's source to that URL, and put the token in .dev.vars as
// FEEDBACK_TOKEN_<KEY>=dev-feedback-token.
import { createServer } from 'node:http'
import { fakeFeedbackEndpoint } from './fake-feedback-endpoint.ts'

const port = Number(process.env.PORT ?? 8790)

createServer((req, res) => {
	const request = new Request(`http://localhost:${port}${req.url}`, {
		method: req.method,
		headers: Object.entries(req.headers).flatMap(([name, value]) =>
			value === undefined ? [] : [[name, String(value)]]
		),
	})
	const response = fakeFeedbackEndpoint(request)
	res.writeHead(response.status, Object.fromEntries(response.headers))
	response.text().then((body) => res.end(body))
}).listen(port, '127.0.0.1', () => {
	console.log(`Fake feedback endpoint at http://127.0.0.1:${port}/feedback`)
})
