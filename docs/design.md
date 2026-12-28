# Mail Room: design

One bridge over SSH between the laptop where a person sits and every Linux their agents work on. A server and a virtual machine on the laptop are the same to it.

Here the laptop is Desk, and the Linux is Attic.

## Decisions

- **Desk always connects.** Attic holds no key to Desk, and nothing on Desk listens in the network. Desk knows from the connection which host asks. What a message says about it never counts.
- **Every host is an SSH destination** that already works without a password. Mail Room adds no login.
- **stdin and stdout carry the talk**, one line of JSON each. `ssh -R` with a Unix socket is refused by some virtual machines. `ssh -L` on a living connection works on all that were tried.
- **Requests are files.** A command on Attic writes its request into a folder and waits for the answer beside it. So a request outlives a sleeping Desk with no more machinery.
- **Node 24, TypeScript that runs as it is, no packages, no build.**

## Parts

| Where | What | Does |
|---|---|---|
| Attic | `mailroom open, show, give, take` | writes a request, waits a few seconds for the answer, says in plain words what happened |
| Attic | `mailroom listen` | started by Desk over SSH. Hands requests to stdout, takes answers from stdin, says when a port stops listening |
| Desk | `mailroom laptop` | a service of the user. Keeps one connection to each host, does what is asked, connects again after sleep |

Everything lies in `~/.oma/mail-room/`: `config`, `data` (requests, answers), `cache` (SSH control sockets) and `program`. Desk's `config/laptop.json` names the hosts, `{"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"}`.

Desk sends a beat every 15 seconds. When Attic has heard none for 40, Desk counts as away: the command says that the request waits, and ends well. When Desk is back, `listen` hands over what waits. A second `listen` replaces the first. Desk remembers the numbers of the requests it has done, so nothing is done twice after a cut.

## open

1. Only `http` and `https`.
2. Look for the port that a sign-in returns to: `redirect_uri` on `localhost`, `127.0.0.1` or `[::1]`, also when encoded up to three times; otherwise any such address in the link.
3. With a port: it has to be 1024 or higher, listening on Attic within 5 seconds, and free on Desk. Desk forwards it, on its loopback only, and only then opens the page. The forward ends when the port on Attic stops listening, and after 10 minutes at most.
4. A link that itself points at `localhost` means Attic's. It is never opened against a program of Desk: when the port is taken there, the answer is no, with the reason.
5. A link waits for a sleeping Desk for 10 minutes. Then the sign-in has timed out, and the request is dropped.

`mailroom-open <url>` is the same for `BROWSER` and `xdg-open`, which take one word.

## give and take

- `give <path> [name]`: Desk fetches it with rsync over the same connection into a new folder beside the box, then moves it to `~/Box/Attic/<name>`. A name that is there already gets a number; nothing of the person is written over. The name is one plain name: no slash, no leading dot, not `For agents`. Waits without limit.
- `take [name]`: Desk sends the named thing from `~/Box/Attic/For agents/`, and follows no symbolic link. With no name it lists what lies there. A host sees no other folder.

## show

`tailscale serve` on Attic where Tailscale is, otherwise a forward and `http://attic.localhost:<port>`. It looks whether the page answers before it gives the link. A port shared for something else is never taken over.

## Left out

Keeping folders in step, joining hosts to one another, installing, and standing in for SSH or Tailscale.
