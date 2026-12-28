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
| Desk | `{"t":"watch","port"}` | tell me when it stops listening |
| Attic | `{"t":"closed","port"}` | it did |

Each side drops a line that it does not know, so the two may differ by a version. A second `listen` replaces the first. What `give` hands over lies as a link at `<data>/give/<id>/item`.

## Where things lie

`~/.oma/mail-room/`, or `MAILROOM_HOME`: `config` (`laptop.json`), `data` (requests, answers, what Desk finished), `cache` (sockets of SSH), `program`. Folders 0700, files 0600. That path holds no space, for the sake of SSH and rsync.

| File | Is |
|---|---|
| `bin/mailroom`, `bin/mailroom-open` | finds Node, also under the short PATH of SSH |
| `src/cli.ts` | reads the command line |
| `src/host.ts` | the commands of an agent |
| `src/listen.ts` | Attic's end of the talk |
| `src/mailbox.ts` | requests and answers as files |
| `src/desk.ts` *(not built yet: still in `laptop.ts`)* | decides what Desk does with a request, and asks only its ports |
| `src/laptop.ts` | the service: connections, and the real side of those ports |
| `src/address.ts`, `src/box.ts`, `src/ports.ts`, `src/config.ts`, `src/status.ts`, `src/common.ts` | which address may be opened, the box, who listens, the settings, the state, what both sides share |

## What is outside

Desk's decisions reach the outside only through what is handed to them: fetching, whether a port is free, forwarding, the browser, sending, and the time *(the time: not built yet)*. The commands on Attic get the time and the wait for an answer handed in as well *(not built yet)*. So a test decides when 10 minutes are over.

## Tests

By the rules of the skill Proving Ground for a small command: no test waits for time, and nearly all run in one process. One test starts the shipped program, both halves, with a small stand-in for `ssh`. It goes on when the program says something, not when a pause is over. Real SSH, a real browser and a laptop that sleeps are tried live, on real computers.

There is no Lawcheck law. This page alone says what goes where.
