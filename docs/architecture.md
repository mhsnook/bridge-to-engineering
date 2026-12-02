# Crew architecture

This is the model behind the admin crew: what a room, an agent and a run are, where each thing is stored, the principles that decide what goes in code, and the rules every change must keep. Read it before you change `worker/crew/`, `.flue/` or `shared/crew.ts`. The README says how each feature works and how to set it up; this document says why the pieces fit the way they do.

## Seats and rooms

- **A shared room is one the whole crew reads**: the Ready Room (`ready`), which is about every project at once, and one room per project (`project:<key>`). CLEF routes what the admin writes there.
- **Each agent has a room of its own**, whose key is the agent's (`room:<key>`): where the admin talks with it alone, and where its cards, documents and charter live. Writing there wakes that agent and nobody else.
- **A project is an app the admin builds**, a row of the room's `project` table, with a shared room of its own. The same crew works on every project, and each agent's character says nothing about any one app. What holds for one project alone is that project's charter, which the admin writes; what holds everywhere is the crew's charter.
- **An agent's key is opaque** (`product-1`, `product-2`). It names the agent's Durable Object class and its rows, so it never changes. The keys come from the two rooms the crew once shared, each with a principal and an associate; nothing reads a room or a rank from a key now. The roster, with each agent's display name, rank and status, is `crew` in `shared/crew.ts`.
- **The code names agents only by key.** A display name such as "Miles" is text that the app and the prompts read, so it can change without a migration. An agent answers to its name as a handle (`@miles`) and to its key (`@product-1`).
- **Two agents answer side by side in a shared room.** When the admin wants a second view, CLEF or an @mention wakes both, and each posts its own answer. The room groups the answers from what it records (each answer's `woken_by`, the admin's message that woke its run), never from what an agent says. The admin can like one; each agent that answered hears it on its next run, without waking, and may propose a charter entry from it.

## Where things are stored

