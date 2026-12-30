# Mail Room: design

One bridge over SSH between the laptop where a person sits and every Linux their agents work on. A server and a virtual machine on that laptop are the same to it.

Here the laptop is Desk, the Linux is Attic, and the person is Marta. How it is built stands in [architecture.md](architecture.md).

## Who asks for what

| | Who | Asks | So that |
|---|---|---|---|
| R1 | a tool on Attic | opens a web page | Marta sees it at once, on Desk |
| R2 | a tool on Attic | waits for a sign-in that returns to `localhost` | it is signed in, and Marta did nothing but sign in |
| R3 | an agent on Attic | hands Marta a file or a folder | it lies on Desk, and the agent can say where |
| R4 | an agent on Attic | shows a page that runs on Attic | Marta opens one link |
| R5 | an agent on Attic | takes what Marta put there for it | she drags a file into a folder and is done |
| R6 | an agent on Attic | asks while Desk sleeps | the request goes when Desk is back, and the agent knows |
| R7 | Marta | adds a computer | one line of settings on Desk |
| R8 | whoever installs it | asks whether it works | one command says yes, or what mends it |
| R9 | Marta | stops a virtual machine | it stays stopped until she starts it, and then everything works again by itself |

## What holds for all of it

- **Desk always connects.** Attic holds no key to Desk, and nothing of Desk listens in the network. Desk knows from the connection which host asks. What a message says about it never counts.
- **A host is an SSH destination** that works without a password. Mail Room adds no login of its own.
- **A computer that is off stays off.** Some computers are started by the mere try to connect, such as a machine of OrbStack. For such a host Desk first looks, in a way that starts nothing, whether it runs, and connects only then ("A machine that a connection would start").
- **A host sees its own folder of the box,** and no other.
- **Each answer is for an agent that never heard of Mail Room:** what happened, and what to do now. Done or waiting ends with 0, and a refusal with 1. `mailroom-open` differs, below.
- **Nothing is done twice.** Desk remembers each request that it finished, for 30 days, also over a restart. One cut in the middle is asked again. A sign-in counts as opened only while its forward stands: when the connection breaks in between, Desk forwards again on the next one, and does not open the page twice for it.
- **Marta's things are never written over.**

## Settings

Only Desk has them, in `~/.oma/mail-room/config/laptop.json`:

```json
{"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"}
```

`ssh` is one word, the destination as Marta would type it after `ssh`. A port or a key stands in her SSH config. `name` is the name of the folder in the box. A host may have a `command`, when Mail Room lies somewhere else there. The service reads its settings when it starts. A computer with this file is the laptop, and so is every Mac. There `open`, `give`, `show` and `take` refuse, because they are for the hosts.

## A machine that a connection would start

OrbStack starts a machine, and itself, as soon as somebody opens SSH to it. Mail Room would undo each stop within a second. So a host can have a `look`: one line for the shell of Desk that says whether the host runs, and starts nothing. It runs with `/bin/sh -c` on Desk. It comes from Marta's own settings, never from a host.

```json
{"name": "Attic", "ssh": "attic", "look": "my-vm-tool is-running attic"}
```

| `look` ends with | Means | Mail Room |
|---|---|---|
| 0 | it runs | connects |
| 126, 127 | the look itself cannot be done, such as a program that is not there | does not connect. `status` says so and ends with 1 |
| anything else, or not within 10 seconds | it does not run | does not connect, and looks again |

