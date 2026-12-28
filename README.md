# Mail Room

Your agent works on a server, and the sign-in page it needs opens nowhere. The report it wrote lies in a folder you cannot see. Mail Room opens the page on your laptop, brings the sign-in back to the server, and puts the report into a folder on your laptop.

```
$ mailroom open 'https://id.example/authorize?redirect_uri=http://localhost:5000/back'
Opened in the browser on the person's laptop. Port 5000 of this computer is forwarded to the laptop for as long as it listens, 10 minutes at most.

$ mailroom give report.pdf
Given. It is on the person's laptop at /home/you/Box/Attic/report.pdf
```

- **`mailroom open <url>`** opens a page on the laptop. A sign-in that returns to `localhost` finds its way back.
- **`mailroom show <port>`** gives one link to what runs on the server. With Tailscale it works on your phone too.
- **`mailroom give <path>`** puts a file or folder into `~/Box/<name of the server>/` on the laptop.
- **`mailroom take`** brings what you put into `For agents` there.
- **The laptop may sleep.** Pages wait 10 minutes for it and files as long as it takes. The agent is told that they wait.
- **It runs over the SSH you have.** The laptop connects. The server holds no key to the laptop, and sees no folder of it but its own.
- **A server and a virtual machine on the laptop** work the same way.

## Install

You need Node 24 and rsync on both computers, and `ssh` from the laptop to the server without a password. The laptop is a Mac or a Linux, the server a Linux.

On the server:

```
git clone https://github.com/krzysztofdudek/MailRoom
MailRoom/install/up host
```

On the laptop, write `~/.oma/mail-room/config/laptop.json`, with the server as you type it after `ssh`:

```json
{"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"}
```

```
git clone https://github.com/krzysztofdudek/MailRoom
MailRoom/install/up laptop
```

Then the plugin on the server, so that your agents know of it. Claude Code:

```
claude plugin marketplace add krzysztofdudek/MailRoom
claude plugin install mail-room@mail-room-marketplace
```

Codex. Afterwards type `/hooks` in it once, and trust the plugin:

```
codex plugin marketplace add krzysztofdudek/MailRoom
codex plugin add mail-room@mail-room-marketplace
```

`mailroom status` says on either computer whether it works, and what to do when it does not. `MailRoom/install/off` takes it off and leaves your settings and files.

The plugin also holds hooks for Copilot, Cursor and Antigravity. Nobody has tried them yet.

How it works: [docs/design.md](docs/design.md).