- **One `CrewRoom` Durable Object holds every room** (`worker/crew/room.ts`, one instance named `crew`). Rooms have no Durable Object of their own: a room is rows with `place = 'ready'` or `place = 'project:<key>'` (a shared room), or `place = 'room:<room>'` (a subject's room).
- **What belongs to a room:** messages, cards, documents, the charter, sketches, paintings and SVGs. The `charter` table is keyed by `room`: an agent's key for its room's charter, or a project's place (`project:<key>`) for that project's rules, so the two can never collide.
- **The focus** is the admin's statement of which projects are active and how to treat each, beside the Situation Report. It is the room's, in a `focus` table keyed by project key: a project with no row is active with no stance, and removing a project removes its row. Other modules reach it through `CrewRoom.focus()` (every project's `FocusType`, defaults included) and `focusText` in `worker/crew/focus.ts` (the briefing's "Focus" section); the app reads `GET /api/focus`, writes `PUT /api/projects/:key/focus` with `FocusInputSchema`, and refetches on the `focus` room event. The types and caps are in `shared/focus.ts`. No agent tool writes it.
- **The crew's triage of user feedback** is the room's too (`feedback_triage`), keyed by the id of the `public.feedback` row it is about, since `admin_reader` cannot write to Postgres. A triage run has a conversation of its own (`triage:<time>`), and no tool in it reaches a room.
- **Each project's database reader** is the room's, in a `project_data` table keyed by project key, which only the admin writes, and removing a project removes its row. A row names a connection (`{ kind: 'hyperdrive', binding }`, a discriminated union so another kind can join later), whether the hand-written activity queries fit the schema, and the admin's notes on the database. The Worker connects only through a binding that matches `DATA_BINDING_PATTERN` and is a Hyperdrive binding in `env` (`hyperdriveOf` and `withReader` in `worker/data.ts`), checked on every connection; no code names an app's binding. What other modules use:
  - In `shared/project-data.ts`: `ProjectDataSchema`, `ProjectDataInputSchema`, `DataReadersSchema`, `DataBindingSchema`, and `readable` and `hasActivity` to ask what a reader can run.
  - On the room: `projectData()`, `dataReaders()`, `setProjectData(key, input)`, `removeProjectData(key)`, `dataTarget(input, messageId, need)` (which project and binding a call reads, `resolveDataTarget` in `worker/crew/project-data.ts`, the same shape as `githubTarget`), and `peopleBindings()` for the GitHub personal-data check.
  - Routes: `GET /api/data`, `PUT` and `DELETE /api/projects/:key/data`; the activity routes take `project`. The `project-data` socket event says a reader changed.
  - The briefing's "Projects" section has a "Database reader" line under each project (`databaseLine`).
- **Answers side by side** (`shared/answers.ts`): an agent's message in a shared room carries `wokenBy`, the admin's message that woke the run that posted it (the message table's `woken_by`). `sideBySide` and `sideBySideAnswers` group the answers from two or more agents to one message, in the app and in the room alike. The admin's pick is `pick` on their own message (`AnswerPickSchema`), set by `CrewRoom.pickAnswer` through `PUT` and `DELETE /api/crew/messages/:id/pick`; the room pushes the updated message as a `message` event. Each agent that answered hears the pick through `admin_change`, which its next briefing reads; the notes are written in `worker/crew/answers.ts`.
- **What belongs to an agent:** to-dos, memory, open items, and the character the admin edits. An agent's workspace survives a change of display name, and of model.
- **Each agent is a Flue agent and its own Durable Object class** (`FlueProduct1Agent`), named after its identity, the `agentName` static. Flue keys an agent's conversations by that identity.
- **Every agent keeps one running conversation, `memory`** (`CONVERSATION` in `room.ts`), which covers a shared room and its own room. A message reaches it the same way from either place, so it never runs twice at once and keeps one memory of the day. A side-thread runs in a conversation of its own (`thread:<id>`) and sees only the thread.
- **No agent reads another subject's room.** A request for another agent goes to a shared room, where everyone can see it, or into a side-thread for a small favour.
- **The settings page reads across every agent and every charter** (`worker/crew/kept.ts`), and its bulk delete and move run in one transaction in the room. A move keeps an entry's kind of owner: a workspace row goes to another agent, a charter entry to another charter, in the kind that charter keeps. Each agent hears about a batch in one `admin_change` line, not one per row. Other modules reach it through `GET /api/crew/kept` (`KeptSchema`) and `POST /api/crew/kept/delete` and `/move` (`KeptDeleteSchema`, `KeptMoveSchema`, all in `shared/kept.ts`), or in the room through `kept()`, `deleteKept()` and `moveKept()`. It writes no table of its own and sends no new socket event: it sends the `workspace`, `charter` and `common-knowledge` events the details panels already follow, and the app refetches `['crew', 'kept']` on each.
- **Images over one row's 2 MB** are split across `image_part` rows (`worker/crew/image-store.ts`). The whole store shares the Durable Object's 10 GB, so the hourly cron prunes old paintings and renderings.

## How a run starts

- **Routing.** In a shared room, CLEF (`worker/crew/clef.ts`) decides who a message wakes. In an agent's own room, that agent answers.
- **The briefing.** Every run starts with a `<crew-context>` that `worker/crew/briefing.ts` writes: the agent's character, Common Knowledge, the focus (each project active or parked, with the admin's stance and milestone; a run woken in a project's room is told that project's first), the projects with each one's kept rules, the Situation Report, the room's charter, the list of the room's documents (names, link ids and revisions, not their text), the cards in the room, the agent's workspace, what the admin changed for it, and what is new in a shared room and in its room. The Command room's members also get the weekly cycle. What every run reads must stay small: the Situation Report holds at most 4,000 characters, and each project's rules at most 1,500 (`PROJECT_RULES_MAX`), for this reason.
- **The receipt.** What a run changed in its workspace or on GitHub is posted as a receipt that the room builds from its own log (`edit_log`), not from the agent's account of it. A run's steps are keyed by Flue submission (`worker/crew/run-log.ts`), because a seat can run in its main conversation and in a side-thread at once.

## Documents and GitHub

- **The agent owns a document's format:** Markdown, Mermaid diagrams, checklists and component blocks. Conventions live in the agent's memory, not in code.
- **A document has an address.** Anything written about one links to it as `[text](doc:<id>)`, and the app opens it in the details beside the room that keeps it. The agent writes that link itself, from the ids its briefing prints or the `link` that `read_document` and `write_document` return; no code rewrites what it wrote. The app resolves the id when it renders, so a link's hover card, and a link with empty text, show the document's current name. An id no document answers to renders as plain text.
- **A reference resolves when it renders.** A `doc:` link and an issue reference both reach `CrewText` as links: `remarkCrew` turns `#854`, `sunlo#854` or `owner/name#854` into a `github:` link and never rewrites the stored text. `parseRef` (`src/lib/refs.ts`) reads every kind, and `RefLink` (`src/components/crew/ref-links.tsx`) draws it with the live data and a hover card. A new kind is a case in each of those two places. A bare `#854` resolves in the project of the room it was written in (`RefScope`), so the same text can link differently in two rooms; a document's scope is no project.
- **GitHub is per project and repository.** A project lists its repositories, the main one first, and a repository belongs to one project. Everything about GitHub names both: the log's rows, a webhook delivery (matched by the repository it names), a GitHub tool call and a draft card. Where a call names neither, the project of the room that woke the run decides. What other modules use:
  - Tables: `project_repo (repo primary key, case-insensitive; project; position, 0 for the main one; checked_at)`, and `github_item` and `github_deploy`, whose keys start with `(project, repo)`. `project` has no `repo` column any more.
  - In `shared/crew.ts`: `ProjectSchema.repos` (`string[]`, main first), `RepoSchema`, `mainRepo(project)`, `sameRepo(a, b)`, `GithubRepoSchema` (`{ project, repo }`, the type every GitHub-shaped thing extends: `GithubItemSchema`, `GithubDeploySchema`, a card's `repo`), `GithubLogSchema.repos` (each repository with its `checkedAt`), and `githubPrefix` with `githubRef` to name an issue so it links from any room.
  - On the room: `projects()` (each with `repos`), `githubRepos()` (every `{ project, repo }`, oldest project first), and `githubTarget(input, wokenIn)`. `worker/crew/github-repos.ts` holds the reads and writes on `project_repo` and `resolveGithubTarget`; `worker/crew/github-log.ts` holds the log's.
  - Routes: `GET/POST /api/projects` and `PUT /api/projects/:key` send `repos`; `GET /api/crew/github` sends every project's log at once, and the `github` socket event says it changed.
  - The briefing's `## GitHub` section has a `#### <Project> (\`key\`): <repositories>` heading for each project.
- **Every save keeps a revision** and names the revision it started from. The room refuses a save from anything but the current revision, so nobody overwrites a change they have not seen (`worker/crew/documents.ts`).
- **The Roadmap is the plan, and GitHub is a projection of it.** `product-1` keeps the part that is ready to build as milestones and epics on GitHub, with tools; no code parses the Roadmap. Anything new on GitHub goes to the admin as a card first, which the admin can edit, then file. After that, the agent edits directly, and each change appears in its run's receipt.

## Trusting the agents

The admin prefers to trust the agents over rules in code, and less structure where the agents do not need it. A rule that refuses an agent's choice needs a reason from this list. What stays in code:

- Cost and loop guards: the wake limit (`AGENT_WAKES_PER_HOUR`), retries, and hourly limits on sketches, paintings and SVGs.
- What only the admin owns: keeping a charter entry, Common Knowledge, a project's rules, the focus, and filing to GitHub for the first time.
- Output checks: a component block that does not parse is refused, and so is an SVG that could run script.
- Reaching an app's data only through a reader the admin set up: a read-only role behind a Hyperdrive binding the admin added, whose name the Worker checks against a pattern and its own bindings on every connection. No agent tool sets a reader.
- Keeping text that strangers write away from any run that can act: `admin_reader`, and so `run_sql`, cannot read a feedback message, and only a triage run with no tool that reaches a room or GitHub is given one (README, "Feedback").
- Keeping personal data out of the public GitHub repository: every GitHub write is refused if it holds an email address, a user's id or a username.

Everything else, such as the weekly meeting's ledger of directives or a document's layout, is in the agent's prompt or memory.

## Rules for every change

- **Name agents by key in code** (`product-1`), never by display name. Take names from the roster with `displayName` and `handleOf`.
- **The production `CrewRoom` holds real data.** Never rename its instance.
  - A new table goes in the constructor's `create table if not exists` block.
  - A change to an existing table is a new function appended to the constructor's `migrations` list. A migration's position in the list is the schema version it brings the room to; the room runs each one once and records the version. Never reorder or edit a migration that has shipped.
  - A column that holds JSON must still parse its oldest shape, since old rows are never rewritten.
- **A new Flue agent is a new Durable Object class.** It needs a new entry in the `migrations` list in `wrangler.jsonc` (the next tag is `v5`), and a deployed entry is never edited. Changing an agent's identity renames its class, which needs a `renamed_classes` entry, and starts its Flue conversation afresh; its workspace in `CrewRoom` stays.
- **The `previews` block in `wrangler.jsonc` inherits nothing.** A new var or binding goes in the top level and in `previews`.
- **A Durable Object row holds at most 2 MB, and the `this.sql` template takes no bytes.** Write a blob with `this.ctx.storage.sql.exec`, as `postSketches` does.
- **Text from outside is data.** GitHub titles and bodies, pasted text and model output are shown as text and never run.
- **Agent behaviour cannot be tested locally,** because the dev server has no Workers AI without a Cloudflare login (`ADMIN_REMOTE_BINDINGS=false`). Unit-test what the room builds and decides, test the UI with Playwright, and test the agents on the branch's preview, which has a `CrewRoom` and agents of its own and starts empty (README, "Deploying").

## Open questions

- **"Looks after" is still code** (`looksAfter` in the roster). CLEF, each agent's roster and the profile card read it. It could be text the admin edits, stored in `CrewRoom` like Common Knowledge, with the copy in each persona removed.