- **OrbStack needs no setting.** On a Mac, `machine@orb`, `user@machine@orb` and `orb` alone are known by their form and get a look of their own: first whether a process of OrbStack's virtual machine is there (`OrbStack Helper` with `vmgr`), then whether `orbctl status` says `Running`, and only then whether `orbctl list` says `running` beside that machine. Without the process it does not run, and `orbctl` is not called at all, because nobody promises that it starts nothing. So the processes are read anew right before each further call of `orbctl`, and once more when a call failed. While OrbStack is there, an `orbctl` that fails or says something unknown is a look that cannot be done. `orbctl` is looked for on the PATH and where OrbStack puts it, because a service has a short PATH. For `orb` alone it is the default machine. A name that `orbctl list` does not hold, such as the user in `user@orb`, is a look that cannot be done. A `look` in the settings goes before this. For another name in the SSH config that leads to OrbStack, Marta writes a `look`.
- **Before each connection,** the first one, one after a cut and one after sleep, Desk looks. After a cut the machine may be just stopping and still say that it runs. So once a connection is gone, Desk connects only after two looks in a row, 5 seconds apart, that both say it runs.
- **While it does not run,** or the look cannot be done, Desk looks again every 15 seconds, for as long as it takes, and the log has one line for it, not one for each look. When it runs, Desk connects by itself. What waited is done then, and what is shown is forwarded again.
- **`mailroom status` on Desk** says it as a state. It is no fault: when nothing else is wrong it ends with 0.
- A host without a look is connected to as before.
- What a look leaves running is ended with it.
- Between the look and the connection lies a moment. A machine stopped in just that moment can be started once. The same holds for the moment inside the look, between the processes and a call of `orbctl`.

```
$ mailroom status                                      on Desk
This is the laptop side.
Attic: not running. Mail Room leaves it off, and connects by itself when it runs.
```

```
$ mailroom status                                      on Desk, the look cannot be done
This is the laptop side.
Attic: not connected
Cannot tell whether Attic runs, so Mail Room does not connect to it (orbctl: not found): mend its "look" in the settings.
```

## mailroom open

`mailroom-open <url>` is the same command in one word, for `BROWSER` and `xdg-open`. It says and does the same, with one difference: it ends with 0 only when the page is open. A request that waits ends with 4, the number of `xdg-open` for "it failed", because the program that called it reads the number alone: it then shows the address to whoever sits there, instead of saying that a browser is open.

```
$ mailroom open 'https://id.example/authorize?redirect_uri=http://localhost:5000/back'
Opened in the browser on the person's laptop. Port 5000 of this computer is forwarded to the laptop for as long as it listens, 10 minutes at most.
Address: https://id.example/authorize?redirect_uri=http://localhost:5000/back
```

1. Only `http` and `https`.
2. The port to which a sign-in returns is the one in `redirect_uri`, on `localhost`, `127.0.0.1` or `[::1]`, also when it is encoded up to three times. Only a link without any `redirect_uri` is searched for the first such address.
   A `redirect_uri` that names this computer without a port is refused, because port 80 cannot be forwarded. Capital letters make no difference.
3. The port is 1024 or higher, listens on Attic within 5 seconds, and is free on Desk. Desk forwards it to its own loopback, and only then opens the page. The forward ends when the port on Attic stops listening, and after 10 minutes at most. A port that is shown already stays shown: a sign-in uses its forward and neither times nor ends it. When what is shown there answers at another address, the sign-in is refused, with the advice to end that first.
4. A link that itself points at `localhost` means Attic's. It is never opened against a program of Desk. This holds for addresses that name this computer. A name that only leads there, or a page that sends the browser on, cannot be seen from the address. When it also names a return port, both are forwarded. Other spellings of this computer, such as `0.0.0.0`, are refused.
5. The address is always printed, so that a person can still open it by hand.

```
$ mailroom open 'http://localhost:5000/'
Not opened on the person's laptop: port 5000 is already in use on the laptop. Start the program or the sign-in again on another port.
Address: http://localhost:5000/
```

**Desk is away.** The page opens if Desk is back within 10 minutes and the tool still waits. Otherwise the request is dropped, because the sign-in has timed out. Attic's clock alone decides how old it is, because two computers need not agree on the time.

```
$ mailroom open 'https://example.org/'
The person's laptop is not connected (asleep, or Mail Room is not running there). The request waits: the page opens by itself if the laptop takes it within 10 minutes, after that it is dropped. Do not run this again for the same address. "mailroom status" shows what waits.
Address: https://example.org/
```

While Desk is there but slow, `open` waits 20 seconds for the answer and `give` 90. Then they say that the request still runs, and end with 0. A new sign-in on a port that is forwarded already begins its 10 minutes anew.

## mailroom give

```
$ mailroom give report.pdf 'Report for Marta.pdf'
Given. It is on the person's laptop at /home/you/Box/Attic/Report for Marta.pdf
```

