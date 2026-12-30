# Mail Room: architecture

What it does stands in [design.md](design.md). Node 24, TypeScript that runs as it is, no packages, no build. The types of `src`, `sim` and `test` are checked beside the law with `npm run types`; `typescript` and `@types/node` are there for that alone.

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
- **Only Mail Room's own forwards.** Marta's SSH config may name forwards for a host. The connection is opened with `ClearAllForwardings`. Every later call on it, `-O forward`, `-O cancel` and the `ssh` of rsync, takes `-F none` and the socket, because it would otherwise read that config again and add or end her forwards.
- **An address may hold a one-time code.** It leaves the disk of Attic with the answer, or with the next command of Mail Room after its 10 minutes, and never comes into a file or a log of Desk.

## The talk

| From | Line | Means |
|---|---|---|
| Attic | `{"t":"ready","data":<path>}` | I listen, and my requests lie there |
| Desk | `{"t":"hello","name"}`, then `{"t":"beat"}` every 15 s | I am here, and you are called so in my settings. After 40 s without one, Desk counts as away |
| Attic | `{"t":"request","request":{"id","created","kind":"open","url"}}` or `{…"kind":"give","name"}` | do this |
| Desk | `{"t":"answer","id","ok","text"}` | done or refused, in words for the agent |
| Attic | the same with `"kind":"show","port","to"`, `"kind":"hide","port"` or `"kind":"take","name"` | forward it, end that, list or send what lies for agents |
| Attic | `{"t":"shown","ports":[{"port","to"}]}` after each `hello` | all that is to be forwarded from now on |
| Attic | `{"t":"dropped","id"}` | nobody wants this `take` any more: end the sending of it and answer nothing |
| Desk | `{"t":"watch","port"}` | tell me when it stops listening |
| Attic | `{"t":"closed","port"}` | it did |

Each side drops a line that it does not know, so the two may differ by a version. A second `listen` replaces the first. What `give` hands over lies as a link at `<data>/give/<id>/item`.

## Where things lie

`~/.oma/mail-room/`, or `MAILROOM_HOME`: `config` (`laptop.json`), `data` (requests, answers, what Desk finished), `cache` (sockets of SSH), `program`. Folders 0700, files 0600. That path holds no space, for the sake of SSH and rsync.

Desk answers `shown` with `{"t":"shown","failed":[{"port","text"}]}`. A forward lives while something needs it: a sign-in, or that it is shown. Only one for a sign-in is watched and timed.

## The path says what a file is

The law is `.lawcheck/law.yaml`, with its rules in `.lawcheck/rules/`.

Every file under `src/`, `sim/` and `test/` has to have a type (`required`).

| Type | Path | What it is | May use |
|---|---|---|---|
| `domain` | `src/domain/` | what Mail Room knows: which address may be opened, plain names, settings, the lines of the talk, how old is too old. Pure | `domain` |
| `port` | `src/ports/<port>.ts` | one thing that is outside, as a type in the words of Mail Room | `domain`, `port` |
| `host` | `src/host/` | what the side on Attic does: a command of the agent, the listening. Gives back a result or a refusal in words | `domain`, `port`, `host` |
| `laptop` | `src/laptop/` | what the side on Desk does: a request, the connections. The same way | `domain`, `port`, `laptop` |
| `adapter` | `src/adapters/<port>/`, but `clock` | the real side of one port | `domain`, `port`, `adapter` |
| `adapter-of-time-and-chance` | `src/adapters/clock/` | the only code that asks the machine for the time, a pause or a new id | `domain`, `port`, itself |
| `composition` | `src/app.ts` | `makeHost(ports)` and `makeLaptop(ports)`. The program and the world both call them | `domain`, `port`, `host`, `laptop` |
| `program` | `src/main.ts` | reads the command line and hands in the real sides | `domain`, `composition`, `adapter`, `adapter-of-time-and-chance` |
| `simulated-side` | `sim/ports/<port>.ts` | the simulated side of one port | `domain`, `port`, `simulated-side`, `pace` |
| `pace` | `sim/pace.ts` | how long a simulated operation takes, and holding one. The only timer of the simulator | nothing |
| `world` | `sim/`, the rest | the made-up computers and people, their moves, the journal | `domain`, `port`, `composition`, `simulated-side`, `pace`, `world` |
| `simulator-program` | `sim/main.ts` | moves a world by hand, plays a journal | `domain`, `world` |
| `behaviour-test` | `test/behaviour/**/*.test.ts` | both halves in a world, in one process | `domain`, `world`, `saved-world` |
| `contract` | `test/contracts/<port>.test.ts` | what a port promises, run on both of its sides | `domain`, `port`, `simulated-side`, `pace`, `adapter`, `adapter-of-time-and-chance`, `saved-world`, `driver` |
| `whole-test` | `test/smoke/**/*.test.ts` | the shipped program from outside, a few runs | `whole-test`, `driver`, `saved-world` |
| `driver` | `test/driver/` | drives a program or a server from outside; may look again and again for what nobody announces | `driver` |
| `saved-world` | `test/saved-worlds/*.json` | data as a released version saved it, never edited | nothing |
| `test-tool` | `test/*.mjs` | runs the tests and measures them | not restricted |
| `law-code` | `.lawcheck/rules/` | the rules of the law | not restricted |
| `law-and-document` | `.lawcheck/law.yaml`, this file | the law and the document that names it | not restricted |

