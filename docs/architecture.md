# Mail Room: architecture

What it does stands in [design.md](design.md). Node 24, TypeScript that runs as it is, no packages, no build.

```
Desk                                          Attic
mailroom laptop  ── ssh, one per host ──►  mailroom listen
   asks the browser, ssh, rsync     ◄── stdout, lines of JSON ──   reads requests/
                                     ── stdin, lines of JSON ──►   writes answers/
                                                                    ▲
                                              mailroom open, give ──┘ write a request, wait for the answer
```

## Why it is so

- **stdin and stdout carry the talk,** because some virtual machines refuse `ssh -R` with a Unix socket. Forwards that are added to a living connection worked on all that were tried.
- **A request is a file.** It outlives a sleeping Desk, a cut and a restart with no more machinery.
- **Everything that Attic sends is untrusted on Desk.** A line has a largest length, and an unknown one is dropped. Address, port and name are checked again, and go to other programs as one argument, never through a shell. The path for rsync holds only plain characters, because a remote shell may read it.
- **An address may hold a one-time code.** It leaves the disk of Attic with the answer, or with the next command of Mail Room after its 10 minutes *(only `status` and `listen` do so yet)*, and never comes into a file or a log of Desk.

## The talk

| From | Line | Means |
|---|---|---|
| Attic | `{"t":"ready","data":<path>}` | I listen, and my requests lie there |
| Desk | `{"t":"hello"}`, then `{"t":"beat"}` every 15 s | I am here. After 40 s without one, Desk counts as away |
| Attic | `{"t":"request","request":{"id","created","kind":"open","url"}}` or `{…"kind":"give","name"}` | do this |
| Desk | `{"t":"answer","id","ok","text"}` | done or refused, in words for the agent |
| Attic | the same with `"kind":"show","port","to"`, `"kind":"hide","port"` or `"kind":"take","name"` *(not built yet)* | forward it, end that, list or send what lies for agents |
| Attic | `{"t":"shown","ports":[{"port","to"}]}` after each `hello` *(not built yet)* | all that is to be forwarded from now on |
| Desk | `{"t":"watch","port"}` | tell me when it stops listening |
| Attic | `{"t":"closed","port"}` | it did |

Each side drops a line that it does not know, so the two may differ by a version. A second `listen` replaces the first. What `give` hands over lies as a link at `<data>/give/<id>/item`.

## Where things lie

`~/.oma/mail-room/`, or `MAILROOM_HOME`: `config` (`laptop.json`), `data` (requests, answers, what Desk finished), `cache` (sockets of SSH), `program`. Folders 0700, files 0600. That path holds no space, for the sake of SSH and rsync.

## The path says what a file is

The first version lies flat in `src/`. It moves into these places before anything is added to it *(not built yet)*.

| Type | Path | What it is | May use |
|---|---|---|---|
| `domain` | `src/domain/` | what Mail Room knows: which address may be opened, plain names, settings, the lines of the talk, how old is too old. Pure | domain |
| `port` | `src/ports/<port>.ts` | one thing that is outside, as a type in the words of Mail Room | domain |
| `use-case` | `src/host/`, `src/laptop/` | what one side does: a command of the agent, the listening, a request on Desk, the connections. Gives back a result or a refusal in words | domain, port, use-case |
| `adapter` | `src/adapters/<port>/` | the real side of one port | domain, port, adapter |
| `composition` | `src/app.ts` | `makeHost(ports)` and `makeLaptop(ports)`. The program and the world both call them | domain, port, use-case |
| `program` | `src/main.ts` | reads the command line and hands in the real sides. `bin/` finds Node for it | domain, composition, adapter |
| `world` | `sim/` | the simulated sides in `sim/ports/<port>.ts`, the world, its moves | domain, port, composition, world |
| `behaviour-test` | `test/behaviour/` | both halves in a world, in one process | domain, world |
| `contract` | `test/contracts/<port>.test.ts` | what a port promises, run on both of its sides | domain, port, adapter, world |
| `whole-test` | `test/smoke/` | the shipped program from outside, a few runs | whole-test |

`src/host/` and `src/laptop/` do not use each other. What both need is in the domain.

| Port | Is |
|---|---|
| `clock` | the time, a pause, waiting until something is so, a new id |
| `mailbox` | requests, answers, what is shown and the last beat, on Attic |
| `listeners` | who listens on a port of this computer |
| `pages` | whether a page answers |
| `network` | Tailscale: is it there, share a port, end that |
| `files` | what an agent gives, and the place where a taken thing goes |
| `line` | the lines of the talk, as Attic sees them |
| `hosts` | Desk's connections: open one, its lines, that it ended, forward a port, fetch and send files |
| `browser` | opens a page for the person |
| `box` | the folder of the person: put into it, list and read what is for agents |
| `finished` | which requests Desk has done |

## Rules of the law

| Rule | Why |
|---|---|
| `nothing-from-outside` in `domain`, `port`, `use-case`, `composition` and `world` | what reaches a file, the network or `process` cannot run in a world |
| `time-and-chance-through-ports` everywhere but in `src/adapters/clock/` and `program` | sleep, 10 minutes and 40 seconds are the heart of Mail Room, and a test has to move them |
| `port-has-two-sides` for each port: an adapter, a simulated side and a contract that names both | otherwise the world behaves as we wish and not as SSH does |
| `tests-never-wait` in all tests | a pause is too long on one computer and too short on another |
| `invented-only` in `sim/` and `test/` | this repository is public, and a world must not reach anybody |

## The world *(not built yet)*

One laptop, Desk, and two hosts, Attic and Cellar, in one process, with nothing real behind them. The code of Mail Room in it is the real one.

- **Marta** has a browser on Desk, a box, and an account at a made-up sign-in page. When she signs in, the page sends her browser to the return address, on Desk. What answers there is whatever is forwarded to that port: the tool on Attic that waits for it, or nobody.
- **A tool** on Attic or Cellar starts a sign-in, waits on a port, and is signed in or gives up. **A program** there shows a page on a port.
- **Moves:** an agent types any `mailroom` command on either host; a tool starts a sign-in; Marta signs in, puts something into `For agents`, looks into the box; Desk sleeps and wakes; a connection breaks and is allowed again; a host restarts; the service of Desk restarts; the clock moves on. A slow operation can be held and released.
- **After each move** it holds: no page opens twice for one request; no forward lives without a cause; a host sees nothing of the other's; nothing of Marta's is gone or written over; each request is answered, waits or has run out.
- **By hand:** `node sim/main.ts` takes one move per line and says what each one sees. An agent explores with it. It writes a journal, and a journal is played again with `node sim/main.ts play <journal>`.

## Tests

By the skill Proving Ground, but nobody plants faults. What Mail Room does is tested in the world. Its three standing tests are there: two at once with one operation held, a stop at each write and each slow operation, and data that an older version saved. The contract of `hosts` runs on its real side against an SSH server of its own in a temporary folder, where one is installed. Real sleep, a real browser and a real sign-in are tried live.