- Desk fetches it over the living connection into a hidden folder in the box, on the same disk, then moves it. Marta never sees half a file.
- A name that is there already gets a number: `Report for Marta-2.pdf`.
- The name is one plain name: no slash, no leading dot, not `For agents`. Desk checks it again.
- What a symbolic link points at is copied. No link arrives on Desk.
- A name without an ending gets the one of the file, so that Desk knows which program opens it.
- While Desk is away it waits without limit. What is copied is the file as it is then, so the answer asks the agent to leave it where it is. When it is gone by then, the request ends with that answer.

## How a request that waited ended

The command has long ended when Desk comes back. So its last words are where to look: `"mailroom status" shows how it ended`. For a day, `mailroom status` on Attic lists each request that ended after its command did: given, with the path that it got; opened; refused, with the reason; or run out of time. It lists them however often it is asked, because several agents work on Attic. Of an address it shows the computer in it and nothing more.

```
$ mailroom status
Laptop: connected, last heard 4 s ago.
Nothing waits for the laptop.
Ended in the last day:
  give "report.pdf", 5 min ago: Given. It is on the person's laptop at /home/you/Box/Attic/report-2.pdf
  open a page at id.example, 40 min ago: Not opened. The laptop was away for longer than 10 minutes. Start the sign-in again.
```

## mailroom status

Ends with 0 when this side works. Otherwise it ends with 1, and the last line says what does not work and what mends it. On Desk it ends with 3 when the only thing wrong is that a host cannot be reached now: Mail Room tries again by itself, and the last line says so. A laptop that is away is normal. "Works" means all that the commands need:

- `rsync` is on this computer. Without it: `rsync is missing here, and "mailroom give" needs it. Install it.`
- What Desk remembers of finished requests can be read. When that file is damaged, Desk puts it aside under another name, says so in its log and begins an empty one: at worst one waiting request is done twice.
- Desk reaches each host. When SSH works and Mail Room is not there, it says so, `Attic has no Mail Room at <path>. Install it there.`, and not that SSH is broken.
- The service runs. When it ended by itself, `status` says its last words, such as settings that it could not read, and not only that it does not run.

```
$ mailroom status                                      on Attic
Laptop: not connected, last heard 3 min ago. That is normal while it sleeps.
Waiting for the laptop: 1
  give "report.pdf", asked 2 min ago
```

```
$ mailroom status                                      on Desk
This is the laptop side.
Attic: not connected
Cannot reach Attic (Connection refused): check that it is on and that "ssh" to it works without a password; Mail Room keeps trying by itself.
```

## mailroom show

One link to what runs on a port of Attic.

```
$ mailroom show 8080                                   Tailscale on Attic
https://attic.example.ts.net:8080/
It answers. The link works on each device in the person's private network, until "mailroom show --off 8080".
```

```
$ mailroom show 8080                                   no Tailscale
http://attic.localhost:8080/
It answers. The link works on the person's laptop, until "mailroom show --off 8080".
```

- First it asks the page itself, for 5 seconds at most. Any HTTP answer will do. Without one it refuses: `Not shown: nothing answers at http://localhost:8080/. Start the program first.`
- `mailroom show 8080 http://172.17.0.2:8080` shows what answers elsewhere, such as in a container.
- With Tailscale it is `tailscale serve`, on the same port. When that is refused, it takes the second way and says so.
- `tailscale serve` is tried as this user, then with `sudo` if that asks for no password.
- A share of the same port to the same address that Mail Room did not make stays somebody else's: `show` gives its link and says so, it is not on the list, and `--off` leaves it as it is.
- The name in the second link is the host's name in the settings of Desk, in small letters, with `-` for all but letters and digits: `My Box` is `my-box.localhost`.
- A port is a number from 1024 to 65535.
- `mailroom show --off all` ends all that Mail Room shows, one line for each port, and says so when nothing is shown. When one of them cannot be ended, it goes on with the others and ends with 1.
- `--off` takes a port off the list also when Tailscale cannot be asked. With no `tailscale` program left, its share is gone with it, and it says so. With one that does not answer, it says that the share may still exist, and gives the command that ends it.
- A port that is shared for something else already, or taken on Desk, is refused with the advice to pick another one. Desk keeps trying a shown port that was taken since, and forwards it once it is free.
- The other address is `http`, a name or a number, and a port, with nothing after it. Desk checks it again. `https` is for Tailscale alone.
- `mailroom show` alone lists what is shown, and beside each port what keeps it from working, such as a port that another program or another host has taken on Desk since. What is shown stays so over a cut, a sleep and a restart: Attic remembers it, and Desk forwards it again. While Desk is away, the second link is given all the same, with the words that it works when the laptop is back. A host that Desk never greeted does not know its name there: it says so and gives no link yet.