`src/host/` and `src/laptop/` do not use each other: they run on two computers and meet only in the lines of the talk. What both need is in the domain.

| Port | Is |
|---|---|
| `clock` | the time, a pause, waiting until something is so, a new id |
| `mailbox` | on Attic: requests, answers, what is shown, the last beat, and the claim of the `listen` that is the newest |
| `listeners` | who listens on a port of this computer |
| `pages` | whether a page answers |
| `network` | Tailscale: is it there, share a port, end that |
| `files` | what an agent gives, and the place where a taken thing goes |
| `line` | the lines of the talk, as Attic sees them |
| `hosts` | Desk's connections: look whether a host runs without starting it, open one, its lines, that it ended, forward a port, fetch and send files |
| `browser` | opens a page for the person |
| `box` | the folder of the person: put into it, list and read what is for agents |
| `finished` | which requests Desk has done |
| `settings` | reads `laptop.json`, or says that there is none |
| `service` | on Desk: the claim that one service runs, its state for `status`, why it ended when nobody asked it to, its lines for whoever reads its log |
| `programs` | whether a program, such as rsync, is on this computer |

`src/main.ts` hands in what comes from `process`: the home folder, `MAILROOM_HOME`, the system, the arguments. `node:path` is outside too, so the few functions for names and endings stand in the domain. `network` and `browser` get the command they start as an argument: their contracts hand in a small program of the test's own, and no test shares a port or opens a page for real.

## Rules of the law

| Rule | In | Why |
|---|---|---|
| `nothing-from-outside` | `domain`, `port`, `host`, `laptop`, `composition`, `simulated-side`, `pace`, `world` | what reaches a file, the network, a package or `process` cannot run in a world, so it could only be tried slowly on a real computer |
| `time-and-chance-through-ports` | `domain`, `port`, `host`, `laptop`, `composition`, `adapter`, `program`, `simulated-side`, `world` | a sleep, the 10 minutes of a sign-in and the 40 seconds of a silent laptop are the heart of Mail Room, and a test has to move them |
| `refusals-are-returned` | `domain`, `host`, `laptop` | a refusal is an answer in words for an agent, so every exception in a run is a fault. Only `fault(…)` of `src/domain/fault.ts` is thrown |
| `faults-reach-the-door` | `domain`, `host`, `laptop`, `adapter`, `adapter-of-time-and-chance`, `composition` | a fault that somebody swallows looks like an answer, and a damaged request or settings file read as an empty one is then lost. A `catch` throws again or says in a comment why any failure is fine there |
| `port-has-two-sides` | `port`, `adapter`, `contract` | each port has a real side, a simulated side and a contract that runs on both, otherwise the world behaves as we wish and not as SSH does |
| `app-does-not-know-the-simulator` | all of `src/` | code that asks whether it is simulated runs one way in tests and another way for people |
| `tests-never-wait` | `behaviour-test`, `contract`, `whole-test` | a pause is too long on one computer and too short on another |
| `tests-start-nothing` | `behaviour-test` | it runs in one process, because started programs make a suite slow and flaky |
| `invented-only` | the simulator but `pace`, the tests, `driver`, `saved-world` | this repository is public, and a world must not reach anybody. Addresses are those reserved for examples, this computer and all addresses, or `example.ts.net`; the simulator reads no environment |
| `document-names-the-law` | `law-and-document` | a type or rule that this document does not name has no written reason |

The exceptions stand in `.lawcheck/rules/lib/allowed.mjs`, each with its reason. A new one is a change of the law. Two are there:

- `172.17.0.2`, the address of a container that the design shows;
- the real pause of the port `clock`, as in `pause(1)`, in `test/contracts/clock.test.ts` alone, because it is the one place that proves that a pause ends. All else that `tests-never-wait` refuses is refused there too.

`invented-only` also lets through every spelling of this computer and of all addresses: `127.0.0.0/8`, `0.0.0.0/8`, `[::1]`, `[::]` and their IPv4-mapped forms, such as `[::ffff:127.0.0.1]`. None of them names somebody else's computer, so a world or a test reaches nobody with them.

What the law cannot see:

- what a program does that is reached in an unusual way, such as a computed property of a global, or a timer behind another name. The rules catch the usual spellings;
- a shell in an argument of `ssh` or `rsync`, and whether what Attic sends is checked on Desk;
- `bin/`, `install/` and `plugin/`, which have no type. They are plain shell and text, hold nothing that Mail Room decides, and are tested from outside in `test/smoke/`;
- that a simulated side has each method of its port, and that a contract tests all the port promises;
- that nothing opens twice, nothing of Marta's is written over and a host sees only its own: the world holds these;
- whether an invented name is the name of a real person or computer, and addresses written without a scheme or in another ending;
- that a `catch` with a comment is right, and that a throw outside `domain`, `host` and `laptop` is no refusal;
- that `document-names-the-law` misses a type or rule gone from the law, and a changed path.

## The world

One laptop, Desk, and two hosts, Attic and Cellar, in one process, with nothing real behind them. The code of Mail Room in it is the real one.

- **Marta** has a browser on Desk, a box, and an account at a made-up sign-in page. When she signs in, the page sends her browser to the return address, on Desk. What answers there is whatever is forwarded to that port: the tool on Attic that waits for it, or nobody.
- **A tool** on Attic or Cellar starts a sign-in, waits on a port, and is signed in or gives up. **A program** there shows a page on a port.
- **Moves:** an agent types any `mailroom` command on either host; a tool starts a sign-in; Marta signs in, puts something into `For agents`, looks into the box; Desk sleeps and wakes; a program on Desk takes a port; Attic has Tailscale, or has it and may not use it, or has none; a connection breaks and is allowed again; a host restarts, is stopped and is started again; Attic can be a machine that a connection would start; the service of Desk restarts, is stopped, or ends by a fault; the clock moves on. A slow operation can be held and released. Tailscale there has moves of its own, and so has what Marta puts into `For agents`.
- **After each move** it holds: a host that was stopped has not been started by Mail Room; no page opens twice for one request; no forward lives without a cause; a host sees nothing of the other's; nothing of Marta's is gone or written over; each request is answered, waits or has run out.
- **By hand:** `node sim/main.ts` takes one move per line and says what each one sees. An agent explores with it. It writes a journal, and a journal is played again with `node sim/main.ts play <journal>`.

## Tests

By the skill Proving Ground, but nobody plants faults. What Mail Room does is tested in the world. Its three standing tests are there: two at once with one operation held, a stop at each write and each slow operation, and data that an older version saved. The contract of `hosts` runs on its real side against an SSH server of its own in a temporary folder, where one is installed. Real sleep, a real browser and a real sign-in are tried live.