## mailroom take

```
$ mailroom take
photos/          12 files
Contract.pdf     1.2 MB
Take one into this folder with: mailroom take <name>
$ mailroom take Contract.pdf
Taken: /home/dev/work/Contract.pdf. The person's copy stays where it was.
```

- It lists and takes from `~/Box/Attic/For agents/` alone. Desk makes that folder when Attic first connects, so that Marta finds it.
- Folders are listed first. Hidden names are left out, and so is what is neither a file nor a folder.
- A long list shows its first 200 names and says how many there are.
- An empty folder says so, with the path that the agent can tell Marta.
- A name that is there already in the agent's folder is refused, and nothing is written over.
- No symbolic link of Desk is followed: one could lead out of the folder.
- A name may be typed in another form of Unicode than it lies there in, as a Mac may keep `ó` as a letter and an accent. It is taken all the same, and arrives with each such pair as one character (NFC). When two names differ only in that, the one typed exactly is taken. Names inside a taken folder stay as they are.
- Nothing waits. While Desk is away it ends with 1 and says to run it again when the laptop is back, because the agent needs the file now or not at all. While Desk is there it waits as long as the copying takes. When the connection breaks, or the agent stops it, the request goes and so does what had arrived, and the laptop stops copying.

## Setting it up

From a clone, on the computer it is for. A tool that sets up computers does the same by itself.

| Where | Command | Does |
|---|---|---|
| Attic | `install/up host` | puts the program into `~/.oma/mail-room/program` and the commands `mailroom` and `mailroom-open` into `~/.local/bin`, or into the folder that follows. Where no `xdg-open` is found, it makes one that is `mailroom-open` |
| Desk | `install/up laptop` | the same without `xdg-open`, and a service of the user: launchd on a Mac, a systemd user unit on Linux. Without settings it writes none and sets up no service: it says what to write and ends with 1 |
| both | `install/off` | takes off what `up` made. Settings, the box and what waits stay |

- Run again, it brings the newer version. What somebody else put in one of these places is never written over: it says so and changes nothing. A symbolic link is always somebody else's, also one that leads to a command of Mail Room, because `up` makes none. An `xdg-open` like that stays and is no reason to stop. It asks nothing and needs no administrator.
- It ends with what `mailroom status` says. On a host that is 0 also before Desk has ever come.
- The service starts again when it ends. A browser that it started stays when the service ends. On Linux it starts with the desktop, because `xdg-open` needs it.
- The service has not the environment of a terminal. When SSH works only there, such as through an agent for keys, `mailroom status` shows the words of SSH.
- For tools that ask `BROWSER` and not `xdg-open`, `up host` prints the line to put into the shell's profile: `export BROWSER=mailroom-open`. It changes no profile.
- Node is looked for on the PATH and in the usual places, `~/.oma/bin` among them, because the connection from Desk may come with a short PATH.
- `mailroom status` is the check.

## What an agent hears

A plugin for Claude Code, Codex, Copilot, Cursor and Antigravity. When a conversation or a helper starts on Attic, it says once:

> The person sits at another computer, their laptop, and Mail Room reaches it. A page or a sign-in: `mailroom open <url>`; links that tools open go there by themselves. What runs here on a port: `mailroom show <port>`, and give the person the link it prints, never a localhost one. A file or folder for them: `mailroom give <path>`, and tell them where it lies. One from them: `mailroom take`. More: the skill mail-room.

- On Desk, and where Mail Room is not there, it says nothing.
- Cursor lets no hook add words to a helper, so there only a conversation hears it.
- `mailroom` itself has these words, so that they fit its version: the hook only asks `mailroom hook <program> <event>` and lets go after two seconds.
- The skill `mail-room` tells when to use which command, what the exit codes mean, that a request which waits is not repeated, and how to report a fault of Mail Room.

## Left out

Keeping folders in step, joining hosts to one another, installing itself, starting programs, standing in for SSH or Tailscale, and Windows.
